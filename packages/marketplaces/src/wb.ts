import { sendRequest } from './http.js';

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
}
