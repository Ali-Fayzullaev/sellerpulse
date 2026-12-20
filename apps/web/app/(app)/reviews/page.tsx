'use client';

import type {
  AiQuota,
  CreateDraftResponse,
  ReviewItem,
  ReviewsResponse,
  ShopResponse,
} from '@sellerpulse/shared';
import { Sparkles } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { buttonClass, inputClass, Notice } from '@/components/auth-card';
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
import { formatDateTime } from '@/lib/format';
import { useApi } from '@/lib/use-api';

const FILTERS = ['shopId', 'rating', 'answered'] as const;
type Filters = Record<(typeof FILTERS)[number], string>;

const RATING_OPTIONS = [
  { value: '', label: 'Любая' },
  { value: '1,2', label: '1–2' },
  { value: '3', label: '3' },
  { value: '4,5', label: '4–5' },
];

export default function ReviewsPage() {
  return (
    <Suspense>
      <Reviews />
    </Suspense>
  );
}

function Reviews() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { session } = useSession();
  const timezone = session.user?.timezone ?? 'Europe/Moscow';
  const shops = useApi<ShopResponse[]>('/shops');
  const quotaApi = useApi<AiQuota>('/ai/quota');
  const [quota, setQuota] = useState<AiQuota | null>(null);
  useEffect(() => {
    if (quotaApi.data) setQuota(quotaApi.data);
  }, [quotaApi.data]);

  const filters = useMemo(
    () => Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? ''])) as Filters,
    [params],
  );
  const [items, setItems] = useState<ReviewItem[]>([]);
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
      const res = await authFetch<ReviewsResponse>('/reviews', {
        query: { ...filters, cursor: after, limit: 20 },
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
    void load(null);
  }, [load]);

  const hasFilters = FILTERS.some((k) => filters[k]);
  const rating = RATING_OPTIONS.some((o) => o.value === filters.rating) ? filters.rating : '';
  const answered = ['yes', 'no'].includes(filters.answered) ? filters.answered : '';

  return (
    <>
      <PageHeader title="Отзывы">
        {quota && <QuotaInfo quota={quota} timezone={timezone} />}
      </PageHeader>

      <Notice kind="info">
        ИИ подготовит черновик. Проверьте текст, скопируйте его и опубликуйте в кабинете
        маркетплейса.
      </Notice>

      <Card className="my-6">
        <div className="filters grid grid-cols-1 gap-3 sm:grid-cols-3">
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
            Оценка
            <select
              className={selectClass}
              value={rating}
              onChange={(e) => setFilter({ rating: e.target.value })}
            >
              {RATING_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Ответ продавца
            <select
              className={selectClass}
              value={answered}
              onChange={(e) => setFilter({ answered: e.target.value })}
            >
              <option value="">Неважно</option>
              <option value="no">Без ответа</option>
              <option value="yes">С ответом</option>
            </select>
          </label>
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
            {hasFilters ? 'Нет отзывов с такими фильтрами' : 'Отзывов пока нет'}
          </EmptyState>
        </Card>
      ) : (
        <ul className="flex flex-col gap-4">
          {items.map((r) => (
            <ReviewCard key={r.id} review={r} timezone={timezone} onQuota={setQuota} />
          ))}
        </ul>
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

function QuotaInfo({ quota, timezone }: { quota: AiQuota; timezone: string }) {
  return (
    <p className="text-sm text-zinc-600 dark:text-zinc-400" data-testid="ai-quota">
      Черновиков сегодня: осталось{' '}
      <span className="font-medium tabular-nums">{quota.remaining}</span> из{' '}
      <span className="tabular-nums">{quota.limit}</span>
      {quota.remaining === 0 && <> · снова с {formatDateTime(quota.resetsAt, timezone)}</>}
    </p>
  );
}

function Stars({ rating }: { rating: number }) {
  return (
    <span className="whitespace-nowrap" role="img" aria-label={`Оценка ${rating} из 5`}>
      <span aria-hidden className="text-amber-500 dark:text-amber-400">
        {'★'.repeat(rating)}
      </span>
      <span aria-hidden className="text-zinc-300 dark:text-zinc-600">
        {'★'.repeat(5 - rating)}
      </span>
    </span>
  );
}

function ReviewCard({
  review,
  timezone,
  onQuota,
}: {
  review: ReviewItem;
  timezone: string;
  onQuota: (quota: AiQuota) => void;
}) {
  const [draft, setDraft] = useState(review.draft?.text ?? '');
  const [hasDraft, setHasDraft] = useState(Boolean(review.draft));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const draftId = useId();

  async function generate(regenerate: boolean) {
    setBusy(true);
    setError('');
    setCopied('');
    const res = await authFetch<CreateDraftResponse>(`/reviews/${review.id}/draft`, {
      body: { regenerate },
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.message);
      return;
    }
    setDraft(res.data.draft.text);
    setHasDraft(true);
    onQuota(res.data.quota);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied('Скопировано');
    } catch {
      // No clipboard access (for example, not https): select the text instead.
      textareaRef.current?.select();
      setCopied('Текст выделен: нажмите Ctrl+C');
    }
  }

  return (
    <li className="panel p-4 sm:p-6">
      <div className="float-left mr-3">
        <ProductPhoto title={review.productName} imageUrl={review.imageUrl} />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <Stars rating={review.rating} />
        <span className="font-medium">{review.authorName || 'Покупатель'}</span>
        <span className="text-zinc-500 tabular-nums">
          {formatDateTime(review.publishedAt, timezone)}
        </span>
      </div>
      <div className="mt-1 text-sm text-zinc-500">
        <span className="text-zinc-800 dark:text-zinc-200">{review.productName}</span> ·{' '}
        {review.shopName} · {MARKETPLACE_LABELS[review.marketplace]}
      </div>

      <div className="clear-both pt-4 flex flex-col gap-1.5 text-sm break-words">
        {review.text && <p>{review.text}</p>}
        {review.pros && (
          <p>
            <span className="text-zinc-500">Достоинства: </span>
            {review.pros}
          </p>
        )}
        {review.cons && (
          <p>
            <span className="text-zinc-500">Недостатки: </span>
            {review.cons}
          </p>
        )}
        {!review.text && !review.pros && !review.cons && (
          <p className="text-zinc-500">Без текста</p>
        )}
      </div>

      {review.answered ? (
        <div className="mt-4 rounded-md bg-zinc-50 p-3 text-sm dark:bg-zinc-800/60">
          <div className="mb-1 text-xs font-medium text-zinc-500">Ответ продавца</div>
          <p className="break-words">{review.answerText || 'Ответ есть'}</p>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          {hasDraft && (
            <label htmlFor={draftId} className="flex flex-col gap-1 text-sm">
              <span className="text-zinc-500">Черновик ответа (можно править)</span>
              <textarea
                id={draftId}
                ref={textareaRef}
                className={`${inputClass} min-h-32`}
                value={draft}
                maxLength={1000}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setCopied('');
                }}
              />
            </label>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={hasDraft ? secondaryButtonClass : `${buttonClass} sm:w-auto`}
              disabled={busy}
              onClick={() => void generate(hasDraft)}
            >
              <Sparkles size={16} />
              {busy ? 'Пишем…' : hasDraft ? 'Другой вариант' : 'Черновик ответа'}
            </button>
            {hasDraft && (
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={busy || !draft.trim()}
                onClick={() => void copy()}
              >
                Скопировать
              </button>
            )}
            <span role="status" className="text-sm text-zinc-500">
              {copied}
            </span>
          </div>
          {error && <Notice kind="error">{error}</Notice>}
        </div>
      )}
    </li>
  );
}
