import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { EmailTokenType, type Prisma, type PrismaClient } from '@sellerpulse/db';
import type {
  EmailOnlyInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from '@sellerpulse/shared';
import { randomUUID } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../config.js';
import type { Mailer } from '../core/mailer.js';
import { RateLimiter } from '../core/rate-limiter.js';
import { MAILER, PRISMA } from '../core/tokens.js';
import { AccessTokenService } from './access-token.service.js';
import { randomToken, sha256 } from './crypto.js';
import { PasswordService } from './password.service.js';

const HOUR = 60 * 60;
const VERIFY_TTL_SEC = 24 * HOUR;
const RESET_TTL_SEC = 1 * HOUR;
/** How long a just-rotated refresh token may come back because its answer was lost. */
export const REFRESH_GRACE_SEC = 30;

/** Login limits: per email+IP (stops guessing one account) and per IP (stops spraying many). */
export const LOGIN_LIMITS = {
  windowSec: 15 * 60,
  perEmailAndIp: 5,
  perIp: 30,
};
/** Emails per address per hour for "resend" and "forgot password". */
export const EMAIL_SEND_LIMIT = { windowSec: HOUR, perEmail: 3 };

export interface IssuedTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
}

function tooManyRequests(retryAfterSec: number): HttpException {
  return new HttpException(
    {
      statusCode: 429,
      code: 'TOO_MANY_ATTEMPTS',
      message: 'Слишком много попыток, попробуйте позже',
      retryAfterSec,
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

function invalidCredentials(): UnauthorizedException {
  return new UnauthorizedException({
    statusCode: 401,
    code: 'INVALID_CREDENTIALS',
    message: 'Неверный email или пароль',
  });
}

function invalidRefresh(): UnauthorizedException {
  return new UnauthorizedException({
    statusCode: 401,
    code: 'INVALID_REFRESH_TOKEN',
    message: 'Сессия истекла, войдите снова',
  });
}

function invalidLink(): HttpException {
  return new HttpException(
    {
      statusCode: 400,
      code: 'INVALID_OR_EXPIRED_LINK',
      message: 'Ссылка недействительна или устарела',
    },
    HttpStatus.BAD_REQUEST,
  );
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly passwords: PasswordService,
    private readonly accessTokens: AccessTokenService,
    private readonly rateLimiter: RateLimiter,
  ) {}

  /**
   * Always answers the same way, so nobody can check which emails are registered.
   * The real outcome goes to the mailbox. Returns true when the account can log in
   * right away (demo mode: no email step).
   */
  async register({ email, password }: RegisterInput): Promise<boolean> {
    if (this.config.DEMO_MODE) return this.registerDemo(email, password);
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      if (existing.emailVerifiedAt) {
        await this.mailer.send({
          to: email,
          subject: 'SellerPulse: аккаунт уже есть',
          text:
            'Кто-то пытался зарегистрироваться с вашим email. Аккаунт уже существует.\n' +
            `Если вы забыли пароль, восстановите его: ${this.config.WEB_URL}/forgot-password`,
        });
      } else {
        await this.sendVerification(existing.id, email);
      }
      return false;
    }

    const user = await this.prisma.user.create({
      data: { email, passwordHash: await this.passwords.hash(password) },
    });
    await this.sendVerification(user.id, email);
    return false;
  }

  /**
   * Demo deploy without a mail service: the address is not checked, so the account is
   * usable at once. An existing account is left as it is, and the answer is the same,
   * so this does not tell whether the email is taken.
   */
  private async registerDemo(email: string, password: string): Promise<boolean> {
    const passwordHash = await this.passwords.hash(password);
    await this.prisma.user.createMany({
      data: [{ email, passwordHash, emailVerifiedAt: new Date() }],
      skipDuplicates: true,
    });
    return true;
  }

  async verifyEmail({ token }: VerifyEmailInput): Promise<void> {
    const userId = await this.consumeEmailToken(token, EmailTokenType.VERIFY_EMAIL);
    await this.prisma.user.updateMany({
      where: { id: userId, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
  }

  async resendVerification({ email }: EmailOnlyInput): Promise<void> {
    if (!(await this.allowEmailSend(email))) return;
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user && !user.emailVerifiedAt) {
      await this.sendVerification(user.id, email);
    }
  }

  async login({ email, password }: LoginInput, ip: string): Promise<IssuedTokens> {
    const emailKey = `login:${ip}:${email}`;
    const ipKey = `login-ip:${ip}`;
    const [byEmail, byIp] = await Promise.all([
      this.rateLimiter.peek(emailKey),
      this.rateLimiter.peek(ipKey),
    ]);
    if (byEmail.count >= LOGIN_LIMITS.perEmailAndIp) throw tooManyRequests(byEmail.retryAfterSec);
    if (byIp.count >= LOGIN_LIMITS.perIp) throw tooManyRequests(byIp.retryAfterSec);

    const user = await this.prisma.user.findUnique({ where: { email } });
    const ok = user
      ? await this.passwords.verify(user.passwordHash, password)
      : await this.passwords.verifyDummy(password);

    if (!user || !ok) {
      await Promise.all([
        this.rateLimiter.hit(emailKey, LOGIN_LIMITS.windowSec),
        this.rateLimiter.hit(ipKey, LOGIN_LIMITS.windowSec),
      ]);
      throw invalidCredentials();
    }

    await this.rateLimiter.reset(emailKey);

    // Checked only after the password is right, so it does not reveal that the email exists.
    if (!user.emailVerifiedAt) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Подтвердите email по ссылке из письма',
      });
    }

    return this.issueTokens(user.id, randomUUID());
  }

  /**
   * Rotation: the old refresh token is revoked and replaced by a new one.
   * If a revoked token comes back, someone copied it: the whole family is revoked.
   */
  async refresh(refreshToken: string | undefined): Promise<IssuedTokens> {
    if (!refreshToken) throw invalidRefresh();
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
      select: { id: true, userId: true, familyId: true },
    });
    if (!stored) throw invalidRefresh();

    const tokens = await this.prisma.$transaction((tx) => this.rotate(tx, stored.id));
    if (tokens === 'expired') throw invalidRefresh();
    if (tokens === 'reuse') {
      await this.revokeFamily(stored.familyId);
      this.logger.warn(`refresh token reuse detected, family revoked (user ${stored.userId})`);
      throw invalidRefresh();
    }
    return tokens;
  }

  /**
   * Rotation in one transaction, with the token row locked (FOR UPDATE).
   *
   * Two requests with the same token (a page reload aborts a refresh in the browser,
   * but the server still finishes it, while the new page already sends the same
   * cookie) are handled one after the other: the second one sees a rotated token.
   *
   * A rotated token that comes back is usually theft. One innocent case: the answer
   * with the new cookie never reached the browser, so the replacement was never used.
   * Within a short grace period, if the replacement is unused, it is retired and the
   * old token rotates once more. A used replacement means two parties hold the
   * family: that is reuse.
   */
  private async rotate(
    tx: Prisma.TransactionClient,
    tokenId: string,
  ): Promise<IssuedTokens | 'reuse' | 'expired'> {
    const [row] = await tx.$queryRaw<
      {
        id: string;
        userId: string;
        familyId: string;
        expiresAt: Date;
        revokedAt: Date | null;
        replacedById: string | null;
      }[]
    >`
      SELECT "id", "userId", "familyId", "expiresAt", "revokedAt", "replacedById"
      FROM "RefreshToken" WHERE "id" = ${tokenId}::uuid
      FOR UPDATE`;
    if (!row) return 'expired';
    const now = new Date();
    if (row.expiresAt <= now) return 'expired';

    if (row.revokedAt) {
      // Logout and password reset revoke without a replacement: never revived.
      const inGrace =
        row.replacedById !== null &&
        now.getTime() - row.revokedAt.getTime() <= REFRESH_GRACE_SEC * 1000;
      if (!inGrace) return 'reuse';
      const retired = await tx.refreshToken.updateMany({
        where: { id: row.replacedById!, revokedAt: null },
        data: { revokedAt: now },
      });
      if (retired.count !== 1) return 'reuse';
    } else {
      await tx.refreshToken.update({ where: { id: row.id }, data: { revokedAt: now } });
    }

    const tokens = await this.issueTokens(row.userId, row.familyId, tx);
    await tx.refreshToken.update({
      where: { id: row.id },
      data: { replacedById: tokens.refreshTokenId },
    });
    return tokens;
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: sha256(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async forgotPassword({ email }: EmailOnlyInput): Promise<void> {
    if (!(await this.allowEmailSend(email))) return;
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) return;

    const token = await this.createEmailToken(
      user.id,
      EmailTokenType.RESET_PASSWORD,
      RESET_TTL_SEC,
    );
    await this.mailer.send({
      to: email,
      subject: 'SellerPulse: сброс пароля',
      text:
        `Чтобы задать новый пароль, откройте ссылку (действует 1 час):\n` +
        `${this.config.WEB_URL}/reset-password?token=${token}\n\n` +
        'Если вы не запрашивали сброс, просто проигнорируйте письмо.',
    });
  }

  async resetPassword({ token, password }: ResetPasswordInput): Promise<void> {
    const userId = await this.consumeEmailToken(token, EmailTokenType.RESET_PASSWORD);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        // The link came to the mailbox, so the email is confirmed too.
        data: { passwordHash: await this.passwords.hash(password) },
      }),
      this.prisma.user.updateMany({
        where: { id: userId, emailVerifiedAt: null },
        data: { emailVerifiedAt: now },
      }),
      // Log out everywhere: old sessions may belong to whoever knew the old password.
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
      this.prisma.emailToken.updateMany({
        where: { userId, type: EmailTokenType.RESET_PASSWORD, usedAt: null },
        data: { usedAt: now },
      }),
    ]);
  }

  private async issueTokens(
    userId: string,
    familyId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<IssuedTokens & { refreshTokenId: string }> {
    const refreshToken = randomToken();
    const refreshExpiresAt = new Date(
      Date.now() + this.config.REFRESH_TOKEN_TTL_DAYS * 24 * HOUR * 1000,
    );
    const row = await db.refreshToken.create({
      data: { userId, familyId, tokenHash: sha256(refreshToken), expiresAt: refreshExpiresAt },
      select: { id: true },
    });
    return {
      accessToken: await this.accessTokens.sign(userId),
      expiresIn: this.accessTokens.ttlSec,
      refreshToken,
      refreshExpiresAt,
      refreshTokenId: row.id,
    };
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async sendVerification(userId: string, email: string): Promise<void> {
    const token = await this.createEmailToken(userId, EmailTokenType.VERIFY_EMAIL, VERIFY_TTL_SEC);
    await this.mailer.send({
      to: email,
      subject: 'SellerPulse: подтвердите email',
      text:
        `Чтобы подтвердить email, откройте ссылку (действует 24 часа):\n` +
        `${this.config.WEB_URL}/verify-email?token=${token}`,
    });
  }

  private async createEmailToken(
    userId: string,
    type: EmailTokenType,
    ttlSec: number,
  ): Promise<string> {
    const token = randomToken();
    await this.prisma.emailToken.create({
      data: {
        userId,
        type,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + ttlSec * 1000),
      },
    });
    return token;
  }

  /** Marks a one-time email token as used and returns its user id. */
  private async consumeEmailToken(token: string, type: EmailTokenType): Promise<string> {
    const stored = await this.prisma.emailToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!stored || stored.type !== type || stored.usedAt || stored.expiresAt <= new Date()) {
      throw invalidLink();
    }
    const claimed = await this.prisma.emailToken.updateMany({
      where: { id: stored.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) throw invalidLink();
    return stored.userId;
  }

  /** Silent limit: the answer stays the same, extra emails are just not sent. */
  private async allowEmailSend(email: string): Promise<boolean> {
    const { count } = await this.rateLimiter.hit(`email-send:${email}`, EMAIL_SEND_LIMIT.windowSec);
    return count <= EMAIL_SEND_LIMIT.perEmail;
  }
}
