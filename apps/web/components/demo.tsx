'use client';

import { useState } from 'react';
import { Package, Send, Sparkles } from 'lucide-react';
import { BarChart } from './bar-chart';
import { PeriodPicker } from './ui';
import { formatRub } from '@/lib/format';
import { formatCompact } from '@/lib/chart';

export type Example = 'sales' | 'stock' | 'reviews' | 'telegram';

const days = [
  21100, 32400, 26460, 38220, 32430, 23460, 39450, 27850, 32050, 41980, 30100, 33600, 37400, 24400,
  40500, 31800, 26700, 32400, 38240, 34560, 42780, 39730, 46250, 32180, 36720, 28450, 46560, 38240,
  47990, 54510,
].map((value, i) => ({ key: String(i), label: `${i + 1} июн`, value }));

export function Demo({ example }: { example: Example }) {
  const [period, setPeriod] = useState<'7' | '30'>('7');
  const [draft, setDraft] = useState<string | null>(null);
  const data = days.slice(-Number(period));

  switch (example) {
    case 'sales':
      return (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <div aria-live="polite">
              <h3 className="text-sm">Выручка за {period} дней</h3>
              <strong className="text-3xl font-extrabold tracking-tight">
                {formatRub(data.reduce((sum, day) => sum + day.value, 0))}
              </strong>
            </div>
            <PeriodPicker value={period} onChange={setPeriod} />
          </div>
          <BarChart name="Выручка" data={data} format={formatRub} formatAxis={formatCompact} />
        </>
      );
    case 'stock':
      return (
        <div>
          <h3>Пора пополнить запас</h3>
          {['Рюкзак городской', 'Сумка через плечо', 'Чехол для ноутбука'].map((item, i) => (
            <div key={item} className="example-row">
              <Package size={21} />
              <span className="flex-1">{item}</span>
              <b>{i === 0 ? 'Нет в наличии' : `Осталось ${i * 2} шт.`}</b>
            </div>
          ))}
        </div>
      );
    case 'reviews':
      return (
        <div>
          <h3>Отзыв о городском рюкзаке</h3>
          <p className="my-5">Анна · 4 из 5</p>
          <p>Качество отличное! А как лучше стирать такой рюкзак?</p>
          {draft !== null && (
            <textarea
              className="field mt-5 min-h-32"
              aria-label="Ответ покупателю"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          )}
          <button
            className="btn primary mt-5"
            onClick={() =>
              setDraft(
                'Анна, спасибо за отзыв! Рады, что вам понравился рюкзак. Перед стиркой загляните на вшитую бирку с рекомендациями по уходу.',
              )
            }
          >
            <Sparkles size={18} />
            {draft !== null ? 'Вернуть пример' : 'Показать черновик'}
          </button>
        </div>
      );
    case 'telegram':
      return (
        <div>
          <h3>Сообщения в Telegram</h3>
          {[
            'Новый заказ на 3 490 ₽ · Рюкзак городской',
            'Заканчивается товар · Осталось 2 сумки через плечо',
            'Низкая оценка · Покупатель поставил 2 из 5',
          ].map((message) => (
            <p className="example-row" key={message}>
              <Send size={20} />
              {message}
            </p>
          ))}
        </div>
      );
  }
}
