import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { createPrismaClient, type PrismaClient } from '@sellerpulse/db';
import { Redis } from 'ioredis';
import { APP_CONFIG, loadConfig, type AppConfig } from '../config.js';
import { SmtpMailer } from './mailer.js';
import { RateLimiter } from './rate-limiter.js';
import { MAILER, PRISMA, REDIS } from './tokens.js';

@Global()
@Module({
  providers: [
    { provide: APP_CONFIG, useFactory: () => loadConfig() },
    {
      provide: PRISMA,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => createPrismaClient(config.DATABASE_URL),
    },
    {
      provide: REDIS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new Redis(config.REDIS_URL),
    },
    {
      provide: MAILER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new SmtpMailer(config.SMTP_URL, config.MAIL_FROM),
    },
    RateLimiter,
  ],
  exports: [APP_CONFIG, PRISMA, REDIS, MAILER, RateLimiter],
})
export class CoreModule implements OnApplicationShutdown {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await Promise.all([this.prisma.$disconnect(), this.redis.quit()]);
  }
}
