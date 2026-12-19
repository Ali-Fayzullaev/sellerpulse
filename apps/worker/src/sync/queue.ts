import { Logger } from '@nestjs/common';
import { DelayedError, Queue, UnrecoverableError, Worker, type Job } from 'bullmq';
import type { Redis } from 'ioredis';
import type { SyncEntity } from '@sellerpulse/db';
import { RetryableSyncError, type RunResult } from './runner.js';

export const SYNC_QUEUE = 'sync';

export interface SyncJobData {
  shopId: string;
  entity: SyncEntity;
}

/** One job per (shop, data kind): a second add with the same id is ignored while the first exists. */
export function syncJobId(data: SyncJobData): string {
  return `${data.shopId}_${data.entity}`;
}

export const SYNC_JOB_OPTIONS = {
  // 5xx and timeouts: up to 5 tries with growing pauses (10 s, 20 s, 40 s, 80 s).
  attempts: 5,
  backoff: { type: 'exponential', delay: 10_000 },
  removeOnComplete: true,
  removeOnFail: true,
} as const;

export function createSyncQueue(connection: Redis): Queue<SyncJobData> {
  return new Queue<SyncJobData>(SYNC_QUEUE, { connection });
}

export async function enqueueSync(queue: Queue<SyncJobData>, data: SyncJobData): Promise<void> {
  await queue.add('sync', data, { ...SYNC_JOB_OPTIONS, jobId: syncJobId(data) });
}

export type RunSync = (data: SyncJobData) => Promise<RunResult>;

/**
 * Turns a run result into queue behaviour:
 * - delay (rate limit): the job goes back to the queue for later; attempts are not used up;
 * - retryable error: thrown, BullMQ retries with backoff;
 * - permanent problem: UnrecoverableError, no retries.
 */
export async function processSyncJob(
  job: Job<SyncJobData>,
  token: string | undefined,
  run: RunSync,
) {
  const result = await run(job.data);
  if (result.kind === 'delay') {
    await job.moveToDelayed(Date.now() + result.delayMs, token);
    throw new DelayedError();
  }
  return result;
}

export function createSyncWorker(connection: Redis, run: RunSync, concurrency: number) {
  const logger = new Logger('SyncWorker');
  const worker = new Worker<SyncJobData>(
    SYNC_QUEUE,
    async (job, token) => {
      try {
        return await processSyncJob(job, token, run);
      } catch (error) {
        if (error instanceof DelayedError || error instanceof RetryableSyncError) throw error;
        throw new UnrecoverableError(error instanceof Error ? error.message : 'sync failed');
      }
    },
    { connection, concurrency },
  );
  worker.on('failed', (job, error) => {
    if (job)
      logger.warn(
        `${job.data.entity} ${job.data.shopId} failed (attempt ${job.attemptsMade}): ${error.message}`,
      );
  });
  return worker;
}
