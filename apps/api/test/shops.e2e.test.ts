import type { LoggerService } from '@nestjs/common';
import { buildOzonServer, buildWbServer } from '@sellerpulse/mock-marketplaces';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CONNECT_LIMIT } from '../src/shops/shops.service.js';
import { createTestApp, login, registerVerified, resetState, type TestContext } from './helpers.js';

const WB_KEY = 'wb-demo-key-1';
const WB_KEY_2 = 'wb-demo-key-2';
const NO_FEEDBACKS_KEY = 'wb-demo-key-no-feedbacks';
const WRONG_KEY = 'wrong-secret-key-7f3a9c';
const ALL_KEYS = [WB_KEY, WB_KEY_2, NO_FEEDBACKS_KEY, WRONG_KEY];

/** Collects everything the app logs, plus raw stdout/stderr writes. */
class CaptureLogger implements LoggerService {
  lines: string[] = [];
  private push = (...args: unknown[]) => {
    this.lines.push(
      args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a))).join(' '),
    );
  };
  log = this.push;
  error = this.push;
  warn = this.push;
  debug = this.push;
  verbose = this.push;
  fatal = this.push;
}

const ozon = buildOzonServer();
let mock: FastifyInstance;
let mockUrl: string;
let ctx: TestContext;
const logger = new CaptureLogger();
const rawOutput: string[] = [];
const restore: (() => void)[] = [];

const setMockState = (state: object) =>
  fetch(`${mockUrl}/__mock/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(state),
  });

beforeAll(async () => {
  process.env['OZON_API_URL'] = await ozon.listen({ port: 0, host: '127.0.0.1' });
  mock = buildWbServer({ control: { rateLimits: false } });
  mockUrl = await mock.listen({ port: 0, host: '127.0.0.1' });
  process.env['WB_COMMON_API_URL'] = `${mockUrl}/common-api`;
  process.env['WB_CONTENT_API_URL'] = `${mockUrl}/content-api`;
  process.env['WB_ANALYTICS_API_URL'] = `${mockUrl}/seller-analytics-api`;
  process.env['WB_FEEDBACKS_API_URL'] = `${mockUrl}/feedbacks-api`;
  // Long enough for a loaded CI machine, shorter than the slow-mode delay below.
  process.env['MARKETPLACE_TIMEOUT_MS'] = '1500';

  for (const stream of [process.stdout, process.stderr]) {
    const original = stream.write.bind(stream);
    stream.write = ((chunk: unknown, ...rest: unknown[]) => {
      rawOutput.push(String(chunk));
      return (original as (...a: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof stream.write;
    restore.push(() => {
      stream.write = original;
    });
  }

  ctx = await createTestApp({ logger });
});

afterAll(async () => {
  await ctx.app.close();
  await mock.close();
  await ozon.close();
  restore.forEach((fn) => fn());

  // Runs last, over everything every test in this file did (including all error paths).
  const everything = [...logger.lines, ...rawOutput].join('\n');
  expect(logger.lines.some((l) => l.includes('POST /shops'))).toBe(true);
  for (const key of ALL_KEYS) expect(everything).not.toContain(key);
});

beforeEach(async () => {
  await resetState(ctx);
  await fetch(`${mockUrl}/__mock/reset`, { method: 'POST' });
  await setMockState({ rateLimits: false });
});

async function seller(email = 'seller@example.test') {
  await registerVerified(ctx, email);
  const { accessToken } = await login(ctx, email);
  return { authorization: `Bearer ${accessToken}` };
}

function connect(auth: Record<string, string>, body: object) {
  return ctx.http.post('/shops').set(auth).send(body);
}

describe('connect a WB shop', () => {
  it('checks the key, stores it encrypted and never returns it', async () => {
    const auth = await seller();
    const res = await connect(auth, { marketplace: 'WB', apiKey: WB_KEY }).expect(201);

    expect(res.body).toEqual({
      id: expect.any(String),
      marketplace: 'WB',
      name: 'Demo Store One',
      status: 'ACTIVE',
      scopes: ['content', 'analytics', 'feedbacks'],
      createdAt: expect.any(String),
      sync: [],
    });
    expect(JSON.stringify(res.body)).not.toContain(WB_KEY);

    const row = await ctx.prisma.shop.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row.apiKeyEnc).toMatch(/^v1\./);
    expect(JSON.stringify(row)).not.toContain(WB_KEY);

    const list = await ctx.http.get('/shops').set(auth).expect(200);
    const one = await ctx.http.get(`/shops/${res.body.id}`).set(auth).expect(200);
    expect(JSON.stringify([list.body, one.body])).not.toContain(WB_KEY);
    expect(JSON.stringify([list.body, one.body])).not.toContain('apiKeyEnc');
  });

  it('rejects a wrong key with 422 and stores nothing', async () => {
    const auth = await seller();
    const res = await connect(auth, { marketplace: 'WB', apiKey: WRONG_KEY }).expect(422);
    expect(res.body.code).toBe('INVALID_API_KEY');
    expect(JSON.stringify(res.body)).not.toContain(WRONG_KEY);
    expect(await ctx.prisma.shop.count()).toBe(0);
  });

  it('connects a key without the feedbacks category and records the scopes', async () => {
    const auth = await seller();
    const res = await connect(auth, { marketplace: 'WB', apiKey: NO_FEEDBACKS_KEY }).expect(201);
    expect(res.body.scopes).toEqual(['content', 'analytics']);
  });

  it('does not connect the same key twice for one user', async () => {
    const auth = await seller();
    await connect(auth, { marketplace: 'WB', apiKey: WB_KEY }).expect(201);
    const again = await connect(auth, { marketplace: 'WB', apiKey: ` ${WB_KEY} ` }).expect(409);
    expect(again.body.code).toBe('SHOP_ALREADY_CONNECTED');
  });

  it('two parallel identical requests create one shop', async () => {
    const auth = await seller();
    const codes = await Promise.all(
      [1, 2].map(() => connect(auth, { marketplace: 'WB', apiKey: WB_KEY }).then((r) => r.status)),
    );
    expect(codes.sort()).toEqual([201, 409]);
    expect(await ctx.prisma.shop.count()).toBe(1);
  });

  it('answers 503 when the marketplace fails, is rate limited or too slow', async () => {
    const auth = await seller();
    await setMockState({ mode: 'error500' });
    expect((await connect(auth, { marketplace: 'WB', apiKey: WB_KEY }).expect(503)).body.code).toBe(
      'MARKETPLACE_UNAVAILABLE',
    );

    await setMockState({ mode: 'error429' });
    const limited = await connect(auth, { marketplace: 'WB', apiKey: WB_KEY }).expect(503);
    expect(limited.body.code).toBe('MARKETPLACE_RATE_LIMITED');
    expect(limited.body.retryAfterSec).toBe(1);

    await setMockState({ mode: 'slow', slowMs: 4000 });
    await connect(auth, { marketplace: 'WB', apiKey: WB_KEY }).expect(503);
    expect(await ctx.prisma.shop.count()).toBe(0);
  });

  it('answers 422 for invalidKey mode', async () => {
    const auth = await seller();
    await setMockState({ mode: 'invalidKey' });
    await connect(auth, { marketplace: 'WB', apiKey: WB_KEY }).expect(422);
  });

  it('validates input without echoing the key', async () => {
    const auth = await seller();
    const res = await connect(auth, { marketplace: 'WB', apiKey: 'short' }).expect(400);
    expect(JSON.stringify(res.body)).not.toContain('short');
    await connect(auth, { marketplace: 'YANDEX', apiKey: WB_KEY }).expect(400);
    await connect(auth, { marketplace: 'OZON', apiKey: WB_KEY }).expect(400); // no clientId
  });

  it('checks Ozon credentials without exposing them', async () => {
    const auth = await seller();
    const res = await connect(auth, {
      marketplace: 'OZON',
      clientId: '123456',
      apiKey: 'ozon-demo-key-0001',
    }).expect(201);
    expect(res.body.marketplace).toBe('OZON');
    expect(JSON.stringify(res.body)).not.toContain('ozon-demo-key-0001');
    await connect(auth, { marketplace: 'OZON', clientId: '123456', apiKey: WRONG_KEY }).expect(422);
  });

  it(`limits connect attempts to ${CONNECT_LIMIT.perUser} per hour`, async () => {
    const auth = await seller();
    for (let i = 0; i < CONNECT_LIMIT.perUser; i++) {
      await connect(auth, { marketplace: 'WB', apiKey: WRONG_KEY }).expect(422);
    }
    await connect(auth, { marketplace: 'WB', apiKey: WB_KEY }).expect(429);
  });

  it('requires login', async () => {
    await ctx.http.post('/shops').send({ marketplace: 'WB', apiKey: WB_KEY }).expect(401);
    await ctx.http.get('/shops').expect(401);
  });
});

describe('ownership', () => {
  it('each user sees, reads and deletes only their own shops', async () => {
    const alice = await seller('alice@example.test');
    const bob = await seller('bob@example.test');
    const aliceShop = (await connect(alice, { marketplace: 'WB', apiKey: WB_KEY }).expect(201))
      .body;
    await connect(bob, { marketplace: 'WB', apiKey: WB_KEY_2 }).expect(201);

    const bobList = await ctx.http.get('/shops').set(bob).expect(200);
    expect(bobList.body.map((s: { name: string }) => s.name)).toEqual(['Demo Store Two']);

    // Someone else's shop looks exactly like a missing one.
    const foreign = await ctx.http.get(`/shops/${aliceShop.id}`).set(bob).expect(404);
    const missing = await ctx.http
      .get('/shops/00000000-0000-4000-8000-000000000000')
      .set(bob)
      .expect(404);
    expect(foreign.body).toEqual(missing.body);
    await ctx.http.delete(`/shops/${aliceShop.id}`).set(bob).expect(404);
    expect(await ctx.prisma.shop.count({ where: { id: aliceShop.id } })).toBe(1);
  });

  it('the same key can be connected by two different users', async () => {
    const alice = await seller('alice@example.test');
    const bob = await seller('bob@example.test');
    await connect(alice, { marketplace: 'WB', apiKey: WB_KEY }).expect(201);
    await connect(bob, { marketplace: 'WB', apiKey: WB_KEY }).expect(201);
  });

  it('rejects a malformed id with 404', async () => {
    const auth = await seller();
    await ctx.http.get('/shops/not-a-uuid').set(auth).expect(404);
    await ctx.http.delete("/shops/1' OR '1'='1").set(auth).expect(404);
  });
});

describe('disconnect', () => {
  it('deletes the shop and its encrypted key', async () => {
    const auth = await seller();
    const shop = (await connect(auth, { marketplace: 'WB', apiKey: WB_KEY }).expect(201)).body;
    await ctx.http.delete(`/shops/${shop.id}`).set(auth).expect(204);
    expect(await ctx.prisma.shop.count()).toBe(0);
    await ctx.http.get(`/shops/${shop.id}`).set(auth).expect(404);
    await connect(auth, { marketplace: 'WB', apiKey: WB_KEY }).expect(201);
  });
});

describe('sync status', () => {
  it('shows the last sync of each data kind without internal fields', async () => {
    const auth = await seller();
    const shop = (await connect(auth, { marketplace: 'WB', apiKey: WB_KEY }).expect(201)).body;
    await ctx.prisma.syncState.createMany({
      data: [
        {
          shopId: shop.id,
          entity: 'ORDERS',
          status: 'OK',
          lastSuccessAt: new Date(),
          cursor: { since: 'x' },
        },
        {
          shopId: shop.id,
          entity: 'REVIEWS',
          status: 'ERROR',
          lastError: 'Маркетплейс не отвечает, повторим позже',
        },
      ],
    });
    const res = await ctx.http.get(`/shops/${shop.id}`).set(auth).expect(200);
    expect(res.body.sync).toEqual([
      {
        entity: 'ORDERS',
        status: 'OK',
        lastSuccessAt: expect.any(String),
        lastError: null,
        nextRunAt: expect.any(String),
      },
      {
        entity: 'REVIEWS',
        status: 'ERROR',
        lastSuccessAt: null,
        lastError: 'Маркетплейс не отвечает, повторим позже',
        nextRunAt: expect.any(String),
      },
    ]);
    expect(JSON.stringify(res.body)).not.toContain('cursor');
  });
});

describe('stored key', () => {
  it('decrypts only for its own shop row', async () => {
    const { SecretBox } = await import('@sellerpulse/crypto');
    const box = new SecretBox(process.env['ENCRYPTION_KEY']!);
    const auth = await seller();
    const a = (await connect(auth, { marketplace: 'WB', apiKey: WB_KEY }).expect(201)).body;
    const b = (await connect(auth, { marketplace: 'WB', apiKey: WB_KEY_2 }).expect(201)).body;
    const rowA = await ctx.prisma.shop.findUniqueOrThrow({ where: { id: a.id } });
    expect(box.decrypt(rowA.apiKeyEnc, `shop:${a.id}`)).toBe(WB_KEY);
    expect(() => box.decrypt(rowA.apiKeyEnc, `shop:${b.id}`)).toThrow();
  });
});
