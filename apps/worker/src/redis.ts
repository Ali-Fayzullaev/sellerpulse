import { Redis } from 'ioredis';

export const REDIS = Symbol('REDIS');

export type PingableRedis = Pick<Redis, 'ping'>;

export function createRedis(url: string): Redis {
  // BullMQ workers need maxRetriesPerRequest: null; set it now so the client can be reused.
  return new Redis(url, { maxRetriesPerRequest: null });
}

/** One Prisma client for the whole worker process. */
export const PRISMA = Symbol('PRISMA');
