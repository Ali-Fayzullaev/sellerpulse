import { expect, it } from 'vitest';
import { monthlyPlan, priceStats, ranking, readPriceFile, csvHeader } from './planning';
import { demoReport } from './demo-report';
import { finance, profitSummary, productKey } from './report';
it('uses four complete weekdays, includes today only in the goal, and handles leap days', () => {
  const d = demoReport('', 31, null, '2024-02-29');
  const days = d.days.map((x, i) => ({ ...x, revenue: i === 30 ? 10000 : 100, sales: 1 }));
  const p = monthlyPlan(days, d.asOf);
  expect(p.total).toEqual({ sales: 30, revenue: 3000 });
  expect(p.actual).toEqual({ sales: 29, revenue: 12800 });
  expect(p.remaining).toBe(1);
  expect(p.next[0]?.date).toBe('2024-03-01');
  expect(monthlyPlan([], d.asOf).next).toHaveLength(0);
});
it('ranks all products including losses and reconciles expenses to the kopeck', () => {
  const d = demoReport('', 7, null, '2026-03-01'),
    costs = { unit: 900.12, rate: 15.37, other: 901.12 };
  const list = ranking(d, costs);
  expect(list).toHaveLength(12);
  const best = list[0]!;
  const custom = { ...costs, units: { [productKey(best)]: 10000 } };
  const revised = ranking(d, custom);
  expect(revised[0]!.shopId + revised[0]!.externalId).not.toBe(best.shopId + best.externalId);
  expect(revised.reduce((n, p) => n + p.profit, 0)).toBeCloseTo(profitSummary(d, custom).profit, 2);
  expect(list.at(-1)!.profit).toBeLessThan(0);
  expect(list.every((p, i) => !i || list[i - 1]!.profit >= p.profit)).toBe(true);
  expect(list.reduce((n, p) => n + p.profit, 0)).toBeCloseTo(finance(d.totals, costs).profit, 2);
});
it('validates imports and compares only the last fresh observation per competitor', () => {
  const today = '2026-03-10';
  const csv =
    csvHeader +
    '\n2026-03-09;A;200;180,25\n2026-03-08;A;150;110\n2026-03-10;B;150;120.25\n2026-03-03;C;100;90';
  const stats = priceStats(readPriceFile(csv, today), today);
  expect(stats.median).toBe(150.25);
  expect(stats.min).toBe(120.25);
  for (const bad of [
    '2026-03-10;B;150;1',
    '2026-03-11;F;150;1',
    '2026-03-10;F;0;1',
    '2026-03-09;F;12;1.001',
  ])
    expect(() => readPriceFile(csv + '\n' + bad, today)).toThrow();
});
