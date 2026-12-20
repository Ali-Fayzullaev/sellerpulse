import { z } from 'zod';

export const scopeSchema = z.object({ shopId: z.uuid().optional() });
export const goalQuerySchema = scopeSchema.extend({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[012])$/),
});
export const goalSchema = goalQuerySchema.extend({
  revenue: z.number().int().min(0).max(1e12),
  sales: z.number().int().min(0).max(1e9),
});
export type Goal = z.infer<typeof goalSchema>;
const price = z.number().positive().max(1e9).multipleOf(0.01);
export const priceSchema = z.object({
  date: z.iso.date(),
  rival: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[^\p{Cc};]+$/u),
  own: price,
  price,
});
export type Quote = z.infer<typeof priceSchema>;
export const quoteBatchSchema = z
  .object({
    productId: z.uuid(),
    rows: z.array(priceSchema).min(1).max(200),
  })
  .refine(
    ({ rows }) => new Set(rows.map((q) => q.date + q.rival.toLowerCase())).size === rows.length,
  );
export type QuoteBatch = z.infer<typeof quoteBatchSchema>;
export type PriceProduct = {
  id: string;
  shopId: string;
  externalId: string;
  article: string;
  title: string;
  imageUrl: string | null;
};
export type Observation = Quote & { id: string };
