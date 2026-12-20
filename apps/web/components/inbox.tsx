'use client';

import { Bell, CheckCheck, X, Package, ShoppingBag, MessagesSquare } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FeedItem } from '@sellerpulse/shared';
import { useApi } from '@/lib/use-api';
import { formatDateTime } from '@/lib/format';
import { EmptyState, Skeleton } from './ui';
import { Notice } from './auth-card';

const icons = { order: ShoppingBag, stock: Package, review: MessagesSquare };
export function Inbox({ userId, timezone }: { userId: string; timezone: string }) {
  const storageKey = 'sellerpulse:read:' + userId;
  const [seen, setSeen] = useState<string[]>([]);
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
  const unread = rows.filter((x) => !seen.includes(x.id)).length;
  return (
    <>
      <button
        className="bell"
        aria-label={'Уведомления, непрочитанных ' + unread}
        title="Уведомления"
        onClick={() => {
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
        <div className="p-5">
          <header className="mb-3 flex items-center justify-between">
            <h2 className="text-xl font-extrabold">Уведомления</h2>
            <button aria-label="Закрыть" onClick={() => panel.current?.close()}>
              <X size={20} />
            </button>
          </header>
          {unread > 0 && (
            <button className="btn outline-btn mb-4" onClick={() => read(rows.map((x) => x.id))}>
              <CheckCheck size={17} />
              Прочитать все
            </button>
          )}
          {loading && !data && <Skeleton />}
          {error && <Notice kind="error">{error}</Notice>}
          {data && !data.length && <EmptyState>Новых событий пока нет</EmptyState>}
          {rows.map((x) => {
            const Icon = icons[x.kind];
            return (
              <button
                className="event"
                key={x.id}
                data-new={!seen.includes(x.id)}
                onClick={() => read([x.id])}
              >
                <Icon size={19} />
                <div>
                  {x.message}
                  <small>
                    {x.shop} · {formatDateTime(x.time, timezone)}
                  </small>
                </div>
              </button>
            );
          })}
        </div>
      </dialog>
    </>
  );
}
