import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { DeepSeekClient } from '../core/deepseek.js';
import { AiQuotaService } from './ai-quota.js';
import { ReviewsController } from './reviews.controller.js';
import { DEEPSEEK, ReviewsService } from './reviews.service.js';

@Module({
  imports: [AuthModule],
  controllers: [ReviewsController],
  exports: [DEEPSEEK],
  providers: [
    {
      provide: DEEPSEEK,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new DeepSeekClient({
          apiUrl: config.DEEPSEEK_API_URL,
          apiKey: config.DEEPSEEK_API_KEY,
          model: config.DEEPSEEK_MODEL,
          timeoutMs: config.DEEPSEEK_TIMEOUT_MS,
        }),
    },
    AiQuotaService,
    ReviewsService,
  ],
})
export class ReviewsModule {}
