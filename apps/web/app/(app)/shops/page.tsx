'use client';

import {
  connectShopSchema,
  type ShopResponse,
  type ShopSync,
  type SyncEntity,
  type SyncStatus,
} from '@sellerpulse/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { buttonClass, inputClass, Notice } from '@/components/auth-card';
import {
  Card,
  EmptyState,
  Skeleton,
  MARKETPLACE_LABELS,
  PageHeader,
  secondaryButtonClass,
} from '@/components/ui';
import { authFetch } from '@/lib/api';
import { formatAgo } from '@/lib/format';
import { useApi } from '@/lib/use-api';

/** The page polls while open, so a running sync turns green without a reload. */
const POLL_MS = 15_000;

/** Set at build time for the demo stack that runs against the mock marketplace. */
const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === '1';

export default function ShopsPage() {
  const shops = useApi<ShopResponse[]>('/shops');
  const { reload } = shops;

  useEffect(() => {
    const timer = setInterval(reload, POLL_MS);
    return () => clearInterval(timer);
  }, [reload]);

  return (
    <>
      <PageHeader title="Магазины" />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {shops.loading && !shops.data && <Skeleton />}
          {shops.error && <Notice kind="error">{shops.error}</Notice>}
          {shops.data?.length === 0 && (
            <Card>
              <EmptyState>Магазинов пока нет. Подключите первый с помощью формы.</EmptyState>
            </Card>
          )}
          {shops.data?.map((shop) => (
            <ShopCard key={shop.id} shop={shop} onRemoved={reload} />
          ))}
        </div>
        <ConnectForm onConnected={reload} />
      </div>
    </>
  );
}

const ENTITY_LABELS: Record<SyncEntity, string> = {
  PRODUCTS: 'Товары',
  STOCKS: 'Остатки',
  ORDERS: 'Заказы',
  REVIEWS: 'Отзывы',
};

const STATUS_VIEW: Record<SyncStatus, { label: string; className: string }> = {
  IDLE: {
    label: 'Ожидает',
    className: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  },
  RUNNING: {
    label: 'Идёт',
    className: 'bg-sky-50 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200',
  },
  OK: {
    label: 'Готово',
    className: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
  },
  ERROR: {
    label: 'Ошибка',
    className: 'bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-200',
  },
};

function SyncRow({ sync }: { sync: ShopSync }) {
  const view = STATUS_VIEW[sync.status];
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3.5 text-sm">
      <span className="font-medium">{ENTITY_LABELS[sync.entity]}</span>
      <span className="flex items-center gap-2 text-xs text-zinc-500">
        {sync.lastSuccessAt && <span>обновлено {formatAgo(sync.lastSuccessAt)}</span>}
        <span className={`rounded-full px-2.5 py-0.5 font-medium ${view.className}`}>
          {view.label}
        </span>
      </span>
      {sync.status === 'ERROR' && sync.lastError && (
        <span className="w-full text-xs text-red-700 dark:text-red-300">{sync.lastError}</span>
      )}
    </li>
  );
}

function ShopCard({ shop, onRemoved }: { shop: ShopResponse; onRemoved: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    setBusy(true);
    const res = await authFetch(`/shops/${shop.id}`, { method: 'DELETE' });
    setBusy(false);
    if (res.ok) onRemoved();
    else setError(res.message);
  }

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="market-icon" data-market={shop.marketplace}>
            {shop.marketplace}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold">{shop.name}</h2>
            <p className="text-sm text-zinc-500">
              {MARKETPLACE_LABELS[shop.marketplace]}
              {shop.status === 'INVALID_KEY' && (
                <span className="ml-2 text-red-700 dark:text-red-300">
                  · ключ больше не работает
                </span>
              )}
            </p>
          </div>
        </div>
        {!confirming && (
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => setConfirming(true)}
          >
            Отключить
          </button>
        )}
      </div>

      {confirming && (
        <div
          role="alertdialog"
          aria-label="Отключение магазина"
          className="mb-3 rounded-md border border-red-600/30 bg-red-50 p-3 text-sm dark:bg-red-950/40"
        >
          <p>Отключить «{shop.name}»? Ключ и загруженные данные магазина будут удалены.</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove()}
              className="rounded-md bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
            >
              {busy ? 'Отключаем…' : 'Да, отключить'}
            </button>
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => setConfirming(false)}
            >
              Отмена
            </button>
          </div>
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}

      {shop.sync.length === 0 ? (
        <p className="text-sm text-zinc-500">Первая синхронизация скоро начнётся.</p>
      ) : (
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800" aria-label="Синхронизация">
          {shop.sync.map((s) => (
            <SyncRow key={s.entity} sync={s} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function ConnectForm({ onConnected }: { onConnected: () => void }) {
  const [ozon, setOzon] = useState(false);
  const [clientId, setClientId] = useState('');
  function changeMarket(next: boolean) {
    setOzon(next);
    setApiKey('');
    setClientId('');
    setError('');
    setDone('');
  }
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = connectShopSchema.safeParse(
      ozon ? { marketplace: 'OZON', clientId, apiKey } : { marketplace: 'WB', apiKey },
    );
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Проверьте ключ');
      return;
    }
    setError('');
    setDone('');
    setBusy(true);
    const res = await authFetch<ShopResponse>('/shops', { body: parsed.data });
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.message);
      return;
    }
    // The key leaves the page state as soon as the server has it.
    setApiKey('');
    setDone(`Магазин «${res.data.name}» подключён. Данные появятся после синхронизации.`);
    onConnected();
  }

  return (
    <Card title="Подключить магазин" className="self-start">
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <fieldset disabled={busy} className="flex flex-col gap-2 text-sm">
          <legend className="mb-1">Маркетплейс</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="marketplace"
              value="WB"
              checked={!ozon}
              onChange={() => changeMarket(false)}
            />
            Wildberries
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="marketplace"
              value="OZON"
              checked={ozon}
              onChange={() => changeMarket(true)}
            />
            Ozon
          </label>
        </fieldset>
        {ozon && (
          <label className="flex flex-col text-sm">
            Client-Id
            <input
              className="field"
              inputMode="numeric"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
            />
          </label>
        )}
        {DEMO_MODE && (
          <button
            type="button"
            disabled={busy}
            className="btn outline-btn"
            onClick={() => {
              setApiKey(ozon ? 'ozon-demo-key-0001' : 'wb-demo-key-1');
              if (ozon) setClientId('123456');
            }}
          >
            Заполнить тестовые данные
          </button>
        )}
        <label className="flex flex-col gap-1 text-sm">
          API-ключ
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            className={inputClass}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            aria-describedby="key-hint"
          />
          <span id="key-hint" className="mt-1 text-xs leading-relaxed text-zinc-500">
            {ozon
              ? DEMO_MODE
                ? 'Демо Ozon · Client-Id 123456, ключ ozon-demo-key-0001. Не вводите настоящий ключ.'
                : 'Нужен доступ к каталогу, остаткам и отправлениям. Для отзывов могут потребоваться дополнительные права.'
              : DEMO_MODE
                ? 'Учебный стенд. Введите wb-demo-key-1 или wb-demo-key-2. Не используйте реальный ключ.'
                : 'Нужны категории «Контент» и «Аналитика», доступ только на чтение. Ключ хранится зашифрованным и больше нигде не показывается.'}
          </span>
        </label>
        {error && <Notice kind="error">{error}</Notice>}
        {done && <Notice kind="ok">{done}</Notice>}
        <button type="submit" className={buttonClass} disabled={busy}>
          {busy ? 'Проверяем ключ…' : 'Подключить'}
        </button>
      </form>
    </Card>
  );
}
