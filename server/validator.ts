/**
 * URL validation, canonical normalization, platform detection, login-wall unwrapping,
 * and platform identifier parsing.
 * Isolated server-side validation module.
 */

import { isSafeUpstreamUrl } from './security/ssrfGuard';

export { isSafeUpstreamUrl };

export type SupportedPlatform =
  | 'pinterest'
  | 'youtube'
  | 'instagram'
  | 'snapchat'
  | 'tiktok'
  | 'facebook'
  | 'reddit'
  | 'x'
  | 'linkedin'
  | 'spotify'
  | 'threads'
  | 'vimeo'
  | 'twitch'
  | 'generic'
  | 'unknown';

const KNOWN_PLATFORM_HOSTS = [
  'tiktok.com',
  'twitter.com',
  'x.com',
  't.co',
  'instagram.com',
  'instagr.am',
  'facebook.com',
  'fb.watch',
  'fb.com',
  'youtube.com',
  'youtu.be',
  'pinterest.com',
  'pin.it',
  'reddit.com',
  'redd.it',
  'v.redd.it',
  'threads.net',
  'threads.com',
  'snapchat.com',
  'linkedin.com',
  'lnkd.in',
  'spotify.com',
  'spotify.link',
  'vimeo.com',
  'twitch.tv',
];

export function normalizeInputUrl(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/^["']+|["']+$/g, '').trim();
  if (!trimmed) return '';

  const embeddedMatch = trimmed.match(/https?:\/\/[^\s<>"']+/i);
  if (embeddedMatch) {
    return embeddedMatch[0].replace(/[),.!?]+$/, '');
  }

  if (!/^https?:\/\//i.test(trimmed) && !/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    const lower = trimmed.toLowerCase();
    if (KNOWN_PLATFORM_HOSTS.some((h) => lower.startsWith(h) || lower.startsWith(`www.${h}`))) {
      return `https://${trimmed}`;
    }
  }

  return trimmed;
}

export function validateUrl(url: string): boolean {
  const normalized = normalizeInputUrl(url);
  if (!normalized) return false;
  return isSafeUpstreamUrl(normalized);
}

export function detectPlatform(url: string): SupportedPlatform {
  const normalized = normalizeInputUrl(url);
  if (!normalized) return 'unknown';
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'unknown';
    }
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    // Exact-domain or subdomain match only ("box.com" must NOT match "x.com").
    const on = (...domains: string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));

    if (on('tiktok.com')) return 'tiktok';
    if (on('twitter.com', 'x.com', 't.co')) return 'x';
    if (on('instagram.com', 'instagr.am')) return 'instagram';
    if (on('facebook.com', 'fb.watch', 'fb.com')) return 'facebook';
    if (on('youtube.com', 'youtu.be')) return 'youtube';
    if (/(^|\.)pinterest\.[a-z]{2,}(\.[a-z]{2})?$/.test(host) || on('pin.it')) return 'pinterest';
    if (on('reddit.com', 'redd.it')) return 'reddit';
    if (on('threads.net', 'threads.com')) return 'threads';
    if (on('snapchat.com')) return 'snapchat';
    if (on('linkedin.com', 'lnkd.in')) return 'linkedin';
    if (on('spotify.com', 'spotify.link', 'spoti.fi')) return 'spotify';
    if (on('vimeo.com')) return 'vimeo';
    if (on('twitch.tv')) return 'twitch';

    return 'generic';
  } catch {
    return 'unknown';
  }
}

export function unwrapLoginWall(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const isMetaHost =
      host === 'instagram.com' ||
      host.endsWith('.instagram.com') ||
      host === 'facebook.com' ||
      host.endsWith('.facebook.com');
    if (!isMetaHost) return url;
    if (!/(?:^|\/)login(?:\.php|\/)?$/i.test(parsed.pathname)) return url;

    const next = parsed.searchParams.get('next');
    if (!next) return url;
    const target = new URL(next, parsed.origin);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') return url;
    return target.toString();
  } catch {
    return url;
  }
}

export function parseYouTubeId(url: string): string | null {
  try {
    const u = new URL(normalizeInputUrl(url));
    const host = u.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.slice(1).split('/')[0];
      return id && /^[A-Za-z0-9_-]{6,15}$/.test(id) ? id : null;
    }
    if (host.includes('youtube.com')) {
      const v = u.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{6,15}$/.test(v)) return v;
      const m = u.pathname.match(/\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{6,15})/);
      if (m) return m[1];
    }
  } catch {
    // fall through
  }
  const fallback = url.match(/(?:v=|youtu\.be\/|\/shorts\/|\/embed\/)([A-Za-z0-9_-]{11})/);
  return fallback ? fallback[1] : null;
}

export function parseYouTubePlaylistId(url: string): string | null {
  try {
    const u = new URL(normalizeInputUrl(url));
    const host = u.hostname.toLowerCase();
    if (!host.includes('youtube.com') && host !== 'youtu.be') return null;
    if (parseYouTubeId(url)) return null;
    const list = u.searchParams.get('list');
    if (list && /^[A-Za-z0-9_-]{10,64}$/.test(list)) {
      return list;
    }
  } catch {
    // ignore
  }
  return null;
}

export function parseYouTubePostId(url: string): string | null {
  try {
    const u = new URL(normalizeInputUrl(url));
    const host = u.hostname.toLowerCase();
    if (!host.includes('youtube.com') && host !== 'youtu.be') return null;

    const postMatch = u.pathname.match(/\/post\/([A-Za-z0-9_-]{10,64})/);
    if (postMatch?.[1]) return postMatch[1];

    const lb = u.searchParams.get('lb');
    if (lb && /^[A-Za-z0-9_-]{10,64}$/.test(lb)) return lb;
  } catch {
    // ignore
  }
  const fallback = url.match(/youtube\.com\/post\/([A-Za-z0-9_-]{10,64})/i);
  return fallback ? fallback[1] : null;
}

export interface YouTubeChannelTarget {
  type: 'handle' | 'channel' | 'custom' | 'user';
  id: string;
  canonicalUrl: string;
}

const YOUTUBE_RESERVED_PATHS = new Set([
  'watch',
  'shorts',
  'embed',
  'live',
  'v',
  'post',
  'posts',
  'community',
  'playlist',
  'feed',
  'results',
  'gaming',
  'music',
  'premium',
  'hashtag',
  'attribution_link',
  'redirect',
  'account',
  'reporthistory',
  't',
  'about',
  'howyoutubeworks',
  'creators',
  'ads',
  'yt',
]);

export function parseYouTubeChannel(url: string): YouTubeChannelTarget | null {
  try {
    const normalized = normalizeInputUrl(url);
    if (!normalized) return null;
    if (
      parseYouTubeId(normalized) ||
      parseYouTubePlaylistId(normalized) ||
      parseYouTubePostId(normalized)
    ) {
      return null;
    }

    const u = new URL(normalized);
    const host = u.hostname.toLowerCase();
    if (!host.includes('youtube.com')) return null;

    const segments = u.pathname
      .split('/')
      .map((s) => decodeURIComponent(s.trim()))
      .filter(Boolean);
    if (segments.length === 0) return null;

    const first = segments[0];

    if (first.startsWith('@') && first.length > 1) {
      const cleanHandle = first.replace(/[^@\w.-]/g, '');
      if (cleanHandle.length > 1) {
        return {
          type: 'handle',
          id: cleanHandle,
          canonicalUrl: `https://www.youtube.com/${cleanHandle}`,
        };
      }
    }

    if (first.toLowerCase() === 'channel' && segments[1]) {
      const channelId = segments[1].replace(/[^\w-]/g, '');
      if (/^UC[A-Za-z0-9_-]{16,32}$/.test(channelId) || /^[A-Za-z0-9_-]{10,36}$/.test(channelId)) {
        return {
          type: 'channel',
          id: channelId,
          canonicalUrl: `https://www.youtube.com/channel/${channelId}`,
        };
      }
    }

    if (first.toLowerCase() === 'c' && segments[1]) {
      const customName = segments[1].replace(/[^\w.-]/g, '');
      if (customName) {
        return {
          type: 'custom',
          id: customName,
          canonicalUrl: `https://www.youtube.com/c/${customName}`,
        };
      }
    }

    if (first.toLowerCase() === 'user' && segments[1]) {
      const userName = segments[1].replace(/[^\w.-]/g, '');
      if (userName) {
        return {
          type: 'user',
          id: userName,
          canonicalUrl: `https://www.youtube.com/user/${userName}`,
        };
      }
    }

    if (
      !YOUTUBE_RESERVED_PATHS.has(first.toLowerCase()) &&
      /^[A-Za-z0-9_.-]{2,40}$/.test(first)
    ) {
      return {
        type: 'custom',
        id: first,
        canonicalUrl: `https://www.youtube.com/@${first}`,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function parseInstagramShortcode(url: string): string | null {
  const unwrapped = unwrapLoginWall(normalizeInputUrl(url));
  const match = unwrapped.match(
    /instagram\.com\/(?:[^/?#]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i
  );
  return match ? match[1] : null;
}

const INSTAGRAM_RESERVED_PATHS = new Set([
  'p', 'reel', 'reels', 'tv', 'stories', 's', 'explore', 'accounts',
  'direct', 'share', 'about', 'legal', 'developer', 'challenge', 'login',
  'graphql', 'api', 'static', 'directory', 'topics', 'lite', 'web', 'ar',
  'audio', 'locations', 'tags'
]);

const INSTAGRAM_PROFILE_SUBTABS = new Set([
  'reels', 'tagged', 'feed', 'channel', 'guides', 'embed'
]);

export function parseInstagramProfile(url: string): string | null {
  try {
    const unwrapped = unwrapLoginWall(normalizeInputUrl(url));
    if (!unwrapped) return null;
    if (parseInstagramShortcode(unwrapped) || parseInstagramStory(unwrapped)) {
      return null;
    }

    const u = new URL(unwrapped);
    const host = u.hostname.toLowerCase();
    if (!host.includes('instagram.com') && host !== 'instagr.am') return null;

    const segments = u.pathname
      .split('/')
      .map((s) => decodeURIComponent(s.trim()))
      .filter(Boolean);
    if (segments.length === 0) return null;

    let candidate = segments[0];
    let secondSegment = segments[1];

    if (candidate.toLowerCase() === '_u' && segments[1]) {
      candidate = segments[1];
      secondSegment = segments[2];
    }

    candidate = candidate.replace(/^@/, '');
    if (!candidate || INSTAGRAM_RESERVED_PATHS.has(candidate.toLowerCase())) {
      return null;
    }

    if (secondSegment && !INSTAGRAM_PROFILE_SUBTABS.has(secondSegment.toLowerCase())) {
      return null;
    }

    if (!/^[A-Za-z0-9._]{1,30}$/.test(candidate)) {
      return null;
    }

    return candidate;
  } catch {
    return null;
  }
}

export function parseTwitterProfile(url: string): string | null {
  try {
    const normalized = normalizeInputUrl(url);
    if (!normalized) return null;
    const u = new URL(normalized);
    const host = u.hostname.toLowerCase();
    if (!host.includes('twitter.com') && !host.includes('x.com')) return null;

    const segments = u.pathname
      .split('/')
      .map((s) => decodeURIComponent(s.trim()))
      .filter(Boolean);
    if (segments.length === 0 || segments.length > 2) return null;

    const reserved = new Set([
      'i', 'home', 'explore', 'search', 'notifications', 'messages',
      'settings', 'compose', 'intent', 'hashtag', 'share', 'login', 'signup',
      'tos', 'privacy'
    ]);
    const handle = segments[0].replace(/^@/, '');
    if (!handle || reserved.has(handle.toLowerCase())) return null;
    if (segments[1] && !['media', 'with_replies', 'highlights', 'likes', 'photo', 'header_photo'].includes(segments[1].toLowerCase())) {
      return null;
    }
    if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) return null;
    return handle;
  } catch {
    return null;
  }
}

export function parseTikTokProfile(url: string): string | null {
  try {
    const normalized = normalizeInputUrl(url);
    if (!normalized) return null;
    const u = new URL(normalized);
    const host = u.hostname.toLowerCase();
    if (!host.includes('tiktok.com')) return null;

    const segments = u.pathname
      .split('/')
      .map((s) => decodeURIComponent(s.trim()))
      .filter(Boolean);
    if (segments.length !== 1) return null;

    const first = segments[0];
    if (!first.startsWith('@') || first.length < 2) return null;
    const username = first.slice(1);
    if (!/^[A-Za-z0-9._]{1,32}$/.test(username)) return null;
    return username;
  } catch {
    return null;
  }
}

export function parsePinterestProfile(url: string): string | null {
  try {
    const normalized = normalizeInputUrl(url);
    if (!normalized) return null;
    const u = new URL(normalized);
    const host = u.hostname.toLowerCase();
    if (!host.includes('pinterest.')) return null;

    const segments = u.pathname
      .split('/')
      .map((s) => decodeURIComponent(s.trim()))
      .filter(Boolean);
    if (segments.length === 0 || segments.length > 2) return null;

    const reserved = new Set(['pin', 'search', 'ideas', 'today', 'settings', 'business', 'login', '_']);
    const username = segments[0].replace(/^@/, '');
    if (!username || reserved.has(username.toLowerCase())) return null;
    if (segments[1] && !['_saved', '_created', 'pins', 'boards'].includes(segments[1].toLowerCase())) {
      return null;
    }
    if (!/^[A-Za-z0-9_.-]{2,40}$/.test(username)) return null;
    return username;
  } catch {
    return null;
  }
}

export function parseThreadsProfile(url: string): string | null {
  try {
    const normalized = normalizeInputUrl(url);
    if (!normalized) return null;
    const u = new URL(normalized);
    const host = u.hostname.toLowerCase();
    if (!host.includes('threads.net') && !host.includes('threads.com')) return null;

    const segments = u.pathname
      .split('/')
      .map((s) => decodeURIComponent(s.trim()))
      .filter(Boolean);
    if (segments.length === 0 || segments.length > 2) return null;
    if (segments.includes('post')) return null;

    const username = segments[0].replace(/^@/, '');
    if (!username || !/^[A-Za-z0-9._]{1,30}$/.test(username)) return null;
    return username;
  } catch {
    return null;
  }
}

const IG_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function instagramMediaId(shortcode: string): string | null {
  if (!shortcode || shortcode.length > 28) return null;
  let id = BigInt(0);
  for (const ch of shortcode) {
    const idx = IG_ALPHABET.indexOf(ch);
    if (idx === -1) return null;
    id = id * BigInt(64) + BigInt(idx);
  }
  return id.toString(10);
}

export function parseInstagramStory(
  url: string
): { username?: string; storyPk?: string; highlightId?: string } | null {
  const unwrapped = unwrapLoginWall(normalizeInputUrl(url));
  const hl = unwrapped.match(/instagram\.com\/stories\/highlights\/(\d+)/i);
  if (hl) return { highlightId: hl[1] };

  const st = unwrapped.match(/instagram\.com\/stories\/([^/?#]+)(?:\/(\d+))?/i);
  if (st && st[1].toLowerCase() !== 'highlights') {
    return { username: st[1], storyPk: st[2] };
  }
  return null;
}

export function isFacebookShortLink(url: string): boolean {
  try {
    const u = new URL(normalizeInputUrl(url));
    const host = u.hostname.toLowerCase();
    if (host === 'fb.watch' || host.endsWith('.fb.watch') || host === 'fb.com') return true;
    if (host.includes('facebook.com') && u.pathname.startsWith('/share/')) return true;
    return false;
  } catch {
    return false;
  }
}

export function isFacebookStory(url: string): boolean {
  try {
    const u = new URL(normalizeInputUrl(url));
    return u.hostname.toLowerCase().includes('facebook.com') && /^\/stories(\/|$)/i.test(u.pathname);
  } catch {
    return false;
  }
}

export function isFacebookPhotoLink(url: string): boolean {
  try {
    const u = new URL(normalizeInputUrl(url));
    if (!u.hostname.toLowerCase().includes('facebook.com')) return false;
    return /^\/photo(?:\.php|\/|$)/i.test(u.pathname) || /\/photos\//i.test(u.pathname);
  } catch {
    return false;
  }
}

export function parseVideoId(url: string): string | null {
  const normalized = normalizeInputUrl(url);
  const yt = parseYouTubeId(normalized);
  if (yt) return yt;
  const ytCh = parseYouTubeChannel(normalized);
  if (ytCh) return `channel:${ytCh.id}`;
  const ytPl = parseYouTubePlaylistId(normalized);
  if (ytPl) return `playlist:${ytPl}`;
  const ig = parseInstagramShortcode(normalized);
  if (ig) return ig;
  const igProf = parseInstagramProfile(normalized);
  if (igProf) return `ig_profile:${igProf}`;

  const patterns = [
    /tiktok\.com\/@[^/]+\/(?:video|photo)\/(\d+)/i,
    /tiktok\.com\/t\/([A-Za-z0-9]+)/i,
    /v[mt]\.tiktok\.com\/([A-Za-z0-9]+)/i,
    /(?:twitter|x)\.com\/(?:i\/web|[^/]+)\/status(?:es)?\/(\d+)/i,
    /pinterest\.[^/]+\/pin\/(?:[^/?#]*--)?(\d+)/i,
    /facebook\.com\/.*\/videos\/(\d+)/i,
    /facebook\.com\/reel\/(\d+)/i,
    /facebook\.com\/watch\/?\?v=(\d+)/i,
    /threads\.(?:net|com)\/(?:@[^/]+\/)?post\/([A-Za-z0-9_-]+)/i,
    /vimeo\.com\/(?:video\/)?(\d+)/i,
  ];
  for (const p of patterns) {
    const m = normalized.match(p);
    if (m?.[1]) return m[1];
  }
  return null;
}
