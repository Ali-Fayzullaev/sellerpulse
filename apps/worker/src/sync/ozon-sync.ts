import type { PrismaClient, SyncEntity, Prisma, OrderStatus } from '@sellerpulse/db';
import { MarketplaceError, type OzonClient } from '@sellerpulse/marketplaces';

const statusOf = (raw: string): OrderStatus => {
  switch (raw.toLowerCase()) {
    case 'delivered':
      return 'BUYOUT';
    case 'cancelled':
    case 'canceled':
      return 'CANCEL';
    case 'returned':
      return 'RETURN';
    default:
      return 'CREATED';
  }
};

export async function syncOzon(
  db: PrismaClient,
  client: OzonClient,
  shopId: string,
  entity: SyncEntity,
  now: Date,
) {
  if (entity === 'PRODUCTS') {
    for await (const page of client.products()) {
      await db.$transaction(
        page.map((p) => {
          const key = { shopId, externalId: p.sku };
          const data = {
            article: p.offer_id,
            title: p.name,
            brand: '',
            subjectName: '',
            imageUrl: p.primary_image?.[0] ?? p.images?.[0] ?? null,
            sourceUpdatedAt: now,
          };
          return db.product.upsert({
            where: { shopId_externalId: key },
            create: { ...key, ...data },
            update: data,
          });
        }),
      );
    }
  } else if (entity === 'STOCKS') {
    const rows: Prisma.StockCreateManyInput[] = [];
    for await (const page of client.stocks()) {
      for (const p of page)
        for (const s of p.stocks)
          rows.push({
            shopId,
            productExternalId: s.sku,
            sizeExternalId: s.sku,
            warehouseId: s.type,
            warehouseName: 'Ozon ' + s.type.toUpperCase(),
            quantity: Math.max(0, s.present - s.reserved),
            inWayToClient: 0,
            inWayFromClient: 0,
          });
    }
    await db.$transaction([
      db.stock.deleteMany({ where: { shopId } }),
      db.stock.createMany({ data: rows }),
    ]);
  } else if (entity === 'ORDERS') {
    // Re-read the rolling window to pick up deliveries and cancellations.
    const since = new Date(now.getTime() - 60 * 86400000).toISOString();
    for (const model of ['fbo', 'fbs'] as const) {
      for await (const page of client.postings(model, since, now.toISOString())) {
        const rows: Prisma.OrderCreateManyInput[] = [];
        for (const p of page) {
          const timestamp = p.created_at || p.in_process_at;
          if (!timestamp) throw new MarketplaceError('bad_request', 'Ozon: missing order date');
          const orderedAt = new Date(timestamp);
          const status = statusOf(p.status);
          const counter = new Map<string, number>();
          for (const product of p.products) {
            const { amount, currency } =
              typeof product.price === 'object'
                ? product.price
                : { amount: Number(product.price), currency: product.currency_code };
            if (currency !== 'RUB' || !Number.isFinite(amount))
              throw new MarketplaceError('bad_request', 'Ozon: expected RUB');
            for (let n = 0; n < product.quantity; n++) {
              const index = counter.get(product.sku) ?? 0;
              counter.set(product.sku, index + 1);
              rows.push({
                shopId,
                externalId: [model, p.posting_number, product.sku, index].join(':'),
                productExternalId: product.sku,
                price: amount,
                orderedAt,
                status,
                statusChangedAt: p.status_changed_at ? new Date(p.status_changed_at) : orderedAt,
                warehouseName: 'Ozon ' + model.toUpperCase(),
              });
            }
          }
        }
        await db.$transaction(
          rows.map((row) =>
            db.order.upsert({
              where: { shopId_externalId: { shopId, externalId: row.externalId } },
              create: row,
              update: {
                status: row.status,
                price: row.price,
                statusChangedAt: row.statusChangedAt,
              },
            }),
          ),
        );
      }
    }
  } else {
    for await (const page of client.reviews()) {
      const names = new Map(
        (
          await db.product.findMany({
            where: { shopId, externalId: { in: page.map((r) => r.sku) } },
            select: { externalId: true, title: true },
          })
        ).map((p) => [p.externalId, p.title]),
      );
      await db.$transaction(
        page.map((r) => {
          const key = { shopId, externalId: r.id };
          const data = {
            productExternalId: r.sku,
            productName: names.get(r.sku) ?? 'Товар ' + r.sku,
            rating: r.rating,
            text: r.text ?? '',
            pros: '',
            cons: '',
            authorName: '',
            answered: (r.comments_amount ?? 0) > 0,
            publishedAt: new Date(r.published_at),
          };
          return db.review.upsert({
            where: { shopId_externalId: key },
            create: { ...key, ...data },
            update: data,
          });
        }),
      );
    }
  }
}
