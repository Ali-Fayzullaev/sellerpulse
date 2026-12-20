'use client';

import {
  ORDER_STATUS_LABELS,
  orderStatusSchema,
  type OrderItem,
  type OrdersResponse,
  type OrderStatus,
  type ShopResponse,
} from '@sellerpulse/shared';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { inputClass, Notice } from '@/components/auth-card';
import { ProductPhoto } from '@/components/product-photo';
import { useSession } from '@/components/session';
import {
  Card,
  EmptyState,
  Skeleton,
  MARKETPLACE_LABELS,
  PageHeader,
  secondaryButtonClass,
  selectClass,
} from '@/components/ui';
import { authFetch } from '@/lib/api';
import { formatDateTime, formatRubExact } from '@/lib/format';
import { useApi } from '@/lib/use-api';

const FILTERS = ['shopId', 'status', 'from', 'to', 'q'] as const;
type Filters = Record<(typeof FILTERS)[number], string>;

export default function OrdersPage() {
  return (
    <Suspense>
      <Orders />
    </Suspense>
  );
}

function Orders() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { session } = useSession();
  const timezone = session.user?.timezone ?? 'Europe/Moscow';
  const shops = useApi<ShopResponse[]>('/shops');

  // A new params object comes only when the URL changes.
  const filters = useMemo(
    () => Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? ''])) as Filters,
    [params],
  );
  const [search, setSearch] = useState(filters.q);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const setFilter = useCallback(
    (patch: Partial<Filters>) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const load = useCallback(
    async (after: string | null) => {
      setLoading(true);
      const res = await authFetch<OrdersResponse>('/orders', {
        query: { ...filters, cursor: after, limit: 50 },
      });
      setLoading(false);
      if (!res.ok || !res.data) {
        setError(res.message);
        return;
      }
      setError('');
      const page = res.data;
      setItems((prev) => (after ? [...prev, ...page.items] : page.items));
      setCursor(page.nextCursor);
    },
    [filters],
  );

  useEffect(() => {
    setSearch(filters.q);
    void load(null);
  }, [filters.q, load]);

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setFilter({ q: search.trim() });
  }

  const hasFilters = FILTERS.some((k) => filters[k]);
  const status = orderStatusSchema.safeParse(filters.status).success ? filters.status : '';

  return (
    <>
      <PageHeader title="Заказы" />
      <Card className="mb-6">
        <div className="filters grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1fr_1.45fr]">
          <label className="flex flex-col gap-1 text-sm">
            Магазин
            <select
              className={selectClass}
              value={filters.shopId}
              onChange={(e) => setFilter({ shopId: e.target.value })}
            >
              <option value="">Все</option>
              {shops.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Статус
            <select
              className={selectClass}
              value={status}
              onChange={(e) => setFilter({ status: e.target.value })}
            >
              <option value="">Любой</option>
              {orderStatusSchema.options.map((s) => (
                <option key={s} value={s}>
                  {ORDER_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            С даты
            <input
              type="date"
              className={inputClass}
              value={filters.from}
              max={filters.to || undefined}
              onChange={(e) => setFilter({ from: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            По дату
            <input
              type="date"
              className={inputClass}
              value={filters.to}
              min={filters.from || undefined}
              onChange={(e) => setFilter({ to: e.target.value })}
            />
          </label>
          <form onSubmit={onSearch} className="flex flex-col gap-1 text-sm" role="search">
            <label htmlFor="order-search">Артикул или ID товара</label>
            <div className="flex min-w-0 gap-2">
              <input
                id="order-search"
                type="search"
                className={inputClass}
                value={search}
                maxLength={100}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button type="submit" className={`${secondaryButtonClass} shrink-0`}>
                Найти
              </button>
            </div>
          </form>
        </div>
        {hasFilters && (
          <button
            type="button"
            className="mt-3 text-sm underline underline-offset-4"
            onClick={() => router.replace(pathname, { scroll: false })}
          >
            Сбросить фильтры
          </button>
        )}
      </Card>

      {error && <Notice kind="error">{error}</Notice>}

      {loading && !items.length ? (
        <Skeleton />
      ) : !error && !loading && items.length === 0 ? (
        <Card>
          <EmptyState>
            {hasFilters ? 'Нет заказов с такими фильтрами' : 'Заказов пока нет'}
          </EmptyState>
        </Card>
      ) : (
        <>
          <OrdersTable items={items} timezone={timezone} />
          <OrdersCards items={items} timezone={timezone} />
        </>
      )}

      <div className="mt-6 flex justify-center" aria-live="polite">
        {loading ? (
          <span className="text-sm text-zinc-500">Загрузка…</span>
        ) : (
          cursor && (
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => void load(cursor)}
            >
              Показать ещё
            </button>
          )
        )}
      </div>
    </>
  );
}

function StatusBadge({ status }: { status: OrderStatus }) {
  const styles: Record<OrderStatus, string> = {
    CREATED: 'bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200',
    BUYOUT: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
    CANCEL: 'bg-zinc-100 text-zinc-600 line-through dark:bg-zinc-800 dark:text-zinc-400',
    RETURN: 'bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
    RETURN_DEFECTIVE: 'bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-200',
  };
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${styles[status]}`}
    >
      {ORDER_STATUS_LABELS[status]}
    </span>
  );
}

const productName = (o: OrderItem) => o.title ?? `Товар ${o.productExternalId}`;

/** Wide screens: a table. */
function OrdersTable({ items, timezone }: { items: OrderItem[]; timezone: string }) {
  return (
    <div className="panel hidden overflow-x-auto md:block">
      <table className="w-full text-sm">
        <thead className="bg-zinc-50 text-left text-zinc-500 dark:bg-zinc-900">
          <tr>
            <th className="px-4 py-2.5 font-medium">Дата</th>
            <th className="px-4 py-2.5 font-medium">Товар</th>
            <th className="px-4 py-2.5 font-medium">Магазин</th>
            <th className="px-4 py-2.5 font-medium">Статус</th>
            <th className="px-4 py-2.5 font-medium">Склад → город</th>
            <th className="px-4 py-2.5 text-right font-medium">Цена</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {items.map((o) => (
            <tr key={o.id}>
              <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">
                {formatDateTime(o.orderedAt, timezone)}
              </td>
              <td className="max-w-72 px-4 py-2.5">
                <div className="float-left mr-3">
                  <ProductPhoto title={productName(o)} imageUrl={o.imageUrl} />
                </div>
                <div className="truncate font-medium">{productName(o)}</div>
                <div className="text-xs text-zinc-500">{o.article ?? o.productExternalId}</div>
              </td>
              <td className="px-4 py-2.5">
                <div className="min-w-20">{o.shopName}</div>
                <div className="text-xs text-zinc-500">{MARKETPLACE_LABELS[o.marketplace]}</div>
              </td>
              <td className="px-4 py-2.5">
                <StatusBadge status={o.status} />
              </td>
              <td className="px-4 py-2.5 text-zinc-600 dark:text-zinc-400">
                {[o.warehouseName, o.destinationCity].filter(Boolean).join(' → ') || '—'}
              </td>
              <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                {formatRubExact(o.price)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Phones: cards, nothing scrolls sideways. */
function OrdersCards({ items, timezone }: { items: OrderItem[]; timezone: string }) {
  return (
    <ul className="flex flex-col gap-3 md:hidden">
      {items.map((o) => (
        <li key={o.id} className="panel p-4">
          <div className="flex items-start gap-3">
            <ProductPhoto title={productName(o)} imageUrl={o.imageUrl} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold">{productName(o)}</div>
              <div className="text-xs text-zinc-500">{o.article ?? o.productExternalId}</div>
            </div>
            <span className="text-sm font-semibold whitespace-nowrap tabular-nums">
              {formatRubExact(o.price)}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-zinc-500">
            <StatusBadge status={o.status} />
            <span className="tabular-nums">{formatDateTime(o.orderedAt, timezone)}</span>
            <span>{o.shopName}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
