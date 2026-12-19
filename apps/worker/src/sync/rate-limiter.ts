import type { Redis } from 'ioredis';
import type { Clock } from './clock.js';

export interface Limit {
  /** One request is allowed every `intervalMs`... */
  intervalMs: number;
  /** ...and up to `burst` requests may go back to back. */
  burst: number;
}

/**
 * Our side of the WB limits, so the worker slows down before WB answers 429.
 * Token bucket in Redis (one Lua script = atomic), shared by all worker processes.
 */
const TAKE = `
local interval = tonumber(ARGV[1])
local burst = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local data = redis.call('HMGET', KEYS[1], 'tokens', 'updated')
local tokens = tonumber(data[1]) or burst
local updated = tonumber(data[2]) or now
tokens = math.min(burst, tokens + math.max(0, now - updated) / interval)
local wait = 0
if tokens >= 1 then
  tokens = tokens - 1
else
  wait = math.ceil((1 - tokens) * interval)
end
redis.call('HSET', KEYS[1], 'tokens', tokens, 'updated', now)
redis.call('PEXPIRE', KEYS[1], interval * (burst + 1) + 60000)
return wait
`;

/** Empties the bucket so the next token comes only after `blockMs`. */
const BLOCK = `
local interval = tonumber(ARGV[1])
local blockMs = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
redis.call('HSET', KEYS[1], 'tokens', 1 - blockMs / interval, 'updated', now)
redis.call('PEXPIRE', KEYS[1], blockMs + interval + 60000)
return 0
`;

export class RateLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly clock: Clock,
  ) {}

  /** Takes a token. Returns 0 if the request may go now, otherwise how many ms to wait. */
  async take(key: string, limit: Limit): Promise<number> {
    const wait = await this.redis.eval(
      TAKE,
      1,
      `ratelimit:${key}`,
      limit.intervalMs,
      limit.burst,
      this.clock.now(),
    );
    return Number(wait);
  }

  /** After a 429: nothing goes out for `blockMs`. */
  async block(key: string, limit: Limit, blockMs: number): Promise<void> {
    await this.redis.eval(
      BLOCK,
      1,
      `ratelimit:${key}`,
      limit.intervalMs,
      blockMs,
      this.clock.now(),
    );
  }
}
