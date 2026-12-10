import rateLimit from 'express-rate-limit';
import type { Request, Response } from 'express';

/**
 * Tiered per-IP rate limiting. Counters live in process memory, so with several instances
 * the effective limit is per instance – put a shared store (Redis) or a CDN/WAF in front if you scale out.
 */

const WINDOW_MS = 60_000;

// Protects the extraction engine and the third-party providers behind it.
export const extractionLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: 'Too many requests. Please wait a moment before downloading again.',
      retryAfter: 30,
    });
  },
});

// Media delivery: generous because <video> issues many byte-range requests while seeking.
export const deliveryLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 600,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({ error: 'Download stream rate limit exceeded. Please retry in a few seconds.' });
  },
});

// Auxiliary endpoints (lyrics, file-size, version...).
export const generalApiLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({ success: false, message: 'Rate limit exceeded for auxiliary API calls.' });
  },
});

// Push subscription endpoint: very few legitimate calls per client.
export const pushLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({ success: false, error: 'Too many requests' });
  },
});
