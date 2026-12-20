import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { SecretBox } from '@sellerpulse/crypto';
import type { PrismaClient } from '@sellerpulse/db';
import type { Queue, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import { loadConfig, type WorkerConfig } from '../config.js';
import { detectEvents } from '../notify/detector.js';
import { PRISMA, REDIS } from '../redis.js';
import { systemClock } from './clock.js';
import { createSyncQueue, createSyncWorker, enqueueSync, type SyncJobData } from './queue.js';
import { RateLimiter } from './rate-limiter.js';
import { SyncRunner } from './runner.js';
import { findDueSyncs } from './scheduler.js';

/** Wires the scheduler tick, the queue and the runner together. */
@Injectable()
export class SyncService
  implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown
{
  private readonly logger = new Logger(SyncService.name);
  private readonly config: WorkerConfig = loadConfig();
  private queue?: Queue<SyncJobData>;
  private worker?: Worker<SyncJobData>;
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
  ) {}

  onApplicationBootstrap(): void {
    const c = this.config;
    const runner = new SyncRunner({
      prisma: this.prisma,
      secrets: new SecretBox(c.ENCRYPTION_KEY),
      limiter: new RateLimiter(this.redis, systemClock),
      clock: systemClock,
      ozonUrl: c.OZON_API_URL,
      wbUrls: {
        common: c.WB_COMMON_API_URL,
        content: c.WB_CONTENT_API_URL,
        analytics: c.WB_ANALYTICS_API_URL,
        feedbacks: c.WB_FEEDBACKS_API_URL,
      },
      timeoutMs: c.MARKETPLACE_TIMEOUT_MS,
      intervalsMin: {
        PRODUCTS: c.SYNC_INTERVAL_PRODUCTS_MIN,
        STOCKS: c.SYNC_INTERVAL_STOCKS_MIN,
        ORDERS: c.SYNC_INTERVAL_ORDERS_MIN,
        REVIEWS: c.SYNC_INTERVAL_REVIEWS_MIN,
      },
      orderFeedPage: c.WB_ORDER_FEED_PAGE,
      onSynced: (shopId, entity) => detectEvents(this.prisma, systemClock, shopId, entity),
    });
    this.queue = createSyncQueue(this.redis);
    this.worker = createSyncWorker(
      this.redis,
      (data) => runner.run(data.shopId, data.entity),
      c.SYNC_CONCURRENCY,
    );
    void this.tick();
    this.timer = setInterval(() => void this.tick(), c.SYNC_TICK_MS);
    this.logger.log(`sync started, tick every ${c.SYNC_TICK_MS} ms`);
  }

  private async tick(): Promise<void> {
    try {
      const due = await findDueSyncs(this.prisma, systemClock);
      for (const item of due) await enqueueSync(this.queue!, item);
      if (due.length > 0) this.logger.log(`queued ${due.length} sync jobs`);
    } catch (error) {
      this.logger.error(
        `scheduler tick failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  /** First stop taking work (all services), then close connections. */
  async beforeApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.worker?.close();
    await this.queue?.close();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.prisma.$disconnect();
    // Last: the queue and worker above use this connection.
    await this.redis.quit();
  }
}
