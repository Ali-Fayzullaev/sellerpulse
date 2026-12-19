import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { CoreModule } from './core/core.module.js';
import { HealthController } from './health.controller.js';

@Module({
  imports: [CoreModule, AuthModule],
  controllers: [HealthController],
})
export class AppModule {}
