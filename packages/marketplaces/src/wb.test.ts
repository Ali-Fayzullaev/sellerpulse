import { buildWbServer } from '@sellerpulse/mock-marketplaces';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MarketplaceError } from './errors.js';
import { WbClient, type WbUrls } from './wb.js';

let mock: FastifyInstance;
let urls: WbUrls;
let base: string;

beforeAll(async () => {
  mock = buildWbServer({ control: { rateLimits: false } });
  base = await mock.listen({ port: 0, host: '127.0.0.1' });
  urls = {
    common: `${base}/common-api`,
    content: `${base}/content-api`,
    analytics: `${base}/seller-analytics-api`,
    feedbacks: `${base}/feedbacks-api`,
  };
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${base}/__mock/reset`, { method: 'POST' });
  await setMode({ rateLimits: false });
});

const setMode = (state: object) =>
  fetch(`${base}/__mock/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(state),
  });

async function errorOf(promise: Promise<unknown>): Promise<MarketplaceError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(MarketplaceError);
  return error as MarketplaceError;
}

describe('WbClient', () => {
  it('reads seller info and pings categories', async () => {
    const client = new WbClient({ urls, apiKey: 'wb-demo-key-1' });
    expect(await client.sellerInfo()).toMatchObject({
      name: expect.any(String),
      sid: expect.any(String),
    });
    await client.ping('content');
    await client.ping('feedbacks');
  });

  it('maps 401 to auth error that does not contain the key', async () => {
    const error = await errorOf(new WbClient({ urls, apiKey: 'secret-wrong-key' }).sellerInfo());
    expect(error.kind).toBe('auth');
    expect(error.retryable).toBe(false);
    expect(error.message).not.toContain('secret-wrong-key');
  });

  it('maps a missing category to auth error', async () => {
    const client = new WbClient({ urls, apiKey: 'wb-demo-key-no-feedbacks' });
    expect((await errorOf(client.ping('feedbacks'))).kind).toBe('auth');
  });

  it('maps 429 with X-Ratelimit-Retry', async () => {
    await setMode({ mode: 'error429' });
    const error = await errorOf(new WbClient({ urls, apiKey: 'wb-demo-key-1' }).sellerInfo());
    expect(error.kind).toBe('rate_limit');
    expect(error.retryAfterSec).toBe(1);
    expect(error.retryable).toBe(true);
  });

  it('maps 500 and timeouts to unavailable', async () => {
    await setMode({ mode: 'error500' });
    expect((await errorOf(new WbClient({ urls, apiKey: 'wb-demo-key-1' }).sellerInfo())).kind).toBe(
      'unavailable',
    );
    await setMode({ mode: 'slow', slowMs: 300 });
    const slow = new WbClient({ urls, apiKey: 'wb-demo-key-1', timeoutMs: 50 });
    const error = await errorOf(slow.sellerInfo());
    expect(error.kind).toBe('unavailable');
    expect(error.message).toContain('timeout');
  });

  it('maps a closed port to unavailable', async () => {
    const dead = { common: 'http://127.0.0.1:1', content: '', analytics: '', feedbacks: '' };
    const error = await errorOf(new WbClient({ urls: dead, apiKey: 'wb-demo-key-1' }).sellerInfo());
    expect(error.kind).toBe('unavailable');
  });
});
