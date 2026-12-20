import { buildOzonServer, buildWbServer } from '@sellerpulse/mock-marketplaces';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DemoService } from '../src/demo/demo.service.js';
import { createTestApp, login, resetState, type TestContext } from './helpers.js';

const DEMO_EMAIL = 'demo@example.test';
const DEMO_PASSWORD = 'demo-password-123';

let ctx: TestContext;
let wb: FastifyInstance;
let ozon: FastifyInstance;

async function demoShops() {
  return ctx.prisma.shop.findMany({
    where: { user: { email: DEMO_EMAIL } },
    select: { id: true, marketplace: true, name: true },
    orderBy: { marketplace: 'asc' },
  });
}

beforeAll(async () => {
  wb = buildWbServer({ control: { rateLimits: false } });
  ozon = buildOzonServer();
  const wbUrl = await wb.listen({ port: 0, host: '127.0.0.1' });
  process.env['OZON_API_URL'] = await ozon.listen({ port: 0, host: '127.0.0.1' });
  process.env['WB_COMMON_API_URL'] = `${wbUrl}/common-api`;
  process.env['WB_CONTENT_API_URL'] = `${wbUrl}/content-api`;
  process.env['WB_ANALYTICS_API_URL'] = `${wbUrl}/seller-analytics-api`;
  process.env['WB_FEEDBACKS_API_URL'] = `${wbUrl}/feedbacks-api`;
  process.env['DEMO_MODE'] = 'true';

  // A clean database before the app starts: the demo account is made on start.
  const cleanup = await createTestApp();
  await resetState(cleanup);
  await cleanup.app.close();

  ctx = await createTestApp();
  // Wait for the background start-up task.
  for (let i = 0; i < 150 && (await demoShops()).length < 2; i++) {
    await new Promise((r) => setTimeout(r, 100));
  }
});

afterAll(async () => {
  await ctx?.app.close();
  await wb?.close();
  await ozon?.close();
});

describe('demo mode', () => {
  it('creates the demo account with a WB and an Ozon shop, ready to log in', async () => {
    expect((await demoShops()).map((s) => s.marketplace)).toEqual(['WB', 'OZON']);
    const { accessToken } = await login(ctx, DEMO_EMAIL, DEMO_PASSWORD);
    const shops = await ctx.http
      .get('/shops')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(shops.body).toHaveLength(2);
  });

  it('is safe to run again and puts back the public password', async () => {
    await ctx.prisma.user.update({
      where: { email: DEMO_EMAIL },
      data: { passwordHash: 'changed' },
    });
    await ctx.app.get(DemoService).ensure();
    expect(await demoShops()).toHaveLength(2);
    await login(ctx, DEMO_EMAIL, DEMO_PASSWORD);
  });

  it('keeps the demo shops: they cannot be disconnected', async () => {
    const { accessToken } = await login(ctx, DEMO_EMAIL, DEMO_PASSWORD);
    const [shop] = await demoShops();
    const res = await ctx.http
      .delete(`/shops/${shop!.id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(403);
    expect(res.body.code).toBe('DEMO_ACCOUNT');
    expect(await demoShops()).toHaveLength(2);
  });

  it('signs up without an email: the account works at once', async () => {
    const email = 'visitor@example.test';
    const res = await ctx.http
      .post('/auth/register')
      .send({ email, password: 'visitor-password' })
      .expect(202);
    expect(res.body).toEqual({ message: 'Аккаунт создан, можно войти', ready: true });
    expect(ctx.mailer.messages).toHaveLength(0);
    await login(ctx, email, 'visitor-password');
  });

  it('signing up with a taken email answers the same and changes nothing', async () => {
    const res = await ctx.http
      .post('/auth/register')
      .send({ email: DEMO_EMAIL, password: 'attacker-password' })
      .expect(202);
    expect(res.body.ready).toBe(true);
    await login(ctx, DEMO_EMAIL, DEMO_PASSWORD);
    await ctx.http
      .post('/auth/login')
      .send({ email: DEMO_EMAIL, password: 'attacker-password' })
      .expect(401);
  });

  it('a visitor can disconnect their own shops', async () => {
    const { accessToken } = await login(ctx, 'visitor@example.test', 'visitor-password');
    const auth = { Authorization: `Bearer ${accessToken}` };
    const shop = await ctx.http
      .post('/shops')
      .set(auth)
      .send({ marketplace: 'WB', apiKey: 'wb-demo-key-2' })
      .expect(201);
    await ctx.http.delete(`/shops/${shop.body.id}`).set(auth).expect(204);
  });
});
