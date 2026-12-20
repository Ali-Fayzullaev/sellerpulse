import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { PrismaClient } from '@sellerpulse/db';
import {
  goalQuerySchema,
  goalSchema,
  quoteBatchSchema,
  scopeSchema,
  type Goal,
  type QuoteBatch,
} from '@sellerpulse/shared';
import { AuthGuard, CurrentUserId } from '../auth/auth.guard.js';
import { ZodValidationPipe } from '../core/zod-validation.pipe.js';
import { CLOCK, PRISMA, type Clock } from '../core/tokens.js';

@Controller()
@UseGuards(AuthGuard)
export class PlanningController {
  constructor(
    @Inject(PRISMA) private readonly db: PrismaClient,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async scope(userId: string, { shopId, month }: Pick<Goal, 'shopId' | 'month'>) {
    if (shopId && !(await this.db.shop.count({ where: { id: shopId, userId } })))
      throw new NotFoundException('Магазин не найден');
    return { userId, scope: shopId ?? '', month };
  }

  @Get('goals')
  async goal(
    @CurrentUserId() user: string,
    @Query(new ZodValidationPipe(goalQuerySchema)) input: Pick<Goal, 'shopId' | 'month'>,
  ) {
    const key = await this.scope(user, input);
    return (
      (await this.db.salesGoal.findUnique({
        where: { userId_scope_month: key },
        select: { sales: true, revenue: true },
      })) ?? { sales: 0, revenue: 0 }
    );
  }

  @Post('goals')
  async saveGoal(
    @CurrentUserId() user: string,
    @Body(new ZodValidationPipe(goalSchema)) input: Goal,
  ) {
    const key = await this.scope(user, input);
    const { sales, revenue } = input;
    return this.db.salesGoal.upsert({
      where: { userId_scope_month: key },
      create: { ...key, sales, revenue },
      update: { sales, revenue },
      select: { sales: true, revenue: true },
    });
  }

  @Get('price-products')
  catalog(
    @CurrentUserId() userId: string,
    @Query(new ZodValidationPipe(scopeSchema)) filter: { shopId?: string },
  ) {
    return this.db.product.findMany({
      where: { shop: { userId }, shopId: filter.shopId },
      select: {
        id: true,
        shopId: true,
        externalId: true,
        title: true,
        article: true,
        imageUrl: true,
      },
      orderBy: [{ title: 'asc' }, { id: 'asc' }],
    });
  }

  @Get('prices/:productId')
  history(@CurrentUserId() userId: string, @Param('productId', ParseUUIDPipe) productId: string) {
    return this.db.pricePoint.findMany({
      where: { productId, product: { shop: { userId } } },
      orderBy: [{ date: 'desc' }, { rival: 'asc' }],
      select: { id: true, date: true, own: true, rival: true, price: true },
    });
  }

  @Post('prices')
  async record(
    @CurrentUserId() userId: string,
    @Body(new ZodValidationPipe(quoteBatchSchema)) { productId, rows }: QuoteBatch,
  ) {
    const product = await this.db.product.findFirst({
      where: { id: productId, shop: { userId } },
      select: { shop: { select: { user: { select: { timezone: true } } } } },
    });
    if (!product) throw new NotFoundException('Товар не найден');
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: product.shop.user.timezone }).format(
      this.clock.now(),
    );
    if (rows.some((r) => r.date > today || r.date < '1900-01-01'))
      throw new BadRequestException('Проверьте даты наблюдений');
    await this.db.$transaction(
      rows.map(({ date, rival, own, price }) => {
        const key = { productId, date, rival };
        return this.db.pricePoint.upsert({
          where: { productId_date_rival: key },
          create: { ...key, own, price },
          update: { own, price },
        });
      }),
    );
    return { saved: rows.length };
  }

  @Delete('prices/:id')
  async remove(@CurrentUserId() userId: string, @Param('id', ParseUUIDPipe) id: string) {
    const { count } = await this.db.pricePoint.deleteMany({
      where: { id, product: { shop: { userId } } },
    });
    if (!count) throw new NotFoundException('Запись не найдена');
    return { removed: true };
  }
}
