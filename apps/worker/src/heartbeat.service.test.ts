import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { HeartbeatService } from './heartbeat.service.js';
import { REDIS } from './redis.js';

async function makeService(reply: string) {
  const redis = { ping: vi.fn().mockResolvedValue(reply), quit: vi.fn().mockResolvedValue('OK') };
  const moduleRef = await Test.createTestingModule({
    providers: [HeartbeatService, { provide: REDIS, useValue: redis }],
  }).compile();
  return { service: moduleRef.get(HeartbeatService), redis, moduleRef };
}

describe('HeartbeatService', () => {
  it('is ok when redis answers PONG', async () => {
    const { service } = await makeService('PONG');
    expect(await service.check()).toBe(true);
  });

  it('is not ok on another reply', async () => {
    const { service } = await makeService('LOADING');
    expect(await service.check()).toBe(false);
  });

  it('closes redis on shutdown', async () => {
    const { redis, moduleRef } = await makeService('PONG');
    await moduleRef.close();
    expect(redis.quit).toHaveBeenCalled();
  });
});
