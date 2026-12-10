import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SECURITY_SIGNING_KEY = 'test-signing-key-test-signing-key-123456';

import { loadConfig, resetConfigForTests } from '../server/config';
import { isPrivateIp, isSafeUpstreamUrl } from '../server/security/ssrfGuard';
import { isAllowedRawProxyUrl } from '../server/security/proxyPolicy';
import { createDeliveryToken, verifyDeliveryToken } from '../server/security/cryptoTokens';
import { PushStore, parseSubscription } from '../server/services/pushStore';
import { renderIndexHtml } from '../server/services/indexHtml';
import { buildRobots, buildSitemap } from '../server/routes/seo';
import { safeEqual } from '../server/security/adminAuth';

describe('SSRF guard', () => {
  const blocked = [
    'http://127.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]/',
    'http://[::ffff:a9fe:a9fe]/', 'http://localhost./', 'http://LOCALHOST/', 'http://0x7f.1/',
    'http://2130706433/', 'http://0177.0.0.1/', 'http://[fd00::1]/', 'http://[fe80::1]/',
    'http://[64:ff9b::7f00:1]/', 'http://[2002:7f00:1::]/', 'http://169.254.169.254/latest/meta-data',
    'http://metadata.google.internal/', 'http://db.internal/', 'http://user:pw@example.com/',
    'file:///etc/passwd', 'ftp://example.com/', 'http://redis/', 'http://example.com:6379/',
    'http://[::]/', 'http://0.0.0.0/', 'http://100.64.0.1/', 'http://[::127.0.0.1]/', 'http://192.168.1.1/',
  ];
  const allowed = [
    'https://scontent.cdninstagram.com/v/a.mp4', 'https://i.ytimg.com/vi/x/hq.jpg',
    'http://example.com/a', 'https://example.com:443/x', 'https://[2606:4700:4700::1111]/',
  ];

  for (const url of blocked) {
    it(`blocks ${url}`, () => assert.equal(isSafeUpstreamUrl(url), false));
  }
  for (const url of allowed) {
    it(`allows ${url}`, () => assert.equal(isSafeUpstreamUrl(url), true));
  }

  it('fails closed on garbage and classifies public/private IPs', () => {
    assert.equal(isPrivateIp('not-an-ip'), true);
    assert.equal(isPrivateIp(''), true);
    assert.equal(isPrivateIp('8.8.8.8'), false);
    assert.equal(isPrivateIp('2606:4700::1'), false);
    assert.equal(isPrivateIp('10.1.2.3'), true);
  });
});

describe('Raw proxy host policy', () => {
  const cfg = { proxyAllowAnyHost: false, proxyExtraAllowedHosts: ['cdn.example.org'] };

  it('allows platform CDNs and configured extras', () => {
    assert.equal(isAllowedRawProxyUrl('https://i.ytimg.com/vi/abc/hq.jpg', cfg), true);
    assert.equal(isAllowedRawProxyUrl('https://scontent-xyz.cdninstagram.com/a.jpg', cfg), true);
    assert.equal(isAllowedRawProxyUrl('https://cdn.example.org/file.mp4', cfg), true);
  });

  it('rejects arbitrary public hosts, look-alike suffixes and private targets', () => {
    assert.equal(isAllowedRawProxyUrl('https://evil.example.net/video.mp4', cfg), false);
    assert.equal(isAllowedRawProxyUrl('https://notytimg.com/a.jpg', cfg), false);
    assert.equal(isAllowedRawProxyUrl('https://ytimg.com.evil.net/a.jpg', cfg), false);
    assert.equal(isAllowedRawProxyUrl('http://169.254.169.254/', cfg), false);
  });

  it('PROXY_ALLOW_ANY_HOST re-enables public hosts but never private ones', () => {
    const open = { proxyAllowAnyHost: true, proxyExtraAllowedHosts: [] };
    assert.equal(isAllowedRawProxyUrl('https://evil.example.net/video.mp4', open), true);
    assert.equal(isAllowedRawProxyUrl('http://127.0.0.1/', open), false);
  });
});

describe('Delivery tokens', () => {
  it('round-trips a token', () => {
    const token = createDeliveryToken('https://example.com/video.mp4', { filename: 'a.mp4', platform: 'x' });
    const v = verifyDeliveryToken(token);
    assert.equal(v.valid, true);
    assert.equal(v.payload?.url, 'https://example.com/video.mp4');
  });

  it('rejects tampered and expired tokens', () => {
    const token = createDeliveryToken('https://example.com/video.mp4');
    const tampered = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA');
    assert.equal(verifyDeliveryToken(tampered).valid, false);
    assert.equal(verifyDeliveryToken('dt_garbage').valid, false);
    const expired = createDeliveryToken('https://example.com/v.mp4', { ttlMs: -1000 });
    assert.equal(verifyDeliveryToken(expired).valid, false);
  });
});

describe('Config', () => {
  it('generates a strong ephemeral key when unset and rejects weak signing keys in production', () => {
    const ephemeral = loadConfig({ NODE_ENV: 'production' });
    assert.ok(ephemeral.signingKey.length >= 64);
    assert.equal(ephemeral.signingKeyEphemeral, true);
    assert.throws(() => loadConfig({ NODE_ENV: 'production', SECURITY_SIGNING_KEY: 'short' }), /at least 32/);
    const ok = loadConfig({ NODE_ENV: 'production', SECURITY_SIGNING_KEY: 'x'.repeat(40), SITE_URL: 'https://example.com/' });
    assert.equal(ok.siteUrl, 'https://example.com');
    assert.equal(ok.isProd, true);
    assert.equal(ok.signingKeyEphemeral, false);
  });

  it('falls back to an ephemeral key outside production and validates inputs', () => {
    const dev = loadConfig({});
    assert.ok(dev.signingKey.length >= 32);
    assert.throws(() => loadConfig({ PORT: 'abc' }), /Invalid PORT/);
    assert.throws(() => loadConfig({ SITE_URL: 'javascript:alert(1)' }), /Invalid SITE_URL/);
    assert.throws(() => loadConfig({ VAPID_PUBLIC_KEY: 'a' }), /both VAPID/);
    assert.throws(() => loadConfig({ ADMIN_API_KEY: 'short' }), /ADMIN_API_KEY/);
  });

  it('keeps the module singleton resettable for tests', () => {
    resetConfigForTests();
  });
});

describe('Push subscriptions', () => {
  const good = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BKey', auth: 'authKey' } };
  let dir: string;
  before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-test-')); });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('accepts valid and rejects unsafe/malformed subscriptions', () => {
    assert.ok(parseSubscription(good));
    assert.equal(parseSubscription({ ...good, endpoint: 'http://fcm.googleapis.com/x' }), null);
    assert.equal(parseSubscription({ ...good, endpoint: 'https://127.0.0.1/x' }), null);
    assert.equal(parseSubscription({ endpoint: good.endpoint }), null);
    assert.equal(parseSubscription(null), null);
  });

  it('persists, de-duplicates and removes subscriptions', () => {
    const store = new PushStore(dir);
    assert.equal(store.add(parseSubscription(good)!), true);
    assert.equal(store.add(parseSubscription(good)!), true);
    assert.equal(store.size, 1);
    assert.equal(new PushStore(dir).size, 1);
    store.removeMany([good.endpoint]);
    assert.equal(new PushStore(dir).size, 0);
  });
});

describe('Admin auth + SEO output', () => {
  it('compares secrets in constant time', () => {
    assert.equal(safeEqual('abc', 'abc'), true);
    assert.equal(safeEqual('abc', 'abd'), false);
    assert.equal(safeEqual('abc', 'abcd'), false);
  });

  it('builds sitemap/robots from SITE_URL', () => {
    assert.match(buildSitemap('https://example.com'), /<loc>https:\/\/example\.com\/youtube-downloader<\/loc>/);
    assert.match(buildRobots('https://example.com'), /Sitemap: https:\/\/example\.com\/sitemap\.xml/);
  });

  it('injects the real origin and route SEO into the HTML shell', () => {
    const html = '<html><head><title>x</title><meta name="description" content="d"/><link href="__SITE_URL__/"/></head></html>';
    const out = renderIndexHtml(html, '/spotify-downloader', 'https://example.com');
    assert.ok(!out.includes('__SITE_URL__'));
    assert.match(out, /rel="canonical" href="https:\/\/example\.com\/spotify-downloader"/);
    assert.match(out, /og:image" content="https:\/\/example\.com\/banner\.jpg"/);
  });
});

describe('/api/file-size endpoint security & estimation', () => {
  let baseUrl = '';
  let closeServer: () => Promise<void> = async () => {};

  before(async () => {
    const { default: express } = await import('express');
    const { registerMediaRoutes } = await import('../server/routes/media');
    const app = express();
    registerMediaRoutes(app, loadConfig({}));
    await new Promise<void>((resolve) => {
      const server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        closeServer = () => new Promise<void>((r) => server.close(() => r()));
        resolve();
      });
    });
  });

  after(async () => {
    await closeServer();
  });

  it('rejects private/loopback URLs without leaking internal size info', async () => {
    const res = await fetch(`${baseUrl}/api/file-size?url=${encodeURIComponent('http://127.0.0.1:3000/api/version')}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.size, null);
  });

  it('rejects malformed YouTube videoId in /api/youtube-dl size probes', async () => {
    const res = await fetch(`${baseUrl}/api/file-size?url=${encodeURIComponent('/api/youtube-dl?videoId=bad&quality=720&type=video')}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.size, null);
  });

  it('estimates MP3 size from durationMs for /api/spotify-resolve links', async () => {
    const target = '/api/spotify-resolve?query=test&durationMs=210000';
    const res = await fetch(`${baseUrl}/api/file-size?url=${encodeURIComponent(target)}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.estimated, true);
    assert.match(body.size, /^~\d+\.\d+ MB$/);
  });
});

