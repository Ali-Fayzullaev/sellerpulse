import { Module } from '@nestjs/common';
import { loadConfig } from './config.js';
import { HeartbeatService } from './heartbeat.service.js';
import { createRedis, REDIS } from './redis.js';
import { SyncService } from './sync/sync.service.js';

@Module({
  providers: [
    { provide: REDIS, useFactory: () => createRedis(loadConfig().REDIS_URL) },
    HeartbeatService,
    SyncService,
  ],
})
export class WorkerModule {}
