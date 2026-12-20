import type { DashboardResponse } from '@sellerpulse/shared';
import type { Row } from 'write-excel-file/browser';
import { finance, inventoryRows, type Expenses } from './report';

function sheet(sheet: string, headers: string[], rows: Row[]) {
  return {
    sheet,
    stickyRowsCount: 1,
    columns: headers.map((title, i) => ({
      width: Math.min(
        55,
        Math.max(
          17,
          title.length + 5,
          ...rows.slice(0, 1000).map((r) => String(r[i] ?? '').length + 4),
        ),
      ),
    })),
    data: [
      headers.map((value) => ({
        value,
        fontWeight: 'bold' as const,
        color: '#FFFFFF',
        backgroundColor: '#7037F5',
      })),
      ...rows,
    ],
  };
}
export async function saveReport(d: DashboardResponse, costs: Expenses | null, demo: boolean) {
  const { default: write } = await import('write-excel-file/browser');
  const f = costs ? finance(d.totals, costs) : null;
  const first = d.days[0]!.date,
    last = d.days.at(-1)!.date;
  const overview: Row[] = [
    ['Источник', demo ? 'Демо' : 'Кабинет'],
    ['Период', first + ' — ' + last],
    ['Часовой пояс', d.timezone],
    ['Заказы', d.totals.orders],
    ['Выкупы', d.totals.sales],
    ['Выручка, ₽', d.totals.revenue],
    ['Выручка прошлого периода, ₽', d.previous.revenue],
    ['Остатки на', d.asOf],
  ];
  if (f && costs)
    overview.push(
      ['Себестоимость единицы, ₽', costs.unit],
      ['Комиссия, %', costs.rate],
      ['Прочие расходы, ₽', costs.other],
      ['Расходы, ₽', f.expenses],
      ['Оценка прибыли, ₽', f.profit],
      ['Маржа, %', f.margin === null ? null : f.margin * 100],
      ['Рентабельность затрат, %', f.roi === null ? null : f.roi * 100],
    );
  await write([
    sheet('Сводка', ['Показатель', 'Значение'], overview),
    sheet(
      'По дням',
      ['Дата', 'Заказы', 'Выкупы', 'Выручка, ₽'],
      d.days.map((x) => [x.date, x.orders, x.sales, x.revenue]),
    ),
    sheet(
      'Магазины',
      ['Магазин', 'Площадка', 'Заказы', 'Выкупы', 'Выручка, ₽'],
      d.stores.map((s) => [s.name, s.marketplace, s.orders, s.sales, s.revenue]),
    ),
    sheet(
      'Остатки',
      ['Магазин', 'Артикул', 'Товар', 'Остаток', 'Выкупы за 30 дней', 'Дней запаса', 'Хватит до'],
      inventoryRows(d).map((p) => [
        p.shop,
        p.article,
        p.title,
        p.quantity,
        p.sold30,
        p.left,
        p.until,
      ]),
    ),
    sheet(
      'Лидеры',
      ['Товар', 'Артикул', 'Выкупы', 'Выручка, ₽'],
      d.topProducts.map((p) => [p.title, p.article, p.sales, p.revenue]),
    ),
  ]).toFile('SellerPulse-' + first + '-' + last + '.xlsx');
}
