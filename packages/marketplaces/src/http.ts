import { MarketplaceError } from './errors.js';

export interface HttpRequest {
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  timeoutMs: number;
  /** Short name for error messages, e.g. "wb content ping". */
  label: string;
}

export interface HttpResponse {
  status: number;
  headers: Headers;
  body: unknown;
}

/** One request with a timeout. Maps failures to MarketplaceError without leaking headers. */
export async function sendRequest(req: HttpRequest): Promise<HttpResponse> {
  let res: Response;
  try {
    res = await fetch(req.url, {
      method: req.method,
      headers: {
        accept: 'application/json',
        ...req.headers,
        ...(req.body ? { 'content-type': 'application/json' } : {}),
      },
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
      signal: AbortSignal.timeout(req.timeoutMs),
      redirect: 'error',
    });
  } catch (error) {
    const reason =
      error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network error';
    throw new MarketplaceError('unavailable', `${req.label}: ${reason}`);
  }

  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (res.ok) return { status: res.status, headers: res.headers, body };

  const status = res.status;
  if (status === 401 || status === 403) {
    throw new MarketplaceError('auth', `${req.label}: key rejected (${status})`, status);
  }
  if (status === 429) {
    const retry = Number(res.headers.get('x-ratelimit-retry') ?? res.headers.get('retry-after'));
    throw new MarketplaceError(
      'rate_limit',
      `${req.label}: rate limited`,
      status,
      Number.isFinite(retry) && retry > 0 ? retry : undefined,
    );
  }
  if (status >= 500) {
    throw new MarketplaceError('unavailable', `${req.label}: server error ${status}`, status);
  }
  throw new MarketplaceError('bad_request', `${req.label}: request rejected (${status})`, status);
}
