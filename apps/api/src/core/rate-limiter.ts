import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from './tokens.js';

export interface RateLimitState {
  count: number;
  retryAfterSec: number;
}

/**
 * Fixed-window counter in Redis. The window starts at the first hit and
 * expires after `windowSec`, so it works the same on every api instance.
 */
@Injectable()
export class RateLimiter {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async hit(key: string, windowSec: number): Promise<RateLimitState> {
    const fullKey = `rl:${key}`;
    const [[, count], [, ttl]] = (await this.redis
      .multi()
      .incr(fullKey)
      .expire(fullKey, windowSec, 'NX')
      .ttl(fullKey)
      .exec()) as [[null, number], [null, number], [null, number]];
    return { count, retryAfterSec: Math.max(ttl, 1) };
  }

  async peek(key: string): Promise<RateLimitState> {
    const fullKey = `rl:${key}`;
    const [count, ttl] = await Promise.all([this.redis.get(fullKey), this.redis.ttl(fullKey)]);
    return { count: Number(count ?? 0), retryAfterSec: Math.max(ttl, 1) };
  }

  async reset(key: string): Promise<void> {
    await this.redis.del(`rl:${key}`);
  }
}
