import { calendarLength, type DashboardResponse } from '@sellerpulse/shared';
import { shift, type Range } from './report';

export const demoShops = [
  { id: 'wb', name: 'Forma Studio', marketplace: 'WB' },
  { id: 'ozon', name: 'Urban Day', marketplace: 'OZON' },
] as const;
const products = [
  'Футболка базовая',
  'Носки спортивные',
  'Кружка керамическая',
  'Рюкзак городской',
  'Шапка вязаная',
  'Чехол для телефона',
];
const prices = [1490, 390, 720, 3490, 1090, 590];
const empty = () => ({ sales: 0, revenue: 0, orders: 0 });

export function demoReport(
  shopId: string,
  period: number,
  range: Range | null,
  asOf: string,
): DashboardResponse {
  const end = range?.to ?? asOf;
  const count = range ? calendarLength(range.from, range.to) : period;
  const stores = demoShops
    .filter((s) => !shopId || s.id === shopId)
    .map((s) => ({ ...s, ...empty() }));
  const items = stores.flatMap(({ id }) =>
    products.map((title, i) => ({
      shopId: id,
      title,
      externalId: String(i),
      article: id.toUpperCase() + '-10' + i,
      imageUrl: null,
      quantity: [86, 4, 0, 34, 115, 12][i]!,
      sold30: 0,
      sales: 0,
      revenue: 0,
    })),
  );
  const totals = empty(),
    previous = empty();
  function salesOn(day: string, i: number, id: string) {
    const index = Date.parse(day) / 86400000;
    const seed = Math.abs(Math.sin(index * 17 + i * 47 + (id === 'wb' ? 14 : 91)) * 577) % 1;
    return Math.floor((1 + seed * 8) * (id === 'wb' ? 1.2 : 0.82));
  }
  for (const item of items)
    for (let j = 0; j < 30; j++)
      item.sold30 += salesOn(shift(asOf, -j), Number(item.externalId), item.shopId);
  const all = Array.from({ length: count * 2 }, (_, n) => {
    const date = shift(end, n - 2 * count + 1),
      current = n >= count;
    const day = { date, ...empty() };
    for (const item of items) {
      const i = Number(item.externalId);
      const sales = date > asOf ? 0 : salesOn(date, i, item.shopId);
      const revenue = prices[i]! * sales;
      const orders = Math.ceil(sales * 1.22);
      const shop = stores.find((s) => s.id === item.shopId)!;
      for (const row of [day, ...(current ? [totals, shop] : [previous])]) {
        row.sales += sales;
        row.orders += orders;
        row.revenue += revenue;
      }
      if (current) {
        item.sales += sales;
        item.revenue += revenue;
      }
    }
    return day;
  });
  return {
    asOf,
    period: count,
    stores,
    days: all.slice(count),
    totals,
    previous,
    inventory: items,
    lowStockThreshold: 5,
    lowStock: items.filter((i) => i.quantity <= 5),
    productSales: items.filter((p) => p.sales),
    topProducts: items
      .filter((p) => p.sales)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5),
    currency: 'RUB',
    timezone: 'Europe/Moscow',
  };
}
