const DEFAULT_API_URL = 'http://localhost:3101';

/** Builds an absolute API URL from NEXT_PUBLIC_API_URL. */
export function apiUrl(path: string, base = process.env.NEXT_PUBLIC_API_URL ?? DEFAULT_API_URL) {
  return new URL(path.replace(/^\/+/, ''), base.endsWith('/') ? base : `${base}/`).toString();
}

export interface ApiResult {
  ok: boolean;
  status: number;
  message: string;
}

const NETWORK_ERROR = 'Сервер недоступен, попробуйте позже';

/** POSTs JSON and returns the API message (the API always sends a human-readable `message`). */
export async function postJson(path: string, body: unknown): Promise<ApiResult> {
  try {
    const res = await fetch(apiUrl(path), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { message?: unknown };
    const message = typeof data.message === 'string' ? data.message : `Ошибка ${res.status}`;
    return { ok: res.ok, status: res.status, message };
  } catch {
    return { ok: false, status: 0, message: NETWORK_ERROR };
  }
}
