'use client';

import { SalesPlan } from './sales-plan';
import { Prices } from './prices';
import { calendarLength } from '@sellerpulse/shared';
import {
  Comparison,
  Inventory,
  Profit,
  Insights,
  ExportButton,
  blank,
  parseInputs,
} from './report-tools';
import { ProductPhoto } from './product-photo';
import { demoReport, demoShops } from '@/lib/demo-report';
import { growth, percent, type Range } from '@/lib/report';
import { CalendarDays } from 'lucide-react';
import { Skeleton } from './ui';
import type { DashboardResponse, ShopResponse } from '@sellerpulse/shared';
import {
  ChartColumn,
  Table2,
  Wallet,
  ShoppingBag,
  PackageCheck,
  type LucideIcon,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BarChart } from '@/components/bar-chart';
import { Notice } from '@/components/auth-card';
import { Card, EmptyState, PageHeader, PeriodPicker, selectClass } from '@/components/ui';
import { formatCompact } from '@/lib/chart';
import { formatDay, formatInt, formatRub, formatRubExact } from '@/lib/format';
import { useApi } from '@/lib/use-api';

type Period = '7' | '30';

const sections = ['Обзор', 'Прибыль', 'Остатки', 'Сравнение', 'План', 'Цены'] as const;

export function Report({ demo = false }: { demo?: boolean }) {
  const [asOf, setAsOf] = useState('');
  useEffect(
    () =>
      setAsOf(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(new Date())),
    [],
  );
  const [section, setSection] = useState<(typeof sections)[number]>('Обзор');
  const planning = section === 'План';
  const [inputs, setInputs] = useState(blank);
  const [range, setRange] = useState<Range | null>(null);
  const [calendar, setCalendar] = useState(false);
  const [invalid, setInvalid] = useState(false);
  function reset() {
    setInputs(blank);
    setCalendar(false);
    setInvalid(false);
  }
  const [period, setPeriod] = useState<Period>('7');
  const [shopId, setShopId] = useState('');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const shops = useApi<ShopResponse[]>(demo ? null : '/shops');
  const query = range ? { ...range, shopId } : { period, shopId };
  const dash = useApi<DashboardResponse>(demo ? null : '/dashboard', query);
  const list = demo ? demoShops : shops.data;
  const noShops = list?.length === 0;
  const d = demo ? (asOf ? demoReport(shopId, Number(period), range, asOf) : null) : dash.data;
  const pending =
    !demo &&
    shops.data?.some(
      (s) => s.sync.length === 0 || s.sync.some((t) => !t.lastSuccessAt && t.status !== 'ERROR'),
    );
  const { reload: reloadDash } = dash,
    { reload: reloadShops } = shops;
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => {
      reloadDash();
      reloadShops();
    }, 15000);
    return () => clearInterval(timer);
  }, [pending, reloadDash, reloadShops]);
  const bars = (pick: (day: DashboardResponse['days'][number]) => number) =>
    d?.days.map((day) => ({ key: day.date, label: formatDay(day.date), value: pick(day) })) ?? [];

  return (
    <>
      <PageHeader title={demo ? 'Демо-кабинет' : 'Панель'}>
        {!noShops && (
          <>
            {!planning && (
              <>
                <PeriodPicker
                  value={range ? null : period}
                  onChange={(p) => {
                    reset();
                    setRange(null);
                    setPeriod(p);
                  }}
                />
                <button
                  className="btn outline-btn"
                  aria-expanded={calendar}
                  onClick={() => setCalendar(!calendar)}
                >
                  <CalendarDays size={17} />
                  {range ? 'Изменить даты' : 'Даты'}
                </button>
              </>
            )}
            <label className="flex min-w-0 max-w-full flex-col gap-1 text-sm">
              <span className="sr-only">Магазин</span>
              <select
                aria-label="Магазин"
                className={selectClass}
                value={shopId}
                onChange={(e) => {
                  reset();
                  setShopId(e.target.value);
                }}
              >
                <option value="">Все магазины</option>
                {list?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            {d && !planning && section !== 'Цены' && (
              <ExportButton d={d} demo={demo} costs={parseInputs(inputs)} />
            )}
          </>
        )}
      </PageHeader>

      {calendar && !planning && (
        <form
          className="panel mb-5 flex flex-wrap items-end gap-4 p-4 text-sm"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const from = String(data.get('from')),
              to = String(data.get('to'));
            const n = calendarLength(from, to);
            if (n < 1 || n > 366) {
              setInvalid(true);
              return;
            }
            reset();
            setRange({ from, to });
          }}
        >
          <label>
            С даты
            <input
              className="field"
              type="date"
              required
              name="from"
              min="1900-01-01"
              max={d?.asOf}
              defaultValue={d?.days[0]?.date}
            />
          </label>
          <label>
            По дату
            <input
              className="field"
              type="date"
              required
              name="to"
              min="1900-01-01"
              max={d?.asOf}
              defaultValue={d?.days.at(-1)?.date}
            />
          </label>
          <button className="btn primary">Применить</button>
          {invalid && <Notice kind="error">Выберите от 1 до 366 дней</Notice>}
        </form>
      )}
      {!d && !noShops && !dash.error && !shops.error && <Skeleton />}
      {shops.error && <Notice kind="error">{shops.error}</Notice>}
      {pending && (
        <div className="mb-5">
          <Notice kind="info">
            Загружаем первые данные. Панель обновится автоматически.{' '}
            <Link className="underline" href="/shops">
              Ход синхронизации
            </Link>
          </Notice>
        </div>
      )}
      {noShops && (
        <section className="panel flex flex-col items-center px-5 py-12 text-center">
          <Image src="/parcel.webp" width={160} height={160} alt="" />
          <h2 className="mt-5 text-2xl font-extrabold">Пока нет магазинов</h2>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-zinc-500">
            Начните с трёх шагов. Подключите Wildberries или Ozon, проверьте первую синхронизацию и
            выберите события для уведомлений.
          </p>
          <Link className="btn primary mt-6" href="/shops">
            1. Подключить магазин
          </Link>
          <Link className="underline mt-4 text-sm" href="/shops">
            2. Проверить синхронизацию
          </Link>
          <Link className="underline mt-4 text-sm" href="/settings">
            3. Настроить Telegram
          </Link>
        </section>
      )}
      {dash.error && <Notice kind="error">{dash.error}</Notice>}

      {d && !noShops && (
        <div className="flex flex-col gap-6" aria-busy={!demo && dash.loading}>
          <div className="report-nav" role="group" aria-label="Разделы отчёта">
            {sections.map((s) => (
              <button
                key={s}
                aria-pressed={s === section}
                onClick={() => {
                  setSection(s);
                  setCalendar(false);
                }}
              >
                {s}
              </button>
            ))}
            {!planning && (
              <small>
                {d.days[0]?.date.split('-').reverse().join('.')} —{' '}
                {d.days.at(-1)?.date.split('-').reverse().join('.')}
              </small>
            )}
          </div>
          {planning ? (
            <SalesPlan key={shopId + d.asOf} asOf={d.asOf} demo={demo} shopId={shopId} />
          ) : section === 'Цены' ? (
            <Prices key={shopId} d={d} shopId={shopId} demo={demo} />
          ) : section === 'Сравнение' ? (
            <Comparison d={d} />
          ) : section === 'Остатки' ? (
            <Inventory d={d} />
          ) : section === 'Прибыль' ? (
            <Profit d={d} inputs={inputs} onChange={setInputs} />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">
                <Stat
                  field="revenue"
                  d={d}
                  icon={Wallet}
                  label="Выручка"
                  value={formatRub(d.totals.revenue)}
                  hint="сумма выкупов"
                />
                <Stat
                  field="sales"
                  d={d}
                  icon={PackageCheck}
                  label="Продажи"
                  value={formatInt(d.totals.sales)}
                  hint="выкуплено, шт."
                />
                <Stat
                  field="orders"
                  d={d}
                  icon={ShoppingBag}
                  label="Заказы"
                  value={formatInt(d.totals.orders)}
                  hint="заказано, шт."
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-extrabold tracking-tight">Динамика</h2>
                <div>
                  <button
                    type="button"
                    onClick={() => setView(view === 'chart' ? 'table' : 'chart')}
                    className="btn outline-btn"
                  >
                    {view === 'chart' ? <Table2 size={17} /> : <ChartColumn size={17} />}
                    {view === 'chart' ? 'Показать таблицей' : 'Показать графиком'}
                  </button>
                </div>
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
                    <BarChart
                      variant="alt"
                      name="Продажи"
                      data={bars((day) => day.sales)}
                      format={formatInt}
                    />
                  </Card>
                </div>
              ) : (
                <Card title="По дням">
                  <DaysTable days={d.days} />
                </Card>
              )}

              <Insights key={JSON.stringify(query)} query={query} d={d} demo={demo} />
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <Card title="Топ товаров по выручке">
                  {d.topProducts.length === 0 ? (
                    <EmptyState>Продаж за период нет</EmptyState>
                  ) : (
                    <ol className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
                      {d.topProducts.map((p) => (
                        <li
                          key={`${p.shopId}:${p.externalId}`}
                          className="flex items-center gap-3 py-2.5"
                        >
                          <ProductPhoto {...p} />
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
            </>
          )}
          <p className="text-xs text-zinc-500">
            Дни считаются по часовому поясу {d.timezone}. Продажа засчитывается в день выкупа.
            {section === 'Обзор' && ' Проценты сравнивают с предыдущим периодом той же длины.'}{' '}
            Неполная синхронизация влияет на расчёты.
          </p>
        </div>
      )}
    </>
  );
}

function Stat({
  d,
  field,
  label,
  value,
  hint,
  icon: Icon,
}: {
  d: DashboardResponse;
  field: keyof DashboardResponse['totals'];
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
}) {
  const delta = growth(d.totals[field], d.previous[field]);
  const values = d.days.map((x) => x[field]);
  const lo = Math.min(...values),
    span = Math.max(...values) - lo;
  const points = values
    .map((v, i) =>
      [(i * 86) / (values.length - 1), span ? 26 - (23 * (v - lo)) / span : 14].join(','),
    )
    .join(' ');
  return (
    <Card className="metric">
      <div className="flex items-center gap-2 text-sm font-bold">
        <span>
          <Icon size={19} />
        </span>
        {label}
      </div>
      <strong className="mt-3 block text-2xl font-extrabold tracking-tight tabular-nums md:text-3xl">
        {value}
      </strong>
      <div className="mt-1 text-xs text-zinc-500">{hint}</div>
      <div className="mt-3 flex items-center justify-between gap-1">
        <b
          className={
            delta !== null && delta < 0
              ? 'text-rose-600 dark:text-rose-300'
              : delta
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-zinc-500'
          }
          title={
            'Прошлый период · ' +
            (field === 'revenue' ? formatRub(d.previous[field]) : formatInt(d.previous[field]))
          }
        >
          {delta === null ? 'Нет базы' : (delta > 0 ? '+' : '') + percent(delta)}
        </b>
        {values.length > 1 && (
          <svg className="spark" viewBox="0 0 86 30" aria-hidden>
            <polyline
              points={points}
              stroke="currentColor"
              fill="none"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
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
              <td className="py-2 pr-4">{day.date}</td>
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
