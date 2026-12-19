import { hexId, int, pick, rng } from '../common/prng.js';

/**
 * Fictional WB seller data. Everything is generated from a seed and the current time,
 * so the server keeps no state: new orders "appear" simply because time moves on,
 * and the same moment always gives the same data (which makes snapshots consistent).
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Data starts 35 days back: a bit more than order-feed's 31-day window. */
export const HISTORY_DAYS = 35;
const ORDER_SLOT_MS = 10 * MINUTE;
const FEEDBACK_SLOT_MS = 4 * HOUR;

export interface WbSellerProfile {
  index: number;
  name: string;
  tradeMark: string;
  sid: string;
  tin: string;
  productCount: number;
  ordersPerHour: number;
}

export interface WbSize {
  chrtID: number;
  techSize: string;
  wbSize: string;
  skus: string[];
}

export interface WbProduct {
  nmID: number;
  imtID: number;
  nmUUID: string;
  subjectID: number;
  subjectName: string;
  vendorCode: string;
  brand: string;
  title: string;
  description: string;
  price: number;
  sizes: WbSize[];
  createdAt: string;
  /** Base update time; some cards are "edited" daily, see cardUpdatedAt. */
  baseUpdatedAt: number;
  stockBase: Record<number, number>;
}

export type WbOrderStatus = 'created' | 'buyout' | 'cancel' | 'return' | 'returnDefective';
export type WbCancelType = 'app' | 'receipt' | 'expire' | 'other';

interface OrderEvent {
  at: number;
  status: WbOrderStatus;
  cancelType?: WbCancelType;
}

export interface WbOrderPlan {
  srid: string;
  nmId: number;
  chrtId: number;
  subjectID: number;
  brand: string;
  createdAt: number;
  events: OrderEvent[];
  destinationCity: string;
  destinationDistrict: string;
  sellerPrice: number;
  isB2b: boolean;
}

export interface WbOrderView {
  nmId: number;
  chrtId: number;
  srid: string;
  createdAt: string;
  updatedAt: string;
  status: WbOrderStatus;
  cancelType?: WbCancelType;
  warehouseName: string;
  warehouseRegion: string;
  isMp: boolean;
  destinationCity: string;
  destinationDistrict: string;
  sellerPrice: number;
  isB2b: boolean;
}

export interface WbFeedbackPlan {
  id: string;
  nmId: number;
  createdAt: number;
  rating: number;
  text: string;
  pros: string;
  cons: string;
  userName: string;
  size: string;
  answeredAt: number | null;
  answerText: string;
}

const SUBJECTS = [
  {
    id: 192,
    name: 'Футболки',
    item: 'футболка',
    gender: 'f',
    sizes: ['S', 'M', 'L', 'XL'],
    price: [790, 1890],
  },
  {
    id: 105,
    name: 'Носки',
    item: 'носки',
    gender: 'pl',
    sizes: ['36-38', '39-41', '42-44'],
    price: [190, 490],
  },
  { id: 4561, name: 'Кружки', item: 'кружка', gender: 'f', sizes: ['0'], price: [350, 990] },
  { id: 2087, name: 'Рюкзаки', item: 'рюкзак', gender: 'm', sizes: ['0'], price: [1990, 5490] },
  {
    id: 39,
    name: 'Шапки',
    item: 'шапка',
    gender: 'f',
    sizes: ['54-56', '56-58'],
    price: [490, 1290],
  },
  {
    id: 3460,
    name: 'Чехлы для телефонов',
    item: 'чехол для телефона',
    gender: 'm',
    sizes: ['0'],
    price: [290, 890],
  },
] as const;

/** Adjective forms, so the title agrees with the item: «Тёплый рюкзак», «Тёплые носки». */
const ADJECTIVES = [
  { f: 'Базовая', m: 'Базовый', pl: 'Базовые' },
  { f: 'Тёплая', m: 'Тёплый', pl: 'Тёплые' },
  { f: 'Яркая', m: 'Яркий', pl: 'Яркие' },
  { f: 'Классическая', m: 'Классический', pl: 'Классические' },
  { f: 'Лёгкая', m: 'Лёгкий', pl: 'Лёгкие' },
  { f: 'Городская', m: 'Городской', pl: 'Городские' },
];
const CITIES = [
  ['Москва', 'Центральный федеральный округ'],
  ['Санкт-Петербург', 'Северо-Западный федеральный округ'],
  ['Казань', 'Приволжский федеральный округ'],
  ['Екатеринбург', 'Уральский федеральный округ'],
  ['Новосибирск', 'Сибирский федеральный округ'],
  ['Краснодар', 'Южный федеральный округ'],
] as const;
export const WB_WAREHOUSES = [
  { id: 900001, name: 'Склад WB РФ', region: 'Центральный' },
  { id: 900002, name: 'Склад WB СГТ РФ', region: 'Приволжский' },
] as const;
const BUYER_NAMES = ['Анна', 'Игорь', 'Мария', 'Покупатель', 'Олег', 'Елена', 'Дмитрий'];
const FEEDBACK_TEXTS: Record<number, { text: string; pros: string; cons: string }[]> = {
  5: [
    { text: 'Всё отлично, пришло быстро', pros: 'Качество', cons: '' },
    { text: 'Как на фото, рекомендую', pros: 'Цена', cons: 'Нет' },
  ],
  4: [{ text: 'Хорошо, но упаковка помята', pros: 'Материал', cons: 'Упаковка' }],
  3: [{ text: 'Нормально за свои деньги', pros: '', cons: 'Размер маломерит' }],
  2: [{ text: 'Цвет не совпадает с фото', pros: '', cons: 'Цвет' }],
  1: [{ text: 'Пришёл брак, шов разошёлся', pros: '', cons: 'Качество' }],
};

/** Test keys. Real WB tokens are JWTs; the mock only needs to tell sellers apart. */
export const WB_DEMO_SELLERS: WbSellerProfile[] = [
  {
    index: 1,
    name: 'ИП Демо Продавец Один',
    tradeMark: 'Demo Store One',
    sid: '00000000-0000-4000-8000-000000000001',
    tin: '0000000001',
    productCount: 40,
    ordersPerHour: 4,
  },
  {
    index: 2,
    name: 'ООО Демо Продавец Два',
    tradeMark: 'Demo Store Two',
    sid: '00000000-0000-4000-8000-000000000002',
    tin: '0000000002',
    productCount: 15,
    ordersPerHour: 1,
  },
];

function epochStart(now: number): number {
  // Align to the day so the set of products and early orders does not shift every second.
  return Math.floor(now / DAY) * DAY - HISTORY_DAYS * DAY;
}

const productCache = new Map<number, WbProduct[]>();

export function wbProducts(seller: WbSellerProfile): WbProduct[] {
  const cached = productCache.get(seller.index);
  if (cached) return cached;
  // Fixed base date: cards exist long before the order history starts.
  const base = Date.UTC(2026, 0, 10);
  const products: WbProduct[] = [];
  for (let i = 0; i < seller.productCount; i++) {
    const r = rng('wb-product', seller.index, i);
    const subject = pick(r, SUBJECTS);
    const nmID = 300_000_000 + seller.index * 100_000 + i;
    const sizes = subject.sizes.map((techSize, s) => ({
      chrtID: 500_000_000 + seller.index * 1_000_000 + i * 10 + s,
      techSize,
      wbSize: techSize === '0' ? '' : techSize,
      skus: [
        `20${String(seller.index).padStart(2, '0')}${String(i).padStart(5, '0')}${s}0000`.slice(
          0,
          13,
        ),
      ],
    }));
    const stockBase: Record<number, number> = {};
    const low = r() < 0.15;
    for (const size of sizes) stockBase[size.chrtID] = low ? int(r, 0, 4) : int(r, 15, 120);
    const adjective = pick(r, ADJECTIVES);
    products.push({
      nmID,
      imtID: 200_000_000 + seller.index * 100_000 + i,
      nmUUID: `0190${hexId(r, 4)}-${hexId(r, 4)}-7${hexId(r, 3)}-8${hexId(r, 3)}-${hexId(r, 12)}`,
      subjectID: subject.id,
      subjectName: subject.name,
      vendorCode: `demo-${seller.index}-${String(i + 1).padStart(3, '0')}`,
      brand: 'Пример',
      title: `${adjective[subject.gender]} ${subject.item} Пример ${i + 1}`,
      description: 'Вымышленный товар для демонстрации SellerPulse.',
      price: Math.round(int(r, subject.price[0], subject.price[1]) / 10) * 10,
      sizes,
      createdAt: new Date(base + i * HOUR).toISOString(),
      baseUpdatedAt: base + i * HOUR + int(r, 1, 48) * HOUR,
      stockBase,
    });
  }
  productCache.set(seller.index, products);
  return products;
}

/** Every 7th card is "edited" each day, so incremental card sync has something to fetch. */
export function cardUpdatedAt(product: WbProduct, now: number): number {
  const today = Math.floor(now / DAY) * DAY;
  const editMinute = ((product.nmID * 7919) % 1440) * MINUTE;
  if (product.nmID % 7 === Math.floor(now / DAY) % 7 && today + editMinute <= now) {
    return today + editMinute;
  }
  return product.baseUpdatedAt;
}

function planOrder(seller: WbSellerProfile, slot: number): WbOrderPlan | null {
  const r = rng('wb-order', seller.index, slot);
  const probability = Math.min(1, (seller.ordersPerHour * ORDER_SLOT_MS) / HOUR);
  if (r() >= probability) return null;

  const products = wbProducts(seller);
  const product = pick(r, products);
  const size = pick(r, product.sizes);
  const createdAt = slot * ORDER_SLOT_MS + int(r, 0, ORDER_SLOT_MS - 1000);
  const events: OrderEvent[] = [{ at: createdAt, status: 'created' }];
  const roll = r();
  if (roll < 0.15) {
    events.push({
      at: createdAt + int(r, 2, 72) * HOUR,
      status: 'cancel',
      cancelType: pick(r, ['app', 'receipt', 'expire', 'other'] as const),
    });
  } else if (roll < 0.93) {
    const buyoutAt = createdAt + int(r, 30, 150) * HOUR;
    events.push({ at: buyoutAt, status: 'buyout' });
    if (roll > 0.88) {
      events.push({
        at: buyoutAt + int(r, 24, 96) * HOUR,
        status: roll > 0.915 ? 'returnDefective' : 'return',
      });
    }
  }
  const [city, district] = pick(r, CITIES);
  const discount = pick(r, [0, 0, 0.1, 0.15, 0.2]);
  return {
    srid: `demo.${seller.index}.${slot.toString(36)}.${hexId(r, 8)}`,
    nmId: product.nmID,
    chrtId: size.chrtID,
    subjectID: product.subjectID,
    brand: product.brand,
    createdAt,
    events,
    destinationCity: city,
    destinationDistrict: district,
    sellerPrice: Math.round(product.price * (1 - discount) * 100) / 100,
    isB2b: r() < 0.03,
  };
}

/** All orders created up to `now`, oldest first. */
export function wbOrderPlans(seller: WbSellerProfile, now: number): WbOrderPlan[] {
  const first = Math.floor(epochStart(now) / ORDER_SLOT_MS);
  const last = Math.floor(now / ORDER_SLOT_MS);
  const plans: WbOrderPlan[] = [];
  for (let slot = first; slot <= last; slot++) {
    const plan = planOrder(seller, slot);
    if (plan && plan.createdAt <= now) plans.push(plan);
  }
  return plans;
}

/** The order as it looked at `asOf`. */
export function wbOrderAt(plan: WbOrderPlan, asOf: number): WbOrderView {
  const current = plan.events.filter((e) => e.at <= asOf).at(-1)!;
  const warehouse = WB_WAREHOUSES[plan.chrtId % WB_WAREHOUSES.length]!;
  return {
    nmId: plan.nmId,
    chrtId: plan.chrtId,
    srid: plan.srid,
    createdAt: new Date(plan.createdAt).toISOString(),
    updatedAt: new Date(current.at).toISOString(),
    status: current.status,
    ...(current.cancelType ? { cancelType: current.cancelType } : {}),
    warehouseName: warehouse.name,
    warehouseRegion: 'Россия',
    isMp: false,
    destinationCity: plan.destinationCity,
    destinationDistrict: plan.destinationDistrict,
    sellerPrice: plan.sellerPrice,
    isB2b: plan.isB2b,
  };
}

export interface WbStockRow {
  nmId: number;
  chrtId: number;
  warehouseId: number;
  warehouseName: string;
  regionName: string;
  quantity: number;
  inWayToClient: number;
  inWayFromClient: number;
}

/** Stock = base minus what was ordered in the last 24 hours; "in way" follows order statuses. */
export function wbStocks(seller: WbSellerProfile, now: number): WbStockRow[] {
  const orders = wbOrderPlans(seller, now).map((p) => ({ plan: p, view: wbOrderAt(p, now) }));
  const rows: WbStockRow[] = [];
  for (const product of wbProducts(seller)) {
    for (const size of product.sizes) {
      const warehouse = WB_WAREHOUSES[size.chrtID % WB_WAREHOUSES.length]!;
      const mine = orders.filter((o) => o.plan.chrtId === size.chrtID);
      const orderedToday = mine.filter((o) => o.plan.createdAt > now - DAY).length;
      rows.push({
        nmId: product.nmID,
        chrtId: size.chrtID,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        regionName: warehouse.region,
        quantity: Math.max(0, (product.stockBase[size.chrtID] ?? 0) - orderedToday),
        inWayToClient: mine.filter((o) => o.view.status === 'created').length,
        inWayFromClient: mine.filter(
          (o) =>
            (o.view.status === 'return' || o.view.status === 'returnDefective') &&
            Date.parse(o.view.updatedAt) > now - 2 * DAY,
        ).length,
      });
    }
  }
  return rows;
}

function planFeedback(seller: WbSellerProfile, slot: number): WbFeedbackPlan | null {
  const r = rng('wb-feedback', seller.index, slot);
  if (r() >= 0.5) return null;
  const product = pick(r, wbProducts(seller));
  const roll = r();
  const rating = roll < 0.55 ? 5 : roll < 0.75 ? 4 : roll < 0.85 ? 3 : roll < 0.93 ? 2 : 1;
  const content = pick(r, FEEDBACK_TEXTS[rating]!);
  const createdAt = slot * FEEDBACK_SLOT_MS + int(r, 0, FEEDBACK_SLOT_MS - 1000);
  const answered = r() < 0.6;
  return {
    id: `demo${seller.index}${slot.toString(36)}${hexId(r, 8)}`,
    nmId: product.nmID,
    createdAt,
    rating,
    ...content,
    userName: pick(r, BUYER_NAMES),
    size: pick(r, product.sizes).techSize,
    answeredAt: answered ? createdAt + int(r, 2, 48) * HOUR : null,
    answerText: 'Спасибо за отзыв! Мы учтём ваше мнение.',
  };
}

export function wbFeedbackPlans(seller: WbSellerProfile, now: number): WbFeedbackPlan[] {
  const first = Math.floor(epochStart(now) / FEEDBACK_SLOT_MS);
  const last = Math.floor(now / FEEDBACK_SLOT_MS);
  const plans: WbFeedbackPlan[] = [];
  for (let slot = first; slot <= last; slot++) {
    const plan = planFeedback(seller, slot);
    if (plan && plan.createdAt <= now) plans.push(plan);
  }
  return plans;
}
