import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTelegramServer } from './server.js';

const TOKEN = '42:test-token';
let app: FastifyInstance;

beforeEach(() => {
  app = buildTelegramServer({ token: TOKEN, maxPollSec: 1 });
});

afterEach(async () => {
  await app.close();
});

const bot = (method: string, payload?: object) =>
  app.inject({ method: 'POST', url: `/bot${TOKEN}/${method}`, payload: payload ?? {} });

const userSays = (text: string, chatId = 555) =>
  app.inject({ method: 'POST', url: '/__mock/telegram/user-message', payload: { chatId, text } });

describe('mock Telegram Bot API', () => {
  it('rejects a wrong token in the documented error shape', async () => {
    const res = await app.inject({ method: 'POST', url: '/botwrong/getUpdates', payload: {} });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ ok: false, error_code: 401, description: 'Unauthorized' });
  });

  it('delivers user messages as updates and confirms them by offset', async () => {
    await userSays('/start abc');
    await userSays('hello');
    const first = (await bot('getUpdates')).json();
    expect(first.ok).toBe(true);
    expect(first.result).toHaveLength(2);
    expect(first.result[0].message).toMatchObject({
      text: '/start abc',
      chat: { id: 555, type: 'private' },
      from: { id: 555, is_bot: false },
    });

    const lastId = first.result[1].update_id as number;
    const again = (await bot('getUpdates', { offset: lastId })).json();
    expect(again.result.map((u: { update_id: number }) => u.update_id)).toEqual([lastId]);
    const confirmed = (await bot('getUpdates', { offset: lastId + 1 })).json();
    expect(confirmed.result).toEqual([]);
  });

  it('long polling returns as soon as a message arrives', async () => {
    const started = Date.now();
    const pending = bot('getUpdates', { timeout: 30 });
    setTimeout(() => void userSays('late'), 100);
    const res = (await pending).json();
    expect(res.result[0].message.text).toBe('late');
    expect(Date.now() - started).toBeLessThan(900);
  });

  it('accepts parameters in the query string too', async () => {
    await userSays('q');
    const res = await app.inject({ method: 'GET', url: `/bot${TOKEN}/getupdates?limit=1` });
    expect(res.json().result).toHaveLength(1);
  });

  it('records sent messages and validates the text length', async () => {
    const ok = (await bot('sendMessage', { chat_id: 555, text: 'Привет' })).json();
    expect(ok).toMatchObject({ ok: true, result: { chat: { id: 555 }, text: 'Привет' } });
    expect((await bot('sendMessage', { chat_id: 555, text: 'x'.repeat(4097) })).statusCode).toBe(
      400,
    );
    const log = await app.inject({ method: 'GET', url: '/__mock/telegram/messages?chatId=555' });
    expect(log.json().messages.map((m: { text: string }) => m.text)).toEqual(['Привет']);
  });

  it('can answer 429 with retry_after, 403 and 500', async () => {
    const setMode = (mode: string) =>
      app.inject({ method: 'POST', url: '/__mock/telegram/mode', payload: { mode } });

    await setMode('error429');
    const limited = await bot('sendMessage', { chat_id: 1, text: 'x' });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().parameters).toEqual({ retry_after: 1 });

    await setMode('blocked');
    expect((await bot('sendMessage', { chat_id: 1, text: 'x' })).json().error_code).toBe(403);

    await setMode('error500');
    expect((await bot('sendMessage', { chat_id: 1, text: 'x' })).statusCode).toBe(500);
  });

  it('serves the test chat page', async () => {
    const res = await app.inject({ method: 'GET', url: '/chat?start=abc' });
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('Тестовая страница mock-сервера');
  });
});
