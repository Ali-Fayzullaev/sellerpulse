import { PlanningController } from './planning.controller.js';
import { Module } from '@nestjs/common';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AnalyticsController } from './analytics.controller.js';
import { AnalyticsService } from './analytics.service.js';

@Module({
  imports: [AuthModule, ReviewsModule],
  controllers: [AnalyticsController, PlanningController],
  providers: [AnalyticsService],
})
export class AnalyticsModule {}
