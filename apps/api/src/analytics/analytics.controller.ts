import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  dashboardQuerySchema,
  ordersQuerySchema,
  type DashboardQuery,
  type DashboardResponse,
  type OrdersQuery,
  type OrdersResponse,
} from '@sellerpulse/shared';
import { AuthGuard, CurrentUserId } from '../auth/auth.guard.js';
import { ZodValidationPipe } from '../core/zod-validation.pipe.js';
import { AnalyticsService } from './analytics.service.js';

@Controller()
@UseGuards(AuthGuard)
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('dashboard')
  dashboard(
    @CurrentUserId() userId: string,
    @Query(new ZodValidationPipe(dashboardQuerySchema)) query: DashboardQuery,
  ): Promise<DashboardResponse> {
    return this.analytics.dashboard(userId, query);
  }

  @Get('orders')
  orders(
    @CurrentUserId() userId: string,
    @Query(new ZodValidationPipe(ordersQuerySchema)) query: OrdersQuery,
  ): Promise<OrdersResponse> {
    return this.analytics.orders(userId, query);
  }
}
