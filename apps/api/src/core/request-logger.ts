import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const logger = new Logger('HTTP');

/**
 * One line per request: method, path, status, time. Never headers or bodies:
 * they carry passwords, tokens and marketplace API keys.
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const started = performance.now();
  res.on('finish', () => {
    const path = req.originalUrl.split('?')[0];
    logger.log(
      `${req.method} ${path} ${res.statusCode} ${Math.round(performance.now() - started)}ms`,
    );
  });
  next();
}
