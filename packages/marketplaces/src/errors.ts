/**
 * Errors from marketplace clients. Messages never contain the API key or request headers,
 * so they are safe to log.
 */
export type MarketplaceErrorKind = 'auth' | 'rate_limit' | 'unavailable' | 'bad_request';

export class MarketplaceError extends Error {
  constructor(
    readonly kind: MarketplaceErrorKind,
    message: string,
    readonly status?: number,
    /** For rate_limit: seconds to wait (WB X-Ratelimit-Retry). */
    readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'MarketplaceError';
  }

  /** 429 and 5xx/network problems are temporary: retry later. 401/400 are not. */
  get retryable(): boolean {
    return this.kind === 'rate_limit' || this.kind === 'unavailable';
  }
}
