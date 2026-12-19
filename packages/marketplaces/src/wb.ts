import { sendRequest } from './http.js';
import type {
  WbCardsCursor,
  WbCardsPage,
  WbFeedbacksPage,
  WbFeedbacksRequest,
  WbOrderFeedPage,
  WbOrderFeedRequest,
  WbStockItem,
} from './wb-types.js';

/** Real WB hosts. In development they point to the mock server (see docs/mock-marketplaces.md). */
export interface WbUrls {
  common: string;
  content: string;
  analytics: string;
  feedbacks: string;
}

export type WbCategory = 'content' | 'analytics' | 'feedbacks';
export const WB_CATEGORIES: readonly WbCategory[] = ['content', 'analytics', 'feedbacks'];

export interface WbSellerInfo {
  name: string;
  sid: string;
  tradeMark?: string;
}

export interface WbClientOptions {
  urls: WbUrls;
  apiKey: string;
  timeoutMs?: number;
}

const join = (base: string, path: string) => `${base.replace(/\/+$/, '')}${path}`;

/** Client for the WB Seller API methods in docs/wb-api-v1.md. */
export class WbClient {
  private readonly timeoutMs: number;

  constructor(private readonly options: WbClientOptions) {
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  private get headers() {
    return { authorization: this.options.apiKey };
  }

  /** GET /ping on a category host: checks the key and that its category matches. */
  async ping(category: WbCategory): Promise<void> {
    await sendRequest({
      method: 'GET',
      url: join(this.options.urls[category], '/ping'),
      headers: this.headers,
      timeoutMs: this.timeoutMs,
      label: `wb ${category} ping`,
    });
  }

  /** GET /api/v1/seller-info: works with a key of any category. */
  async sellerInfo(): Promise<WbSellerInfo> {
    const res = await sendRequest({
      method: 'GET',
      url: join(this.options.urls.common, '/api/v1/seller-info'),
      headers: this.headers,
      timeoutMs: this.timeoutMs,
      label: 'wb seller-info',
    });
    const body = (res.body ?? {}) as Partial<WbSellerInfo>;
    return {
      name: String(body.name ?? ''),
      sid: String(body.sid ?? ''),
      tradeMark: body.tradeMark,
    };
  }

  /** POST /content/v2/get/cards/list, ascending by updatedAt so a saved cursor gives only changes. */
  async cardsList(cursor: WbCardsCursor, limit = 100): Promise<WbCardsPage> {
    const res = await sendRequest({
      method: 'POST',
      url: join(this.options.urls.content, '/content/v2/get/cards/list'),
      headers: this.headers,
      timeoutMs: this.timeoutMs,
      label: 'wb cards/list',
      body: {
        settings: {
          sort: { ascending: true },
          filter: { withPhoto: -1 },
          cursor: {
            limit,
            ...(cursor.updatedAt ? { updatedAt: cursor.updatedAt, nmID: cursor.nmID } : {}),
          },
        },
      },
    });
    const body = res.body as Partial<WbCardsPage> | null;
    return {
      cards: body?.cards ?? [],
      cursor: body?.cursor ?? {
        updatedAt: cursor.updatedAt ?? null,
        nmID: cursor.nmID ?? 0,
        total: 0,
      },
    };
  }

  /** POST /api/analytics/v1/stocks-report/wb-warehouses. 204 means no rows. */
  async stocks(offset: number, limit: number): Promise<WbStockItem[]> {
    const res = await sendRequest({
      method: 'POST',
      url: join(this.options.urls.analytics, '/api/analytics/v1/stocks-report/wb-warehouses'),
      headers: this.headers,
      timeoutMs: this.timeoutMs,
      label: 'wb stocks',
      body: { limit, offset },
    });
    if (res.status === 204) return [];
    return (res.body as { data?: { items?: WbStockItem[] } } | null)?.data?.items ?? [];
  }

  /** POST /api/analytics/v1/order-feed: orders and their current status (created, buyout, ...). */
  async orderFeed(req: WbOrderFeedRequest): Promise<WbOrderFeedPage> {
    const res = await sendRequest({
      method: 'POST',
      url: join(this.options.urls.analytics, '/api/analytics/v1/order-feed'),
      headers: this.headers,
      timeoutMs: this.timeoutMs,
      label: 'wb order-feed',
      body: {
        selectedPeriod: { start: req.start, ...(req.end ? { end: req.end } : {}) },
        pagination: {
          ...(req.snapshotTime ? { snapshotTime: req.snapshotTime } : {}),
          offset: req.offset,
          limit: req.limit,
        },
      },
    });
    const data = (res.body as { data?: WbOrderFeedPage } | null)?.data;
    if (!data) throw new Error('wb order-feed: empty response');
    return { snapshotTime: data.snapshotTime, currency: data.currency, orders: data.orders ?? [] };
  }

  /** GET /api/v1/feedbacks. */
  async feedbacks(req: WbFeedbacksRequest): Promise<WbFeedbacksPage> {
    const query = new URLSearchParams({
      isAnswered: String(req.isAnswered),
      take: String(req.take),
      skip: String(req.skip),
      ...(req.order ? { order: req.order } : {}),
      ...(req.dateFrom !== undefined ? { dateFrom: String(req.dateFrom) } : {}),
    });
    const res = await sendRequest({
      method: 'GET',
      url: join(this.options.urls.feedbacks, `/api/v1/feedbacks?${query}`),
      headers: this.headers,
      timeoutMs: this.timeoutMs,
      label: 'wb feedbacks',
    });
    const data = (res.body as { data?: Partial<WbFeedbacksPage> } | null)?.data;
    return { countUnanswered: data?.countUnanswered ?? 0, feedbacks: data?.feedbacks ?? [] };
  }
}
