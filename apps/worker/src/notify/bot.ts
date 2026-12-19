import type { PrismaClient } from '@sellerpulse/db';
import { createHash } from 'node:crypto';
import type { Clock } from '../sync/clock.js';
import type { TelegramClient, TelegramMessage, TelegramUpdate } from './telegram-client.js';

export const BOT_TEXT = {
  linked:
    'Готово. Уведомления SellerPulse будут приходить в этот чат.\n' +
    'Выбрать, о чём сообщать, можно на странице «Настройки». Отключить: /stop',
  badLink:
    'Ссылка недействительна или устарела. Создайте новую на странице «Настройки» в SellerPulse.',
  hello:
    'Это бот уведомлений SellerPulse. Чтобы подключить чат, откройте ссылку со страницы «Настройки».',
  stopped: 'Уведомления отключены. Подключить снова можно на странице «Настройки».',
  notLinked: 'Этот чат не подключён к SellerPulse.',
  privateOnly: 'Бот работает только в личном чате.',
  help: 'Команды: /stop — отключить уведомления. Настройки — в SellerPulse.',
} as const;

/** The deep-link token we issue: 32 random bytes as base64url. */
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const START_RE = /^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/;
const STOP_RE = /^\/stop(?:@\w+)?\s*$/;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export interface BotDeps {
  prisma: PrismaClient;
  telegram: Pick<TelegramClient, 'sendMessage'>;
  clock: Clock;
}

/** Handles one update. Returns what happened, for logs and tests (never the token). */
export async function handleUpdate(deps: BotDeps, update: TelegramUpdate): Promise<string> {
  const message = update.message;
  if (!message?.text || message.from?.is_bot) return 'ignored';
  const reply = (text: string) => deps.telegram.sendMessage(message.chat.id, text);

  if (message.chat.type !== 'private') {
    if (START_RE.test(message.text)) await reply(BOT_TEXT.privateOnly);
    return 'not private';
  }

  const start = START_RE.exec(message.text);
  if (start) {
    const token = start[1];
    if (!token) {
      await reply(BOT_TEXT.hello);
      return 'hello';
    }
    const linked = await linkChat(deps, message, token);
    await reply(linked ? BOT_TEXT.linked : BOT_TEXT.badLink);
    return linked ? 'linked' : 'bad link';
  }

  if (STOP_RE.test(message.text)) {
    const removed = await unlinkChat(deps, message.chat.id);
    await reply(removed ? BOT_TEXT.stopped : BOT_TEXT.notLinked);
    return removed ? 'stopped' : 'not linked';
  }

  await reply(BOT_TEXT.help);
  return 'help';
}

async function linkChat(deps: BotDeps, message: TelegramMessage, token: string): Promise<boolean> {
  if (!TOKEN_RE.test(token)) return false;
  const now = new Date(deps.clock.now());
  const stored = await deps.prisma.telegramLinkToken.findUnique({
    where: { tokenHash: sha256(token) },
  });
  if (!stored || stored.usedAt || stored.expiresAt <= now) return false;

  return deps.prisma.$transaction(async (tx) => {
    // Conditional update: a link opened twice at once is used only once.
    const claimed = await tx.telegramLinkToken.updateMany({
      where: { id: stored.id, usedAt: null },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) return false;
    const profile = {
      chatId: BigInt(message.chat.id),
      username: message.chat.username ?? message.from?.username ?? null,
      firstName: message.chat.first_name ?? message.from?.first_name ?? null,
      linkedAt: now,
    };
    await tx.telegramLink.upsert({
      where: { userId: stored.userId },
      create: { userId: stored.userId, ...profile },
      update: profile,
    });
    return true;
  });
}

/** /stop: every account linked to this chat stops getting messages here. */
async function unlinkChat(deps: BotDeps, chatId: number): Promise<boolean> {
  const links = await deps.prisma.telegramLink.findMany({
    where: { chatId: BigInt(chatId) },
    select: { userId: true },
  });
  if (links.length === 0) return false;
  const userIds = links.map((l) => l.userId);
  await deps.prisma.$transaction([
    deps.prisma.telegramLink.deleteMany({ where: { chatId: BigInt(chatId) } }),
    deps.prisma.notification.updateMany({
      where: { userId: { in: userIds }, status: 'PENDING' },
      data: { status: 'SKIPPED', lastError: 'чат отвязан командой /stop' },
    }),
  ]);
  return true;
}
