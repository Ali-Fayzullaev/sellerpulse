import { Inject, Injectable } from '@nestjs/common';
import { localDate, nextLocalMidnight, type AiQuota } from '@sellerpulse/shared';
import type { Redis } from 'ioredis';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { CLOCK, REDIS, type Clock } from '../core/tokens.js';

/** Two days: the key outlives any timezone's "today", then Redis drops it. */
const KEY_TTL_SEC = 48 * 3600;

/**
 * Daily AI drafts per user. The day is the user's calendar day, so the
 * limit starts again at their local midnight. Redis keeps the counter,
 * so every api instance sees the same number.
 */
@Injectable()
export class AiQuotaService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private key(userId: string, timezone: string, now: Date): string {
    return `ai:${userId}:${localDate(now, timezone)}`;
  }

  private view(used: number, timezone: string, now: Date): AiQuota {
    const limit = this.config.AI_DAILY_LIMIT;
    const clamped = Math.min(Math.max(used, 0), limit);
    return {
      limit,
      used: clamped,
      remaining: limit - clamped,
      resetsAt: nextLocalMidnight(now, timezone).toISOString(),
    };
  }

  async get(userId: string, timezone: string): Promise<AiQuota> {
    const now = this.clock.now();
    const used = Number((await this.redis.get(this.key(userId, timezone, now))) ?? 0);
    return this.view(used, timezone, now);
  }

  /**
   * Takes one draft before the call to DeepSeek, so parallel requests cannot
   * go over the limit. Returns null when nothing is left. `release` gives
   * the draft back if the call failed: the user did not get anything.
   */
  async reserve(
    userId: string,
    timezone: string,
  ): Promise<{ quota: AiQuota; release: () => Promise<void> } | null> {
    const now = this.clock.now();
    const key = this.key(userId, timezone, now);
    const [[, used]] = (await this.redis.multi().incr(key).expire(key, KEY_TTL_SEC).exec()) as [
      [null, number],
      unknown,
    ];
    if (used > this.config.AI_DAILY_LIMIT) {
      await this.redis.decr(key);
      return null;
    }
    return {
      quota: this.view(used, timezone, now),
      release: async () => {
        await this.redis.decr(key);
      },
    };
  }
}
