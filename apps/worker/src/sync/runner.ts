import { syncOzon } from './ozon-sync.js';
import { Logger } from '@nestjs/common';
import type { SecretBox } from '@sellerpulse/crypto';
import { Prisma, type PrismaClient, type SyncEntity } from '@sellerpulse/db';
import { MarketplaceError, OzonClient, WbClient, type WbUrls } from '@sellerpulse/marketplaces';
import type { Clock } from './clock.js';
import { SyncDelay } from './errors.js';
import type { RateLimiter } from './rate-limiter.js';
import {
  syncWbOrders,
  syncWbProducts,
  syncWbReviews,
  syncWbStocks,
  type WbSyncContext,
} from './wb-sync.js';

export const SYNC_ENTITIES: SyncEntity[] = ['PRODUCTS', 'STOCKS', 'ORDERS', 'REVIEWS'];

export type RunResult =
  | { kind: 'done' }
  /** Rate limit: run the same job again after delayMs; progress is saved. */
  | { kind: 'delay'; delayMs: number }
  /** Nothing to do or a permanent problem; do not retry. */
  | { kind: 'skipped'; reason: string };

/** Temporary failure (5xx, timeout): the queue retries with backoff. */
export class RetryableSyncError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RetryableSyncError';
  }
}

export interface SyncRunnerOptions {
  prisma: PrismaClient;
  secrets: SecretBox;
  limiter: RateLimiter;
  clock: Clock;
  wbUrls: WbUrls;
  ozonUrl?: string;
  timeoutMs: number;
  intervalsMin: Record<SyncEntity, number>;
  orderFeedPage: number;
  /** Called after a successful sync, e.g. to find events for notifications. */
  onSynced?: (shopId: string, entity: SyncEntity) => Promise<unknown>;
}

const SYNC_FN = {
  PRODUCTS: syncWbProducts,
  STOCKS: syncWbStocks,
  ORDERS: syncWbOrders,
  REVIEWS: syncWbReviews,
} satisfies Record<SyncEntity, (ctx: WbSyncContext) => Promise<void>>;

/** Runs one kind of data for one shop and records the outcome in SyncState. */
export class SyncRunner {
  private readonly logger = new Logger(SyncRunner.name);

  constructor(private readonly o: SyncRunnerOptions) {}

  /** The data is saved already: a failure here is logged and does not fail the sync. */
  private async afterSync(shopId: string, entity: SyncEntity): Promise<void> {
    if (!this.o.onSynced) return;
    try {
      await this.o.onSynced(shopId, entity);
    } catch (error) {
      this.logger.error(
        `after-sync ${entity} ${shopId}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  async run(shopId: string, entity: SyncEntity): Promise<RunResult> {
    const { prisma, clock } = this.o;
    const shop = await prisma.shop.findUnique({ where: { id: shopId } });
    if (!shop) return { kind: 'skipped', reason: 'shop deleted' };
    if (shop.status !== 'ACTIVE') return { kind: 'skipped', reason: 'shop key is invalid' };

    const now = () => new Date(clock.now());
    const where = { shopId_entity: { shopId, entity } };
    const nextRunAt = () => new Date(clock.now() + this.o.intervalsMin[entity] * 60_000);

    if (shop.marketplace === 'WB' && entity === 'REVIEWS' && !shop.scopes.includes('feedbacks')) {
      await prisma.syncState.upsert({
        where,
        create: {
          shopId,
          entity,
          status: 'ERROR',
          lastError: 'У ключа нет категории «Отзывы»',
          lastErrorAt: now(),
          nextRunAt: nextRunAt(),
        },
        update: {
          status: 'ERROR',
          lastError: 'У ключа нет категории «Отзывы»',
          lastErrorAt: now(),
          nextRunAt: nextRunAt(),
        },
      });
      return { kind: 'skipped', reason: 'no feedbacks scope' };
    }

    const state = await prisma.syncState.upsert({
      where,
      create: { shopId, entity, status: 'RUNNING', lastStartedAt: now() },
      update: { status: 'RUNNING', lastStartedAt: now() },
    });

    const apiKey = this.o.secrets.decrypt(shop.apiKeyEnc, `shop:${shop.id}`);
    const client = new WbClient({
      urls: this.o.wbUrls,
      apiKey,
      timeoutMs: this.o.timeoutMs,
    });
    const ctx: WbSyncContext = {
      prisma,
      shopId,
      client,
      limiter: this.o.limiter,
      limiterKey: shop.keyFingerprint,
      clock,
      cursor: state.cursor,
      orderFeedPage: this.o.orderFeedPage,
      saveCursor: async (cursor) => {
        await prisma.syncState.update({
          where,
          data: { cursor: cursor ?? Prisma.DbNull },
        });
      },
    };

    const fail = (message: string) =>
      prisma.syncState.update({
        where,
        data: { status: 'ERROR', lastError: message, lastErrorAt: now(), nextRunAt: nextRunAt() },
      });

    try {
      if (shop.marketplace === 'OZON') {
        if (!this.o.ozonUrl || !shop.clientId) throw new Error('Missing Ozon configuration');
        await syncOzon(
          prisma,
          new OzonClient({
            clientId: shop.clientId,
            apiKey,
            url: this.o.ozonUrl,
            timeoutMs: this.o.timeoutMs,
          }),
          shopId,
          entity,
          now(),
        );
      } else await SYNC_FN[entity](ctx);
      await prisma.syncState.update({
        where,
        data: { status: 'OK', lastSuccessAt: now(), lastError: null, nextRunAt: nextRunAt() },
      });
      await this.afterSync(shopId, entity);
      return { kind: 'done' };
    } catch (error) {
      if (error instanceof SyncDelay) {
        // Still RUNNING: the job continues from the saved cursor after the pause.
        return { kind: 'delay', delayMs: error.delayMs };
      }
      if (error instanceof MarketplaceError) {
        if (shop.marketplace === 'OZON' && error.kind === 'rate_limit')
          return { kind: 'delay', delayMs: (error.retryAfterSec ?? 60) * 1000 };
        if (shop.marketplace === 'OZON' && error.status === 403 && entity !== 'PRODUCTS') {
          await fail('Проверьте доступ к разделу в Ozon и подписку магазина');
          return { kind: 'skipped', reason: 'insufficient permissions' };
        }
        if (error.kind === 'auth') {
          await prisma.shop.update({ where: { id: shopId }, data: { status: 'INVALID_KEY' } });
          await fail('Маркетплейс не принял ключ. Подключите магазин заново.');
          return { kind: 'skipped', reason: 'key rejected' };
        }
        if (error.kind === 'unavailable') {
          await fail('Маркетплейс не отвечает, повторим позже');
          throw new RetryableSyncError(error.message);
        }
        await fail('Маркетплейс отклонил запрос');
        this.logger.error(`${entity} ${shopId}: ${error.message}`);
        return { kind: 'skipped', reason: 'bad request' };
      }
      // A bug or a database problem: keep details in logs, show a neutral text to the seller.
      await fail('Внутренняя ошибка синхронизации');
      this.logger.error(
        `${entity} ${shopId}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      throw error;
    }
  }
}
