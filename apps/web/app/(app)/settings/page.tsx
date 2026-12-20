'use client';

import { InstallApp } from '@/components/install-app';
import type { NotificationSettings, TelegramLinkResponse } from '@sellerpulse/shared';
import { useEffect, useMemo, useState } from 'react';
import { buttonClass, Notice } from '@/components/auth-card';
import { Skeleton, Card, PageHeader, secondaryButtonClass, selectClass } from '@/components/ui';
import { authFetch } from '@/lib/api';
import { useApi } from '@/lib/use-api';

/** While a link is open, check every few seconds whether the bot got /start. */
const LINK_POLL_MS = 3_000;

const KINDS = [
  {
    key: 'notifyNewOrders',
    label: 'Новые заказы',
    hint: 'Несколько заказов приходят одним сообщением',
  },
  {
    key: 'notifyLowStock',
    label: 'Товар заканчивается',
    hint: 'Когда остаток на всех складах 5 шт. и меньше',
  },
  { key: 'notifyBadReviews', label: 'Низкие оценки', hint: 'Отзывы с оценкой 1 или 2' },
] as const;

export default function SettingsPage() {
  const settings = useApi<NotificationSettings>('/settings/notifications');
  const [data, setData] = useState<NotificationSettings | null>(null);
  const [link, setLink] = useState<TelegramLinkResponse | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const { reload } = settings;

  useEffect(() => {
    if (settings.data) setData(settings.data);
  }, [settings.data]);

  // Waiting for the user to press Start in the bot.
  const waiting = Boolean(link) && data?.telegram.linked === false;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(reload, LINK_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, reload]);

  useEffect(() => {
    if (data?.telegram.linked) setLink(null);
  }, [data?.telegram.linked]);

  async function save(patch: Partial<NotificationSettings>) {
    setError('');
    setSaved('');
    const res = await authFetch<NotificationSettings>('/settings/notifications', {
      method: 'PATCH',
      body: patch,
    });
    if (res.ok && res.data) {
      setData(res.data);
      setSaved('Сохранено');
    } else setError(res.message);
  }

  async function createLink() {
    setBusy(true);
    setError('');
    const res = await authFetch<TelegramLinkResponse>('/telegram/link', {
      method: 'POST',
      body: {},
    });
    setBusy(false);
    if (res.ok && res.data) setLink(res.data);
    else setError(res.message);
  }

  async function unlink() {
    setBusy(true);
    const res = await authFetch('/telegram/link', { method: 'DELETE' });
    setBusy(false);
    if (res.ok) reload();
    else setError(res.message);
  }

  return (
    <>
      <PageHeader title="Настройки" />
      {settings.loading && !data && <Skeleton />}
      {settings.error && <Notice kind="error">{settings.error}</Notice>}
      {data && (
        <div className="grid max-w-3xl grid-cols-1 gap-6">
          <Card title="Приложение SellerPulse">
            <InstallApp />
          </Card>
          <Card title="Telegram">
            {data.telegram.linked ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm">
                  Подключён чат{data.telegram.username ? ` @${data.telegram.username}` : ''}
                  {data.telegram.linkedAt &&
                    `, с ${new Date(data.telegram.linkedAt).toLocaleDateString('ru-RU')}`}
                  . Уведомления приходят туда.
                </p>
                <button
                  type="button"
                  className={secondaryButtonClass}
                  disabled={busy}
                  onClick={() => void unlink()}
                >
                  Отключить
                </button>
              </div>
            ) : link ? (
              <div className="flex flex-col gap-3 text-sm">
                <p>
                  Откройте ссылку и нажмите «Начать» в чате с ботом. Ссылка одноразовая и действует
                  до{' '}
                  {new Date(link.expiresAt).toLocaleTimeString('ru-RU', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  .
                </p>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${buttonClass} text-center sm:w-auto sm:self-start`}
                >
                  Открыть бота
                </a>
                <p role="status" className="text-zinc-500">
                  Ждём подтверждения от бота…
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3 text-sm">
                <p className="text-zinc-600 dark:text-zinc-400">
                  Бот пришлёт сообщение о новых заказах, заканчивающихся товарах и плохих отзывах.
                </p>
                <button
                  type="button"
                  className={`${buttonClass} sm:w-auto sm:self-start`}
                  disabled={busy}
                  onClick={() => void createLink()}
                >
                  Подключить Telegram
                </button>
              </div>
            )}
          </Card>

          <Card title="О чём сообщать">
            <fieldset className="flex flex-col gap-4">
              <legend className="sr-only">Типы уведомлений</legend>
              {KINDS.map((kind) => (
                <label
                  key={kind.key}
                  className="flex cursor-pointer flex-row-reverse items-center justify-between gap-3 text-sm"
                >
                  <input
                    type="checkbox"
                    className="switch"
                    checked={data[kind.key]}
                    onChange={(e) => void save({ [kind.key]: e.target.checked })}
                  />
                  <span>
                    <span className="font-medium">{kind.label}</span>
                    <span className="block text-zinc-500">{kind.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          </Card>

          <Card title="Часовой пояс и тихие часы">
            <TimezoneField value={data.timezone} onChange={(timezone) => void save({ timezone })} />
            <p className="mt-3 text-sm text-zinc-500">
              С 22:00 до 08:00 по этому поясу сообщения не приходят: они ждут утра. По этому же
              поясу считаются дни на панели.
            </p>
          </Card>

          <div aria-live="polite">
            {error && <Notice kind="error">{error}</Notice>}
            {saved && !error && <p className="text-sm text-zinc-500">{saved}</p>}
          </div>
        </div>
      )}
    </>
  );
}

function TimezoneField({ value, onChange }: { value: string; onChange: (tz: string) => void }) {
  const zones = useMemo(() => {
    const all = Intl.supportedValuesOf('timeZone');
    return all.includes(value) ? all : [value, ...all];
  }, [value]);
  const [browserZone, setBrowserZone] = useState('');
  useEffect(() => setBrowserZone(Intl.DateTimeFormat().resolvedOptions().timeZone), []);

  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-0 flex-col gap-1 text-sm">
        Часовой пояс
        <select
          className={`${selectClass} max-w-full`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replaceAll('_', ' ')}
            </option>
          ))}
        </select>
      </label>
      {browserZone && browserZone !== value && (
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={() => onChange(browserZone)}
        >
          Как на этом устройстве ({browserZone.replaceAll('_', ' ')})
        </button>
      )}
    </div>
  );
}
