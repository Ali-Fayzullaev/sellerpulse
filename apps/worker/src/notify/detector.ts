import { Prisma, type NotificationKind, type PrismaClient, type SyncEntity } from '@sellerpulse/db';
import { LOW_STOCK_THRESHOLD, sendAfterQuietHours } from '@sellerpulse/shared';
import type { Clock } from '../sync/clock.js';

const HOUR = 60 * 60_000;
/** Older events are not "new": e.g. after the worker was down for a day. */
const ORDER_WINDOW_MS = 24 * HOUR;
const REVIEW_WINDOW_MS = 7 * 24 * HOUR;
const MAX_PER_RUN = 500;
export const BAD_REVIEW_MAX_RATING = 2;

export interface OrderPayload {
  shopName: string;
  title: string;
  article: string;
  price: number;
  orderedAt: string;
}
export interface LowStockPayload {
  shopName: string;
  title: string;
  article: string;
  quantity: number;
}
export interface ReviewPayload {
  shopName: string;
  productName: string;
  rating: number;
  text: string;
  authorName: string;
}

interface Owner {
  userId: string;
  timezone: string;
  shopName: string;
  shopCreatedAt: Date;
  linkedAt: Date | null;
  notifyNewOrders: boolean;
  notifyLowStock: boolean;
  notifyBadReviews: boolean;
}

/**
 * Finds new events of a shop after a successful sync and puts them into the
 * Notification outbox. Nothing is sent here; the sender does that.
 *
 * "New" means after the shop was connected and after Telegram was linked, so
 * connecting a shop never floods the chat with its whole history.
 */
export async function detectEvents(
  prisma: PrismaClient,
  clock: Clock,
  shopId: string,
  entity: SyncEntity,
): Promise<number> {
  const owner = await loadOwner(prisma, shopId);
  if (!owner) return 0;
  const now = new Date(clock.now());

  // Low-stock episodes are tracked even without Telegram, so linking later does not
  // report products that were already low. Checked after products too: on a new shop
  // stocks may finish first, before the products they belong to are saved.
  if (entity === 'STOCKS' || entity === 'PRODUCTS') {
    const fresh = await markLowStock(prisma, shopId, now);
    if (!owner.linkedAt || !owner.notifyLowStock) return 0;
    return save(prisma, owner, 'LOW_STOCK', now, fresh);
  }
  if (!owner.linkedAt) return 0;
  const since = (windowMs: number) =>
    new Date(
      Math.max(owner.shopCreatedAt.getTime(), owner.linkedAt!.getTime(), now.getTime() - windowMs),
    );

  if (entity === 'ORDERS' && owner.notifyNewOrders) {
    const rows = await prisma.$queryRaw<({ id: string } & OrderPayload)[]>`
      SELECT o."id", coalesce(p."title", 'Товар ' || o."productExternalId") AS title,
             coalesce(p."article", o."productExternalId") AS article,
             o."price"::float8 AS price, to_char(o."orderedAt", 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "orderedAt"
      FROM "Order" o
      LEFT JOIN "Product" p ON p."shopId" = o."shopId" AND p."externalId" = o."productExternalId"
      WHERE o."shopId" = ${shopId}::uuid AND o."orderedAt" >= ${since(ORDER_WINDOW_MS)}
        AND NOT EXISTS (SELECT 1 FROM "Notification" n WHERE n."dedupeKey" = 'order:' || o."id")
      ORDER BY o."orderedAt"
      LIMIT ${MAX_PER_RUN}`;
    return save(
      prisma,
      owner,
      'NEW_ORDER',
      now,
      rows.map(({ id, ...p }) => ({
        key: `order:${id}`,
        payload: { ...p, shopName: owner.shopName },
      })),
    );
  }

  if (entity === 'REVIEWS' && owner.notifyBadReviews) {
    const rows = await prisma.$queryRaw<({ id: string } & Omit<ReviewPayload, 'shopName'>)[]>`
      SELECT r."id", r."productName" AS "productName", r."rating", r."text", r."authorName" AS "authorName"
      FROM "Review" r
      WHERE r."shopId" = ${shopId}::uuid AND r."rating" <= ${BAD_REVIEW_MAX_RATING}
        AND r."publishedAt" >= ${since(REVIEW_WINDOW_MS)}
        AND NOT EXISTS (SELECT 1 FROM "Notification" n WHERE n."dedupeKey" = 'review:' || r."id")
      ORDER BY r."publishedAt"
      LIMIT ${MAX_PER_RUN}`;
    return save(
      prisma,
      owner,
      'BAD_REVIEW',
      now,
      rows.map(({ id, ...p }) => ({
        key: `review:${id}`,
        payload: { ...p, shopName: owner.shopName },
      })),
    );
  }
  return 0;
}

async function loadOwner(prisma: PrismaClient, shopId: string): Promise<Owner | null> {
  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    select: {
      name: true,
      createdAt: true,
      user: {
        select: {
          id: true,
          timezone: true,
          notifyNewOrders: true,
          notifyLowStock: true,
          notifyBadReviews: true,
          telegram: { select: { linkedAt: true } },
        },
      },
    },
  });
  if (!shop) return null;
  const { user } = shop;
  return {
    userId: user.id,
    timezone: user.timezone,
    shopName: shop.name,
    shopCreatedAt: shop.createdAt,
    linkedAt: user.telegram?.linkedAt ?? null,
    notifyNewOrders: user.notifyNewOrders,
    notifyLowStock: user.notifyLowStock,
    notifyBadReviews: user.notifyBadReviews,
  };
}

/**
 * Starts a low-stock episode for products whose total stock fell to the threshold,
 * and ends it for products that were restocked. Returns the episodes that just started.
 * Products without any stock rows are left alone: we know nothing about them.
 */
async function markLowStock(prisma: PrismaClient, shopId: string, now: Date) {
  const totals = Prisma.sql`
    SELECT p."id", sum(s."quantity")::int AS quantity
    FROM "Product" p
    JOIN "Stock" s ON s."shopId" = p."shopId" AND s."productExternalId" = p."externalId"
    WHERE p."shopId" = ${shopId}::uuid
    GROUP BY p."id"`;

  await prisma.$executeRaw`
    UPDATE "Product" p SET "lowStockSince" = NULL
    FROM (${totals}) t
    WHERE p."id" = t."id" AND t.quantity > ${LOW_STOCK_THRESHOLD} AND p."lowStockSince" IS NOT NULL`;

  const started = await prisma.$queryRaw<
    { id: string; title: string; article: string; quantity: number }[]
  >`
    UPDATE "Product" p SET "lowStockSince" = ${now}
    FROM (${totals}) t
    WHERE p."id" = t."id" AND t.quantity <= ${LOW_STOCK_THRESHOLD} AND p."lowStockSince" IS NULL
    RETURNING p."id", p."title", p."article", t.quantity`;

  // The episode start makes the key: low again after a restock is a new notification.
  return started.map(({ id, ...p }) => ({
    key: `low:${id}:${now.getTime()}`,
    payload: p,
  }));
}

async function save(
  prisma: PrismaClient,
  owner: Owner,
  kind: NotificationKind,
  now: Date,
  events: { key: string; payload: object }[],
): Promise<number> {
  if (events.length === 0) return 0;
  const sendAfter = sendAfterQuietHours(now, owner.timezone);
  const { count } = await prisma.notification.createMany({
    data: events.map((e) => ({
      userId: owner.userId,
      kind,
      dedupeKey: e.key,
      payload: { shopName: owner.shopName, ...e.payload } as Prisma.InputJsonObject,
      sendAfter,
    })),
    // Two runs that race on the same events: the unique key keeps one copy.
    skipDuplicates: true,
  });
  return count;
}
