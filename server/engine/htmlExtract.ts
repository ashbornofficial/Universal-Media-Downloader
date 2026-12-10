/**
 * Bounded, zero-DOM HTML metadata & media extraction utilities.
 * Isolated server-side engine module.
 */

export const FAST_SCAN_BYTES = 65_536; // 64 KB (covers <head> on almost all pages)
export const MAX_SCAN_BYTES = 262_144; // 256 KB hard cap

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

export function decodeJsonEscapes(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\\u0025/gi, '%')
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u003D/gi, '=')
    .replace(/\\u003F/gi, '?')
    .replace(/\\u([\dA-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

export function metaContent(html: string, key: string): string | null {
  if (!html) return null;
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tagRe = /<meta\b[^>]*>/gi;
  const keyRe = new RegExp(`\\b(?:property|name|itemprop)\\s*=\\s*["']${escaped}["']`, 'i');
  const contentRe = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(html)) !== null) {
    const tag = match[0];
    if (!keyRe.test(tag)) continue;
    const cm = contentRe.exec(tag);
    const val = cm ? (cm[1] ?? cm[2] ?? '').trim() : '';
    if (val) return decodeHtmlEntities(val);
  }
  return null;
}

export function pageTitle(html: string): string | null {
  if (!html) return null;
  const m = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (!m?.[1]) return null;
  return decodeHtmlEntities(m[1].replace(/\s+/g, ' ').trim());
}

export function scriptContaining(html: string, marker: string): string | null {
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  const openIdx = html.lastIndexOf('<script', idx);
  if (openIdx === -1) return null;
  const bodyStart = html.indexOf('>', openIdx);
  if (bodyStart === -1 || bodyStart > idx) return null;
  const closeIdx = html.indexOf('</script>', idx);
  if (closeIdx === -1) return null;
  return html.slice(bodyStart + 1, closeIdx);
}

export async function readCappedText(
  response: Response,
  maxBytes: number = MAX_SCAN_BYTES,
  stopMarker?: string
): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    return text.slice(0, maxBytes);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let result = '';
  let bytesRead = 0;

  try {
    while (bytesRead < maxBytes) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      bytesRead += value.byteLength;
      result += decoder.decode(value, { stream: true });
      if (stopMarker && result.toLowerCase().includes(stopMarker.toLowerCase())) {
        break;
      }
    }
    result += decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }

  return result;
}

export interface ExtractedHtmlMedia {
  mediaUrl: string;
  mediaType: 'video' | 'image';
  title: string;
  description: string;
  thumbnail: string;
  author: string;
}

function isUsableVideoCandidate(rawUrl: string, baseUrl: string): string | null {
  if (!rawUrl) return null;
  const cleaned = decodeJsonEscapes(decodeHtmlEntities(rawUrl.trim()));
  try {
    const resolved = new URL(cleaned, baseUrl).toString();
    if (!/^https?:\/\//i.test(resolved)) return null;
    const lower = resolved.toLowerCase();
    if (
      lower.includes('/dms/image/') ||
      lower.endsWith('.swf') ||
      lower.endsWith('.html') ||
      lower.endsWith('.htm') ||
      lower.endsWith('.js') ||
      lower.endsWith('.css')
    ) {
      return null;
    }
    return resolved;
  } catch {
    return null;
  }
}

export function extractMediaFromHtml(html: string, pageUrl: string): ExtractedHtmlMedia | null {
  if (!html) return null;

  const title =
    metaContent(html, 'og:title') ||
    metaContent(html, 'twitter:title') ||
    pageTitle(html) ||
    'Extracted Media';

  const description =
    metaContent(html, 'og:description') ||
    metaContent(html, 'twitter:description') ||
    metaContent(html, 'description') ||
    '';

  const thumbnail =
    metaContent(html, 'og:image:secure_url') ||
    metaContent(html, 'og:image') ||
    metaContent(html, 'twitter:image') ||
    '';

  const author =
    metaContent(html, 'og:site_name') ||
    metaContent(html, 'twitter:creator') ||
    '';

  const ogVideoCandidates = [
    metaContent(html, 'og:video:secure_url'),
    metaContent(html, 'og:video:url'),
    metaContent(html, 'og:video'),
    metaContent(html, 'twitter:player:stream'),
  ];

  const ogVideoType = (metaContent(html, 'og:video:type') || '').toLowerCase();
  if (!ogVideoType.includes('text/html') && !ogVideoType.includes('shockwave')) {
    for (const candidate of ogVideoCandidates) {
      if (!candidate) continue;
      const valid = isUsableVideoCandidate(candidate, pageUrl);
      if (
        valid &&
        (ogVideoType.startsWith('video/') ||
          /\.(?:mp4|webm|mov)(?:[?#]|$)/i.test(valid) ||
          valid.includes('video') ||
          valid.includes('mp4'))
      ) {
        return {
          mediaUrl: valid,
          mediaType: 'video',
          title,
          description,
          thumbnail,
          author,
        };
      }
    }
  }

  const ldRe = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch: RegExpExecArray | null;
  while ((ldMatch = ldRe.exec(html)) !== null) {
    const block = ldMatch[1];
    const contentUrlMatch = block.match(/"contentUrl"\s*:\s*"([^"]+)"/i);
    if (contentUrlMatch?.[1]) {
      const valid = isUsableVideoCandidate(contentUrlMatch[1], pageUrl);
      if (valid) {
        return {
          mediaUrl: valid,
          mediaType: 'video',
          title,
          description,
          thumbnail,
          author,
        };
      }
    }
  }

  const videoSrcRe = /<(?:video|source)\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let vMatch: RegExpExecArray | null;
  while ((vMatch = videoSrcRe.exec(html)) !== null) {
    const valid = isUsableVideoCandidate(vMatch[1], pageUrl);
    if (valid && !valid.startsWith('blob:')) {
      return {
        mediaUrl: valid,
        mediaType: 'video',
        title,
        description,
        thumbnail,
        author,
      };
    }
  }

  const inlineMp4 = html.match(/https?:\\?\/\\?\/[^"'\s<>\\]+\.mp4(?:\?[^"'\s<>\\]+)?/i);
  if (inlineMp4?.[0]) {
    const valid = isUsableVideoCandidate(inlineMp4[0], pageUrl);
    if (valid) {
      return {
        mediaUrl: valid,
        mediaType: 'video',
        title,
        description,
        thumbnail,
        author,
      };
    }
  }

  if (thumbnail && /^https?:\/\//i.test(thumbnail)) {
    return {
      mediaUrl: thumbnail,
      mediaType: 'image',
      title,
      description,
      thumbnail,
      author,
    };
  }

  return null;
}

export function parseInstagramCrawlerMedia(
  html: string,
  anchorKey: string
): { videoUrl: string; poster: string; duration: number } | null {
  if (!html) return null;
  let anchorIdx = html.indexOf(`"pk":"${anchorKey}"`);
  if (anchorIdx === -1) {
    anchorIdx = html.indexOf(`"code":"${anchorKey}"`);
  }
  const windowStart = anchorIdx !== -1 ? Math.max(0, anchorIdx - 4000) : 0;
  const windowEnd = anchorIdx !== -1 ? Math.min(html.length, anchorIdx + 25000) : html.length;
  const slice = html.slice(windowStart, windowEnd);

  const vvIdx = slice.indexOf('"video_versions"');
  let videoUrl = '';
  if (vvIdx !== -1) {
    const sub = slice.slice(vvIdx, vvIdx + 6000);
    const urlMatch = sub.match(/"url"\s*:\s*"([^"]+)"/);
    if (urlMatch?.[1]) {
      videoUrl = decodeJsonEscapes(urlMatch[1]);
    }
  }

  if (!videoUrl) {
    const directMatch = slice.match(/"video_url"\s*:\s*"([^"]+)"/);
    if (directMatch?.[1]) {
      videoUrl = decodeJsonEscapes(directMatch[1]);
    }
  }

  if (!videoUrl) return null;

  let poster = '';
  const imgIdx = slice.indexOf('"image_versions2"');
  if (imgIdx !== -1) {
    const sub = slice.slice(imgIdx, imgIdx + 4000);
    const imgMatch = sub.match(/"url"\s*:\s*"([^"]+)"/);
    if (imgMatch?.[1]) {
      poster = decodeJsonEscapes(imgMatch[1]);
    }
  }
  if (!poster) {
    poster = metaContent(html, 'og:image') || '';
  }

  const durMatch = slice.match(/"video_duration"\s*:\s*([\d.]+)/);
  const duration = durMatch?.[1] ? parseFloat(durMatch[1]) : 0;

  return { videoUrl, poster, duration };
}
