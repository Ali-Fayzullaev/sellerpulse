import { healthResponse } from '@sellerpulse/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';

/*
 * Stand-in for the DeepSeek chat completions API (OpenAI format), only what SellerPulse uses.
 * Checked against https://api-docs.deepseek.com/api/create-chat-completion and
 * .../quick_start/error_codes (2026-12): POST /chat/completions, Bearer key, models
 * deepseek-flash / deepseek-v4-pro, choices[].message.content, finish_reason, usage,
 * errors 401/402/422/429/500/503. While a non-streaming answer is prepared the real API
 * sends empty lines; the mock does that too.
 * Not checked, assumed: the JSON shape of error bodies ({error: {message, type}}).
 */

export type DeepSeekMockMode =
  'normal' | 'error429' | 'error500' | 'error402' | 'filtered' | 'slow';

export interface DeepSeekServerOptions {
  apiKey: string;
  slowMs?: number;
}

const MODELS = ['deepseek-flash', 'deepseek-v4-pro'];

const requestSchema = z.object({
  model: z.string(),
  messages: z
    .array(
      z.object({
        role: z.enum(['system', 'user', 'assistant', 'tool', 'latest_reminder']),
        content: z.string().nullable(),
      }),
    )
    .min(1),
  max_tokens: z.number().int().min(1).max(393_216).optional(),
  temperature: z.number().min(0).max(2).optional(),
  stream: z.boolean().optional(),
  thinking: z.object({ type: z.enum(['enabled', 'disabled']) }).optional(),
});

type ChatRequest = z.infer<typeof requestSchema>;

/** A plausible, deterministic reply built from the review the prompt contains. */
function draftFor(request: ChatRequest): string {
  const user = request.messages.filter((m) => m.role === 'user').at(-1)?.content ?? '';
  if (request.messages[0]?.content?.startsWith('Ты аналитик продаж')) {
    const stats = z
      .object({
        totals: z.object({ revenue: z.number(), sales: z.number() }),
        previous: z.object({ revenue: z.number() }),
        urgent: z.number(),
        low: z.number(),
      })
      .safeParse(JSON.parse(user));
    if (!stats.success) return 'Недостаточно данных';
    const { totals, previous, urgent, low } = stats.data;
    const change = Math.round(totals.revenue - previous.revenue);
    return (
      'Тестовый разбор. ' +
      (change === 0
        ? 'Выручка не изменилась.'
        : `Выручка ${change > 0 ? 'выросла' : 'снизилась'} на ${Math.abs(change).toLocaleString('ru-RU')} ₽. `) +
      (urgent
        ? ` У ${urgent} позиций запас максимум на неделю. Проверьте сроки поставки. `
        : ` Позиций с остатком до 5 шт. — ${low}. `) +
      (totals.sales
        ? 'Сравните выкупы у лидеров продаж за оба периода.'
        : 'Проверьте синхронизацию и расширьте период, выкупов пока нет.')
    );
  }
  const rating = Number(/Оценка:\s*(\d)/.exec(user)?.[1] ?? 3);
  const product = /Товар:\s*(.+)/.exec(user)?.[1]?.trim() ?? 'товар';
  if (rating <= 2) {
    return (
      `Здравствуйте! Спасибо, что написали о покупке «${product}». Нам очень жаль, что товар ` +
      'вас разочаровал. Мы передали ваш отзыв команде, чтобы разобраться в причине. ' +
      'Если товар не подошёл, его можно вернуть по правилам маркетплейса.'
    );
  }
  if (rating === 3) {
    return `Здравствуйте! Спасибо за отзыв о «${product}». Учтём ваши замечания, чтобы стать лучше.`;
  }
  return `Здравствуйте! Спасибо за высокую оценку «${product}». Рады, что покупка понравилась!`;
}

export function buildDeepSeekServer(options: DeepSeekServerOptions): FastifyInstance {
  const app = Fastify({ logger: false, forceCloseConnections: true });
  let mode: DeepSeekMockMode = 'normal';
  let requests: ChatRequest[] = [];
  let seq = 0;

  const error = (code: number, message: string, type: string) => ({
    code,
    body: { error: { message, type, param: null, code: null } },
  });

  app.get('/health', async () => healthResponse('mock-deepseek'));

  app.post('/chat/completions', async (req, reply) => {
    const auth = req.headers.authorization ?? '';
    if (auth !== `Bearer ${options.apiKey}`) {
      const e = error(401, 'Authentication Fails, Your api key is invalid', 'authentication_error');
      return reply.code(e.code).send(e.body);
    }
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) {
      const e = error(422, 'Invalid Parameters', 'invalid_request_error');
      return reply.code(e.code).send(e.body);
    }
    if (!MODELS.includes(parsed.data.model)) {
      const e = error(400, `Model Not Exist: ${parsed.data.model}`, 'invalid_request_error');
      return reply.code(e.code).send(e.body);
    }
    requests.push(parsed.data);

    const fail = {
      error429: error(429, 'Rate Limit Reached', 'rate_limit_error'),
      error500: error(500, 'Server Error', 'server_error'),
      error402: error(402, 'Insufficient Balance', 'insufficient_balance'),
    } as const;
    if (mode in fail) {
      const e = fail[mode as keyof typeof fail];
      return reply.code(e.code).send(e.body);
    }

    const filtered = mode === 'filtered';
    const content = filtered ? '' : draftFor(parsed.data);
    const body = {
      id: `mock-${++seq}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: parsed.data.model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content },
          finish_reason: filtered ? 'content_filter' : 'stop',
        },
      ],
      usage: { prompt_tokens: 120, completion_tokens: 60, total_tokens: 180 },
    };

    // Like the real API: empty lines first while the answer is being prepared.
    // hijack: we write the raw response ourselves.
    reply.hijack();
    reply.raw.writeHead(200, { 'content-type': 'application/json' });
    reply.raw.write('\n\n');
    if (mode === 'slow') await new Promise((r) => setTimeout(r, options.slowMs ?? 5_000));
    reply.raw.end(JSON.stringify(body));
  });

  app.post('/__mock/deepseek/mode', async (req, reply) => {
    const p = z
      .object({ mode: z.enum(['normal', 'error429', 'error500', 'error402', 'filtered', 'slow']) })
      .safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'unknown mode' });
    mode = p.data.mode;
    return { mode };
  });

  /** Requests the mock got: tests check what the API sends to the model. */
  app.get('/__mock/deepseek/requests', async () => ({ requests }));

  app.post('/__mock/deepseek/reset', async () => {
    mode = 'normal';
    requests = [];
    return { ok: true };
  });

  return app;
}
