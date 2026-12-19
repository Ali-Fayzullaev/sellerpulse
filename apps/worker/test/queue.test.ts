import { Queue, QueueEvents, type Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createSyncWorker,
  enqueueSync,
  SYNC_QUEUE,
  syncJobId,
  type SyncJobData,
} from '../src/sync/queue.js';
import { RetryableSyncError, type RunResult } from '../src/sync/runner.js';

const redis = new Redis(process.env['REDIS_URL']!, { maxRetriesPerRequest: null });
const data: SyncJobData = { shopId: '00000000-0000-4000-8000-000000000001', entity: 'ORDERS' };
let queue: Queue<SyncJobData>;
let events: QueueEvents;
let worker: Worker<SyncJobData> | undefined;

beforeEach(async () => {
  await redis.flushdb();
  queue = new Queue<SyncJobData>(SYNC_QUEUE, { connection: redis });
  events = new QueueEvents(SYNC_QUEUE, { connection: redis.duplicate() });
  await events.waitUntilReady();
});
afterEach(async () => {
  await worker?.close();
  worker = undefined;
  await events.close();
  await queue.close();
});
afterAll(async () => {
  await redis.quit();
});

/** Adds a job with short backoff so retries are fast in tests. */
async function addFastJob() {
  return queue.add('sync', data, {
    jobId: syncJobId(data),
    attempts: 3,
    backoff: { type: 'fixed', delay: 50 },
    removeOnComplete: false,
    removeOnFail: false,
  });
}

describe('sync queue', () => {
  it('one job per shop and data kind', async () => {
    await enqueueSync(queue, data);
    await enqueueSync(queue, data);
    expect(await queue.count()).toBe(1);
  });

  it('a rate-limit delay parks the job and runs it again later without using an attempt', async () => {
    const calls: number[] = [];
    const results: RunResult[] = [{ kind: 'delay', delayMs: 200 }, { kind: 'done' }];
    worker = createSyncWorker(
      redis,
      async () => {
        calls.push(Date.now());
        return results.shift()!;
      },
      1,
    );
    const job = await addFastJob();
    await job.waitUntilFinished(events, 10_000);
    expect(calls).toHaveLength(2);
    expect(calls[1]! - calls[0]!).toBeGreaterThanOrEqual(190);
    expect((await queue.getJob(job.id!))?.attemptsMade).toBe(1);
  });

  it('a temporary error is retried, then succeeds', async () => {
    let n = 0;
    worker = createSyncWorker(
      redis,
      async () => {
        n += 1;
        if (n < 3) throw new RetryableSyncError('server error 500');
        return { kind: 'done' };
      },
      1,
    );
    const job = await addFastJob();
    await job.waitUntilFinished(events, 10_000);
    expect(n).toBe(3);
  });

  it('a permanent error is not retried', async () => {
    let n = 0;
    worker = createSyncWorker(
      redis,
      async () => {
        n += 1;
        throw new Error('bug');
      },
      1,
    );
    const job = await addFastJob();
    await expect(job.waitUntilFinished(events, 10_000)).rejects.toThrow('bug');
    expect(n).toBe(1);
  });
});
