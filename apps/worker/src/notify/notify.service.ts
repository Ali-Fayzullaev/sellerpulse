import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import type { PrismaClient } from '@sellerpulse/db';
import type { Redis } from 'ioredis';
import { loadConfig, type WorkerConfig } from '../config.js';
import { PRISMA, REDIS } from '../redis.js';
import { systemClock } from '../sync/clock.js';
import { TelegramPoller } from './poller.js';
import { NotificationSender } from './sender.js';
import { TelegramClient } from './telegram-client.js';

/** Telegram: long polling for /start and /stop, and the outbox sender. */
@Injectable()
export class NotifyService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(NotifyService.name);
  private readonly config: WorkerConfig = loadConfig();
  private poller?: TelegramPoller;
  private timer?: NodeJS.Timeout;
  private sending?: Promise<unknown>;

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
  ) {}

  onApplicationBootstrap(): void {
    const c = this.config;
    if (c.TELEGRAM_MODE === 'off' || !c.TELEGRAM_BOT_TOKEN) {
      this.logger.log('telegram is off (no TELEGRAM_BOT_TOKEN or TELEGRAM_MODE=off)');
      return;
    }
    const telegram = new TelegramClient({
      apiUrl: c.TELEGRAM_API_URL,
      token: c.TELEGRAM_BOT_TOKEN,
    });
    const deps = { prisma: this.prisma, telegram, clock: systemClock };
    this.poller = new TelegramPoller({ redis: this.redis, telegram, bot: deps });
    this.poller.start();

    const sender = new NotificationSender(deps);
    this.timer = setInterval(() => {
      if (this.sending) return; // the previous pass is still running
      this.sending = sender
        .tick()
        .then((n) => n > 0 && this.logger.log(`sent ${n} telegram messages`))
        .catch((error: unknown) =>
          this.logger.error(`sender failed: ${error instanceof Error ? error.message : 'unknown'}`),
        )
        .finally(() => {
          this.sending = undefined;
        });
    }, c.NOTIFY_TICK_MS);
    // The address, but never the token.
    this.logger.log(`telegram polling started, api ${new URL(c.TELEGRAM_API_URL).origin}`);
  }

  async beforeApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.sending;
    await this.poller?.stop();
  }
}
