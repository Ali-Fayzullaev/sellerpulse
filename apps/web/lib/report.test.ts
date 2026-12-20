import { expect, it } from 'vitest';
import { demoReport } from './demo-report';
import { finance, forecast, growth, shift } from './report';

it('distinguishes margin from return on costs and handles zero', () => {
  expect(
    finance({ revenue: 10000, sales: 5, orders: 9 }, { unit: 500, rate: 20, other: 500 }),
  ).toEqual({ expenses: 5000, profit: 5000, margin: 0.5, roi: 1 });
  expect(finance({ revenue: 0, sales: 0, orders: 0 }, { unit: 0, rate: 0, other: 0 })).toEqual({
    expenses: 0,
    profit: 0,
    margin: null,
    roi: null,
  });
  expect(growth(120, 100)).toBe(0.2);
  expect(growth(2, 0)).toBeNull();
});
it('reconciles stores, calendar days, inventory and comparison', () => {
  const end = '2024-03-02';
  const d = demoReport('', 7, { from: '2024-02-28', to: end }, end);
  expect(d.days).toHaveLength(4);
  expect(d.days[1]?.date).toBe('2024-02-29');
  expect(d.stores.reduce((s, r) => s + r.revenue, 0)).toBe(d.totals.revenue);
  expect(d.previous).toEqual(demoReport('', 4, null, shift(end, -4)).totals);
  const item = d.inventory[0]!;
  expect(forecast({ ...item, quantity: 3, sold30: 20 })).toBe(5);
  expect(forecast({ ...item, quantity: 1, sold30: 0 })).toBeNull();
  expect(forecast({ ...item, quantity: 0, sold30: 0 })).toBe(0);
});
