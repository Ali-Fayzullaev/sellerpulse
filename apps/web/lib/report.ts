import type { DashboardResponse } from '@sellerpulse/shared';

export type Expenses = {
  unit: number;
  rate: number;
  other: number;
  units?: Record<string, number>;
};
export function productKey(p: { shopId: string; externalId: string }) {
  return p.shopId + ':' + p.externalId;
}
export function unitCost(p: { shopId: string; externalId: string }, costs: Expenses) {
  return costs.units?.[productKey(p)] ?? costs.unit;
}
export function profitSummary(d: DashboardResponse, costs: Expenses) {
  const unit = d.totals.sales
    ? d.productSales.reduce((n, p) => n + p.sales * unitCost(p, costs), 0) / d.totals.sales
    : costs.unit;
  return { ...finance(d.totals, { ...costs, unit }), unit };
}
export type Range = { from: string; to: string };
const money = (n: number) => Math.round(n * 100) / 100;
export function finance({ sales, revenue }: DashboardResponse['totals'], costs: Expenses) {
  const expenses = money(sales * costs.unit + (revenue * costs.rate) / 100 + costs.other);
  const profit = money(revenue - expenses);
  return {
    expenses,
    profit,
    margin: revenue ? profit / revenue : null,
    roi: expenses ? profit / expenses : null,
  };
}
export const growth = (current: number, previous: number) =>
  previous ? (current - previous) / previous : null;
export const percent = (value: number | null) =>
  value === null
    ? '—'
    : value.toLocaleString('ru-RU', { style: 'percent', maximumFractionDigits: 1 });
export function forecast({ quantity, sold30 }: DashboardResponse['inventory'][number]) {
  return quantity === 0 ? 0 : sold30 > 0 ? Math.ceil((quantity * 30) / sold30) : null;
}
export function shift(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
}
export function inventoryRows(d: DashboardResponse) {
  return d.inventory
    .map((p) => {
      const left = forecast(p);
      return {
        ...p,
        left,
        until: left === null ? null : shift(d.asOf, left),
        shop: d.stores.find((s) => s.id === p.shopId)?.name,
      };
    })
    .sort((a, b) => (a.left ?? Infinity) - (b.left ?? Infinity));
}
