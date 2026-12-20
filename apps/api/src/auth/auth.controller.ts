import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import {
  emailOnlySchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  type AccessTokenResponse,
  type EmailOnlyInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type VerifyEmailInput,
} from '@sellerpulse/shared';
import type { CookieOptions, Request, Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { ZodValidationPipe } from '../core/zod-validation.pipe.js';
import { AuthService, type IssuedTokens } from './auth.service.js';

export const REFRESH_COOKIE = 'sp_refresh';
const ACCEPTED = { message: 'Если адрес подходит, мы отправили письмо' };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('register')
  @HttpCode(202)
  async register(@Body(new ZodValidationPipe(registerSchema)) body: RegisterInput) {
    const ready = await this.auth.register(body);
    return ready ? { message: 'Аккаунт создан, можно войти', ready: true } : ACCEPTED;
  }

  @Post('verify-email')
  @HttpCode(200)
  async verifyEmail(@Body(new ZodValidationPipe(verifyEmailSchema)) body: VerifyEmailInput) {
    await this.auth.verifyEmail(body);
    return { message: 'Email подтверждён' };
  }

  @Post('resend-verification')
  @HttpCode(202)
  async resend(@Body(new ZodValidationPipe(emailOnlySchema)) body: EmailOnlyInput) {
    await this.auth.resendVerification(body);
    return ACCEPTED;
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessTokenResponse> {
    const tokens = await this.auth.login(body, req.ip ?? 'unknown');
    return this.respondWithTokens(res, tokens);
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessTokenResponse> {
    try {
      const tokens = await this.auth.refresh(this.readRefreshCookie(req));
      return this.respondWithTokens(res, tokens);
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(this.readRefreshCookie(req));
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  @Post('forgot-password')
  @HttpCode(202)
  async forgot(@Body(new ZodValidationPipe(emailOnlySchema)) body: EmailOnlyInput) {
    await this.auth.forgotPassword(body);
    return ACCEPTED;
  }

  @Post('reset-password')
  @HttpCode(200)
  async reset(
    @Body(new ZodValidationPipe(resetPasswordSchema)) body: ResetPasswordInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.resetPassword(body);
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
    return { message: 'Пароль изменён, войдите снова' };
  }

  private readRefreshCookie(req: Request): string | undefined {
    const value: unknown = req.cookies?.[REFRESH_COOKIE];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  private respondWithTokens(res: Response, tokens: IssuedTokens): AccessTokenResponse {
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      ...this.cookieOptions(),
      expires: tokens.refreshExpiresAt,
    });
    return { accessToken: tokens.accessToken, expiresIn: tokens.expiresIn };
  }

  /**
   * httpOnly: JavaScript cannot read it (XSS cannot steal it).
   * SameSite=Strict: the browser does not send it from other sites (CSRF).
   * Path=/auth: it is sent only to auth routes, not to every API call. Behind the
   * site's /api proxy the browser sees /api/auth, so the path comes from config.
   */
  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.COOKIE_SECURE,
      sameSite: 'strict',
      path: this.config.COOKIE_PATH,
    };
  }
}
