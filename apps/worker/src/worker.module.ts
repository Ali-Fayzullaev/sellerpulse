import { Module } from '@nestjs/common';
import { loadConfig } from './config.js';
import { HeartbeatService } from './heartbeat.service.js';
import { createRedis, REDIS } from './redis.js';

@Module({
  providers: [
    { provide: REDIS, useFactory: () => createRedis(loadConfig().REDIS_URL) },
    HeartbeatService,
  ],
})
export class WorkerModule {}
