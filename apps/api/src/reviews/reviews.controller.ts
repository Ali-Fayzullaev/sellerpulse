import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  createDraftSchema,
  reviewsQuerySchema,
  type AiQuota,
  type CreateDraftInput,
  type CreateDraftResponse,
  type ReviewsQuery,
  type ReviewsResponse,
} from '@sellerpulse/shared';
import { AuthGuard, CurrentUserId } from '../auth/auth.guard.js';
import { ZodValidationPipe } from '../core/zod-validation.pipe.js';
import { ReviewsService } from './reviews.service.js';

@Controller()
@UseGuards(AuthGuard)
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('reviews')
  list(
    @CurrentUserId() userId: string,
    @Query(new ZodValidationPipe(reviewsQuerySchema)) query: ReviewsQuery,
  ): Promise<ReviewsResponse> {
    return this.reviews.list(userId, query);
  }

  @Get('ai/quota')
  quota(@CurrentUserId() userId: string): Promise<AiQuota> {
    return this.reviews.quotaFor(userId);
  }

  @Post('reviews/:id/draft')
  @HttpCode(200)
  draft(
    @CurrentUserId() userId: string,
    @Param('id', new ParseUUIDPipe({ version: '4', errorHttpStatusCode: 404 })) reviewId: string,
    @Body(new ZodValidationPipe(createDraftSchema)) body: CreateDraftInput,
  ): Promise<CreateDraftResponse> {
    return this.reviews.createDraft(userId, reviewId, body);
  }
}
