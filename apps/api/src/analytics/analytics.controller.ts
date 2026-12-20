import {
  Controller,
  Get,
  Post,
  Inject,
  Query,
  UseGuards,
  ServiceUnavailableException,
  HttpException,
} from '@nestjs/common';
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
import { DeepSeekClient } from '../core/deepseek.js';
import { DEEPSEEK } from '../reviews/reviews.service.js';
import { RateLimiter } from '../core/rate-limiter.js';
import { AnalyticsService } from './analytics.service.js';

@Controller()
@UseGuards(AuthGuard)
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    @Inject(DEEPSEEK) private readonly ai: DeepSeekClient,
    private readonly limiter: RateLimiter,
  ) {}

  @Get('dashboard')
  dashboard(
    @CurrentUserId() userId: string,
    @Query(new ZodValidationPipe(dashboardQuerySchema)) query: DashboardQuery,
  ): Promise<DashboardResponse> {
    return this.analytics.dashboard(userId, query);
  }

  @Get('events')
  feed(@CurrentUserId() userId: string) {
    return this.analytics.feed(userId);
  }

  @Post('dashboard/insights')
  async insights(
    @CurrentUserId() userId: string,
    @Query(new ZodValidationPipe(dashboardQuerySchema)) query: DashboardQuery,
  ) {
    const { count } = await this.limiter.hit('insights:' + userId, 3600);
    if (count > 20) throw new HttpException('Лимит разборов на час исчерпан', 429);
    const { period, totals, previous, inventory } = await this.analytics.dashboard(userId, query);
    const stats = {
      period,
      totals,
      previous,
      low: inventory.filter((p) => p.quantity <= 5).length,
      urgent: inventory.filter((p) => p.sold30 > 0 && p.quantity * 30 <= p.sold30 * 7).length,
    };
    try {
      const text = await this.ai.complete(
        [
          {
            role: 'system',
            content:
              'Ты аналитик продаж. На русском напиши до трёх кратких наблюдений и конкретных действий, без Markdown. Сравни totals за period дней и previous за столько же предыдущих дней. Выручка revenue в рублях, sales — выкупы, orders — заказы. low — товаров с остатком до 5 шт., urgent — запас до недели при темпе выкупов за 30 дней. Не выдумывай причины и числа.',
          },
          { role: 'user', content: JSON.stringify(stats) },
        ],
        { temperature: 0.2, maxTokens: 500 },
      );
      return { text };
    } catch {
      throw new ServiceUnavailableException('Не удалось получить рекомендации. Повторите позже.');
    }
  }

  @Get('orders')
  orders(
    @CurrentUserId() userId: string,
    @Query(new ZodValidationPipe(ordersQuerySchema)) query: OrdersQuery,
  ): Promise<OrdersResponse> {
    return this.analytics.orders(userId, query);
  }
}
