import { z } from 'zod';
import { marketplaceSchema } from './marketplace.js';

/** A product with this many units or fewer (all warehouses together) is "low stock". */
export const LOW_STOCK_THRESHOLD = 5;

export const orderStatusSchema = z.enum([
  'CREATED',
  'BUYOUT',
  'CANCEL',
  'RETURN',
  'RETURN_DEFECTIVE',
]);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  CREATED: 'Новый',
  BUYOUT: 'Выкуплен',
  CANCEL: 'Отменён',
  RETURN: 'Возврат',
  RETURN_DEFECTIVE: 'Возврат брака',
};

const shopIdSchema = z.uuid({ version: 'v4', error: 'Неверный id магазина' });

export const dashboardQuerySchema = z.object({
  period: z.enum(['7', '30']).default('7').transform(Number),
  shopId: shopIdSchema.optional(),
});
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;

/** One calendar day in the user's timezone. */
export const dashboardDaySchema = z.object({
  date: z.iso.date(),
  /** Orders placed this day, whatever happened to them later. */
  orders: z.number().int(),
  /** Orders bought out this day: the sale happens when the buyer takes the item. */
  sales: z.number().int(),
  /** Sum of sales, in rubles. */
  revenue: z.number(),
});

export const dashboardResponseSchema = z.object({
  period: z.number().int(),
  timezone: z.string(),
  currency: z.string(),
  days: z.array(dashboardDaySchema),
  totals: z.object({ orders: z.number().int(), sales: z.number().int(), revenue: z.number() }),
  topProducts: z.array(
    z.object({
      shopId: z.uuid(),
      externalId: z.string(),
      title: z.string(),
      article: z.string(),
      imageUrl: z.string().nullable(),
      sales: z.number().int(),
      revenue: z.number(),
    }),
  ),
  lowStock: z.array(
    z.object({
      shopId: z.uuid(),
      externalId: z.string(),
      title: z.string(),
      article: z.string(),
      quantity: z.number().int(),
    }),
  ),
  lowStockThreshold: z.number().int(),
});
export type DashboardResponse = z.infer<typeof dashboardResponseSchema>;

const dateSchema = z.iso.date({ error: 'Дата в формате ГГГГ-ММ-ДД' });

/** Order list filters. Dates are calendar days in the user's timezone, both ends included. */
export const ordersQuerySchema = z
  .object({
    shopId: shopIdSchema.optional(),
    status: orderStatusSchema.optional(),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    /** Article or product id, part of it is enough. */
    q: z.string().trim().max(100).optional(),
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: 'Дата «с» позже даты «по»',
    path: ['from'],
  });
export type OrdersQuery = z.infer<typeof ordersQuerySchema>;

export const orderItemSchema = z.object({
  id: z.uuid(),
  shopId: z.uuid(),
  shopName: z.string(),
  marketplace: marketplaceSchema,
  externalId: z.string(),
  productExternalId: z.string(),
  title: z.string().nullable(),
  article: z.string().nullable(),
  status: orderStatusSchema,
  price: z.number(),
  currency: z.string(),
  orderedAt: z.iso.datetime(),
  statusChangedAt: z.iso.datetime(),
  warehouseName: z.string().nullable(),
  destinationCity: z.string().nullable(),
});
export type OrderItem = z.infer<typeof orderItemSchema>;

export const ordersResponseSchema = z.object({
  items: z.array(orderItemSchema),
  /** Pass back as `cursor` to get the next page; null when there are no more orders. */
  nextCursor: z.string().nullable(),
});
export type OrdersResponse = z.infer<typeof ordersResponseSchema>;
