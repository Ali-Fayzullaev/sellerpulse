'use client';
import { useState } from 'react';
import { Upload, Trash2, Plus, Download } from 'lucide-react';
import type { DashboardResponse, PriceProduct, Observation, Quote } from '@sellerpulse/shared';
import { useApi } from '@/lib/use-api';
import { authFetch } from '@/lib/api';
import { priceStats, readPriceFile, csvHeader, loadDemo } from '@/lib/planning';
import { formatRubExact } from '@/lib/format';
import { shift, percent } from '@/lib/report';
import { ProductPhoto } from './product-photo';
import { Card, EmptyState, Skeleton } from './ui';
import { Notice } from './auth-card';

const rub = formatRubExact;
const gap = (n: number) => (n > 0 ? '+' : '') + rub(n);
export function Prices({
  d,
  shopId,
  demo,
}: {
  d: DashboardResponse;
  shopId: string;
  demo: boolean;
}) {
  const catalog = useApi<PriceProduct[]>(demo ? null : '/price-products', { shopId });
  const items = demo
    ? d.inventory.map((p) => ({ ...p, id: p.shopId + ':' + p.externalId }))
    : catalog.data;
  const [id, select] = useState('');
  if (catalog.error) return <Notice kind="error">{catalog.error}</Notice>;
  if (!items) return <Skeleton />;
  const item = items.find((p) => p.id === id) ?? items[0];
  if (!item) return <EmptyState>После синхронизации здесь появятся товары.</EmptyState>;
  const sale = d.productSales.find(
    (x) => x.shopId === item.shopId && x.externalId === item.externalId,
  );
  const avg = sale ? Math.round((sale.revenue / sale.sales) * 100) / 100 : null;
  return (
    <>
      <Card>
        <div className="flex items-center gap-3">
          <ProductPhoto {...item} />
          <label className="min-w-0 flex-1 text-sm font-bold">
            Товар для сравнения
            <select
              className="field mt-1 truncate"
              value={item.id}
              onChange={(e) => select(e.target.value)}
            >
              {items.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} · {p.article || p.externalId} ·{' '}
                  {d.stores.find((s) => s.id === p.shopId)?.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="hint mt-3">
          {avg !== null ? 'Средняя цена выкупа за период — ' + rub(avg) + '. ' : ''}Сверяйте
          одинаковую комплектацию, регион и условия скидок. Цены вводятся вручную или из CSV.
        </p>
      </Card>
      <Observations key={item.id} productId={item.id} demo={demo} today={d.asOf} avg={avg} />
    </>
  );
}

function Observations({
  productId,
  demo,
  today,
  avg,
}: {
  productId: string;
  demo: boolean;
  today: string;
  avg: number | null;
}) {
  const remote = useApi<Observation[]>(demo ? null : '/prices/' + productId);
  const storeKey = 'sp:demo:prices:' + productId;
  const [sample, setSample] = useState<Observation[]>(() =>
    demo
      ? loadDemo(
          storeKey,
          ['Линия', 'Форма', 'Маяк', 'Линия'].map((rival, i) => ({
            id: String(i),
            date: shift(today, -i),
            rival,
            own: avg ?? 1000,
            price: Math.round((avg ?? 1000) * [0.94, 1.07, 0.96, 0.91][i]!),
          })),
        )
      : [],
  );
  const [error, setError] = useState(''),
    [info, setInfo] = useState(''),
    [busy, setBusy] = useState(false);
  const [batch, setBatch] = useState<Quote[]>([]);
  const [removeId, setRemoveId] = useState('');
  const rows = demo ? sample : remote.data;
  if (remote.error) return <Notice kind="error">{remote.error}</Notice>;
  if (!rows) return <Skeleton />;
  const { current, min, median } = priceStats(rows, today);
  const recent = rows[0];
  const own = recent?.own;
  async function update(add: Quote[], remove?: string) {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      if (demo) {
        const next = [
          ...add.map((r) => ({ ...r, id: crypto.randomUUID() })),
          ...sample.filter(
            (r) => r.id !== remove && !add.some((q) => q.date === r.date && q.rival === r.rival),
          ),
        ].sort((a, b) => b.date.localeCompare(a.date));
        localStorage.setItem(storeKey, JSON.stringify(next));
        setSample(next);
      } else {
        const res = await authFetch(
          remove ? '/prices/' + remove : '/prices',
          remove ? { method: 'DELETE' } : { method: 'POST', body: { productId, rows: add } },
        );
        if (!res.ok) {
          setError(res.message);
          return;
        }
        remote.reload();
      }
      setInfo(remove ? 'Запись удалена' : 'Записей сохранено — ' + add.length);
      setRemoveId('');
      setBatch([]);
    } catch {
      setError('Не удалось сохранить изменения.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {recent && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Card className="price-stat">
            Моя цена <strong>{rub(recent.own)}</strong>
            <small>
              {recent.rival} · {recent.date.split('-').reverse().join('.')}
            </small>
          </Card>
          <Card className="price-stat">
            Минимум <strong>{min === null ? '—' : rub(min)}</strong>
            <small>{current[0]?.rival ?? 'Нет свежих цен'}</small>
          </Card>
          <Card className="price-stat">
            Медиана <strong>{median === null ? '—' : rub(median)}</strong>
            <small>
              {median && own && recent.date >= shift(today, -6)
                ? 'К медиане ' + gap(own - median) + ' · ' + percent(own / median - 1)
                : 'Нет свежих цен'}
            </small>
          </Card>
        </div>
      )}
      <Card title="Добавить цены">
        <form
          className="tool-form"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const rival = String(form.get('rival')).trim();
            if (!rival) {
              setError('Введите название конкурента.');
              return;
            }
            void update([
              {
                date: String(form.get('date')),
                rival,
                own: Number(form.get('own')),
                price: Number(form.get('price')),
              },
            ]);
          }}
        >
          <label>
            Дата
            <input
              name="date"
              className="field"
              type="date"
              defaultValue={today}
              min="1900-01-01"
              max={today}
              required
            />
          </label>
          <label>
            Конкурент
            <input
              className="field"
              name="rival"
              placeholder="Магазин"
              required
              maxLength={80}
              pattern="[^;]+"
            />
          </label>
          <label>
            Моя цена, ₽
            <input
              className="field"
              name="own"
              required
              type="number"
              step=".01"
              min=".01"
              max="1000000000"
              defaultValue={own ?? avg ?? ''}
            />
          </label>
          <label>
            Цена конкурента, ₽
            <input
              className="field"
              name="price"
              required
              type="number"
              step=".01"
              min=".01"
              max="1000000000"
            />
          </label>
          <button className="btn primary" disabled={busy || !!batch.length}>
            <Plus size={16} />
            Добавить
          </button>
        </form>
        <p className="hint mt-3">
          Повторная запись за ту же дату для того же конкурента заменит старую.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="btn outline-btn relative cursor-pointer focus-within:ring-2">
            <Upload size={16} />
            Загрузить CSV
            <input
              type="file"
              aria-label="Загрузить CSV"
              accept=".csv,text/csv"
              className="sr-only"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setError('');
                setInfo('');
                setBatch([]);
                try {
                  if (file.size > 100000) throw Error('Размер файла должен быть до 100 КБ.');
                  setBatch(readPriceFile(await file.text(), today));
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Ошибка чтения CSV');
                }
              }}
            />
          </label>
          <a
            className="btn outline-btn"
            download="SellerPulse-prices.csv"
            href={
              'data:text/csv;charset=utf-8,' +
              encodeURIComponent('\uFEFF' + csvHeader + '\r\n' + today + ';Пример;1490;1390\r\n')
            }
          >
            <Download size={16} />
            Шаблон CSV
          </a>
        </div>
        {batch.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            <p>
              Строк — {batch.length}. Совпадений для замены —{' '}
              {
                batch.filter((q) => rows.some((r) => r.rival === q.rival && r.date === q.date))
                  .length
              }
              .
            </p>
            <button disabled={busy} className="btn primary" onClick={() => void update(batch)}>
              Импортировать
            </button>
            <button disabled={busy} className="btn outline-btn" onClick={() => setBatch([])}>
              Отмена
            </button>
          </div>
        )}
        {info && (
          <p role="status" className="hint mt-3">
            {info}
          </p>
        )}
        {error && <Notice kind="error">{error}</Notice>}
      </Card>
      <Card title="История цен">
        <p className="hint">
          Минимум и медиана учитывают последнюю цену каждого конкурента за 7 дней. Разница в строке
          — ваша цена минус цена конкурента на дату наблюдения.
        </p>
        {!rows.length && <EmptyState>Внесите первую пару цен для сравнения.</EmptyState>}
        {rows.map((r) => (
          <div key={r.id} className="quote-row">
            <div>
              <b>{r.rival}</b>
              <small>
                {r.date.split('-').reverse().join('.')}
                {r.date < shift(today, -6) ? ' · устарело' : ''}
              </small>
            </div>
            <div>
              {rub(r.own)}
              <small>Моя цена</small>
            </div>
            <div>
              {rub(r.price)}
              <small>Конкурент</small>
            </div>
            <div className="font-bold">
              {gap(r.own - r.price)}
              <small>{percent(r.own / r.price - 1)}</small>
            </div>
            {removeId === r.id ? (
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={busy}
                  onClick={() => void update([], r.id)}
                  className="text-rose-600 dark:text-rose-300"
                >
                  Удалить
                </button>
                <button onClick={() => setRemoveId('')}>Отмена</button>
              </div>
            ) : (
              <button
                disabled={busy}
                className="p-3"
                aria-label={'Удалить запись ' + r.rival}
                onClick={() => setRemoveId(r.id)}
              >
                <Trash2 size={17} />
              </button>
            )}
          </div>
        ))}
      </Card>
    </>
  );
}
