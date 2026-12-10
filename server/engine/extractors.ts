/**
 * Fast, platform-specific media extraction pipeline with bounded timeouts,
 * parallel provider racing, login-wall unwrapping, and zero-DOM HTML scanning.
 *
 * Adapted from https://github.com/Vette1123/social-media-downloader
 * MIT License — Copyright (c) 2025 Mohamed Gado
 */

import { createDecipheriv } from 'crypto';
import type { DownloadResult, MediaQuality } from '../../src/types';
import {
  type SupportedPlatform,
  detectPlatform,
  normalizeInputUrl,
  unwrapLoginWall,
  parseYouTubeId,
  parseYouTubeChannel,
  parseYouTubePlaylistId,
  parseInstagramShortcode,
  parseInstagramProfile,
  instagramMediaId,
  parseInstagramStory,
  parseTwitterProfile,
  parseTikTokProfile,
  parsePinterestProfile,
  parseThreadsProfile,
  isFacebookShortLink,
  isFacebookStory,
  isFacebookPhotoLink,
  parseVideoId,
  isSafeUpstreamUrl,
} from '../validator';
import {
  metaContent,
  pageTitle,
  scriptContaining,
  decodeHtmlEntities,
  decodeJsonEscapes,
  readCappedText,
  extractMediaFromHtml,
  parseInstagramCrawlerMedia,
  FAST_SCAN_BYTES,
  MAX_SCAN_BYTES,
} from './htmlExtract';
import { firstResult, withRetry } from '../providers/retry';
import { safeFetch } from '../security/safeHttp';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const LINK_CRAWLER_UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

const DISCORD_BOT_UA = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';

export function formatCompactCount(val: unknown): string | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    if (!/^\d+$/.test(trimmed)) return trimmed;
    val = Number(trimmed);
  }
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return undefined;
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(val));
}

const COBALT_INSTANCES = [
  'https://cobalt-api.kwiatekmiki.com',
  'https://cobalt-backend.canine.tools',
  'https://cbl.jsmsj.com',
];

async function fetchWithTimeout(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs = 10_000, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...rest,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves short/share links (vm.tiktok.com, vt.tiktok.com, pin.it, fb.watch,
 * facebook.com/share/, instagram.com/share/, redd.it, t.co, lnkd.in) to their
 * canonical destination URL and unwraps Meta login walls.
 */
export async function resolveCanonicalUrl(url: string): Promise<string> {
  if (!isSafeUpstreamUrl(url)) return url;
  const useCrawlerUa =
    isFacebookShortLink(url) ||
    url.includes('instagram.com/share/') ||
    url.includes('instagr.am/');

  try {
    // Redirects are followed manually so every hop is re-validated (a public URL can 302 to an internal address).
    const { response, url: finalUrl } = await safeFetch(url, {
      method: useCrawlerUa ? 'HEAD' : 'GET',
      timeoutMs: 7_000,
      maxRedirects: 8,
      headers: {
        'User-Agent': useCrawlerUa ? LINK_CRAWLER_UA : BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    await response.body?.cancel().catch(() => {});
    const resolved = finalUrl || url;
    return unwrapLoginWall(resolved);
  } catch {
    return unwrapLoginWall(url);
  }
}

/**
 * Community Cobalt v10/v7 fallback for video/audio/picker extraction.
 */
async function tryCobaltExtract(
  targetUrl: string,
  platform: SupportedPlatform
): Promise<DownloadResult | null> {
  const tasks = COBALT_INSTANCES.map((instance) => async (): Promise<DownloadResult | null> => {
    try {
      const res = await fetchWithTimeout(`${instance}/`, {
        method: 'POST',
        timeoutMs: 8_000,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': BROWSER_UA,
        },
        body: JSON.stringify({
          url: targetUrl,
          videoQuality: '1080',
          audioFormat: 'mp3',
          filenameStyle: 'basic',
        }),
      });
      if (!res.ok) return null;
      const data: any = await res.json();
      if (!data || data.status === 'error') return null;

      if (data.status === 'picker' && Array.isArray(data.picker) && data.picker.length > 0) {
        const media = data.picker
          .filter((item: any) => item?.url)
          .map((item: any, idx: number) => ({
            url: item.url,
            type: (item.type === 'video' ? 'video' : 'image') as 'video' | 'image',
            title: `${platform} Item ${idx + 1}`,
            thumbnail: item.thumb || item.url,
            qualities: [
              {
                label: item.type === 'video' ? 'HD Video (MP4)' : 'Original Image (JPG)',
                url: item.url,
                ext: item.type === 'video' ? 'mp4' : 'jpg',
              },
            ],
          }));
        if (media.length === 0) return null;
        return {
          success: true,
          source: platform,
          title: data.filename ? data.filename.replace(/\.[^.]+$/, '') : `${platform} Gallery`,
          thumbnail: media[0].thumbnail,
          mediaType: media.length > 1 ? 'carousel' : media[0].type,
          url: media[0].url,
          qualities: media[0].qualities,
          media,
        };
      }

      const streamUrl = data.url;
      if (typeof streamUrl === 'string' && streamUrl.startsWith('http')) {
        const qualities: MediaQuality[] = [
          {
            label: 'HD Video (MP4)',
            url: streamUrl,
            ext: 'mp4',
          },
        ];
        if (data.audio && typeof data.audio === 'string') {
          qualities.push({
            label: 'Audio Track (MP3)',
            url: data.audio,
            ext: 'mp3',
            isAudio: true,
          });
        }
        return {
          success: true,
          source: platform,
          title: data.filename ? data.filename.replace(/\.[^.]+$/, '') : `${platform} Media`,
          thumbnail: '',
          mediaType: 'video',
          url: streamUrl,
          qualities,
        };
      }
    } catch {
      // ignore and let other racers complete
    }
    return null;
  });

  return firstResult(tasks);
}

/**
 * Multi-platform media extractor fallback (Instagram Reels/Posts/Carousels, Facebook, X, TikTok, Pinterest, Reddit, etc.).
 * Strictly validates all returned media and thumbnail URLs with isSafeUpstreamUrl.
 */
async function tryCliptoExtract(
  targetUrl: string,
  platform: SupportedPlatform,
  expectsVideo = false
): Promise<DownloadResult | null> {
  try {
    const res = await fetchWithTimeout('https://www.clipto.com/api/youtube', {
      method: 'POST',
      timeoutMs: 9_500,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': BROWSER_UA,
        Referer: 'https://www.clipto.com/media-downloader/instagram-downloader',
        Origin: 'https://www.clipto.com',
      },
      body: JSON.stringify({ url: targetUrl }),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    if (!data || !data.success || !Array.isArray(data.medias) || data.medias.length === 0) {
      return null;
    }

    const rawMedias = data.medias.filter(
      (m: any) => m && typeof m.url === 'string' && isSafeUpstreamUrl(m.url)
    );
    if (rawMedias.length === 0) return null;

    const inferType = (m: any): 'video' | 'image' | 'audio' => {
      const t = String(m.type || '').toLowerCase();
      if (t === 'audio') return 'audio';
      if (t === 'video') return 'video';
      if (t === 'image' || t === 'photo') return 'image';
      const ext = String(m.ext || '').toLowerCase();
      if (['mp3', 'm4a', 'aac', 'opus', 'ogg', 'wav'].includes(ext)) return 'audio';
      if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) return 'image';
      if (/\.(?:jpg|jpeg|png|webp|gif)(?:\?|$)/i.test(m.url)) return 'image';
      return 'video';
    };

    const visualItems = rawMedias.filter((m: any) => inferType(m) !== 'audio');
    const audioItems = rawMedias.filter((m: any) => inferType(m) === 'audio');

    if (visualItems.length === 0) return null;
    const hasVideo = visualItems.some((m: any) => inferType(m) === 'video');
    if (expectsVideo && !hasVideo) return null;

    const rawTitle = typeof data.title === 'string' ? data.title.trim() : '';
    const author =
      typeof data.author === 'string' && data.author.trim()
        ? data.author.trim()
        : platform === 'instagram'
        ? 'Instagram'
        : platform;
    const title = rawTitle
      ? rawTitle.replace(/\s+/g, ' ').slice(0, 100)
      : `${platform.charAt(0).toUpperCase() + platform.slice(1)} ${hasVideo ? 'Video' : 'Media'}`;
    const thumbCandidate =
      (typeof data.thumbnail === 'string' && isSafeUpstreamUrl(data.thumbnail) && data.thumbnail) ||
      (typeof visualItems[0]?.thumbnail === 'string' &&
        isSafeUpstreamUrl(visualItems[0].thumbnail) &&
        visualItems[0].thumbnail) ||
      '';
    const duration =
      typeof data.duration === 'number' && Number.isFinite(data.duration) && data.duration > 0
        ? Math.round(data.duration)
        : undefined;

    // Determine whether multiple visual entries represent a carousel (e.g. Instagram gallery / TikTok slideshow)
    // vs multiple quality variants of the same video (e.g. Facebook HD/SD, TikTok HD/SD/WM, X bitrates).
    const allVisualVideos = visualItems.every((m: any) => inferType(m) === 'video');
    const distinctIds = new Set(
      visualItems.map((m: any) => (m.id !== undefined && m.id !== null ? String(m.id) : '')).filter(Boolean)
    );
    const isCarousel =
      visualItems.length > 1 &&
      (!allVisualVideos || (platform === 'instagram' && distinctIds.size > 1));

    if (isCarousel) {
      const items: NonNullable<DownloadResult['media']> = visualItems.map((m: any, idx: number) => {
        const isVid = inferType(m) === 'video';
        const itemExt = isVid ? 'mp4' : String(m.ext || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
        const itemThumb =
          (typeof m.thumbnail === 'string' && isSafeUpstreamUrl(m.thumbnail) && m.thumbnail) ||
          (!isVid ? m.url : thumbCandidate);
        return {
          url: m.url,
          type: isVid ? 'video' : 'image',
          title: `${title} (${idx + 1})`,
          thumbnail: itemThumb,
          qualities: [
            {
              label: isVid ? 'HD Video (MP4)' : `Original Photo (${itemExt.toUpperCase()})`,
              url: m.url,
              ext: itemExt,
            },
          ],
        };
      });

      const qualities: MediaQuality[] = [...(items[0].qualities || [])];
      if (audioItems[0]?.url) {
        qualities.push({
          label: 'Audio Track (M4A)',
          url: audioItems[0].url,
          ext: 'm4a',
          isAudio: true,
        });
      }

      return {
        success: true,
        source: platform,
        title,
        description: rawTitle,
        author,
        thumbnail: thumbCandidate || items[0].thumbnail || items[0].url,
        length: duration,
        mediaType: 'carousel',
        url: items[0].url,
        qualities,
        media: items,
      };
    }

    // Single video (possibly with multiple quality variants + optional audio track) or single image
    const primary = visualItems.find((m: any) => inferType(m) === 'video') || visualItems[0];
    const isVid = inferType(primary) === 'video';
    const seenUrls = new Set<string>();
    const qualities: MediaQuality[] = [];

    for (let i = 0; i < visualItems.length; i++) {
      const m = visualItems[i];
      if (seenUrls.has(m.url)) continue;
      seenUrls.add(m.url);
      const itemIsVid = inferType(m) === 'video';
      if (isVid && !itemIsVid) continue;
      const qRaw = typeof m.quality === 'string' ? m.quality.trim() : '';
      const label = itemIsVid
        ? platform === 'instagram'
          ? qRaw
            ? `HD Reel Video (${qRaw})`
            : 'HD Reel Video (MP4)'
          : qRaw
          ? `Video ${qRaw} (MP4)`
          : i === 0
          ? 'HD Video (MP4)'
          : 'SD Video (MP4)'
        : 'Original Photo (JPG)';
      qualities.push({
        label,
        url: m.url,
        ext: itemIsVid ? 'mp4' : 'jpg',
      });
    }

    if (audioItems[0]?.url && !seenUrls.has(audioItems[0].url)) {
      const audioExt = String(audioItems[0].ext || 'm4a').toLowerCase().replace(/[^a-z0-9]/g, '') || 'm4a';
      qualities.push({
        label: `Original Audio (${audioExt.toUpperCase()})`,
        url: audioItems[0].url,
        ext: audioExt === 'mp3' ? 'mp3' : 'm4a',
        isAudio: true,
      });
    }

    return {
      success: true,
      source: platform,
      title,
      description: rawTitle,
      author,
      thumbnail: thumbCandidate || (!isVid ? primary.url : ''),
      length: duration,
      mediaType: isVid ? 'video' : 'image',
      url: primary.url,
      qualities,
    };
  } catch {
    return null;
  }
}

// ============================================================================
// 1. TIKTOK EXTRACTOR (TikWM + oEmbed + Direct Scrape + Cobalt)
// ============================================================================
function tikwmAbsolute(u: unknown): string {
  if (typeof u !== 'string' || !u) return '';
  if (u.startsWith('http://') || u.startsWith('https://')) return u;
  if (u.startsWith('/')) return `https://www.tikwm.com${u}`;
  return u;
}

async function tryTikwm(url: string): Promise<DownloadResult | null> {
  const body = new URLSearchParams({ url });
  const res = await fetchWithTimeout('https://www.tikwm.com/api/', {
    method: 'POST',
    timeoutMs: 7_500,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'User-Agent': BROWSER_UA,
      Accept: 'application/json',
      Origin: 'https://www.tikwm.com',
      Referer: 'https://www.tikwm.com/',
    },
    body: body.toString(),
  });
  if (!res.ok) return null;
  const payload: any = await res.json();
  if (!payload || payload.code !== 0 || !payload.data) return null;

  const d = payload.data;
  const title = d.title || `TikTok by @${d.author?.unique_id || d.author?.nickname || 'creator'}`;
  const author = d.author?.nickname || d.author?.unique_id || 'TikTok';
  const thumbnail =
    tikwmAbsolute(d.cover) ||
    tikwmAbsolute(d.origin_cover) ||
    tikwmAbsolute(d.ai_dynamic_cover) ||
    '';
  const musicUrl = tikwmAbsolute(d.music_info?.play) || tikwmAbsolute(d.music);

  // Photo carousel (slideshow)
  if (Array.isArray(d.images) && d.images.length > 0) {
    const media = d.images.map((imgUrl: string, idx: number) => ({
      url: imgUrl,
      type: 'image' as const,
      title: `${title} - Slide ${idx + 1}`,
      thumbnail: imgUrl,
      qualities: [{ label: `Slide ${idx + 1} (Original JPG)`, url: imgUrl, ext: 'jpg' }],
    }));
    const qualities: MediaQuality[] = [
      { label: 'Slide 1 (JPG)', url: d.images[0], ext: 'jpg' },
    ];
    if (musicUrl) {
      qualities.push({
        label: 'Slideshow Audio (MP3)',
        url: musicUrl,
        ext: 'mp3',
        isAudio: true,
      });
    }
    return {
      success: true,
      source: 'tiktok',
      title,
      author,
      thumbnail: thumbnail || d.images[0],
      length: d.duration || 0,
      mediaType: media.length > 1 ? 'carousel' : 'image',
      url: d.images[0],
      qualities,
      media,
    };
  }

  const hdUrl =
    tikwmAbsolute(d.hdplay) ||
    (d.id ? `https://www.tikwm.com/video/media/hdplay/${d.id}.mp4` : '');
  const sdUrl =
    tikwmAbsolute(d.play) ||
    (d.id ? `https://www.tikwm.com/video/media/play/${d.id}.mp4` : '');
  const wmUrl =
    tikwmAbsolute(d.wmplay) ||
    (d.id ? `https://www.tikwm.com/video/media/wmplay/${d.id}.mp4` : '');
  const primaryUrl = sdUrl || hdUrl || wmUrl;
  if (!primaryUrl) return null;

  const qualities: MediaQuality[] = [];
  if (hdUrl) {
    qualities.push({
      label: 'HD No Watermark (MP4)',
      url: hdUrl,
      ext: 'mp4',
      size: d.hd_size ? `${(Number(d.hd_size) / (1024 * 1024)).toFixed(1)} MB` : undefined,
    });
  }
  if (sdUrl && sdUrl !== hdUrl) {
    qualities.push({
      label: 'Standard No Watermark (MP4)',
      url: sdUrl,
      ext: 'mp4',
      size: d.size ? `${(Number(d.size) / (1024 * 1024)).toFixed(1)} MB` : undefined,
    });
  }
  if (wmUrl && wmUrl !== sdUrl) {
    qualities.push({
      label: 'Watermarked Video (MP4)',
      url: wmUrl,
      ext: 'mp4',
      size: d.wm_size ? `${(Number(d.wm_size) / (1024 * 1024)).toFixed(1)} MB` : undefined,
    });
  }
  if (musicUrl) {
    qualities.push({
      label: 'Original Sound (MP3)',
      url: musicUrl,
      ext: 'mp3',
      isAudio: true,
    });
  }

  return {
    success: true,
    source: 'tiktok',
    title,
    author,
    thumbnail,
    length: d.duration || 0,
    mediaType: 'video',
    url: primaryUrl,
    qualities,
  };
}

async function tryDirectTikTokScrape(url: string): Promise<DownloadResult | null> {
  const res = await fetchWithTimeout(url, {
    timeoutMs: 9_000,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!res.ok) return null;
  const html = await res.text();
  const script = scriptContaining(html, 'webapp.video-detail');
  if (!script) return null;

  const playMatch = script.match(/"playAddr"\s*:\s*"([^"]+)"/);
  const dlMatch = script.match(/"downloadAddr"\s*:\s*"([^"]+)"/);
  const rawVideoUrl = dlMatch?.[1] || playMatch?.[1];
  if (!rawVideoUrl) return null;

  const videoUrl = decodeJsonEscapes(rawVideoUrl);
  const descMatch = script.match(/"desc"\s*:\s*"([^"]*)"/);
  const coverMatch = script.match(/"cover"\s*:\s*"([^"]+)"/);
  const title = descMatch?.[1] ? decodeJsonEscapes(descMatch[1]) : 'TikTok Video';
  const thumbnail = coverMatch?.[1] ? decodeJsonEscapes(coverMatch[1]) : '';

  return {
    success: true,
    source: 'tiktok',
    title,
    thumbnail,
    mediaType: 'video',
    url: videoUrl,
    qualities: [{ label: 'Original Video (MP4)', url: videoUrl, ext: 'mp4' }],
  };
}

async function extractTikTokProfile(username: string): Promise<DownloadResult> {
  const cleanUser = username.replace(/^@/, '');
  const profileUrl = `https://www.tiktok.com/@${encodeURIComponent(cleanUser)}`;

  const uas = [LINK_CRAWLER_UA, DISCORD_BOT_UA, BROWSER_UA];
  for (const ua of uas) {
    try {
      const res = await fetchWithTimeout(profileUrl, {
        timeoutMs: 8_000,
        headers: {
          'User-Agent': ua,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Encoding': 'gzip, deflate',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (!res.ok) continue;
      const html = await res.text();
      if (!html) continue;

      const avatarLarger = html.match(/"avatarLarger"\s*:\s*"([^"]+)"/)?.[1];
      const ogImage = metaContent(html, 'og:image');
      const rawAvatar = avatarLarger ? decodeJsonEscapes(avatarLarger) : ogImage || '';
      if (!rawAvatar || !rawAvatar.startsWith('http') || rawAvatar.includes('tiktok-logo')) {
        continue;
      }

      const nickMatch = html.match(/"nickname"\s*:\s*"([^"]+)"/)?.[1];
      const ogTitle = metaContent(html, 'og:title') || '';
      const displayName = nickMatch
        ? decodeJsonEscapes(nickMatch)
        : ogTitle.replace(/\s*\(@[^)]+\).*$/i, '').replace(/\s+on\s+TikTok.*$/i, '').trim() ||
          cleanUser;

      const sigMatch = html.match(/"signature"\s*:\s*"([^"]*)"/)?.[1];
      const ogDesc = metaContent(html, 'og:description') || '';
      const bio = sigMatch ? decodeJsonEscapes(sigMatch) : ogDesc;

      const followers = formatCompactCount(html.match(/"followerCount"\s*:\s*(\d+)/)?.[1]);
      const following = formatCompactCount(html.match(/"followingCount"\s*:\s*(\d+)/)?.[1]);
      const postsCount = formatCompactCount(html.match(/"videoCount"\s*:\s*(\d+)/)?.[1]);

      return {
        success: true,
        source: 'tiktok',
        title: `${displayName} (@${cleanUser})`,
        author: `@${cleanUser}`,
        description: bio,
        thumbnail: rawAvatar,
        mediaType: 'profile',
        url: rawAvatar,
        profile: {
          username: cleanUser,
          displayName,
          avatarUrl: rawAvatar,
          bio: bio || undefined,
          followers,
          following,
          postsCount,
        },
        qualities: [
          {
            label: 'HD Profile Picture (JPG)',
            url: rawAvatar,
            ext: 'jpg',
          },
        ],
        media: [
          {
            url: rawAvatar,
            type: 'image',
            title: `${displayName} (@${cleanUser}) Profile Picture`,
            thumbnail: rawAvatar,
            qualities: [{ label: 'HD Profile Picture (JPG)', url: rawAvatar, ext: 'jpg' }],
          },
        ],
      };
    } catch {
      continue;
    }
  }

  throw new Error(
    `Could not extract TikTok profile @${cleanUser}. Make sure the account exists and is public.`
  );
}

export async function extractTikTok(rawUrl: string): Promise<DownloadResult> {
  const resolved =
    rawUrl.includes('vm.tiktok.com') ||
    rawUrl.includes('vt.tiktok.com') ||
    rawUrl.includes('/t/')
      ? await resolveCanonicalUrl(rawUrl)
      : rawUrl;

  const profileUser = parseTikTokProfile(resolved) || parseTikTokProfile(rawUrl);
  if (profileUser) {
    return extractTikTokProfile(profileUser);
  }

  const raced = await firstResult([
    () => tryTikwm(resolved),
    () => tryCobaltExtract(resolved, 'tiktok'),
  ]);
  if (raced) return raced;

  const fallbackDirect = await firstResult([
    () => tryDirectTikTokScrape(resolved),
    () => tryCliptoExtract(resolved, 'tiktok'),
  ]);
  if (fallbackDirect) return fallbackDirect;

  throw new Error(
    'Could not extract this TikTok link. Make sure the video is public and try again.'
  );
}

// ============================================================================
// 2. TWITTER / X EXTRACTOR (fxTwitter + Syndication + vxTwitter + Profile API)
// ============================================================================
async function tryTwitterSyndication(statusId: string, handle: string): Promise<DownloadResult | null> {
  try {
    const token = ((Number(statusId) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
    const res = await fetchWithTimeout(
      `https://cdn.syndication.twimg.com/tweet-result?id=${encodeURIComponent(statusId)}&lang=en&token=${token}`,
      {
        timeoutMs: 6_000,
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json',
        },
      }
    );
    if (!res.ok) return null;
    const data: any = await res.json();
    if (!data || typeof data !== 'object') return null;

    const authorName = data.user?.name || handle;
    const authorScreen = data.user?.screen_name || handle;
    const text = (data.text || '').trim();
    const title = text ? text.slice(0, 100) : `Post by @${authorScreen}`;

    const mediaDetails: any[] = Array.isArray(data.mediaDetails) ? data.mediaDetails : [];
    if (mediaDetails.length > 0) {
      const items: NonNullable<DownloadResult['media']> = [];
      for (let idx = 0; idx < mediaDetails.length; idx++) {
        const m = mediaDetails[idx];
        if ((m.type === 'video' || m.type === 'animated_gif') && m.video_info?.variants) {
          const mp4s = (m.video_info.variants as any[])
            .filter((v) => v?.url && v.content_type === 'video/mp4')
            .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
          if (mp4s[0]?.url) {
            items.push({
              url: mp4s[0].url,
              type: 'video',
              title: `${title} (${idx + 1})`,
              thumbnail: m.media_url_https || '',
              qualities: mp4s.map((v) => ({
                label: v.bitrate ? `MP4 (${Math.round(v.bitrate / 1000)} kbps)` : 'HD Video (MP4)',
                url: v.url,
                ext: 'mp4',
              })),
            });
          }
        } else if (m.media_url_https) {
          items.push({
            url: m.media_url_https,
            type: 'image',
            title: `${title} (${idx + 1})`,
            thumbnail: m.media_url_https,
            qualities: [{ label: 'Original Image (JPG)', url: m.media_url_https, ext: 'jpg' }],
          });
        }
      }

      if (items.length === 1) {
        return {
          success: true,
          source: 'x',
          title,
          description: text,
          author: `${authorName} (@${authorScreen})`,
          thumbnail: items[0].thumbnail,
          mediaType: items[0].type,
          url: items[0].url,
          qualities: items[0].qualities,
        };
      }
      if (items.length > 1) {
        return {
          success: true,
          source: 'x',
          title,
          description: text,
          author: `${authorName} (@${authorScreen})`,
          thumbnail: items[0].thumbnail,
          mediaType: 'carousel',
          url: items[0].url,
          qualities: items[0].qualities,
          media: items,
        };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function trySingleFxOrVxEndpoint(
  apiUrl: string,
  handle: string
): Promise<DownloadResult | null> {
  try {
    const res = await fetchWithTimeout(apiUrl, {
      timeoutMs: 5_000,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return null;
    const raw: any = await res.json();
    const data = raw?.tweet ?? raw;
    if (!data) return null;

    const mediaList: any[] =
      data.media_extended ||
      data.media?.all ||
      [...(data.media?.videos || []), ...(data.media?.photos || [])];
    if (!Array.isArray(mediaList) || mediaList.length === 0) return null;

    const authorName = data.user_name || data.author?.name || handle;
    const authorScreen = data.user_screen_name || data.author?.screen_name || handle;
    const text = (data.text || '').trim();
    const title = text ? text.slice(0, 100) : `Post by @${authorScreen}`;

    const videos = mediaList.filter(
      (m: any) => m?.type === 'video' || m?.type === 'gif' || m?.type === 'animated_gif'
    );
    const photos = mediaList.filter((m: any) => m?.type === 'image' || m?.type === 'photo');

    if (videos.length === 1 && photos.length === 0) {
      const v = videos[0];
      const videoUrl = v.url;
      if (!videoUrl) return null;
      const qualities: MediaQuality[] = [
        {
          label: v.type === 'video' ? 'HD Video (MP4)' : 'Animated GIF (MP4)',
          url: videoUrl,
          ext: 'mp4',
        },
      ];
      if (Array.isArray(v.variants)) {
        const sortedVariants = [...v.variants]
          .filter((variant: any) => variant?.url && variant.url !== videoUrl && variant.content_type === 'video/mp4')
          .sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0));
        for (const variant of sortedVariants) {
          qualities.push({
            label: variant.bitrate
              ? `MP4 (${Math.round(variant.bitrate / 1000)} kbps)`
              : 'Alternative MP4',
            url: variant.url,
            ext: 'mp4',
          });
        }
      }
      const rawDuration = v.duration_millis
        ? Math.round(v.duration_millis / 1000)
        : typeof v.duration === 'number'
        ? Math.round(v.duration)
        : 0;
      return {
        success: true,
        source: 'x',
        title,
        description: text,
        author: `${authorName} (@${authorScreen})`,
        thumbnail: v.thumbnail_url || '',
        length: rawDuration,
        mediaType: 'video',
        url: videoUrl,
        qualities,
      };
    }

    // Multiple items (videos and/or images) or single photo
    const items = mediaList
      .filter((m: any) => m?.url)
      .map((m: any, idx: number) => {
        const isVid = m.type === 'video' || m.type === 'gif' || m.type === 'animated_gif';
        return {
          url: m.url,
          type: (isVid ? 'video' : 'image') as 'video' | 'image',
          title: `${title} (${idx + 1})`,
          thumbnail: m.thumbnail_url || m.url,
          qualities: [
            {
              label: isVid ? 'HD Video (MP4)' : 'Original Image (JPG)',
              url: m.url,
              ext: isVid ? 'mp4' : 'jpg',
            },
          ],
        };
      });

    if (items.length === 0) return null;
    if (items.length === 1 && items[0].type === 'image') {
      return {
        success: true,
        source: 'x',
        title,
        description: text,
        author: `${authorName} (@${authorScreen})`,
        thumbnail: items[0].thumbnail,
        mediaType: 'image',
        url: items[0].url,
        qualities: items[0].qualities,
      };
    }

    return {
      success: true,
      source: 'x',
      title,
      description: text,
      author: `${authorName} (@${authorScreen})`,
      thumbnail: items[0].thumbnail,
      mediaType: 'carousel',
      url: items[0].url,
      qualities: items[0].qualities,
      media: items,
    };
  } catch {
    return null;
  }
}

async function tryVxOrFxTwitter(url: string): Promise<DownloadResult | null> {
  const resolved = url.includes('//t.co/') ? await resolveCanonicalUrl(url) : url;
  const match = resolved.match(/(?:twitter|x)\.com\/(?:i\/web|([^/?#]+))\/status(?:es)?\/(\d+)/i);
  if (!match) return null;
  const handle = match[1] || 'i';
  const statusId = match[2];

  const endpoints = [
    `https://api.fxtwitter.com/status/${statusId}`,
    `https://api.fxtwitter.com/${handle}/status/${statusId}`,
  ];

  return firstResult([
    () => tryTwitterSyndication(statusId, handle),
    ...endpoints.map((apiUrl) => () => trySingleFxOrVxEndpoint(apiUrl, handle)),
  ]);
}

async function extractTwitterProfile(handle: string): Promise<DownloadResult> {
  const cleanHandle = handle.replace(/^@/, '');
  const res = await fetchWithTimeout(`https://api.fxtwitter.com/${encodeURIComponent(cleanHandle)}`, {
    timeoutMs: 6_500,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Could not find X/Twitter profile @${cleanHandle}.`);
  }
  const data: any = await res.json();
  const user = data?.user;
  if (!user) {
    throw new Error(`Could not extract X/Twitter profile metadata for @${cleanHandle}.`);
  }

  const rawAvatar = typeof user.avatar_url === 'string' ? user.avatar_url : '';
  const hdAvatar = rawAvatar ? rawAvatar.replace(/_normal(\.[a-z0-9]+)$/i, '_400x400$1') : undefined;
  const bannerUrl = typeof user.banner_url === 'string' && user.banner_url.startsWith('http') ? user.banner_url : undefined;

  if (!hdAvatar && !bannerUrl) {
    throw new Error(`No profile picture or banner available for @${cleanHandle}.`);
  }

  const username = user.screen_name || cleanHandle;
  const displayName = user.name || username;
  const qualities: MediaQuality[] = [];
  const media: NonNullable<DownloadResult['media']> = [];

  if (hdAvatar) {
    qualities.push({ label: 'HD Profile Picture (JPG)', url: hdAvatar, ext: 'jpg' });
    media.push({
      url: hdAvatar,
      type: 'image',
      title: `${displayName} (@${username}) Profile Picture`,
      thumbnail: hdAvatar,
      qualities: [{ label: 'HD Profile Picture (JPG)', url: hdAvatar, ext: 'jpg' }],
    });
  }
  if (bannerUrl) {
    qualities.push({ label: 'Cover Banner (JPG)', url: bannerUrl, ext: 'jpg' });
    media.push({
      url: bannerUrl,
      type: 'image',
      title: `${displayName} (@${username}) Cover Banner`,
      thumbnail: bannerUrl,
      qualities: [{ label: 'Cover Banner (JPG)', url: bannerUrl, ext: 'jpg' }],
    });
  }

  return {
    success: true,
    source: 'x',
    title: `${displayName} (@${username})`,
    author: `@${username}`,
    description: user.description || '',
    thumbnail: hdAvatar || bannerUrl,
    mediaType: 'profile',
    url: hdAvatar || bannerUrl,
    profile: {
      username,
      displayName,
      avatarUrl: hdAvatar,
      bannerUrl,
      bio: user.description || undefined,
      followers: formatCompactCount(user.followers),
      following: formatCompactCount(user.following),
      postsCount: formatCompactCount(user.tweets),
    },
    qualities,
    media,
  };
}

export async function extractTwitter(url: string): Promise<DownloadResult> {
  const vx = await tryVxOrFxTwitter(url);
  if (vx) return vx;

  const profileHandle = parseTwitterProfile(url);
  if (profileHandle) {
    return extractTwitterProfile(profileHandle);
  }

  const fallback = await firstResult([
    () => tryCliptoExtract(url, 'x'),
    () => tryCobaltExtract(url, 'x'),
  ]);
  if (fallback) return fallback;

  throw new Error(
    'Could not extract media from this X/Twitter post. Make sure the post is public and contains a video or image.'
  );
}

// ============================================================================
// 3. INSTAGRAM EXTRACTOR (Embed Captioned + Crawler View + Cobalt)
// ============================================================================
function extractBalancedJson(text: string, start: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function extractInstagramContextJson(html: string): any | null {
  const key = '"contextJSON":';
  let searchFrom = 0;
  while (true) {
    const idx = html.indexOf(key, searchFrom);
    if (idx === -1) break;
    const quoteStart = html.indexOf('"', idx + key.length);
    if (quoteStart === -1) break;

    let i = quoteStart + 1;
    let escaped = false;
    for (; i < html.length; i++) {
      const ch = html[i];
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') break;
    }
    searchFrom = i + 1;

    const token = html.slice(quoteStart, i + 1);
    try {
      const inner = JSON.parse(token) as string;
      const obj = JSON.parse(inner);
      const media = obj?.gql_data?.shortcode_media || obj?.context?.media;
      if (media) return media;
    } catch {
      // continue scanning
    }
  }

  const scKey = '"shortcode_media":';
  const scIdx = html.indexOf(scKey);
  if (scIdx !== -1) {
    const braceStart = html.indexOf('{', scIdx + scKey.length);
    if (braceStart !== -1) {
      const raw = extractBalancedJson(html, braceStart);
      if (raw) {
        try {
          return JSON.parse(raw);
        } catch {
          // ignore
        }
      }
    }
  }
  return null;
}

async function tryInstagramEmbed(
  shortcode: string,
  expectsVideo: boolean
): Promise<{ result: DownloadResult | null; isVideo: boolean }> {
  const embedUrl = `https://www.instagram.com/p/${shortcode}/embed/captioned/`;
  const res = await fetchWithTimeout(embedUrl, {
    timeoutMs: 9_000,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
    },
  });
  if (!res.ok) return { result: null, isVideo: expectsVideo };
  const html = await res.text();
  if (!html) return { result: null, isVideo: expectsVideo };

  const declaredVideo =
    expectsVideo ||
    /data-media-type=["']GraphVideo["']/i.test(html) ||
    /"is_video"\s*:\s*true/i.test(html);

  const media = extractInstagramContextJson(html);
  if (media) {
    const username = media.owner?.username || 'instagram';
    const caption = media.edge_media_to_caption?.edges?.[0]?.node?.text?.trim() || '';
    const title = caption ? caption.slice(0, 90) : `Instagram post by @${username}`;
    const children = media.edge_sidecar_to_children?.edges;

    if (Array.isArray(children) && children.length > 0) {
      const items: NonNullable<DownloadResult['media']> = [];
      let hasUnresolvedVideo = false;
      for (let i = 0; i < children.length; i++) {
        const node = children[i]?.node;
        if (!node) continue;
        if (node.is_video) {
          if (!node.video_url) {
            hasUnresolvedVideo = true;
            continue;
          }
          items.push({
            url: node.video_url,
            type: 'video',
            title: `${title} (${i + 1})`,
            thumbnail: node.display_url || '',
            qualities: [{ label: 'HD Video (MP4)', url: node.video_url, ext: 'mp4' }],
          });
        } else if (node.display_url) {
          items.push({
            url: node.display_url,
            type: 'image',
            title: `${title} (${i + 1})`,
            thumbnail: node.display_url,
            qualities: [{ label: 'Original Image (JPG)', url: node.display_url, ext: 'jpg' }],
          });
        }
      }
      if (items.length > 0 && !hasUnresolvedVideo) {
        return {
          result: {
            success: true,
            source: 'instagram',
            title,
            description: caption,
            author: `@${username}`,
            thumbnail: media.display_url || items[0].thumbnail || '',
            mediaType: items.length > 1 ? 'carousel' : items[0].type,
            url: items[0].url,
            qualities: items[0].qualities,
            media: items,
          },
          isVideo: declaredVideo,
        };
      }
    }

    if (media.is_video && media.video_url) {
      return {
        result: {
          success: true,
          source: 'instagram',
          title: caption ? caption.slice(0, 90) : `Instagram Reel by @${username}`,
          description: caption,
          author: `@${username}`,
          thumbnail: media.display_url || '',
          length: typeof media.video_duration === 'number' ? Math.round(media.video_duration) : undefined,
          mediaType: 'video',
          url: media.video_url,
          qualities: [{ label: 'HD Reel Video (MP4)', url: media.video_url, ext: 'mp4' }],
        },
        isVideo: true,
      };
    }

    if (!media.is_video && !declaredVideo && media.display_url) {
      return {
        result: {
          success: true,
          source: 'instagram',
          title,
          description: caption,
          author: `@${username}`,
          thumbnail: media.display_url,
          mediaType: 'image',
          url: media.display_url,
          qualities: [{ label: 'Original Photo (JPG)', url: media.display_url, ext: 'jpg' }],
        },
        isVideo: false,
      };
    }
  }

  // Fallback for escaped video_url / playback_url in embed scripts (Instagram Reels)
  const videoPatterns = [
    /"video_url"\s*:\s*"(https?:[^"]+)"/i,
    /video_url\\"\s*:\s*\\"((?:https?:\\\/\\\/|https?:\/\/)[^"\\]+(?:\\.[^"\\]*)*)/i,
    /"playback_url"\s*:\s*"(https?:[^"]+)"/i,
    /playback_url\\"\s*:\s*\\"((?:https?:\\\/\\\/|https?:\/\/)[^"\\]+(?:\\.[^"\\]*)*)/i,
  ];
  for (const pattern of videoPatterns) {
    const vm = html.match(pattern);
    if (vm?.[1]) {
      const videoUrl = decodeHtmlEntities(decodeJsonEscapes(vm[1]));
      if (isSafeUpstreamUrl(videoUrl) && (videoUrl.includes('.mp4') || videoUrl.includes('cdninstagram') || videoUrl.includes('fbcdn'))) {
        const imgMatch = html.match(/<img\b[^>]*class=["'][^"']*EmbeddedMediaImage[^"']*["'][^>]*src=["']([^"']+)["']/i);
        const thumbUrl = imgMatch?.[1] ? decodeHtmlEntities(imgMatch[1]) : '';
        const userMatch = html.match(/class=["'][^"']*UsernameText[^"']*["'][^>]*>([^<]+)</i);
        const username = userMatch?.[1]?.trim() || 'instagram';
        return {
          result: {
            success: true,
            source: 'instagram',
            title: `Instagram Reel by @${username}`,
            author: `@${username}`,
            thumbnail: thumbUrl,
            mediaType: 'video',
            url: videoUrl,
            qualities: [{ label: 'HD Reel Video (MP4)', url: videoUrl, ext: 'mp4' }],
          },
          isVideo: true,
        };
      }
    }
  }

  // Fallback for photo embeds (skip if declaredVideo/expectsVideo so Reels don't return a static cover image)
  if (!declaredVideo && !expectsVideo) {
    const imgMatch = html.match(/<img\b[^>]*class=["'][^"']*EmbeddedMediaImage[^"']*["'][^>]*src=["']([^"']+)["']/i);
    if (imgMatch?.[1]) {
      const imgUrl = decodeHtmlEntities(imgMatch[1]);
      return {
        result: {
          success: true,
          source: 'instagram',
          title: `Instagram Media (${shortcode})`,
          thumbnail: imgUrl,
          mediaType: 'image',
          url: imgUrl,
          qualities: [{ label: 'Original Photo (JPG)', url: imgUrl, ext: 'jpg' }],
        },
        isVideo: false,
      };
    }
  }

  return { result: null, isVideo: declaredVideo };
}

let sharedUltraIgdlClient: any = null;

async function getUltraIgdlClient(): Promise<any> {
  if (sharedUltraIgdlClient) return sharedUltraIgdlClient;
  const mod: any = await import('ultra-igdl');
  const UltraClass = mod?.ultraigdl || mod?.default?.ultraigdl || mod?.default;
  if (!UltraClass) return null;
  sharedUltraIgdlClient = new UltraClass({
    timeoutMs: 7_500,
    retries: 1,
    userAgentRotation: true,
  });
  return sharedUltraIgdlClient;
}

async function tryUltraIgdl(
  canonicalUrl: string,
  expectsVideo: boolean
): Promise<DownloadResult | null> {
  try {
    const client = await getUltraIgdlClient();
    if (!client) return null;
    const res = await client.download(canonicalUrl);
    if (!res || res.code !== 200 || !Array.isArray(res.media) || res.media.length === 0) {
      return null;
    }

    const validItems = res.media.filter(
      (m: any) => m && typeof m.url === 'string' && isSafeUpstreamUrl(m.url)
    );
    if (validItems.length === 0) return null;

    const hasVideo = validItems.some((m: any) => m.type === 'video');
    if (expectsVideo && !hasVideo) {
      return null;
    }

    const username = typeof res.username === 'string' && res.username.trim()
      ? res.username.trim().replace(/^@/, '')
      : 'instagram';
    const caption = typeof res.caption === 'string' ? res.caption.trim() : '';
    const title = caption
      ? caption.slice(0, 90)
      : `Instagram ${hasVideo ? 'Reel' : 'Post'} by @${username}`;
    const views =
      typeof res.engagement?.views === 'number' ? res.engagement.views : undefined;

    if (validItems.length > 1) {
      const items: NonNullable<DownloadResult['media']> = validItems.map((m: any, idx: number) => {
        const isVid = m.type === 'video';
        return {
          url: m.url,
          type: isVid ? 'video' : 'image',
          title: `${title} (${idx + 1})`,
          thumbnail: m.thumbnail || (!isVid ? m.url : ''),
          qualities: [
            {
              label: isVid ? 'HD Video (MP4)' : 'Original Photo (JPG)',
              url: m.url,
              ext: isVid ? 'mp4' : 'jpg',
            },
          ],
        };
      });

      return {
        success: true,
        source: 'instagram',
        title,
        description: caption,
        author: `@${username}`,
        thumbnail: items[0].thumbnail || items[0].url,
        mediaType: 'carousel',
        url: items[0].url,
        qualities: items[0].qualities,
        media: items,
        views,
      };
    }

    const primary = validItems.find((m: any) => m.type === 'video') || validItems[0];
    const isVid = primary.type === 'video';
    return {
      success: true,
      source: 'instagram',
      title,
      description: caption,
      author: `@${username}`,
      thumbnail: primary.thumbnail || (!isVid ? primary.url : ''),
      mediaType: isVid ? 'video' : 'image',
      url: primary.url,
      qualities: [
        {
          label: isVid ? 'HD Reel Video (MP4)' : 'Original Photo (JPG)',
          url: primary.url,
          ext: isVid ? 'mp4' : 'jpg',
        },
      ],
      views,
    };
  } catch {
    return null;
  }
}

async function tryInstagramCrawler(shortcode: string, expectsVideo: boolean = false): Promise<DownloadResult | null> {
  const mediaId = instagramMediaId(shortcode) || shortcode;
  const res = await fetchWithTimeout(`https://www.instagram.com/p/${shortcode}/`, {
    timeoutMs: 9_000,
    headers: {
      'User-Agent': LINK_CRAWLER_UA,
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!res.ok) return null;
  const html = await res.text();
  const parsed = parseInstagramCrawlerMedia(html, mediaId);
  const ogTitle = decodeHtmlEntities(metaContent(html, 'og:title') || `Instagram (${shortcode})`).slice(0, 100);
  const ogDesc = decodeHtmlEntities(metaContent(html, 'og:description') || '');

  // 1. Video Reel
  const videoUrl =
    parsed?.videoUrl ||
    metaContent(html, 'og:video') ||
    metaContent(html, 'og:video:secure_url') ||
    metaContent(html, 'twitter:player:stream');
  if (videoUrl && isSafeUpstreamUrl(videoUrl)) {
    const poster = parsed?.poster || metaContent(html, 'og:image') || '';
    return {
      success: true,
      source: 'instagram',
      title: ogTitle,
      description: ogDesc,
      thumbnail: poster,
      length: Math.round(parsed?.duration || 0) || undefined,
      mediaType: 'video',
      url: videoUrl,
      qualities: [{ label: 'HD Reel Video (MP4)', url: videoUrl, ext: 'mp4' }],
    };
  }

  // 2. Photo / Image post fallback (skip when expectsVideo is true so Reels resolve via video extractors)
  if (!expectsVideo) {
    const ogImg = metaContent(html, 'og:image') || metaContent(html, 'twitter:image');
    if (ogImg && isSafeUpstreamUrl(ogImg) && !ogImg.includes('static.cdninstagram.com')) {
      return {
        success: true,
        source: 'instagram',
        title: ogTitle,
        description: ogDesc,
        thumbnail: ogImg,
        mediaType: 'image',
        url: ogImg,
        qualities: [{ label: 'Original Photo (JPG)', url: ogImg, ext: 'jpg' }],
        media: [
          {
            url: ogImg,
            type: 'image',
            title: ogTitle,
            thumbnail: ogImg,
            qualities: [{ label: 'Original Photo (JPG)', url: ogImg, ext: 'jpg' }],
          },
        ],
      };
    }
  }

  return null;
}

function isValidInstagramProfileImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return false;
  if (trimmed.includes('static.cdninstagram.com/rsrc.php')) return false;
  if (trimmed.includes('/rsrc.php/')) return false;
  return true;
}

export function parseInstagramProfileEmbedHtml(
  html: string,
  fallbackUsername: string
): {
  username: string;
  displayName?: string;
  avatarUrl?: string;
  bio?: string;
  followers?: string;
  following?: string;
  postsCount?: string;
} | null {
  if (!html) return null;
  const cleanFallback = fallbackUsername.replace(/^@/, '');

  const key = '"contextJSON":';
  let searchFrom = 0;
  while (true) {
    const idx = html.indexOf(key, searchFrom);
    if (idx === -1) break;
    const quoteStart = html.indexOf('"', idx + key.length);
    if (quoteStart === -1) break;

    let i = quoteStart + 1;
    let escaped = false;
    for (; i < html.length; i++) {
      const ch = html[i];
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') break;
    }
    searchFrom = i + 1;

    const token = html.slice(quoteStart, i + 1);
    try {
      const inner = JSON.parse(token) as string;
      const obj = JSON.parse(inner);
      const ctx = obj?.context || obj?.gql_data?.user || obj;
      if (ctx && (ctx.profile_pic_url || ctx.username)) {
        const avatar = isValidInstagramProfileImageUrl(ctx.profile_pic_url)
          ? ctx.profile_pic_url
          : undefined;
        return {
          username: ctx.username || cleanFallback,
          displayName: ctx.full_name || ctx.username || cleanFallback,
          avatarUrl: avatar,
          bio: typeof ctx.biography === 'string' && ctx.biography ? ctx.biography : undefined,
          followers: formatCompactCount(
            ctx.followers_count ?? ctx.edge_followed_by?.count
          ),
          following: formatCompactCount(ctx.following_count ?? ctx.edge_follow?.count),
          postsCount: formatCompactCount(
            ctx.posts_count ?? ctx.edge_owner_to_timeline_media?.count
          ),
        };
      }
    } catch {
      // continue scanning
    }
  }

  // Regex fallback on raw HTML for profile_pic_url
  const picMatch =
    html.match(/"hd_profile_pic_url_info"\s*:\s*\{\s*"url"\s*:\s*"([^"]+)"/) ||
    html.match(/"profile_pic_url_hd"\s*:\s*"([^"]+)"/) ||
    html.match(/"profile_pic_url"\s*:\s*"([^"]+)"/);
  if (picMatch?.[1]) {
    const decodedUrl = decodeJsonEscapes(picMatch[1]);
    if (isValidInstagramProfileImageUrl(decodedUrl)) {
      const nameMatch = html.match(/"full_name"\s*:\s*"([^"]*)"/)?.[1];
      return {
        username: cleanFallback,
        displayName: nameMatch ? decodeJsonEscapes(nameMatch) : cleanFallback,
        avatarUrl: decodedUrl,
      };
    }
  }

  return null;
}

async function tryInstagramProfileEmbed(username: string) {
  const cleanUser = username.replace(/^@/, '');
  const embedUrl = `https://www.instagram.com/${encodeURIComponent(cleanUser)}/embed/`;
  const res = await fetchWithTimeout(embedUrl, {
    timeoutMs: 8_000,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
    },
  });
  if (!res.ok) return null;
  const html = await res.text();
  return parseInstagramProfileEmbedHtml(html, cleanUser);
}

async function tryInstagramProfileMeta(username: string) {
  const cleanUser = username.replace(/^@/, '');
  const profileUrl = `https://www.instagram.com/${encodeURIComponent(cleanUser)}/`;
  const res = await fetchWithTimeout(profileUrl, {
    timeoutMs: 7_500,
    headers: {
      'User-Agent': DISCORD_BOT_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Encoding': 'gzip, deflate',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!res.ok) return null;
  const html = await res.text();
  if (!html) return null;

  const ogImg = metaContent(html, 'og:image');
  const ogTitle = metaContent(html, 'og:title') || '';
  const ogDesc = metaContent(html, 'og:description') || '';
  const metaDesc = metaContent(html, 'description') || ogDesc;

  const avatarUrl = isValidInstagramProfileImageUrl(ogImg) ? ogImg : undefined;
  if (!avatarUrl && !ogTitle) return null;

  // Example ogTitle: "National Geographic (@natgeo) • Instagram profile"
  const displayName =
    ogTitle
      .replace(/\s*\(@[^)]+\).*$/i, '')
      .replace(/\s*[•|-]\s*Instagram.*$/i, '')
      .trim() || cleanUser;

  // Example metaDesc: "268M Followers, 196 Following, 32K Posts - National Geographic (@natgeo) on Instagram: \"Step into wonder...\""
  const followers = metaDesc.match(/([\d.,]+[KMB]?)\s+Followers/i)?.[1];
  const following = metaDesc.match(/([\d.,]+[KMB]?)\s+Following/i)?.[1];
  const postsCount = metaDesc.match(/([\d.,]+[KMB]?)\s+Posts/i)?.[1];
  const bioMatch = metaDesc.match(/on Instagram:\s*["“]?([\s\S]*?)["”]?$/i)?.[1];

  return {
    username: cleanUser,
    displayName,
    avatarUrl,
    bio: bioMatch ? bioMatch.trim() : undefined,
    followers,
    following,
    postsCount,
  };
}

async function tryInstagramWebProfileApi(username: string) {
  const cleanUser = username.replace(/^@/, '');
  const apiUrl = `https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(cleanUser)}`;
  const res = await fetchWithTimeout(apiUrl, {
    timeoutMs: 6_500,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
      'X-IG-App-ID': '936619743392459',
      Accept: 'application/json',
      'Accept-Language': 'en-US,en;q=0.9',
      Referer: `https://www.instagram.com/${cleanUser}/`,
    },
  });
  if (!res.ok) return null;
  const data: any = await res.json();
  const user = data?.data?.user;
  if (!user) return null;

  const hdUrl =
    user.hd_profile_pic_url_info?.url ||
    user.profile_pic_url_hd ||
    user.profile_pic_versions?.[0]?.url ||
    user.profile_pic_url;

  const avatarUrl = isValidInstagramProfileImageUrl(hdUrl) ? hdUrl : undefined;
  return {
    username: user.username || cleanUser,
    displayName: user.full_name || user.username || cleanUser,
    avatarUrl,
    stdAvatarUrl: isValidInstagramProfileImageUrl(user.profile_pic_url)
      ? user.profile_pic_url
      : undefined,
    bio: typeof user.biography === 'string' && user.biography ? user.biography : undefined,
    followers: formatCompactCount(user.edge_followed_by?.count ?? user.follower_count),
    following: formatCompactCount(user.edge_follow?.count ?? user.following_count),
    postsCount: formatCompactCount(
      user.edge_owner_to_timeline_media?.count ?? user.media_count
    ),
  };
}

export async function extractInstagramProfile(
  username: string,
  sourcePlatform: SupportedPlatform = 'instagram'
): Promise<DownloadResult> {
  const cleanUser = username.replace(/^@/, '');

  const [embedRes, metaRes, apiRes] = await Promise.allSettled([
    tryInstagramProfileEmbed(cleanUser),
    tryInstagramProfileMeta(cleanUser),
    tryInstagramWebProfileApi(cleanUser),
  ]);

  const embed = embedRes.status === 'fulfilled' ? embedRes.value : null;
  const meta = metaRes.status === 'fulfilled' ? metaRes.value : null;
  const api = apiRes.status === 'fulfilled' ? apiRes.value : null;

  // Prefer the highest resolution valid avatar URL (api hd -> meta og:image -> embed contextJSON)
  const primaryAvatar = api?.avatarUrl || meta?.avatarUrl || embed?.avatarUrl;
  if (!primaryAvatar) {
    throw new Error(
      `Could not extract profile picture for @${cleanUser}. Make sure the Instagram profile exists and is public.`
    );
  }

  const finalUsername = api?.username || embed?.username || meta?.username || cleanUser;
  const displayName =
    api?.displayName || embed?.displayName || meta?.displayName || finalUsername;
  const bio = api?.bio || meta?.bio || embed?.bio;
  const followers = api?.followers || embed?.followers || meta?.followers;
  const following = api?.following || meta?.following || embed?.following;
  const postsCount = api?.postsCount || embed?.postsCount || meta?.postsCount;

  const qualities: MediaQuality[] = [
    {
      label: 'HD Profile Picture (JPG)',
      url: primaryAvatar,
      ext: 'jpg',
    },
  ];
  const secondaryAvatar = embed?.avatarUrl && embed.avatarUrl !== primaryAvatar
    ? embed.avatarUrl
    : api?.stdAvatarUrl && api.stdAvatarUrl !== primaryAvatar
      ? api.stdAvatarUrl
      : undefined;
  if (secondaryAvatar) {
    qualities.push({
      label: 'Standard Profile Picture (JPG)',
      url: secondaryAvatar,
      ext: 'jpg',
    });
  }

  return {
    success: true,
    source: sourcePlatform,
    title: `${displayName} (@${finalUsername})`,
    author: `@${finalUsername}`,
    description: bio || '',
    thumbnail: primaryAvatar,
    mediaType: 'profile',
    url: primaryAvatar,
    profile: {
      username: finalUsername,
      displayName,
      avatarUrl: primaryAvatar,
      bio,
      followers,
      following,
      postsCount,
    },
    qualities,
    media: [
      {
        url: primaryAvatar,
        type: 'image',
        title: `${displayName} (@${finalUsername}) Profile Picture`,
        thumbnail: primaryAvatar,
        qualities,
      },
    ],
  };
}

export async function extractInstagram(rawUrl: string): Promise<DownloadResult> {
  if (parseInstagramStory(rawUrl)) {
    throw new Error(
      'This is an Instagram story or highlight — Instagram only serves stories to logged-in accounts. Public posts, reels, and carousels work without login.'
    );
  }

  const resolved =
    rawUrl.includes('/share/') || rawUrl.includes('instagr.am') || rawUrl.includes('ig.me')
      ? await resolveCanonicalUrl(rawUrl)
      : unwrapLoginWall(rawUrl);

  if (parseInstagramStory(resolved)) {
    throw new Error(
      'This is an Instagram story or highlight — Instagram only serves stories to logged-in accounts. Public posts, reels, and carousels work without login.'
    );
  }

  const shortcode = parseInstagramShortcode(resolved) || parseInstagramShortcode(rawUrl);
  if (!shortcode) {
    const profileUsername = parseInstagramProfile(resolved) || parseInstagramProfile(rawUrl);
    if (profileUsername) {
      return extractInstagramProfile(profileUsername, 'instagram');
    }
    throw new Error(
      'Could not find a valid Instagram post, reel, or public profile in this URL.'
    );
  }

  const expectsVideo = /\/(?:reel|reels|tv)\//i.test(resolved) || /\/(?:reel|reels|tv)\//i.test(rawUrl);
  const canonicalUrl = expectsVideo
    ? `https://www.instagram.com/reel/${shortcode}/`
    : `https://www.instagram.com/p/${shortcode}/`;

  // Run all fast Instagram Reels/Post extractors in parallel without sequential pre-flight delay
  const raced = await firstResult([
    () => tryInstagramEmbed(shortcode, expectsVideo).then((r) => r.result),
    () => tryInstagramCrawler(shortcode, expectsVideo),
    () => tryCliptoExtract(canonicalUrl, 'instagram', expectsVideo),
    () => tryUltraIgdl(canonicalUrl, expectsVideo),
    () =>
      tryCobaltExtract(`https://www.instagram.com/p/${shortcode}/`, 'instagram').then((res) => {
        // Guard against Cobalt returning a single cover image when extracting a Reel
        if (expectsVideo && res && res.mediaType === 'image' && (!res.media || res.media.length <= 1)) {
          return null;
        }
        return res;
      }),
  ]);

  if (raced) {
    if (raced.mediaType === 'video' && Array.isArray(raced.qualities)) {
      raced.qualities = raced.qualities.map((q) => ({
        ...q,
        label: q.isAudio ? q.label : q.label.includes('Reel') ? q.label : 'HD Reel Video (MP4)',
      }));
    }
    return raced;
  }

  throw new Error(
    'Could not extract this Instagram Reel or post. Make sure the account and post are public, then try again.'
  );
}

// ============================================================================
// 4. YOUTUBE EXTRACTOR (Dedicated Self-Contained Engine: Videos, Shorts, Channel Logo/Banner, Community Posts, Playlists)
// ============================================================================
import {
  parseYouTubeChannelData,
  extractYouTubeChannel,
  extractYouTubePost,
  extractYouTubePlaylist,
  resolveYouTubeSaveTubeStream,
  resolveYouTubeVideoStream,
  prepareYouTubeDownload,
  isDirectAttachmentCdnUrl,
  extractYouTube,
} from './youtubeEngine';

export {
  parseYouTubeChannelData,
  extractYouTubeChannel,
  extractYouTubePost,
  extractYouTubePlaylist,
  resolveYouTubeSaveTubeStream,
  resolveYouTubeVideoStream,
  prepareYouTubeDownload,
  isDirectAttachmentCdnUrl,
  extractYouTube,
};


// ============================================================================
// 5. FACEBOOK EXTRACTOR (Plugin Embed + Watch/Reel Crawler HTML + Cobalt)
// ============================================================================
function parseFacebookHtml(html: string, originalUrl: string): DownloadResult | null {
  if (!html) return null;

  const pickKey = (...keys: string[]): string => {
    for (const key of keys) {
      const re = new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`);
      const m = html.match(re);
      if (m?.[1]) {
        const decoded = decodeJsonEscapes(m[1]);
        if (decoded.startsWith('http')) return decoded;
      }
    }
    return '';
  };

  const hdUrl = pickKey(
    'browser_native_hd_url',
    'playable_url_quality_hd',
    'hd_src_no_ratelimit',
    'hd_src'
  );
  const sdUrl = pickKey(
    'browser_native_sd_url',
    'playable_url',
    'sd_src_no_ratelimit',
    'sd_src'
  );

  const primaryUrl = hdUrl || sdUrl;
  if (!primaryUrl) return null;

  const qualities: MediaQuality[] = [];
  if (hdUrl) qualities.push({ label: 'HD Video (MP4)', url: hdUrl, ext: 'mp4' });
  if (sdUrl && sdUrl !== hdUrl) qualities.push({ label: 'SD Video (MP4)', url: sdUrl, ext: 'mp4' });

  const rawTitle = metaContent(html, 'og:title') || pageTitle(html) || '';
  const cleanTitle = /^facebook$/i.test(rawTitle.trim())
    ? metaContent(html, 'og:description') || 'Facebook Video'
    : rawTitle || 'Facebook Video';
  const thumbnail = decodeHtmlEntities(metaContent(html, 'og:image') || '');

  const durationMsMatch = html.match(/"playable_duration_in_ms"\s*:\s*(\d+)/);
  const durationSecMatch = html.match(/"length_in_second"\s*:\s*(\d+)/);
  const length = durationMsMatch?.[1]
    ? Math.round(Number(durationMsMatch[1]) / 1000)
    : durationSecMatch?.[1]
    ? Number(durationSecMatch[1])
    : undefined;

  return {
    success: true,
    source: 'facebook',
    title: cleanTitle.slice(0, 100),
    description: metaContent(html, 'og:description') || '',
    thumbnail,
    length,
    mediaType: 'video',
    url: primaryUrl,
    qualities,
  };
}

async function tryFacebookPlugin(resolvedUrl: string, originalUrl: string): Promise<DownloadResult | null> {
  const pluginUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(resolvedUrl)}`;
  const res = await fetchWithTimeout(pluginUrl, {
    timeoutMs: 9_000,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!res.ok) return null;
  const html = await res.text();
  return parseFacebookHtml(html, originalUrl);
}

async function tryFacebookWatchScrape(resolvedUrl: string, originalUrl: string): Promise<DownloadResult | null> {
  const res = await fetchWithTimeout(resolvedUrl, {
    timeoutMs: 9_000,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!res.ok) return null;
  const html = await res.text();
  return parseFacebookHtml(html, originalUrl);
}

export async function extractFacebook(rawUrl: string): Promise<DownloadResult> {
  if (isFacebookStory(rawUrl)) {
    throw new Error(
      'This is a Facebook story — Facebook serves stories only to logged-in accounts. Public videos, reels, and watch links work without login.'
    );
  }

  const resolved = isFacebookShortLink(rawUrl) ? await resolveCanonicalUrl(rawUrl) : rawUrl;
  if (isFacebookStory(resolved)) {
    throw new Error(
      'This is a Facebook story — Facebook serves stories only to logged-in accounts. Public videos, reels, and watch links work without login.'
    );
  }

  const raced = await firstResult([
    () => tryFacebookPlugin(resolved, rawUrl),
    () => tryFacebookWatchScrape(resolved, rawUrl),
    () => tryCliptoExtract(resolved, 'facebook'),
    () => tryCobaltExtract(resolved, 'facebook'),
  ]);
  if (raced) return raced;

  // Fallback for Facebook Photos and Public Profiles / Pages
  try {
    const res = await fetchWithTimeout(resolved, {
      timeoutMs: 8_000,
      headers: { 'User-Agent': LINK_CRAWLER_UA, Accept: 'text/html' },
    }).catch(() => null);

    let ogImg = '';
    let ogTitle = '';
    let ogDesc = '';
    if (res?.ok) {
      const html = await res.text();
      ogImg = decodeHtmlEntities(metaContent(html, 'og:image') || metaContent(html, 'twitter:image') || '');
      ogTitle = decodeHtmlEntities(metaContent(html, 'og:title') || pageTitle(html) || '');
      ogDesc = decodeHtmlEntities(metaContent(html, 'og:description') || metaContent(html, 'description') || '');
    }

    if (isFacebookPhotoLink(rawUrl) || isFacebookPhotoLink(resolved)) {
      if (ogImg) {
        return {
          success: true,
          source: 'facebook',
          title: (ogTitle || 'Facebook Photo').slice(0, 100),
          description: ogDesc,
          thumbnail: ogImg,
          mediaType: 'image',
          url: ogImg,
          qualities: [{ label: 'Original Photo (JPG)', url: ogImg, ext: 'jpg' }],
        };
      }
    }

    // Check if URL is a Facebook Profile or Page (e.g. facebook.com/nasa)
    const u = new URL(resolved);
    const segs = u.pathname.split('/').filter(Boolean);
    const reservedFbPaths = new Set(['watch', 'reel', 'reels', 'videos', 'photo', 'photos', 'stories', 'share', 'groups', 'events', 'marketplace', 'gaming', 'login', 'permalink.php', 'story.php']);
    if (segs.length === 1 && !reservedFbPaths.has(segs[0].toLowerCase())) {
      const fbUser = segs[0];
      const graphAvatar = `https://graph.facebook.com/${encodeURIComponent(fbUser)}/picture?type=large&width=1080&height=1080`;
      const avatarUrl = ogImg && !ogImg.includes('fb_icon') ? ogImg : graphAvatar;
      const displayName = (ogTitle || fbUser).replace(/\s*\|\s*Facebook.*$/i, '').trim() || fbUser;
      return {
        success: true,
        source: 'facebook',
        title: `${displayName} (@${fbUser})`,
        author: `@${fbUser}`,
        description: ogDesc,
        thumbnail: avatarUrl,
        mediaType: 'profile',
        url: avatarUrl,
        profile: {
          username: fbUser,
          displayName,
          avatarUrl,
          bio: ogDesc || undefined,
        },
        qualities: [
          { label: 'HD Profile Picture (JPG)', url: avatarUrl, ext: 'jpg' },
        ],
      };
    }

    if (ogImg && !ogImg.includes('fb_icon') && !ogImg.includes('rsrc.php')) {
      return {
        success: true,
        source: 'facebook',
        title: (ogTitle || 'Facebook Post').replace(/\s*\|\s*Facebook.*$/i, '').slice(0, 100),
        description: ogDesc,
        thumbnail: ogImg,
        mediaType: 'image',
        url: ogImg,
        qualities: [{ label: 'Original Image (JPG)', url: ogImg, ext: 'jpg' }],
      };
    }
  } catch {}

  throw new Error(
    'Could not extract this Facebook post. It may be private, login-restricted, or unavailable.'
  );
}

// ============================================================================
// 6. PINTEREST EXTRACTOR (Pidgets Pin Info API + Story Pin + Verified Originals + Page Scrape)
// ============================================================================
const PINTEREST_STATIC_UI_HASHES = new Set([
  'd53b014d86a6b6761bf649a0ed813c2b',
  '07182b0091c01cd3ff2d4cb80a16e344',
  '31e8455b6b965b1b93b35c0b4466f836',
  '68540468255250f2f3aa0699fb725602',
]);

function isPinterestStaticUiAsset(u: string): boolean {
  if (!u) return true;
  const lower = u.toLowerCase();
  if (lower.includes('s.pinimg.com')) return true;
  if (/\/(?:30x30|60x60|75x75|136x136|140x140)(?:_rs)?\//i.test(lower)) return true;
  for (const hash of PINTEREST_STATIC_UI_HASHES) {
    if (lower.includes(hash)) return true;
  }
  return false;
}

function extractPinterestPinId(url: string): string | null {
  const m =
    url.match(/\/pin\/(?:[^/?#]*--)?(\d+)/i) ||
    url.match(/\/pins\/(\d+)/i) ||
    url.match(/[?&]pin_ids?=(\d+)/i);
  return m?.[1] || null;
}

async function probePinUrl(
  targetUrl: string,
  expectedTypePrefix: 'image/' | 'video/'
): Promise<{ ok: boolean; contentType: string; size?: string }> {
  try {
    const res = await fetchWithTimeout(targetUrl, {
      method: 'HEAD',
      timeoutMs: 2_000,
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: 'https://www.pinterest.com/',
      },
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.startsWith(expectedTypePrefix)) {
      return { ok: false, contentType: ct };
    }
    const len = Number(res.headers.get('content-length') || 0);
    const size = len > 0 ? `${(len / (1024 * 1024)).toFixed(1)} MB` : undefined;
    return { ok: true, contentType: ct, size };
  } catch {
    return { ok: false, contentType: '' };
  }
}

async function resolveBestPinImage(
  candidateUrl: string,
  preferGif = false
): Promise<{
  url: string;
  thumbnailUrl: string;
  ext: 'jpg' | 'png' | 'webp' | 'gif';
  isGif: boolean;
  size?: string;
}> {
  const cleanCandidate = candidateUrl.trim();
  const hashMatch = cleanCandidate.match(
    /i\.pinimg\.com\/(?:originals|\d+x(?:_RS)?)\/([0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f0-9]+)\.(jpg|jpeg|png|webp|gif)/i
  );

  if (!hashMatch) {
    const lower = cleanCandidate.toLowerCase();
    const isGif = /\.gif(\?|$)/i.test(lower);
    const ext: 'jpg' | 'png' | 'webp' | 'gif' = isGif
      ? 'gif'
      : /\.png(\?|$)/i.test(lower)
      ? 'png'
      : /\.webp(\?|$)/i.test(lower)
      ? 'webp'
      : 'jpg';
    return { url: cleanCandidate, thumbnailUrl: cleanCandidate, ext, isGif };
  }

  const hashPath = hashMatch[1];
  const fallback736 = `https://i.pinimg.com/736x/${hashPath}.jpg`;
  const fallback564 = `https://i.pinimg.com/564x/${hashPath}.jpg`;

  // Probe all candidate original extensions in parallel on i.pinimg.com CDN
  const extOrder: Array<'gif' | 'jpg' | 'png' | 'webp'> = preferGif
    ? ['gif', 'jpg', 'png', 'webp']
    : ['gif', 'jpg', 'png', 'webp'];

  const probes = await Promise.all(
    extOrder.map(async (ext) => {
      const origUrl = `https://i.pinimg.com/originals/${hashPath}.${ext}`;
      const res = await probePinUrl(origUrl, 'image/');
      return { ext, origUrl, ...res };
    })
  );

  // If a GIF original exists on the CDN, always prefer it so animated GIF pins stay animated
  const gifHit = probes.find((p) => p.ext === 'gif' && p.ok && p.contentType.includes('gif'));
  if (gifHit) {
    return {
      url: gifHit.origUrl,
      thumbnailUrl: gifHit.origUrl,
      ext: 'gif',
      isGif: true,
      size: gifHit.size,
    };
  }

  const validOrig = probes.find((p) => p.ok);
  if (validOrig) {
    return {
      url: validOrig.origUrl,
      // Use fast 736x JPEG for preview thumbnail while keeping full /originals/ for download
      thumbnailUrl: fallback736,
      ext: validOrig.ext,
      isGif: false,
      size: validOrig.size,
    };
  }

  // Fallback to 736x or 564x JPG if /originals/ is not available
  const probe736 = await probePinUrl(fallback736, 'image/');
  if (probe736.ok) {
    return {
      url: fallback736,
      thumbnailUrl: fallback736,
      ext: 'jpg',
      isGif: false,
      size: probe736.size,
    };
  }

  return {
    url: cleanCandidate.includes('/originals/') ? fallback564 : cleanCandidate,
    thumbnailUrl: cleanCandidate.includes('/originals/') ? fallback564 : cleanCandidate,
    ext: 'jpg',
    isGif: false,
  };
}

async function resolveBestPinVideo(
  mp4Candidates: Array<{ url: string; width?: number; height?: number; label?: string }>,
  hlsUrl?: string,
  pinId?: string
): Promise<{ primaryUrl: string; qualities: MediaQuality[] } | null> {
  const verifiedMp4s: Array<{ url: string; width: number; height: number; size?: string; label?: string }> = [];
  const seenUrls = new Set<string>();
  const uniqueCandidates = mp4Candidates.filter((cand) => {
    if (!cand?.url || !cand.url.includes('.mp4') || seenUrls.has(cand.url)) return false;
    seenUrls.add(cand.url);
    return true;
  });

  if (uniqueCandidates.length > 0) {
    const checks = await Promise.all(
      uniqueCandidates.map(async (cand) => ({
        cand,
        check: await probePinUrl(cand.url, 'video/'),
      }))
    );
    for (const { cand, check } of checks) {
      if (check.ok) {
        verifiedMp4s.push({
          url: cand.url,
          width: cand.width || 720,
          height: cand.height || 1280,
          size: check.size,
          label: cand.label,
        });
      }
    }
  }

  // If we have an HLS .m3u8 URL and no verified MP4 yet, probe known direct MP4 paths on v1.pinimg.com
  if (verifiedMp4s.length === 0 && hlsUrl) {
    const hlsMatch = hlsUrl.match(
      /v\d*\.pinimg\.com\/videos\/(?:iht|mc)\/hls\/([0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f0-9]+?)(?:_\d+w|_audio)?\.m3u8/i
    );
    if (hlsMatch?.[1]) {
      const hashPath = hlsMatch[1];
      const derivedMp4s = [
        `https://v1.pinimg.com/videos/iht/720p/${hashPath}.mp4`,
        `https://v1.pinimg.com/videos/iht/expMp4/${hashPath}_720w.mp4`,
        `https://v1.pinimg.com/videos/mc/720p/${hashPath}.mp4`,
      ];
      const checks = await Promise.all(
        derivedMp4s.map(async (u) => ({ url: u, ...(await probePinUrl(u, 'video/')) }))
      );
      for (const hit of checks) {
        if (hit.ok && !seenUrls.has(hit.url)) {
          seenUrls.add(hit.url);
          verifiedMp4s.push({
            url: hit.url,
            width: 720,
            height: 1280,
            size: hit.size,
          });
        }
      }
    }
  }

  verifiedMp4s.sort((a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height));

  if (verifiedMp4s.length > 0) {
    const qualities: MediaQuality[] = verifiedMp4s.map((v, idx) => {
      const maxDim = Math.max(v.width, v.height);
      const resLabel = maxDim >= 1920 ? '1080p Full HD' : maxDim >= 1280 ? '720p HD' : `${maxDim}p`;
      return {
        label: v.label || (idx === 0 ? `HD Pin Video (${resLabel} MP4)` : `Pin Video (${resLabel} MP4)`),
        url: v.url,
        ext: 'mp4',
        size: v.size,
      };
    });
    return {
      primaryUrl: verifiedMp4s[0].url,
      qualities,
    };
  }

  // Final fallback for HLS-only videos: server-side ffmpeg remux to MP4 via /api/proxy-download
  if (hlsUrl && hlsUrl.includes('.m3u8')) {
    const muxedMp4Url = `/api/proxy-download?url=${encodeURIComponent(hlsUrl)}&mux=true&filename=pinterest_video_${pinId || 'hd'}.mp4`;
    return {
      primaryUrl: muxedMp4Url,
      qualities: [
        {
          label: 'HD Pin Video (MP4)',
          url: muxedMp4Url,
          ext: 'mp4',
        },
      ],
    };
  }

  return null;
}

async function resolvePinterestUrl(rawUrl: string): Promise<string> {
  let current = normalizeInputUrl(rawUrl);
  if (!current) return rawUrl;

  const isShortLink =
    /(?:^|\/\/)(?:www\.)?pin\.it\//i.test(current) ||
    current.includes('api.pinterest.com/url_shortener/');

  if (!isShortLink) {
    return current;
  }

  // Hop-by-hop redirect resolution (pin.it -> api.pinterest.com/url_shortener/... -> pinterest.com/pin/...)
  for (let hop = 0; hop < 5; hop++) {
    if (!isSafeUpstreamUrl(current)) break;
    try {
      const res = await fetchWithTimeout(current, {
        method: 'GET',
        redirect: 'manual',
        timeoutMs: 6_000,
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      });
      const loc = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, current).toString();
        if (extractPinterestPinId(current)) break;
        continue;
      }
      break;
    } catch {
      break;
    }
  }

  if (!extractPinterestPinId(current)) {
    const followed = await resolveCanonicalUrl(rawUrl);
    if (followed) current = followed;
  }

  // Detect expired pin.it shortlinks that redirect to the bare Pinterest homepage
  try {
    const parsed = new URL(current);
    if (
      parsed.hostname.toLowerCase().includes('pinterest.') &&
      (parsed.pathname === '/' || parsed.pathname === '') &&
      !extractPinterestPinId(current)
    ) {
      throw new Error(
        'This shortened Pinterest link (pin.it) has expired or no longer points to a valid Pin.'
      );
    }
  } catch (err: any) {
    if (err?.message?.includes('expired')) throw err;
  }

  return current;
}

async function tryPinterestWidgetApi(url: string): Promise<DownloadResult | null> {
  const pinId = extractPinterestPinId(url);
  if (!pinId) return null;

  const res = await fetchWithTimeout(
    `https://widgets.pinterest.com/v3/pidgets/pins/info/?pin_ids=${pinId}`,
    {
      timeoutMs: 6_500,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json',
      },
    }
  );
  if (!res.ok) return null;
  const json: any = await res.json();
  const pin = json?.data?.[0] ?? json?.data?.pins?.[0];
  if (!pin) return null;

  const rawTitle = (pin.grid_title || pin.title || pin.description || '').trim();
  const title = (rawTitle || `Pinterest Pin #${pinId}`).slice(0, 100);
  const author = pin.pinner?.full_name || pin.pinner?.username || 'Pinterest';

  // 1. Collect video renditions from both pin.videos and pin.story_pin_data
  const mp4Candidates: Array<{ url: string; width?: number; height?: number }> = [];
  let hlsCandidate = '';
  let storyThumb = '';

  const collectFromVideoList = (videoList: any) => {
    if (!videoList || typeof videoList !== 'object') return;
    for (const v of Object.values(videoList) as Array<{
      url?: string;
      width?: number;
      height?: number;
      thumbnail?: string;
    }>) {
      if (!v || typeof v.url !== 'string') continue;
      if (v.thumbnail && !storyThumb) storyThumb = v.thumbnail;
      if (v.url.includes('.mp4')) {
        mp4Candidates.push({ url: v.url, width: v.width, height: v.height });
      } else if (v.url.includes('.m3u8') && !hlsCandidate) {
        hlsCandidate = v.url;
      }
    }
  };

  collectFromVideoList(pin.videos?.video_list);

  // Inspect story_pin_data pages (used for Video Pins, Idea Pins, and many single-image Pins)
  const storyPages: any[] = Array.isArray(pin.story_pin_data?.pages) ? pin.story_pin_data.pages : [];
  const storyImages: string[] = [];
  for (const page of storyPages) {
    collectFromVideoList(page?.video?.video_list);
    const blocks: any[] = Array.isArray(page?.blocks) ? page.blocks : [];
    for (const block of blocks) {
      collectFromVideoList(block?.video?.video_list);
      const blockOrigImg =
        block?.image?.images?.originals?.url ||
        block?.image?.images?.orig?.url ||
        block?.image?.images?.['736x']?.url;
      if (typeof blockOrigImg === 'string' && blockOrigImg.startsWith('http')) {
        storyImages.push(blockOrigImg);
      }
    }
  }

  // 2. Check pin.embed (used for animated GIFs and embedded videos)
  const embedSrc = typeof pin.embed?.src === 'string' ? pin.embed.src.trim() : '';
  const embedType = typeof pin.embed?.type === 'string' ? pin.embed.type.toLowerCase() : '';
  if (embedSrc.includes('.mp4')) {
    mp4Candidates.push({
      url: embedSrc,
      width: Number(pin.embed?.width) || 720,
      height: Number(pin.embed?.height) || 1280,
    });
  }

  // 3. Gather candidate thumbnail / image from pin.images or story_pin_data
  let rawImageCandidate = storyImages[0] || '';
  const imagesObj = pin.images;
  if (!rawImageCandidate && imagesObj && typeof imagesObj === 'object') {
    if (imagesObj.orig?.url) {
      rawImageCandidate = imagesObj.orig.url;
    } else {
      const imgs = Object.values(imagesObj) as Array<{ url?: string; width?: number }>;
      imgs.sort((a, b) => (b.width || 0) - (a.width || 0));
      if (imgs[0]?.url) {
        rawImageCandidate = imgs[0].url;
      }
    }
  }

  // 4. If video candidates exist, resolve and return video
  if (mp4Candidates.length > 0 || hlsCandidate) {
    const resolvedVideo = await resolveBestPinVideo(mp4Candidates, hlsCandidate, pinId);
    if (resolvedVideo) {
      const thumbUrl = storyThumb || rawImageCandidate || '';
      const qualities = [...resolvedVideo.qualities];
      if (thumbUrl) {
        qualities.push({
          label: 'Pin Cover Thumbnail (JPG)',
          url: thumbUrl,
          ext: 'jpg',
        });
      }
      return {
        success: true,
        source: 'pinterest',
        title,
        author,
        thumbnail: thumbUrl,
        mediaType: 'video',
        url: resolvedVideo.primaryUrl,
        qualities,
        media: [
          {
            url: resolvedVideo.primaryUrl,
            type: 'video',
            title,
            thumbnail: thumbUrl,
            qualities,
          },
        ],
      };
    }
  }

  // 5. Check for Animated GIF pin (via pin.embed or .gif URL)
  const isGifEmbed = embedType === 'gif' || /\.gif(\?|$)/i.test(embedSrc);
  if (isGifEmbed && embedSrc.startsWith('http')) {
    const resolvedGif = await resolveBestPinImage(embedSrc, true);
    const gifQuality: MediaQuality = {
      label: 'Original Animated GIF',
      url: resolvedGif.url,
      ext: resolvedGif.ext,
      size: resolvedGif.size,
    };
    return {
      success: true,
      source: 'pinterest',
      title,
      author,
      thumbnail: resolvedGif.url,
      mediaType: 'image',
      url: resolvedGif.url,
      qualities: [gifQuality],
      media: [
        {
          url: resolvedGif.url,
          type: 'image',
          title,
          thumbnail: resolvedGif.url,
          qualities: [gifQuality],
        },
      ],
    };
  }

  // 6. Multi-page Story Pin image carousel
  if (storyImages.length > 1) {
    const resolvedSlides = await Promise.all(
      storyImages.map((imgUrl) => resolveBestPinImage(imgUrl))
    );
    const media = resolvedSlides.map((slide, idx) => ({
      url: slide.url,
      type: 'image' as const,
      title: `${title} - Slide ${idx + 1}`,
      thumbnail: slide.thumbnailUrl,
      qualities: [
        {
          label: `Slide ${idx + 1} (${slide.ext.toUpperCase()})`,
          url: slide.url,
          ext: slide.ext,
          size: slide.size,
        },
      ],
    }));
    return {
      success: true,
      source: 'pinterest',
      title,
      author,
      thumbnail: media[0].thumbnail,
      mediaType: 'carousel',
      url: media[0].url,
      qualities: media[0].qualities,
      media,
    };
  }

  // 7. Single Image (or GIF detected via CDN probe)
  if (rawImageCandidate) {
    const resolvedImg = await resolveBestPinImage(rawImageCandidate);
    const extUpper = resolvedImg.ext.toUpperCase();
    const label = resolvedImg.isGif
      ? 'Original Animated GIF'
      : `Original Resolution Image (${extUpper})`;
    const imgQuality: MediaQuality = {
      label,
      url: resolvedImg.url,
      ext: resolvedImg.ext,
      size: resolvedImg.size,
    };
    return {
      success: true,
      source: 'pinterest',
      title,
      author,
      thumbnail: resolvedImg.thumbnailUrl,
      mediaType: 'image',
      url: resolvedImg.url,
      qualities: [imgQuality],
      media: [
        {
          url: resolvedImg.url,
          type: 'image',
          title,
          thumbnail: resolvedImg.thumbnailUrl,
          qualities: [imgQuality],
        },
      ],
    };
  }

  return null;
}

async function tryPinterestPageScrape(url: string): Promise<DownloadResult | null> {
  const pinId = extractPinterestPinId(url) || undefined;
  const res = await fetchWithTimeout(url, {
    timeoutMs: 9_000,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!res.ok) return null;
  // Read up to 1.8 MB because Pinterest embeds __PWS_DATA__ and Relay JSON at the end of ~1.2 MB pages
  const html = await readCappedText(res, 1_800_000);

  const rawTitle = metaContent(html, 'og:title') || pageTitle(html) || (pinId ? `Pinterest Pin #${pinId}` : 'Pinterest Pin');
  const title = rawTitle.replace(/\s*\|\s*Pinterest.*$/i, '').trim().slice(0, 100) || 'Pinterest Pin';

  // 1. Collect all MP4 and HLS URLs from page HTML
  const mp4Matches = [...html.matchAll(/https?:\\?\/\\?\/v\d*\.pinimg\.com\/videos\/[^"'\s<>\\]+\.mp4/gi)].map((m) =>
    decodeJsonEscapes(m[0])
  );
  const hlsMatches = [...html.matchAll(/https?:\\?\/\\?\/v\d*\.pinimg\.com\/videos\/[^"'\s<>\\]+\.m3u8/gi)].map((m) =>
    decodeJsonEscapes(m[0])
  );

  // 2. Collect all candidate pinimg.com image/GIF URLs, excluding static UI icons
  const rawImgMatches = [
    ...html.matchAll(
      /https?:\\?\/\\?\/i\.pinimg\.com\/(?:originals|\d+x(?:_RS)?)\/[^"'\s<>\\]+\.(?:gif|jpg|jpeg|png|webp)/gi
    ),
  ]
    .map((m) => decodeJsonEscapes(m[0]))
    .filter((u) => !isPinterestStaticUiAsset(u));

  const ogImage = metaContent(html, 'og:image') || metaContent(html, 'twitter:image') || '';
  const validOgImage = ogImage && !isPinterestStaticUiAsset(ogImage) ? ogImage : '';
  const gifCandidate = rawImgMatches.find((u) => /\.gif(\?|$)/i.test(u));
  const bestRawImg = gifCandidate || validOgImage || rawImgMatches[0] || '';

  // 3. If video streams exist, resolve and return video
  if (mp4Matches.length > 0 || hlsMatches.length > 0) {
    const resolvedVideo = await resolveBestPinVideo(
      mp4Matches.map((u) => ({ url: u, width: 720, height: 1280 })),
      hlsMatches[0],
      pinId
    );
    if (resolvedVideo) {
      const thumb = bestRawImg || '';
      const qualities = [...resolvedVideo.qualities];
      if (thumb) {
        qualities.push({ label: 'Pin Thumbnail (JPG)', url: thumb, ext: 'jpg' });
      }
      return {
        success: true,
        source: 'pinterest',
        title,
        thumbnail: thumb,
        mediaType: 'video',
        url: resolvedVideo.primaryUrl,
        qualities,
        media: [
          {
            url: resolvedVideo.primaryUrl,
            type: 'video',
            title,
            thumbnail: thumb,
            qualities,
          },
        ],
      };
    }
  }

  // 4. Resolve image or animated GIF
  if (bestRawImg) {
    const resolvedImg = await resolveBestPinImage(bestRawImg, Boolean(gifCandidate));
    const extUpper = resolvedImg.ext.toUpperCase();
    const label = resolvedImg.isGif
      ? 'Original Animated GIF'
      : `Original Pin Image (${extUpper})`;
    const imgQuality: MediaQuality = {
      label,
      url: resolvedImg.url,
      ext: resolvedImg.ext,
      size: resolvedImg.size,
    };
    return {
      success: true,
      source: 'pinterest',
      title,
      thumbnail: resolvedImg.thumbnailUrl,
      mediaType: 'image',
      url: resolvedImg.url,
      qualities: [imgQuality],
      media: [
        {
          url: resolvedImg.url,
          type: 'image',
          title,
          thumbnail: resolvedImg.thumbnailUrl,
          qualities: [imgQuality],
        },
      ],
    };
  }

  return null;
}

async function tryPinterestBtch(url: string): Promise<DownloadResult | null> {
  try {
    const mod: any = await import('btch-downloader');
    const pinterestFn = mod?.pinterest || mod?.default?.pinterest;
    if (typeof pinterestFn !== 'function') return null;

    const r = await pinterestFn(url);
    const pin = r?.result?.result;
    if (!pin || typeof pin !== 'object') return null;

    const pinId = pin.id || extractPinterestPinId(url) || undefined;
    const title = (pin.title || pin.description || `Pinterest Pin`).trim().slice(0, 100);
    const rawImg = pin.image || pin.images?.orig?.url || '';

    const mp4Candidates: Array<{ url: string; width?: number; height?: number }> = [];
    if (typeof pin.video_url === 'string' && pin.video_url.includes('.mp4')) {
      mp4Candidates.push({ url: pin.video_url, width: 720, height: 1280 });
    }
    if (pin.videos && typeof pin.videos === 'object') {
      for (const v of Object.values(pin.videos) as Array<{ url?: string; width?: number; height?: number }>) {
        if (typeof v?.url === 'string' && v.url.includes('.mp4')) {
          mp4Candidates.push({ url: v.url, width: v.width, height: v.height });
        }
      }
    }

    if (mp4Candidates.length > 0) {
      const resolvedVideo = await resolveBestPinVideo(mp4Candidates, undefined, pinId);
      if (resolvedVideo) {
        return {
          success: true,
          source: 'pinterest',
          title,
          thumbnail: rawImg,
          mediaType: 'video',
          url: resolvedVideo.primaryUrl,
          qualities: resolvedVideo.qualities,
        };
      }
    }

    if (typeof rawImg === 'string' && rawImg.startsWith('http') && !isPinterestStaticUiAsset(rawImg)) {
      const resolvedImg = await resolveBestPinImage(rawImg);
      const extUpper = resolvedImg.ext.toUpperCase();
      const label = resolvedImg.isGif
        ? 'Original Animated GIF'
        : `Original Pin Image (${extUpper})`;
      return {
        success: true,
        source: 'pinterest',
        title,
        thumbnail: resolvedImg.thumbnailUrl,
        mediaType: 'image',
        url: resolvedImg.url,
        qualities: [{ label, url: resolvedImg.url, ext: resolvedImg.ext, size: resolvedImg.size }],
      };
    }
  } catch {
    // ignore fallback errors
  }
  return null;
}

async function extractPinterestProfile(username: string): Promise<DownloadResult | null> {
  const widgetUrl = `https://widgets.pinterest.com/v3/pidgets/users/${encodeURIComponent(username)}/pins/`;
  const res = await fetchWithTimeout(widgetUrl, {
    timeoutMs: 7_500,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'application/json',
    },
  });
  if (!res.ok) return null;
  const data: any = await res.json();
  const user = data?.data?.user;
  if (!user) return null;

  const rawAvatar = user.image_xlarge_url || user.image_large_url || user.image_medium_url || user.image_small_url || '';
  const avatarUrl = typeof rawAvatar === 'string'
    ? rawAvatar.replace(/\/(?:60x60_RS|75x75_RS|140x140_RS)\//, '/280x280_RS/')
    : '';
  if (!avatarUrl) return null;

  const displayName = user.full_name || username;
  return {
    success: true,
    source: 'pinterest',
    title: `${displayName} (@${username}) — Pinterest Profile`,
    author: displayName,
    description: user.about || undefined,
    thumbnail: avatarUrl,
    mediaType: 'profile',
    url: avatarUrl,
    qualities: [
      {
        label: 'HD Profile Picture (JPG)',
        url: avatarUrl,
        ext: 'jpg',
      },
    ],
    profile: {
      username,
      displayName,
      avatarUrl,
      bio: user.about || undefined,
      followers: formatCompactCount(user.follower_count),
      postsCount: formatCompactCount(user.pin_count),
    },
  };
}

export async function extractPinterest(rawUrl: string): Promise<DownloadResult> {
  const normalized = normalizeInputUrl(rawUrl);

  // Direct pinimg.com media URL pasted directly
  if (/^https?:\/\/(?:i|v\d*)\.pinimg\.com\//i.test(normalized)) {
    if (/\.mp4(\?|$)/i.test(normalized) || /\.m3u8(\?|$)/i.test(normalized)) {
      const resolvedVid = await resolveBestPinVideo(
        normalized.includes('.mp4') ? [{ url: normalized, width: 720, height: 1280 }] : [],
        normalized.includes('.m3u8') ? normalized : undefined
      );
      if (resolvedVid) {
        return {
          success: true,
          source: 'pinterest',
          title: 'Pinterest Video',
          thumbnail: '',
          mediaType: 'video',
          url: resolvedVid.primaryUrl,
          qualities: resolvedVid.qualities,
        };
      }
    }
    const resolvedImg = await resolveBestPinImage(normalized);
    const label = resolvedImg.isGif
      ? 'Original Animated GIF'
      : `Original Pin Image (${resolvedImg.ext.toUpperCase()})`;
    return {
      success: true,
      source: 'pinterest',
      title: resolvedImg.isGif ? 'Pinterest Animated GIF' : 'Pinterest Image',
      thumbnail: resolvedImg.thumbnailUrl,
      mediaType: 'image',
      url: resolvedImg.url,
      qualities: [{ label, url: resolvedImg.url, ext: resolvedImg.ext, size: resolvedImg.size }],
    };
  }

  const resolved = await resolvePinterestUrl(normalized);
  const profileUser = parsePinterestProfile(resolved);
  if (profileUser) {
    const profileRes = await extractPinterestProfile(profileUser).catch(() => null);
    if (profileRes) return profileRes;
  }

  const racedPin = await firstResult([
    () => tryPinterestWidgetApi(resolved),
    () => tryPinterestPageScrape(resolved),
    () => tryPinterestBtch(resolved),
  ]);
  if (racedPin) return racedPin;

  throw new Error('Could not extract media from this Pinterest link. Ensure the pin or profile is public.');
}

// ============================================================================
// 7. REDDIT EXTRACTOR (Post-Scoped Shreddit/Embed/JSON + Verified Original Images + Fast CDN Video)
// ============================================================================

/**
 * Strictly rejects subreddit icons, user avatars, snoovatars, community banners,
 * award icons, emojis, and generic Reddit UI/share graphics so they are NEVER
 * mistaken for a post's image or video thumbnail.
 */
function isUnrelatedRedditImage(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return true;
  const u = rawUrl.trim();
  if (!u.startsWith('http://') && !u.startsWith('https://')) return true;
  const lower = u.toLowerCase();

  // Subreddit styles, community icons, banners, and Reddit static UI assets
  if (lower.includes('styles.redditmedia.com')) return true;
  if (lower.includes('redditstatic.com')) return true;
  if (lower.includes('reddit.com/static')) return true;

  // Avatars, snoovatars, icons, banners, awards, emojis, and tiny sprite thumbs
  if (
    lower.includes('communityicon') ||
    lower.includes('bannerbackgroundimage') ||
    lower.includes('mobilebannerimage') ||
    lower.includes('snoovatar') ||
    lower.includes('/avatars/') ||
    lower.includes('avatar_default') ||
    lower.includes('award_images') ||
    lower.includes('custom_emojis') ||
    lower.includes('reddit-logo') ||
    lower.includes('favicon') ||
    lower.includes('default_icon') ||
    lower.includes('share-icon') ||
    lower.includes('thumbs.redd.it')
  ) {
    return true;
  }

  return false;
}

/**
 * Validates that a candidate URL is an actual Reddit video frame poster
 * (e.g. external-preview.redd.it or preview.redd.it from the video player/preview object)
 * and never a subreddit icon, author avatar, or generic OpenGraph image.
 */
function isValidRedditVideoPoster(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || isUnrelatedRedditImage(rawUrl)) return false;
  const lower = rawUrl.toLowerCase();
  return (
    lower.includes('external-preview.redd.it') ||
    lower.includes('preview.redd.it') ||
    lower.includes('i.redd.it') ||
    lower.includes('i.imgur.com')
  );
}

/**
 * Normalizes a Reddit image URL to its highest-resolution verified original URL.
 * - Direct i.redd.it URLs are cleaned of tracking params.
 * - Unprefixed preview.redd.it/<hash>.<ext>?... URLs (where <hash> has no -v0- resize slug)
 *   map directly to https://i.redd.it/<hash>.<ext> (the uncropped original upload).
 * - Signed preview.redd.it URLs with -v0- preserve their valid HMAC signature.
 */
function toOriginalRedditImageUrl(rawUrl: string): {
  url: string;
  ext: 'jpg' | 'png' | 'webp' | 'gif';
} | null {
  if (!rawUrl) return null;
  const cleaned = decodeHtmlEntities(decodeJsonEscapes(rawUrl.trim()));
  if (isUnrelatedRedditImage(cleaned)) return null;

  try {
    const parsed = new URL(cleaned);
    const host = parsed.hostname.toLowerCase();
    const pathMatch = parsed.pathname.match(/\/([^/]+)\.(jpg|jpeg|png|webp|gif)$/i);
    const rawExt = (pathMatch?.[2] || 'jpg').toLowerCase();
    const ext: 'jpg' | 'png' | 'webp' | 'gif' =
      rawExt === 'png'
        ? 'png'
        : rawExt === 'gif'
        ? 'gif'
        : rawExt === 'webp'
        ? 'webp'
        : 'jpg';

    if (host === 'i.redd.it') {
      return {
        url: `https://i.redd.it${parsed.pathname}`,
        ext,
      };
    }

    if (host === 'preview.redd.it' && pathMatch) {
      const fileBase = pathMatch[1];
      const exactExt = rawExt; // Preserve exact extension (.jpeg vs .jpg vs .png vs .gif) for i.redd.it
      // Case A: Direct media ID on preview.redd.it (no -v0- derivative prefix)
      if (!fileBase.includes('-v0-') && /^[a-zA-Z0-9]{10,20}$/.test(fileBase)) {
        return {
          url: `https://i.redd.it/${fileBase}.${exactExt}`,
          ext: rawExt === 'webp' ? 'jpg' : ext,
        };
      }
      // Case B: Derivative slug with -v0-<mediaId>.<ext> -> maps directly to uncropped original https://i.redd.it/<mediaId>.<ext>
      const v0Match = fileBase.match(/-v0-([a-zA-Z0-9]{10,20})$/);
      if (v0Match?.[1] && (exactExt === 'jpg' || exactExt === 'jpeg' || exactExt === 'png' || exactExt === 'gif')) {
        return {
          url: `https://i.redd.it/${v0Match[1]}.${exactExt}`,
          ext,
        };
      }
      // Keep full signed preview.redd.it URL intact when not a standard mediaId
      return {
        url: cleaned,
        ext,
      };
    }

    if (host.endsWith('imgur.com')) {
      return {
        url: cleaned.replace(/\?.*$/, ''),
        ext,
      };
    }

    return { url: cleaned, ext };
  } catch {
    return null;
  }
}

function cleanRedditTitle(raw: string | undefined | null, fallbackUrl?: string): string {
  if (raw) {
    const cleaned = decodeHtmlEntities(raw)
      .replace(/<[^>]+>/g, '')
      .replace(/^From the \w+ community on Reddit:\s*/i, '')
      .replace(/\s*-\s*r\/[A-Za-z0-9_]+.*$/i, '')
      .replace(/\s*:\s*r\/[A-Za-z0-9_]+.*$/i, '')
      .replace(/\s*\|\s*Reddit.*$/i, '')
      .trim();
    if (
      cleaned &&
      !/^Reddit\s*-\s*(?:The heart of the internet|Dive into anything)/i.test(cleaned) &&
      cleaned.toLowerCase() !== 'reddit'
    ) {
      return cleaned;
    }
  }
  if (fallbackUrl) {
    const slugMatch = fallbackUrl.match(/\/comments\/[a-z0-9]+\/([^/?#]+)/i);
    if (slugMatch?.[1]) {
      const fromSlug = decodeURIComponent(slugMatch[1]).replace(/[_-]+/g, ' ').trim();
      if (fromSlug) {
        return fromSlug.charAt(0).toUpperCase() + fromSlug.slice(1);
      }
    }
  }
  return 'Reddit Post';
}

function parseRedditPostId(url: string): string | null {
  return (
    url.match(/\/comments\/([a-z0-9]+)/i)?.[1] ||
    url.match(/\/gallery\/([a-z0-9]+)/i)?.[1] ||
    url.match(/(?:^|\/\/)redd\.it\/([a-z0-9]+)/i)?.[1] ||
    null
  );
}

/**
 * Probes modern CMAF_*.mp4 and legacy DASH_*.mp4 streams on v.redd.it in parallel
 * so we only return verified 200 OK video/audio streams with accurate file sizes.
 */
async function resolveVerifiedVRedditQualities(vidId: string): Promise<MediaQuality[]> {
  const candidates: Array<{ file: string; label: string; isAudio?: boolean }> = [
    { file: 'CMAF_1080.mp4', label: '1080p Full HD Video (MP4)' },
    { file: 'DASH_1080.mp4', label: '1080p Full HD Video (MP4)' },
    { file: 'CMAF_720.mp4', label: '720p HD Video (MP4)' },
    { file: 'DASH_720.mp4', label: '720p HD Video (MP4)' },
    { file: 'CMAF_480.mp4', label: '480p Video (MP4)' },
    { file: 'DASH_480.mp4', label: '480p Video (MP4)' },
    { file: 'CMAF_360.mp4', label: '360p Video (MP4)' },
    { file: 'CMAF_AUDIO_128.mp4', label: 'Original Audio (MP3)', isAudio: true },
    { file: 'DASH_audio.mp4', label: 'Original Audio (MP3)', isAudio: true },
  ];

  const probes = await Promise.all(
    candidates.map(async (c) => {
      const url = `https://v.redd.it/${vidId}/${c.file}`;
      try {
        const res = await fetchWithTimeout(url, {
          method: 'HEAD',
          timeoutMs: 2_500,
          headers: { 'User-Agent': BROWSER_UA },
        });
        if (!res.ok) return null;
        const len = Number(res.headers.get('content-length') || 0);
        const size = len > 0 ? `${(len / (1024 * 1024)).toFixed(1)} MB` : undefined;
        return {
          label: c.label,
          url,
          ext: c.isAudio ? 'mp3' : 'mp4',
          size,
          isAudio: c.isAudio,
        } as MediaQuality;
      } catch {
        return null;
      }
    })
  );

  const seenLabels = new Set<string>();
  const verified: MediaQuality[] = [];
  for (const p of probes) {
    if (!p) continue;
    if (seenLabels.has(p.label)) continue;
    seenLabels.add(p.label);
    verified.push(p);
  }

  if (verified.length > 0) return verified;

  // Fallback if HEAD probes were blocked
  return [
    {
      label: '720p HD Video (MP4)',
      url: `https://v.redd.it/${vidId}/CMAF_720.mp4`,
      ext: 'mp4',
    },
    {
      label: '480p Video (MP4)',
      url: `https://v.redd.it/${vidId}/CMAF_480.mp4`,
      ext: 'mp4',
    },
  ];
}

/**
 * Extracts highest-resolution URL from an HTML img srcset attribute.
 */
function pickBestSrcsetUrl(tagHtml: string): string {
  const srcsetMatch = tagHtml.match(/\bsrcset=["']([^"']+)["']/i);
  if (srcsetMatch?.[1]) {
    const decoded = decodeHtmlEntities(srcsetMatch[1]);
    const parts = decoded
      .split(',')
      .map((entry) => {
        const tokens = entry.trim().split(/\s+/);
        const url = tokens[0] || '';
        const width = parseInt((tokens[1] || '0').replace(/[^\d]/g, ''), 10) || 0;
        return { url, width };
      })
      .filter((p) => p.url.startsWith('http') && !isUnrelatedRedditImage(p.url));
    if (parts.length > 0) {
      parts.sort((a, b) => b.width - a.width);
      return parts[0].url;
    }
  }
  const srcMatch =
    tagHtml.match(/\bdata-lazy-src=["']([^"']+)["']/i) ||
    tagHtml.match(/\bsrc=["']([^"']+)["']/i);
  if (srcMatch?.[1]) {
    const u = decodeHtmlEntities(srcMatch[1]);
    if (u.startsWith('http') && !isUnrelatedRedditImage(u)) return u;
  }
  return '';
}

/**
 * Parses packaged-media-json (used by both embed.reddit.com and <shreddit-player> on www.reddit.com)
 * to obtain direct pre-muxed CDN MP4 streams with audio and verified video poster frame.
 */
function parseRedditPackagedMedia(
  pmRaw: string,
  title: string,
  author: string,
  fallbackPoster = ''
): DownloadResult | null {
  try {
    const decoded = decodeHtmlEntities(pmRaw);
    const parsed = JSON.parse(decoded);
    const permutations: Array<{
      source?: { url?: string; dimensions?: { width?: number; height?: number } };
    }> = parsed?.playbackMp4s?.permutations || [];

    const mp4s = permutations
      .filter((p) => typeof p?.source?.url === 'string' && p.source.url.startsWith('http'))
      .sort((a, b) => (b.source?.dimensions?.height || 0) - (a.source?.dimensions?.height || 0));

    if (mp4s.length === 0 || !mp4s[0].source?.url) return null;

    const seenHeights = new Set<number>();
    const qualities: MediaQuality[] = [];
    for (const p of mp4s) {
      const h = p.source?.dimensions?.height || 720;
      const u = decodeHtmlEntities(p.source!.url!);
      const label = seenHeights.has(h)
        ? `${h}p Video (MP4)`
        : `${h}p HD Video with Audio (MP4)`;
      seenHeights.add(h);
      qualities.push({
        label,
        url: u,
        ext: 'mp4',
      });
    }

    const rawPoster =
      (typeof parsed?.posterUrl === 'string' && parsed.posterUrl) ||
      (typeof parsed?.thumbnailUrl === 'string' && parsed.thumbnailUrl) ||
      fallbackPoster;
    const decodedPoster = rawPoster ? decodeHtmlEntities(rawPoster) : '';
    const verifiedPoster = isValidRedditVideoPoster(decodedPoster) ? decodedPoster : '';

    const rawDuration = Number(parsed?.duration || parsed?.playbackMp4s?.duration || 0);

    return {
      success: true,
      source: 'reddit',
      title: cleanRedditTitle(title),
      author: author || 'Reddit',
      thumbnail: verifiedPoster,
      length: rawDuration > 0 ? Math.round(rawDuration) : undefined,
      mediaType: 'video',
      url: qualities[0].url,
      qualities,
    };
  } catch {
    return null;
  }
}

/**
 * Parses a scoped <shreddit-post> or embed.reddit.com HTML block for videos, galleries, or single images.
 * NEVER scans outside the post block, completely eliminating subreddit icon / avatar / sidebar contamination.
 */
async function parseScopedRedditPostHtml(
  scopedHtml: string,
  postTagAttrs = '',
  fallbackTitle = 'Reddit Post',
  fallbackAuthor = 'Reddit',
  canonicalUrl = ''
): Promise<DownloadResult | null> {
  if (!scopedHtml) return null;

  const attrValue = (source: string, attrName: string): string => {
    const m = source.match(new RegExp(`\\b${attrName}=["']([^"']+)["']`, 'i'));
    return m?.[1] ? decodeHtmlEntities(m[1]).trim() : '';
  };

  // Extract structured <shreddit-screenview-data> if present (found on embed.reddit.com)
  let svPostType = '';
  let svPostUrl = '';
  let svSubreddit = '';
  const svMatch = scopedHtml.match(/<shreddit-screenview-data[^>]*\bdata=["']([^"']+)["']/i);
  if (svMatch?.[1]) {
    try {
      const svObj = JSON.parse(decodeHtmlEntities(svMatch[1]));
      svPostType = String(svObj?.post?.type || '').toLowerCase();
      svPostUrl = String(svObj?.post?.url || '').trim();
      svSubreddit = String(svObj?.subreddit?.name || '').trim();
    } catch {}
  }

  // Extract <h1> title from embed.reddit.com if present
  const h1Match = scopedHtml.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const h1Title = h1Match?.[1] ? cleanRedditTitle(h1Match[1]) : '';

  const title = cleanRedditTitle(
    attrValue(postTagAttrs, 'post-title') || h1Title || fallbackTitle,
    canonicalUrl
  );
  const rawAuthor =
    attrValue(postTagAttrs, 'author') ||
    (svSubreddit ? `r/${svSubreddit}` : '') ||
    fallbackAuthor;
  const author =
    rawAuthor && rawAuthor !== 'Reddit' && !rawAuthor.startsWith('u/') && !rawAuthor.startsWith('r/')
      ? `u/${rawAuthor}`
      : rawAuthor || 'Reddit';
  const contentHref = attrValue(postTagAttrs, 'content-href') || svPostUrl;
  const postType = (attrValue(postTagAttrs, 'post-type') || svPostType).toLowerCase();

  // Immediately reject pure text announcements so we never extract an icon or avatar
  if (postType === 'text' || postType === 'self') {
    return null;
  }

  // 1. Check for packaged-media-json (direct fast CDN MP4 video with audio)
  const pmMatch = scopedHtml.match(/packaged-media-json=["']([^"']+)["']/i);
  if (pmMatch?.[1]) {
    const playerPoster =
      scopedHtml.match(/<shreddit-player[^>]*\bposter=["']([^"']+)["']/i)?.[1] ||
      scopedHtml.match(/\bposter=["'](https?:\/\/(?:external-)?preview\.redd\.it\/[^"']+)["']/i)?.[1] ||
      '';
    const packagedVideo = parseRedditPackagedMedia(pmMatch[1], title, author, playerPoster);
    if (packagedVideo) return packagedVideo;
  }

  // 2. Check for Multi-Image Gallery (<gallery-carousel> or <shreddit-gallery-carousel> or gallery items)
  if (
    postType === 'gallery' ||
    postType === 'multi_media' ||
    contentHref.includes('/gallery/') ||
    /<(?:shreddit-)?gallery-carousel\b/i.test(scopedHtml)
  ) {
    const galleryBlockMatch = scopedHtml.match(
      /<(?:shreddit-)?gallery-carousel\b[\s\S]*?<\/(?:shreddit-)?gallery-carousel>/i
    );
    const galleryHtml = galleryBlockMatch?.[0] || scopedHtml;
    const imgTags = [...galleryHtml.matchAll(/<img\b[^>]+>/gi)].map((m) => m[0]);

    const seenMediaKeys = new Set<string>();
    const items: NonNullable<DownloadResult['media']> = [];

    for (const tag of imgTags) {
      if (/avatar|icon|snoovatar|emoji|award/i.test(tag)) continue;
      const bestCandidate = pickBestSrcsetUrl(tag);
      if (!bestCandidate) continue;
      const resolvedImg = toOriginalRedditImageUrl(bestCandidate);
      if (!resolvedImg) continue;

      const keyMatch = resolvedImg.url.match(/\/([a-zA-Z0-9_-]+)\.(?:jpg|jpeg|png|webp|gif)/i);
      const dedupeKey = keyMatch?.[1] || resolvedImg.url;
      if (seenMediaKeys.has(dedupeKey)) continue;
      seenMediaKeys.add(dedupeKey);

      const idx = items.length + 1;
      const extUpper = resolvedImg.ext.toUpperCase();
      items.push({
        url: resolvedImg.url,
        type: 'image',
        title: `${title} (${idx})`,
        thumbnail: resolvedImg.url,
        qualities: [
          {
            label: `Original Image ${idx} (${extUpper})`,
            url: resolvedImg.url,
            ext: resolvedImg.ext,
          },
        ],
      });
    }

    if (items.length > 0) {
      return {
        success: true,
        source: 'reddit',
        title,
        author,
        thumbnail: items[0].url,
        mediaType: items.length > 1 ? 'carousel' : 'image',
        url: items[0].url,
        qualities: items.flatMap((it) => it.qualities || []),
        media: items,
      };
    }
  }

  // 3. Check for Single Image via content-href or shreddit-screenview-data post.url (most authoritative source!)
  if (
    contentHref &&
    /\.(?:jpg|jpeg|png|webp|gif)(?:\?.*)?$/i.test(contentHref) &&
    !isUnrelatedRedditImage(contentHref)
  ) {
    const resolvedImg = toOriginalRedditImageUrl(contentHref);
    if (resolvedImg) {
      const isGif = resolvedImg.ext === 'gif';
      return {
        success: true,
        source: 'reddit',
        title,
        author,
        thumbnail: resolvedImg.url,
        mediaType: 'image',
        url: resolvedImg.url,
        qualities: [
          {
            label: isGif
              ? 'Original Animated GIF'
              : `Original Resolution Image (${resolvedImg.ext.toUpperCase()})`,
            url: resolvedImg.url,
            ext: resolvedImg.ext,
          },
        ],
        media: [
          {
            url: resolvedImg.url,
            type: 'image',
            title,
            thumbnail: resolvedImg.url,
            qualities: [
              {
                label: isGif
                  ? 'Original Animated GIF'
                  : `Original Resolution Image (${resolvedImg.ext.toUpperCase()})`,
                url: resolvedImg.url,
                ext: resolvedImg.ext,
              },
            ],
          },
        ],
      };
    }
  }

  // 4. Check for <shreddit-player> or v.redd.it video inside the scoped post block
  const vRedditId =
    contentHref.match(/v\.redd\.it\/([a-zA-Z0-9_-]+)/i)?.[1] ||
    scopedHtml.match(/https?:\/\/v\.redd\.it\/([a-zA-Z0-9_-]+)/i)?.[1];
  if (vRedditId || postType === 'video') {
    const vidId = vRedditId;
    if (vidId) {
      const playerPoster =
        scopedHtml.match(/<shreddit-player[^>]*\bposter=["']([^"']+)["']/i)?.[1] ||
        scopedHtml.match(/\bposter=["'](https?:\/\/(?:external-)?preview\.redd\.it\/[^"']+)["']/i)?.[1] ||
        '';
      const decodedPoster = playerPoster ? decodeHtmlEntities(playerPoster) : '';
      const verifiedPoster = isValidRedditVideoPoster(decodedPoster) ? decodedPoster : '';

      const qualities = await resolveVerifiedVRedditQualities(vidId);
      const primaryVideo = qualities.find((q) => !q.isAudio) || qualities[0];

      return {
        success: true,
        source: 'reddit',
        title,
        author,
        thumbnail: verifiedPoster,
        mediaType: 'video',
        url: primaryVideo.url,
        qualities,
      };
    }
  }

  // 5. Check for post-media-container image inside scoped post HTML
  const mediaContainerMatch = scopedHtml.match(
    /slot=["']post-media-container["'][\s\S]*?(?:<\/div>\s*<\/div>|<\/shreddit-aspect-ratio>)/i
  );
  const mediaScope = mediaContainerMatch?.[0] || scopedHtml;
  const postImgTags = [...mediaScope.matchAll(/<img\b[^>]+>/gi)].map((m) => m[0]);

  for (const tag of postImgTags) {
    if (/avatar|icon|snoovatar|emoji|award|header|banner/i.test(tag)) continue;
    const candidate = pickBestSrcsetUrl(tag);
    if (!candidate) continue;
    if (
      !candidate.includes('i.redd.it') &&
      !candidate.includes('preview.redd.it') &&
      !candidate.includes('imgur.com')
    ) {
      continue;
    }
    const resolvedImg = toOriginalRedditImageUrl(candidate);
    if (resolvedImg) {
      return {
        success: true,
        source: 'reddit',
        title,
        author,
        thumbnail: resolvedImg.url,
        mediaType: 'image',
        url: resolvedImg.url,
        qualities: [
          {
            label:
              resolvedImg.ext === 'gif'
                ? 'Original Animated GIF'
                : `Original Resolution Image (${resolvedImg.ext.toUpperCase()})`,
            url: resolvedImg.url,
            ext: resolvedImg.ext,
          },
        ],
      };
    }
  }

  return null;
}

/**
 * RapidSave extractor for Reddit videos (provides muxed HD/SD MP4 + MP3 audio).
 * Optimized: no redundant social crawler fetch, tight timeouts.
 */
async function tryRedditRapidSave(canonicalUrl: string): Promise<DownloadResult | null> {
  try {
    const rsUrl = `https://rapidsave.com/info?url=${encodeURIComponent(canonicalUrl)}`;
    const res = await fetchWithTimeout(rsUrl, {
      timeoutMs: 5_000,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) return null;
    const html = await res.text();

    const hdMatch = html.match(/href=["'](https:\/\/[^"']+download\.php[^"']*)["']/i);
    if (!hdMatch?.[1]) return null;

    const hdUrl = decodeHtmlEntities(hdMatch[1]);

    let title = 'Reddit Video';
    const permalinkMatch = hdUrl.match(/permalink=([^&]+)/);
    if (permalinkMatch?.[1]) {
      try {
        const decodedPermalink = decodeURIComponent(permalinkMatch[1]);
        const slugMatch = decodedPermalink.match(/\/comments\/[a-z0-9]+\/([^/?#]+)/i);
        if (slugMatch?.[1]) {
          title = slugMatch[1].replace(/[_-]+/g, ' ').trim();
          title = title.charAt(0).toUpperCase() + title.slice(1);
        }
      } catch {}
    }

    let directVideoId = '';
    const vidParamMatch = hdUrl.match(
      /video_url=https?%3A%2F%2Fv\.redd\.it%2F([a-zA-Z0-9_-]+)|video_url=https?:\/\/v\.redd\.it\/([a-zA-Z0-9_-]+)/i
    );
    if (vidParamMatch) {
      directVideoId = vidParamMatch[1] || vidParamMatch[2] || '';
    }

    const qualities: MediaQuality[] = [
      {
        label: '1080p Full HD Video with Audio (MP4)',
        url: hdUrl,
        ext: 'mp4',
      },
    ];

    const postId = parseRedditPostId(canonicalUrl);
    if (postId) {
      try {
        const sdRes = await fetchWithTimeout(`https://rapidsave.com/sd.php?id=${postId}`, {
          timeoutMs: 2_200,
          headers: { 'User-Agent': BROWSER_UA },
        });
        if (sdRes.ok) {
          const sdHtml = await sdRes.text();
          const sdMatches = [
            ...sdHtml.matchAll(/<tr>\s*<td>([^<]+)<\/td>\s*<td>\s*<a href=["']([^"']+)["']/gi),
          ];
          for (const m of sdMatches) {
            const rawLabel = m[1].trim();
            const rawUrl = decodeHtmlEntities(m[2].trim());
            if (rawLabel.toLowerCase().includes('audio')) {
              qualities.push({
                label: 'Original Audio (MP3)',
                url: rawUrl,
                ext: 'mp3',
                isAudio: true,
              });
            } else {
              const resHeight = rawLabel.match(/(\d+)p/i)?.[1] || 'SD';
              qualities.push({
                label: `${resHeight}p SD Video (MP4)`,
                url: rawUrl,
                ext: 'mp4',
              });
            }
          }
        }
      } catch {}
    }

    return {
      success: true,
      source: 'reddit',
      title,
      author: 'Reddit',
      // Never guess or use unverified og:image in RapidSave — let verified JSON/Embed poster populate or stay empty
      thumbnail: '',
      mediaType: 'video',
      url: qualities[0].url,
      qualities,
    };
  } catch {
    return null;
  }
}

/**
 * Fetches embed.reddit.com for the target post.
 * Because embed.reddit.com contains ONLY the target post (no subreddit header, sidebar, or feed),
 * it cleanly extracts both packaged-media-json videos (with audio!) and post images/galleries.
 */
async function tryRedditEmbed(canonicalUrl: string): Promise<DownloadResult | null> {
  try {
    const u = new URL(canonicalUrl);
    const postId = parseRedditPostId(canonicalUrl);
    if (!postId) return null;

    const embedPath = u.pathname.includes('/comments/')
      ? u.pathname.replace(/\/$/, '')
      : `/comments/${postId}`;
    const embedUrl = `https://embed.reddit.com${embedPath}/?embed=true`;
    const res = await fetchWithTimeout(embedUrl, {
      timeoutMs: 4_500,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) return null;
    const html = await res.text();

    const fallbackTitle = cleanRedditTitle(metaContent(html, 'og:title') || pageTitle(html), canonicalUrl);
    const postTagMatch = html.match(/<shreddit-post\b([^>]*)>/i);
    const parsed = await parseScopedRedditPostHtml(
      html,
      postTagMatch?.[1] || '',
      fallbackTitle,
      'Reddit',
      canonicalUrl
    );
    if (parsed) return parsed;

    return null;
  } catch {
    return null;
  }
}

/**
 * Fetches www.reddit.com post page and strictly isolates the <shreddit-post> element
 * matching the target postId so sidebar widgets, subreddit icons, and avatars are never touched.
 */
async function tryRedditShredditPost(canonicalUrl: string): Promise<DownloadResult | null> {
  try {
    const postId = parseRedditPostId(canonicalUrl);
    const res = await fetchWithTimeout(canonicalUrl, {
      timeoutMs: 5_000,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) return null;
    const html = await res.text();

    const fallbackTitle = cleanRedditTitle(metaContent(html, 'og:title') || pageTitle(html), canonicalUrl);

    // Locate the target <shreddit-post> tag
    const postStartRegex = postId
      ? new RegExp(`<shreddit-post\\b[^>]*id=["']t3_${postId}["'][^>]*>`, 'i')
      : /<shreddit-post\b[^>]*>/i;
    const startMatch = html.match(postStartRegex) || html.match(/<shreddit-post\b[^>]*>/i);
    if (!startMatch || startMatch.index === undefined) return null;

    const startIdx = startMatch.index;
    const endIdx = html.indexOf('</shreddit-post>', startIdx);
    const scopedHtml =
      endIdx !== -1
        ? html.slice(startIdx, endIdx + '</shreddit-post>'.length)
        : html.slice(startIdx, startIdx + 120_000);

    return await parseScopedRedditPostHtml(scopedHtml, startMatch[0], fallbackTitle, 'Reddit', canonicalUrl);
  } catch {
    return null;
  }
}

/**
 * Queries Reddit's structured JSON endpoints (racing www.reddit.com, old.reddit.com, and api.reddit.com)
 * for exact post media, gallery order, video duration, and verified video frame posters.
 */
async function tryRedditJsonApi(canonicalUrl: string): Promise<DownloadResult | null> {
  const postId = parseRedditPostId(canonicalUrl);
  if (!postId) return null;

  const jsonEndpoints = [
    `https://www.reddit.com/comments/${postId}.json?raw_json=1`,
    `https://api.reddit.com/api/info/?id=t3_${postId}&raw_json=1`,
    `https://old.reddit.com/comments/${postId}.json?raw_json=1`,
  ];

  const fetchOneJson = async (endpoint: string): Promise<any> => {
    const res = await fetchWithTimeout(endpoint, {
      timeoutMs: 4_500,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const post = Array.isArray(data)
      ? data?.[0]?.data?.children?.[0]?.data
      : data?.data?.children?.[0]?.data;
    return post || null;
  };

  const rawPost = await firstResult(jsonEndpoints.map((ep) => () => fetchOneJson(ep)));
  if (!rawPost) return null;

  // If this is a crosspost without direct media on the wrapper, inspect crosspost_parent_list[0]
  const post =
    !rawPost.secure_media &&
    !rawPost.media_metadata &&
    Array.isArray(rawPost.crosspost_parent_list) &&
    rawPost.crosspost_parent_list.length > 0
      ? rawPost.crosspost_parent_list[0]
      : rawPost;

  const title = cleanRedditTitle(rawPost.title || post.title || 'Reddit Post');
  const author = (rawPost.author || post.author) ? `u/${rawPost.author || post.author}` : 'Reddit';

  // Verified video/image preview source from post.preview.images[0].source.url
  const previewSourceUrl = decodeHtmlEntities(
    post.preview?.images?.[0]?.source?.url ||
      rawPost.preview?.images?.[0]?.source?.url ||
      ''
  );
  const verifiedPreviewPoster = isValidRedditVideoPoster(previewSourceUrl) ? previewSourceUrl : '';

  // 1. Check for Reddit Video or External Video Preview (v.redd.it / reddit_video_preview)
  const rv =
    post.secure_media?.reddit_video ||
    post.media?.reddit_video ||
    post.preview?.reddit_video_preview ||
    rawPost.secure_media?.reddit_video ||
    rawPost.preview?.reddit_video_preview;

  if (rv?.fallback_url) {
    const fallbackUrl = decodeHtmlEntities(rv.fallback_url);
    const vidId = fallbackUrl.match(/v\.redd\.it\/([a-zA-Z0-9_-]+)/i)?.[1];
    const height = Number(rv.height) || 720;
    const qualities: MediaQuality[] = [
      {
        label: `${height}p HD Video (MP4)`,
        url: fallbackUrl,
        ext: 'mp4',
      },
    ];
    if (vidId) {
      if (height > 720) {
        qualities.push({
          label: '720p Video (v.redd.it MP4)',
          url: `https://v.redd.it/${vidId}/DASH_720.mp4`,
          ext: 'mp4',
        });
      }
      if (height > 480) {
        qualities.push({
          label: '480p Video (v.redd.it MP4)',
          url: `https://v.redd.it/${vidId}/DASH_480.mp4`,
          ext: 'mp4',
        });
      }
      qualities.push({
        label: 'Audio Stream (MP3)',
        url: `https://v.redd.it/${vidId}/DASH_audio.mp4`,
        ext: 'mp3',
        isAudio: true,
      });
    }

    return {
      success: true,
      source: 'reddit',
      title,
      author,
      thumbnail: verifiedPreviewPoster,
      length: rv.duration ? Math.round(Number(rv.duration)) : undefined,
      mediaType: 'video',
      url: fallbackUrl,
      qualities,
    };
  }

  // 2. Check for Multi-Image Gallery (respecting gallery_data.items order!)
  const metadataObj = post.media_metadata || rawPost.media_metadata;
  if (metadataObj && typeof metadataObj === 'object') {
    const galleryItemsOrder: string[] = Array.isArray(post.gallery_data?.items)
      ? post.gallery_data.items.map((it: any) => String(it?.media_id || '')).filter(Boolean)
      : Object.keys(metadataObj);

    const orderedKeys =
      galleryItemsOrder.length > 0 ? galleryItemsOrder : Object.keys(metadataObj);
    const items: NonNullable<DownloadResult['media']> = [];

    for (const key of orderedKeys) {
      const m = metadataObj[key];
      if (!m || (m.status && m.status !== 'valid')) continue;

      // Animated GIF or MP4 slide inside gallery
      if (m.e === 'AnimatedImage' && (m?.s?.gif || m?.s?.mp4)) {
        const gifUrl = decodeHtmlEntities(m.s.gif || m.s.mp4);
        const isMp4 = !m.s.gif && Boolean(m.s.mp4);
        items.push({
          url: gifUrl,
          type: isMp4 ? 'video' : 'image',
          title: `${title} (${items.length + 1})`,
          thumbnail: gifUrl,
          qualities: [
            {
              label: isMp4 ? 'Animated Clip (MP4)' : 'Original Animated GIF',
              url: gifUrl,
              ext: isMp4 ? 'mp4' : 'gif',
            },
          ],
        });
        continue;
      }

      // Standard Image slide: prefer direct i.redd.it/<key>.<ext> when mime is known, or verified s.u
      const mime = typeof m.m === 'string' ? m.m.toLowerCase() : '';
      const extFromMime: 'jpg' | 'png' | 'webp' | 'gif' = mime.includes('png')
        ? 'png'
        : mime.includes('gif')
        ? 'gif'
        : mime.includes('webp')
        ? 'webp'
        : 'jpg';

      const directIRedditUrl =
        /^[a-zA-Z0-9]{10,20}$/.test(key) && mime.startsWith('image/')
          ? `https://i.redd.it/${key}.${extFromMime}`
          : '';

      const rawSu = decodeHtmlEntities(m?.s?.u || m?.s?.gif || '');
      const resolvedSu = rawSu ? toOriginalRedditImageUrl(rawSu) : null;
      const finalImgUrl = directIRedditUrl || resolvedSu?.url || '';
      const finalExt = directIRedditUrl ? extFromMime : resolvedSu?.ext || 'jpg';

      if (finalImgUrl && !isUnrelatedRedditImage(finalImgUrl)) {
        const slideIdx = items.length + 1;
        items.push({
          url: finalImgUrl,
          type: 'image',
          title: `${title} (${slideIdx})`,
          thumbnail: finalImgUrl,
          qualities: [
            {
              label: `Original Image ${slideIdx} (${finalExt.toUpperCase()})`,
              url: finalImgUrl,
              ext: finalExt,
            },
          ],
        });
      }
    }

    if (items.length > 0) {
      return {
        success: true,
        source: 'reddit',
        title,
        author,
        thumbnail: items[0].url,
        mediaType: items.length > 1 ? 'carousel' : 'image',
        url: items[0].url,
        qualities: items.flatMap((it) => it.qualities || []),
        media: items,
      };
    }
  }

  // 3. Check for Single-Image Post (url_overridden_by_dest / url / post_hint === 'image')
  const destUrl = decodeHtmlEntities(post.url_overridden_by_dest || post.url || '');
  const isImageDest =
    /\.(?:jpg|jpeg|png|webp|gif)(?:\?.*)?$/i.test(destUrl) ||
    destUrl.includes('i.redd.it/') ||
    destUrl.includes('preview.redd.it/') ||
    post.post_hint === 'image';

  if (isImageDest) {
    const candidateImg =
      destUrl && !destUrl.includes('/comments/') ? destUrl : previewSourceUrl;
    const resolvedImg = toOriginalRedditImageUrl(candidateImg);
    if (resolvedImg) {
      // Check if post also has an animated GIF variant in preview.images[0].variants.gif
      const gifVariantUrl = decodeHtmlEntities(
        post.preview?.images?.[0]?.variants?.gif?.source?.url || ''
      );
      const resolvedGif = gifVariantUrl ? toOriginalRedditImageUrl(gifVariantUrl) : null;
      const finalImg = resolvedGif || resolvedImg;
      const label =
        finalImg.ext === 'gif'
          ? 'Original Animated GIF'
          : `Original Resolution Image (${finalImg.ext.toUpperCase()})`;

      return {
        success: true,
        source: 'reddit',
        title,
        author,
        // Preview thumbnail MUST be the exact same URL downloaded by the user
        thumbnail: finalImg.url,
        mediaType: 'image',
        url: finalImg.url,
        qualities: [
          {
            label,
            url: finalImg.url,
            ext: finalImg.ext,
          },
        ],
        media: [
          {
            url: finalImg.url,
            type: 'image',
            title,
            thumbnail: finalImg.url,
            qualities: [{ label, url: finalImg.url, ext: finalImg.ext }],
          },
        ],
      };
    }
  }

  return null;
}

export async function extractReddit(rawUrl: string): Promise<DownloadResult> {
  const normalized = normalizeInputUrl(rawUrl);

  // Fast path: Direct Reddit image URL (i.redd.it or preview.redd.it) pasted directly
  if (/^https?:\/\/(?:i|preview)\.redd\.it\//i.test(normalized)) {
    const resolvedDirect = toOriginalRedditImageUrl(normalized);
    if (resolvedDirect) {
      const label =
        resolvedDirect.ext === 'gif'
          ? 'Original Animated GIF'
          : `Original Resolution Image (${resolvedDirect.ext.toUpperCase()})`;
      return {
        success: true,
        source: 'reddit',
        title: 'Reddit Image',
        author: 'Reddit',
        thumbnail: resolvedDirect.url,
        mediaType: 'image',
        url: resolvedDirect.url,
        qualities: [{ label, url: resolvedDirect.url, ext: resolvedDirect.ext }],
        media: [
          {
            url: resolvedDirect.url,
            type: 'image',
            title: 'Reddit Image',
            thumbnail: resolvedDirect.url,
            qualities: [{ label, url: resolvedDirect.url, ext: resolvedDirect.ext }],
          },
        ],
      };
    }
  }

  const resolved =
    normalized.includes('/s/') || normalized.includes('redd.it')
      ? await resolveCanonicalUrl(normalized)
      : normalized;

  // 0. Check if this is a Reddit User Profile or Subreddit Community link (without /comments/ or /gallery/)
  const isPostUrl =
    /\/comments\/[a-z0-9]+/i.test(resolved) ||
    /\/gallery\/[a-z0-9]+/i.test(resolved) ||
    /redd\.it\/[a-z0-9]+/i.test(resolved);
  const profileMatch = !isPostUrl
    ? resolved.match(/reddit\.com\/(?:user|u|r)\/([A-Za-z0-9_-]+)\/?(?:\?.*)?$/i)
    : null;
  if (profileMatch?.[1]) {
    const handle = profileMatch[1];
    const isSubreddit = /reddit\.com\/r\//i.test(resolved);
    try {
      const res = await fetchWithTimeout(resolved, {
        timeoutMs: 6_500,
        headers: {
          'User-Agent': LINK_CRAWLER_UA,
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (res.ok) {
        const html = await res.text();
        const ogImg = decodeHtmlEntities(
          metaContent(html, 'og:image') || metaContent(html, 'twitter:image') || ''
        );
        const rawTitle = decodeHtmlEntities(
          metaContent(html, 'og:title') || pageTitle(html) || (isSubreddit ? `r/${handle}` : `u/${handle}`)
        );
        const bio = decodeHtmlEntities(
          metaContent(html, 'og:description') || metaContent(html, 'description') || ''
        );
        const avatarMatch = html.match(
          /https?:\/\/(?:styles\.redditmedia\.com|i\.redd\.it|www\.redditstatic\.com\/avatars)[^"'\s<>]+/i
        );
        const avatarUrl =
          ogImg ||
          (avatarMatch
            ? decodeHtmlEntities(avatarMatch[0])
            : 'https://www.redditstatic.com/avatars/defaults/v2/avatar_default_1.png');
        const displayName =
          rawTitle.replace(/\s*\|\s*Reddit.*$/i, '').trim() ||
          (isSubreddit ? `r/${handle}` : `u/${handle}`);

        return {
          success: true,
          source: 'reddit',
          title: `${displayName} (${isSubreddit ? 'r/' : 'u/'}${handle})`,
          author: `${isSubreddit ? 'r/' : 'u/'}${handle}`,
          description: bio,
          thumbnail: avatarUrl,
          mediaType: 'profile',
          url: avatarUrl,
          profile: {
            username: handle,
            displayName,
            avatarUrl,
            bio: bio || undefined,
          },
          qualities: [
            { label: 'HD Profile / Community Icon (JPG)', url: avatarUrl, ext: 'jpg' },
          ],
        };
      }
    } catch {}
  }

  const tryVxReddit = async (targetUrl: string): Promise<DownloadResult | null> => {
    try {
      const parsed = new URL(targetUrl);
      if (!/(?:^|\.)reddit\.com$/i.test(parsed.hostname)) return null;
      const vxUrl = `https://www.vxreddit.com${parsed.pathname}`;
      const res = await fetchWithTimeout(vxUrl, {
        timeoutMs: 6_500,
        headers: {
          'User-Agent': 'Discordbot/2.0 (+https://discordapp.com)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (!res.ok) return null;
      const html = await res.text();
      const rawTitle = decodeHtmlEntities(metaContent(html, 'og:title') || pageTitle(html) || 'Reddit Post').slice(0, 100);
      const author = decodeHtmlEntities(metaContent(html, 'og:site_name') || 'Reddit');
      const rawVideo = decodeHtmlEntities(metaContent(html, 'og:video:secure_url') || metaContent(html, 'og:video') || '');
      const rawImg = decodeHtmlEntities(metaContent(html, 'og:image') || metaContent(html, 'twitter:image') || '');

      if (rawVideo && isSafeUpstreamUrl(rawVideo)) {
        const poster = rawImg && isSafeUpstreamUrl(rawImg) && isValidRedditVideoPoster(rawImg) ? rawImg : '';
        return {
          success: true,
          source: 'reddit',
          title: rawTitle,
          author,
          thumbnail: poster,
          mediaType: 'video',
          url: rawVideo,
          qualities: [{ label: 'HD Video (MP4)', url: rawVideo, ext: 'mp4' }],
        };
      }

      if (rawImg && isSafeUpstreamUrl(rawImg) && !isUnrelatedRedditImage(rawImg)) {
        const resolvedImg = toOriginalRedditImageUrl(rawImg);
        const finalUrl = resolvedImg?.url || rawImg;
        const ext = resolvedImg?.ext || 'jpg';
        return {
          success: true,
          source: 'reddit',
          title: rawTitle,
          author,
          thumbnail: finalUrl,
          mediaType: 'image',
          url: finalUrl,
          qualities: [{ label: `Original Image (${ext.toUpperCase()})`, url: finalUrl, ext }],
          media: [
            {
              url: finalUrl,
              type: 'image',
              title: rawTitle,
              thumbnail: finalUrl,
              qualities: [{ label: `Original Image (${ext.toUpperCase()})`, url: finalUrl, ext }],
            },
          ],
        };
      }
    } catch {}
    return null;
  };

  // 1. Run structured post extractors (Embed, JSON API, vxReddit, and Scoped Shreddit Post) + RapidSave in parallel!
  const rapidSavePromise = tryRedditRapidSave(resolved).catch(() => null);

  const primaryResult = await firstResult([
    () => tryRedditJsonApi(resolved),
    () => tryRedditEmbed(resolved),
    () => tryVxReddit(resolved),
    () => tryRedditShredditPost(resolved),
  ]);

  if (primaryResult) {
    // If it's a single image or gallery, return immediately with verified original media URL(s)!
    if (primaryResult.mediaType === 'image' || primaryResult.mediaType === 'carousel') {
      return primaryResult;
    }

    // If it's a video, only wait for RapidSave if primaryResult lacks packaged-media.redd.it muxed audio
    const hasPackagedAudioVideo = Boolean(
      primaryResult.url?.includes('packaged-media.redd.it') ||
        primaryResult.qualities?.some((q) => q.url?.includes('packaged-media.redd.it'))
    );
    const rsResult = await Promise.race([
      rapidSavePromise,
      new Promise<null>((r) => setTimeout(() => r(null), hasPackagedAudioVideo ? 25 : 300)),
    ]);

    if (rsResult && Array.isArray(rsResult.qualities)) {
      const existingUrls = new Set((primaryResult.qualities || []).map((q) => q.url));
      const mergedQualities = [...(primaryResult.qualities || [])];
      for (const q of rsResult.qualities) {
        if (q?.url && !existingUrls.has(q.url)) {
          existingUrls.add(q.url);
          mergedQualities.push(q);
        }
      }
      primaryResult.qualities = mergedQualities;
    }

    // Ensure video thumbnail is strictly a verified video frame poster (never a subreddit icon or avatar)
    if (primaryResult.thumbnail && !isValidRedditVideoPoster(primaryResult.thumbnail)) {
      primaryResult.thumbnail = '';
    }

    return primaryResult;
  }

  // 2. If primary structured extractors didn't match (e.g. video-only fallback), wait for RapidSave or Clipto
  const rsFallback = await rapidSavePromise;
  if (rsFallback) {
    if (rsFallback.thumbnail && !isValidRedditVideoPoster(rsFallback.thumbnail)) {
      rsFallback.thumbnail = '';
    }
    return rsFallback;
  }

  const cliptoReddit = await tryCliptoExtract(resolved, 'reddit');
  if (cliptoReddit) return cliptoReddit;

  throw new Error(
    'Could not extract media from this Reddit post. Please verify the post is public and contains an image, gallery, or video.'
  );
}

// ============================================================================
// 8. THREADS EXTRACTOR (/embed with Crawler UA + Cobalt + Profile)
// ============================================================================
export async function extractThreads(rawUrl: string): Promise<DownloadResult> {
  const profileUser = parseThreadsProfile(rawUrl);
  if (profileUser) {
    return extractInstagramProfile(profileUser, 'threads');
  }

  const codeMatch = rawUrl.match(/threads\.(?:net|com)\/(?:@[^/]+\/)?post\/([A-Za-z0-9_-]+)/i);
  const code = codeMatch?.[1];
  if (code) {
    try {
      const embedUrl = `https://www.threads.net/post/${code}/embed`;
      const res = await fetchWithTimeout(embedUrl, {
        timeoutMs: 8_500,
        headers: {
          'User-Agent': LINK_CRAWLER_UA,
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (res.ok) {
        const html = await res.text();
        const videoMatch =
          html.match(/<video\b[^>]*\bsrc=["']([^"']+)["']/i) ||
          html.match(/<source\b[^>]*\bsrc=["']([^"']+)["']/i) ||
          html.match(/"video_versions"\s*:\s*\[\s*\{\s*[^}]*"url"\s*:\s*"([^"]+)"/i);

        const title = metaContent(html, 'og:title') || pageTitle(html) || `Threads Post (${code})`;
        const thumb = metaContent(html, 'og:image') || '';

        if (videoMatch?.[1]) {
          const videoUrl = decodeJsonEscapes(decodeHtmlEntities(videoMatch[1]));
          return {
            success: true,
            source: 'threads',
            title: title.slice(0, 100),
            thumbnail: thumb,
            mediaType: 'video',
            url: videoUrl,
            qualities: [{ label: 'HD Threads Video (MP4)', url: videoUrl, ext: 'mp4' }],
          };
        }

        if (thumb) {
          return {
            success: true,
            source: 'threads',
            title: title.slice(0, 100),
            thumbnail: thumb,
            mediaType: 'image',
            url: thumb,
            qualities: [{ label: 'Original Threads Image (JPG)', url: thumb, ext: 'jpg' }],
          };
        }
      }
    } catch {
      // fall through to Cobalt / generic scrape
    }
  }

  const fallback = await firstResult([
    () => tryCliptoExtract(rawUrl, 'threads'),
    () => tryCobaltExtract(rawUrl, 'threads'),
  ]);
  if (fallback) return fallback;

  return extractGenericPage(rawUrl, 'threads');
}

// ============================================================================
// 9. LINKEDIN & SNAPCHAT & GENERIC PAGE SCRAPER
// ============================================================================
export async function extractSnapchat(rawUrl: string): Promise<DownloadResult> {
  const profileMatch = rawUrl.match(/snapchat\.com\/(?:add\/|@)([A-Za-z0-9._-]+)/i);
  const fetchUrl = profileMatch?.[1] && /snapchat\.com\/add\//i.test(rawUrl)
    ? `https://www.snapchat.com/@${profileMatch[1]}`
    : rawUrl;

  try {
    const res = await fetchWithTimeout(fetchUrl, {
      timeoutMs: 8_500,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (res.ok) {
      const html = await readCappedText(res, MAX_SCAN_BYTES);
      const nextData = scriptContaining(html, '__NEXT_DATA__') || html;
      const cdnMatch =
        nextData.match(/https?:\\?\/\\?\/[^"'\s<>\\]*sc-cdn\.net[^"'\s<>\\]+/i) ||
        nextData.match(/"contentUrl"\s*:\s*"(https?:[^"]+\.mp4[^"]*)"/i);
      const extracted = extractMediaFromHtml(html, fetchUrl);

      const mediaUrl = cdnMatch
        ? decodeJsonEscapes(cdnMatch[1] || cdnMatch[0])
        : extracted?.mediaType === 'video'
        ? extracted?.mediaUrl
        : undefined;

      if (mediaUrl) {
        return {
          success: true,
          source: 'snapchat',
          title: extracted?.title || metaContent(html, 'og:title') || 'Snapchat Spotlight / Story',
          thumbnail: extracted?.thumbnail || metaContent(html, 'og:image') || '',
          mediaType: 'video',
          url: mediaUrl,
          qualities: [{ label: 'HD Snapchat Video (MP4)', url: mediaUrl, ext: 'mp4' }],
        };
      }

      const ogImg = decodeHtmlEntities(metaContent(html, 'og:image') || metaContent(html, 'twitter:image') || '');
      const ogTitle = decodeHtmlEntities(metaContent(html, 'og:title') || pageTitle(html) || 'Snapchat');
      const ogDesc = decodeHtmlEntities(metaContent(html, 'og:description') || metaContent(html, 'description') || '');

      if (profileMatch?.[1]) {
        const username = profileMatch[1];
        const snapcodeUrl = `https://app.snapchat.com/web/deeplink/snapcode?username=${encodeURIComponent(username)}&type=PNG&bitmoji=enable`;
        const avatarUrl = ogImg && !ogImg.includes('square.jpeg') ? ogImg : snapcodeUrl;
        const displayName = ogTitle.replace(/\s*(?:on Snapchat|\|\s*Snapchat).*$/i, '').trim() || username;
        return {
          success: true,
          source: 'snapchat',
          title: `${displayName} (@${username})`,
          author: `@${username}`,
          description: ogDesc,
          thumbnail: avatarUrl,
          mediaType: 'profile',
          url: avatarUrl,
          profile: {
            username,
            displayName,
            avatarUrl,
            bio: ogDesc || undefined,
          },
          qualities: [{ label: 'HD Snapchat Bitmoji / Snapcode (PNG)', url: avatarUrl, ext: 'png' }],
        };
      }

      if (ogImg) {
        return {
          success: true,
          source: 'snapchat',
          title: ogTitle.slice(0, 100),
          description: ogDesc,
          thumbnail: ogImg,
          mediaType: 'image',
          url: ogImg,
          qualities: [{ label: 'Original Snapchat Image (JPG)', url: ogImg, ext: 'jpg' }],
        };
      }
    }
  } catch {
    // fall through
  }

  if (profileMatch?.[1]) {
    const username = profileMatch[1];
    const snapcodeUrl = `https://app.snapchat.com/web/deeplink/snapcode?username=${encodeURIComponent(username)}&type=PNG&bitmoji=enable`;
    return {
      success: true,
      source: 'snapchat',
      title: `${username} (@${username})`,
      author: `@${username}`,
      thumbnail: snapcodeUrl,
      mediaType: 'profile',
      url: snapcodeUrl,
      profile: {
        username,
        displayName: username,
        avatarUrl: snapcodeUrl,
      },
      qualities: [{ label: 'HD Snapchat Bitmoji / Snapcode (PNG)', url: snapcodeUrl, ext: 'png' }],
    };
  }

  const fallback = await firstResult([
    () => tryCliptoExtract(rawUrl, 'snapchat'),
    () => tryCobaltExtract(rawUrl, 'snapchat'),
  ]);
  if (fallback) return fallback;

  throw new Error('Could not extract this Snapchat link. Ensure it is a public Spotlight, Story, or Profile link.');
}

export async function extractLinkedIn(rawUrl: string): Promise<DownloadResult> {
  const resolved = rawUrl.includes('lnkd.in') ? await resolveCanonicalUrl(rawUrl) : rawUrl;
  const res = await fetchWithTimeout(resolved, {
    timeoutMs: 8_500,
    headers: {
      'User-Agent': LINK_CRAWLER_UA,
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!res.ok) {
    const cliptoLi = await tryCliptoExtract(resolved, 'linkedin');
    if (cliptoLi) return cliptoLi;
    throw new Error(`LinkedIn returned HTTP ${res.status}. Make sure the post is public.`);
  }
  const html = await readCappedText(res, MAX_SCAN_BYTES);

  const isPostUrl = /\/(?:posts|feed\/update|pulse)\//i.test(resolved);
  const profileMatch = !isPostUrl ? resolved.match(/\/(?:in|company|school)\/([^/?#]+)/i) : null;
  if (profileMatch?.[1]) {
    const ogImg = decodeHtmlEntities(metaContent(html, 'og:image') || metaContent(html, 'twitter:image') || '');
    const ogTitle = decodeHtmlEntities(metaContent(html, 'og:title') || pageTitle(html) || 'LinkedIn Profile');
    const ogDesc = decodeHtmlEntities(metaContent(html, 'og:description') || metaContent(html, 'description') || '');
    if (ogImg) {
      const username = profileMatch[1];
      const displayName = ogTitle.split(/[-|]/)[0].trim() || username;
      return {
        success: true,
        source: 'linkedin',
        title: `${displayName} (@${username})`,
        author: displayName,
        description: ogDesc,
        thumbnail: ogImg,
        mediaType: 'profile',
        url: ogImg,
        profile: {
          username,
          displayName,
          avatarUrl: ogImg,
          bio: ogDesc || undefined,
        },
        qualities: [
          {
            label: 'HD Profile Picture (JPG)',
            url: ogImg,
            ext: 'jpg',
          },
        ],
      };
    }
  }

  let media = extractMediaFromHtml(html, resolved);
  if (!media || !media.mediaUrl) {
    const ogImg = metaContent(html, 'og:image') || metaContent(html, 'twitter:image');
    const ogTitle = metaContent(html, 'og:title') || pageTitle(html) || 'LinkedIn Post';
    const ogDesc = metaContent(html, 'og:description') || metaContent(html, 'description') || '';
    if (ogImg) {
      return {
        success: true,
        source: 'linkedin',
        title: ogTitle.replace(/[\r\n\t]+/g, ' ').slice(0, 100),
        author: 'LinkedIn',
        description: ogDesc,
        thumbnail: ogImg,
        mediaType: 'image',
        url: ogImg,
        qualities: [
          {
            label: 'Original Image (JPG)',
            url: ogImg,
            ext: 'jpg',
          },
        ],
      };
    }
    throw new Error('Could not find a public video or image in this LinkedIn post.');
  }

  return {
    success: true,
    source: 'linkedin',
    title: media.title.slice(0, 100),
    description: media.description,
    author: media.author || 'LinkedIn',
    thumbnail: media.thumbnail,
    mediaType: media.mediaType,
    url: media.mediaUrl,
    qualities: [
      {
        label: media.mediaType === 'video' ? 'HD LinkedIn Video (MP4)' : 'LinkedIn Image (JPG)',
        url: media.mediaUrl,
        ext: media.mediaType === 'video' ? 'mp4' : 'jpg',
      },
    ],
  };
}

export async function extractGenericPage(
  rawUrl: string,
  source: SupportedPlatform = 'generic'
): Promise<DownloadResult> {
  if (!isSafeUpstreamUrl(rawUrl)) {
    throw new Error('Invalid or restricted URL.');
  }

  // Vimeo fast path
  if (source === 'vimeo') {
    const vimeoId = rawUrl.match(/vimeo\.com\/(?:video\/)?(\d+)/i)?.[1];
    if (vimeoId) {
      const cfgRes = await fetchWithTimeout(`https://player.vimeo.com/video/${vimeoId}/config`, {
        timeoutMs: 7_500,
        headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      }).catch(() => null);
      if (cfgRes?.ok) {
        const cfg: any = await cfgRes.json();
        const prog: any[] = cfg?.request?.files?.progressive || [];
        prog.sort((a, b) => (b.height || 0) - (a.height || 0));
        if (prog[0]?.url) {
          return {
            success: true,
            source: 'vimeo',
            title: cfg?.video?.title || 'Vimeo Video',
            author: cfg?.video?.owner?.name || 'Vimeo',
            thumbnail: cfg?.video?.thumbs?.base ? `${cfg.video.thumbs.base}_640.jpg` : '',
            length: cfg?.video?.duration || 0,
            mediaType: 'video',
            url: prog[0].url,
            qualities: prog.map((p) => ({
              label: `${p.quality || `${p.height}p`} Video (MP4)`,
              url: p.url,
              ext: 'mp4',
            })),
          };
        }
      }
    }
  }

  const res = await fetchWithTimeout(rawUrl, {
    timeoutMs: 8_500,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });
  if (!res.ok) {
    throw new Error(`Upstream site returned HTTP ${res.status}.`);
  }

  const html = await readCappedText(res, FAST_SCAN_BYTES, '</head>');
  const extracted = extractMediaFromHtml(html, rawUrl);
  if (!extracted) {
    throw new Error('Could not find a downloadable public video or image on this page.');
  }

  return {
    success: true,
    source,
    title: extracted.title.slice(0, 100),
    description: extracted.description,
    author: extracted.author,
    thumbnail: extracted.thumbnail,
    mediaType: extracted.mediaType,
    url: extracted.mediaUrl,
    qualities: [
      {
        label: extracted.mediaType === 'video' ? 'Direct Video (MP4)' : 'Direct Image (JPG)',
        url: extracted.mediaUrl,
        ext: extracted.mediaType === 'video' ? 'mp4' : 'jpg',
      },
    ],
  };
}

/**
 * Unified dispatcher for all non-Spotify platforms (Spotify is handled directly
 * in server.ts alongside its local audio cache and lyrics resolver).
 */
export async function extractMediaForPlatform(
  rawUrl: string,
  explicitPlatform?: SupportedPlatform
): Promise<DownloadResult> {
  const normalized = normalizeInputUrl(rawUrl);
  const platform =
    explicitPlatform && explicitPlatform !== 'unknown'
      ? explicitPlatform
      : detectPlatform(normalized);

  return withRetry(
    async () => {
      switch (platform) {
        case 'tiktok':
          return await extractTikTok(normalized);
        case 'x':
          return await extractTwitter(normalized);
        case 'instagram':
          return await extractInstagram(normalized);
        case 'youtube':
          return await extractYouTube(normalized);
        case 'facebook':
          return await extractFacebook(normalized);
        case 'pinterest':
          return await extractPinterest(normalized);
        case 'reddit':
          return await extractReddit(normalized);
        case 'threads':
          return await extractThreads(normalized);
        case 'snapchat':
          return await extractSnapchat(normalized);
        case 'linkedin':
          return await extractLinkedIn(normalized);
        default:
          return await extractGenericPage(normalized, platform);
      }
    },
    { retries: 1, baseDelayMs: 250 }
  );
}
