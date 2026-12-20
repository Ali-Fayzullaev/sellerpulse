import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { PrismaClient } from '@sellerpulse/db';
import type {
  AiQuota,
  CreateDraftInput,
  CreateDraftResponse,
  ReviewItem,
  ReviewsQuery,
  ReviewsResponse,
} from '@sellerpulse/shared';
import type { Redis } from 'ioredis';
import { AiError, DeepSeekClient } from '../core/deepseek.js';
import { CLOCK, PRISMA, REDIS, type Clock } from '../core/tokens.js';
import { AiQuotaService } from './ai-quota.js';
import { buildDraftMessages, tidyDraft } from './prompt.js';

export const DEEPSEEK = Symbol('DEEPSEEK');

/** One draft per review at a time: a double click does not spend the limit twice. */
const DRAFT_LOCK_SEC = 90;

interface CursorValue {
  publishedAt: Date;
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function encodeReviewCursor({ publishedAt, id }: CursorValue): string {
  return Buffer.from(`${publishedAt.toISOString()}|${id}`).toString('base64url');
}

export function decodeReviewCursor(cursor: string): CursorValue | null {
  const [iso, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const publishedAt = new Date(iso ?? '');
  if (Number.isNaN(publishedAt.getTime()) || !id || !UUID.test(id)) return null;
  return { publishedAt, id };
}

const notFound = () =>
  new NotFoundException({ statusCode: 404, code: 'REVIEW_NOT_FOUND', message: 'Отзыв не найден' });

@Injectable()
export class ReviewsService {
  private readonly logger = new Logger(ReviewsService.name);

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(DEEPSEEK) private readonly ai: DeepSeekClient,
    private readonly quota: AiQuotaService,
  ) {}

  async list(userId: string, query: ReviewsQuery): Promise<ReviewsResponse> {
    const cursor = query.cursor ? decodeReviewCursor(query.cursor) : undefined;
    if (cursor === null) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Неверный курсор страницы',
      });
    }
    const rows = await this.prisma.review.findMany({
      where: {
        // Only reviews of the user's own shops.
        shop: { userId },
        ...(query.shopId ? { shopId: query.shopId } : {}),
        ...(query.rating ? { rating: { in: query.rating } } : {}),
        ...(query.answered ? { answered: query.answered === 'yes' } : {}),
        // Keyset pagination: newest first, stable while new reviews arrive.
        ...(cursor
          ? {
              OR: [
                { publishedAt: { lt: cursor.publishedAt } },
                { publishedAt: cursor.publishedAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      include: {
        shop: { select: { name: true, marketplace: true } },
        draft: { select: { text: true, updatedAt: true } },
      },
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const products = page.length
      ? await this.prisma.product.findMany({
          where: {
            shop: { userId },
            OR: page.map((r) => ({ shopId: r.shopId, externalId: r.productExternalId })),
          },
          select: { shopId: true, externalId: true, imageUrl: true, title: true },
        })
      : [];
    const catalog = new Map(products.map((p) => [p.shopId + ':' + p.externalId, p]));
    return {
      items: page.map((r): ReviewItem => {
        const product = catalog.get(r.shopId + ':' + r.productExternalId);
        return {
          id: r.id,
          shopId: r.shopId,
          shopName: r.shop.name,
          marketplace: r.shop.marketplace,
          productExternalId: r.productExternalId,
          productName:
            r.shop.marketplace === 'OZON' ? (product?.title ?? r.productName) : r.productName,
          imageUrl: product?.imageUrl ?? null,
          rating: r.rating,
          text: r.text,
          pros: r.pros,
          cons: r.cons,
          authorName: r.authorName,
          answered: r.answered,
          answerText: r.answerText,
          publishedAt: r.publishedAt.toISOString(),
          draft: r.draft
            ? { text: r.draft.text, createdAt: r.draft.updatedAt.toISOString() }
            : null,
        };
      }),
      nextCursor: rows.length > query.limit && last ? encodeReviewCursor(last) : null,
    };
  }

  async quotaFor(userId: string): Promise<AiQuota> {
    const { timezone } = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { timezone: true },
    });
    return this.quota.get(userId, timezone);
  }

  /**
   * A reply draft for the seller to read, edit and copy. It is stored for
   * the page and never sent to the marketplace.
   */
  async createDraft(
    userId: string,
    reviewId: string,
    input: CreateDraftInput,
  ): Promise<CreateDraftResponse> {
    const review = await this.prisma.review.findFirst({
      where: { id: reviewId, shop: { userId } },
      select: {
        productName: true,
        rating: true,
        text: true,
        pros: true,
        cons: true,
        draft: { select: { text: true, updatedAt: true } },
        shop: { select: { user: { select: { timezone: true } } } },
      },
    });
    // Someone else's review looks the same as a missing one.
    if (!review) throw notFound();
    const timezone = review.shop.user.timezone;

    if (review.draft && !input.regenerate) {
      return {
        draft: { text: review.draft.text, createdAt: review.draft.updatedAt.toISOString() },
        quota: await this.quota.get(userId, timezone),
        generated: false,
      };
    }

    const lockKey = `ai:lock:${reviewId}`;
    if ((await this.redis.set(lockKey, '1', 'EX', DRAFT_LOCK_SEC, 'NX')) !== 'OK') {
      throw new ConflictException({
        statusCode: 409,
        code: 'DRAFT_IN_PROGRESS',
        message: 'Черновик уже готовится, подождите',
      });
    }
    try {
      const reserved = await this.quota.reserve(userId, timezone);
      if (!reserved) {
        const quota = await this.quota.get(userId, timezone);
        throw new HttpException(
          {
            statusCode: 429,
            code: 'AI_LIMIT_REACHED',
            message: `Лимит черновиков на сегодня исчерпан (${quota.limit})`,
            resetsAt: quota.resetsAt,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      let text: string;
      try {
        text = tidyDraft(
          await this.ai.complete(buildDraftMessages(review), { maxTokens: 600, temperature: 0.7 }),
        );
      } catch (error) {
        await reserved.release();
        if (error instanceof AiError) {
          // Kind and status only: no key, no review text in the log.
          this.logger.warn(
            `AI draft failed for review ${reviewId}: ${error.kind}, ${error.message}`,
          );
          throw new ServiceUnavailableException({
            statusCode: 503,
            code: 'AI_UNAVAILABLE',
            message:
              error.kind === 'filtered'
                ? 'Не получилось написать черновик для этого отзыва, напишите ответ сами'
                : 'Сервис черновиков временно недоступен, попробуйте позже',
          });
        }
        throw error;
      }

      const now = this.clock.now();
      const saved = await this.prisma.reviewDraft.upsert({
        where: { reviewId },
        create: { reviewId, userId, text, model: this.ai.model, createdAt: now, updatedAt: now },
        update: { text, model: this.ai.model, updatedAt: now },
      });
      return {
        draft: { text: saved.text, createdAt: saved.updatedAt.toISOString() },
        quota: reserved.quota,
        generated: true,
      };
    } finally {
      await this.redis.del(lockKey);
    }
  }
}
