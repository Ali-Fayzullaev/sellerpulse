import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sha256 } from '../src/auth/crypto.js';
import { TELEGRAM_LINK_LIMIT } from '../src/notifications/notifications.service.js';
import { createTestApp, login, registerVerified, resetState, type TestContext } from './helpers.js';

let ctx: TestContext;

beforeAll(async () => {
  process.env['TELEGRAM_LINK_BASE'] = 'https://t.me/sellerpulse_demo_bot';
  ctx = await createTestApp();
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

describe('notification settings', () => {
  it('need a login', async () => {
    await ctx.http.get('/settings/notifications').expect(401);
    await ctx.http.post('/telegram/link').expect(401);
    await ctx.http.delete('/telegram/link').expect(401);
  });

  it('start with everything on and no chat', async () => {
    const { auth } = await seller('a@example.test');
    const res = await ctx.http.get('/settings/notifications').set(auth).expect(200);
    expect(res.body).toEqual({
      telegram: { linked: false, username: null, firstName: null, linkedAt: null },
      notifyNewOrders: true,
      notifyLowStock: true,
      notifyBadReviews: true,
      timezone: 'Europe/Moscow',
    });
  });

  it('change only the fields that are sent', async () => {
    const { auth } = await seller('a@example.test');
    const res = await ctx.http
      .patch('/settings/notifications')
      .set(auth)
      .send({ notifyNewOrders: false, timezone: 'Asia/Novosibirsk' })
      .expect(200);
    expect(res.body).toMatchObject({
      notifyNewOrders: false,
      notifyLowStock: true,
      timezone: 'Asia/Novosibirsk',
    });
  });

  it('reject unknown timezones, unknown fields and empty updates', async () => {
    const { auth } = await seller('a@example.test');
    const patch = (body: object) => ctx.http.patch('/settings/notifications').set(auth).send(body);
    await patch({ timezone: 'Mars/Olympus' }).expect(400);
    await patch({ notifyNewOrders: 'yes' }).expect(400);
    await patch({ chatId: 1 }).expect(400);
    await patch({}).expect(400);
  });
});

describe('Telegram link', () => {
  it('gives a one-time deep link and stores only its hash', async () => {
    const { userId, auth } = await seller('a@example.test');
    const res = await ctx.http.post('/telegram/link').set(auth).expect(201);
    const url = new URL(res.body.url);
    expect(`${url.origin}${url.pathname}`).toBe('https://t.me/sellerpulse_demo_bot');
    const token = url.searchParams.get('start')!;
    // Telegram allows up to 64 characters of A-Z, a-z, 0-9, _ and -.
    expect(token).toMatch(/^[A-Za-z0-9_-]{1,64}$/);

    const rows = await ctx.prisma.telegramLinkToken.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).toBe(sha256(token));
    expect(JSON.stringify(rows)).not.toContain(token);
    const ttl = new Date(res.body.expiresAt).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(14 * 60_000);
    expect(ttl).toBeLessThanOrEqual(15 * 60_000);
  });

  it('a new link replaces the old unused one', async () => {
    const { userId, auth } = await seller('a@example.test');
    const first = await ctx.http.post('/telegram/link').set(auth).expect(201);
    await ctx.http.post('/telegram/link').set(auth).expect(201);
    const rows = await ctx.prisma.telegramLinkToken.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    const oldToken = new URL(first.body.url).searchParams.get('start')!;
    expect(rows[0]!.tokenHash).not.toBe(sha256(oldToken));
  });

  it(`limits links to ${TELEGRAM_LINK_LIMIT.perUser} per hour`, async () => {
    const { auth } = await seller('a@example.test');
    for (let i = 0; i < TELEGRAM_LINK_LIMIT.perUser; i++) {
      await ctx.http.post('/telegram/link').set(auth).expect(201);
    }
    await ctx.http.post('/telegram/link').set(auth).expect(429);
  });

  it('unlinks the chat, skips waiting notifications, and touches only own data', async () => {
    const a = await seller('a@example.test');
    const b = await seller('b@example.test');
    for (const [userId, chatId] of [
      [a.userId, 987654321123n],
      [b.userId, 222n],
    ] as const) {
      await ctx.prisma.telegramLink.create({ data: { userId, chatId, username: 'demo_user' } });
      await ctx.prisma.notification.create({
        data: {
          userId,
          kind: 'NEW_ORDER',
          dedupeKey: `test:${userId}`,
          payload: {},
          sendAfter: new Date(),
        },
      });
    }

    const linked = await ctx.http.get('/settings/notifications').set(a.auth).expect(200);
    expect(linked.body.telegram).toMatchObject({ linked: true, username: 'demo_user' });
    expect(JSON.stringify(linked.body)).not.toContain('987654321123');

    await ctx.http.delete('/telegram/link').set(a.auth).expect(204);
    await ctx.http.delete('/telegram/link').set(a.auth).expect(404);

    const after = await ctx.http.get('/settings/notifications').set(a.auth).expect(200);
    expect(after.body.telegram.linked).toBe(false);
    const statuses = await ctx.prisma.notification.findMany({
      select: { userId: true, status: true },
    });
    expect(statuses).toEqual(
      expect.arrayContaining([
        { userId: a.userId, status: 'SKIPPED' },
        { userId: b.userId, status: 'PENDING' },
      ]),
    );
    expect(await ctx.prisma.telegramLink.count({ where: { userId: b.userId } })).toBe(1);
  });
});
