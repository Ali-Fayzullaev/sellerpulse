import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { PrismaClient } from '@sellerpulse/db';
import type { ConnectShopInput } from '@sellerpulse/shared';
import { PasswordService } from '../auth/password.service.js';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { PRISMA } from '../core/tokens.js';
import { ShopsService } from '../shops/shops.service.js';

/**
 * Keys of the fictional shops in the mock marketplaces (docs/mock-marketplaces.md).
 * They are not secrets: the mock accepts only these, real marketplaces reject them.
 */
export const DEMO_SHOPS: ConnectShopInput[] = [
  { marketplace: 'WB', apiKey: 'wb-demo-key-1' },
  { marketplace: 'OZON', clientId: '123456', apiKey: 'ozon-demo-key-0001' },
];

const RETRY_MS = 10_000;
const ATTEMPTS = 30;

/**
 * Demo mode: one shared account with fictional shops, so a visitor can log in at once.
 * Its password is reset to the public one at every start.
 */
@Injectable()
export class DemoService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DemoService.name);
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly passwords: PasswordService,
    private readonly shops: ShopsService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.DEMO_MODE) return;
    // In the background: the mock marketplaces may start after the api.
    void this.ensureWithRetry(1);
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private async ensureWithRetry(attempt: number): Promise<void> {
    if (this.stopped) return;
    try {
      await this.ensure();
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      if (attempt >= ATTEMPTS) {
        this.logger.error(`demo account not ready after ${attempt} attempts: ${reason}`);
        return;
      }
      this.logger.warn(`demo account: ${reason}, retry in ${RETRY_MS / 1000} s`);
      this.timer = setTimeout(() => void this.ensureWithRetry(attempt + 1), RETRY_MS);
    }
  }

  /** Creates the account and connects the shops it misses. Safe to run again. */
  async ensure(): Promise<void> {
    const email = this.config.DEMO_EMAIL;
    const passwordHash = await this.passwords.hash(this.config.DEMO_PASSWORD);
    const user = await this.prisma.user.upsert({
      where: { email },
      create: { email, passwordHash, emailVerifiedAt: new Date() },
      update: { passwordHash, emailVerifiedAt: new Date() },
    });
    const existing = await this.prisma.shop.findMany({
      where: { userId: user.id },
      select: { marketplace: true },
    });
    for (const shop of DEMO_SHOPS) {
      if (existing.some((s) => s.marketplace === shop.marketplace)) continue;
      await this.shops.connect(user.id, shop);
    }
    this.logger.log(`demo account ready: ${email}`);
  }
}
