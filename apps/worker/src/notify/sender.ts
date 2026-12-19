import { Logger } from '@nestjs/common';
import type { NotificationKind, PrismaClient } from '@sellerpulse/db';
import { sendAfterQuietHours } from '@sellerpulse/shared';
import type { Clock } from '../sync/clock.js';
import { buildMessage } from './messages.js';
import { TelegramError, type TelegramClient } from './telegram-client.js';

const LEASE_MS = 60_000;
const BATCH = 200;
export const MAX_ATTEMPTS = 5;
/** Telegram FAQ: "avoid sending more than one message per second" in one chat. */
const SAME_CHAT_GAP_MS = 1_100;

interface Claimed {
  id: string;
  userId: string;
  kind: NotificationKind;
  payload: unknown;
  attempts: number;
}

export interface SenderDeps {
  prisma: PrismaClient;
  telegram: Pick<TelegramClient, 'sendMessage'>;
  clock: Clock;
  sleep?: (ms: number) => Promise<void>;
}

/** Reads the outbox and sends to Telegram. Safe to run in several workers at once. */
export class NotificationSender {
  private readonly logger = new Logger(NotificationSender.name);
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly d: SenderDeps) {
    this.sleep = d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** One pass over due notifications. Returns how many messages went out. */
  async tick(): Promise<number> {
    const claimed = await this.claim();
    if (claimed.length === 0) return 0;

    const byUser = new Map<string, Claimed[]>();
    for (const n of claimed) byUser.set(n.userId, [...(byUser.get(n.userId) ?? []), n]);

    let sent = 0;
    for (const [userId, items] of byUser) sent += await this.sendToUser(userId, items);
    return sent;
  }

  /**
   * Takes due rows with a lease. SKIP LOCKED: two workers never take the same row,
   * and neither waits for the other. A crashed worker's lease simply runs out.
   */
  private claim(): Promise<Claimed[]> {
    const now = new Date(this.d.clock.now());
    const until = new Date(now.getTime() + LEASE_MS);
    return this.d.prisma.$queryRaw<Claimed[]>`
      UPDATE "Notification" n SET "lockedUntil" = ${until}
      WHERE n."id" IN (
        SELECT "id" FROM "Notification"
        WHERE "status" = 'PENDING' AND "sendAfter" <= ${now}
          AND ("lockedUntil" IS NULL OR "lockedUntil" < ${now})
        ORDER BY "createdAt"
        LIMIT ${BATCH}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING n."id", n."userId" AS "userId", n."kind", n."payload", n."attempts"`;
  }

  private async sendToUser(userId: string, items: Claimed[]): Promise<number> {
    const { prisma } = this.d;
    const now = new Date(this.d.clock.now());
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        timezone: true,
        notifyNewOrders: true,
        notifyLowStock: true,
        notifyBadReviews: true,
        telegram: { select: { chatId: true } },
      },
    });
    if (!user?.telegram) {
      await this.finish(items, 'SKIPPED', 'чат не подключён');
      return 0;
    }

    // Settings may have changed since the event was recorded.
    const enabled: Record<NotificationKind, boolean> = {
      NEW_ORDER: user.notifyNewOrders,
      LOW_STOCK: user.notifyLowStock,
      BAD_REVIEW: user.notifyBadReviews,
    };
    const off = items.filter((n) => !enabled[n.kind]);
    if (off.length) await this.finish(off, 'SKIPPED', 'тип уведомлений выключен');
    const on = items.filter((n) => enabled[n.kind]);

    // Timezone may have changed too: a night in the new zone waits for the morning.
    const morning = sendAfterQuietHours(now, user.timezone);
    if (morning > now) {
      await prisma.notification.updateMany({
        where: { id: { in: on.map((n) => n.id) } },
        data: { sendAfter: morning, lockedUntil: null },
      });
      return 0;
    }

    let sent = 0;
    const kinds: NotificationKind[] = ['NEW_ORDER', 'BAD_REVIEW', 'LOW_STOCK'];
    for (const kind of kinds) {
      const group = on.filter((n) => n.kind === kind);
      if (group.length === 0) continue;
      if (sent > 0) await this.sleep(SAME_CHAT_GAP_MS);
      try {
        await this.d.telegram.sendMessage(
          user.telegram.chatId,
          buildMessage(
            kind,
            group.map((n) => n.payload),
          ),
        );
        await prisma.notification.updateMany({
          where: { id: { in: group.map((n) => n.id) } },
          data: { status: 'SENT', sentAt: new Date(this.d.clock.now()), lockedUntil: null },
        });
        sent++;
      } catch (error) {
        const stop = await this.handleError(userId, on, group, error);
        if (stop) break;
      }
    }
    return sent;
  }

  /** Returns true when nothing more should be sent to this user in this pass. */
  private async handleError(
    userId: string,
    all: Claimed[],
    group: Claimed[],
    error: unknown,
  ): Promise<boolean> {
    const { prisma } = this.d;
    const now = this.d.clock.now();
    const message = error instanceof Error ? error.message : 'unknown error';

    if (error instanceof TelegramError && error.kind === 'blocked') {
      // The user blocked the bot: forget the chat, drop what waits for it.
      this.logger.warn(`user ${userId} blocked the bot, chat unlinked`);
      await prisma.$transaction([
        prisma.telegramLink.deleteMany({ where: { userId } }),
        prisma.notification.updateMany({
          where: { userId, status: 'PENDING' },
          data: {
            status: 'SKIPPED',
            lastError: 'бот заблокирован пользователем',
            lockedUntil: null,
          },
        }),
      ]);
      return true;
    }

    if (error instanceof TelegramError && error.kind === 'rate_limit') {
      // Telegram says exactly when: retry_after. Not counted as a failed attempt.
      // Everything of this user not sent yet in this pass waits; sent rows are no longer PENDING.
      await prisma.notification.updateMany({
        where: { id: { in: all.map((n) => n.id) }, status: 'PENDING' },
        data: { sendAfter: new Date(now + (error.retryAfterSec ?? 5) * 1000), lockedUntil: null },
      });
      return true;
    }

    // 5xx, network, bad request: back off and give up after MAX_ATTEMPTS.
    const attempts = Math.max(...group.map((n) => n.attempts)) + 1;
    const giveUp =
      attempts >= MAX_ATTEMPTS || (error instanceof TelegramError && error.kind === 'bad_request');
    this.logger.warn(`send to user ${userId} failed (${message}), attempt ${attempts}`);
    await prisma.notification.updateMany({
      where: { id: { in: group.map((n) => n.id) } },
      data: giveUp
        ? { status: 'FAILED', attempts, lastError: message.slice(0, 300), lockedUntil: null }
        : {
            attempts,
            lastError: message.slice(0, 300),
            lockedUntil: null,
            sendAfter: new Date(now + 30_000 * 2 ** (attempts - 1)),
          },
    });
    return false;
  }

  private finish(items: Claimed[], status: 'SKIPPED', reason: string) {
    return this.d.prisma.notification.updateMany({
      where: { id: { in: items.map((n) => n.id) } },
      data: { status, lastError: reason, lockedUntil: null },
    });
  }
}
