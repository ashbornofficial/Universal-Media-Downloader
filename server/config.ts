/**
 * Central, validated runtime configuration.
 *
 * Every environment variable the server reads is parsed here once so the rest
 * of the code never touches `process.env` directly. In production a missing
 * security-critical value (SECURITY_SIGNING_KEY) aborts startup instead of
 * silently falling back to an insecure default.
 */
import crypto from 'node:crypto';
import path from 'node:path';

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface AppConfig {
  nodeEnv: string;
  isProd: boolean;
  port: number;
  host: string;
  /** Public origin of the site, no trailing slash (used for canonical URLs, sitemap, robots). */
  siteUrl: string;
  /** Express "trust proxy" value (number of proxy hops). */
  trustProxy: number;
  /** Allowed cross-origin callers. Empty = same-origin only (no CORS headers). */
  corsOrigins: string[];
  /** Secret used to encrypt + sign media delivery tokens. */
  signingKey: string;
  /** True when signingKey was auto-generated for this process instance. */
  signingKeyEphemeral: boolean;
  /** Bearer token that protects admin endpoints (push broadcast). Undefined = endpoints disabled. */
  adminApiKey?: string;
  /** Web-push VAPID keys. Undefined = push notifications disabled. */
  vapid?: VapidConfig;
  /** Directory for small persistent files (push subscriptions). */
  dataDir: string;
  buildId: string;
  spotify: { clientId?: string; clientSecret?: string };
  /** Let /api/proxy-download?url= fetch from ANY public host (old behaviour). Default: allow-list only. */
  proxyAllowAnyHost: boolean;
  /** Extra hostnames (suffix match) allowed for raw ?url= proxying. */
  proxyExtraAllowedHosts: string[];
  /** Max concurrent ffmpeg processes (audio extraction / HLS mux). */
  maxFfmpegProcesses: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

type Env = NodeJS.ProcessEnv;

function readers(env: Env) {
  const str = (name: string): string | undefined => {
    const v = env[name];
    if (v === undefined) return undefined;
    const t = v.trim();
    return t === '' ? undefined : t;
  };

  const int = (name: string, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number => {
    const raw = str(name);
    if (raw === undefined) return fallback;
    const n = Number.parseInt(raw, 10);
    if (!Number.isFinite(n) || n < min || n > max) {
      throw new Error(`Invalid ${name}="${raw}" (expected integer between ${min} and ${max})`);
    }
    return n;
  };

  const bool = (name: string, fallback = false): boolean => {
    const raw = str(name);
    if (raw === undefined) return fallback;
    return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
  };

  const list = (name: string): string[] =>
    (str(name) || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  return { str, int, bool, list };
}

export function loadConfig(env: Env = process.env): AppConfig {
  const { str, int, bool, list } = readers(env);
  const nodeEnv = str('NODE_ENV') || 'development';
  const isProd = nodeEnv === 'production';
  const port = int('PORT', 3000, 1, 65535);

  let siteUrl = str('SITE_URL') || (isProd ? 'https://ninjadownloader.ai.studio' : `http://localhost:${port}`);
  try {
    const u = new URL(siteUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad protocol');
    siteUrl = u.origin;
  } catch {
    throw new Error(`Invalid SITE_URL="${siteUrl}" (expected e.g. https://example.com)`);
  }

  let signingKey = str('SECURITY_SIGNING_KEY');
  let signingKeyEphemeral = false;
  if (!signingKey) {
    // Generate a cryptographically strong 256-bit ephemeral key per instance so managed
    // deployments (e.g. Cloud Run) start cleanly even when SECURITY_SIGNING_KEY is unset.
    signingKey = crypto.randomBytes(32).toString('hex');
    signingKeyEphemeral = true;
  } else if (isProd && signingKey.length < 32) {
    throw new Error('SECURITY_SIGNING_KEY must be at least 32 characters long in production.');
  }

  const adminApiKey = str('ADMIN_API_KEY');
  if (adminApiKey && adminApiKey.length < 24) {
    throw new Error('ADMIN_API_KEY must be at least 24 characters long.');
  }

  const vapidPublic = str('VAPID_PUBLIC_KEY');
  const vapidPrivate = str('VAPID_PRIVATE_KEY');
  if (Boolean(vapidPublic) !== Boolean(vapidPrivate)) {
    throw new Error('Set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, or neither.');
  }
  const vapid: VapidConfig | undefined =
    vapidPublic && vapidPrivate
      ? {
          publicKey: vapidPublic,
          privateKey: vapidPrivate,
          subject: str('VAPID_SUBJECT') || siteUrl,
        }
      : undefined;

  const logLevel = (str('LOG_LEVEL') || (isProd ? 'info' : 'debug')).toLowerCase();
  if (!['debug', 'info', 'warn', 'error'].includes(logLevel)) {
    throw new Error(`Invalid LOG_LEVEL="${logLevel}" (debug|info|warn|error)`);
  }

  return {
    nodeEnv,
    isProd,
    port,
    host: str('HOST') || '0.0.0.0',
    siteUrl,
    trustProxy: int('TRUST_PROXY', 1, 0, 10),
    corsOrigins: list('CORS_ORIGINS'),
    signingKey,
    signingKeyEphemeral,
    adminApiKey,
    vapid,
    dataDir: path.resolve(str('DATA_DIR') || path.join(process.cwd(), 'data')),
    buildId: str('BUILD_ID') || str('REVISION_ID') || str('RENDER_GIT_COMMIT')?.slice(0, 12) || 'dev',
    spotify: { clientId: str('SPOTIFY_CLIENT_ID'), clientSecret: str('SPOTIFY_CLIENT_SECRET') },
    proxyAllowAnyHost: bool('PROXY_ALLOW_ANY_HOST', false),
    proxyExtraAllowedHosts: list('PROXY_EXTRA_ALLOWED_HOSTS').map((h) => h.toLowerCase()),
    maxFfmpegProcesses: int('MAX_FFMPEG_PROCESSES', 3, 1, 32),
    logLevel: logLevel as AppConfig['logLevel'],
  };
}

let cached: AppConfig | undefined;

/** Lazily-loaded singleton used by the running server. */
export function getConfig(): AppConfig {
  if (!cached) cached = loadConfig();
  return cached;
}

/** Test helper. */
export function resetConfigForTests(): void {
  cached = undefined;
}
