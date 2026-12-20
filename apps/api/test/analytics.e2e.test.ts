import type { OrderStatus } from '@sellerpulse/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, login, registerVerified, resetState, type TestContext } from './helpers.js';

// 12:00 in Moscow (UTC+3) on 2026-03-15.
const NOW = new Date('2026-03-15T09:00:00Z');

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp({ clock: { now: () => NOW } });
});

afterAll(async () => {
  await ctx?.app.close();
});

beforeEach(async () => {
  await resetState(ctx);
});

async function seller(email: string) {
  await registerVerified(ctx, email);
  const { accessToken } = await login(ctx, email);
  const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email } });
  return { userId: user.id, auth: { Authorization: `Bearer ${accessToken}` } };
}

async function addShop(userId: string, name = 'Тестовый магазин') {
  const id = randomUUID();
  await ctx.prisma.shop.create({
    data: {
      id,
      userId,
      marketplace: 'WB',
      name,
      apiKeyEnc: 'v1.not.a.real.key',
      keyFingerprint: randomUUID(),
      scopes: ['content', 'analytics'],
    },
  });
  return id;
}

async function addProduct(shopId: string, externalId: string, article: string, stock: number[]) {
  await ctx.prisma.product.create({
    data: {
      shopId,
      externalId,
      article,
      title: `Товар ${article}`,
      brand: 'Бренд',
      subjectName: 'Футболки',
      sourceUpdatedAt: NOW,
    },
  });
  for (const [i, quantity] of stock.entries()) {
    await ctx.prisma.stock.create({
      data: {
        shopId,
        productExternalId: externalId,
        sizeExternalId: `${externalId}-s`,
        warehouseId: `w${i}`,
        warehouseName: `Склад ${i}`,
        quantity,
        inWayToClient: 0,
        inWayFromClient: 0,
      },
    });
  }
}

let orderSeq = 0;
async function addOrder(
  shopId: string,
  o: {
    product: string;
    orderedAt: string;
    status?: OrderStatus;
    changedAt?: string;
    price?: number;
  },
) {
  const created = await ctx.prisma.order.create({
    data: {
      shopId,
      externalId: `srid-${++orderSeq}`,
      productExternalId: o.product,
      status: o.status ?? 'CREATED',
      price: o.price ?? 1000,
      orderedAt: new Date(o.orderedAt),
      statusChangedAt: new Date(o.changedAt ?? o.orderedAt),
    },
  });
  return created.id;
}

it('keeps monthly goals and competitor observations private and reimports atomically', async () => {
  const a = await seller('plans@example.test'),
    b = await seller('second@example.test');
  const shopId = await addShop(a.userId);
  await addProduct(shopId, '101', 'SP', [1]);
  const productId = (await ctx.http.get('/price-products').set(a.auth).expect(200)).body[0].id;
  const goal = { month: '2026-03', shopId, sales: 30, revenue: 8000 };
  await ctx.http.post('/goals').set(a.auth).send(goal).expect(201);
  await ctx.http.post('/goals').set(b.auth).send(goal).expect(404);
  expect((await ctx.http.get('/goals?month=2026-03&shopId=' + shopId).set(a.auth)).body.sales).toBe(
    30,
  );
  expect((await ctx.http.get('/goals?month=2026-04&shopId=' + shopId).set(a.auth)).body.sales).toBe(
    0,
  );
  const row = { date: '2026-03-15', own: 700.15, price: 599.99, rival: 'Forma' };
  const post = (rows: unknown[]) => ctx.http.post('/prices').set(a.auth).send({ productId, rows });
  await ctx.http
    .post('/prices')
    .set(b.auth)
    .send({ productId, rows: [row] })
    .expect(404);
  await post([row]).expect(201);
  await post([{ ...row, price: 540 }]).expect(201);
  await post([row, { ...row, date: '2026-03-16' }]).expect(400);
  await post([row, row]).expect(400);
  const observations = (
    await ctx.http
      .get('/prices/' + productId)
      .set(a.auth)
      .expect(200)
  ).body;
  expect(observations).toHaveLength(1);
  expect(observations[0].price).toBe(540);
  expect((await ctx.http.get('/prices/' + productId).set(b.auth)).body).toEqual([]);
  await ctx.http
    .delete('/prices/' + observations[0].id)
    .set(b.auth)
    .expect(404);
  await ctx.http
    .delete('/prices/' + observations[0].id)
    .set(a.auth)
    .expect(200);
});

describe('GET /dashboard', () => {
  it('compares adjacent local date ranges and scopes store data and alerts', async () => {
    const a = await seller('range@example.test');
    const b = await seller('other-range@example.test');
    const id = await addShop(a.userId);
    await addProduct(id, 'one', 'A', [1]);
    for (const orderedAt of [
      '2026-03-11T20:59:00Z',
      '2026-03-11T21:00:00Z',
      '2026-03-12T21:00:00Z',
    ])
      await addOrder(id, { product: 'one', orderedAt, status: 'BUYOUT' });
    const { body } = await ctx.http
      .get('/dashboard?from=2026-03-12&to=2026-03-12')
      .set(a.auth)
      .expect(200);
    expect(body.days).toHaveLength(1);
    expect(body.topProducts[0].sales).toBe(1);
    expect(body.totals.revenue).toBe(1000);
    expect(body.previous.revenue).toBe(1000);
    expect(body.stores[0].orders).toBe(1);
    expect(body.inventory[0].sold30).toBe(3);
    const imageUrl = 'https://example.test/one.jpg';
    await ctx.prisma.product.updateMany({
      where: { shopId: id },
      data: { imageUrl, lowStockSince: NOW },
    });
    const events = (await ctx.http.get('/events').set(a.auth).expect(200)).body;
    expect(events).toHaveLength(4);
    for (const event of events) expect(event).toMatchObject({ title: 'Товар A', imageUrl });
    expect((await ctx.http.get('/events').set(b.auth)).body).toEqual([]);
    for (const path of [
      'from=2026-01-01',
      'from=2024-01-01&to=2026-03-12',
      'from=2026-01-03&to=2026-01-01',
    ])
      await ctx.http
        .get('/dashboard?' + path)
        .set(a.auth)
        .expect(400);
  });

  it('needs a login', async () => {
    await ctx.http.get('/dashboard').expect(401);
    await ctx.http.get('/orders').expect(401);
  });

  it('returns every day of the period in the user timezone, zeros included', async () => {
    const { auth } = await seller('empty@example.test');
    const week = await ctx.http.get('/dashboard').set(auth).expect(200);
    expect(week.body.period).toBe(7);
    expect(week.body.timezone).toBe('Europe/Moscow');
    expect(week.body.days.map((d: { date: string }) => d.date)).toEqual([
      '2026-03-09',
      '2026-03-10',
      '2026-03-11',
      '2026-03-12',
      '2026-03-13',
      '2026-03-14',
      '2026-03-15',
    ]);
    expect(week.body.totals).toEqual({ orders: 0, sales: 0, revenue: 0 });
    expect(week.body.topProducts).toEqual([]);
    expect(week.body.lowStock).toEqual([]);

    const month = await ctx.http.get('/dashboard?period=30').set(auth).expect(200);
    expect(month.body.days).toHaveLength(30);
    expect(month.body.days[0].date).toBe('2026-02-14');
  });

  it('counts orders by order day and sales by buyout day, in local days', async () => {
    const { userId, auth } = await seller('a@example.test');
    const shop = await addShop(userId);
    await addProduct(shop, '100', 'ART-100', [10]);
    // 21:30 UTC on the 14th is 00:30 on the 15th in Moscow.
    await addOrder(shop, { product: '100', orderedAt: '2026-03-14T21:30:00Z' });
    await addOrder(shop, { product: '100', orderedAt: '2026-03-14T20:30:00Z' });
    // Ordered on the 10th, bought out on the 13th.
    await addOrder(shop, {
      product: '100',
      orderedAt: '2026-03-10T08:00:00Z',
      status: 'BUYOUT',
      changedAt: '2026-03-13T08:00:00Z',
      price: 1499.5,
    });
    await addOrder(shop, {
      product: '100',
      orderedAt: '2026-03-11T08:00:00Z',
      status: 'CANCEL',
      changedAt: '2026-03-12T08:00:00Z',
    });
    // Before the 7-day window, only in the 30-day one.
    await addOrder(shop, { product: '100', orderedAt: '2026-03-01T08:00:00Z' });

    const res = await ctx.http.get('/dashboard?period=7').set(auth).expect(200);
    const byDate = Object.fromEntries(
      res.body.days.map((d: { date: string }) => [d.date, d]),
    ) as Record<string, { orders: number; sales: number; revenue: number }>;
    expect(byDate['2026-03-15']).toEqual({ date: '2026-03-15', orders: 1, sales: 0, revenue: 0 });
    expect(byDate['2026-03-14']?.orders).toBe(1);
    expect(byDate['2026-03-10']?.orders).toBe(1);
    expect(byDate['2026-03-13']).toMatchObject({ orders: 0, sales: 1, revenue: 1499.5 });
    expect(res.body.totals).toEqual({ orders: 4, sales: 1, revenue: 1499.5 });

    const month = await ctx.http.get('/dashboard?period=30').set(auth).expect(200);
    expect(month.body.totals.orders).toBe(5);
  });

  it('ranks top products by revenue and lists low stock', async () => {
    const { userId, auth } = await seller('a@example.test');
    const shop = await addShop(userId);
    await addProduct(shop, '1', 'CHEAP', [3, 1]); // 4 in total: low
    await addProduct(shop, '2', 'PRICEY', [50]);
    await addProduct(shop, '3', 'EMPTY', [0]); // sold out: lowest first
    await addProduct(shop, '4', 'EDGE', [5]); // exactly the threshold: low
    const sale = (product: string, price: number) =>
      addOrder(shop, {
        product,
        orderedAt: '2026-03-12T08:00:00Z',
        status: 'BUYOUT',
        changedAt: '2026-03-14T08:00:00Z',
        price,
      });
    await sale('1', 100);
    await sale('1', 100);
    await sale('1', 100);
    await sale('2', 5000);

    const res = await ctx.http.get('/dashboard').set(auth).expect(200);
    expect(res.body.topProducts).toEqual([
      expect.objectContaining({ externalId: '2', article: 'PRICEY', sales: 1, revenue: 5000 }),
      expect.objectContaining({ externalId: '1', article: 'CHEAP', sales: 3, revenue: 300 }),
    ]);
    expect(res.body.lowStock.map((p: { article: string }) => p.article)).toEqual([
      'EMPTY',
      'CHEAP',
      'EDGE',
    ]);
    expect(res.body.lowStock[1].quantity).toBe(4);
    expect(res.body.lowStockThreshold).toBe(5);
  });

  it('filters by shop and never shows another user’s data', async () => {
    const a = await seller('a@example.test');
    const b = await seller('b@example.test');
    const shopA1 = await addShop(a.userId, 'A1');
    const shopA2 = await addShop(a.userId, 'A2');
    const shopB = await addShop(b.userId, 'B');
    await addProduct(shopA1, '1', 'A1-LOW', [1]);
    await addProduct(shopB, '1', 'B-LOW', [1]);
    await addOrder(shopA1, { product: '1', orderedAt: '2026-03-14T08:00:00Z' });
    await addOrder(shopA2, { product: '1', orderedAt: '2026-03-14T08:00:00Z' });
    await addOrder(shopB, { product: '1', orderedAt: '2026-03-14T08:00:00Z' });

    const all = await ctx.http.get('/dashboard').set(a.auth).expect(200);
    expect(all.body.totals.orders).toBe(2);
    expect(all.body.lowStock.map((p: { article: string }) => p.article)).toEqual(['A1-LOW']);

    const one = await ctx.http.get(`/dashboard?shopId=${shopA2}`).set(a.auth).expect(200);
    expect(one.body.totals.orders).toBe(1);
    expect(one.body.lowStock).toEqual([]);

    const foreign = await ctx.http.get(`/dashboard?shopId=${shopB}`).set(a.auth).expect(404);
    expect(foreign.body.code).toBe('SHOP_NOT_FOUND');
    await ctx.http.get(`/orders?shopId=${shopB}`).set(a.auth).expect(404);
    // A random id answers the same way: no hint that shopB exists.
    await ctx.http.get(`/dashboard?shopId=${randomUUID()}`).set(a.auth).expect(404);
  });

  it('rejects bad query values', async () => {
    const { auth } = await seller('a@example.test');
    await ctx.http.get('/dashboard?period=14').set(auth).expect(400);
    await ctx.http.get('/dashboard?shopId=not-a-uuid').set(auth).expect(400);
  });
});

describe('GET /orders', () => {
  it('lists newest first with product and shop, filters by status, dates and text', async () => {
    const { userId, auth } = await seller('a@example.test');
    const shop = await addShop(userId, 'Мой магазин');
    await addProduct(shop, '100', 'TEE-RED', []);
    await addProduct(shop, '200', '50%_OFF', []);
    await addOrder(shop, { product: '100', orderedAt: '2026-03-14T21:30:00Z' }); // 15th local
    await addOrder(shop, { product: '100', orderedAt: '2026-03-14T20:30:00Z' }); // 14th local
    await addOrder(shop, {
      product: '200',
      orderedAt: '2026-03-13T10:00:00Z',
      status: 'BUYOUT',
      changedAt: '2026-03-14T10:00:00Z',
    });

    const all = await ctx.http.get('/orders').set(auth).expect(200);
    expect(all.body.nextCursor).toBeNull();
    expect(all.body.items).toHaveLength(3);
    expect(all.body.items[0]).toMatchObject({
      shopId: shop,
      shopName: 'Мой магазин',
      marketplace: 'WB',
      productExternalId: '100',
      article: 'TEE-RED',
      title: 'Товар TEE-RED',
      status: 'CREATED',
      price: 1000,
      currency: 'RUB',
      orderedAt: '2026-03-14T21:30:00.000Z',
    });
    expect(JSON.stringify(all.body)).not.toContain('apiKeyEnc');

    const bought = await ctx.http.get('/orders?status=BUYOUT').set(auth).expect(200);
    expect(bought.body.items.map((o: { article: string }) => o.article)).toEqual(['50%_OFF']);

    const day14 = await ctx.http.get('/orders?from=2026-03-14&to=2026-03-14').set(auth).expect(200);
    expect(day14.body.items.map((o: { orderedAt: string }) => o.orderedAt)).toEqual([
      '2026-03-14T20:30:00.000Z',
    ]);
    const since15 = await ctx.http.get('/orders?from=2026-03-15').set(auth).expect(200);
    expect(since15.body.items).toHaveLength(1);

    const byText = await ctx.http.get('/orders?q=tee').set(auth).expect(200);
    expect(byText.body.items).toHaveLength(2);
    // "%" and "_" are plain characters, not wildcards.
    const literal = await ctx.http.get(`/orders?q=${encodeURIComponent('0%_')}`).set(auth);
    expect(literal.body.items.map((o: { article: string }) => o.article)).toEqual(['50%_OFF']);
    const noWildcard = await ctx.http.get(`/orders?q=${encodeURIComponent('%')}`).set(auth);
    expect(noWildcard.body.items).toHaveLength(1);
  });

  it('pages through all orders with a cursor, without gaps or repeats', async () => {
    const { userId, auth } = await seller('a@example.test');
    const shop = await addShop(userId);
    const ids = new Set<string>();
    // Pairs with the same time check the id tie-breaker.
    for (let i = 0; i < 12; i++) {
      const at = new Date(Date.UTC(2026, 2, 14, 12, Math.floor(i / 2))).toISOString();
      ids.add(await addOrder(shop, { product: '1', orderedAt: at }));
    }

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const url: string = `/orders?limit=5${cursor ? `&cursor=${cursor}` : ''}`;
      const res = await ctx.http.get(url).set(auth).expect(200);
      seen.push(...res.body.items.map((o: { id: string }) => o.id));
      cursor = res.body.nextCursor;
    } while (cursor);

    expect(seen).toHaveLength(12);
    expect(new Set(seen)).toEqual(ids);
  });

  it('rejects bad filters and cursors', async () => {
    const { auth } = await seller('a@example.test');
    await ctx.http.get('/orders?status=LOST').set(auth).expect(400);
    await ctx.http.get('/orders?from=15.03.2026').set(auth).expect(400);
    await ctx.http.get('/orders?from=2026-03-15&to=2026-03-01').set(auth).expect(400);
    await ctx.http.get('/orders?limit=1000').set(auth).expect(400);
    const bad = await ctx.http.get('/orders?cursor=garbage').set(auth).expect(400);
    expect(bad.body.message).toBe('Неверный курсор страницы');
  });
});
