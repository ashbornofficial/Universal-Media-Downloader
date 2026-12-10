/**
 * Bounded retry with exponential backoff + jitter and non-null promise racing.
 * Isolated server-side provider module.
 */

export interface RetryOptions {
  retries?: number;
  baseDelayMs?: number;
  maxRetryAfterMs?: number;
  isRetryable?: (error: unknown) => boolean;
}

const TRANSIENT_CODES = new Set([
  'ECONNABORTED',
  'ETIMEDOUT',
  'ECONNRESET',
  'EAI_AGAIN',
  'ENOTFOUND',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);

export function isTransientError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as Record<string, any>;

  const status = err.status ?? err.statusCode ?? err.response?.status;
  if (typeof status === 'number') {
    return status === 408 || status === 429 || (status >= 500 && status <= 599);
  }

  const code = String(err.code || err.cause?.code || '').toUpperCase();
  if (code && TRANSIENT_CODES.has(code)) return true;

  const name = String(err.name || '');
  if (name === 'AbortError' || name === 'TimeoutError') return true;

  const message = String(err.message || '').toLowerCase();
  return (
    message.includes('timeout') ||
    message.includes('timed out') ||
    message.includes('econnreset') ||
    message.includes('socket hang up') ||
    message.includes('network error') ||
    message.includes('fetch failed')
  );
}

function parseRetryAfterMs(error: unknown, maxMs: number): number | null {
  if (!error || typeof error !== 'object') return null;
  const headers = (error as any).response?.headers;
  if (!headers) return null;
  const raw =
    typeof headers.get === 'function'
      ? headers.get('retry-after')
      : headers['retry-after'] ?? headers['Retry-After'];
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, maxMs);
  }
  return null;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const retries = options.retries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 300;
  const maxRetryAfterMs = options.maxRetryAfterMs ?? 5_000;
  const isRetryable = options.isRetryable ?? isTransientError;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt >= retries || !isRetryable(error)) {
        throw error;
      }
      const retryAfter = parseRetryAfterMs(error, maxRetryAfterMs);
      const jitter = Math.floor(Math.random() * baseDelayMs);
      const delay = retryAfter ?? baseDelayMs * Math.pow(2, attempt) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

export async function firstResult<T>(
  tasks: Array<() => Promise<T | null | undefined>>
): Promise<T | null> {
  if (tasks.length === 0) return null;

  return new Promise<T | null>((resolve) => {
    let settled = false;
    let remaining = tasks.length;

    const finishOne = () => {
      remaining -= 1;
      if (!settled && remaining <= 0) {
        settled = true;
        resolve(null);
      }
    };

    for (const task of tasks) {
      Promise.resolve()
        .then(() => task())
        .then((res) => {
          if (!settled && res !== null && res !== undefined) {
            settled = true;
            resolve(res);
          } else {
            finishOne();
          }
        })
        .catch(() => {
          finishOne();
        });
    }
  });
}
