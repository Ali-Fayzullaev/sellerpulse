'use client';

import { Bell, CheckCheck, X, Package, ShoppingBag, MessagesSquare } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FeedItem } from '@sellerpulse/shared';
import { useApi } from '@/lib/use-api';
import { OrderSound } from './order-sound';
import { ProductPhoto } from './product-photo';
import { EmptyState, Skeleton } from './ui';
import { Notice } from './auth-card';

const icons = { order: ShoppingBag, stock: Package, review: MessagesSquare };
export function Inbox({ userId, timezone }: { userId: string; timezone: string }) {
  const storageKey = 'sellerpulse:read:' + userId;
  const [seen, setSeen] = useState<string[]>([]);
  const [onlyNew, setOnlyNew] = useState(false);
  const panel = useRef<HTMLDialogElement>(null);
  const { data, error, reload, loading } = useApi<FeedItem[]>('/events');
  const rows = data ?? [];
  useEffect(() => {
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      if (Array.isArray(ids)) setSeen(ids);
    } catch {
      /* Storage unavailable. Keep read state in memory. */
    }
    const id = setInterval(reload, 60000);
    return () => clearInterval(id);
  }, [reload, storageKey]);
  function read(ids: string[]) {
    const next = [...new Set([...ids, ...seen])].slice(0, 300);
    setSeen(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* Storage unavailable. Keep read state in memory. */
    }
  }
  const fresh = rows.filter((x) => !seen.includes(x.id));
  const unread = fresh.length;
  const date = new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: timezone,
  });
  const clock = new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
  });
  const groups = new Map<string, FeedItem[]>();
  for (const item of onlyNew ? fresh : rows) {
    const key = date.format(new Date(item.time));
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return (
    <>
      <button
        className="bell"
        aria-label={'Уведомления, непрочитанных ' + unread}
        title="Уведомления"
        onClick={() => {
          setOnlyNew(false);
          reload();
          panel.current?.showModal();
        }}
      >
        <Bell size={20} />
        {unread > 0 && <b>{unread}</b>}
      </button>
      <dialog
        className="inbox"
        aria-label="Уведомления"
        ref={panel}
        onClick={(e) => {
          if (e.target === panel.current) panel.current.close();
        }}
      >
        <div className="inbox-body">
          <header>
            <div className="inbox-title">
              <h2>Уведомления</h2>
              {unread > 0 && <strong>{unread}</strong>}
              <button aria-label="Закрыть" onClick={() => panel.current?.close()}>
                <X size={19} />
              </button>
            </div>
            <div className="inbox-tools">
              <div role="group" aria-label="Показать уведомления">
                <button aria-pressed={!onlyNew} onClick={() => setOnlyNew(false)}>
                  Все
                </button>
                <button aria-pressed={onlyNew} onClick={() => setOnlyNew(true)}>
                  Новые
                </button>
              </div>
              {unread > 0 && (
                <button className="mark-all" onClick={() => read(rows.map((x) => x.id))}>
                  <CheckCheck size={17} />
                  Прочитать все
                </button>
              )}
            </div>
            <OrderSound userId={userId} events={data} />
          </header>
          <div className="inbox-list" key={String(onlyNew)}>
            {loading && !data && <Skeleton />}
            {error && <Notice kind="error">{error}</Notice>}
            {data && !groups.size && (
              <EmptyState>
                {onlyNew ? 'Все уведомления прочитаны' : 'Новых событий пока нет'}
              </EmptyState>
            )}
            {Array.from(groups, ([day, items]) => (
              <section key={day}>
                <h3>{day === date.format() ? 'Сегодня' : day}</h3>
                {items.map((x) => {
                  const Icon = icons[x.kind];
                  const isNew = !seen.includes(x.id);
                  return (
                    <button
                      className="event"
                      key={x.id}
                      aria-pressed={!isNew}
                      data-kind={x.kind}
                      onClick={() => read([x.id])}
                    >
                      <span className="event-thumb" aria-hidden>
                        <ProductPhoto title={x.title} imageUrl={x.imageUrl} />
                        <i>
                          <Icon size={13} strokeWidth={2.4} />
                        </i>
                      </span>
                      <span className="event-copy">
                        <span className="event-top">
                          <strong>{x.message}</strong>
                          <time dateTime={x.time}>{clock.format(new Date(x.time))}</time>
                          {isNew && (
                            <span className="unread-dot">
                              <span className="sr-only">Новое</span>
                            </span>
                          )}
                        </span>
                        <span className="event-name">{x.title}</span>
                        <small>{x.shop}</small>
                      </span>
                    </button>
                  );
                })}
              </section>
            ))}
          </div>
        </div>
      </dialog>
    </>
  );
}
