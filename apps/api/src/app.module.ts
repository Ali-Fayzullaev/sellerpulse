import { Module } from '@nestjs/common';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CoreModule } from './core/core.module.js';
import { DemoModule } from './demo/demo.module.js';
import { HealthController } from './health.controller.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { ShopsModule } from './shops/shops.module.js';

@Module({
  imports: [
    CoreModule,
    AuthModule,
    ShopsModule,
    AnalyticsModule,
    NotificationsModule,
    ReviewsModule,
    DemoModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
