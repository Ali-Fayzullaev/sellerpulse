import { SignJWT } from 'jose';
import { sha256 } from '../src/auth/crypto.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EMAIL_SEND_LIMIT, LOGIN_LIMITS, REFRESH_GRACE_SEC } from '../src/auth/auth.service.js';
import {
  cookiePair,
  createTestApp,
  login,
  PASSWORD,
  refreshCookie,
  registerVerified,
  resetState,
  tokenFrom,
  type TestContext,
} from './helpers.js';

const EMAIL = 'seller@example.test';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp();
});

afterAll(async () => {
  await ctx.app.close();
});

beforeEach(async () => {
  await resetState(ctx);
});

describe('register', () => {
  it('creates a user, stores only a hash and sends a verification link', async () => {
    const res = await ctx.http
      .post('/auth/register')
      .send({ email: ' Seller@Example.TEST ', password: PASSWORD })
      .expect(202);

    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(user.passwordHash).not.toContain(PASSWORD);
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.emailVerifiedAt).toBeNull();
    expect(ctx.mailer.lastTo(EMAIL)?.text).toContain('http://web.test/verify-email?token=');
  });

  it('answers the same for an existing email and does not create a second user', async () => {
    await registerVerified(ctx, EMAIL);
    const first = await ctx.http
      .post('/auth/register')
      .send({ email: 'new@example.test', password: PASSWORD })
      .expect(202);
    const again = await ctx.http
      .post('/auth/register')
      .send({ email: EMAIL, password: 'another password' })
      .expect(202);

    expect(again.body).toEqual(first.body);
    expect(await ctx.prisma.user.count({ where: { email: EMAIL } })).toBe(1);
    expect(ctx.mailer.lastTo(EMAIL)?.subject).toContain('аккаунт уже есть');
  });

  it('rejects invalid input without echoing the password', async () => {
    const res = await ctx.http
      .post('/auth/register')
      .send({ email: 'not-an-email', password: 'short' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.issues.map((i: { path: string }) => i.path).sort()).toEqual([
      'email',
      'password',
    ]);
    expect(JSON.stringify(res.body)).not.toContain('short');
  });
});

describe('verify email', () => {
  async function registerAndGetToken(): Promise<string> {
    await ctx.http.post('/auth/register').send({ email: EMAIL, password: PASSWORD }).expect(202);
    return tokenFrom(ctx.mailer.lastTo(EMAIL));
  }

  it('confirms the email once; the link cannot be reused', async () => {
    const token = await registerAndGetToken();
    await ctx.http.post('/auth/verify-email').send({ token }).expect(200);
    const reuse = await ctx.http.post('/auth/verify-email').send({ token }).expect(400);
    expect(reuse.body.code).toBe('INVALID_OR_EXPIRED_LINK');
  });

  it('rejects an expired link', async () => {
    const token = await registerAndGetToken();
    await ctx.prisma.emailToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await ctx.http.post('/auth/verify-email').send({ token }).expect(400);
  });

  it('rejects an unknown token', async () => {
    await ctx.http
      .post('/auth/verify-email')
      .send({ token: 'A'.repeat(43) })
      .expect(400);
  });

  it('does not accept a password reset token', async () => {
    await registerVerified(ctx, EMAIL);
    await ctx.http.post('/auth/forgot-password').send({ email: EMAIL }).expect(202);
    const resetToken = tokenFrom(ctx.mailer.lastTo(EMAIL));
    await ctx.http.post('/auth/verify-email').send({ token: resetToken }).expect(400);
  });

  it('resend sends a new link only to unverified users', async () => {
    await ctx.http.post('/auth/register').send({ email: EMAIL, password: PASSWORD });
    await ctx.http.post('/auth/resend-verification').send({ email: EMAIL }).expect(202);
    expect(ctx.mailer.messages.filter((m) => m.to === EMAIL)).toHaveLength(2);

    await ctx.http
      .post('/auth/resend-verification')
      .send({ email: 'nobody@example.test' })
      .expect(202);
    expect(ctx.mailer.lastTo('nobody@example.test')).toBeUndefined();
  });
});

describe('login', () => {
  it('refuses an unverified email only after the right password', async () => {
    await ctx.http.post('/auth/register').send({ email: EMAIL, password: PASSWORD });
    const wrong = await ctx.http
      .post('/auth/login')
      .send({ email: EMAIL, password: 'wrong password' })
      .expect(401);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    const right = await ctx.http
      .post('/auth/login')
      .send({ email: EMAIL, password: PASSWORD })
      .expect(403);
    expect(right.body.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('gives the same error for a wrong password and an unknown email', async () => {
    await registerVerified(ctx, EMAIL);
    const wrong = await ctx.http
      .post('/auth/login')
      .send({ email: EMAIL, password: 'wrong password' })
      .expect(401);
    const unknown = await ctx.http
      .post('/auth/login')
      .send({ email: 'nobody@example.test', password: 'wrong password' })
      .expect(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('returns an access token and a safe refresh cookie', async () => {
    await registerVerified(ctx, EMAIL);
    const res = await ctx.http
      .post('/auth/login')
      .send({ email: EMAIL, password: PASSWORD })
      .expect(200);

    expect(Object.keys(res.body).sort()).toEqual(['accessToken', 'expiresIn']);
    expect(res.body.expiresIn).toBe(900);
    const cookie = refreshCookie(res)!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/auth/i);
  });

  it(`blocks after ${LOGIN_LIMITS.perEmailAndIp} failed attempts, even with the right password`, async () => {
    await registerVerified(ctx, EMAIL);
    for (let i = 0; i < LOGIN_LIMITS.perEmailAndIp; i++) {
      await ctx.http
        .post('/auth/login')
        .send({ email: EMAIL, password: 'wrong password' })
        .expect(401);
    }
    const blocked = await ctx.http
      .post('/auth/login')
      .send({ email: EMAIL, password: PASSWORD })
      .expect(429);
    expect(blocked.body.code).toBe('TOO_MANY_ATTEMPTS');
    expect(blocked.body.retryAfterSec).toBeGreaterThan(0);
  });

  it('a successful login resets the failure counter', async () => {
    await registerVerified(ctx, EMAIL);
    for (let i = 0; i < LOGIN_LIMITS.perEmailAndIp - 1; i++) {
      await ctx.http.post('/auth/login').send({ email: EMAIL, password: 'wrong password' });
    }
    await login(ctx, EMAIL);
    await ctx.http
      .post('/auth/login')
      .send({ email: EMAIL, password: 'wrong password' })
      .expect(401);
  });
});

describe('GET /me (access token)', () => {
  it('returns the current user', async () => {
    await registerVerified(ctx, EMAIL);
    const { accessToken } = await login(ctx, EMAIL);
    const res = await ctx.http.get('/me').set('Authorization', `Bearer ${accessToken}`).expect(200);
    expect(res.body).toEqual({ id: expect.any(String), email: EMAIL, timezone: 'Europe/Moscow' });
  });

  it('each user sees only themselves', async () => {
    await registerVerified(ctx, 'a@example.test');
    await registerVerified(ctx, 'b@example.test');
    const a = await login(ctx, 'a@example.test');
    const b = await login(ctx, 'b@example.test');
    const meA = await ctx.http.get('/me').set('Authorization', `Bearer ${a.accessToken}`);
    const meB = await ctx.http.get('/me').set('Authorization', `Bearer ${b.accessToken}`);
    expect(meA.body.email).toBe('a@example.test');
    expect(meB.body.email).toBe('b@example.test');
  });

  it('rejects a missing, malformed or forged token', async () => {
    await ctx.http.get('/me').expect(401);
    await ctx.http.get('/me').set('Authorization', 'Bearer not-a-jwt').expect(401);
    await ctx.http.get('/me').set('Authorization', 'Basic abc').expect(401);

    await registerVerified(ctx, EMAIL);
    const { accessToken } = await login(ctx, EMAIL);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: EMAIL } });
    const forged = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer('sellerpulse-api')
      .setAudience('sellerpulse-web')
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode('another-secret-that-is-long-enough-1234567'));
    await ctx.http.get('/me').set('Authorization', `Bearer ${forged}`).expect(401);

    const [header, payload] = accessToken.split('.');
    const unsigned = `${header}.${payload}.`;
    await ctx.http.get('/me').set('Authorization', `Bearer ${unsigned}`).expect(401);
  });

  it('rejects an expired token', async () => {
    await registerVerified(ctx, EMAIL);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: EMAIL } });
    const expired = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer('sellerpulse-api')
      .setAudience('sellerpulse-web')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(new TextEncoder().encode(process.env['JWT_ACCESS_SECRET']!));
    await ctx.http.get('/me').set('Authorization', `Bearer ${expired}`).expect(401);
  });
});

describe('refresh token rotation', () => {
  it('needs a cookie', async () => {
    const res = await ctx.http.post('/auth/refresh').expect(401);
    expect(res.body.code).toBe('INVALID_REFRESH_TOKEN');
  });

  it('issues a new pair and revokes the old refresh token', async () => {
    await registerVerified(ctx, EMAIL);
    const { cookie } = await login(ctx, EMAIL);

    const res = await ctx.http.post('/auth/refresh').set('Cookie', cookie).expect(200);
    const next = cookiePair(refreshCookie(res));
    expect(next).not.toBe(cookie);
    await ctx.http.get('/me').set('Authorization', `Bearer ${res.body.accessToken}`).expect(200);
    await ctx.http.post('/auth/refresh').set('Cookie', next).expect(200);
  });

  it('reuse of an old token revokes the whole session family', async () => {
    await registerVerified(ctx, EMAIL);
    const { cookie: stolen } = await login(ctx, EMAIL);
    const res = await ctx.http.post('/auth/refresh').set('Cookie', stolen).expect(200);
    const legit = cookiePair(refreshCookie(res));
    // The owner keeps using the session: the replacement is now used.
    const later = await ctx.http.post('/auth/refresh').set('Cookie', legit).expect(200);
    const latest = cookiePair(refreshCookie(later));

    await ctx.http.post('/auth/refresh').set('Cookie', stolen).expect(401);
    await ctx.http.post('/auth/refresh').set('Cookie', latest).expect(401);
  });

  it('a lost refresh answer can be retried within the grace period', async () => {
    await registerVerified(ctx, EMAIL);
    const { cookie: first } = await login(ctx, EMAIL);
    // The server rotates, but the browser never stores the answer (page reload).
    const lost = cookiePair(
      refreshCookie(await ctx.http.post('/auth/refresh').set('Cookie', first).expect(200)),
    );

    const retry = await ctx.http.post('/auth/refresh').set('Cookie', first).expect(200);
    const current = cookiePair(refreshCookie(retry));
    expect(current).not.toBe(lost);
    await ctx.http.get('/me').set('Authorization', `Bearer ${retry.body.accessToken}`).expect(200);
    await ctx.http.post('/auth/refresh').set('Cookie', current).expect(200);
    // The lost token was retired and cannot be used.
    await ctx.http.post('/auth/refresh').set('Cookie', lost).expect(401);
  });

  it('two refreshes with the same cookie at once (reload during a refresh) keep the session', async () => {
    await registerVerified(ctx, EMAIL);
    const { cookie } = await login(ctx, EMAIL);
    const [a, b] = await Promise.all([
      ctx.http.post('/auth/refresh').set('Cookie', cookie),
      ctx.http.post('/auth/refresh').set('Cookie', cookie),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    // The two were serialized: the later one retired the earlier one's token.
    // Exactly one new cookie stays live, and it works (the browser keeps the last answer).
    const fresh = [cookiePair(refreshCookie(a)), cookiePair(refreshCookie(b))];
    const live = await ctx.prisma.refreshToken.findMany({ where: { revokedAt: null } });
    expect(live).toHaveLength(1);
    const kept = fresh.find((c) => sha256(c.split('=')[1]!) === live[0]!.tokenHash);
    expect(kept).toBeDefined();
    await ctx.http.post('/auth/refresh').set('Cookie', kept!).expect(200);
    expect(JSON.stringify(a.body)).not.toContain('refreshTokenId');
  });

  it('after the grace period an old token is treated as stolen', async () => {
    await registerVerified(ctx, EMAIL);
    const { cookie: old } = await login(ctx, EMAIL);
    const res = await ctx.http.post('/auth/refresh').set('Cookie', old).expect(200);
    const current = cookiePair(refreshCookie(res));
    await ctx.prisma.refreshToken.updateMany({
      where: { revokedAt: { not: null } },
      data: { revokedAt: new Date(Date.now() - (REFRESH_GRACE_SEC + 5) * 1000) },
    });

    await ctx.http.post('/auth/refresh').set('Cookie', old).expect(401);
    await ctx.http.post('/auth/refresh').set('Cookie', current).expect(401);
  });

  it('a logged-out token is never revived', async () => {
    await registerVerified(ctx, EMAIL);
    const { cookie } = await login(ctx, EMAIL);
    await ctx.http.post('/auth/logout').set('Cookie', cookie).expect(204);
    await ctx.http.post('/auth/refresh').set('Cookie', cookie).expect(401);
  });

  it('other sessions are not affected by reuse in one family', async () => {
    await registerVerified(ctx, EMAIL);
    const laptop = await login(ctx, EMAIL);
    const phone = await login(ctx, EMAIL);
    const rotated = await ctx.http.post('/auth/refresh').set('Cookie', laptop.cookie).expect(200);
    await ctx.http
      .post('/auth/refresh')
      .set('Cookie', cookiePair(refreshCookie(rotated)))
      .expect(200);
    await ctx.http.post('/auth/refresh').set('Cookie', laptop.cookie).expect(401);
    await ctx.http.post('/auth/refresh').set('Cookie', phone.cookie).expect(200);
  });

  it('rejects an expired refresh token', async () => {
    await registerVerified(ctx, EMAIL);
    const { cookie } = await login(ctx, EMAIL);
    await ctx.prisma.refreshToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await ctx.http.post('/auth/refresh').set('Cookie', cookie).expect(401);
  });

  it('stores only hashes of refresh tokens', async () => {
    await registerVerified(ctx, EMAIL);
    const { cookie } = await login(ctx, EMAIL);
    const raw = cookie.split('=')[1]!;
    const rows = await ctx.prisma.refreshToken.findMany();
    expect(rows.some((r) => r.tokenHash === raw)).toBe(false);
  });
});

describe('logout', () => {
  it('revokes the refresh token and clears the cookie', async () => {
    await registerVerified(ctx, EMAIL);
    const { cookie } = await login(ctx, EMAIL);
    const res = await ctx.http.post('/auth/logout').set('Cookie', cookie).expect(204);
    expect(refreshCookie(res)).toMatch(/sp_refresh=;/);
    await ctx.http.post('/auth/refresh').set('Cookie', cookie).expect(401);
  });

  it('works without a cookie', async () => {
    await ctx.http.post('/auth/logout').expect(204);
  });
});

describe('password reset', () => {
  it('answers the same for unknown emails and sends nothing', async () => {
    const res = await ctx.http
      .post('/auth/forgot-password')
      .send({ email: 'nobody@example.test' })
      .expect(202);
    expect(res.body.message).toBeTruthy();
    expect(ctx.mailer.messages).toHaveLength(0);
  });

  it('sets a new password, logs out all sessions, and the link works once', async () => {
    await registerVerified(ctx, EMAIL);
    const session = await login(ctx, EMAIL);

    await ctx.http.post('/auth/forgot-password').send({ email: EMAIL }).expect(202);
    const token = tokenFrom(ctx.mailer.lastTo(EMAIL));
    const newPassword = 'a brand new password';
    await ctx.http.post('/auth/reset-password').send({ token, password: newPassword }).expect(200);

    await ctx.http.post('/auth/refresh').set('Cookie', session.cookie).expect(401);
    await ctx.http.post('/auth/login').send({ email: EMAIL, password: PASSWORD }).expect(401);
    await login(ctx, EMAIL, newPassword);
    await ctx.http
      .post('/auth/reset-password')
      .send({ token, password: 'yet another password' })
      .expect(400);
  });

  it('an older reset link stops working after a reset', async () => {
    await registerVerified(ctx, EMAIL);
    await ctx.http.post('/auth/forgot-password').send({ email: EMAIL });
    const older = tokenFrom(ctx.mailer.lastTo(EMAIL));
    await ctx.http.post('/auth/forgot-password').send({ email: EMAIL });
    const newer = tokenFrom(ctx.mailer.lastTo(EMAIL));

    await ctx.http
      .post('/auth/reset-password')
      .send({ token: newer, password: 'a brand new password' })
      .expect(200);
    await ctx.http
      .post('/auth/reset-password')
      .send({ token: older, password: 'other new password' })
      .expect(400);
  });

  it(`sends at most ${EMAIL_SEND_LIMIT.perEmail} emails per hour to one address`, async () => {
    await registerVerified(ctx, EMAIL);
    ctx.mailer.messages.length = 0;
    for (let i = 0; i < EMAIL_SEND_LIMIT.perEmail + 2; i++) {
      await ctx.http.post('/auth/forgot-password').send({ email: EMAIL }).expect(202);
    }
    expect(ctx.mailer.messages).toHaveLength(EMAIL_SEND_LIMIT.perEmail);
  });

  it('rejects a weak new password', async () => {
    await registerVerified(ctx, EMAIL);
    await ctx.http.post('/auth/forgot-password').send({ email: EMAIL });
    const token = tokenFrom(ctx.mailer.lastTo(EMAIL));
    await ctx.http.post('/auth/reset-password').send({ token, password: 'short' }).expect(400);
  });
});
