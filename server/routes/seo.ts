import fs from 'node:fs';
import path from 'node:path';
import type { Express } from 'express';
import type { AppConfig } from '../config';
import { sendCompressedText } from './static';

export interface SitemapEntry {
  path: string;
  priority: string;
  changefreq: 'daily' | 'weekly' | 'monthly' | 'yearly';
}

export const SITEMAP_ENTRIES: SitemapEntry[] = [
  { path: '/', priority: '1.0', changefreq: 'daily' },
  { path: '/youtube-downloader', priority: '0.9', changefreq: 'weekly' },
  { path: '/instagram-downloader', priority: '0.9', changefreq: 'weekly' },
  { path: '/tiktok-downloader', priority: '0.9', changefreq: 'weekly' },
  { path: '/facebook-downloader', priority: '0.9', changefreq: 'weekly' },
  { path: '/pinterest-downloader', priority: '0.9', changefreq: 'weekly' },
  { path: '/x-downloader', priority: '0.9', changefreq: 'weekly' },
  { path: '/reddit-downloader', priority: '0.9', changefreq: 'weekly' },
  { path: '/spotify-downloader', priority: '0.9', changefreq: 'weekly' },
  { path: '/threads-downloader', priority: '0.9', changefreq: 'weekly' },
  { path: '/snapchat-downloader', priority: '0.9', changefreq: 'weekly' },
  { path: '/linkedin-downloader', priority: '0.9', changefreq: 'weekly' },
  { path: '/faq', priority: '0.7', changefreq: 'monthly' },
  { path: '/about', priority: '0.7', changefreq: 'monthly' },
  { path: '/contact', priority: '0.6', changefreq: 'monthly' },
  { path: '/terms', priority: '0.4', changefreq: 'yearly' },
  { path: '/privacy-policy', priority: '0.4', changefreq: 'yearly' },
  { path: '/cookie-policy', priority: '0.4', changefreq: 'yearly' },
  { path: '/dmca', priority: '0.4', changefreq: 'yearly' },
];

export const SITEMAP_PATHS: string[] = SITEMAP_ENTRIES.map((e) => e.path);

export function buildSitemap(siteUrl: string): string {
  const origin = siteUrl.replace(/\/+$/, '');
  const today = new Date().toISOString().slice(0, 10);
  const urls = SITEMAP_ENTRIES.map(
    (entry) =>
      `  <url>\n    <loc>${origin}${entry.path === '/' ? '/' : entry.path}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function buildRobots(siteUrl: string): string {
  const origin = siteUrl.replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /500',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

/** robots.txt, sitemap.xml and llms.txt are generated from SITE_URL so they never point at the wrong domain. */
export function registerSeoRoutes(app: Express, config: AppConfig): void {
  app.get('/robots.txt', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    sendCompressedText(req, res, buildRobots(config.siteUrl), 'text/plain; charset=utf-8');
  });

  app.get('/sitemap.xml', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    sendCompressedText(req, res, buildSitemap(config.siteUrl), 'application/xml; charset=utf-8');
  });

  app.get('/llms.txt', (req, res) => {
    const file = path.join(process.cwd(), 'public', 'llms.txt');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const text = fs.existsSync(file)
      ? fs.readFileSync(file, 'utf8').replaceAll('__SITE_URL__', config.siteUrl)
      : '# Ninja Downloader\n> Universal 4K & HD media downloader for YouTube, Instagram, TikTok, and more.\n';
    sendCompressedText(req, res, text, 'text/plain; charset=utf-8');
  });
}
