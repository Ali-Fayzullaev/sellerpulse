import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, type PrismaClient } from '@sellerpulse/db';
import {
  LOW_STOCK_THRESHOLD,
  calendarLength,
  type FeedItem,
  type DashboardQuery,
  type DashboardResponse,
  type OrdersQuery,
  type OrdersResponse,
  type OrderStatus,
} from '@sellerpulse/shared';
import { CLOCK, PRISMA, type Clock } from '../core/tokens.js';

const TOP_PRODUCTS = 5;
const LOW_STOCK_ROWS = 10;

/*
 * Order timestamps are stored as UTC in "timestamp without time zone" columns.
 * To group them by the user's calendar day: UTC -> timestamptz -> local time -> date.
 */
const localDay = (column: Prisma.Sql, tz: string) =>
  Prisma.sql`((${column} AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::date`;

/** Local midnight of a calendar day, as a UTC timestamp comparable with the columns. */
const utcStartOf = (day: Prisma.Sql, tz: string) =>
  Prisma.sql`((${day}::date::timestamp AT TIME ZONE ${tz}) AT TIME ZONE 'UTC')`;

interface CursorValue {
  orderedAt: Date;
  id: string;
}

export function encodeCursor({ orderedAt, id }: CursorValue): string {
  return Buffer.from(`${orderedAt.toISOString()}|${id}`).toString('base64url');
}

export function decodeCursor(cursor: string): CursorValue | null {
  const [iso, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const orderedAt = new Date(iso ?? '');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  if (Number.isNaN(orderedAt.getTime()) || !id || !uuid.test(id)) return null;
  return { orderedAt, id };
}

/** `%` and `_` typed by the user are searched literally. */
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async dashboard(userId: string, query: DashboardQuery): Promise<DashboardResponse> {
    const tz = await this.timezoneOf(userId);
    if (query.shopId) await this.assertOwnShop(userId, query.shopId);
    const shops = this.shopFilter(userId, query.shopId);
    const now = this.clock.now();
    const today = Prisma.sql`((${now.toISOString()}::timestamptz) AT TIME ZONE ${tz})::date`;
    const period = query.from && query.to ? calendarLength(query.from, query.to) : query.period;
    const end = query.to ? Prisma.sql`${query.to}::date` : today;
    const firstDay = Prisma.sql`(${end} - ${period - 1}::int)`;
    const since = utcStartOf(firstDay, tz);
    const until = utcStartOf(Prisma.sql`(${end} + 1)`, tz);
    const prior = utcStartOf(Prisma.sql`(${firstDay} - ${period}::int)`, tz);

    const days = await this.prisma.$queryRaw<
      { date: string; orders: number; sales: number; revenue: number }[]
    >`
      WITH days AS (
        SELECT d::date AS day FROM generate_series((${firstDay} - ${period}::int), ${end}, interval '1 day') AS d
      ),
      placed AS (
        SELECT ${localDay(Prisma.sql`o."orderedAt"`, tz)} AS day, count(*) AS n
        FROM "Order" o
        WHERE o."shopId" IN (${shops}) AND o."orderedAt" >= ${prior} AND o."orderedAt" < ${until}
        GROUP BY 1
      ),
      sold AS (
        SELECT ${localDay(Prisma.sql`o."statusChangedAt"`, tz)} AS day,
               count(*) AS n, sum(o."price") AS revenue
        FROM "Order" o
        WHERE o."shopId" IN (${shops}) AND o."status" = 'BUYOUT'
          AND o."statusChangedAt" >= ${prior} AND o."statusChangedAt" < ${until}
        GROUP BY 1
      )
      SELECT to_char(days.day, 'YYYY-MM-DD') AS date,
             coalesce(placed.n, 0)::int AS orders,
             coalesce(sold.n, 0)::int AS sales,
             coalesce(sold.revenue, 0)::float8 AS revenue
      FROM days
      LEFT JOIN placed ON placed.day = days.day
      LEFT JOIN sold ON sold.day = days.day
      ORDER BY days.day`;

    const productSales = await this.prisma.$queryRaw<DashboardResponse['topProducts']>`
      SELECT o."shopId" AS "shopId", o."productExternalId" AS "externalId",
             coalesce(p."title", 'Товар ' || o."productExternalId") AS title,
             coalesce(p."article", '') AS article, p."imageUrl" AS "imageUrl",
             count(*)::int AS sales, sum(o."price")::float8 AS revenue
      FROM "Order" o
      LEFT JOIN "Product" p ON p."shopId" = o."shopId" AND p."externalId" = o."productExternalId"
      WHERE o."shopId" IN (${shops}) AND o."status" = 'BUYOUT' AND o."statusChangedAt" >= ${since} AND o."statusChangedAt" < ${until}
      GROUP BY o."shopId", o."productExternalId", p."title", p."article", p."imageUrl"
      ORDER BY revenue DESC, sales DESC, o."productExternalId", o."shopId"`;

    const inventory = await this.prisma.$queryRaw<DashboardResponse['inventory']>`
      WITH sales AS (
        SELECT "shopId","productExternalId",count(*)::int AS n FROM "Order"
        WHERE "shopId" IN (${shops}) AND status='BUYOUT'
        AND "statusChangedAt" >= ${utcStartOf(Prisma.sql`(${today} - 29)`, tz)}
        AND "statusChangedAt" <= ${now} GROUP BY 1,2
      )
      SELECT p."shopId",p."externalId",p.title,p.article,p."imageUrl",
             sum(s.quantity)::int AS quantity, coalesce(sales.n,0)::int AS "sold30"
      FROM "Product" p
      JOIN "Stock" s ON s."shopId"=p."shopId" AND s."productExternalId"=p."externalId"
      LEFT JOIN sales ON sales."shopId"=p."shopId" AND sales."productExternalId"=p."externalId"
      WHERE p."shopId" IN (${shops})
      GROUP BY p.id,sales.n ORDER BY quantity,p.title,p.id`;
    const lowStock = inventory
      .filter((item) => item.quantity <= LOW_STOCK_THRESHOLD)
      .slice(0, LOW_STOCK_ROWS);

    const stores = await this.prisma.$queryRaw<DashboardResponse['stores']>`
      SELECT s.id, s.name, s.marketplace,
        count(o.id) FILTER(WHERE o."orderedAt" >= ${since} AND o."orderedAt"<${until})::int AS orders,
        count(o.id) FILTER(WHERE o.status='BUYOUT' AND o."statusChangedAt">=${since} AND o."statusChangedAt"<${until})::int AS sales,
        coalesce(sum(o.price) FILTER(WHERE o.status='BUYOUT' AND o."statusChangedAt">=${since} AND o."statusChangedAt"<${until}),0)::float8 AS revenue
      FROM "Shop" s LEFT JOIN "Order" o ON s.id=o."shopId" AND (
        (o."orderedAt">=${since} AND o."orderedAt"<${until}) OR
        (o."statusChangedAt">=${since} AND o."statusChangedAt"<${until}))
      WHERE s.id IN (${shops})
      GROUP BY s.id ORDER BY revenue DESC,s.name`;
    const previousDays = days.splice(0, period);
    const sum = (series: typeof days) =>
      series.reduce(
        (acc, d) => ({
          orders: acc.orders + d.orders,
          sales: acc.sales + d.sales,
          revenue: acc.revenue + d.revenue,
        }),
        { orders: 0, sales: 0, revenue: 0 },
      );
    const totals = sum(days);
    const previous = sum(previousDays);
    for (const total of [totals, previous]) total.revenue = Math.round(total.revenue * 100) / 100;

    return {
      period,
      previous,
      stores,
      inventory,
      asOf: new Intl.DateTimeFormat('sv-SE', { timeZone: tz }).format(now),
      timezone: tz,
      currency: 'RUB',
      days,
      totals,
      productSales,
      topProducts: productSales.slice(0, TOP_PRODUCTS),
      lowStock,
      lowStockThreshold: LOW_STOCK_THRESHOLD,
    };
  }

  async feed(userId: string): Promise<FeedItem[]> {
    const shop = { userId };
    const common = { include: { shop: { select: { name: true } } }, take: 12 } as const;
    const [orders, reviews, products] = await Promise.all([
      this.prisma.order.findMany({ ...common, where: { shop }, orderBy: { orderedAt: 'desc' } }),
      this.prisma.review.findMany({
        ...common,
        where: { shop, rating: { lte: 2 } },
        orderBy: { publishedAt: 'desc' },
      }),
      this.prisma.product.findMany({
        ...common,
        where: { shop, lowStockSince: { not: null } },
        orderBy: { lowStockSince: 'desc' },
      }),
    ]);
    const references = [...orders, ...reviews];
    const catalog = references.length
      ? await this.prisma.product.findMany({
          where: {
            shop,
            OR: references.map(({ shopId, productExternalId }) => ({
              shopId,
              externalId: productExternalId,
            })),
          },
          select: { shopId: true, externalId: true, title: true, imageUrl: true },
        })
      : [];
    const productsByKey = new Map(catalog.map((p) => [p.shopId + ':' + p.externalId, p]));
    function productInfo(row: { shopId: string; productExternalId: string; productName?: string }) {
      const product = productsByKey.get(row.shopId + ':' + row.productExternalId);
      return {
        title: product?.title || row.productName || 'Товар ' + row.productExternalId,
        imageUrl: product?.imageUrl ?? null,
      };
    }
    const price = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
    const items: FeedItem[] = [
      ...products.map((p) => ({
        id: 'stock-' + p.id + p.lowStockSince!.getTime(),
        kind: 'stock' as const,
        shop: p.shop.name,
        time: p.lowStockSince!.toISOString(),
        title: p.title,
        imageUrl: p.imageUrl,
        message: `Осталось до ${LOW_STOCK_THRESHOLD} шт.`,
      })),
      ...reviews.map((r) => ({
        id: 'review-' + r.id,
        kind: 'review' as const,
        shop: r.shop.name,
        time: r.publishedAt.toISOString(),
        ...productInfo(r),
        message: `Отзыв · ${r.rating} из 5`,
      })),
      ...orders.map((o) => ({
        id: 'order-' + o.id,
        kind: 'order' as const,
        shop: o.shop.name,
        time: o.orderedAt.toISOString(),
        ...productInfo(o),
        message: `Заказ на ${price.format(Number(o.price))} ${o.currency === 'RUB' ? '₽' : o.currency}`,
      })),
    ];
    return items.sort((a, b) => b.time.localeCompare(a.time));
  }

  async orders(userId: string, query: OrdersQuery): Promise<OrdersResponse> {
    const tz = await this.timezoneOf(userId);
    if (query.shopId) await this.assertOwnShop(userId, query.shopId);

    const where: Prisma.Sql[] = [Prisma.sql`s."userId" = ${userId}::uuid`];
    if (query.shopId) where.push(Prisma.sql`o."shopId" = ${query.shopId}::uuid`);
    if (query.status) where.push(Prisma.sql`o."status" = ${query.status}::"OrderStatus"`);
    if (query.from)
      where.push(Prisma.sql`o."orderedAt" >= ${utcStartOf(Prisma.sql`${query.from}`, tz)}`);
    if (query.to) {
      const dayAfter = Prisma.sql`(${query.to}::date + 1)`;
      where.push(Prisma.sql`o."orderedAt" < ${utcStartOf(dayAfter, tz)}`);
    }
    if (query.q) {
      const pattern = likePattern(query.q);
      where.push(
        Prisma.sql`(p."article" ILIKE ${pattern} OR o."productExternalId" ILIKE ${pattern})`,
      );
    }
    if (query.cursor) {
      const cursor = decodeCursor(query.cursor);
      if (!cursor) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Неверный курсор страницы',
        });
      }
      // Keyset pagination: stable while new orders keep arriving.
      where.push(
        Prisma.sql`(o."orderedAt", o."id") < ((${cursor.orderedAt.toISOString()}::timestamptz AT TIME ZONE 'UTC'), ${cursor.id}::uuid)`,
      );
    }

    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        shopId: string;
        shopName: string;
        marketplace: 'WB' | 'OZON';
        externalId: string;
        productExternalId: string;
        title: string | null;
        imageUrl: string | null;
        article: string | null;
        status: OrderStatus;
        price: number;
        currency: string;
        orderedAt: Date;
        statusChangedAt: Date;
        warehouseName: string | null;
        destinationCity: string | null;
      }[]
    >`
      SELECT o."id", o."shopId" AS "shopId", s."name" AS "shopName", s."marketplace",
             o."externalId" AS "externalId", o."productExternalId" AS "productExternalId",
             p."title", p."article",p."imageUrl", o."status", o."price"::float8 AS price, o."currency",
             o."orderedAt" AS "orderedAt", o."statusChangedAt" AS "statusChangedAt",
             o."warehouseName" AS "warehouseName", o."destinationCity" AS "destinationCity"
      FROM "Order" o
      JOIN "Shop" s ON s."id" = o."shopId"
      LEFT JOIN "Product" p ON p."shopId" = o."shopId" AND p."externalId" = o."productExternalId"
      WHERE ${Prisma.join(where, ' AND ')}
      ORDER BY o."orderedAt" DESC, o."id" DESC
      LIMIT ${query.limit + 1}`;

    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map((r) => ({
        ...r,
        orderedAt: r.orderedAt.toISOString(),
        statusChangedAt: r.statusChangedAt.toISOString(),
      })),
      nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null,
    };
  }

  /** Shops of the user, optionally narrowed to one: a sub-select used in every query. */
  private shopFilter(userId: string, shopId?: string): Prisma.Sql {
    return shopId
      ? Prisma.sql`SELECT "id" FROM "Shop" WHERE "userId" = ${userId}::uuid AND "id" = ${shopId}::uuid`
      : Prisma.sql`SELECT "id" FROM "Shop" WHERE "userId" = ${userId}::uuid`;
  }

  private async timezoneOf(userId: string): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { timezone: true },
    });
    if (!user) throw new UnauthorizedException();
    return user.timezone;
  }

  /** Someone else's shop answers exactly like a missing one. */
  private async assertOwnShop(userId: string, shopId: string): Promise<void> {
    const shop = await this.prisma.shop.findFirst({
      where: { id: shopId, userId },
      select: { id: true },
    });
    if (!shop) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'SHOP_NOT_FOUND',
        message: 'Магазин не найден',
      });
    }
  }
}
