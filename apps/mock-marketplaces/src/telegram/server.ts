import { healthResponse } from '@sellerpulse/shared';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { z } from 'zod';
import { chatPageHtml } from './chat-page.js';

/*
 * A small stand-in for the Telegram Bot API (https://core.telegram.org/bots/api):
 * only getUpdates and sendMessage, with the documented request and response shapes.
 * Telegram itself is not imitated visually: the chat page is a plain test page.
 *
 * Checked against the docs (2026-12): URL /bot<token>/METHOD, {ok, result} and
 * {ok: false, error_code, description, parameters.retry_after}, getUpdates
 * offset/limit/timeout, sendMessage chat_id/text (1-4096). Not checked: the exact
 * error descriptions Telegram sends; the texts below are assumptions.
 */

export type TelegramMockMode = 'normal' | 'error429' | 'error500' | 'blocked';

export interface TelegramServerOptions {
  /** The bot token the mock accepts. */
  token: string;
  /** Upper bound for long polling, so tests stay fast. */
  maxPollSec?: number;
}

interface TgUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  username?: string;
}

interface TgMessage {
  message_id: number;
  from?: TgUser;
  chat: { id: number; type: 'private'; first_name?: string; username?: string };
  date: number;
  text?: string;
}

interface TgUpdate {
  update_id: number;
  message?: TgMessage;
}

interface SentMessage {
  chatId: number;
  text: string;
  date: number;
}

const BOT: TgUser = { id: 7_000_000_001, is_bot: true, first_name: 'SellerPulse demo bot' };

const getUpdatesSchema = z.object({
  offset: z.coerce.number().int().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(100),
  timeout: z.coerce.number().int().min(0).default(0),
});

const sendMessageSchema = z.object({
  chat_id: z.union([z.coerce.number().int(), z.string().min(1)]),
  text: z.string().min(1).max(4096),
  parse_mode: z.string().optional(),
  link_preview_options: z.object({ is_disabled: z.boolean().optional() }).optional(),
});

const userMessageSchema = z.object({
  chatId: z.coerce.number().int().positive(),
  text: z.string().min(1).max(4096),
  firstName: z.string().max(64).default('Тестовый пользователь'),
  username: z.string().max(32).optional(),
});

export function buildTelegramServer(options: TelegramServerOptions): FastifyInstance {
  const app = Fastify({ logger: false, forceCloseConnections: true });
  const maxPollMs = (options.maxPollSec ?? 25) * 1000;

  let mode: TelegramMockMode = 'normal';
  let nextUpdateId = 100_000;
  let nextMessageId = 1;
  let updates: TgUpdate[] = [];
  let sent: SentMessage[] = [];
  const waiters = new Set<() => void>();
  const wake = () => {
    for (const w of waiters) w();
  };

  const fail = (reply: FastifyReply, code: number, description: string, extra = {}) =>
    reply.code(code).send({ ok: false, error_code: code, description, ...extra });

  // Parameters may come as query, JSON or form body; the docs allow all three.
  const params = (req: { query: unknown; body: unknown }) => ({
    ...(req.query as object),
    ...((req.body as object | undefined) ?? {}),
  });

  app.get('/health', async () => healthResponse('mock-telegram'));

  app.all<{ Params: { token: string; method: string } }>(
    '/bot:token/:method',
    async (req, reply) => {
      if (req.params.token !== options.token) return fail(reply, 401, 'Unauthorized');
      const method = req.params.method.toLowerCase(); // methods are case-insensitive

      if (method === 'getupdates') {
        const p = getUpdatesSchema.safeParse(params(req));
        if (!p.success) return fail(reply, 400, 'Bad Request: invalid parameters');
        const { offset, limit, timeout } = p.data;
        // "An update is considered confirmed as soon as getUpdates is called with an offset higher than its update_id."
        if (offset !== undefined) updates = updates.filter((u) => u.update_id >= offset);
        if (updates.length === 0 && timeout > 0) {
          await new Promise<void>((resolve) => {
            const done = () => {
              clearTimeout(timer);
              waiters.delete(done);
              resolve();
            };
            const timer = setTimeout(done, Math.min(timeout * 1000, maxPollMs));
            waiters.add(done);
          });
        }
        return { ok: true, result: updates.slice(0, limit) };
      }

      if (method === 'sendmessage') {
        if (mode === 'error429') {
          return fail(reply, 429, 'Too Many Requests: retry after 1', {
            parameters: { retry_after: 1 },
          });
        }
        if (mode === 'error500') return fail(reply, 500, 'Internal Server Error');
        if (mode === 'blocked') return fail(reply, 403, 'Forbidden: bot was blocked by the user');
        const p = sendMessageSchema.safeParse(params(req));
        if (!p.success) return fail(reply, 400, 'Bad Request: message text is empty or too long');
        const chatId = Number(p.data.chat_id);
        const date = Math.floor(Date.now() / 1000);
        sent.push({ chatId, text: p.data.text, date });
        const message: TgMessage = {
          message_id: nextMessageId++,
          from: BOT,
          chat: { id: chatId, type: 'private' },
          date,
          text: p.data.text,
        };
        return { ok: true, result: message };
      }

      return fail(reply, 404, 'Not Found: method not found');
    },
  );

  // ---------- control: not part of the Bot API ----------

  /** A user writes to the bot (e.g. presses Start in a deep link). */
  app.post('/__mock/telegram/user-message', async (req, reply) => {
    const p = userMessageSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'chatId and text are required' });
    const { chatId, text, firstName, username } = p.data;
    const from: TgUser = { id: chatId, is_bot: false, first_name: firstName, username };
    const update: TgUpdate = {
      update_id: nextUpdateId++,
      message: {
        message_id: nextMessageId++,
        from,
        chat: { id: chatId, type: 'private', first_name: firstName, username },
        date: Math.floor(Date.now() / 1000),
        text,
      },
    };
    updates.push(update);
    wake();
    return { updateId: update.update_id };
  });

  /** What the bot has sent, optionally to one chat. */
  app.get<{ Querystring: { chatId?: string } }>('/__mock/telegram/messages', async (req) => {
    const chatId = req.query.chatId ? Number(req.query.chatId) : undefined;
    return { messages: chatId ? sent.filter((m) => m.chatId === chatId) : sent };
  });

  app.post('/__mock/telegram/mode', async (req, reply) => {
    const p = z
      .object({ mode: z.enum(['normal', 'error429', 'error500', 'blocked']) })
      .safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'unknown mode' });
    mode = p.data.mode;
    return { mode };
  });

  app.post('/__mock/telegram/reset', async () => {
    mode = 'normal';
    updates = [];
    sent = [];
    return { ok: true };
  });

  /** Test page that stands in for the Telegram app when following a deep link. */
  app.get('/chat', async (_req, reply) =>
    reply.type('text/html; charset=utf-8').send(chatPageHtml),
  );

  app.addHook('onClose', async () => wake());
  return app;
}
