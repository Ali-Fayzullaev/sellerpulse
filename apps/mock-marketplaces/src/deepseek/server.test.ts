import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildDeepSeekServer } from './server.js';

const KEY = 'test-key';
let app: FastifyInstance;
let url: string;

beforeEach(async () => {
  app = buildDeepSeekServer({ apiKey: KEY, slowMs: 50 });
  url = await app.listen({ port: 0, host: '127.0.0.1' });
});

afterEach(async () => {
  await app.close();
});

const chat = (body: object, key = KEY) =>
  fetch(`${url}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });

const review = (rating: number) => ({
  model: 'deepseek-flash',
  messages: [
    { role: 'system', content: 'Ты помогаешь продавцу.' },
    { role: 'user', content: `Товар: Тёплый рюкзак\nОценка: ${rating} из 5\nКомментарий: текст` },
  ],
  thinking: { type: 'disabled' },
});

const setMode = (mode: string) =>
  fetch(`${url}/__mock/deepseek/mode`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode }),
  });

describe('mock DeepSeek', () => {
  it('answers in the chat completion shape, after keep-alive empty lines', async () => {
    const res = await chat(review(1));
    const raw = await res.text();
    expect(raw.startsWith('\n')).toBe(true);
    const body = JSON.parse(raw);
    expect(body).toMatchObject({
      object: 'chat.completion',
      model: 'deepseek-flash',
      choices: [{ finish_reason: 'stop', message: { role: 'assistant' } }],
      usage: { total_tokens: expect.any(Number) },
    });
    expect(body.choices[0].message.content).toContain('Тёплый рюкзак');
    expect(body.choices[0].message.content).toContain('жаль');
  });

  it('checks the key and the model', async () => {
    expect((await chat(review(5), 'wrong')).status).toBe(401);
    expect((await chat({ ...review(5), model: 'gpt-x' })).status).toBe(400);
    expect((await chat({ model: 'deepseek-flash', messages: [] })).status).toBe(422);
  });

  it('can fail like the real API', async () => {
    for (const [mode, status] of [
      ['error429', 429],
      ['error500', 500],
      ['error402', 402],
    ] as const) {
      await setMode(mode);
      expect((await chat(review(1))).status).toBe(status);
    }
    await setMode('filtered');
    const filtered = (await (await chat(review(1))).json()) as {
      choices: { finish_reason: string; message: { content: string } }[];
    };
    expect(filtered.choices[0]).toMatchObject({
      finish_reason: 'content_filter',
      message: { content: '' },
    });
  });

  it('records requests for tests', async () => {
    await chat(review(2));
    const { requests } = (await (await fetch(`${url}/__mock/deepseek/requests`)).json()) as {
      requests: { messages: { content: string }[] }[];
    };
    expect(requests).toHaveLength(1);
    expect(requests[0]?.messages[1]?.content).toContain('Оценка: 2');
  });
});
