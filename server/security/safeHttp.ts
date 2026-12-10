import http from 'node:http';
import https from 'node:https';
import { isSafeUpstreamUrl, safeLookup, verifyDnsSafety } from './ssrfGuard';

/**
 * Shared outbound HTTP plumbing.
 *
 * - `safeHttpAgent` / `safeHttpsAgent`: keep-alive agents whose DNS lookup refuses private IPs.
 * - `installSafeGlobalDispatcher()`: same protection for the global `fetch()` (undici).
 * - `safeFetch()`: fetch that follows redirects MANUALLY and re-validates every hop, because a
 *   public URL can 302 to http://127.0.0.1 or a cloud-metadata address.
 */

const agentOptions = {
  keepAlive: true,
  keepAliveMsecs: 30_000,
  maxSockets: 128,
  maxFreeSockets: 32,
  timeout: 30_000,
  family: 4,
  lookup: safeLookup,
} as const;

export const safeHttpsAgent = new https.Agent({ ...agentOptions });
export const safeHttpAgent = new http.Agent({ ...agentOptions });

let dispatcherInstalled = false;

/**
 * Make every global `fetch()` use the SSRF-safe DNS lookup. Idempotent.
 * `undici` is loaded lazily so modules that merely import safeFetch() stay light (and testable).
 */
export async function installSafeGlobalDispatcher(): Promise<void> {
  if (dispatcherInstalled) return;
  const { Agent, setGlobalDispatcher } = await import('undici');
  setGlobalDispatcher(
    new Agent({
      connect: { lookup: safeLookup, timeout: 10_000 },
      keepAliveTimeout: 30_000,
    })
  );
  dispatcherInstalled = true;
}

export interface SafeFetchOptions extends Omit<RequestInit, 'redirect' | 'signal'> {
  timeoutMs?: number;
  maxRedirects?: number;
}

export interface SafeFetchResult {
  response: Response;
  /** URL of the final response after following redirects. */
  url: string;
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/**
 * fetch() with a hard timeout and manual, validated redirect following.
 * Throws if the initial URL or any redirect target is not a safe upstream URL.
 */
export async function safeFetch(rawUrl: string, opts: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const { timeoutMs = 10_000, maxRedirects = 5, ...init } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let current = rawUrl;
    let method = init.method || 'GET';
    let body = init.body;

    for (let hop = 0; hop <= maxRedirects; hop++) {
      // Syntax check + DNS check (belt and braces next to the connect-time safeLookup).
      if (!isSafeUpstreamUrl(current) || !(await verifyDnsSafety(current))) {
        throw new Error('Blocked or invalid upstream URL');
      }
      const response = await fetch(current, {
        ...init,
        method,
        body,
        redirect: 'manual',
        signal: controller.signal,
      });

      const location = response.headers.get('location');
      if (REDIRECT_STATUS.has(response.status) && location) {
        await response.body?.cancel().catch(() => {});
        current = new URL(location, current).href;
        if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
          method = 'GET';
          body = undefined;
        }
        continue;
      }
      return { response, url: current };
    }
    throw new Error('Too many redirects');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Read a response body into memory but abort once `maxBytes` is exceeded.
 * Returns null when the cap is hit (caller decides how to react).
 */
export async function readBodyCapped(response: Response, maxBytes: number): Promise<Buffer | null> {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock?.();
  }
  return Buffer.concat(chunks, total);
}
