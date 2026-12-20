import { priceSchema, type DashboardResponse, type Quote } from '@sellerpulse/shared';
import { shift, type Expenses, profitSummary, unitCost } from './report';

export function monthlyPlan(days: DashboardResponse['days'], asOf: string) {
  const month = asOf.slice(0, 7);
  const actual = days.filter((d) => d.date.startsWith(month) && d.date <= asOf);
  const sum = (rows: Pick<(typeof days)[number], 'sales' | 'revenue'>[]) =>
    rows.reduce((a, b) => ({ sales: a.sales + b.sales, revenue: a.revenue + b.revenue }), {
      sales: 0,
      revenue: 0,
    });
  const history = days.filter((d) => d.date < asOf && d.date >= shift(asOf, -28));
  const active = history.filter((d) => d.sales > 0);
  const weekday = (s: string) => new Date(s).getUTCDay();
  const next =
    history.length === 28 && active.length
      ? Array.from({ length: 30 }, (_, i) => {
          const date = shift(asOf, i + 1);
          const totals = sum(history.filter((h) => weekday(h.date) === weekday(date)));
          return { date, revenue: totals.revenue / 4, sales: totals.sales / 4 };
        })
      : [];
  const remaining =
    new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate() -
    Number(asOf.slice(8)) +
    1;
  return { actual: sum(actual), active: active.length, remaining, next, total: sum(next) };
}

export function ranking(d: DashboardResponse, costs: Expenses) {
  // Allocate the rounded total cumulatively so kopecks reconcile with the dashboard.
  let allocated = 0,
    cumulative = 0;
  const total = profitSummary(d, costs).expenses;
  return d.productSales
    .map((p, i) => {
      cumulative +=
        p.sales * unitCost(p, costs) +
        (p.revenue * costs.rate) / 100 +
        (costs.other * p.sales) / d.totals.sales;
      const until = i === d.productSales.length - 1 ? total : Math.round(cumulative * 100) / 100;
      const profit = Math.round((p.revenue - (until - allocated)) * 100) / 100;
      allocated = until;
      return {
        ...p,
        unit: unitCost(p, costs),
        profit,
        margin: p.revenue ? profit / p.revenue : null,
      };
    })
    .sort((a, b) => b.profit - a.profit || b.revenue - a.revenue);
}

export function priceStats(rows: Quote[], today: string) {
  const latest = new Map<string, Quote>();
  for (const row of rows) {
    const key = row.rival.toLowerCase();
    if (!latest.has(key) || latest.get(key)!.date < row.date) latest.set(key, row);
  }
  const current = [...latest.values()]
    .filter((q) => q.date >= shift(today, -6) && q.date <= today)
    .sort((a, b) => a.price - b.price);
  const n = current.length;
  const median = n
    ? (current[Math.floor(n / 2)]!.price + current[Math.floor((n - 1) / 2)]!.price) / 2
    : null;
  return { current, median, min: current[0]?.price ?? null };
}

export const csvHeader = 'Дата;Конкурент;Моя цена;Цена конкурента';
export function readPriceFile(text: string, today: string): Quote[] {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  if (header !== csvHeader || !lines.length || lines.length > 200)
    throw Error('Используйте шаблон CSV и добавьте от 1 до 200 строк.');
  const keys = new Set<string>();
  const parse = (s?: string) =>
    s && /^\d+([.,]\d{1,2})?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
  return lines.map((line, i) => {
    const parts = line.split(';').map((v) => v.trim());
    const [date, rival, a, b] = parts;
    const result = priceSchema.safeParse({ date, rival, own: parse(a), price: parse(b) });
    if (
      parts.length !== 4 ||
      !result.success ||
      result.data.date > today ||
      result.data.date < '1900-01-01'
    )
      throw Error('Строка ' + (i + 2) + '. Проверьте дату, название и обе цены.');
    const key = result.data.date + result.data.rival.toLowerCase();
    if (keys.has(key)) throw Error('Строка ' + (i + 2) + '. Повтор конкурента за ту же дату.');
    keys.add(key);
    return result.data;
  });
}

export function loadDemo<T>(key: string, initial: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : initial;
  } catch {
    return initial;
  }
}
