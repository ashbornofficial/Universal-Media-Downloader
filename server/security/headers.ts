import cors from 'cors';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppConfig } from '../config';

/** API prefixes that stream media and must stay cacheable by the browser (range requests, <video>). */
const CACHEABLE_API_PREFIXES = ['/api/proxy-download', '/api/proxy-image', '/api/youtube-dl', '/api/yt-file', '/api/local-audio'];

const PROD_CSP = [
  "default-src 'self'",
  // The app ships one tiny inline bootstrap script (theme flash prevention) so 'unsafe-inline' is required.
  "script-src 'self' 'unsafe-inline' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "connect-src 'self' blob: https:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

/**
 * Security response headers (defence in depth). The CSP is only sent in production because the
 * Vite dev server needs inline/eval scripts and a websocket for HMR.
 */
export function createSecurityHeaders(config: AppConfig): RequestHandler {
  const corp = config.corsOrigins.length > 0 ? 'cross-origin' : 'same-origin';

  return (req: Request, res: Response, next: NextFunction) => {
    res.removeHeader('X-Powered-By');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-XSS-Protection', '0'); // legacy auditor is itself an attack vector; CSP replaces it
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()'
    );
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Cross-Origin-Resource-Policy', corp);

    if (config.isProd) {
      // No `preload`: preloading is a permanent, hard-to-undo commitment the operator should opt into.
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      res.setHeader('Content-Security-Policy', PROD_CSP);
    }

    if (req.path.startsWith('/api/') && !CACHEABLE_API_PREFIXES.some((p) => req.path.startsWith(p))) {
      res.setHeader('Cache-Control', 'no-store');
    }

    next();
  };
}

/**
 * CORS is OFF unless CORS_ORIGINS is set (the bundled frontend is same-origin).
 * Never reflects arbitrary origins and never sends `*`.
 */
export function createCors(config: AppConfig): RequestHandler {
  if (config.corsOrigins.length === 0) {
    return (_req, _res, next) => next();
  }
  const allowed = new Set(config.corsOrigins);
  return cors({
    origin: (origin, cb) => cb(null, !origin || allowed.has(origin)),
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Range', 'Authorization'],
    exposedHeaders: ['Content-Length', 'Content-Range', 'Accept-Ranges', 'X-Cache', 'X-Response-Time'],
    maxAge: 86_400,
  });
}
