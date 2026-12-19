'use client';

import type { DashboardResponse, ShopResponse } from '@sellerpulse/shared';
import Link from 'next/link';
import { useState } from 'react';
import { BarChart } from '@/components/bar-chart';
import { Notice } from '@/components/auth-card';
import { Card, EmptyState, PageHeader, selectClass } from '@/components/ui';
import { formatCompact } from '@/lib/chart';
import { formatDay, formatInt, formatRub, formatRubExact } from '@/lib/format';
import { useApi } from '@/lib/use-api';

type Period = '7' | '30';

export default function DashboardPage() {
  const [period, setPeriod] = useState<Period>('7');
  const [shopId, setShopId] = useState('');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const shops = useApi<ShopResponse[]>('/shops');
  const dash = useApi<DashboardResponse>('/dashboard', { period, shopId });

  const noShops = shops.data?.length === 0;
  const d = dash.data;
  const bars = (pick: (day: DashboardResponse['days'][number]) => number) =>
    d?.days.map((day) => ({ key: day.date, label: formatDay(day.date), value: pick(day) })) ?? [];

  return (
    <>
      <PageHeader title="Панель">
        <div
          role="group"
          aria-label="Период"
          className="flex rounded-md border border-zinc-300 p-0.5 dark:border-zinc-700"
        >
          {(['7', '30'] as const).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
              className={`rounded px-3 py-1.5 text-sm font-medium ${
                period === p
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              {p} дней
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-sm">
          <span className="sr-only">Магазин</span>
          <select
            className={selectClass}
            value={shopId}
            onChange={(e) => setShopId(e.target.value)}
          >
            <option value="">Все магазины</option>
            {shops.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </PageHeader>

      {noShops && (
        <div className="mb-6">
          <Notice kind="info">
            Пока нет магазинов.{' '}
            <Link className="underline" href="/shops">
              Подключите магазин
            </Link>
            , и данные появятся после первой синхронизации.
          </Notice>
        </div>
      )}
      {dash.error && <Notice kind="error">{dash.error}</Notice>}

      {d && (
        <div className="flex flex-col gap-6" aria-busy={dash.loading}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Stat
              label="Выручка"
              value={formatRub(d.totals.revenue)}
              hint={`за ${d.period} дней`}
            />
            <Stat label="Продажи" value={formatInt(d.totals.sales)} hint="выкупленные заказы" />
            <Stat label="Заказы" value={formatInt(d.totals.orders)} hint="все новые заказы" />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setView(view === 'chart' ? 'table' : 'chart')}
              className="text-sm underline underline-offset-4"
            >
              {view === 'chart' ? 'Показать таблицей' : 'Показать графиком'}
            </button>
          </div>

          {view === 'chart' ? (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <Card title="Выручка по дням">
                <BarChart
                  name="Выручка"
                  data={bars((day) => day.revenue)}
                  format={formatRubExact}
                  formatAxis={formatCompact}
                />
              </Card>
              <Card title="Продажи по дням">
                <BarChart name="Продажи" data={bars((day) => day.sales)} format={formatInt} />
              </Card>
            </div>
          ) : (
            <Card title="По дням">
              <DaysTable days={d.days} />
            </Card>
          )}

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <Card title="Топ товаров по выручке">
              {d.topProducts.length === 0 ? (
                <EmptyState>Продаж за период нет</EmptyState>
              ) : (
                <ol className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
                  {d.topProducts.map((p, i) => (
                    <li
                      key={`${p.shopId}:${p.externalId}`}
                      className="flex items-center gap-3 py-2.5"
                    >
                      <span className="w-5 text-sm text-zinc-500 tabular-nums">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{p.title}</div>
                        <div className="text-xs text-zinc-500">
                          {p.article} · {formatInt(p.sales)} шт.
                        </div>
                      </div>
                      <span className="text-sm font-semibold tabular-nums">
                        {formatRub(p.revenue)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
            <Card title={`Заканчиваются (≤ ${d.lowStockThreshold} шт.)`}>
              {d.lowStock.length === 0 ? (
                <EmptyState>Все товары в достатке</EmptyState>
              ) : (
                <ul className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
                  {d.lowStock.map((p) => (
                    <li
                      key={`${p.shopId}:${p.externalId}`}
                      className="flex items-center gap-3 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{p.title}</div>
                        <div className="text-xs text-zinc-500">{p.article}</div>
                      </div>
                      <StockBadge quantity={p.quantity} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          <p className="text-xs text-zinc-500">
            Дни считаются по часовому поясу {d.timezone}. Продажа засчитывается в день выкупа.
          </p>
        </div>
      )}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card>
      <div className="text-sm text-zinc-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
        {value}
      </div>
      <div className="mt-1 text-xs text-zinc-500">{hint}</div>
    </Card>
  );
}

/** Status shown with words, not only color. */
function StockBadge({ quantity }: { quantity: number }) {
  const out = quantity === 0;
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${
        out
          ? 'bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-200'
          : 'bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
      }`}
    >
      {out ? 'Нет в наличии' : `Осталось ${quantity} шт.`}
    </span>
  );
}

function DaysTable({ days }: { days: DashboardResponse['days'] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-zinc-500">
          <tr>
            <th className="py-2 pr-4 font-medium">День</th>
            <th className="py-2 pr-4 text-right font-medium">Заказы</th>
            <th className="py-2 pr-4 text-right font-medium">Продажи</th>
            <th className="py-2 text-right font-medium">Выручка</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 tabular-nums dark:divide-zinc-800">
          {[...days].reverse().map((day) => (
            <tr key={day.date}>
              <td className="py-2 pr-4">{formatDay(day.date)}</td>
              <td className="py-2 pr-4 text-right">{formatInt(day.orders)}</td>
              <td className="py-2 pr-4 text-right">{formatInt(day.sales)}</td>
              <td className="py-2 text-right">{formatRubExact(day.revenue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
