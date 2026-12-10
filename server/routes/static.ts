import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import type { Express, Request, Response } from 'express';
import type { AppConfig } from '../config';
import { log } from '../logger';
import { renderIndexHtml } from '../services/indexHtml';

const COMPRESSIBLE_EXT = new Set(['.js', '.mjs', '.css', '.svg', '.json', '.html', '.xml', '.txt', '.webmanifest']);
const LONG_CACHE_IMG_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.ico', '.svg']);

interface CompressedCacheEntry {
  br?: Buffer;
  gzip?: Buffer;
  etag: string;
}

/**
 * Picks the best supported content encoding (Brotli > Gzip) from Accept-Encoding.
 */
export function negotiateEncoding(req: Request): 'br' | 'gzip' | null {
  const accept = String(req.headers['accept-encoding'] || '');
  if (/\bbr\b/i.test(accept)) return 'br';
  if (/\bgzip\b/i.test(accept)) return 'gzip';
  return null;
}

/**
 * Sends a text/HTML/XML string compressed with Brotli or Gzip when supported by the client.
 */
export function sendCompressedText(req: Request, res: Response, body: string, contentType: string, status = 200): void {
  const raw = Buffer.from(body, 'utf8');
  res.setHeader('Vary', 'Accept-Encoding');
  res.type(contentType);

  if (raw.length < 1024) {
    res.status(status).send(raw);
    return;
  }

  const enc = negotiateEncoding(req);
  if (enc === 'br') {
    const buf = zlib.brotliCompressSync(raw, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 },
    });
    res.setHeader('Content-Encoding', 'br');
    res.setHeader('Content-Length', String(buf.length));
    res.status(status).end(buf);
    return;
  }

  if (enc === 'gzip') {
    const buf = zlib.gzipSync(raw, { level: 6 });
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(buf.length));
    res.status(status).end(buf);
    return;
  }

  res.status(status).send(raw);
}

/**
 * Serves the SPA. Development uses Vite middleware (HMR); production serves the built `dist/`
 * with Brotli/Gzip compression, long-lived caching for hashed assets, and no caching for SW / HTML.
 */
export async function registerStaticRoutes(app: Express, config: AppConfig): Promise<void> {
  const distPath = path.join(process.cwd(), 'dist');
  const htmlPath = path.join(distPath, 'index.html');

  if (!config.isProd) {
    try {
      // Imported lazily so production installs (no devDependencies) never need `vite`.
      const { createServer } = await import('vite');
      const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
      app.use(vite.middlewares);
      return;
    } catch (err) {
      if (!fs.existsSync(htmlPath)) throw err;
      log.warn('Vite not available; falling back to built dist/ bundle', {}, err);
    }
  }

  if (!fs.existsSync(htmlPath)) {
    throw new Error(`Frontend build not found at ${htmlPath}. Run "npm run build" first.`);
  }
  const template = fs.readFileSync(htmlPath, 'utf8');
  const compressedCache = new Map<string, CompressedCacheEntry>();

  // Serve compressed static text assets (JS/CSS/SVG/JSON) from dist/ with in-memory br/gzip caching
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api/')) return next();

    const ext = path.extname(req.path).toLowerCase();
    if (!COMPRESSIBLE_EXT.has(ext)) return next();

    const enc = negotiateEncoding(req);
    if (!enc) return next();

    const rel = req.path.replace(/^\/+/, '');
    const fullPath = path.resolve(distPath, rel);
    if (!fullPath.startsWith(distPath + path.sep) || !fs.existsSync(fullPath)) return next();

    let stat: fs.Stats;
    try {
      stat = fs.statSync(fullPath);
      if (!stat.isFile() || stat.size < 1024) return next();
    } catch {
      return next();
    }

    const base = path.basename(fullPath);
    const isImmutable = fullPath.includes(`${path.sep}assets${path.sep}`);
    const isNoCache = base === 'sw.js' || base === 'push-sw.js' || base.startsWith('workbox-') || base === 'manifest.json';

    const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}-${enc}"`;
    if (req.headers['if-none-match'] === etag) {
      res.setHeader('ETag', etag);
      res.setHeader('Vary', 'Accept-Encoding');
      return res.status(304).end();
    }

    let entry = compressedCache.get(fullPath);
    if (!entry || entry.etag !== etag) {
      const raw = fs.readFileSync(fullPath);
      entry = { etag };
      if (enc === 'br') {
        entry.br = zlib.brotliCompressSync(raw, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: isImmutable ? 7 : 5 },
        });
      } else {
        entry.gzip = zlib.gzipSync(raw, { level: 6 });
      }
      if (compressedCache.size > 150) compressedCache.clear();
      compressedCache.set(fullPath, entry);
    } else if (!entry[enc]) {
      const raw = fs.readFileSync(fullPath);
      entry[enc] =
        enc === 'br'
          ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: isImmutable ? 7 : 5 } })
          : zlib.gzipSync(raw, { level: 6 });
    }

    const buf = entry[enc]!;
    res.type(ext);
    res.setHeader('Content-Encoding', enc);
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('ETag', etag);
    if (isNoCache) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else if (isImmutable) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }

    if (req.method === 'HEAD') return res.status(200).end();
    return res.status(200).end(buf);
  });

  app.use(
    express.static(distPath, {
      index: false,
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        const base = path.basename(filePath);
        const ext = path.extname(filePath).toLowerCase();
        if (base === 'sw.js' || base === 'push-sw.js' || base.startsWith('workbox-') || base === 'manifest.json') {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          // Vite emits content-hashed filenames under /assets
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (LONG_CACHE_IMG_EXT.has(ext)) {
          res.setHeader('Cache-Control', 'public, max-age=604800');
        }
      },
    })
  );

  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ success: false, error: 'API endpoint not found' });
    }
    // Requests for missing static files must 404, not return the SPA shell.
    if (path.extname(req.path) && !req.path.endsWith('.html')) {
      return res.status(404).send('Not Found');
    }
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    const html = renderIndexHtml(template, req.path, config.siteUrl);
    sendCompressedText(req, res, html, 'text/html; charset=utf-8', 200);
  });

  log.debug('Serving production build', { distPath });
}
