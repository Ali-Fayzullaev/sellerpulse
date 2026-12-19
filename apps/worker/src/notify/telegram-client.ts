/*
 * Minimal Telegram Bot API client: getUpdates and sendMessage.
 * Docs: https://core.telegram.org/bots/api#making-requests (checked 2026-12, see docs/telegram-api.md).
 *
 * The bot token is part of the request URL, so the URL never goes into errors or logs.
 */

export interface TelegramUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  username?: string;
}

export interface TelegramChat {
  /** Up to 52 significant bits: fits a JS number exactly. Stored as bigint in the DB. */
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  username?: string;
  first_name?: string;
}

export interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  date: number;
  text?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
}

export type TelegramErrorKind =
  'rate_limit' | 'blocked' | 'conflict' | 'auth' | 'bad_request' | 'server' | 'network';

export class TelegramError extends Error {
  constructor(
    readonly kind: TelegramErrorKind,
    message: string,
    readonly status?: number,
    readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'TelegramError';
  }
}

interface ApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number };
}

export interface TelegramClientOptions {
  apiUrl: string;
  token: string;
  timeoutMs?: number;
}

export class TelegramClient {
  private readonly base: string;
  private readonly timeoutMs: number;

  constructor(private readonly options: TelegramClientOptions) {
    this.base = options.apiUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  /** Long polling: waits up to timeoutSec for new updates. */
  getUpdates(offset: number | undefined, timeoutSec: number, signal?: AbortSignal) {
    return this.call<TelegramUpdate[]>(
      'getUpdates',
      { offset, timeout: timeoutSec, allowed_updates: ['message'] },
      // The HTTP request must outlive the long poll itself.
      (timeoutSec + 10) * 1000,
      signal,
    );
  }

  /** Plain text, no parse_mode: user texts (reviews) need no escaping. */
  sendMessage(chatId: number | bigint, text: string) {
    return this.call<TelegramMessage>('sendMessage', {
      chat_id: Number(chatId),
      text: text.length > 4096 ? `${text.slice(0, 4095)}…` : text,
      link_preview_options: { is_disabled: true },
    });
  }

  private async call<T>(
    method: string,
    params: Record<string, unknown>,
    timeoutMs = this.timeoutMs,
    signal?: AbortSignal,
  ): Promise<T> {
    const timeout = AbortSignal.timeout(timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${this.base}/bot${this.options.token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (error) {
      const reason =
        error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network error';
      throw new TelegramError('network', `Telegram ${method}: ${reason}`);
    }

    const body = (await res.json().catch(() => null)) as ApiResponse<T> | null;
    if (res.ok && body?.ok) return body.result as T;

    const status = body?.error_code ?? res.status;
    // Telegram descriptions say what went wrong and never contain the token.
    const description = body?.description?.slice(0, 200) ?? `HTTP ${res.status}`;
    const message = `Telegram ${method}: ${description}`;
    if (status === 429) {
      throw new TelegramError('rate_limit', message, status, body?.parameters?.retry_after ?? 5);
    }
    if (status === 403) throw new TelegramError('blocked', message, status);
    if (status === 409) throw new TelegramError('conflict', message, status);
    if (status === 401 || status === 404) throw new TelegramError('auth', message, status);
    if (status >= 500) throw new TelegramError('server', message, status);
    throw new TelegramError('bad_request', message, status);
  }
}
