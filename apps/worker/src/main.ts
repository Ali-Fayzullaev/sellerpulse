import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { HeartbeatService } from './heartbeat.service.js';
import { WorkerModule } from './worker.module.js';

async function bootstrap(): Promise<void> {
  // No HTTP server: the worker only processes queues (added in step 6).
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  await app.get(HeartbeatService).check();
}

void bootstrap();
