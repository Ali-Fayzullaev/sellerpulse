import type { NotificationKind } from '@sellerpulse/db';
import type { LowStockPayload, OrderPayload, ReviewPayload } from './detector.js';

/** At most this many lines per message; the rest is "и ещё N". */
export const MAX_LINES = 10;
const REVIEW_SNIPPET = 200;

const rub = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  maximumFractionDigits: 2,
});

function list<T>(items: T[], line: (item: T) => string): string {
  const shown = items.slice(0, MAX_LINES).map(line);
  const rest = items.length - shown.length;
  return rest > 0 ? `${shown.join('\n')}\n…и ещё ${rest}` : shown.join('\n');
}

const snippet = (text: string) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > REVIEW_SNIPPET ? `${clean.slice(0, REVIEW_SNIPPET)}…` : clean;
};

/** One message for all waiting notifications of one kind for one user. Plain text. */
export function buildMessage(kind: NotificationKind, payloads: unknown[]): string {
  if (kind === 'NEW_ORDER') {
    const orders = payloads as OrderPayload[];
    const total = orders.reduce((sum, o) => sum + o.price, 0);
    return (
      `Новые заказы: ${orders.length} на ${rub.format(total)}\n\n` +
      list(orders, (o) => `• ${o.title} (${o.article}) — ${rub.format(o.price)}, ${o.shopName}`)
    );
  }
  if (kind === 'LOW_STOCK') {
    const products = payloads as LowStockPayload[];
    return (
      `Заканчиваются товары: ${products.length}\n\n` +
      list(products, (p) =>
        p.quantity === 0
          ? `• ${p.title} (${p.article}) — нет в наличии, ${p.shopName}`
          : `• ${p.title} (${p.article}) — осталось ${p.quantity} шт., ${p.shopName}`,
      )
    );
  }
  const reviews = payloads as ReviewPayload[];
  return (
    `Плохие отзывы: ${reviews.length}\n\n` +
    list(
      reviews,
      (r) =>
        `• ${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)} ${r.productName}, ${r.shopName}\n` +
        `  «${snippet(r.text || 'без текста')}» — ${r.authorName || 'покупатель'}`,
    ) +
    '\n\nЧерновик ответа можно подготовить в SellerPulse.'
  );
}
