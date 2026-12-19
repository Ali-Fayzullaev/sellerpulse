import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { REDIS, type PingableRedis } from './redis.js';

@Injectable()
export class HeartbeatService implements OnApplicationShutdown {
  private readonly logger = new Logger(HeartbeatService.name);

  constructor(@Inject(REDIS) private readonly redis: PingableRedis) {}

  async check(): Promise<boolean> {
    const reply = await this.redis.ping();
    const ok = reply === 'PONG';
    this.logger.log(ok ? 'worker is up, redis ok' : `unexpected redis reply: ${reply}`);
    return ok;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit();
  }
}
