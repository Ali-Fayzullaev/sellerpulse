import { createPrismaClient } from '@sellerpulse/db';
import { buildTelegramServer } from '@sellerpulse/mock-marketplaces';
import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BOT_TEXT, handleUpdate } from '../src/notify/bot.js';
import { detectEvents } from '../src/notify/detector.js';
import { OFFSET_KEY, TelegramPoller } from '../src/notify/poller.js';
import { MAX_ATTEMPTS, NotificationSender } from '../src/notify/sender.js';
import { TelegramClient, type TelegramUpdate } from '../src/notify/telegram-client.js';

const TOKEN = '42:notify-test-token';
// 12:00 in Moscow.
const NOON_MSK = Date.parse('2026-12-19T09:00:00Z');
const HOUR = 3600_000;

const clock = {
  t: NOON_MSK,
  now() {
    return this.t;
  },
};
const env = process.env as Record<string, string>;
const prisma = createPrismaClient(env['DATABASE_URL']!);
const redis = new Redis(env['REDIS_URL']!, { maxRetriesPerRequest: null });
let tg: FastifyInstance;
let tgUrl: string;
let telegram: TelegramClient;
const noSleep = async () => undefined;

beforeAll(async () => {
  tg = buildTelegramServer({ token: TOKEN, maxPollSec: 1 });
  tgUrl = await tg.listen({ port: 0, host: '127.0.0.1' });
  telegram = new TelegramClient({ apiUrl: tgUrl, token: TOKEN, timeoutMs: 3000 });
});

afterAll(async () => {
  await tg.close();
  await prisma.$disconnect();
  await redis.quit();
});

beforeEach(async () => {
  clock.t = NOON_MSK;
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "User" CASCADE');
  await redis.flushdb();
  await fetch(`${tgUrl}/__mock/telegram/reset`, { method: 'POST' });
});

const deps = () => ({ prisma, telegram, clock });

async function sentTo(chatId: number): Promise<string[]> {
  const res = await fetch(`${tgUrl}/__mock/telegram/messages?chatId=${chatId}`);
  return ((await res.json()) as { messages: { text: string }[] }).messages.map((m) => m.text);
}

const setMode = (mode: string) =>
  fetch(`${tgUrl}/__mock/telegram/mode`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode }),
  });

async function createUser(timezone = 'Europe/Moscow') {
  return prisma.user.create({
    data: {
      email: `${randomUUID()}@example.test`,
      passwordHash: 'x',
      emailVerifiedAt: new Date(),
      timezone,
    },
  });
}

async function linkToken(userId: string, ttlMs = 15 * 60_000) {
  const token = randomBytes(32).toString('base64url');
  await prisma.telegramLinkToken.create({
    data: {
      userId,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(clock.now() + ttlMs),
    },
  });
  return token;
}

let updateId = 1;
const message = (
  chatId: number,
  text: string,
  type: 'private' | 'group' = 'private',
): TelegramUpdate => ({
  update_id: updateId++,
  message: {
    message_id: updateId,
    from: { id: chatId, is_bot: false, first_name: 'Тест', username: 'test_seller' },
    chat: { id: chatId, type, first_name: 'Тест', username: 'test_seller' },
    date: Math.floor(clock.now() / 1000),
    text,
  },
});

/** A user with a linked chat, a shop connected an hour ago and one product. */
async function seededShop(opts: { linked?: boolean; timezone?: string } = {}) {
  const user = await createUser(opts.timezone);
  const chatId = 700_000_000 + Math.floor(Math.random() * 1e6);
  if (opts.linked !== false) {
    await prisma.telegramLink.create({
      data: { userId: user.id, chatId: BigInt(chatId), linkedAt: new Date(clock.now() - HOUR) },
    });
  }
  const shopId = randomUUID();
  await prisma.shop.create({
    data: {
      id: shopId,
      userId: user.id,
      marketplace: 'WB',
      name: 'Магазин Тест',
      apiKeyEnc: 'x',
      keyFingerprint: randomUUID(),
      scopes: [],
      createdAt: new Date(clock.now() - HOUR),
    },
  });
  await prisma.product.create({
    data: {
      shopId,
      externalId: '100',
      article: 'ART-100',
      title: 'Тёплый рюкзак',
      brand: 'Пример',
      subjectName: 'Рюкзаки',
      sourceUpdatedAt: new Date(clock.now()),
    },
  });
  return { user, chatId, shopId };
}

let srid = 0;
const addOrder = (shopId: string, orderedAt: number, price = 1500) =>
  prisma.order.create({
    data: {
      shopId,
      externalId: `srid-${++srid}`,
      productExternalId: '100',
      status: 'CREATED',
      price,
      orderedAt: new Date(orderedAt),
      statusChangedAt: new Date(orderedAt),
    },
  });

const setStock = async (shopId: string, quantity: number) => {
  await prisma.stock.deleteMany({ where: { shopId } });
  await prisma.stock.create({
    data: {
      shopId,
      productExternalId: '100',
      sizeExternalId: '100-0',
      warehouseId: 'w1',
      warehouseName: 'Склад',
      quantity,
      inWayToClient: 0,
      inWayFromClient: 0,
    },
  });
};

describe('bot: linking a chat', () => {
  it('links the chat with a one-time /start token', async () => {
    const user = await createUser();
    const token = await linkToken(user.id);
    expect(await handleUpdate(deps(), message(123_456_789_012, `/start ${token}`))).toBe('linked');

    const link = await prisma.telegramLink.findUniqueOrThrow({ where: { userId: user.id } });
    expect(link.chatId).toBe(123_456_789_012n);
    expect(link.username).toBe('test_seller');
    expect(await sentTo(123_456_789_012)).toEqual([BOT_TEXT.linked]);

    // The same link from another chat does nothing.
    expect(await handleUpdate(deps(), message(999, `/start ${token}`))).toBe('bad link');
    expect(
      (await prisma.telegramLink.findUniqueOrThrow({ where: { userId: user.id } })).chatId,
    ).toBe(123_456_789_012n);
  });

  it('refuses expired, unknown and malformed tokens', async () => {
    const user = await createUser();
    const expired = await linkToken(user.id, -1000);
    expect(await handleUpdate(deps(), message(1, `/start ${expired}`))).toBe('bad link');
    expect(await handleUpdate(deps(), message(1, `/start ${'a'.repeat(43)}`))).toBe('bad link');
    expect(await handleUpdate(deps(), message(1, '/start ../../etc'))).toBe('bad link');
    expect(await prisma.telegramLink.count()).toBe(0);
    expect(await sentTo(1)).toEqual([BOT_TEXT.badLink, BOT_TEXT.badLink, BOT_TEXT.badLink]);
  });

  it('answers /start without a token, other text and group chats', async () => {
    expect(await handleUpdate(deps(), message(1, '/start'))).toBe('hello');
    expect(await handleUpdate(deps(), message(1, 'привет'))).toBe('help');
    const user = await createUser();
    const token = await linkToken(user.id);
    expect(await handleUpdate(deps(), message(-100, `/start ${token}`, 'group'))).toBe(
      'not private',
    );
    expect(await prisma.telegramLink.count()).toBe(0);
  });

  it('/stop unlinks the chat and skips waiting notifications', async () => {
    const { user, chatId } = await seededShop();
    await prisma.notification.create({
      data: {
        userId: user.id,
        kind: 'NEW_ORDER',
        dedupeKey: 'x',
        payload: {},
        sendAfter: new Date(),
      },
    });
    expect(await handleUpdate(deps(), message(chatId, '/stop'))).toBe('stopped');
    expect(await prisma.telegramLink.count()).toBe(0);
    expect((await prisma.notification.findFirstOrThrow()).status).toBe('SKIPPED');
    expect(await handleUpdate(deps(), message(chatId, '/stop'))).toBe('not linked');
  });
});

describe('poller', () => {
  it('handles each update once and keeps the offset in Redis', async () => {
    const user = await createUser();
    const token = await linkToken(user.id);
    await fetch(`${tgUrl}/__mock/telegram/user-message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chatId: 4242, text: `/start ${token}` }),
    });

    const poller = new TelegramPoller({ redis, telegram, bot: deps(), pollTimeoutSec: 0 });
    expect(await poller.pollOnce()).toBe(1);
    expect(await prisma.telegramLink.count()).toBe(1);
    expect(Number(await redis.get(OFFSET_KEY))).toBeGreaterThan(0);

    // A restarted poller starts from the saved offset: nothing is handled twice.
    const restarted = new TelegramPoller({ redis, telegram, bot: deps(), pollTimeoutSec: 0 });
    await poller.stop();
    expect(await restarted.pollOnce()).toBe(0);
    expect(await sentTo(4242)).toEqual([BOT_TEXT.linked]);
    await restarted.stop();
  });

  it('only one poller holds the lock', async () => {
    const a = new TelegramPoller({ redis, telegram, bot: deps(), pollTimeoutSec: 0 });
    const b = new TelegramPoller({ redis, telegram, bot: deps(), pollTimeoutSec: 0 });
    expect(await a.pollOnce()).toBe(0);
    expect(await b.pollOnce()).toBe(-1);
    await a.stop(); // releases the lock
    expect(await b.pollOnce()).toBe(0);
    await b.stop();
  });
});

describe('detector', () => {
  it('records orders placed after connecting and linking, once', async () => {
    const { user, shopId } = await seededShop();
    await addOrder(shopId, clock.now() - 2 * HOUR); // before the shop was connected
    const fresh = await addOrder(shopId, clock.now() - 10 * 60_000);

    expect(await detectEvents(prisma, clock, shopId, 'ORDERS')).toBe(1);
    expect(await detectEvents(prisma, clock, shopId, 'ORDERS')).toBe(0);
    const n = await prisma.notification.findFirstOrThrow({ where: { userId: user.id } });
    expect(n).toMatchObject({
      kind: 'NEW_ORDER',
      dedupeKey: `order:${fresh.id}`,
      status: 'PENDING',
    });
    expect(n.payload).toMatchObject({
      title: 'Тёплый рюкзак',
      article: 'ART-100',
      price: 1500,
      shopName: 'Магазин Тест',
    });
    expect(n.sendAfter.getTime()).toBe(clock.now());
  });

  it('records nothing when Telegram is not linked or the kind is off', async () => {
    const unlinked = await seededShop({ linked: false });
    await addOrder(unlinked.shopId, clock.now() - 60_000);
    expect(await detectEvents(prisma, clock, unlinked.shopId, 'ORDERS')).toBe(0);

    const off = await seededShop();
    await prisma.user.update({ where: { id: off.user.id }, data: { notifyNewOrders: false } });
    await addOrder(off.shopId, clock.now() - 60_000);
    expect(await detectEvents(prisma, clock, off.shopId, 'ORDERS')).toBe(0);
  });

  it('waits for the morning in the user timezone', async () => {
    clock.t = Date.parse('2026-12-19T20:30:00Z'); // 23:30 in Moscow
    const { shopId } = await seededShop();
    await addOrder(shopId, clock.now() - 60_000);
    await detectEvents(prisma, clock, shopId, 'ORDERS');
    const n = await prisma.notification.findFirstOrThrow();
    expect(n.sendAfter.toISOString()).toBe('2026-12-20T05:00:00.000Z'); // 08:00 Moscow
  });

  it('reports low stock once per episode', async () => {
    const { shopId } = await seededShop();
    await setStock(shopId, 3);
    expect(await detectEvents(prisma, clock, shopId, 'STOCKS')).toBe(1);
    expect(await detectEvents(prisma, clock, shopId, 'STOCKS')).toBe(0); // still low: no repeat

    await setStock(shopId, 40); // restocked: the episode ends
    expect(await detectEvents(prisma, clock, shopId, 'STOCKS')).toBe(0);
    clock.t += HOUR;
    await setStock(shopId, 0); // low again: a new episode
    expect(await detectEvents(prisma, clock, shopId, 'STOCKS')).toBe(1);
    const payloads = (await prisma.notification.findMany({ orderBy: { createdAt: 'asc' } })).map(
      (n) => n.payload,
    );
    expect(payloads).toEqual([
      expect.objectContaining({ quantity: 3, article: 'ART-100' }),
      expect.objectContaining({ quantity: 0 }),
    ]);
  });

  it('reports low stock when stocks were saved before their products', async () => {
    const { shopId } = await seededShop();
    await prisma.product.deleteMany({ where: { shopId } });
    await setStock(shopId, 2);
    expect(await detectEvents(prisma, clock, shopId, 'STOCKS')).toBe(0); // no product yet
    await prisma.product.create({
      data: {
        shopId,
        externalId: '100',
        article: 'ART-100',
        title: 'Тёплый рюкзак',
        brand: 'Пример',
        subjectName: 'Рюкзаки',
        sourceUpdatedAt: new Date(clock.now()),
      },
    });
    expect(await detectEvents(prisma, clock, shopId, 'PRODUCTS')).toBe(1);
    expect(await detectEvents(prisma, clock, shopId, 'STOCKS')).toBe(0); // same episode
  });

  it('does not report stock that was already low before Telegram was linked', async () => {
    const { user, chatId, shopId } = await seededShop({ linked: false });
    await setStock(shopId, 2);
    expect(await detectEvents(prisma, clock, shopId, 'STOCKS')).toBe(0);
    await prisma.telegramLink.create({ data: { userId: user.id, chatId: BigInt(chatId) } });
    expect(await detectEvents(prisma, clock, shopId, 'STOCKS')).toBe(0);
  });

  it('records reviews rated 1-2 only', async () => {
    const { shopId } = await seededShop();
    for (const [i, rating] of [1, 2, 3, 5].entries()) {
      await prisma.review.create({
        data: {
          shopId,
          externalId: `fb-${i}`,
          productExternalId: '100',
          productName: 'Тёплый рюкзак',
          rating,
          text: `Отзыв ${rating}`,
          pros: '',
          cons: '',
          authorName: 'Покупатель',
          answered: false,
          publishedAt: new Date(clock.now() - 30 * 60_000),
        },
      });
    }
    expect(await detectEvents(prisma, clock, shopId, 'REVIEWS')).toBe(2);
    const ratings = (await prisma.notification.findMany()).map(
      (n) => (n.payload as { rating: number }).rating,
    );
    expect(ratings.sort()).toEqual([1, 2]);
  });
});

describe('sender', () => {
  async function pendingOrders(count: number, opts: { timezone?: string } = {}) {
    const seeded = await seededShop(opts);
    for (let i = 0; i < count; i++)
      await addOrder(seeded.shopId, clock.now() - 60_000 * (i + 1), 1000 + i);
    await detectEvents(prisma, clock, seeded.shopId, 'ORDERS');
    return seeded;
  }

  it('sends one message per kind and marks the rows sent', async () => {
    const { chatId, shopId } = await pendingOrders(12);
    await setStock(shopId, 1);
    await detectEvents(prisma, clock, shopId, 'STOCKS');

    const sender = new NotificationSender({ ...deps(), sleep: noSleep });
    expect(await sender.tick()).toBe(2);
    const texts = await sentTo(chatId);
    expect(texts).toHaveLength(2);
    expect(texts[0]).toMatch(/^Новые заказы: 12 на /);
    expect(texts[0]).toContain('…и ещё 2');
    expect(texts[1]).toContain('Заканчиваются товары: 1');
    expect(texts[1]).toContain('осталось 1 шт.');
    expect(await prisma.notification.count({ where: { status: 'SENT' } })).toBe(13);
    expect(await sender.tick()).toBe(0); // nothing left
  });

  it('two senders at once never send the same notification twice', async () => {
    const { chatId } = await pendingOrders(5);
    const a = new NotificationSender({ ...deps(), sleep: noSleep });
    const b = new NotificationSender({ ...deps(), sleep: noSleep });
    const [x, y] = await Promise.all([a.tick(), b.tick()]);
    expect(x + y).toBe(1);
    expect(await sentTo(chatId)).toHaveLength(1);
  });

  it('skips kinds the user turned off after the event', async () => {
    const { user, chatId } = await pendingOrders(1);
    await prisma.user.update({ where: { id: user.id }, data: { notifyNewOrders: false } });
    await new NotificationSender({ ...deps(), sleep: noSleep }).tick();
    expect(await sentTo(chatId)).toEqual([]);
    expect((await prisma.notification.findFirstOrThrow()).status).toBe('SKIPPED');
  });

  it('holds messages when it is night in the user’s (new) timezone', async () => {
    const { user, chatId } = await pendingOrders(1);
    await prisma.user.update({ where: { id: user.id }, data: { timezone: 'Pacific/Auckland' } });
    // 09:00 UTC = 22:00 in Auckland (UTC+13 in December).
    await new NotificationSender({ ...deps(), sleep: noSleep }).tick();
    expect(await sentTo(chatId)).toEqual([]);
    const n = await prisma.notification.findFirstOrThrow();
    expect(n.status).toBe('PENDING');
    expect(n.sendAfter.toISOString()).toBe('2026-12-19T19:00:00.000Z'); // 08:00 Auckland
  });

  it('on 429 waits retry_after without spending an attempt', async () => {
    await pendingOrders(1);
    await setMode('error429');
    await new NotificationSender({ ...deps(), sleep: noSleep }).tick();
    const n = await prisma.notification.findFirstOrThrow();
    expect(n).toMatchObject({ status: 'PENDING', attempts: 0, lockedUntil: null });
    expect(n.sendAfter.getTime()).toBe(clock.now() + 1000);
  });

  it('on 403 forgets the chat: the user blocked the bot', async () => {
    const { user } = await pendingOrders(1);
    await setMode('blocked');
    await new NotificationSender({ ...deps(), sleep: noSleep }).tick();
    expect(await prisma.telegramLink.count({ where: { userId: user.id } })).toBe(0);
    expect((await prisma.notification.findFirstOrThrow()).status).toBe('SKIPPED');
  });

  it('on 5xx retries with growing pauses, then gives up', async () => {
    await pendingOrders(1);
    await setMode('error500');
    const sender = new NotificationSender({ ...deps(), sleep: noSleep });
    const pauses: number[] = [];
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await sender.tick();
      const n = await prisma.notification.findFirstOrThrow();
      if (n.status === 'FAILED') break;
      pauses.push(n.sendAfter.getTime() - clock.now());
      clock.t = n.sendAfter.getTime();
    }
    expect(pauses).toEqual([30_000, 60_000, 120_000, 240_000]);
    const n = await prisma.notification.findFirstOrThrow();
    expect(n).toMatchObject({ status: 'FAILED', attempts: MAX_ATTEMPTS });
    expect(n.lastError).toContain('Internal Server Error');
    expect(n.lastError).not.toContain(TOKEN);
  });
});
