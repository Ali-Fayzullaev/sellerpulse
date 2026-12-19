import { HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { PrismaClient } from '@sellerpulse/db';
import type {
  NotificationSettings,
  TelegramLinkResponse,
  UpdateNotificationSettingsInput,
} from '@sellerpulse/shared';
import { randomToken, sha256 } from '../auth/crypto.js';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { RateLimiter } from '../core/rate-limiter.js';
import { CLOCK, PRISMA, type Clock } from '../core/tokens.js';

/** The link is opened right away; a short life limits the damage if it leaks. */
export const TELEGRAM_LINK_TTL_SEC = 15 * 60;
export const TELEGRAM_LINK_LIMIT = { windowSec: 60 * 60, perUser: 10 };

@Injectable()
export class NotificationsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly rateLimiter: RateLimiter,
  ) {}

  async settings(userId: string): Promise<NotificationSettings> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        notifyNewOrders: true,
        notifyLowStock: true,
        notifyBadReviews: true,
        timezone: true,
        telegram: { select: { username: true, firstName: true, linkedAt: true } },
      },
    });
    const { telegram, ...rest } = user;
    // The chat id is not needed by the page and stays on the server.
    return {
      ...rest,
      telegram: {
        linked: Boolean(telegram),
        username: telegram?.username ?? null,
        firstName: telegram?.firstName ?? null,
        linkedAt: telegram?.linkedAt.toISOString() ?? null,
      },
    };
  }

  async update(
    userId: string,
    input: UpdateNotificationSettingsInput,
  ): Promise<NotificationSettings> {
    await this.prisma.user.update({ where: { id: userId }, data: input });
    return this.settings(userId);
  }

  /** A new one-time deep link. Older unused links of this user stop working. */
  async createLink(userId: string): Promise<TelegramLinkResponse> {
    const { count, retryAfterSec } = await this.rateLimiter.hit(
      `telegram-link:${userId}`,
      TELEGRAM_LINK_LIMIT.windowSec,
    );
    if (count > TELEGRAM_LINK_LIMIT.perUser) {
      throw new HttpException(
        {
          statusCode: 429,
          code: 'TOO_MANY_ATTEMPTS',
          message: 'Слишком много ссылок, попробуйте позже',
          retryAfterSec,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // 43 characters of A-Z a-z 0-9 _ -: fits the 64-character start parameter.
    const token = randomToken();
    const expiresAt = new Date(this.clock.now().getTime() + TELEGRAM_LINK_TTL_SEC * 1000);
    await this.prisma.$transaction([
      this.prisma.telegramLinkToken.deleteMany({ where: { userId, usedAt: null } }),
      this.prisma.telegramLinkToken.create({
        data: { userId, tokenHash: sha256(token), expiresAt },
      }),
    ]);
    const url = new URL(this.config.TELEGRAM_LINK_BASE);
    url.searchParams.set('start', token);
    return { url: url.toString(), expiresAt: expiresAt.toISOString() };
  }

  async unlink(userId: string): Promise<void> {
    const { count } = await this.prisma.telegramLink.deleteMany({ where: { userId } });
    if (count === 0) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'TELEGRAM_NOT_LINKED',
        message: 'Telegram не подключён',
      });
    }
    // Waiting notifications have nowhere to go now.
    await this.prisma.notification.updateMany({
      where: { userId, status: 'PENDING' },
      data: { status: 'SKIPPED', lastError: 'чат отвязан' },
    });
  }
}
