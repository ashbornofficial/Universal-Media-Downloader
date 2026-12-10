/**
 * URL-expiry-aware LRU response cache and in-flight request deduplication.
 * Isolated server-side cache module.
 */

import { cacheableForMs } from '../providers/urlExpiry';

export const DEFAULT_CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes
const MAX_CACHE_ENTRIES = 200;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  urls: string[];
}

const cacheStore = new Map<string, CacheEntry<any>>();
const inFlightRequests = new Map<string, Promise<any>>();

function collectUrlsFromPayload(payload: any): string[] {
  if (!payload || typeof payload !== 'object') return [];
  const urls: string[] = [];
  const push = (u: unknown) => {
    if (typeof u === 'string' && u.length > 0) urls.push(u);
  };

  push(payload.url);
  push(payload.downloadUrl);
  push(payload.audioUrl);
  push(payload.musicUrl);

  if (Array.isArray(payload.qualities)) {
    for (const q of payload.qualities) {
      push(q?.url);
    }
  }
  if (Array.isArray(payload.media)) {
    for (const m of payload.media) {
      push(m?.url);
      if (Array.isArray(m?.qualities)) {
        for (const q of m.qualities) push(q?.url);
      }
    }
  }
  if (Array.isArray(payload.images)) {
    for (const img of payload.images) {
      push(img?.url);
    }
  }
  return urls;
}

export function buildResolveCacheKey(url: string, platform?: string): string {
  const plat = (platform || 'auto').toLowerCase();
  const raw = url.trim();
  try {
    const parsed = new URL(raw);
    const trackingParams = [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'share_id',
      'context',
      'ref',
      'ref_source',
      'igsh',
      'igshid',
      'si',
      'feature',
      'fbclid',
      'gclid',
      '_r',
      '_t',
      'is_from_webapp',
      'sender_device',
    ];
    for (const p of trackingParams) {
      parsed.searchParams.delete(p);
    }
    // Canonicalize Reddit post IDs so different post URLs never collide and query params don't mix
    if (plat === 'reddit') {
      const commentId = parsed.pathname.match(/\/comments\/([a-z0-9]+)/i)?.[1];
      if (commentId) {
        return `reddit|post:${commentId.toLowerCase()}`;
      }
      const galleryId = parsed.pathname.match(/\/gallery\/([a-z0-9]+)/i)?.[1];
      if (galleryId) {
        return `reddit|gallery:${galleryId.toLowerCase()}`;
      }
    }
    parsed.hash = '';
    const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
    const search = parsed.searchParams.toString();
    return `${plat}|${parsed.origin.toLowerCase()}${cleanPath}${search ? `?${search}` : ''}`;
  } catch {
    return `${plat}|${raw}`;
  }
}

export function getCachedResult<T = any>(key: string, nowMs: number = Date.now()): T | null {
  const entry = cacheStore.get(key);
  if (!entry) return null;

  if (nowMs >= entry.expiresAt) {
    cacheStore.delete(key);
    return null;
  }

  // Re-verify signed URLs against current clock
  const safeMs = cacheableForMs(entry.urls, entry.expiresAt - nowMs, nowMs);
  if (safeMs <= 0) {
    cacheStore.delete(key);
    return null;
  }

  // Refresh LRU order
  cacheStore.delete(key);
  cacheStore.set(key, entry);
  return entry.value as T;
}

export function setCachedResult<T = any>(
  key: string,
  value: T,
  maxTtlMs: number = DEFAULT_CACHE_TTL_MS,
  nowMs: number = Date.now()
): boolean {
  if (!value || (typeof value === 'object' && (value as any).success === false)) {
    return false;
  }

  const urls = collectUrlsFromPayload(value);
  const ttl = cacheableForMs(urls, maxTtlMs, nowMs);
  if (ttl <= 0) return false;

  if (cacheStore.has(key)) {
    cacheStore.delete(key);
  } else if (cacheStore.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cacheStore.keys().next().value;
    if (oldestKey !== undefined) {
      cacheStore.delete(oldestKey);
    }
  }

  cacheStore.set(key, {
    value,
    expiresAt: nowMs + ttl,
    urls,
  });
  return true;
}

export function clearResponseCache(): void {
  cacheStore.clear();
  inFlightRequests.clear();
}

/**
 * Coalesces simultaneous identical requests so only one upstream extraction runs.
 */
export async function coalesceInFlight<T>(key: string, task: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const promise = task().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, promise);
  return promise;
}
