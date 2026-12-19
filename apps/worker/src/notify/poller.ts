import { Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { handleUpdate, type BotDeps } from './bot.js';
import { TelegramError, type TelegramClient } from './telegram-client.js';

export const POLLER_LOCK_KEY = 'telegram:poller';
export const OFFSET_KEY = 'telegram:offset';
const LOCK_TTL_MS = 60_000;

/** Extends the lock only if we still own it (compare-and-set). */
const RENEW = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0`;

const RELEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0`;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    });
  });

export interface PollerOptions {
  redis: Redis;
  telegram: Pick<TelegramClient, 'getUpdates'>;
  bot: BotDeps;
  pollTimeoutSec?: number;
  idleMs?: number;
}

/**
 * Long polling for development (webhook comes at deploy).
 *
 * Telegram gives updates to one getUpdates caller at a time, so with several worker
 * replicas only the lock holder polls. The offset lives in Redis: after a restart
 * the bot does not handle the same /start twice.
 */
export class TelegramPoller {
  private readonly logger = new Logger(TelegramPoller.name);
  private readonly id = randomUUID();
  private readonly abort = new AbortController();
  private loop?: Promise<void>;

  constructor(private readonly o: PollerOptions) {}

  start(): void {
    this.loop = this.run();
  }

  async stop(): Promise<void> {
    this.abort.abort();
    await this.loop;
    await this.o.redis.eval(RELEASE, 1, POLLER_LOCK_KEY, this.id).catch(() => undefined);
  }

  /** One round: take or keep the lock, fetch updates, handle them. Returns handled count. */
  async pollOnce(): Promise<number> {
    if (!(await this.holdLock())) return -1;
    const stored = await this.o.redis.get(OFFSET_KEY);
    const offset = stored ? Number(stored) : undefined;
    const updates = await this.o.telegram.getUpdates(
      offset,
      this.o.pollTimeoutSec ?? 25,
      this.abort.signal,
    );
    for (const update of updates) {
      try {
        const outcome = await handleUpdate(this.o.bot, update);
        this.logger.log(`update ${update.update_id}: ${outcome}`);
      } catch (error) {
        // One bad update must not block the queue: log it and move on.
        this.logger.error(
          `update ${update.update_id} failed: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      }
      // Confirmed by the next getUpdates call with this offset.
      await this.o.redis.set(OFFSET_KEY, String(update.update_id + 1));
    }
    return updates.length;
  }

  private async holdLock(): Promise<boolean> {
    const { redis } = this.o;
    if ((await redis.eval(RENEW, 1, POLLER_LOCK_KEY, this.id, LOCK_TTL_MS)) === 1) return true;
    return (await redis.set(POLLER_LOCK_KEY, this.id, 'PX', LOCK_TTL_MS, 'NX')) === 'OK';
  }

  private async run(): Promise<void> {
    let failures = 0;
    while (!this.abort.signal.aborted) {
      try {
        const handled = await this.pollOnce();
        failures = 0;
        if (handled < 0) await sleep(this.o.idleMs ?? 5_000, this.abort.signal); // not the leader
      } catch (error) {
        if (this.abort.signal.aborted) break;
        failures++;
        const wait =
          error instanceof TelegramError && error.retryAfterSec
            ? error.retryAfterSec * 1000
            : Math.min(60_000, 1000 * 2 ** failures);
        this.logger.warn(
          `polling failed (${error instanceof Error ? error.message : 'unknown'}), retry in ${wait} ms`,
        );
        await sleep(wait, this.abort.signal);
      }
    }
  }
}
