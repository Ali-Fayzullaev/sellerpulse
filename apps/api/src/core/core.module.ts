import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { SecretBox } from '@sellerpulse/crypto';
import { createPrismaClient, type PrismaClient } from '@sellerpulse/db';
import { Redis } from 'ioredis';
import { APP_CONFIG, loadConfig, type AppConfig } from '../config.js';
import { DroppingMailer, SmtpMailer } from './mailer.js';
import { MarketplaceClients } from './marketplaces.js';
import { RateLimiter } from './rate-limiter.js';
import { CLOCK, MAILER, MARKETPLACES, PRISMA, REDIS, SECRET_BOX, type Clock } from './tokens.js';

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
      useFactory: (config: AppConfig) =>
        config.SMTP_URL ? new SmtpMailer(config.SMTP_URL, config.MAIL_FROM) : new DroppingMailer(),
    },
    {
      provide: SECRET_BOX,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new SecretBox(config.ENCRYPTION_KEY),
    },
    {
      provide: MARKETPLACES,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new MarketplaceClients(config),
    },
    { provide: CLOCK, useValue: { now: () => new Date() } satisfies Clock },
    RateLimiter,
  ],
  exports: [CLOCK, APP_CONFIG, PRISMA, REDIS, MAILER, SECRET_BOX, MARKETPLACES, RateLimiter],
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
