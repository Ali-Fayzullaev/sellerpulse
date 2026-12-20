import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from './config.js';
import { requestLogger } from './core/request-logger.js';

/**
 * Answers hold private data: browsers and proxies must not cache them, and
 * JSON must not be sniffed as HTML or shown in a frame.
 */
function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
}

/** Shared by main.ts and e2e tests, so tests run the same app as production. */
export function configureApp(app: INestApplication, config: AppConfig): void {
  const expressApp = app as NestExpressApplication;
  expressApp.use(requestLogger);
  expressApp.use(cookieParser());
  expressApp.disable('x-powered-by');
  if (config.TRUST_PROXY > 0) expressApp.set('trust proxy', config.TRUST_PROXY);
  expressApp.use(securityHeaders);
  expressApp.enableCors({ origin: config.WEB_ORIGIN, credentials: true });
  expressApp.enableShutdownHooks();
}
