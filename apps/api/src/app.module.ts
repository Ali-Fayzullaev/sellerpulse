import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { CoreModule } from './core/core.module.js';
import { HealthController } from './health.controller.js';
import { ShopsModule } from './shops/shops.module.js';

@Module({
  imports: [CoreModule, AuthModule, ShopsModule],
  controllers: [HealthController],
})
export class AppModule {}
