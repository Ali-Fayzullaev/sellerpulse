import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ShopsModule } from '../shops/shops.module.js';
import { DemoService } from './demo.service.js';

@Module({
  imports: [AuthModule, ShopsModule],
  providers: [DemoService],
  exports: [DemoService],
})
export class DemoModule {}
