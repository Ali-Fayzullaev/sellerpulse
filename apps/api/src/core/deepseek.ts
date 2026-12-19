/*
 * DeepSeek chat completions, non-streaming.
 * Docs: https://api-docs.deepseek.com/api/create-chat-completion (checked 2026-12, see docs/deepseek-api.md).
 * The key goes only into the Authorization header; it never appears in errors or logs.
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** config: our key or balance is wrong (401/402); unavailable: try later; filtered: no usable answer. */
export type AiErrorKind = 'config' | 'unavailable' | 'filtered';

export class AiError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

interface CompletionResponse {
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
}

export interface DeepSeekOptions {
  apiUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
}

export class DeepSeekClient {
  constructor(private readonly o: DeepSeekOptions) {}

  get model(): string {
    return this.o.model;
  }

  get configured(): boolean {
    return this.o.apiKey.length > 0;
  }

  async complete(
    messages: ChatMessage[],
    options: { maxTokens: number; temperature: number },
  ): Promise<string> {
    if (!this.configured) throw new AiError('config', 'DEEPSEEK_API_KEY is not set');
    let res: Response;
    try {
      res = await fetch(`${this.o.apiUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.o.apiKey}`,
        },
        body: JSON.stringify({
          model: this.o.model,
          messages,
          max_tokens: options.maxTokens,
          temperature: options.temperature,
          stream: false,
          // A short reply needs no reasoning: faster and cheaper.
          thinking: { type: 'disabled' },
        }),
        signal: AbortSignal.timeout(this.o.timeoutMs),
      });
    } catch (error) {
      const reason =
        error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network';
      throw new AiError('unavailable', `DeepSeek ${reason}`);
    }

    if (res.status === 401 || res.status === 402) {
      throw new AiError('config', `DeepSeek ${res.status}`);
    }
    if (!res.ok) throw new AiError('unavailable', `DeepSeek ${res.status}`);

    // The API may send empty lines before the JSON while it works; JSON.parse skips them.
    const body = (await res.json().catch(() => null)) as CompletionResponse | null;
    const choice = body?.choices?.[0];
    const content = choice?.message?.content?.trim() ?? '';
    if (!content || choice?.finish_reason === 'content_filter') {
      throw new AiError(
        'filtered',
        `DeepSeek gave no usable answer (${choice?.finish_reason ?? 'none'})`,
      );
    }
    return content;
  }
}
