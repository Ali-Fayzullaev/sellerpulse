import { z } from 'zod';
import { marketplaceSchema } from './marketplace.js';

/** API keys are opaque strings; only basic sanity checks here. */
const apiKeySchema = z
  .string()
  .trim()
  .min(8, 'Ключ слишком короткий')
  .max(4096, 'Ключ слишком длинный');

export const connectShopSchema = z.discriminatedUnion('marketplace', [
  z.object({ marketplace: z.literal('WB'), apiKey: apiKeySchema }),
  z.object({
    marketplace: z.literal('OZON'),
    clientId: z
      .string()
      .trim()
      .regex(/^\d{1,20}$/, 'Client-Id — это число'),
    apiKey: apiKeySchema,
  }),
]);
export type ConnectShopInput = z.infer<typeof connectShopSchema>;

export const shopStatusSchema = z.enum(['ACTIVE', 'INVALID_KEY']);

export const syncEntitySchema = z.enum(['PRODUCTS', 'STOCKS', 'ORDERS', 'REVIEWS']);
export type SyncEntity = z.infer<typeof syncEntitySchema>;
export const syncStatusSchema = z.enum(['IDLE', 'RUNNING', 'OK', 'ERROR']);
export type SyncStatus = z.infer<typeof syncStatusSchema>;

/** Last sync of one kind of data, shown next to the shop. */
export const shopSyncSchema = z.object({
  entity: syncEntitySchema,
  status: syncStatusSchema,
  lastSuccessAt: z.string().nullable(),
  lastError: z.string().nullable(),
  nextRunAt: z.string(),
});
export type ShopSync = z.infer<typeof shopSyncSchema>;

/** What the API returns about a shop. Never contains the key. */
export const shopResponseSchema = z.object({
  id: z.uuid(),
  marketplace: marketplaceSchema,
  name: z.string(),
  status: shopStatusSchema,
  scopes: z.array(z.string()),
  createdAt: z.string(),
  sync: z.array(shopSyncSchema),
});
export type ShopResponse = z.infer<typeof shopResponseSchema>;
