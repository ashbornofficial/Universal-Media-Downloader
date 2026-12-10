import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/** Constant-time string comparison that does not leak length via early return. */
export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Express middleware requiring `Authorization: Bearer <ADMIN_API_KEY>`.
 * When no key is configured the endpoint is disabled entirely (404) rather than left open.
 */
export function requireAdmin(adminApiKey: string | undefined) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!adminApiKey) {
      res.status(404).json({ success: false, error: 'Not found' });
      return;
    }
    const header = req.headers.authorization || '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match || !safeEqual(match[1].trim(), adminApiKey)) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }
    next();
  };
}
