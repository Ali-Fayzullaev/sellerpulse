import 'reflect-metadata';
import type { INestApplication, LoggerService } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { PrismaClient } from '@sellerpulse/db';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { expect } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { APP_CONFIG, type AppConfig } from '../src/config.js';
import { InMemoryMailer, type MailMessage } from '../src/core/mailer.js';
import { CLOCK, MAILER, PRISMA, REDIS, type Clock } from '../src/core/tokens.js';
import { configureApp } from '../src/setup.js';

export interface TestContext {
  app: INestApplication;
  http: ReturnType<typeof request>;
  mailer: InMemoryMailer;
  prisma: PrismaClient;
  redis: Redis;
}

export async function createTestApp(
  options: { logger?: LoggerService; clock?: Clock } = {},
): Promise<TestContext> {
  const mailer = new InMemoryMailer();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MAILER)
    .useValue(mailer)
    .overrideProvider(CLOCK)
    .useValue(options.clock ?? { now: () => new Date() })
    .compile();
  const app = moduleRef.createNestApplication();
  if (options.logger) app.useLogger(options.logger);
  configureApp(app, app.get<AppConfig>(APP_CONFIG));
  await app.init();
  return {
    app,
    http: request(app.getHttpServer()),
    mailer,
    prisma: app.get(PRISMA),
    redis: app.get(REDIS),
  };
}

export async function resetState(ctx: TestContext): Promise<void> {
  await ctx.prisma.$executeRawUnsafe('TRUNCATE TABLE "User" CASCADE');
  await ctx.redis.flushdb();
  ctx.mailer.messages.length = 0;
}

export function tokenFrom(message: MailMessage | undefined): string {
  const match = message?.text.match(/token=([A-Za-z0-9_-]{43})/);
  expect(match, 'email should contain a token link').toBeTruthy();
  return match![1]!;
}

export const PASSWORD = 'correct horse battery';

export async function registerVerified(ctx: TestContext, email: string, password = PASSWORD) {
  await ctx.http.post('/auth/register').send({ email, password }).expect(202);
  const token = tokenFrom(ctx.mailer.lastTo(email));
  await ctx.http.post('/auth/verify-email').send({ token }).expect(200);
}

/** Returns the raw `sp_refresh=...` cookie pair from a response, or undefined. */
export function refreshCookie(res: { headers: Record<string, unknown> }): string | undefined {
  const cookies = (res.headers['set-cookie'] as string[] | undefined) ?? [];
  return cookies.find((c) => c.startsWith('sp_refresh='));
}

export function cookiePair(setCookie: string | undefined): string {
  expect(setCookie).toBeTruthy();
  return setCookie!.split(';')[0]!;
}

export async function login(ctx: TestContext, email: string, password = PASSWORD) {
  const res = await ctx.http.post('/auth/login').send({ email, password }).expect(200);
  return {
    accessToken: res.body.accessToken as string,
    cookie: cookiePair(refreshCookie(res)),
  };
}
