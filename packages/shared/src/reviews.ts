import { z } from 'zod';
import { marketplaceSchema } from './marketplace.js';

/** AI drafts per user per calendar day in the user's timezone. */
export const AI_DAILY_LIMIT_DEFAULT = 20;
/** A draft longer than this is cut: replies on marketplaces are short. */
export const DRAFT_MAX_LENGTH = 1000;

export const reviewsQuerySchema = z.object({
  shopId: z.uuid({ version: 'v4', error: 'Неверный id магазина' }).optional(),
  /** "1,2" = ratings 1 and 2. */
  rating: z
    .string()
    .regex(/^[1-5](,[1-5])*$/, 'Оценки через запятую, от 1 до 5')
    .transform((v) => [...new Set(v.split(',').map(Number))])
    .optional(),
  answered: z.enum(['yes', 'no']).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ReviewsQuery = z.infer<typeof reviewsQuerySchema>;

export const reviewDraftSchema = z.object({
  text: z.string(),
  createdAt: z.iso.datetime(),
});
export type ReviewDraftView = z.infer<typeof reviewDraftSchema>;

export const reviewItemSchema = z.object({
  id: z.uuid(),
  shopId: z.uuid(),
  shopName: z.string(),
  marketplace: marketplaceSchema,
  productExternalId: z.string(),
  productName: z.string(),
  imageUrl: z.string().nullable(),
  rating: z.number().int(),
  text: z.string(),
  pros: z.string(),
  cons: z.string(),
  authorName: z.string(),
  answered: z.boolean(),
  answerText: z.string().nullable(),
  publishedAt: z.iso.datetime(),
  draft: reviewDraftSchema.nullable(),
});
export type ReviewItem = z.infer<typeof reviewItemSchema>;

export const reviewsResponseSchema = z.object({
  items: z.array(reviewItemSchema),
  nextCursor: z.string().nullable(),
});
export type ReviewsResponse = z.infer<typeof reviewsResponseSchema>;

export const aiQuotaSchema = z.object({
  limit: z.number().int(),
  used: z.number().int(),
  remaining: z.number().int(),
  /** Next local midnight, when the counter starts again. */
  resetsAt: z.iso.datetime(),
});
export type AiQuota = z.infer<typeof aiQuotaSchema>;

export const createDraftSchema = z
  .object({
    /** true: write a new variant even if a draft exists (spends the limit). */
    regenerate: z.boolean().default(false),
  })
  .strict();
export type CreateDraftInput = z.infer<typeof createDraftSchema>;

export const createDraftResponseSchema = z.object({
  draft: reviewDraftSchema,
  quota: aiQuotaSchema,
  /** false when an existing draft was returned and the limit was not spent. */
  generated: z.boolean(),
});
export type CreateDraftResponse = z.infer<typeof createDraftResponseSchema>;
