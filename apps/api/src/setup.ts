import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { AppConfig } from './config.js';
import { requestLogger } from './core/request-logger.js';

/** Shared by main.ts and e2e tests, so tests run the same app as production. */
export function configureApp(app: INestApplication, config: AppConfig): void {
  const expressApp = app as NestExpressApplication;
  expressApp.use(requestLogger);
  expressApp.use(cookieParser());
  expressApp.disable('x-powered-by');
  expressApp.enableCors({ origin: config.WEB_ORIGIN, credentials: true });
  expressApp.enableShutdownHooks();
}
