import { z } from 'zod';
import { sendRequest } from './http.js';
import { MarketplaceError } from './errors.js';

const id = z.union([z.string().min(1), z.number().int()]).transform(String);
const product = z.object({
  sku: id,
  offer_id: id,
  name: z.string(),
  primary_image: z.array(z.string()).nullish(),
  images: z.array(z.string()).nullish(),
});
const stock = z.object({
  offer_id: id,
  stocks: z.array(
    z.object({
      sku: id,
      type: z.string(),
      present: z.number().int(),
      reserved: z.number().int().default(0),
    }),
  ),
});
const money = z.object({ amount: z.coerce.number().nonnegative(), currency: z.string() });
const posting = z.object({
  posting_number: id,
  status: z.string(),
  created_at: z.string().nullish(),
  in_process_at: z.string().nullish(),
  status_changed_at: z.string().nullish(),
  products: z.array(
    z.object({
      sku: id,
      quantity: z.coerce.number().int().min(1).max(10000),
      price: z.union([money, z.string(), z.number()]),
      currency_code: z.string().optional(),
    }),
  ),
});
const review = z.object({
  id,
  sku: id,
  rating: z.coerce.number().int().min(1).max(5),
  text: z.string().nullish(),
  published_at: z.string(),
  comments_amount: z.number().optional(),
});
const catalog = z.object({
  result: z.object({ items: z.array(z.object({ product_id: id })), last_id: z.string().nullish() }),
});
const filter = { visibility: 'ALL' };
const invalid = () => new MarketplaceError('bad_request', 'Ozon: unexpected response');

export class OzonClient {
  constructor(
    private readonly opts: { url: string; clientId: string; apiKey: string; timeoutMs: number },
  ) {}

  private async post<T>(path: string, body: object, schema: z.ZodType<T>): Promise<T> {
    const { url, clientId, apiKey, timeoutMs } = this.opts;
    const res = await sendRequest({
      url: new URL(path, url).href,
      method: 'POST',
      body,
      timeoutMs,
      headers: { 'Client-Id': clientId, 'Api-Key': apiKey },
      label: 'ozon ' + path,
    });
    const parsed = schema.safeParse(res.body);
    if (!parsed.success) throw invalid();
    return parsed.data;
  }

  async check() {
    await this.post('/v3/product/list', { filter, limit: 1, last_id: '' }, catalog);
  }

  private async *pages<T>(load: (cursor: string) => Promise<{ items: T[]; next?: string | null }>) {
    const seen = new Set<string>();
    let cursor = '';
    for (;;) {
      if (seen.has(cursor) || seen.size >= 1000) throw invalid();
      seen.add(cursor);
      const { items, next } = await load(cursor);
      yield items;
      if (!next) return;
      cursor = next;
    }
  }

  async *products() {
    const batches = this.pages(async (last_id) => {
      const { result } = await this.post(
        '/v3/product/list',
        { filter, last_id, limit: 100 },
        catalog,
      );
      return { items: result.items, next: result.items.length ? result.last_id : null };
    });
    for await (const items of batches) {
      if (!items.length) break;
      const details = await this.post(
        '/v3/product/info/list',
        { product_id: items.map((i) => i.product_id) },
        z.object({ items: z.array(product) }),
      );
      yield details.items;
    }
  }

  stocks() {
    return this.pages(async (cursor) => {
      const page = await this.post(
        '/v4/product/info/stocks',
        { filter, cursor, limit: 100 },
        z.object({ items: z.array(stock), cursor: z.string().nullish() }),
      );
      return { items: page.items, next: page.items.length ? page.cursor : null };
    });
  }

  postings(model: 'fbs' | 'fbo', since: string, to: string) {
    return this.pages(async (cursor) => {
      const page = await this.post(
        model === 'fbs' ? '/v4/posting/fbs/list' : '/v3/posting/fbo/list',
        { cursor, limit: 100, filter: { since, to }, sort_dir: 'ASC' },
        z.object({
          postings: z.array(posting),
          has_next: z.boolean(),
          cursor: z.string().nullish(),
        }),
      );
      if (page.has_next && !page.cursor) throw invalid();
      return { items: page.postings, next: page.has_next ? page.cursor : null };
    });
  }

  reviews() {
    return this.pages(async (last_id) => {
      const page = await this.post(
        '/v2/review/list',
        { limit: 100, last_id, sort_dir: 'DESC', filter: {} },
        z.object({
          reviews: z.array(review),
          last_id: z.string().nullish(),
          has_next: z.boolean(),
        }),
      );
      if (page.has_next && !page.last_id) throw invalid();
      return { items: page.reviews, next: page.has_next ? page.last_id : null };
    });
  }
}
