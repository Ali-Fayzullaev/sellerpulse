import type { Clock } from './clock.js';

export interface BucketLimit {
  /** One token comes back every `intervalMs`. */
  intervalMs: number;
  /** Bucket size: how many requests can go without pauses. */
  burst: number;
}

export interface TakeResult {
  allowed: boolean;
  remaining: number;
  /** Seconds until one token is available (for 429). */
  retryAfterSec: number;
  /** Seconds until the bucket is full again. */
  resetSec: number;
}

interface Bucket {
  tokens: number;
  updatedAt: number;
}

/** Token bucket, the algorithm WB describes for its limits. */
export class TokenBuckets {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly clock: Clock) {}

  take(key: string, limit: BucketLimit, cost = 1): TakeResult {
    const bucket = this.refill(key, limit);
    const allowed = bucket.tokens >= 1;
    if (allowed) bucket.tokens -= cost;
    const missing = Math.max(0, 1 - bucket.tokens);
    return {
      allowed,
      remaining: Math.max(0, Math.floor(bucket.tokens)),
      retryAfterSec: Math.ceil((missing * limit.intervalMs) / 1000),
      resetSec: Math.ceil(((limit.burst - bucket.tokens) * limit.intervalMs) / 1000),
    };
  }

  /** Extra cost after the response is known (WB counts a 4XX as 10 requests). */
  charge(key: string, limit: BucketLimit, cost: number): void {
    this.refill(key, limit).tokens -= cost;
  }

  clear(): void {
    this.buckets.clear();
  }

  private refill(key: string, limit: BucketLimit): Bucket {
    const now = this.clock.now();
    const bucket = this.buckets.get(key) ?? { tokens: limit.burst, updatedAt: now };
    bucket.tokens = Math.min(
      limit.burst,
      bucket.tokens + (now - bucket.updatedAt) / limit.intervalMs,
    );
    bucket.updatedAt = now;
    this.buckets.set(key, bucket);
    return bucket;
  }
}
