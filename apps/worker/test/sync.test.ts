import { SecretBox } from '@sellerpulse/crypto';
import { createPrismaClient, Prisma, type SyncEntity } from '@sellerpulse/db';
import { buildOzonServer, buildWbServer, wbData } from '@sellerpulse/mock-marketplaces';
import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/sync/rate-limiter.js';
import { RetryableSyncError, SyncRunner, type RunResult } from '../src/sync/runner.js';
import { findDueSyncs } from '../src/sync/scheduler.js';

const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const DAY = 24 * 60 * 60_000;
const ORDER_PAGE = 500;

/** One clock for the mock server, our rate limiter and the runner. */
const clock = {
  t: NOW,
  now() {
    return this.t;
  },
  advance(ms: number) {
    this.t += ms;
  },
};

const env = process.env as Record<string, string>;
const prisma = createPrismaClient(env['DATABASE_URL']!);
const redis = new Redis(env['REDIS_URL']!, { maxRetriesPerRequest: null });
const secrets = new SecretBox(env['ENCRYPTION_KEY']!);
const ozon = buildOzonServer();
let mock: FastifyInstance;
let mockUrl: string;
let runner: SyncRunner;

const setMock = (state: object) =>
  fetch(`${mockUrl}/__mock/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(state),
  });

beforeAll(async () => {
  mock = buildWbServer({ clock, control: { rateLimits: true } });
  mockUrl = await mock.listen({ port: 0, host: '127.0.0.1' });
  runner = new SyncRunner({
    prisma,
    secrets,
    limiter: new RateLimiter(redis, clock),
    clock,
    ozonUrl: await ozon.listen({ port: 0, host: '127.0.0.1' }),
    wbUrls: {
      common: `${mockUrl}/common-api`,
      content: `${mockUrl}/content-api`,
      analytics: `${mockUrl}/seller-analytics-api`,
      feedbacks: `${mockUrl}/feedbacks-api`,
    },
    timeoutMs: 2000,
    intervalsMin: { PRODUCTS: 60, STOCKS: 30, ORDERS: 5, REVIEWS: 15 },
    orderFeedPage: ORDER_PAGE,
  });
});

afterAll(async () => {
  await mock.close();
  await ozon.close();
  await prisma.$disconnect();
  await redis.quit();
});

beforeEach(async () => {
  clock.t = NOW;
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "User" CASCADE');
  await redis.flushdb();
  await fetch(`${mockUrl}/__mock/reset`, { method: 'POST' });
  await setMock({ rateLimits: true });
});

async function createShop(
  apiKey = 'wb-demo-key-1',
  scopes = ['content', 'analytics', 'feedbacks'],
) {
  const user = await prisma.user.create({
    data: { email: `${randomUUID()}@example.test`, passwordHash: 'x', emailVerifiedAt: new Date() },
  });
  const id = randomUUID();
  await prisma.shop.create({
    data: {
      id,
      userId: user.id,
      marketplace: 'WB',
      name: 'Demo',
      apiKeyEnc: secrets.encrypt(apiKey, `shop:${id}`),
      keyFingerprint: secrets.fingerprint(apiKey),
      scopes,
    },
  });
  return id;
}

/** Runs until done, moving the clock forward over every rate-limit pause. */
async function runToEnd(shopId: string, entity: SyncEntity) {
  const results: RunResult[] = [];
  for (let i = 0; i < 50; i++) {
    const result = await runner.run(shopId, entity);
    results.push(result);
    if (result.kind !== 'delay') return results;
    clock.advance(result.delayMs);
  }
  throw new Error('sync did not finish');
}

const state = (shopId: string, entity: SyncEntity) =>
  prisma.syncState.findUniqueOrThrow({ where: { shopId_entity: { shopId, entity } } });

/** What the mock has for seller 1 at a moment: order-feed rows changed within 30 days. */
function expectedOrders(asOf: number, since: number) {
  const seller = wbData.WB_DEMO_SELLERS[0]!;
  return wbData
    .wbOrderPlans(seller, asOf)
    .map((p) => wbData.wbOrderAt(p, asOf))
    .filter((o) => Date.parse(o.updatedAt) >= since);
}

it('Ozon pages, quantities and repeated imports keep stable rows', async () => {
  const shopId = await createShop('ozon-demo-key-0001', []);
  await prisma.shop.update({
    where: { id: shopId },
    data: { marketplace: 'OZON', clientId: '123456' },
  });
  expect((await findDueSyncs(prisma, clock)).filter((s) => s.shopId === shopId)).toHaveLength(4);
  for (let pass = 0; pass < 2; pass++) {
    for (const entity of ['PRODUCTS', 'STOCKS', 'ORDERS', 'REVIEWS'] as const)
      expect(await runner.run(shopId, entity)).toEqual({ kind: 'done' });
    expect(await prisma.product.count({ where: { shopId } })).toBe(6);
    expect(await prisma.stock.count({ where: { shopId } })).toBe(6);
    expect(await prisma.review.count({ where: { shopId } })).toBe(6);
    expect(await prisma.order.count({ where: { shopId } })).toBeGreaterThan(480);
  }
  const orders = await prisma.order.findMany({ where: { shopId } });
  expect(orders.length).toBeLessThan(560);
  expect(orders.some((o) => o.status === 'BUYOUT')).toBe(true);
}, 30000);

describe('products', () => {
  it('loads all cards, then only changed ones', async () => {
    const shopId = await createShop();
    expect(await runToEnd(shopId, 'PRODUCTS')).toEqual([{ kind: 'done' }]);
    expect(await prisma.product.count({ where: { shopId } })).toBe(40);
    const first = await state(shopId, 'PRODUCTS');
    expect(first.status).toBe('OK');
    expect(first.cursor).toMatchObject({ updatedAt: expect.any(String), nmID: expect.any(Number) });

    const before = await prisma.product.findMany({
      where: { shopId },
      orderBy: { externalId: 'asc' },
    });
    clock.advance(DAY);
    await runToEnd(shopId, 'PRODUCTS');
    const after = await prisma.product.findMany({
      where: { shopId },
      orderBy: { externalId: 'asc' },
    });
    expect(after).toHaveLength(40);
    const changed = after.filter(
      (p, i) => p.sourceUpdatedAt.getTime() !== before[i]!.sourceUpdatedAt.getTime(),
    );
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.length).toBeLessThan(40);
  });
});

describe('stocks', () => {
  it('replaces the stock picture on every run', async () => {
    const shopId = await createShop();
    await runToEnd(shopId, 'STOCKS');
    const count = await prisma.stock.count({ where: { shopId } });
    expect(count).toBeGreaterThanOrEqual(40);
    clock.advance(DAY);
    await runToEnd(shopId, 'STOCKS');
    expect(await prisma.stock.count({ where: { shopId } })).toBe(count);
    expect(await prisma.stock.count({ where: { shopId, quantity: { lt: 5 } } })).toBeGreaterThan(0);
  });

  it('our limiter waits before WB would answer 429', async () => {
    const shopId = await createShop();
    expect((await runner.run(shopId, 'STOCKS')).kind).toBe('done');
    await prisma.syncState.update({
      where: { shopId_entity: { shopId, entity: 'STOCKS' } },
      data: { nextRunAt: new Date(clock.now()) },
    });
    const second = await runner.run(shopId, 'STOCKS');
    expect(second).toEqual({ kind: 'delay', delayMs: expect.any(Number) });
    expect((second as { delayMs: number }).delayMs).toBeGreaterThan(20_000);
  });
});

describe('orders', () => {
  it('loads 30 days in pages, pausing for the 1 request/minute limit, with no duplicates', async () => {
    const shopId = await createShop();
    const results = await runToEnd(shopId, 'ORDERS');
    const expected = expectedOrders(NOW, NOW - 30 * DAY);
    const pages = Math.ceil((expected.length + 1) / ORDER_PAGE);
    expect(results.filter((r) => r.kind === 'delay')).toHaveLength(pages - 1);
    expect(results.at(-1)).toEqual({ kind: 'done' });

    const stored = await prisma.order.findMany({ where: { shopId } });
    expect(stored).toHaveLength(expected.length);
    expect(new Set(stored.map((o) => o.externalId))).toEqual(new Set(expected.map((o) => o.srid)));
    expect((await state(shopId, 'ORDERS')).cursor).toEqual({ since: new Date(NOW).toISOString() });
  });

  it('a second run adds new orders and updates statuses, never duplicates', async () => {
    const shopId = await createShop();
    await runToEnd(shopId, 'ORDERS');
    const before = new Map(
      (await prisma.order.findMany({ where: { shopId } })).map((o) => [o.externalId, o.status]),
    );

    clock.advance(3 * DAY);
    await runToEnd(shopId, 'ORDERS');
    const after = await prisma.order.findMany({ where: { shopId } });
    const total = new Set([
      ...expectedOrders(NOW, NOW - 30 * DAY).map((o) => o.srid),
      ...expectedOrders(clock.now(), NOW - 10 * 60_000).map((o) => o.srid),
    ]);
    expect(after).toHaveLength(total.size);
    expect(after.length).toBeGreaterThan(before.size);
    const statusChanged = after.filter(
      (o) => before.has(o.externalId) && before.get(o.externalId) !== o.status,
    );
    expect(statusChanged.some((o) => o.status === 'BUYOUT')).toBe(true);
  });

  it('an older status never overwrites a newer one', async () => {
    const shopId = await createShop();
    await runToEnd(shopId, 'ORDERS');
    const order = await prisma.order.findFirstOrThrow({ where: { shopId, status: 'CREATED' } });
    const future = new Date(NOW + DAY);
    await prisma.order.update({
      where: { id: order.id },
      data: { status: 'BUYOUT', statusChangedAt: future },
    });

    await prisma.syncState.update({
      where: { shopId_entity: { shopId, entity: 'ORDERS' } },
      data: { cursor: Prisma.DbNull },
    });
    clock.advance(61_000);
    await runToEnd(shopId, 'ORDERS');
    const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(after.status).toBe('BUYOUT');
    expect(after.statusChangedAt).toEqual(future);
  });

  it('stores prices exactly', async () => {
    const shopId = await createShop();
    await runToEnd(shopId, 'ORDERS');
    const byId = new Map(expectedOrders(NOW, NOW - 30 * DAY).map((o) => [o.srid, o.sellerPrice]));
    const stored = await prisma.order.findMany({ where: { shopId }, take: 200 });
    for (const o of stored) expect(o.price.toNumber()).toBe(byId.get(o.externalId));
  });

  it('continues from the saved page after a 500 in the middle', async () => {
    const shopId = await createShop();
    const first = await runner.run(shopId, 'ORDERS');
    expect(first.kind).toBe('delay');
    const saved = (await state(shopId, 'ORDERS')).cursor as {
      run: { offset: number; snapshotTime: string };
    };
    expect(saved.run.offset).toBe(ORDER_PAGE);

    await setMock({ mode: 'error500' });
    clock.advance(61_000);
    await expect(runner.run(shopId, 'ORDERS')).rejects.toBeInstanceOf(RetryableSyncError);
    const failed = await state(shopId, 'ORDERS');
    expect(failed.status).toBe('ERROR');
    expect(failed.lastError).toBe('Маркетплейс не отвечает, повторим позже');
    expect(failed.cursor).toEqual(saved);

    await setMock({ mode: 'normal' });
    clock.advance(61_000);
    await runToEnd(shopId, 'ORDERS');
    // Same snapshot as before the failure: exactly the orders that existed at that moment.
    const snapshot = Date.parse(saved.run.snapshotTime);
    expect(await prisma.order.count({ where: { shopId } })).toBe(
      expectedOrders(snapshot, NOW - 30 * DAY).length,
    );
    expect((await state(shopId, 'ORDERS')).status).toBe('OK');
  });

  it('a 429 from WB pauses the job for X-Ratelimit-Retry and blocks our limiter', async () => {
    const shopId = await createShop();
    await setMock({ mode: 'error429' });
    expect(await runner.run(shopId, 'ORDERS')).toEqual({ kind: 'delay', delayMs: 1000 });
    expect((await state(shopId, 'ORDERS')).status).toBe('RUNNING');

    await setMock({ mode: 'normal' });
    const blocked = await runner.run(shopId, 'ORDERS');
    expect(blocked.kind).toBe('delay'); // our limiter, no request sent
    clock.advance(61_000);
    expect((await runToEnd(shopId, 'ORDERS')).at(-1)).toEqual({ kind: 'done' });
  });

  it('flaky marketplace: retries end with complete, duplicate-free data', async () => {
    const shopId = await createShop();
    await setMock({ mode: 'flaky', failRate: 0.4 });
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        const result = await runner.run(shopId, 'ORDERS');
        if (result.kind === 'done') break;
        if (result.kind === 'delay') clock.advance(result.delayMs);
      } catch (error) {
        expect(error).toBeInstanceOf(RetryableSyncError);
        clock.advance(10_000);
      }
    }
    expect((await state(shopId, 'ORDERS')).status).toBe('OK');
    const stored = await prisma.order.count({ where: { shopId } });
    const distinct = await prisma.order.groupBy({ by: ['externalId'], where: { shopId } });
    expect(distinct).toHaveLength(stored);
    expect(stored).toBeGreaterThan(expectedOrders(NOW, NOW - 30 * DAY).length - 1);
  });
});

describe('reviews', () => {
  it('stores unanswered and answered reviews', async () => {
    const shopId = await createShop();
    await runToEnd(shopId, 'REVIEWS');
    const unanswered = await prisma.review.count({ where: { shopId, answered: false } });
    const answered = await prisma.review.count({ where: { shopId, answered: true } });
    const seller = wbData.WB_DEMO_SELLERS[0]!;
    const plans = wbData.wbFeedbackPlans(seller, NOW);
    expect(unanswered).toBe(
      plans.filter((f) => f.answeredAt === null || f.answeredAt > NOW).length,
    );
    expect(answered).toBeGreaterThan(0);
    expect(await prisma.review.count({ where: { shopId, rating: { lte: 2 } } })).toBeGreaterThan(0);
  });

  it('marks reviews answered later', async () => {
    const shopId = await createShop();
    await runToEnd(shopId, 'REVIEWS');
    const openBefore = await prisma.review.count({ where: { shopId, answered: false } });
    clock.advance(2 * DAY);
    await runToEnd(shopId, 'REVIEWS');
    const seller = wbData.WB_DEMO_SELLERS[0]!;
    const stillOpen = wbData
      .wbFeedbackPlans(seller, clock.now())
      .filter((f) => f.answeredAt === null || f.answeredAt > clock.now()).length;
    expect(await prisma.review.count({ where: { shopId, answered: false } })).toBe(stillOpen);
    expect(openBefore).toBeGreaterThan(0);
  });

  it('skips reviews when the key has no feedbacks category', async () => {
    const shopId = await createShop('wb-demo-key-no-feedbacks', ['content', 'analytics']);
    expect((await runner.run(shopId, 'REVIEWS')).kind).toBe('skipped');
    expect((await state(shopId, 'REVIEWS')).lastError).toContain('Отзывы');
  });
});

describe('invalid key', () => {
  it('marks the shop INVALID_KEY and stops scheduling it', async () => {
    const shopId = await createShop();
    await setMock({ mode: 'invalidKey' });
    expect((await runner.run(shopId, 'PRODUCTS')).kind).toBe('skipped');
    expect((await prisma.shop.findUniqueOrThrow({ where: { id: shopId } })).status).toBe(
      'INVALID_KEY',
    );
    expect((await state(shopId, 'PRODUCTS')).status).toBe('ERROR');
    expect(await findDueSyncs(prisma, clock)).toEqual([]);
  });
});

describe('scheduler', () => {
  it('a new shop is due for all data kinds, then waits for its interval', async () => {
    const shopId = await createShop();
    const due = await findDueSyncs(prisma, clock);
    expect(due.map((d) => d.entity).sort()).toEqual(['ORDERS', 'PRODUCTS', 'REVIEWS', 'STOCKS']);

    for (const entity of ['PRODUCTS', 'STOCKS', 'ORDERS', 'REVIEWS'] as const)
      await runToEnd(shopId, entity);
    expect(await findDueSyncs(prisma, clock)).toEqual([]);

    clock.advance(16 * 60_000);
    const later = (await findDueSyncs(prisma, clock)).map((d) => d.entity).sort();
    expect(later).toEqual(['ORDERS', 'REVIEWS']);
  });

  it('does not queue a sync that is already running', async () => {
    const shopId = await createShop();
    await prisma.syncState.create({
      data: { shopId, entity: 'ORDERS', status: 'RUNNING', nextRunAt: new Date(NOW - 1000) },
    });
    const due = await findDueSyncs(prisma, clock);
    expect(due.find((d) => d.entity === 'ORDERS')).toBeUndefined();
  });
});
