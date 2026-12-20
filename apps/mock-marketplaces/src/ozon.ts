import Fastify from 'fastify';
import { healthResponse } from '@sellerpulse/shared';

const titles = [
  'Футболка сиреневая',
  'Носки спортивные',
  'Кружка коралловая',
  'Рюкзак городской',
  'Шапка вязаная',
  'Чехол для телефона',
];
const products = titles.map((name, i) => ({
  name,
  sku: String(7000 + i),
  offer_id: 'OZ-' + (100 + i),
  id: String(9000 + i),
  primary_image: [],
}));
const day = 86400000;

export function buildOzonServer() {
  const app = Fastify({ logger: false, forceCloseConnections: true });
  app.get('/health', async () => healthResponse('mock-ozon'));
  app.addHook('preHandler', async (req, reply) => {
    if (
      req.method === 'POST' &&
      (req.headers['client-id'] !== '123456' || req.headers['api-key'] !== 'ozon-demo-key-0001')
    )
      return reply.code(403).send({ code: 7 });
  });
  app.post<{ Body: { last_id: string; limit: number } }>('/v3/product/list', async ({ body }) => {
    const start = Number(body.last_id);
    const items = products
      .slice(start, start + Math.min(body.limit, 3))
      .map((p) => ({ product_id: p.id, offer_id: p.offer_id }));
    return { result: { items, last_id: items.length ? String(start + items.length) : '' } };
  });
  app.post<{ Body: { product_id: string[] } }>('/v3/product/info/list', async ({ body }) => ({
    items: products.filter((p) => body.product_id.includes(p.id)),
  }));
  app.post('/v4/product/info/stocks', async () => ({
    cursor: '',
    items: products.map((p, i) => ({
      offer_id: p.offer_id,
      stocks: [{ sku: p.sku, type: 'fbo', present: [40, 2, 0, 15, 5, 28][i], reserved: 0 }],
    })),
  }));
  for (const [model, path] of [
    ['fbo', '/v3/posting/fbo/list'],
    ['fbs', '/v4/posting/fbs/list'],
  ] as const) {
    app.post<{ Body: { cursor: string; filter: { since: string; to: string } } }>(
      path,
      async ({ body }) => {
        const since = Date.parse(body.filter.since),
          to = Date.parse(body.filter.to);
        const step = model === 'fbo' ? day / 5 : day / 3;
        const first = body.cursor ? Number(body.cursor) : Math.ceil(since / step);
        const postings = [];
        let i = first;
        while (i * step <= to && postings.length < 80) {
          const p = products[i % 6]!;
          const status =
            i % 11 === 0 ? 'cancelled' : i * step + day <= to ? 'delivered' : 'delivering';
          postings.push({
            posting_number: model + i,
            status,
            created_at: new Date(i * step).toISOString(),
            status_changed_at: new Date(
              i * step + (status === 'delivered' ? day : 0),
            ).toISOString(),
            products: [
              {
                sku: p.sku,
                quantity: i % 7 ? 1 : 2,
                price: { amount: String([1390, 390, 690, 3990, 890, 590][i % 6]), currency: 'RUB' },
              },
            ],
          });
          i++;
        }
        return { postings, cursor: String(i), has_next: i * step <= to };
      },
    );
  }
  app.post('/v2/review/list', async () => ({
    has_next: false,
    last_id: '',
    reviews: products.map((p, i) => ({
      id: 'r' + p.id,
      sku: p.sku,
      rating: i === 1 ? 2 : 5,
      text: i === 1 ? 'Размер меньше ожидаемого.' : 'Приятный цвет, покупкой довольны!',
      published_at: new Date((Math.floor(Date.now() / day) - i) * day).toISOString(),
      comments_amount: 0,
    })),
  }));
  return app;
}
