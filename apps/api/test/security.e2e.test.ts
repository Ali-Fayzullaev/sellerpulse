/*
 * Step 10: attacks of one seller (Mallory) on another (Alice).
 * Every test is one attempt; docs/security-check.md lists them with results.
 */
import { createHmac, randomUUID } from 'node:crypto';
import { buildWbServer } from '@sellerpulse/mock-marketplaces';
import type { FastifyInstance } from 'fastify';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { encodeCursor } from '../src/analytics/analytics.service.js';
import { encodeReviewCursor } from '../src/reviews/reviews.service.js';
import { testEnv } from './env.js';
import {
  createTestApp,
  login,
  refreshCookie,
  registerVerified,
  resetState,
  type TestContext,
} from './helpers.js';

const ALICE_KEY = 'wb-demo-key-1';
const MALLORY_KEY = 'wb-demo-key-2';
const JWT_SECRET = testEnv()['JWT_ACCESS_SECRET']!;

let ctx: TestContext;
let mock: FastifyInstance;

beforeAll(async () => {
  mock = buildWbServer({ control: { rateLimits: false } });
  const url = await mock.listen({ port: 0, host: '127.0.0.1' });
  process.env['WB_COMMON_API_URL'] = `${url}/common-api`;
  process.env['WB_CONTENT_API_URL'] = `${url}/content-api`;
  process.env['WB_ANALYTICS_API_URL'] = `${url}/seller-analytics-api`;
  process.env['WB_FEEDBACKS_API_URL'] = `${url}/feedbacks-api`;
  process.env['MARKETPLACE_TIMEOUT_MS'] = '1500';
  ctx = await createTestApp();
});

afterAll(async () => {
  await ctx?.app.close();
  await mock?.close();
});

interface Seller {
  userId: string;
  auth: { Authorization: string };
  cookie: string;
  shopId: string;
}

async function seller(email: string, apiKey: string): Promise<Seller> {
  await registerVerified(ctx, email);
  const { accessToken, cookie } = await login(ctx, email);
  const auth = { Authorization: `Bearer ${accessToken}` };
  const shop = await ctx.http.post('/shops').set(auth).send({ marketplace: 'WB', apiKey });
  expect(shop.status).toBe(201);
  const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email } });
  return { userId: user.id, auth, cookie, shopId: shop.body.id };
}

let alice: Seller;
let mallory: Seller;
let aliceOrderId: string;
let aliceReviewId: string;
const ALICE_ORDERED_AT = new Date('2026-12-15T10:00:00Z');

beforeEach(async () => {
  await resetState(ctx);
  alice = await seller('alice@example.test', ALICE_KEY);
  mallory = await seller('mallory@example.test', MALLORY_KEY);
  aliceOrderId = randomUUID();
  await ctx.prisma.order.create({
    data: {
      id: aliceOrderId,
      shopId: alice.shopId,
      externalId: 'alice-order-1',
      productExternalId: 'alice-product',
      status: 'BUYOUT',
      price: 1234,
      orderedAt: ALICE_ORDERED_AT,
      statusChangedAt: ALICE_ORDERED_AT,
      warehouseName: 'Склад Алисы',
    },
  });
  aliceReviewId = randomUUID();
  await ctx.prisma.review.create({
    data: {
      id: aliceReviewId,
      shopId: alice.shopId,
      externalId: 'alice-review-1',
      productExternalId: 'alice-product',
      productName: 'Товар Алисы',
      rating: 1,
      text: 'Отзыв для Алисы',
      pros: '',
      cons: '',
      authorName: 'Покупатель',
      answered: false,
      publishedAt: ALICE_ORDERED_AT,
    },
  });
});

/** Nothing of Alice's may appear in what Mallory gets. */
function expectNoAliceData(body: unknown) {
  const text = JSON.stringify(body);
  for (const secret of [
    alice.shopId,
    aliceOrderId,
    aliceReviewId,
    'Demo Store One',
    'alice-order-1',
    'Склад Алисы',
    'Отзыв для Алисы',
    ALICE_KEY,
  ]) {
    expect(text).not.toContain(secret);
  }
}

describe('shops of another seller', () => {
  it('1. list shows only own shops', async () => {
    const res = await ctx.http.get('/shops').set(mallory.auth).expect(200);
    expect(res.body.map((s: { id: string }) => s.id)).toEqual([mallory.shopId]);
    expectNoAliceData(res.body);
  });

  it('2. reading a shop by id gives 404, same as a shop that does not exist', async () => {
    const foreign = await ctx.http.get(`/shops/${alice.shopId}`).set(mallory.auth).expect(404);
    const missing = await ctx.http.get(`/shops/${randomUUID()}`).set(mallory.auth).expect(404);
    expect(foreign.body).toEqual(missing.body);
  });

  it('3. deleting it gives 404 and the shop stays', async () => {
    await ctx.http.delete(`/shops/${alice.shopId}`).set(mallory.auth).expect(404);
    expect(await ctx.prisma.shop.count({ where: { id: alice.shopId } })).toBe(1);
  });

  it('4. connecting a shop "for" another user: extra fields are ignored', async () => {
    const res = await ctx.http
      .post('/shops')
      .set(mallory.auth)
      .send({ marketplace: 'WB', apiKey: 'wb-demo-key-no-feedbacks', userId: alice.userId })
      .expect(201);
    const row = await ctx.prisma.shop.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row.userId).toBe(mallory.userId);
  });

  it('5. path tricks: not a uuid, SQL in the id', async () => {
    for (const id of ['1', `${alice.shopId}'--`, `${alice.shopId} OR 1=1`, '..%2F..%2Fshops']) {
      await ctx.http
        .get(`/shops/${encodeURIComponent(id)}`)
        .set(mallory.auth)
        .expect(404);
    }
  });
});

describe('orders and dashboard of another seller', () => {
  it('6. orders with the other shop id give 404', async () => {
    const res = await ctx.http.get(`/orders?shopId=${alice.shopId}`).set(mallory.auth);
    expect(res.status).toBe(404);
    expectNoAliceData(res.body);
  });

  it('7. dashboard with the other shop id gives 404', async () => {
    const res = await ctx.http.get(`/dashboard?shopId=${alice.shopId}`).set(mallory.auth);
    expect(res.status).toBe(404);
    expectNoAliceData(res.body);
  });

  it('8. own orders and dashboard never mix in the other seller', async () => {
    const orders = await ctx.http.get('/orders').set(mallory.auth).expect(200);
    const dashboard = await ctx.http.get('/dashboard?period=30').set(mallory.auth).expect(200);
    expectNoAliceData([orders.body, dashboard.body]);
  });

  it('9. a forged page cursor pointing at the other order shows nothing of it', async () => {
    const cursor = encodeCursor({
      orderedAt: new Date(ALICE_ORDERED_AT.getTime() + 1),
      id: aliceOrderId,
    });
    const res = await ctx.http.get(`/orders?cursor=${cursor}`).set(mallory.auth).expect(200);
    expect(res.body.items).toEqual([]);
  });

  it('10. SQL injection in the search box', async () => {
    for (const q of ["' OR 1=1 --", "%' OR '1'='1", '\\', '_%']) {
      const res = await ctx.http.get('/orders').query({ q }).set(mallory.auth).expect(200);
      expectNoAliceData(res.body);
    }
    // Injection in a typed parameter is rejected before any SQL.
    await ctx.http.get("/orders?status=BUYOUT'--").set(mallory.auth).expect(400);
    await ctx.http.get("/orders?shopId=x' OR 1=1--").set(mallory.auth).expect(400);
  });
});

describe('reviews and AI drafts of another seller', () => {
  it('11. reviews list with the other shop id is empty', async () => {
    const res = await ctx.http.get(`/reviews?shopId=${alice.shopId}`).set(mallory.auth).expect(200);
    expect(res.body.items).toEqual([]);
    const forged = encodeReviewCursor({
      publishedAt: new Date(ALICE_ORDERED_AT.getTime() + 1),
      id: aliceReviewId,
    });
    const page = await ctx.http.get(`/reviews?cursor=${forged}`).set(mallory.auth).expect(200);
    expectNoAliceData([res.body, page.body]);
  });

  it('12. a draft for the other review gives 404 and costs Alice nothing', async () => {
    await ctx.http.post(`/reviews/${aliceReviewId}/draft`).set(mallory.auth).send({}).expect(404);
    expect(await ctx.prisma.reviewDraft.count()).toBe(0);
    const quota = await ctx.http.get('/ai/quota').set(alice.auth).expect(200);
    expect(quota.body.used).toBe(0);
  });
});

describe('API keys', () => {
  it('13. no endpoint returns a key, its ciphertext or fingerprint', async () => {
    const row = await ctx.prisma.shop.findUniqueOrThrow({ where: { id: alice.shopId } });
    const bodies = await Promise.all(
      [
        '/shops',
        `/shops/${alice.shopId}`,
        '/orders',
        '/dashboard',
        '/reviews',
        '/me',
        '/settings/notifications',
        '/ai/quota',
      ].map(async (path) => (await ctx.http.get(path).set(alice.auth)).text),
    );
    const all = bodies.join('\n');
    expect(all).toContain(alice.shopId);
    for (const secret of [ALICE_KEY, row.apiKeyEnc, row.keyFingerprint, 'apiKeyEnc']) {
      expect(all).not.toContain(secret);
    }
  });

  it('14. a database dump alone does not give the key', async () => {
    const rows = await ctx.prisma.$queryRawUnsafe<unknown[]>('SELECT * FROM "Shop"');
    const dump = JSON.stringify(rows);
    expect(dump).not.toContain(ALICE_KEY);
    expect(dump).not.toContain(MALLORY_KEY);
  });

  it('15. moving the other ciphertext into your own row does not decrypt it', async () => {
    const aliceRow = await ctx.prisma.shop.findUniqueOrThrow({ where: { id: alice.shopId } });
    // Imagine SQL access: Mallory copies Alice's encrypted key into her own shop.
    await ctx.prisma.shop.update({
      where: { id: mallory.shopId },
      data: { apiKeyEnc: aliceRow.apiKeyEnc },
    });
    const { SecretBox } = await import('@sellerpulse/crypto');
    const box = new SecretBox(testEnv()['ENCRYPTION_KEY']!);
    expect(() => box.decrypt(aliceRow.apiKeyEnc, `shop:${mallory.shopId}`)).toThrow();
    expect(box.decrypt(aliceRow.apiKeyEnc, `shop:${alice.shopId}`)).toBe(ALICE_KEY);
  });
});

describe('pretending to be someone else', () => {
  const sign = (sub: string, key: string, exp = '15m') =>
    new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(sub)
      .setIssuer('sellerpulse-api')
      .setAudience('sellerpulse-web')
      .setIssuedAt()
      .setExpirationTime(exp)
      .sign(new TextEncoder().encode(key));

  it('16. no token, a broken token, a token from another key', async () => {
    await ctx.http.get('/shops').expect(401);
    await ctx.http.get('/shops').set('Authorization', 'Bearer abc.def.ghi').expect(401);
    await ctx.http
      .get('/shops')
      .set('Authorization', alice.auth.Authorization.slice(7))
      .expect(401);
    const forged = await sign(alice.userId, 'guessed-secret-guessed-secret-guessed-secret');
    await ctx.http.get('/shops').set('Authorization', `Bearer ${forged}`).expect(401);
  });

  it('17. alg "none" and a changed user id in a real token', async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      sub: alice.userId,
      iss: 'sellerpulse-api',
      aud: 'sellerpulse-web',
      iat: now,
      exp: now + 600,
    };
    const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64(claims)}.`;
    await ctx.http.get('/shops').set('Authorization', `Bearer ${none}`).expect(401);

    // Mallory's own valid token with the subject swapped: the signature no longer matches.
    const [header, , signature] = mallory.auth.Authorization.slice(7).split('.');
    const swapped = `${header}.${b64(claims)}.${signature}`;
    await ctx.http.get('/shops').set('Authorization', `Bearer ${swapped}`).expect(401);
  });

  it('18. an expired token', async () => {
    const expired = await sign(alice.userId, JWT_SECRET, '-1s');
    await ctx.http.get('/shops').set('Authorization', `Bearer ${expired}`).expect(401);
  });

  it('19. a correctly signed token for a deleted user gets nothing', async () => {
    // Shows why the secret must stay secret: with it, anyone can sign any user id.
    const ghost = await sign(randomUUID(), JWT_SECRET);
    const res = await ctx.http.get('/shops').set('Authorization', `Bearer ${ghost}`).expect(200);
    expect(res.body).toEqual([]);
  });

  it('20. a refresh token after logout, and a made-up one', async () => {
    await ctx.http.post('/auth/logout').set('Cookie', alice.cookie).expect(204);
    await ctx.http.post('/auth/refresh').set('Cookie', alice.cookie).expect(401);
    const fake = `sp_refresh=${createHmac('sha256', 'x').update('y').digest('base64url')}`;
    await ctx.http.post('/auth/refresh').set('Cookie', fake).expect(401);
  });

  it('21. the refresh cookie is not readable by page scripts and not sent to other sites', async () => {
    const res = await ctx.http
      .post('/auth/login')
      .send({ email: 'mallory@example.test', password: 'correct horse battery' })
      .expect(200);
    const cookie = refreshCookie(res)!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/auth/);
  });

  it('22. another site cannot read API answers (CORS)', async () => {
    const res = await ctx.http
      .get('/shops')
      .set(mallory.auth)
      .set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).not.toBe('https://evil.example');
    const ok = await ctx.http.get('/health').set('Origin', 'http://web.test');
    expect(ok.headers['access-control-allow-origin']).toBe('http://web.test');
  });

  it('23. password reset and register do not tell whether an email exists', async () => {
    const known = await ctx.http
      .post('/auth/forgot-password')
      .send({ email: 'alice@example.test' });
    const unknown = await ctx.http
      .post('/auth/forgot-password')
      .send({ email: 'nobody@example.test' });
    expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);
    const again = await ctx.http
      .post('/auth/register')
      .send({ email: 'alice@example.test', password: 'another long password' });
    const fresh = await ctx.http
      .post('/auth/register')
      .send({ email: 'new@example.test', password: 'another long password' });
    expect([again.status, again.body]).toEqual([fresh.status, fresh.body]);
  });
});

describe('settings and Telegram of another seller', () => {
  it('24. settings cannot be written for another user or with extra fields', async () => {
    await ctx.http
      .patch('/settings/notifications')
      .set(mallory.auth)
      .send({ userId: alice.userId, notifyNewOrders: false })
      .expect(400);
    await ctx.http
      .patch('/settings/notifications')
      .set(mallory.auth)
      .send({ email: 'alice@example.test' })
      .expect(400);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: alice.userId } });
    expect(user.notifyNewOrders).toBe(true);
  });

  it('25. the Telegram link token is stored only as a hash', async () => {
    const res = await ctx.http.post('/telegram/link').set(alice.auth).expect(201);
    const token = new URL(res.body.url).searchParams.get('start')!;
    const dump = JSON.stringify(await ctx.prisma.telegramLinkToken.findMany());
    expect(dump).not.toContain(token);
  });
});

describe('response headers', () => {
  it('26. private answers are not cached and not framed', async () => {
    const res = await ctx.http.get('/shops').set(alice.auth).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('database', () => {
  it('27. every table has row level security on (Supabase Data API sees nothing)', async () => {
    const open = await ctx.prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = current_schema() AND NOT rowsecurity`;
    expect(open.map((t) => t.tablename)).toEqual([]);
  });
});

describe('client address behind proxies', () => {
  it('28. without TRUST_PROXY a forged X-Forwarded-For does not dodge the login limit', async () => {
    for (let i = 0; i < 12; i++) {
      await ctx.http
        .post('/auth/login')
        .set('X-Forwarded-For', `203.0.113.${i}`)
        .send({ email: 'alice@example.test', password: 'wrong password!' });
    }
    const res = await ctx.http
      .post('/auth/login')
      .set('X-Forwarded-For', '203.0.113.200')
      .send({ email: 'alice@example.test', password: 'wrong password!' });
    expect(res.status).toBe(429);
  });
});
