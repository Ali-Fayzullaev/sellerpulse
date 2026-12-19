import { Prisma, type OrderStatus, type PrismaClient } from '@sellerpulse/db';
import { randomUUID } from 'node:crypto';
import {
  MarketplaceError,
  type WbCardsCursor,
  type WbClient,
  type WbFeedback,
  type WbFeedOrder,
  type WbOrderStatus,
} from '@sellerpulse/marketplaces';
import type { Clock } from './clock.js';
import { SyncDelay } from './errors.js';
import type { Limit, RateLimiter } from './rate-limiter.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** WB limits from docs/wb-api-v1.md, with a small safety margin on the interval. */
export const WB_LIMITS = {
  content: { intervalMs: 800, burst: 5 },
  stocks: { intervalMs: 21_000, burst: 1 },
  orderFeed: { intervalMs: 61_000, burst: 1 },
  feedbacks: { intervalMs: 350, burst: 6 },
} satisfies Record<string, Limit>;
export type WbLimitGroup = keyof typeof WB_LIMITS;

/** Short waits happen inside the job; longer ones park the job in the queue (SyncDelay). */
const MAX_INLINE_WAIT_MS = 2_000;
/** order-feed allows the last 31 days; we stay inside with a margin. */
const ORDER_HISTORY_MS = 30 * DAY;
/** Re-read a little before the last sync point: upserts make the overlap harmless. */
const OVERLAP_MS = 10 * MINUTE;
const REVIEW_HISTORY_MS = 90 * DAY;
const CARDS_PAGE = 100;
const STOCKS_PAGE = 250_000;
const FEEDBACKS_PAGE = 1000;

export interface WbSyncContext {
  prisma: PrismaClient;
  shopId: string;
  client: WbClient;
  limiter: RateLimiter;
  /** Rate limit bucket key: the same API key shares limits even across users. */
  limiterKey: string;
  clock: Clock;
  cursor: unknown;
  saveCursor(cursor: Prisma.InputJsonValue | null): Promise<void>;
  orderFeedPage: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits for our own limit, calls WB, and turns a 429 into a pause. */
async function call<T>(ctx: WbSyncContext, group: WbLimitGroup, fn: () => Promise<T>): Promise<T> {
  const limit = WB_LIMITS[group];
  const key = `wb:${ctx.limiterKey}:${group}`;
  const wait = await ctx.limiter.take(key, limit);
  if (wait > MAX_INLINE_WAIT_MS) throw new SyncDelay(wait);
  if (wait > 0) await sleep(wait);
  try {
    return await fn();
  } catch (error) {
    if (error instanceof MarketplaceError && error.kind === 'rate_limit') {
      const pauseMs = (error.retryAfterSec ?? 60) * 1000;
      await ctx.limiter.block(key, limit, pauseMs);
      throw new SyncDelay(pauseMs);
    }
    throw error;
  }
}

// ---------- products ----------

export async function syncWbProducts(ctx: WbSyncContext): Promise<void> {
  let cursor = (ctx.cursor ?? {}) as WbCardsCursor;
  for (;;) {
    const page = await call(ctx, 'content', () => ctx.client.cardsList(cursor, CARDS_PAGE));
    if (page.cards.length > 0) {
      await ctx.prisma.$transaction(
        page.cards.map((card) => {
          const data = {
            article: card.vendorCode,
            title: card.title ?? card.vendorCode,
            brand: card.brand ?? '',
            subjectName: card.subjectName ?? '',
            imageUrl: card.photos?.[0]?.c246x328 ?? card.photos?.[0]?.big ?? null,
            sourceUpdatedAt: new Date(card.updatedAt),
          };
          return ctx.prisma.product.upsert({
            where: { shopId_externalId: { shopId: ctx.shopId, externalId: String(card.nmID) } },
            create: { shopId: ctx.shopId, externalId: String(card.nmID), ...data },
            update: data,
          });
        }),
      );
      cursor = { updatedAt: page.cursor.updatedAt, nmID: page.cursor.nmID };
      // Saved after every page: a restart continues from here.
      await ctx.saveCursor({ updatedAt: cursor.updatedAt ?? null, nmID: cursor.nmID ?? 0 });
    }
    if (page.cursor.total < CARDS_PAGE) return;
  }
}

// ---------- stocks ----------

/** The stock report is a full picture, so it replaces the old rows in one transaction. */
export async function syncWbStocks(ctx: WbSyncContext): Promise<void> {
  const items = await call(ctx, 'stocks', () => ctx.client.stocks(0, STOCKS_PAGE));
  if (items.length >= STOCKS_PAGE) {
    // More than 250 000 rows would need paging; far beyond what v1 targets.
    throw new Error('stock report has more rows than one page');
  }
  const syncedAt = new Date(ctx.clock.now());
  await ctx.prisma.$transaction([
    ctx.prisma.stock.deleteMany({ where: { shopId: ctx.shopId } }),
    ctx.prisma.stock.createMany({
      data: items.map((item) => ({
        shopId: ctx.shopId,
        productExternalId: String(item.nmId),
        sizeExternalId: String(item.chrtId),
        warehouseId: String(item.warehouseId),
        warehouseName: item.warehouseName,
        quantity: item.quantity,
        inWayToClient: item.inWayToClient,
        inWayFromClient: item.inWayFromClient,
        syncedAt,
      })),
    }),
  ]);
}

// ---------- orders (and sales: status buyout) ----------

const STATUS: Record<WbOrderStatus, OrderStatus> = {
  created: 'CREATED',
  buyout: 'BUYOUT',
  cancel: 'CANCEL',
  return: 'RETURN',
  returnDefective: 'RETURN_DEFECTIVE',
};

/** Rows per INSERT: 15 parameters each stays far below the Postgres limit of 65535. */
const ORDER_UPSERT_CHUNK = 1000;

/**
 * One INSERT ... ON CONFLICT per chunk instead of one query per order.
 * srid is unique per shop, so a repeated order updates its row and never creates a second one.
 * The WHERE keeps an older status from overwriting a newer one.
 */
async function upsertOrders(ctx: WbSyncContext, orders: WbFeedOrder[], currency: string) {
  for (let i = 0; i < orders.length; i += ORDER_UPSERT_CHUNK) {
    const rows = orders.slice(i, i + ORDER_UPSERT_CHUNK).map(
      (o) => Prisma.sql`(
        ${randomUUID()}::uuid, ${ctx.shopId}::uuid, ${o.srid}, ${String(o.nmId)}, ${String(o.chrtId)},
        ${STATUS[o.status]}::"OrderStatus", ${o.cancelType ?? null}, ${o.sellerPrice}::numeric(12,2), ${currency},
        ${new Date(o.createdAt)}, ${new Date(o.updatedAt)}, ${o.warehouseName}, ${o.destinationCity}, ${o.isB2b}, now()
      )`,
    );
    await ctx.prisma.$executeRaw`
      INSERT INTO "Order" ("id", "shopId", "externalId", "productExternalId", "sizeExternalId",
        "status", "cancelType", "price", "currency", "orderedAt", "statusChangedAt",
        "warehouseName", "destinationCity", "isB2b", "syncedAt")
      VALUES ${Prisma.join(rows)}
      ON CONFLICT ("shopId", "externalId") DO UPDATE SET
        "status" = EXCLUDED."status",
        "cancelType" = EXCLUDED."cancelType",
        "price" = EXCLUDED."price",
        "statusChangedAt" = EXCLUDED."statusChangedAt",
        "warehouseName" = EXCLUDED."warehouseName",
        "destinationCity" = EXCLUDED."destinationCity",
        "isB2b" = EXCLUDED."isB2b",
        "syncedAt" = now()
      WHERE "Order"."statusChangedAt" <= EXCLUDED."statusChangedAt"`;
  }
}

interface OrdersCursor {
  /** Everything with a status change before this moment is already stored. */
  since?: string;
  /** A selection in progress: same snapshot, next offset. */
  run?: { start: string; snapshotTime?: string; offset: number };
}

export async function syncWbOrders(ctx: WbSyncContext): Promise<void> {
  const cursor = { ...((ctx.cursor ?? {}) as OrdersCursor) };
  const now = ctx.clock.now();
  if (!cursor.run) {
    const oldest = now - ORDER_HISTORY_MS;
    const since = cursor.since ? Date.parse(cursor.since) - OVERLAP_MS : oldest;
    cursor.run = { start: new Date(Math.max(since, oldest)).toISOString(), offset: 0 };
  }

  for (;;) {
    const run = cursor.run!;
    const page = await call(ctx, 'orderFeed', () =>
      ctx.client.orderFeed({
        start: run.start,
        snapshotTime: run.snapshotTime,
        offset: run.offset,
        limit: ctx.orderFeedPage,
      }),
    );

    await upsertOrders(ctx, page.orders, page.currency);

    run.snapshotTime = page.snapshotTime;
    run.offset += page.orders.length;
    if (page.orders.length < ctx.orderFeedPage) {
      await ctx.saveCursor({ since: page.snapshotTime });
      return;
    }
    await ctx.saveCursor({ ...(cursor.since ? { since: cursor.since } : {}), run: { ...run } });
  }
}

// ---------- reviews ----------

interface ReviewsCursor {
  /** Unix seconds: answered reviews created after this are fetched again. */
  answeredSince?: number;
}

function reviewData(f: WbFeedback, answered: boolean) {
  return {
    productExternalId: String(f.productDetails.nmId),
    productName: f.productDetails.productName,
    rating: f.productValuation,
    text: f.text ?? '',
    pros: f.pros ?? '',
    cons: f.cons ?? '',
    authorName: f.userName ?? '',
    answered,
    answerText: f.answer?.text ?? null,
    publishedAt: new Date(f.createdDate),
  };
}

async function upsertReviews(ctx: WbSyncContext, feedbacks: WbFeedback[], answered: boolean) {
  if (feedbacks.length === 0) return;
  await ctx.prisma.$transaction(
    feedbacks.map((f) => {
      const data = reviewData(f, answered);
      return ctx.prisma.review.upsert({
        where: { shopId_externalId: { shopId: ctx.shopId, externalId: f.id } },
        create: { shopId: ctx.shopId, externalId: f.id, ...data },
        update: data,
      });
    }),
  );
}

export async function syncWbReviews(ctx: WbSyncContext): Promise<void> {
  const cursor = (ctx.cursor ?? {}) as ReviewsCursor;
  const startedAt = Math.floor(ctx.clock.now() / 1000);

  // 1. All unanswered reviews: the list the seller works with.
  const unansweredIds: string[] = [];
  for (let skip = 0; ; skip += FEEDBACKS_PAGE) {
    const page = await call(ctx, 'feedbacks', () =>
      ctx.client.feedbacks({ isAnswered: false, take: FEEDBACKS_PAGE, skip, order: 'dateDesc' }),
    );
    await upsertReviews(ctx, page.feedbacks, false);
    unansweredIds.push(...page.feedbacks.map((f) => f.id));
    if (page.feedbacks.length < FEEDBACKS_PAGE) break;
  }

  // 2. Answered reviews created since the last run.
  const dateFrom = cursor.answeredSince ?? Math.floor((ctx.clock.now() - REVIEW_HISTORY_MS) / 1000);
  for (let skip = 0; ; skip += FEEDBACKS_PAGE) {
    const page = await call(ctx, 'feedbacks', () =>
      ctx.client.feedbacks({
        isAnswered: true,
        take: FEEDBACKS_PAGE,
        skip,
        order: 'dateAsc',
        dateFrom,
      }),
    );
    await upsertReviews(ctx, page.feedbacks, true);
    if (page.feedbacks.length < FEEDBACKS_PAGE) break;
  }

  // 3. Older reviews that left the unanswered list were answered meanwhile.
  await ctx.prisma.review.updateMany({
    where: { shopId: ctx.shopId, answered: false, externalId: { notIn: unansweredIds } },
    data: { answered: true },
  });

  await ctx.saveCursor({ answeredSince: startedAt - OVERLAP_MS / 1000 });
}
