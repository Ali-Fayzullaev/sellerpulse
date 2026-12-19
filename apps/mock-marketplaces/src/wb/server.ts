import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { healthResponse } from '@sellerpulse/shared';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { systemClock, type Clock } from '../common/clock.js';
import { controlUpdateSchema, MockControl, type ControlState } from '../common/control.js';
import { TokenBuckets, type BucketLimit } from '../common/token-bucket.js';
import {
  cardUpdatedAt,
  WB_DEMO_SELLERS,
  wbFeedbackPlans,
  wbOrderAt,
  wbOrderPlans,
  wbProducts,
  wbStocks,
  type WbSellerProfile,
} from './data.js';

/**
 * Mock of the WB Seller API methods listed in docs/wb-api-v1.md.
 * Each real WB host is a path prefix here, for example
 * https://content-api.wildberries.ru → http://mock:4010/content-api.
 */

type Category = 'content' | 'analytics' | 'feedbacks';
type Host = 'common-api' | 'content-api' | 'seller-analytics-api' | 'feedbacks-api';

const HOST_CATEGORY: Record<Host, Category | null> = {
  'common-api': null, // seller-info works with a token of any category
  'content-api': 'content',
  'seller-analytics-api': 'analytics',
  'feedbacks-api': 'feedbacks',
};

/** Limits from the spec (personal token). */
const LIMITS = {
  ping: { intervalMs: 10_000, burst: 99 },
  sellerInfo: { intervalMs: 60_000, burst: 10 },
  cardsList: { intervalMs: 750, burst: 5 },
  stocks: { intervalMs: 20_000, burst: 1 },
  orderFeed: { intervalMs: 60_000, burst: 1 },
  feedbacks: { intervalMs: 333, burst: 6 },
} satisfies Record<string, BucketLimit>;

interface WbKey {
  seller: WbSellerProfile;
  categories: Category[];
}

export const WB_DEMO_KEYS: Record<string, WbKey> = {
  'wb-demo-key-1': {
    seller: WB_DEMO_SELLERS[0]!,
    categories: ['content', 'analytics', 'feedbacks'],
  },
  'wb-demo-key-2': {
    seller: WB_DEMO_SELLERS[1]!,
    categories: ['content', 'analytics', 'feedbacks'],
  },
  'wb-demo-key-no-feedbacks': {
    seller: WB_DEMO_SELLERS[0]!,
    categories: ['content', 'analytics'],
  },
};

export interface WbServerOptions {
  clock?: Clock;
  control?: Partial<ControlState>;
}

interface RouteContext {
  key: WbKey;
  host: Host;
}

declare module 'fastify' {
  interface FastifyRequest {
    wb?: RouteContext;
  }
  interface FastifyContextConfig {
    wbHost?: Host;
    wbLimit?: BucketLimit;
    wbLimitGroup?: string;
  }
}

function requestId(): string {
  return randomBytes(16).toString('hex');
}

function problem(reply: FastifyReply, status: number, title: string, detail: string, now: number) {
  const statusText: Record<number, string> = {
    401: 'Unauthorized',
    429: 'Too Many Requests',
    500: 'Internal Server Error',
  };
  return reply
    .status(status)
    .type('application/problem+json')
    .send({
      title,
      detail,
      code: `mock-${status}`,
      requestId: requestId(),
      origin: 'mock-wb',
      status,
      statusText: statusText[status] ?? 'Error',
      timestamp: new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    });
}

/** 400 in the "data/error/errorText" shape used by Content and Feedbacks. */
function badRequestData(reply: FastifyReply, errorText: string) {
  return reply.status(400).send({
    data: null,
    error: true,
    errorText,
    additionalErrors: null,
    requestId: requestId(),
  });
}

/** 400 in the "title/detail" shape used by Analytics. */
function badRequestAnalytics(reply: FastifyReply, detail: string) {
  return reply
    .status(400)
    .send({ title: 'bad request', detail, requestId: requestId(), origin: 'mock-wb' });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function buildWbServer(options: WbServerOptions = {}): FastifyInstance {
  const clock = options.clock ?? systemClock;
  const control = new MockControl({
    mode: 'normal',
    slowMs: 3000,
    failRate: 0.3,
    rateLimits: true,
    ...options.control,
  });
  const buckets = new TokenBuckets(clock);
  const app = Fastify({ logger: false, forceCloseConnections: true });

  app.get('/health', async () => healthResponse('mock-wb'));

  // Test controls. Not part of the WB API.
  app.get('/__mock/state', async () => control.state);
  app.post('/__mock/state', async (request, reply) => {
    const parsed = controlUpdateSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: z.prettifyError(parsed.error) });
    return control.update(parsed.data);
  });
  app.post('/__mock/reset', async () => {
    buckets.clear();
    return control.reset();
  });
  app.get('/__mock/keys', async () =>
    Object.entries(WB_DEMO_KEYS).map(([key, value]) => ({
      key,
      seller: value.seller.tradeMark,
      categories: value.categories,
    })),
  );

  // Order matters: auth → failure modes → rate limit, like a real gateway.
  app.addHook('preHandler', async (request, reply) => {
    const config = request.routeOptions.config;
    const host = config.wbHost;
    if (!host) return;
    const now = clock.now();
    const state = control.state;

    const token = request.headers.authorization?.replace(/^Bearer\s+/i, '') ?? '';
    const key = WB_DEMO_KEYS[token];
    if (state.mode === 'invalidKey' || !key) {
      return problem(reply, 401, 'unauthorized', 'token problem; token is invalid', now);
    }
    const category = HOST_CATEGORY[host];
    if (category && !key.categories.includes(category)) {
      return problem(reply, 401, 'unauthorized', 'token scope not allowed', now);
    }
    request.wb = { key, host };

    if (state.mode === 'slow') await sleep(state.slowMs);
    const failRoll = Math.random();
    if (state.mode === 'error500' || (state.mode === 'flaky' && failRoll < state.failRate / 2)) {
      return problem(reply, 500, 'internal server error', 'mock failure', now);
    }
    const forced429 =
      state.mode === 'error429' ||
      (state.mode === 'flaky' && failRoll >= state.failRate / 2 && failRoll < state.failRate);
    if (forced429) {
      reply.headers({
        'X-Ratelimit-Retry': '1',
        'X-Ratelimit-Limit': '1',
        'X-Ratelimit-Reset': '1',
      });
      return problem(reply, 429, 'too many requests', 'limited by mock', now);
    }

    if (state.rateLimits && config.wbLimit) {
      const bucketKey = `${key.seller.index}:${config.wbLimitGroup}`;
      const taken = buckets.take(bucketKey, config.wbLimit);
      if (!taken.allowed) {
        reply.headers({
          'X-Ratelimit-Retry': String(taken.retryAfterSec),
          'X-Ratelimit-Limit': String(config.wbLimit.burst),
          'X-Ratelimit-Reset': String(taken.resetSec),
        });
        return problem(reply, 429, 'too many requests', `limited by ${key.seller.sid}`, now);
      }
      reply.header('X-Ratelimit-Remaining', String(taken.remaining));
    }
  });

  // WB counts one 4XX answer as 10 requests.
  app.addHook('onResponse', async (request, reply) => {
    const config = request.routeOptions.config;
    if (!request.wb || !config.wbLimit || !control.state.rateLimits) return;
    if (reply.statusCode >= 400 && reply.statusCode < 500 && reply.statusCode !== 429) {
      buckets.charge(`${request.wb.key.seller.index}:${config.wbLimitGroup}`, config.wbLimit, 9);
    }
  });

  const route = (host: Host, limitGroup: keyof typeof LIMITS) => ({
    config: { wbHost: host, wbLimit: LIMITS[limitGroup], wbLimitGroup: `${limitGroup}:${host}` },
  });

  for (const host of Object.keys(HOST_CATEGORY) as Host[]) {
    app.get(`/${host}/ping`, route(host, 'ping'), async () => ({
      TS: new Date(clock.now()).toISOString().replace(/\.\d{3}Z$/, '+00:00'),
      Status: 'OK',
    }));
  }

  app.get('/common-api/api/v1/seller-info', route('common-api', 'sellerInfo'), async (request) => {
    const { seller } = request.wb!.key;
    return {
      name: seller.name,
      sid: seller.sid,
      tin: seller.tin,
      tradeMark: seller.tradeMark,
      country: 'ru',
    };
  });

  const cardsBody = z.object({
    settings: z
      .object({
        sort: z.object({ ascending: z.boolean().default(false) }).default({ ascending: false }),
        filter: z
          .object({
            withPhoto: z
              .union([z.literal(-1), z.literal(0), z.literal(1), z.literal(2)])
              .optional(),
            textSearch: z.string().optional(),
          })
          .loose()
          .default({}),
        cursor: z
          .object({
            limit: z.number().int().min(1).max(100).default(10),
            updatedAt: z.string().nullish(),
            nmID: z.number().int().optional(),
          })
          .default({ limit: 10 }),
      })
      .default({ sort: { ascending: false }, filter: {}, cursor: { limit: 10 } }),
  });

  app.post(
    '/content-api/content/v2/get/cards/list',
    route('content-api', 'cardsList'),
    async (request, reply) => {
      const parsed = cardsBody.safeParse(request.body ?? {});
      if (!parsed.success) return badRequestData(reply, 'Invalid request body');
      const { sort, filter, cursor } = parsed.data.settings;
      const now = clock.now();
      const dir = sort.ascending ? 1 : -1;

      let cards = wbProducts(request.wb!.key.seller).map((p) => ({
        p,
        updatedAt: cardUpdatedAt(p, now),
      }));
      // Demo cards have no photos, so "with photo" (1) returns nothing.
      if (filter.withPhoto === 1) cards = [];
      if (filter.textSearch) {
        const q = filter.textSearch.toLowerCase();
        cards = cards.filter(
          ({ p }) =>
            p.vendorCode.toLowerCase().includes(q) ||
            p.title.toLowerCase().includes(q) ||
            String(p.nmID) === q ||
            p.sizes.some((s) => s.skus.includes(q)),
        );
      }
      cards.sort((a, b) => dir * (a.updatedAt - b.updatedAt || a.p.nmID - b.p.nmID));
      if (cursor.updatedAt && cursor.nmID !== undefined) {
        const at = Date.parse(cursor.updatedAt);
        const nm = cursor.nmID;
        cards = cards.filter(
          (c) => dir * (c.updatedAt - at) > 0 || (c.updatedAt === at && dir * (c.p.nmID - nm) > 0),
        );
      }
      const page = cards.slice(0, cursor.limit);
      const last = page.at(-1);
      return {
        cards: page.map(({ p, updatedAt }) => ({
          nmID: p.nmID,
          imtID: p.imtID,
          nmUUID: p.nmUUID,
          subjectID: p.subjectID,
          subjectName: p.subjectName,
          vendorCode: p.vendorCode,
          brand: p.brand,
          title: p.title,
          description: p.description,
          needKiz: false,
          kizMarked: false,
          photos: [],
          dimensions: { length: 20, width: 15, height: 5, weightBrutto: 0.3, isValid: true },
          characteristics: [],
          sizes: p.sizes,
          tags: [],
          createdAt: p.createdAt,
          updatedAt: new Date(updatedAt).toISOString(),
        })),
        cursor: {
          updatedAt: last ? new Date(last.updatedAt).toISOString() : (cursor.updatedAt ?? null),
          nmID: last ? last.p.nmID : (cursor.nmID ?? 0),
          total: page.length,
        },
      };
    },
  );

  const stocksBody = z.object({
    nmIds: z.array(z.number().int()).max(1000).optional(),
    chrtIds: z.array(z.number().int()).optional(),
    limit: z.number().int().min(1).max(250_000).default(250_000),
    offset: z.number().int().min(0).default(0),
  });

  app.post(
    '/seller-analytics-api/api/analytics/v1/stocks-report/wb-warehouses',
    route('seller-analytics-api', 'stocks'),
    async (request, reply) => {
      const parsed = stocksBody.safeParse(request.body ?? {});
      if (!parsed.success) return badRequestAnalytics(reply, 'invalid request body');
      const { nmIds, chrtIds, limit, offset } = parsed.data;
      let rows = wbStocks(request.wb!.key.seller, clock.now());
      if (nmIds?.length) {
        rows = rows.filter((r) => nmIds.includes(r.nmId));
        // chrtIds are used only together with nmIds.
        if (chrtIds?.length) rows = rows.filter((r) => chrtIds.includes(r.chrtId));
      }
      const page = rows.slice(offset, offset + limit);
      if (page.length === 0) return reply.status(204).send();
      return { data: { items: page } };
    },
  );

  const DAY = 24 * 60 * 60 * 1000;
  const orderFeedBody = z.object({
    selectedPeriod: z.object({
      start: z.iso.datetime({ offset: true }),
      end: z.iso.datetime({ offset: true }).optional(),
    }),
    nmIds: z.array(z.number().int()).max(1000).optional(),
    subjectIds: z.array(z.number().int()).max(50).optional(),
    brandNames: z.array(z.string()).max(50).optional(),
    tagIds: z.array(z.number().int()).max(50).optional(),
    pagination: z
      .object({
        snapshotTime: z.iso.datetime({ offset: true }).optional(),
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(10_000).default(50),
      })
      .default({ offset: 0, limit: 50 }),
  });

  app.post(
    '/seller-analytics-api/api/analytics/v1/order-feed',
    route('seller-analytics-api', 'orderFeed'),
    async (request, reply) => {
      const parsed = orderFeedBody.safeParse(request.body ?? {});
      if (!parsed.success) return badRequestAnalytics(reply, 'invalid request body');
      const { selectedPeriod, nmIds, subjectIds, brandNames, pagination } = parsed.data;
      const now = clock.now();
      const start = Date.parse(selectedPeriod.start);
      const end = selectedPeriod.end ? Date.parse(selectedPeriod.end) : now;
      if (start < now - 31 * DAY || end < now - 31 * DAY) {
        return badRequestAnalytics(reply, 'period must be within the last 31 days');
      }
      if (start > end) return badRequestAnalytics(reply, 'start must not be later than end');

      // A snapshot freezes the data, so pages of one selection never skip or repeat orders.
      const snapshot = pagination.snapshotTime ? Date.parse(pagination.snapshotTime) : now;
      const orders = wbOrderPlans(request.wb!.key.seller, snapshot)
        .filter(
          (p) =>
            (!nmIds?.length || nmIds.includes(p.nmId)) &&
            (!subjectIds?.length || subjectIds.includes(p.subjectID)) &&
            (!brandNames?.length || brandNames.includes(p.brand)),
        )
        .map((p) => wbOrderAt(p, snapshot))
        .filter((o) => {
          const at = Date.parse(o.updatedAt);
          return at >= start && at <= end;
        })
        .sort(
          (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || (a.srid < b.srid ? -1 : 1),
        );

      return {
        data: {
          snapshotTime: new Date(snapshot).toISOString(),
          currency: 'RUB',
          orders: orders.slice(pagination.offset, pagination.offset + pagination.limit),
        },
      };
    },
  );

  const feedbacksQuery = z.object({
    isAnswered: z.enum(['true', 'false']).transform((v) => v === 'true'),
    take: z.coerce.number().int().min(1).max(5000),
    skip: z.coerce.number().int().min(0).max(199_990),
    nmId: z.coerce.number().int().optional(),
    order: z.enum(['dateAsc', 'dateDesc']).optional(),
    dateFrom: z.coerce.number().int().optional(),
    dateTo: z.coerce.number().int().optional(),
  });

  app.get(
    '/feedbacks-api/api/v1/feedbacks',
    route('feedbacks-api', 'feedbacks'),
    async (request: FastifyRequest, reply) => {
      const parsed = feedbacksQuery.safeParse(request.query);
      if (!parsed.success) return badRequestData(reply, 'Invalid query parameters');
      const q = parsed.data;
      const now = clock.now();
      const seller = request.wb!.key.seller;
      const products = new Map(wbProducts(seller).map((p) => [p.nmID, p]));
      const all = wbFeedbackPlans(seller, now);
      const isAnswered = (f: (typeof all)[number]) => f.answeredAt !== null && f.answeredAt <= now;

      let list = all.filter((f) => isAnswered(f) === q.isAnswered);
      if (q.nmId !== undefined) list = list.filter((f) => f.nmId === q.nmId);
      if (q.dateFrom !== undefined) list = list.filter((f) => f.createdAt >= q.dateFrom! * 1000);
      if (q.dateTo !== undefined) list = list.filter((f) => f.createdAt <= q.dateTo! * 1000);
      list.sort((a, b) =>
        q.order === 'dateAsc' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt,
      );

      return {
        data: {
          countUnanswered: all.filter((f) => !isAnswered(f)).length,
          countArchive: 0,
          feedbacks: list.slice(q.skip, q.skip + q.take).map((f) => {
            const p = products.get(f.nmId)!;
            const answered = isAnswered(f);
            return {
              id: f.id,
              text: f.text,
              pros: f.pros,
              cons: f.cons,
              productValuation: f.rating,
              createdDate: new Date(f.createdAt).toISOString(),
              answer: answered ? { text: f.answerText, state: 'wbRu', editable: false } : null,
              state: answered ? 'wbRu' : 'none',
              productDetails: {
                nmId: p.nmID,
                imtId: p.imtID,
                productName: p.title,
                supplierArticle: p.vendorCode,
                supplierName: seller.name,
                brandName: p.brand,
                size: f.size,
              },
              photoLinks: null,
              video: null,
              wasViewed: answered,
              userName: f.userName,
            };
          }),
        },
        error: false,
        errorText: '',
        additionalErrors: null,
      };
    },
  );

  return app;
}
