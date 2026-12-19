import { Module } from '@nestjs/common';
import { createPrismaClient } from '@sellerpulse/db';
import { loadConfig } from './config.js';
import { HeartbeatService } from './heartbeat.service.js';
import { NotifyService } from './notify/notify.service.js';
import { createRedis, PRISMA, REDIS } from './redis.js';
import { SyncService } from './sync/sync.service.js';

@Module({
  providers: [
    { provide: REDIS, useFactory: () => createRedis(loadConfig().REDIS_URL) },
    { provide: PRISMA, useFactory: () => createPrismaClient(loadConfig().DATABASE_URL) },
    HeartbeatService,
    SyncService,
    NotifyService,
  ],
})
export class WorkerModule {}
