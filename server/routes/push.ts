import type { Express } from 'express';
import express from 'express';
import webpush from 'web-push';
import type { AppConfig } from '../config';
import { log } from '../logger';
import { requireAdmin } from '../security/adminAuth';
import { pushLimiter } from '../security/rateLimiter';
import { safeHttpsAgent } from '../security/safeHttp';
import { PushStore, parseSubscription } from '../services/pushStore';

const BATCH_SIZE = 50;

/**
 * Web-push endpoints.
 *  - GET  /api/push/public-key  -> VAPID public key for the browser (404 when push is not configured)
 *  - POST /api/push/subscribe   -> public, validated + rate limited
 *  - POST /api/push/send        -> ADMIN ONLY (Authorization: Bearer $ADMIN_API_KEY)
 */
export function registerPushRoutes(app: Express, config: AppConfig): void {
  if (!config.vapid) {
    log.info('Push notifications disabled (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY not set)');
    app.all('/api/push/*', (_req, res) => {
      res.status(404).json({ success: false, error: 'Push notifications are not enabled' });
    });
    return;
  }

  const { publicKey, privateKey, subject } = config.vapid;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  const store = new PushStore(config.dataDir);
  const jsonBody = express.json({ limit: '8kb' });

  app.get('/api/push/public-key', (_req, res) => {
    res.json({ success: true, publicKey });
  });

  app.post('/api/push/subscribe', pushLimiter, jsonBody, (req, res) => {
    const sub = parseSubscription(req.body);
    if (!sub) return res.status(400).json({ success: false, error: 'Invalid subscription' });
    if (!store.add(sub)) return res.status(503).json({ success: false, error: 'Subscription limit reached' });
    return res.status(201).json({ success: true });
  });

  app.post('/api/push/send', requireAdmin(config.adminApiKey), jsonBody, async (req, res) => {
    const title = String(req.body?.title || 'New Update Available!').slice(0, 100);
    const body = String(req.body?.body || 'Check out the latest features.').slice(0, 300);
    let url = String(req.body?.url || '/');
    // Only same-site paths: a notification must not be able to send people to arbitrary sites.
    if (!url.startsWith('/') || url.startsWith('//')) url = '/';
    const payload = JSON.stringify({ title, body, url });

    const subs = store.list();
    const gone: string[] = [];
    let sent = 0;
    let failed = 0;

    for (let i = 0; i < subs.length; i += BATCH_SIZE) {
      const batch = subs.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (sub) => {
          try {
            await webpush.sendNotification(sub, payload, { TTL: 86_400, timeout: 10_000, agent: safeHttpsAgent });
            sent++;
          } catch (err: any) {
            failed++;
            if (err?.statusCode === 404 || err?.statusCode === 410) gone.push(sub.endpoint);
          }
        })
      );
    }

    store.removeMany(gone);
    log.info('Push broadcast finished', { sent, failed, removed: gone.length });
    res.json({ success: true, sent, failed, removed: gone.length });
  });
}
