/**
 * Signed media URL expiry inspection.
 * Isolated server-side provider module.
 */

const EXPIRY_QUERY_PARAMS = ['x-expires', 'expire', 'expires', 'exp'];
const HEX_EXPIRY_PARAMS = ['oe'];
const PATH_EXPIRY_RE = /\/expire\/(\d{9,13})(?:\/|$)/i;

const MIN_EPOCH_SEC = 1_577_836_800; // 2020-01-01
const MAX_EPOCH_SEC = 4_102_444_800; // 2100-01-01

export const EXPIRY_MARGIN_MS = 20_000;

function toEpochMs(rawSecondsOrMs: number): number | null {
  if (!Number.isFinite(rawSecondsOrMs) || rawSecondsOrMs <= 0) return null;
  const seconds = rawSecondsOrMs > 1e11 ? Math.floor(rawSecondsOrMs / 1000) : rawSecondsOrMs;
  if (seconds < MIN_EPOCH_SEC || seconds > MAX_EPOCH_SEC) return null;
  return seconds * 1000;
}

export function mediaUrlExpiresAt(rawUrl: string | undefined | null): number | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl, 'https://placeholder.local');
  } catch {
    return null;
  }

  // If this is a proxied URL (/api/proxy-download?url=...), inspect the inner URL
  const nestedUrl = parsed.searchParams.get('url');
  if (nestedUrl && /^https?:\/\//i.test(nestedUrl)) {
    const innerExpiry = mediaUrlExpiresAt(nestedUrl);
    if (innerExpiry !== null) return innerExpiry;
  }

  let earliest: number | null = null;
  const record = (ms: number | null) => {
    if (ms !== null && (earliest === null || ms < earliest)) {
      earliest = ms;
    }
  };

  for (const [key, val] of parsed.searchParams.entries()) {
    const lower = key.toLowerCase();
    if (EXPIRY_QUERY_PARAMS.includes(lower)) {
      if (/^\d+$/.test(val)) {
        record(toEpochMs(Number(val)));
      }
    } else if (HEX_EXPIRY_PARAMS.includes(lower)) {
      if (/^[0-9a-f]{7,10}$/i.test(val)) {
        record(toEpochMs(parseInt(val, 16)));
      }
    }
  }

  const pathMatch = parsed.pathname.match(PATH_EXPIRY_RE);
  if (pathMatch?.[1]) {
    record(toEpochMs(Number(pathMatch[1])));
  }

  return earliest;
}

export function cacheableForMs(
  urls: Array<string | undefined | null>,
  maxTtlMs: number,
  nowMs: number = Date.now()
): number {
  let ttl = maxTtlMs;
  for (const u of urls) {
    const expiresAt = mediaUrlExpiresAt(u);
    if (expiresAt === null) continue;
    const remaining = expiresAt - nowMs - EXPIRY_MARGIN_MS;
    if (remaining <= 0) return 0;
    if (remaining < ttl) ttl = remaining;
  }
  return Math.max(0, ttl);
}
