import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FixedClock } from '../common/clock.js';
import { buildWbServer, type WbServerOptions } from './server.js';

const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const KEY = 'wb-demo-key-1';
const auth = (key = KEY) => ({ authorization: key });

let clock: FixedClock;
let app: FastifyInstance;

function build(control: WbServerOptions['control'] = {}) {
  clock = new FixedClock(NOW);
  app = buildWbServer({ clock, control });
}

beforeEach(() => build({ rateLimits: false }));
afterEach(async () => {
  await app.close();
});

const post = (url: string, payload: unknown, key = KEY) =>
  app.inject({ method: 'POST', url, payload: payload as object, headers: auth(key) });
const get = (url: string, key = KEY) => app.inject({ method: 'GET', url, headers: auth(key) });

describe('auth and token categories', () => {
  it('rejects a missing or unknown key with problem+json', async () => {
    const none = await app.inject({ method: 'GET', url: '/content-api/ping' });
    expect(none.statusCode).toBe(401);
    expect(none.headers['content-type']).toContain('application/problem+json');
    expect(none.json()).toMatchObject({ title: 'unauthorized', status: 401 });
    expect((await get('/content-api/ping', 'wrong-key')).statusCode).toBe(401);
  });

  it('ping checks that the token category matches the host', async () => {
    const res = await get('/content-api/ping');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ TS: expect.any(String), Status: 'OK' });

    expect((await get('/content-api/ping', 'wb-demo-key-no-feedbacks')).statusCode).toBe(200);
    const denied = await get('/feedbacks-api/ping', 'wb-demo-key-no-feedbacks');
    expect(denied.statusCode).toBe(401);
    expect(denied.json().detail).toBe('token scope not allowed');
  });

  it('seller-info works with any category', async () => {
    const res = await get('/common-api/api/v1/seller-info', 'wb-demo-key-no-feedbacks');
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json()).sort()).toEqual(['country', 'name', 'sid', 'tin', 'tradeMark']);
  });
});

describe('cards/list', () => {
  const URL = '/content-api/content/v2/get/cards/list';

  async function fetchAll(cursor: { updatedAt?: string; nmID?: number } = {}) {
    const seen: number[] = [];
    let current = cursor;
    for (let i = 0; i < 50; i++) {
      const res = await post(URL, {
        settings: {
          sort: { ascending: true },
          cursor: { limit: 7, ...current },
          filter: { withPhoto: -1 },
        },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      seen.push(...body.cards.map((c: { nmID: number }) => c.nmID));
      current = { updatedAt: body.cursor.updatedAt, nmID: body.cursor.nmID };
      if (body.cursor.total < 7) break;
    }
    return { seen, cursor: current };
  }

  it('pages through all cards with the cursor, without duplicates', async () => {
    const { seen } = await fetchAll();
    expect(seen).toHaveLength(40);
    expect(new Set(seen).size).toBe(40);
  });

  it('a saved cursor returns only cards changed later', async () => {
    const { cursor } = await fetchAll();
    expect((await fetchAll(cursor)).seen).toHaveLength(0);
    clock.advance(DAY);
    const next = await fetchAll(cursor);
    expect(next.seen.length).toBeGreaterThan(0);
    expect(next.seen.length).toBeLessThan(40);
  });

  it('returns card fields from the spec', async () => {
    const res = await post(URL, { settings: { cursor: { limit: 1 } } });
    const card = res.json().cards[0];
    expect(card).toMatchObject({
      nmID: expect.any(Number),
      vendorCode: expect.stringMatching(/^demo-/),
      title: expect.any(String),
      sizes: [expect.objectContaining({ chrtID: expect.any(Number), skus: expect.any(Array) })],
      updatedAt: expect.any(String),
    });
  });

  it('rejects limit over 100', async () => {
    const res = await post(URL, { settings: { cursor: { limit: 101 } } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: true, errorText: expect.any(String) });
  });
});

describe('stocks-report/wb-warehouses', () => {
  const URL = '/seller-analytics-api/api/analytics/v1/stocks-report/wb-warehouses';

  it('returns one row per size and warehouse, with some low stock', async () => {
    const res = await post(URL, {});
    expect(res.statusCode).toBe(200);
    const items = res.json().data.items;
    expect(items.length).toBeGreaterThanOrEqual(40);
    expect(items[0]).toEqual({
      nmId: expect.any(Number),
      chrtId: expect.any(Number),
      warehouseId: expect.any(Number),
      warehouseName: expect.any(String),
      regionName: expect.any(String),
      quantity: expect.any(Number),
      inWayToClient: expect.any(Number),
      inWayFromClient: expect.any(Number),
    });
    expect(items.some((i: { quantity: number }) => i.quantity < 5)).toBe(true);
  });

  it('filters by nmIds and answers 204 past the end', async () => {
    const all = (await post(URL, {})).json().data.items;
    const nmId = all[0].nmId;
    const filtered = (await post(URL, { nmIds: [nmId] })).json().data.items;
    expect(filtered.every((i: { nmId: number }) => i.nmId === nmId)).toBe(true);
    expect((await post(URL, { offset: 100_000 })).statusCode).toBe(204);
  });
});

describe('order-feed', () => {
  const URL = '/seller-analytics-api/api/analytics/v1/order-feed';
  const since = (days: number) => new Date(NOW - days * DAY).toISOString();

  it('rejects a period older than 31 days', async () => {
    const res = await post(URL, { selectedPeriod: { start: since(32) } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ title: expect.any(String), detail: expect.any(String) });
  });

  it('returns orders newest first, with unique srid and valid statuses', async () => {
    const res = await post(URL, {
      selectedPeriod: { start: since(30) },
      pagination: { limit: 10_000 },
    });
    expect(res.statusCode).toBe(200);
    const { data } = res.json();
    expect(data.currency).toBe('RUB');
    const orders = data.orders as { srid: string; updatedAt: string; status: string }[];
    expect(orders.length).toBeGreaterThan(500);
    expect(new Set(orders.map((o) => o.srid)).size).toBe(orders.length);
    const times = orders.map((o) => Date.parse(o.updatedAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    const statuses = new Set(orders.map((o) => o.status));
    expect(
      [...statuses].every((s) =>
        ['created', 'buyout', 'cancel', 'return', 'returnDefective'].includes(s),
      ),
    ).toBe(true);
    expect(statuses.has('buyout')).toBe(true);
  });

  it('pages inside one snapshot do not skip or repeat orders while new ones arrive', async () => {
    const period = { start: since(2) };
    const full = (await post(URL, { selectedPeriod: period, pagination: { limit: 10_000 } })).json()
      .data;

    const first = (await post(URL, { selectedPeriod: period, pagination: { limit: 20 } })).json()
      .data;
    clock.advance(3 * 60 * 60 * 1000); // new orders appear meanwhile
    const collected = [...first.orders];
    for (let offset = 20; ; offset += 20) {
      const page = (
        await post(URL, {
          selectedPeriod: period,
          pagination: { snapshotTime: first.snapshotTime, offset, limit: 20 },
        })
      ).json().data;
      expect(page.snapshotTime).toBe(first.snapshotTime);
      collected.push(...page.orders);
      if (page.orders.length < 20) break;
    }
    expect(collected.map((o) => o.srid)).toEqual(full.orders.map((o: { srid: string }) => o.srid));

    const later = (
      await post(URL, { selectedPeriod: period, pagination: { limit: 10_000 } })
    ).json().data;
    expect(later.orders.length).toBeGreaterThan(full.orders.length);
  });

  it('is deterministic for the same moment', async () => {
    const body = { selectedPeriod: { start: since(7) }, pagination: { limit: 100 } };
    expect((await post(URL, body)).body).toBe((await post(URL, body)).body);
  });
});

describe('feedbacks', () => {
  const URL = '/feedbacks-api/api/v1/feedbacks';

  it('requires isAnswered, take and skip', async () => {
    const res = await get(`${URL}?take=10`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ data: null, error: true });
    expect((await get(`${URL}?isAnswered=false&take=5001&skip=0`)).statusCode).toBe(400);
  });

  it('splits answered and unanswered and counts unanswered', async () => {
    const open = (await get(`${URL}?isAnswered=false&take=5000&skip=0`)).json().data;
    const done = (await get(`${URL}?isAnswered=true&take=5000&skip=0`)).json().data;
    expect(open.feedbacks.length).toBe(open.countUnanswered);
    expect(open.feedbacks.every((f: { answer: unknown }) => f.answer === null)).toBe(true);
    expect(done.feedbacks.every((f: { answer: { text: string } }) => f.answer.text)).toBe(true);
    const ratings = new Set([...open.feedbacks, ...done.feedbacks].map((f) => f.productValuation));
    expect(ratings.has(1) || ratings.has(2)).toBe(true);
  });

  it('sorts by date and pages with skip', async () => {
    const asc = (await get(`${URL}?isAnswered=true&take=5&skip=0&order=dateAsc`)).json().data
      .feedbacks;
    const dates = asc.map((f: { createdDate: string }) => Date.parse(f.createdDate));
    expect(dates).toEqual([...dates].sort((a, b) => a - b));
    const next = (await get(`${URL}?isAnswered=true&take=5&skip=5&order=dateAsc`)).json().data
      .feedbacks;
    expect(next[0].id).not.toBe(asc[0].id);
  });
});

describe('rate limits (token bucket)', () => {
  const FEED = '/seller-analytics-api/api/analytics/v1/order-feed';
  const body = { selectedPeriod: { start: new Date(NOW - DAY).toISOString() } };

  beforeEach(async () => {
    await app.close();
    build({ rateLimits: true });
  });

  it('order-feed allows 1 request per minute and returns WB 429 headers', async () => {
    const ok = await post(FEED, body);
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['x-ratelimit-remaining']).toBe('0');

    const limited = await post(FEED, body);
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['x-ratelimit-retry']).toBe('60');
    expect(limited.headers['x-ratelimit-limit']).toBe('1');
    expect(limited.headers['x-ratelimit-reset']).toBeDefined();
    expect(limited.headers['x-ratelimit-remaining']).toBeUndefined();

    clock.advance(60_000);
    expect((await post(FEED, body)).statusCode).toBe(200);
  });

  it('limits are per seller', async () => {
    expect((await post(FEED, body)).statusCode).toBe(200);
    expect((await post(FEED, body, 'wb-demo-key-2')).statusCode).toBe(200);
  });

  it('a 4XX answer costs 10 requests', async () => {
    const URL = '/feedbacks-api/api/v1/feedbacks';
    expect((await get(`${URL}?take=1`)).statusCode).toBe(400); // burst 6, now 6 - 10 = -4
    const next = await get(`${URL}?isAnswered=false&take=1&skip=0`);
    expect(next.statusCode).toBe(429);
    expect(Number(next.headers['x-ratelimit-retry'])).toBeGreaterThanOrEqual(2);
  });
});

describe('failure modes', () => {
  const PING = '/content-api/ping';

  it('error500, error429 and invalidKey', async () => {
    await app.inject({ method: 'POST', url: '/__mock/state', payload: { mode: 'error500' } });
    expect((await get(PING)).statusCode).toBe(500);

    await app.inject({ method: 'POST', url: '/__mock/state', payload: { mode: 'error429' } });
    const limited = await get(PING);
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['x-ratelimit-retry']).toBe('1');

    await app.inject({ method: 'POST', url: '/__mock/state', payload: { mode: 'invalidKey' } });
    expect((await get(PING)).statusCode).toBe(401);

    await app.inject({ method: 'POST', url: '/__mock/reset' });
    expect((await get(PING)).statusCode).toBe(200);
  });

  it('slow mode delays answers', async () => {
    await app.inject({
      method: 'POST',
      url: '/__mock/state',
      payload: { mode: 'slow', slowMs: 80 },
    });
    const started = performance.now();
    expect((await get(PING)).statusCode).toBe(200);
    expect(performance.now() - started).toBeGreaterThanOrEqual(75);
  });

  it('flaky mode fails about failRate of requests', async () => {
    await app.inject({
      method: 'POST',
      url: '/__mock/state',
      payload: { mode: 'flaky', failRate: 0.5 },
    });
    const codes = await Promise.all(
      Array.from({ length: 200 }, () => get(PING).then((r) => r.statusCode)),
    );
    const failed = codes.filter((c) => c !== 200).length;
    expect(failed).toBeGreaterThan(50);
    expect(failed).toBeLessThan(150);
    expect(codes.some((c) => c === 429) && codes.some((c) => c === 500)).toBe(true);
  });

  it('rejects an unknown mode', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/__mock/state',
      payload: { mode: 'chaos' },
    });
    expect(res.statusCode).toBe(400);
  });
});
