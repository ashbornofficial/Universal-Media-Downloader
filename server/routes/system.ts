import type { Express } from 'express';
import type { AppConfig } from '../config';

export const APP_VERSION = '2.6.0';

/** Liveness/readiness + version endpoints (used by Docker/Render health checks and the PWA update prompt). */
export function registerSystemRoutes(app: Express, config: AppConfig): void {
  app.get('/api/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({ success: true, version: APP_VERSION, buildId: config.buildId, timestamp: Date.now() });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ success: true, message: 'API is working', buildId: config.buildId, uptime: Math.round(process.uptime()) });
  });

  app.get('/api/ping', (_req, res) => {
    res.status(200).send('ok');
  });
}
