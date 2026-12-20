'use client';

import type { DashboardResponse, Goal } from '@sellerpulse/shared';
import { useState } from 'react';
import { Target, TrendingUp } from 'lucide-react';
import { useApi } from '@/lib/use-api';
import { authFetch } from '@/lib/api';
import { demoReport } from '@/lib/demo-report';
import { loadDemo, monthlyPlan } from '@/lib/planning';
import { formatInt, formatRub, formatDay } from '@/lib/format';
import { shift, percent } from '@/lib/report';
import { formatCompact } from '@/lib/chart';
import { BarChart } from './bar-chart';
import { Card, Skeleton, EmptyState } from './ui';
import { Notice } from './auth-card';

type Targets = Pick<Goal, 'sales' | 'revenue'>;

export function SalesPlan({ demo, asOf, shopId }: { demo: boolean; asOf: string; shopId: string }) {
  const month = asOf.slice(0, 7);
  const key = 'sp:demo:plan:' + month + ':' + shopId;
  const plan = useApi<Targets>(demo ? null : '/goals', { month, shopId });
  const data = useApi<DashboardResponse>(demo ? null : '/dashboard', {
    from: shift(asOf, -30),
    to: asOf,
    shopId,
  });
  const report = demo ? demoReport(shopId, 31, null, asOf) : data.data;
  const initial = demo
    ? loadDemo(key, { revenue: shopId ? 1200000 : 2400000, sales: shopId ? 980 : 1960 })
    : plan.data;
  if (plan.error || data.error) return <Notice kind="error">{plan.error || data.error}</Notice>;
  if (!initial || !report) return <Skeleton />;
  return (
    <PlanEditor
      initial={initial}
      days={report.days}
      asOf={asOf}
      save={async (targets) => {
        if (demo) localStorage.setItem(key, JSON.stringify(targets));
        else {
          const res = await authFetch('/goals', {
            method: 'POST',
            body: { month, shopId: shopId || undefined, ...targets },
          });
          if (!res.ok) throw Error(res.message);
        }
      }}
    />
  );
}

function PlanEditor({
  initial,
  days,
  asOf,
  save,
}: {
  initial: Targets;
  days: DashboardResponse['days'];
  asOf: string;
  save: (t: Targets) => Promise<void>;
}) {
  const [targets, setTargets] = useState(initial);
  const [editing, setEditing] = useState(!initial.sales && !initial.revenue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<keyof Targets>('revenue');
  const { actual, remaining, total, next, active } = monthlyPlan(days, asOf);
  const month = new Date(asOf).toLocaleDateString('ru-RU', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const format = mode === 'revenue' ? formatRub : formatInt;
  return (
    <>
      <Card
        title={'План на ' + month}
        action={
          !editing && (
            <button className="btn outline-btn" onClick={() => setEditing(true)}>
              <Target size={17} />
              Изменить цель
            </button>
          )
        }
      >
        {editing && (
          <form
            className="tool-form mb-5"
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const values = {
                sales: Number(data.get('sales')),
                revenue: Number(data.get('revenue')),
              };
              setError('');
              setBusy(true);
              try {
                await save(values);
                setTargets(values);
                setEditing(false);
              } catch {
                setError('Не удалось сохранить план. Повторите попытку.');
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Цель по выручке, ₽
              <input
                className="field"
                type="number"
                min="0"
                max="1000000000000"
                name="revenue"
                placeholder="1 000 000"
                defaultValue={targets.revenue || ''}
              />
            </label>
            <label>
              Цель по выкупам, шт.
              <input
                className="field"
                type="number"
                min="0"
                max="1000000000"
                name="sales"
                placeholder="800"
                defaultValue={targets.sales || ''}
              />
            </label>
            <button disabled={busy} className="btn primary">
              Сохранить план
            </button>
            <p className="hint w-full">Оставьте поле пустым, чтобы убрать цель.</p>
          </form>
        )}
        {error && <Notice kind="error">{error}</Notice>}
        <div className="grid gap-4 md:grid-cols-2">
          {(['revenue', 'sales'] as const).map((k) => {
            const revenue = k === 'revenue',
              show = revenue ? formatRub : formatInt;
            const value = actual[k],
              goal = targets[k],
              left = goal - value;
            return (
              <div className="plan-progress" key={k}>
                <div className="flex items-center justify-between gap-2">
                  <b>{revenue ? 'Выручка' : 'Выкупы, шт.'}</b>
                  <span>{goal ? percent(value / goal) : 'Без цели'}</span>
                </div>
                <div className="my-3">
                  <strong>{show(value)}</strong>
                  {goal > 0 && <span className="hint"> из {show(goal)}</span>}
                </div>
                {goal > 0 && (
                  <>
                    <progress
                      aria-label={revenue ? 'План выручки' : 'План выкупов'}
                      max={goal}
                      value={Math.min(goal, value)}
                    />
                    <p className="hint mt-2">
                      {left > 0
                        ? 'Осталось ' +
                          show(left) +
                          ' · нужно ' +
                          show(Math.ceil(left / remaining)) +
                          ' в день'
                        : left === 0
                          ? 'План выполнен'
                          : 'Сверх плана ' + show(-left)}
                    </p>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <p className="hint mt-4">
          С начала месяца по {formatDay(asOf)}. В расчёте темпа учтён сегодняшний день. У каждого
          магазина свой план, общий задаётся отдельно.
        </p>
      </Card>
      <Card
        title="Прогноз на 30 дней"
        action={
          <div className="period-picker">
            <button aria-pressed={mode === 'revenue'} onClick={() => setMode('revenue')}>
              Выручка
            </button>
            <button aria-pressed={mode === 'sales'} onClick={() => setMode('sales')}>
              Выкупы
            </button>
          </div>
        }
      >
        {next.length ? (
          <>
            <div className="forecast-summary">
              <TrendingUp size={22} />
              <strong>
                {format(total[mode])}
                {mode === 'sales' ? ' шт.' : ''}
              </strong>
              <span>
                {formatDay(next[0]!.date)} — {formatDay(next.at(-1)!.date)}
              </span>
            </div>
            <BarChart
              name="Прогноз"
              data={next.map((x) => ({ key: x.date, label: formatDay(x.date), value: x[mode] }))}
              format={(n) =>
                mode === 'sales'
                  ? n.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
                  : formatRub(n)
              }
              formatAxis={formatCompact}
              variant="alt"
            />
            <p className="hint">
              Для каждого дня недели взяли среднее за 4 завершённые недели. Дней с выкупами —{' '}
              {active} из 28. Акции и ограничения запасов не учтены.{' '}
              {active < 14 ? 'Мало дней с продажами, прогноз может быть занижен.' : ''}
            </p>
          </>
        ) : (
          <EmptyState>За 28 завершённых дней нет выкупов для прогноза.</EmptyState>
        )}
      </Card>
    </>
  );
}
