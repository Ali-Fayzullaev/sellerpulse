'use client';

import type { DashboardResponse } from '@sellerpulse/shared';
import { useState } from 'react';
import { Sparkles, Download } from 'lucide-react';
import { formatRub, formatRubExact, formatInt } from '@/lib/format';
import { ranking } from '@/lib/planning';
import { profitSummary, productKey, inventoryRows, percent, type Expenses } from '@/lib/report';
import { saveReport } from '@/lib/excel';
import { authFetch, type Query } from '@/lib/api';
import { ProductPhoto } from './product-photo';
import { Card, EmptyState } from './ui';
import { Notice } from './auth-card';

type Report = { d: DashboardResponse };
export type Inputs = Record<'unit' | 'other' | 'rate', string> & { units: Record<string, string> };
export const blank: Inputs = { unit: '', other: '', rate: '', units: {} };
export function parseInputs(v: Inputs): Expenses | null {
  const costs = { unit: Number(v.unit), other: Number(v.other), rate: Number(v.rate) };
  if (
    ![v.unit, v.other, v.rate, ...Object.values(v.units)].some(Boolean) ||
    Object.values(v.units).some(
      (x) => !Number.isFinite(Number(x)) || Number(x) < 0 || Number(x) > 1e10,
    ) ||
    Object.values(costs).some((x) => !Number.isFinite(x) || x < 0 || x > 1e10) ||
    costs.rate > 100
  )
    return null;
  return {
    ...costs,
    units: Object.fromEntries(
      Object.entries(v.units)
        .filter(([, x]) => x !== '')
        .map(([k, x]) => [k, Number(x)]),
    ),
  };
}

export function ExportButton({
  d,
  costs,
  demo,
}: Report & { costs: Expenses | null; demo: boolean }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  async function download() {
    setBusy(true);
    setError(false);
    try {
      await saveReport(d, costs, demo);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button className="btn primary" onClick={() => void download()} disabled={busy}>
        <Download size={17} />
        {busy ? 'Экспорт…' : 'Excel'}
      </button>
      {error && <Notice kind="error">Не удалось сохранить отчёт. Повторите загрузку.</Notice>}
    </>
  );
}

export function Profit({
  d,
  inputs,
  onChange,
}: Report & { inputs: Inputs; onChange: (v: Inputs) => void }) {
  const costs = parseInputs(inputs);
  const [selected, setSelected] = useState('');
  const sku = selected || (d.productSales[0] ? productKey(d.productSales[0]) : '');
  const [limit, setLimit] = useState(10);
  const ranked = costs ? ranking(d, costs) : [];
  const result = costs ? profitSummary(d, costs) : null;
  return (
    <>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Расходы за период">
          <p className="mb-5 text-sm text-zinc-500">
            Укажите среднюю себестоимость одной проданной единицы и расходы для выбранных магазинов.
            Пустые поля считаем нулевыми.
          </p>
          {(
            [
              ['unit', 'Себестоимость единицы, ₽'],
              ['rate', 'Комиссия от выручки, %'],
              ['other', 'Логистика, реклама и прочие расходы, ₽'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="mb-4 flex flex-col text-sm">
              {label}
              <input
                className="field"
                type="number"
                inputMode="decimal"
                step="any"
                min={0}
                max={key === 'rate' ? 100 : 1e10}
                placeholder="0"
                value={inputs[key]}
                onChange={(e) => onChange({ ...inputs, [key]: e.target.value })}
              />
            </label>
          ))}
          {sku && (
            <details className="mb-4 rounded-xl bg-[var(--canvas)] p-3 text-sm">
              <summary className="cursor-pointer font-bold">
                Себестоимость по артикулам ({Object.values(inputs.units).filter(Boolean).length})
              </summary>
              <label className="mt-3 flex flex-col">
                Артикул
                <select className="field" value={sku} onChange={(e) => setSelected(e.target.value)}>
                  {d.productSales.map((p) => (
                    <option key={productKey(p)} value={productKey(p)}>
                      {p.article || p.externalId} · {p.title} ·{' '}
                      {d.stores.find((s) => s.id === p.shopId)?.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mt-3 flex flex-col">
                Своя себестоимость, ₽
                <input
                  type="number"
                  inputMode="decimal"
                  step=".01"
                  min="0"
                  max="10000000000"
                  className="field"
                  placeholder={inputs.unit || '0'}
                  value={inputs.units[sku] ?? ''}
                  onChange={(e) =>
                    onChange({ ...inputs, units: { ...inputs.units, [sku]: e.target.value } })
                  }
                />
              </label>
              <p className="hint mt-2">Оставьте поле пустым для расчёта по общей ставке.</p>
            </details>
          )}
          <button onClick={() => onChange(blank)} className="btn outline-btn">
            Сбросить
          </button>
        </Card>
        <Card title="Оценка прибыли">
          <div aria-live="polite">
            <strong className="text-3xl font-extrabold tracking-tight">
              {result ? formatRubExact(result.profit) : '—'}
            </strong>
            <dl className="mt-4">
              {[
                ['Выручка', formatRubExact(d.totals.revenue)],
                ['Выкуплено, шт.', formatInt(d.totals.sales)],
                ['Расходы', result ? formatRubExact(result.expenses) : '—'],
                ['Маржа', percent(result?.margin ?? null)],
                ['Рентабельность затрат', percent(result?.roi ?? null)],
              ].map(([name, value]) => (
                <div key={name} className="report-line">
                  <dt>{name}</dt>
                  <dd className="font-bold">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-sm text-zinc-500">
              {result
                ? 'Маржа показывает долю прибыли в выручке, рентабельность — отношение прибыли к расходам.'
                : 'Введите расходы. Комиссия от 0 до 100%, суммы от 0 до 10 млрд ₽.'}
            </p>
            <p className="mt-3 text-xs text-zinc-500">
              Учитываются только введённые расходы. Расчёт действует до смены периода или магазина и
              попадёт в Excel.
            </p>
          </div>
        </Card>
      </div>
      <Card title="Рейтинг товаров по прибыли">
        <p className="hint">
          Для товаров без отдельной себестоимости действует общая ставка. Общие расходы распределены
          по числу выкупленных единиц. Комиссия рассчитана от выручки каждого товара.
        </p>
        {!costs ? (
          <EmptyState>Заполните расходы выше, чтобы увидеть рейтинг.</EmptyState>
        ) : !ranked.length ? (
          <EmptyState>Нет выкупов за период</EmptyState>
        ) : (
          <>
            <ol>
              {ranked.slice(0, limit).map((p, i) => (
                <li key={p.shopId + ':' + p.externalId} className="rank-row">
                  <span>{i + 1}</span>
                  <ProductPhoto {...p} />
                  <div className="min-w-0 flex-1">
                    <b>{p.title}</b>
                    <small>
                      {d.stores.find((s) => s.id === p.shopId)?.name} · {p.article || p.externalId}{' '}
                      · {formatInt(p.sales)} шт. · Себестоимость {formatRubExact(p.unit)}/шт.
                    </small>
                  </div>
                  <div className="text-right">
                    <strong
                      className={
                        p.profit < 0
                          ? 'text-rose-600 dark:text-rose-300'
                          : 'text-emerald-700 dark:text-emerald-300'
                      }
                    >
                      {formatRubExact(p.profit)}
                    </strong>
                    <small>Маржа {percent(p.margin)}</small>
                  </div>
                </li>
              ))}
            </ol>
            {ranked.length > limit && (
              <button className="btn outline-btn" onClick={() => setLimit(limit + 20)}>
                Показать ещё
              </button>
            )}
          </>
        )}
      </Card>
    </>
  );
}

export function Comparison({ d }: Report) {
  return (
    <Card title="Сравнение магазинов">
      {d.stores.length < 2 && (
        <p className="mb-4 text-sm text-zinc-500">
          Для сравнения подключите второй магазин и выберите «Все магазины».
        </p>
      )}
      {d.stores.map((s) => (
        <div className="store-row" key={s.id}>
          <strong>
            {s.name}
            <small>{s.marketplace}</small>
          </strong>
          <span>
            {formatRub(s.revenue)}
            <small>Выручка</small>
          </span>
          <span>
            {formatInt(s.orders)}
            <small>Заказы</small>
          </span>
          <span>
            {formatInt(s.sales)}
            <small>Выкупы</small>
          </span>
          <span>
            {d.totals.revenue ? percent(s.revenue / d.totals.revenue) : '—'}
            <small>Доля выручки</small>
          </span>
          <div style={{ width: percentWidth(s.revenue, d.totals.revenue) }} />
        </div>
      ))}
    </Card>
  );
}
function percentWidth(n: number, total: number) {
  return (total ? (n / total) * 100 : 0) + '%';
}

export function Inventory({ d }: Report) {
  const [search, setSearch] = useState('');
  const rows = inventoryRows(d).filter((p) =>
    (p.title + ' ' + p.article).toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <Card
      title="Когда закончится запас"
      action={
        <input
          type="search"
          className="field max-w-64"
          aria-label="Поиск по остаткам"
          placeholder="Название или артикул"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      }
    >
      <p className="mb-5 text-sm leading-relaxed text-zinc-500">
        Остаток на {d.asOf} делим на среднее число выкупов за последние 30 дней. Неполная история
        может завысить срок. Период отчёта на прогноз не влияет.
      </p>
      {!rows.length && (
        <EmptyState>{search ? 'Товары не найдены' : 'Пока нет данных об остатках'}</EmptyState>
      )}
      {rows.map((p) => (
        <div key={p.shopId + ':' + p.externalId} className="inventory-row">
          <div className="flex min-w-0 items-center gap-3">
            <ProductPhoto {...p} />
            <div className="min-w-0">
              <strong>{p.title}</strong>
              <small>
                {p.article} · {p.shop}
              </small>
            </div>
          </div>
          <span>
            {p.quantity} шт.<small>На складе</small>
          </span>
          <span>
            {p.sold30} шт.<small>За 30 дней</small>
          </span>
          <span
            className={p.left !== null && p.left <= 7 ? 'text-orange-700 dark:text-orange-300' : ''}
          >
            {p.left === null ? 'Нет выкупов' : p.left === 0 ? 'Закончился' : p.left + ' дн.'}
            <small>{p.left ? 'до ' + p.until : 'Запас'}</small>
          </span>
        </div>
      ))}
    </Card>
  );
}

export function Insights({ d, query, demo }: Report & { query: Query; demo: boolean }) {
  const [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function run() {
    if (demo) {
      const change = d.totals.revenue - d.previous.revenue;
      const urgent = inventoryRows(d).filter((p) => p.left !== null && p.left <= 7);
      setText(
        'Пример разбора. Изменение выручки за период составило ' +
          formatRub(change) +
          '. ' +
          (urgent.length
            ? 'Сначала проверьте поставки по позиции «' +
              urgent[0]?.title +
              '». Запаса хватит максимум на неделю.'
            : 'Проверьте долю лидеров продаж в выручке магазина.'),
      );
      return;
    }
    setBusy(true);
    setError('');
    const res = await authFetch<{ text: string }>('/dashboard/insights', { method: 'POST', query });
    if (res.ok && res.data) setText(res.data.text);
    else setError(res.message);
    setBusy(false);
  }
  return (
    <section className="insights">
      <div className="flex flex-wrap items-center gap-4">
        <Sparkles size={24} />
        <div className="min-w-44 flex-1">
          <h2 className="font-extrabold">ИИ-аналитик</h2>
          <p className="text-sm text-zinc-500">Динамика продаж и приоритеты поставок</p>
        </div>
        <button className="btn outline-btn" onClick={() => void run()} disabled={busy}>
          {busy ? 'Анализируем…' : text ? 'Обновить разбор' : 'Получить разбор'}
        </button>
      </div>
      {text && (
        <p role="status" className="mt-4 text-sm leading-relaxed whitespace-pre-line">
          {text}
        </p>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}
