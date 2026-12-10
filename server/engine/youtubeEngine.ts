import { createDecipheriv } from 'crypto';
import type { DownloadResult, MediaQuality } from '../../src/types';
import {
  parseYouTubeId,
  parseYouTubeChannel,
  parseYouTubePlaylistId,
  parseYouTubePostId,
} from '../validator';
import {
  metaContent,
  decodeHtmlEntities,
  decodeJsonEscapes,
} from './htmlExtract';
import { withRetry } from '../providers/retry';
import { safeFetch } from '../security/safeHttp';
import {
  ytDlpGetVideoInfo,
  ytDlpDownloadMedia,
  ytDlpGetPlaylist,
  getCachedYtDlpInfo,
  isYtDlpBotChecked,
} from '../services/ytdlp';
import {
  ANDROID_VR_UA,
  registerTurboStream,
  type TurboStreamSpec,
} from '../services/ytTurboStream';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

const MOBILE_CHROME_UA =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36';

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

export function extractYouTubeInitialData(html: string): any | null {
  if (!html) return null;
  const markers = ['var ytInitialData =', 'window["ytInitialData"] =', 'ytInitialData ='];
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx === -1) continue;
    const braceStart = html.indexOf('{', idx + marker.length);
    if (braceStart === -1) continue;
    const raw = extractBalancedJson(html, braceStart);
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch {
        // continue
      }
    }
  }
  return null;
}

export function upgradeYouTubeAvatarUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  let trimmed = decodeJsonEscapes(decodeHtmlEntities(rawUrl.trim()));
  if (trimmed.startsWith('//')) trimmed = `https:${trimmed}`;
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return undefined;
  if (trimmed.includes('yt3.googleusercontent.com') || trimmed.includes('yt3.ggpht.com')) {
    if (/=s\d+[^/?#]*/.test(trimmed)) {
      return trimmed.replace(/=s\d+[^/?#]*/, '=s900-c-k-c0x00ffffff-no-rj');
    }
    if (!trimmed.includes('=')) {
      return `${trimmed}=s900-c-k-c0x00ffffff-no-rj`;
    }
  }
  return trimmed;
}

export function upgradeYouTubeBannerUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  let trimmed = decodeJsonEscapes(decodeHtmlEntities(rawUrl.trim()));
  if (trimmed.startsWith('//')) trimmed = `https:${trimmed}`;
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return undefined;
  if (trimmed.includes('yt3.googleusercontent.com') || trimmed.includes('yt3.ggpht.com')) {
    if (/=w\d+[^/?#]*/.test(trimmed)) {
      return trimmed.replace(
        /=w\d+[^/?#]*/,
        '=w2560-fcrop64=1,00005a57ffffa5a8-k-c0xffffffff-no-nd-rj'
      );
    }
  }
  return trimmed;
}

export function upgradeYouTubePostPhotoUrl(
  rawUrl: string | undefined,
  sizeParam = '=s0'
): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  let trimmed = decodeJsonEscapes(decodeHtmlEntities(rawUrl.trim()));
  if (trimmed.startsWith('//')) trimmed = `https:${trimmed}`;
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return undefined;
  if (trimmed.includes('yt3.googleusercontent.com') || trimmed.includes('yt3.ggpht.com')) {
    const base = trimmed.split('=')[0];
    return `${base}${sizeParam}`;
  }
  return trimmed;
}

function pickLargestSourceUrl(
  sources: Array<{ url?: string; width?: number; height?: number }> | undefined
): string | undefined {
  if (!Array.isArray(sources) || sources.length === 0) return undefined;
  const valid = sources
    .map((s) => ({
      ...s,
      url: typeof s?.url === 'string' && s.url.trim().startsWith('//')
        ? `https:${s.url.trim()}`
        : s?.url?.trim(),
    }))
    .filter((s) => typeof s.url === 'string' && s.url.startsWith('http'));
  if (valid.length === 0) return undefined;
  valid.sort((a, b) => (b.width || 0) - (a.width || 0));
  return valid[0].url;
}

// ============================================================================
// 1. YOUTUBE CHANNEL LOGO + BANNER EXTRACTOR
// ============================================================================
export function parseYouTubeChannelData(
  html: string,
  fallbackHandle: string = 'channel'
): DownloadResult | null {
  if (!html) return null;

  const data = extractYouTubeInitialData(html);
  const meta = data?.metadata?.channelMetadataRenderer;
  const ph = data?.header?.pageHeaderRenderer?.content?.pageHeaderViewModel;
  const c4 = data?.header?.c4TabbedHeaderRenderer;
  const micro = data?.microformat?.microformatDataRenderer;

  // 1. Resolve Channel Logo / Avatar independently
  const rawAvatarCandidate =
    pickLargestSourceUrl(
      ph?.image?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image?.sources
    ) ||
    pickLargestSourceUrl(
      ph?.image?.contentPreviewImageViewModel?.image?.sources
    ) ||
    pickLargestSourceUrl(c4?.avatar?.thumbnails) ||
    pickLargestSourceUrl(meta?.avatar?.thumbnails) ||
    pickLargestSourceUrl(micro?.thumbnail?.thumbnails) ||
    metaContent(html, 'og:image') ||
    undefined;

  const avatarUrl =
    rawAvatarCandidate && !rawAvatarCandidate.includes('yts/img')
      ? upgradeYouTubeAvatarUrl(rawAvatarCandidate)
      : undefined;

  // 2. Resolve Channel Banner independently
  let rawBannerCandidate =
    pickLargestSourceUrl(ph?.banner?.imageBannerViewModel?.image?.sources) ||
    pickLargestSourceUrl(ph?.banner?.imageBannerViewModel?.image?.thumbnails) ||
    pickLargestSourceUrl(c4?.banner?.thumbnails) ||
    pickLargestSourceUrl(c4?.tvBanner?.thumbnails) ||
    pickLargestSourceUrl(c4?.mobileBanner?.thumbnails);

  if (!rawBannerCandidate) {
    const bannerRegexMatch = html.match(
      /https:\/\/yt3\.(?:googleusercontent|ggpht)\.com\/[A-Za-z0-9_-]+=w\d+[^"'\\s<>]*fcrop64[^"'\\s<>]*/i
    );
    if (bannerRegexMatch?.[0]) {
      rawBannerCandidate = bannerRegexMatch[0];
    }
  }

  const bannerUrl = rawBannerCandidate
    ? upgradeYouTubeBannerUrl(rawBannerCandidate)
    : undefined;

  if (!avatarUrl && !bannerUrl) {
    return null;
  }

  // 3. Extract channel metadata
  const rawTitle =
    meta?.title ||
    ph?.title?.dynamicTextViewModel?.text?.content ||
    c4?.title ||
    metaContent(html, 'og:title')?.replace(/\s*-\s*YouTube$/i, '') ||
    fallbackHandle.replace(/^@/, '');
  const displayName = String(rawTitle || fallbackHandle).trim();

  let handle = fallbackHandle.replace(/^@/, '');
  if (typeof meta?.vanityChannelUrl === 'string') {
    const hm = meta.vanityChannelUrl.match(/\/@([^/?#]+)/);
    if (hm?.[1]) handle = hm[1];
  } else if (typeof c4?.channelHandleText?.runs?.[0]?.text === 'string') {
    handle = c4.channelHandleText.runs[0].text.replace(/^@/, '');
  }

  let subscribers: string | undefined =
    c4?.subscriberCountText?.simpleText ||
    c4?.subscriberCountText?.runs?.[0]?.text;
  let videosCount: string | undefined =
    c4?.videosCountText?.runs?.map((r: any) => r.text).join('') ||
    c4?.videosCountText?.simpleText;

  const metadataRows: any[] =
    ph?.metadata?.contentMetadataViewModel?.metadataRows || [];
  for (const row of metadataRows) {
    const parts: any[] = row?.metadataParts || [];
    for (const part of parts) {
      const content = String(part?.text?.content || '').trim();
      if (!content) continue;
      if (content.startsWith('@') && content.length > 1) {
        handle = content.slice(1);
      } else if (/subscribers?/i.test(content)) {
        subscribers = content.replace(/\s*subscribers?$/i, '').trim();
      } else if (/videos?/i.test(content)) {
        videosCount = content.replace(/\s*videos?$/i, '').trim();
      }
    }
  }

  const bio =
    meta?.description ||
    ph?.description?.descriptionPreviewViewModel?.description?.content ||
    metaContent(html, 'og:description') ||
    undefined;

  const qualities: MediaQuality[] = [];
  const media: NonNullable<DownloadResult['media']> = [];

  if (avatarUrl) {
    qualities.push({
      label: 'HD Channel Logo (JPG)',
      url: avatarUrl,
      ext: 'jpg',
    });
    media.push({
      url: avatarUrl,
      type: 'image',
      title: `${displayName} - Channel Logo`,
      thumbnail: avatarUrl,
      qualities: [{ label: 'HD Channel Logo (JPG)', url: avatarUrl, ext: 'jpg' }],
    });
  }

  if (bannerUrl) {
    qualities.push({
      label: 'HD Channel Banner (JPG)',
      url: bannerUrl,
      ext: 'jpg',
    });
    media.push({
      url: bannerUrl,
      type: 'image',
      title: `${displayName} - Channel Banner`,
      thumbnail: bannerUrl,
      qualities: [{ label: 'HD Channel Banner (JPG)', url: bannerUrl, ext: 'jpg' }],
    });
  }

  const primaryAsset = avatarUrl || bannerUrl!;

  return {
    success: true,
    source: 'youtube',
    title: `${displayName} (@${handle})`,
    author: `@${handle}`,
    description: bio || '',
    thumbnail: primaryAsset,
    mediaType: 'profile',
    url: primaryAsset,
    profile: {
      username: handle,
      displayName,
      avatarUrl,
      bannerUrl,
      bio: bio || undefined,
      followers: subscribers,
      postsCount: videosCount,
    },
    qualities,
    media,
  };
}

export async function extractYouTubeChannel(rawUrl: string): Promise<DownloadResult> {
  const channelTarget = parseYouTubeChannel(rawUrl);
  if (!channelTarget) {
    throw new Error('Could not parse a valid YouTube channel handle or ID from this URL.');
  }

  // If the user explicitly pasted a channel's /posts or /community tab URL, try extracting posts first
  if (/\/(?:posts|community)(?:\/|\?|$)/i.test(rawUrl)) {
    const postsResult = await extractYouTubeChannelPostsTab(channelTarget.canonicalUrl).catch(
      () => null
    );
    if (postsResult) return postsResult;
  }

  const res = await fetchWithTimeout(channelTarget.canonicalUrl, {
    timeoutMs: 8_500,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+410',
    },
  });

  if (!res.ok) {
    throw new Error(
      `YouTube channel returned HTTP ${res.status}. Make sure the channel URL is public and valid.`
    );
  }

  const html = await res.text();
  const parsed = parseYouTubeChannelData(html, channelTarget.id);
  if (!parsed) {
    throw new Error(
      'Could not extract channel logo or banner from this YouTube channel. Verify that the channel is public.'
    );
  }

  return parsed;
}

// ============================================================================
// 2. YOUTUBE COMMUNITY POSTS / PHOTOS EXTRACTOR
// ============================================================================
function collectBackstagePostRenderers(node: any, out: any[] = []): any[] {
  if (!node || typeof node !== 'object') return out;
  if (node.backstagePostRenderer && typeof node.backstagePostRenderer === 'object') {
    out.push(node.backstagePostRenderer);
  }
  if (Array.isArray(node)) {
    for (const item of node) collectBackstagePostRenderers(item, out);
  } else {
    for (const key of Object.keys(node)) {
      if (key !== 'backstagePostRenderer') {
        collectBackstagePostRenderers(node[key], out);
      }
    }
  }
  return out;
}

function extractImagesFromPostRenderer(post: any): Array<{ hdUrl: string; thumbUrl: string }> {
  const results: Array<{ hdUrl: string; thumbUrl: string }> = [];
  const seenBase = new Set<string>();

  const addThumbnails = (thumbnails: any[] | undefined) => {
    if (!Array.isArray(thumbnails) || thumbnails.length === 0) return;
    const raw = pickLargestSourceUrl(thumbnails);
    if (!raw) return;
    const base = raw.split('=')[0];
    if (seenBase.has(base)) return;
    seenBase.add(base);
    const hdUrl = upgradeYouTubePostPhotoUrl(raw, '=s0') || raw;
    const thumbUrl = upgradeYouTubePostPhotoUrl(raw, '=s1080') || hdUrl;
    results.push({ hdUrl, thumbUrl });
  };

  const attachment = post?.backstageAttachment;
  if (attachment) {
    if (attachment.backstageImageRenderer?.image?.thumbnails) {
      addThumbnails(attachment.backstageImageRenderer.image.thumbnails);
    }
    if (Array.isArray(attachment.postMultiImageRenderer?.images)) {
      for (const imgEntry of attachment.postMultiImageRenderer.images) {
        addThumbnails(imgEntry?.backstageImageRenderer?.image?.thumbnails);
      }
    }
    if (Array.isArray(attachment.pollRenderer?.choices)) {
      for (const choice of attachment.pollRenderer.choices) {
        addThumbnails(choice?.image?.thumbnails);
      }
    }
  }

  return results;
}

export async function extractYouTubePost(postId: string): Promise<DownloadResult> {
  const postUrl = `https://www.youtube.com/post/${encodeURIComponent(postId)}`;
  const res = await fetchWithTimeout(postUrl, {
    timeoutMs: 8_500,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+410',
    },
  });

  if (!res.ok) {
    throw new Error(`YouTube post returned HTTP ${res.status}. Make sure the post is public.`);
  }

  const html = await res.text();
  const data = extractYouTubeInitialData(html);
  const posts = collectBackstagePostRenderers(data);
  const targetPost = posts.find((p) => p?.postId === postId) || posts[0];

  // Check if post embeds a YouTube video
  const embeddedVideoId = targetPost?.backstageAttachment?.videoRenderer?.videoId;
  if (embeddedVideoId && typeof embeddedVideoId === 'string' && embeddedVideoId.length === 11) {
    return extractYouTube(`https://www.youtube.com/watch?v=${embeddedVideoId}`);
  }

  const authorName =
    targetPost?.authorText?.runs?.[0]?.text ||
    targetPost?.authorText?.simpleText ||
    metaContent(html, 'og:title')?.replace(/\s*-\s*YouTube$/i, '') ||
    'YouTube Creator';

  const postText = Array.isArray(targetPost?.contentText?.runs)
    ? targetPost.contentText.runs.map((r: any) => r?.text || '').join('').trim()
    : metaContent(html, 'og:description') || '';

  const title = postText
    ? `${authorName}: ${postText.slice(0, 80)}`
    : `YouTube Post by ${authorName}`;

  let images = targetPost ? extractImagesFromPostRenderer(targetPost) : [];

  // Fallback regex scan if ytInitialData structure differed
  if (images.length === 0) {
    const rawMatches = [
      ...html.matchAll(
        /https:\/\/yt3\.(?:ggpht|googleusercontent)\.com\/[A-Za-z0-9_-]+=s\d+[^"'\\s<>]*fcrop64[^"'\\s<>]*/g
      ),
    ].map((m) => m[0]);
    const seen = new Set<string>();
    for (const m of rawMatches) {
      const base = m.split('=')[0];
      if (seen.has(base)) continue;
      seen.add(base);
      images.push({
        hdUrl: `${base}=s0`,
        thumbUrl: `${base}=s1080`,
      });
    }
  }

  if (images.length === 0) {
    // Fallback to author avatar or og:image if text-only post
    const ogImg = metaContent(html, 'og:image');
    if (ogImg && ogImg.startsWith('http')) {
      const hdOg = upgradeYouTubePostPhotoUrl(ogImg, '=s0') || ogImg;
      images = [{ hdUrl: hdOg, thumbUrl: hdOg }];
    }
  }

  if (images.length === 0) {
    throw new Error('Could not find any downloadable photos or videos in this YouTube post.');
  }

  if (images.length === 1) {
    const img = images[0];
    const base = img.hdUrl.split('=')[0];
    return {
      success: true,
      source: 'youtube',
      title,
      author: authorName,
      description: postText,
      thumbnail: img.thumbUrl,
      mediaType: 'image',
      url: img.hdUrl,
      qualities: [
        { label: 'Original Ultra HD Photo (JPG)', url: `${base}=s0`, ext: 'jpg' },
        { label: '2048p Full HD Photo (JPG)', url: `${base}=s2048`, ext: 'jpg' },
        { label: '1080p HD Photo (JPG)', url: `${base}=s1080`, ext: 'jpg' },
      ],
    };
  }

  const media: NonNullable<DownloadResult['media']> = images.map((img, idx) => {
    const base = img.hdUrl.split('=')[0];
    return {
      url: `${base}=s0`,
      type: 'image',
      title: `${authorName} Post Photo #${idx + 1}`,
      thumbnail: img.thumbUrl,
      qualities: [
        { label: 'Original Ultra HD Photo (JPG)', url: `${base}=s0`, ext: 'jpg' },
        { label: '2048p Full HD Photo (JPG)', url: `${base}=s2048`, ext: 'jpg' },
      ],
    };
  });

  return {
    success: true,
    source: 'youtube',
    title,
    author: authorName,
    description: postText,
    thumbnail: media[0].thumbnail,
    mediaType: 'carousel',
    url: media[0].url,
    qualities: media[0].qualities,
    media,
  };
}

async function extractYouTubeChannelPostsTab(canonicalChannelUrl: string): Promise<DownloadResult | null> {
  const postsTabUrl = `${canonicalChannelUrl.replace(/\/+$/, '')}/posts`;
  const res = await fetchWithTimeout(postsTabUrl, {
    timeoutMs: 8_500,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+410',
    },
  });
  if (!res.ok) return null;
  const html = await res.text();
  const data = extractYouTubeInitialData(html);
  const posts = collectBackstagePostRenderers(data);
  if (posts.length === 0) return null;

  const media: NonNullable<DownloadResult['media']> = [];
  let authorName = 'YouTube Creator';
  for (const post of posts.slice(0, 15)) {
    if (post?.authorText?.runs?.[0]?.text) {
      authorName = post.authorText.runs[0].text;
    }
    const postText = Array.isArray(post?.contentText?.runs)
      ? post.contentText.runs.map((r: any) => r?.text || '').join('').trim().slice(0, 60)
      : '';
    const imgs = extractImagesFromPostRenderer(post);
    for (let i = 0; i < imgs.length; i++) {
      const base = imgs[i].hdUrl.split('=')[0];
      media.push({
        url: `${base}=s0`,
        type: 'image',
        title: postText || `${authorName} Community Photo #${media.length + 1}`,
        thumbnail: imgs[i].thumbUrl,
        qualities: [
          { label: 'Original Ultra HD Photo (JPG)', url: `${base}=s0`, ext: 'jpg' },
          { label: '2048p Full HD Photo (JPG)', url: `${base}=s2048`, ext: 'jpg' },
        ],
      });
    }
  }

  if (media.length === 0) return null;

  return {
    success: true,
    source: 'youtube',
    title: `${authorName} - Community Post Photos`,
    author: authorName,
    thumbnail: media[0].thumbnail,
    mediaType: media.length > 1 ? 'carousel' : 'image',
    url: media[0].url,
    qualities: media[0].qualities,
    media,
  };
}

// ============================================================================
// 3. YOUTUBE PLAYLIST EXTRACTOR
// ============================================================================
export async function extractYouTubePlaylist(listId: string): Promise<DownloadResult> {
  // 1. Primary: yt-dlp --flat-playlist (fast, accurate metadata + duration + downloadable MP4/MP3 links per item)
  const ytDlpPlaylist = await ytDlpGetPlaylist(listId, 11_000);
  if (ytDlpPlaylist && ytDlpPlaylist.entries.length > 0) {
    const media: NonNullable<DownloadResult['media']> = ytDlpPlaylist.entries.slice(0, 30).map((entry) => {
      const idEnc = encodeURIComponent(entry.videoId);
      const dur = entry.duration || 0;
      if (dur > 0) boundedSet(videoDurationCache, entry.videoId, dur, 300);
      return {
        id: entry.videoId,
        url: `/api/youtube-dl?videoId=${idEnc}&quality=360&type=video`,
        type: 'video',
        title: entry.title,
        thumbnail: entry.thumbnail,
        qualities: [
          {
            label: '1080p Full HD Video (MP4)',
            url: `/api/youtube-dl?videoId=${idEnc}&quality=1080&type=video`,
            ext: 'mp4',
            size: estimateYouTubeSize(dur, 1080, 'video'),
          },
          {
            label: '720p HD Video (MP4)',
            url: `/api/youtube-dl?videoId=${idEnc}&quality=720&type=video`,
            ext: 'mp4',
            size: estimateYouTubeSize(dur, 720, 'video'),
          },
          {
            label: '360p Video (MP4)',
            url: `/api/youtube-dl?videoId=${idEnc}&quality=360&type=video`,
            ext: 'mp4',
            size: estimateYouTubeSize(dur, 360, 'video'),
          },
          {
            label: 'MP3 Audio (128kbps)',
            url: `/api/youtube-dl?videoId=${idEnc}&quality=128&type=audio`,
            ext: 'mp3',
            size: estimateYouTubeSize(dur, 128, 'audio'),
            isAudio: true,
          },
        ],
      };
    });

    return {
      success: true,
      source: 'youtube',
      title: ytDlpPlaylist.title,
      author: ytDlpPlaylist.author,
      thumbnail: media[0].thumbnail,
      mediaType: 'carousel',
      url: media[0].url,
      qualities: media[0].qualities,
      media,
    };
  }

  // 2. Fallback: public playlist HTML scrape
  const playlistUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`;
  const res = await fetchWithTimeout(playlistUrl, {
    timeoutMs: 8_500,
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+410',
    },
  });
  if (!res.ok) {
    throw new Error(`YouTube playlist returned HTTP ${res.status}.`);
  }
  const html = await res.text();
  const data = extractYouTubeInitialData(html);
  const title =
    data?.metadata?.playlistMetadataRenderer?.title ||
    metaContent(html, 'og:title')?.replace(/\s*-\s*YouTube$/i, '') ||
    `YouTube Playlist (${listId})`;

  const tabs = data?.contents?.twoColumnBrowseResultsRenderer?.tabs || [];
  const sectionContents =
    tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
  const itemSection =
    sectionContents[0]?.itemSectionRenderer?.contents?.[0]?.playlistVideoListRenderer?.contents ||
    [];

  const media: NonNullable<DownloadResult['media']> = [];
  for (const entry of itemSection.slice(0, 25)) {
    const v = entry?.playlistVideoRenderer;
    if (!v?.videoId) continue;
    const vidTitle = v.title?.runs?.[0]?.text || v.title?.simpleText || `Video ${v.videoId}`;
    const thumb = `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;
    const idEnc = encodeURIComponent(v.videoId);
    media.push({
      id: v.videoId,
      url: `/api/youtube-dl?videoId=${idEnc}&quality=360&type=video`,
      type: 'video',
      title: vidTitle,
      thumbnail: thumb,
      qualities: [
        {
          label: '1080p Full HD Video (MP4)',
          url: `/api/youtube-dl?videoId=${idEnc}&quality=1080&type=video`,
          ext: 'mp4',
        },
        {
          label: '720p HD Video (MP4)',
          url: `/api/youtube-dl?videoId=${idEnc}&quality=720&type=video`,
          ext: 'mp4',
        },
        {
          label: 'MP3 Audio (128kbps)',
          url: `/api/youtube-dl?videoId=${idEnc}&quality=128&type=audio`,
          ext: 'mp3',
          isAudio: true,
        },
      ],
    });
  }

  if (media.length === 0) {
    throw new Error('Could not find public videos in this YouTube playlist.');
  }

  return {
    success: true,
    source: 'youtube',
    title,
    thumbnail: media[0].thumbnail,
    mediaType: 'carousel',
    url: media[0].url,
    qualities: media[0].qualities,
    media,
  };
}

// ============================================================================
// 4. DEDICATED FAST YOUTUBE VIDEO & SHORTS ENGINE
// ============================================================================
interface SavetubeVideoFormat {
  height?: number;
  width?: number;
  quality?: number;
  label?: string;
  url?: string | null;
}

interface SavetubeInfo {
  id: string;
  key: string;
  cdn: string;
  title?: string;
  duration?: number;
  thumbnail?: string;
  video_formats?: SavetubeVideoFormat[];
  expiresAt: number;
}

interface YtsFormatInfo {
  formatId: string;
  quality: string;
  height: number;
}

interface YtsVideoInfo {
  videoId: string;
  title?: string;
  author?: string;
  duration?: number;
  thumbnail?: string;
  formats: YtsFormatInfo[];
  audioFormatId?: string;
  expiresAt: number;
}

interface AndroidVrAdaptiveVideo {
  height: number;
  label: string;
  url: string;
  bytes: number;
  isH264: boolean;
}

interface AndroidVrMeta {
  title?: string;
  author?: string;
  duration?: number;
  description?: string;
  muxedUrl?: string;
  muxedBytes?: number;
  audioUrl?: string;
  audioBytes?: number;
  adaptiveVideos?: AndroidVrAdaptiveVideo[];
  formatSizes?: Record<string, number>;
  expiresAt: number;
}

const savetubeInfoCache = new Map<string, SavetubeInfo>();
const savetubeInfoInFlight = new Map<string, Promise<SavetubeInfo | null>>();
const savetubeStreamCache = new Map<string, { url: string; size?: string; expiresAt: number }>();
const savetubeInFlightStreams = new Map<string, Promise<string | null>>();
const ytsInfoCache = new Map<string, YtsVideoInfo>();
const ytsInfoInFlight = new Map<string, Promise<YtsVideoInfo | null>>();
const ytsStreamCache = new Map<string, { url: string; expiresAt: number }>();
const ytsStreamInFlight = new Map<string, Promise<string | null>>();
const androidVrMetaCache = new Map<string, AndroidVrMeta>();
const videoDurationCache = new Map<string, number>();

function boundedSet<K, V>(map: Map<K, V>, key: K, value: V, maxEntries = 200): void {
  if (map.size >= maxEntries && !map.has(key)) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

export function formatMediaSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) {
    const kb = Math.max(1, Math.round(bytes / 1024));
    return `${kb} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Estimates YouTube download size from duration and target quality/type when an exact
 * Content-Length header hasn't been probed yet. Returns a "~X.X MB" string.
 */
export function estimateYouTubeSize(
  durationSec: number,
  quality: string | number,
  type: 'video' | 'audio'
): string | undefined {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return undefined;
  const qNum = Number(String(quality).replace(/[^0-9]/g, '')) || (type === 'audio' ? 128 : 720);
  // Typical combined video+audio bitrates (in kbps) for YouTube H.264/AAC MP4 & MP3 streams
  let totalKbps = 128;
  if (type === 'audio') {
    totalKbps = Math.min(Math.max(qNum, 64), 320);
  } else if (qNum >= 2160) {
    totalKbps = 12000;
  } else if (qNum >= 1440) {
    totalKbps = 6500;
  } else if (qNum >= 1080) {
    totalKbps = 2800;
  } else if (qNum >= 720) {
    totalKbps = 1400;
  } else if (qNum >= 480) {
    totalKbps = 700;
  } else {
    totalKbps = 420;
  }
  const estimatedBytes = (durationSec * totalKbps * 1000) / 8;
  const formatted = formatMediaSize(estimatedBytes);
  return formatted ? `~${formatted}` : undefined;
}

export function getCachedYouTubeStreamSizeInfo(
  videoId: string,
  quality: string,
  type: 'video' | 'audio'
): { exactBytes?: number; streamUrl?: string; duration?: number } {
  const now = Date.now();
  const ytDlp = getCachedYtDlpInfo(videoId);
  const qNum = Number(String(quality).replace(/[^0-9]/g, '')) || (type === 'audio' ? 128 : 720);

  if (ytDlp) {
    if (type === 'audio' && ytDlp.audioSizeBytes && ytDlp.audioSizeBytes > 0) {
      const scaled = qNum >= 256 ? Math.round(ytDlp.audioSizeBytes * (qNum / 128)) : ytDlp.audioSizeBytes;
      return { exactBytes: scaled, duration: ytDlp.duration || undefined };
    }
    if (type === 'video') {
      const matched = ytDlp.videoFormats.find((f) => f.height === qNum);
      if (matched?.sizeBytes && matched.sizeBytes > 0) {
        return { exactBytes: matched.sizeBytes, duration: ytDlp.duration || undefined };
      }
    }
  }

  const vrCached = androidVrMetaCache.get(videoId);
  if (vrCached && vrCached.expiresAt > now) {
    const vrExact =
      type === 'audio'
        ? vrCached.audioBytes && vrCached.audioBytes > 0
          ? qNum >= 256
            ? Math.round(vrCached.audioBytes * (qNum / 128))
            : vrCached.audioBytes
          : undefined
        : vrCached.formatSizes?.[`video:${qNum}`];
    if (vrExact && vrExact > 0) {
      return { exactBytes: vrExact, duration: vrCached.duration || undefined };
    }
  }

  const duration =
    ytDlp?.duration ||
    videoDurationCache.get(videoId) ||
    ytsInfoCache.get(videoId)?.duration ||
    vrCached?.duration ||
    savetubeInfoCache.get(videoId)?.duration ||
    0;

  const stCached = savetubeStreamCache.get(`${videoId}:${type}:${quality}`);
  if (stCached && stCached.expiresAt > now) {
    return { streamUrl: stCached.url, duration: duration > 0 ? duration : undefined };
  }
  if (type === 'video' && quality === '360' && vrCached && vrCached.expiresAt > now && vrCached.muxedUrl) {
    return { streamUrl: vrCached.muxedUrl, duration: duration > 0 ? duration : undefined };
  }
  return { duration: duration > 0 ? duration : undefined };
}

interface VidsnapStreamEntry {
  mp4?: string;
  mp3?: string;
  title?: string;
  author?: string;
  thumbnail?: string;
  expiresAt: number;
}

const vidsnapStreamCache = new Map<string, VidsnapStreamEntry>();
const vidsnapInFlight = new Map<string, Promise<VidsnapStreamEntry | null>>();

function decodeSavetubeData(enc: string): any {
  const secretKey = 'C5D58EF67A7584E4A29F6C35BBC4EB12';
  const data = Buffer.from(enc, 'base64');
  const iv = data.subarray(0, 16);
  const content = data.subarray(16);
  const key = Buffer.from(secretKey, 'hex');
  const decipher = createDecipheriv('aes-128-cbc', key, iv);
  const decrypted = Buffer.concat([decipher.update(content), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

const FAST_SAVETUBE_CDNS = ['cdn403.savetube.vip', 'cdn401.savetube.vip', 'cdn405.savetube.vip', 'cdn400.savetube.vip'];

function getFastMuxedQuality(info?: SavetubeInfo | null): string {
  if (info && Array.isArray(info.video_formats) && info.video_formats.length > 0) {
    const preMuxed = info.video_formats.find(
      (vf) => Boolean(vf?.url) && Number(vf?.quality || vf?.height || 0) > 0
    );
    if (preMuxed) {
      return String(preMuxed.quality || preMuxed.height || '360');
    }
    const available = info.video_formats
      .map((vf) => Number(vf?.quality || vf?.height || 0))
      .filter((n) => n > 0);
    if (available.includes(360)) return '360';
    if (available.includes(480)) return '480';
    if (available.length > 0) return String(Math.min(...available));
  }
  return '360';
}

export async function fetchSavetubeInfo(
  videoId: string,
  timeoutMs = 5_000
): Promise<SavetubeInfo | null> {
  const cached = savetubeInfoCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  const inflight = savetubeInfoInFlight.get(videoId);
  if (inflight) {
    return inflight;
  }

  const task = (async (): Promise<SavetubeInfo | null> => {
    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;

    const tryInfoOnCdn = async (cdn: string, reqTimeoutMs: number): Promise<SavetubeInfo | null> => {
      try {
        const infoRes = await fetchWithTimeout(`https://${cdn}/v2/info`, {
          method: 'POST',
          timeoutMs: reqTimeoutMs,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': MOBILE_CHROME_UA,
            Referer: 'https://save-tube.com/',
            Origin: 'https://save-tube.com',
          },
          body: JSON.stringify({ url: canonicalUrl }),
        });
        if (!infoRes.ok) return null;
        const infoJson: any = await infoRes.json();
        if (!infoJson?.data) return null;

        const decoded = decodeSavetubeData(infoJson.data);
        if (!decoded?.key) return null;

        const dur = Number(decoded.duration || 0);
        if (dur > 0) {
          videoDurationCache.set(videoId, dur);
        }

        const vFormats = Array.isArray(decoded.video_formats) ? decoded.video_formats : [];
        return {
          id: videoId,
          key: decoded.key,
          cdn,
          title: decoded.title,
          duration: dur,
          thumbnail: decoded.thumbnail,
          video_formats: vFormats,
          expiresAt: Date.now() + 15 * 60 * 1000,
        };
      } catch {
        return null;
      }
    };

    // 1. Race direct low-latency SaveTube CDNs in parallel (~550-650ms, skips /api/random-cdn round-trip!)
    const fastEntry = await new Promise<SavetubeInfo | null>((resolve) => {
      let pending = FAST_SAVETUBE_CDNS.length;
      let settled = false;
      for (const cdn of FAST_SAVETUBE_CDNS) {
        tryInfoOnCdn(cdn, Math.min(timeoutMs, 4_200)).then((res) => {
          if (!settled && res && (res.video_formats?.length || 0) > 0) {
            settled = true;
            resolve(res);
          } else {
            pending -= 1;
            if (!settled && pending === 0) resolve(null);
          }
        });
      }
    });

    if (fastEntry) {
      savetubeInfoCache.set(videoId, fastEntry);
      return fastEntry;
    }

    // 2. Fallback to /api/random-cdn if direct nodes didn't return formats
    try {
      const cdnRes = await fetchWithTimeout('https://media.savetube.vip/api/random-cdn', {
        timeoutMs: 2_500,
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json',
        },
      });
      if (cdnRes.ok) {
        const cdnJson: any = await cdnRes.json();
        const cdn = cdnJson?.cdn;
        if (cdn && typeof cdn === 'string') {
          const fallback = await tryInfoOnCdn(cdn, timeoutMs);
          if (fallback) {
            savetubeInfoCache.set(videoId, fallback);
            return fallback;
          }
        }
      }
    } catch {}

    return null;
  })();

  savetubeInfoInFlight.set(videoId, task);
  task.finally(() => {
    if (savetubeInfoInFlight.get(videoId) === task) {
      savetubeInfoInFlight.delete(videoId);
    }
  });

  return task;
}

async function fetchYouTubeOEmbed(videoId: string): Promise<{
  title: string;
  author: string;
  thumbnail: string;
}> {
  const fallbackThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  try {
    const canonical = `https://www.youtube.com/watch?v=${videoId}`;
    const res = await fetchWithTimeout(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonical)}&format=json`,
      {
        timeoutMs: 3_500,
        headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      }
    );
    if (!res.ok) return { title: '', author: 'YouTube', thumbnail: fallbackThumb };
    const data: any = await res.json();
    return {
      title: data?.title || '',
      author: data?.author_name || 'YouTube',
      thumbnail: data?.thumbnail_url || fallbackThumb,
    };
  } catch {
    return { title: '', author: 'YouTube', thumbnail: fallbackThumb };
  }
}

const YTS_HEADERS = {
  'Content-Type': 'application/json',
  'User-Agent': BROWSER_UA,
  Referer: 'https://ytsdownloader.com/',
  Origin: 'https://ytsdownloader.com',
};

function pickBestYtsFormat(formats: YtsFormatInfo[], requestedQuality: string): string {
  if (!Array.isArray(formats) || formats.length === 0) {
    const qNum = Number(String(requestedQuality).replace(/[^0-9]/g, '')) || 360;
    return `${qNum}p`;
  }
  const targetH = Number(String(requestedQuality).replace(/[^0-9]/g, '')) || 720;
  const exact = formats.find((f) => f.height === targetH || f.formatId === `${targetH}p`);
  if (exact) return exact.formatId;

  const sortedDesc = [...formats].sort((a, b) => (b.height || 0) - (a.height || 0));
  const lowerOrEqual = sortedDesc.find((f) => (f.height || 0) <= targetH);
  if (lowerOrEqual) return lowerOrEqual.formatId;
  // Requested quality is lower than all available formats (e.g. 360p requested when 480p is lowest)
  return sortedDesc[sortedDesc.length - 1].formatId;
}

export async function fetchYtsDownloaderInfo(
  videoId: string,
  timeoutMs = 5_000
): Promise<YtsVideoInfo | null> {
  const cached = ytsInfoCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  const inflight = ytsInfoInFlight.get(videoId);
  if (inflight) {
    return Promise.race([
      inflight,
      new Promise<YtsVideoInfo | null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
  }

  const task = (async (): Promise<YtsVideoInfo | null> => {
    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
    try {
      const res = await fetchWithTimeout('https://ytsdownloader.com/api/resolve', {
        method: 'POST',
        timeoutMs: Math.max(timeoutMs, 6_000),
        headers: YTS_HEADERS,
        body: JSON.stringify({ url: canonicalUrl }),
      });
      if (!res.ok) return null;
      const data: any = await res.json();
      if (!data || data.error) return null;

      const rawFormats = Array.isArray(data.formats) ? data.formats : [];
      const formats: YtsFormatInfo[] = rawFormats
        .filter((f: any) => f && typeof f.formatId === 'string' && f.formatId.length > 0)
        .map((f: any) => ({
          formatId: String(f.formatId),
          quality: String(f.quality || f.formatId),
          height: Number(f.height || String(f.formatId).replace(/[^0-9]/g, '') || 0),
        }));

      const dur = Number(data.durationSeconds || 0);
      if (dur > 0) {
        boundedSet(videoDurationCache, videoId, dur, 300);
      }

      const info: YtsVideoInfo = {
        videoId,
        title: typeof data.title === 'string' ? data.title : undefined,
        author: typeof data.channel === 'string' ? data.channel : undefined,
        duration: dur > 0 ? dur : undefined,
        thumbnail: typeof data.thumbnail === 'string' ? data.thumbnail : undefined,
        formats,
        expiresAt: Date.now() + 15 * 60 * 1000,
      };
      boundedSet(ytsInfoCache, videoId, info, 200);
      return info;
    } catch {
      return null;
    }
  })();

  ytsInfoInFlight.set(videoId, task);
  task.finally(() => {
    if (ytsInfoInFlight.get(videoId) === task) {
      ytsInfoInFlight.delete(videoId);
    }
  });

  return Promise.race([
    task,
    new Promise<YtsVideoInfo | null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

export async function resolveYouTubeYtsStream(
  videoId: string,
  quality: string | number,
  type: 'video' | 'audio',
  timeoutMs = 15_000
): Promise<string | null> {
  const qStr = String(quality);
  const cacheKey = `${videoId}:${type}:${qStr}`;
  const cached = ytsStreamCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  const existing = ytsStreamInFlight.get(cacheKey);
  if (existing) {
    return Promise.race([
      existing,
      new Promise<string | null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
  }

  const task = (async (): Promise<string | null> => {
    const deadline = Date.now() + timeoutMs;
    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;

    const pollJobIfNeeded = async (initial: any): Promise<any> => {
      let current = initial;
      while (
        current &&
        current.job &&
        current.status !== 'ready' &&
        current.status !== 'failed' &&
        Date.now() < deadline - 1_500
      ) {
        await new Promise((r) => setTimeout(r, 1_500));
        const pollRes = await fetchWithTimeout(
          `https://ytsdownloader.com/api/prepare?job=${encodeURIComponent(String(current.job))}`,
          {
            method: 'GET',
            timeoutMs: 6_000,
            headers: {
              'User-Agent': BROWSER_UA,
              Referer: 'https://ytsdownloader.com/',
            },
          }
        );
        if (pollRes.status === 429) continue;
        if (!pollRes.ok) break;
        current = await pollRes.json();
      }
      return current;
    };

    try {
      if (type === 'audio') {
        const resolveRes = await fetchWithTimeout('https://ytsdownloader.com/api/resolve', {
          method: 'POST',
          timeoutMs: Math.min(8_000, Math.max(3_000, deadline - Date.now())),
          headers: YTS_HEADERS,
          body: JSON.stringify({ url: canonicalUrl, media: 'audio' }),
        });
        if (!resolveRes.ok) return null;
        const audioInfo: any = await resolveRes.json();
        const formatId = String(audioInfo?.source?.formatId || 'mp3');
        const dur = Number(audioInfo?.durationSeconds || 0);
        if (dur > 0) boundedSet(videoDurationCache, videoId, dur, 300);

        const prepRes = await fetchWithTimeout('https://ytsdownloader.com/api/prepare', {
          method: 'POST',
          timeoutMs: Math.min(10_000, Math.max(3_000, deadline - Date.now())),
          headers: YTS_HEADERS,
          body: JSON.stringify({
            videoId,
            formatId,
            media: 'audio',
            title: audioInfo?.title || `YouTube Audio (${videoId})`,
            artist: audioInfo?.channel || 'YouTube',
          }),
        });
        if (!prepRes.ok) return null;
        const prep = await pollJobIfNeeded(await prepRes.json());
        if (!prep || prep.status !== 'ready') return null;

        let resolvedUrl: string | null = null;
        if (typeof prep.url === 'string' && prep.url.length > 0) {
          resolvedUrl = prep.url.startsWith('http')
            ? prep.url
            : `https://ytsdownloader.com${prep.url.startsWith('/') ? '' : '/'}${prep.url}`;
        } else if (typeof prep.token === 'string' && prep.token.length > 0) {
          const bitrate = ['128', '192', '256', '320'].includes(qStr) ? qStr : '128';
          resolvedUrl = `https://ytsdownloader.com/api/mp3?token=${encodeURIComponent(prep.token)}&bitrate=${bitrate}`;
        }

        if (resolvedUrl && isDirectAttachmentCdnUrl(resolvedUrl)) {
          boundedSet(ytsStreamCache, cacheKey, { url: resolvedUrl, expiresAt: Date.now() + 18 * 60 * 1000 }, 200);
          return resolvedUrl;
        }
        return null;
      }

      // Video path: resolve available formats first so we always request a format supported for this video
      const info = await fetchYtsDownloaderInfo(videoId, Math.min(8_500, Math.max(3_500, deadline - Date.now())));
      const chosenFormat = pickBestYtsFormat(info?.formats || [], qStr);
      const chosenCacheKey = `${videoId}:video:${chosenFormat.replace(/[^0-9]/g, '') || qStr}`;
      const existingChosen = ytsStreamCache.get(chosenCacheKey);
      if (existingChosen && existingChosen.expiresAt > Date.now()) {
        boundedSet(ytsStreamCache, cacheKey, existingChosen, 200);
        return existingChosen.url;
      }

      const prepRes = await fetchWithTimeout('https://ytsdownloader.com/api/prepare', {
        method: 'POST',
        timeoutMs: Math.min(10_000, Math.max(3_000, deadline - Date.now())),
        headers: YTS_HEADERS,
        body: JSON.stringify({ videoId, formatId: chosenFormat }),
      });
      if (!prepRes.ok) return null;
      const prep = await pollJobIfNeeded(await prepRes.json());
      if (!prep || prep.status !== 'ready') return null;

      const rawDl = typeof prep.downloadUrl === 'string' ? prep.downloadUrl : prep.url;
      if (typeof rawDl !== 'string' || !rawDl) return null;
      const resolvedUrl = rawDl.startsWith('http')
        ? rawDl
        : `https://ytsdownloader.com${rawDl.startsWith('/') ? '' : '/'}${rawDl}`;

      if (!isDirectAttachmentCdnUrl(resolvedUrl)) return null;

      const entry = { url: resolvedUrl, expiresAt: Date.now() + 18 * 60 * 1000 };
      boundedSet(ytsStreamCache, cacheKey, entry, 200);
      boundedSet(ytsStreamCache, chosenCacheKey, entry, 200);
      return resolvedUrl;
    } catch {
      return null;
    }
  })();

  ytsStreamInFlight.set(cacheKey, task);
  task.finally(() => {
    if (ytsStreamInFlight.get(cacheKey) === task) {
      ytsStreamInFlight.delete(cacheKey);
    }
  });

  return Promise.race([
    task,
    new Promise<string | null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

async function fetchYouTubeFastMetadata(videoId: string): Promise<AndroidVrMeta | null> {
  const cached = androidVrMetaCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  const tryClient = async (client: Record<string, any>, ua: string): Promise<any | null> => {
    try {
      const res = await fetchWithTimeout(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        {
          method: 'POST',
          timeoutMs: 3_000,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': ua,
          },
          body: JSON.stringify({ videoId, context: { client } }),
        }
      );
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  };

  const vrData = await tryClient(
    {
      clientName: 'ANDROID_VR',
      clientVersion: '1.60.19',
      androidSdkVersion: 32,
      osName: 'Android',
      osVersion: '12',
      hl: 'en',
      gl: 'US',
    },
    'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12; en_US; Quest 3; Build/SQ3A.220605.009.A1; Cronet/132.0.6808.3)'
  );

  let data = vrData;
  if (!data?.videoDetails) {
    // Fallback to ANDROID_TESTSUITE which returns videoDetails + exact duration even when ANDROID_VR gets LOGIN_REQUIRED
    data = await tryClient(
      {
        clientName: 'ANDROID_TESTSUITE',
        clientVersion: '1.9',
        androidSdkVersion: 30,
        hl: 'en',
        gl: 'US',
      },
      'com.google.android.youtube/1.9 (Linux; U; Android 11) gzip'
    );
  }

  const vd = data?.videoDetails;
  if (!vd) return null;

  const dur = Number(vd.lengthSeconds || 0);
  if (dur > 0) {
    boundedSet(videoDurationCache, videoId, dur, 300);
  }

  let muxedUrl: string | undefined;
  let muxedBytes: number | undefined;
  let audioUrl: string | undefined;
  let audioBytes = 0;
  const adaptiveVideos: AndroidVrAdaptiveVideo[] = [];
  const formatSizes: Record<string, number> = {};

  if (data?.playabilityStatus?.status === 'OK') {
    const formats = Array.isArray(data?.streamingData?.formats) ? data.streamingData.formats : [];
    const adaptive = Array.isArray(data?.streamingData?.adaptiveFormats) ? data.streamingData.adaptiveFormats : [];

    const progressive = formats.find(
      (f: any) => f?.url && typeof f.url === 'string' && String(f.mimeType || '').includes('video/mp4')
    );
    if (progressive?.url) {
      muxedUrl = progressive.url;
      const pBytes = Number(progressive.contentLength || 0);
      if (pBytes > 0) muxedBytes = pBytes;
    }

    // Prefer highest-bitrate M4A (itag 140, ~128kbps AAC) for universal MP4 & MP3 compatibility
    const m4aCandidates = adaptive
      .filter((a: any) => a?.url && typeof a.url === 'string' && String(a?.mimeType || '').startsWith('audio/mp4'))
      .sort((a: any, b: any) => Number(b?.bitrate || 0) - Number(a?.bitrate || 0));
    const bestM4a = m4aCandidates[0];
    if (bestM4a?.url) {
      audioUrl = bestM4a.url;
      audioBytes = Number(bestM4a.contentLength || 0);
      if (audioBytes > 0) {
        formatSizes['audio:128'] = audioBytes;
      }
    }

    const labelForHeight = (h: number): string => {
      if (h >= 2160) return '4K Ultra HD Video (MP4)';
      if (h >= 1440) return '2K QHD Video (MP4)';
      if (h >= 1080) return '1080p Full HD Video (MP4)';
      if (h >= 720) return '720p HD Video (MP4)';
      if (h >= 480) return '480p SD Video (MP4)';
      return `${h}p Video (MP4)`;
    };

    for (const targetH of [2160, 1440, 1080, 720, 480, 360]) {
      const mp4Candidates = adaptive.filter(
        (a: any) =>
          a?.url &&
          typeof a.url === 'string' &&
          String(a?.mimeType || '').startsWith('video/mp4') &&
          Number(a?.height || 0) === targetH
      );
      if (mp4Candidates.length === 0) continue;
      // Prefer H.264 (avc1) for universal device playback, else fall back to AV1/MP4 (2K/4K)
      const h264 = mp4Candidates.find((a: any) => String(a?.mimeType || '').includes('avc1'));
      const chosen = h264 || mp4Candidates[0];
      const vBytes = Number(chosen.contentLength || 0);
      const totalBytes = vBytes > 0 ? vBytes + audioBytes : 0;
      if (totalBytes > 0) {
        formatSizes[`video:${targetH}`] = totalBytes;
      }
      adaptiveVideos.push({
        height: targetH,
        label: labelForHeight(targetH),
        url: chosen.url,
        bytes: vBytes,
        isH264: Boolean(h264),
      });
    }
  }

  const meta: AndroidVrMeta = {
    title: vd.title,
    author: vd.author,
    duration: dur > 0 ? dur : undefined,
    description: typeof vd.shortDescription === 'string' ? vd.shortDescription.slice(0, 240) : undefined,
    muxedUrl,
    muxedBytes,
    audioUrl,
    audioBytes: audioBytes > 0 ? audioBytes : undefined,
    adaptiveVideos: adaptiveVideos.length > 0 ? adaptiveVideos : undefined,
    formatSizes: Object.keys(formatSizes).length > 0 ? formatSizes : undefined,
    expiresAt: Date.now() + 25 * 60 * 1000,
  };
  boundedSet(androidVrMetaCache, videoId, meta, 200);
  return meta;
}

function unwrapVidsnapUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  if (rawUrl.includes('vidsnap.app') && !rawUrl.includes('/proxy')) {
    try {
      const parsed = new URL(rawUrl);
      const inner =
        parsed.searchParams.get('url') ||
        parsed.searchParams.get('link') ||
        parsed.searchParams.get('stream');
      if (inner && (inner.startsWith('http://') || inner.startsWith('https://'))) {
        return inner;
      }
    } catch {}
  }
  return rawUrl;
}

export function isDirectAttachmentCdnUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host.endsWith('.savetube.vip') ||
      host === 'savetube.vip' ||
      host.endsWith('.savetube.me') ||
      host === 'savetube.me' ||
      host.endsWith('.savetube.su') ||
      host.endsWith('.savetube.cc')
    ) {
      return true;
    }
    if (
      (host === 'ytsdownloader.com' || host === 'www.ytsdownloader.com') &&
      (u.pathname === '/api/download' || u.pathname === '/api/mp3')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function validateStreamUrl(rawUrl: string | null | undefined, timeoutMs = 3_000): Promise<string | null> {
  const unwrapped = unwrapVidsnapUrl(rawUrl);
  if (!unwrapped || typeof unwrapped !== 'string' || !unwrapped.startsWith('http')) return null;

  // Direct attachment CDN URLs (SaveTube Cloudflare CDN & ytsdownloader.com signed download/mp3 tokens)
  // are freshly generated attachment endpoints. Accept immediately without a redundant server probe
  // (ytsdownloader dynamically streams with chunked encoding and can take >2s for headers on long videos).
  if (
    isDirectAttachmentCdnUrl(unwrapped) &&
    (/\.(mp4|mp3)(\?|$)/i.test(unwrapped) ||
      unwrapped.includes('ytsdownloader.com/api/download') ||
      unwrapped.includes('ytsdownloader.com/api/mp3'))
  ) {
    return unwrapped;
  }

  try {
    const isGVideo = unwrapped.includes('googlevideo.com') || unwrapped.includes('youtube.com');
    const isVidsnap = unwrapped.includes('vidsnap.app');
    const referer = isGVideo
      ? 'https://www.youtube.com/'
      : isVidsnap
      ? 'https://vidsnap.app/'
      : 'https://savetube.vip/';

    const { response: testFetch } = await safeFetch(unwrapped, {
      method: 'GET',
      timeoutMs,
      maxRedirects: 5,
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: referer,
        Range: 'bytes=0-1023',
      },
    });

    const ct = (testFetch.headers.get('content-type') || '').toLowerCase();
    await testFetch.body?.cancel().catch(() => {});

    if (
      ct.includes('text/html') ||
      ct.includes('application/json') ||
      ct.includes('text/plain') ||
      ct.includes('application/xhtml')
    ) {
      return null;
    }

    if (testFetch.ok || testFetch.status === 206) {
      return unwrapped;
    }
  } catch {
    return null;
  }
  return null;
}

function isAudioOnlyStreamUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const decoded = decodeURIComponent(rawUrl).toLowerCase();
    if (decoded.includes('mime=audio')) return true;
    if (/[?&]itag=(?:139|140|141|249|250|251)\b/.test(decoded)) return true;
  } catch {}
  return false;
}

/**
 * Resolves progressive MP4 & MP3 fallback streams via btch-downloader / ab-downloader.
 * Strictly filters out audio-only streams disguised as .mp4 and probes Vidsnap proxy responsiveness.
 */
export async function resolveYouTubeVidsnapStreams(
  videoId: string,
  timeoutMs = 6_500
): Promise<VidsnapStreamEntry | null> {
  const cached = vidsnapStreamCache.get(videoId);
  if (cached && cached.expiresAt > Date.now() && (cached.mp4 || cached.mp3)) {
    return cached;
  }

  const existing = vidsnapInFlight.get(videoId);
  if (existing) {
    return Promise.race([
      existing,
      new Promise<VidsnapStreamEntry | null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
  }

  const task = (async (): Promise<VidsnapStreamEntry | null> => {
    const primaryUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const shortUrl = `https://youtu.be/${videoId}`;
    let rawMp4: string | undefined;
    let rawMp3: string | undefined;
    let title: string | undefined;
    let author: string | undefined;
    let thumbnail: string | undefined;

    const tryProvider = async (
      modName: 'btch-downloader' | 'ab-downloader',
      targetUrl: string
    ): Promise<{ mp4?: string; mp3?: string; title?: string; author?: string; thumbnail?: string } | null> => {
      try {
        const mod: any = await import(modName);
        const fn = mod?.youtube || mod?.default?.youtube;
        if (typeof fn !== 'function') return null;
        const res = await Promise.race([
          fn(targetUrl),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 3_800)),
        ]);
        if (res && (res.mp4 || res.mp3)) return res;
      } catch {}
      return null;
    };

    const providerPromises = [
      tryProvider('btch-downloader', primaryUrl),
      tryProvider('ab-downloader', primaryUrl),
      tryProvider('btch-downloader', shortUrl),
    ];

    // Resolve as soon as the first provider returns a non-audio MP4 stream
    await new Promise<void>((resolve) => {
      let pending = providerPromises.length;
      let done = false;
      for (const p of providerPromises) {
        p.then((r) => {
          if (r) {
            if (!title && r.title) title = r.title;
            if (!author && r.author) author = r.author;
            if (!thumbnail && r.thumbnail) thumbnail = r.thumbnail;
            if (r.mp4 && !isAudioOnlyStreamUrl(r.mp4) && !rawMp4) {
              rawMp4 = r.mp4;
            } else if (r.mp4 && isAudioOnlyStreamUrl(r.mp4) && !rawMp3) {
              rawMp3 = r.mp4;
            }
            if (r.mp3 && !rawMp3) {
              rawMp3 = r.mp3;
            }
            if (rawMp4 && !done) {
              done = true;
              resolve();
              return;
            }
          }
          pending -= 1;
          if (!done && pending === 0) resolve();
        });
      }
    });

    if (!rawMp4 && !rawMp3) return null;

    // Extract duration from inner googlevideo.com URL if present
    for (const sUrl of [rawMp4, rawMp3]) {
      if (sUrl) {
        try {
          const durMatch = decodeURIComponent(sUrl).match(/[?&]dur=([0-9.]+)/);
          if (durMatch && durMatch[1]) {
            const parsedDur = Math.round(Number(durMatch[1]));
            if (parsedDur > 0 && !videoDurationCache.has(videoId)) {
              videoDurationCache.set(videoId, parsedDur);
            }
          }
        } catch {}
      }
    }

    const [validMp4, validMp3] = await Promise.all([
      rawMp4 ? validateStreamUrl(rawMp4, 2_200) : Promise.resolve(null),
      rawMp3 ? validateStreamUrl(rawMp3, 2_200) : Promise.resolve(null),
    ]);

    if (!validMp4 && !validMp3) return null;

    const entry: VidsnapStreamEntry = {
      mp4: validMp4 || undefined,
      mp3: validMp3 || undefined,
      title,
      author,
      thumbnail,
      expiresAt: Date.now() + 25 * 60 * 1000,
    };
    vidsnapStreamCache.set(videoId, entry);
    return entry;
  })();

  vidsnapInFlight.set(videoId, task);
  task.finally(() => {
    if (vidsnapInFlight.get(videoId) === task) {
      vidsnapInFlight.delete(videoId);
    }
  });

  return Promise.race([
    task,
    new Promise<VidsnapStreamEntry | null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

async function raceFirstNonNull(promises: Promise<string | null>[]): Promise<string | null> {
  return new Promise((resolve) => {
    let pending = promises.length;
    if (pending === 0) return resolve(null);
    let settled = false;
    for (const p of promises) {
      p.then((val) => {
        if (!settled && val) {
          settled = true;
          resolve(val);
        } else {
          pending -= 1;
          if (!settled && pending === 0) {
            resolve(null);
          }
        }
      }).catch(() => {
        pending -= 1;
        if (!settled && pending === 0) {
          resolve(null);
        }
      });
    }
  });
}

export async function resolveYouTubeSaveTubeStream(
  videoId: string,
  quality: string | number,
  type: 'video' | 'audio',
  timeoutMs = 25_000
): Promise<string | null> {
  const qStr = String(quality);
  const cacheKey = `${videoId}:${type}:${qStr}`;
  const cached = savetubeStreamCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  const existingInFlight = savetubeInFlightStreams.get(cacheKey);
  if (existingInFlight) {
    return Promise.race([
      existingInFlight,
      new Promise<string | null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
  }

  const task = (async (): Promise<string | null> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (attempt > 0) {
          savetubeInfoCache.delete(videoId);
        }
        const info = await fetchSavetubeInfo(videoId);
        if (!info) continue;

        let effectiveQ = qStr;
        if (type === 'video' && Array.isArray(info.video_formats) && info.video_formats.length > 0) {
          const fastMuxedQ = getFastMuxedQuality(info);
          const duration = info.duration || videoDurationCache.get(videoId) || 0;

          // For very long videos (>15 min), unmuxed 720p/1080p takes 25-45s on SaveTube's ffmpeg worker,
          // whereas the pre-muxed quality (fastMuxedQ, e.g. 360p) resolves on Cloudflare CDN in ~600ms!
          if (duration > 900 && Number(qStr) > Number(fastMuxedQ)) {
            effectiveQ = fastMuxedQ;
          } else {
            const availableQualities = info.video_formats
              .map((vf) => Number(vf.quality || vf.height || 0))
              .filter((n) => n > 0);
            if (availableQualities.length > 0 && !availableQualities.includes(Number(qStr))) {
              // If exact quality (e.g. 360p on a 480p-muxed Short) isn't in video_formats, prefer fastMuxedQ
              if (Number(qStr) <= 480) {
                effectiveQ = fastMuxedQ;
              } else {
                const lowerOrEqual = availableQualities.filter((q) => q <= Number(qStr));
                effectiveQ =
                  lowerOrEqual.length > 0
                    ? String(Math.max(...lowerOrEqual))
                    : String(Math.max(...availableQualities));
              }
            }
          }
        }

        const effectiveCache = savetubeStreamCache.get(`${videoId}:${type}:${effectiveQ}`);
        if (effectiveCache && effectiveCache.expiresAt > Date.now()) {
          savetubeStreamCache.set(cacheKey, effectiveCache);
          return effectiveCache.url;
        }

        const dlRes = await fetchWithTimeout(`https://${info.cdn}/download`, {
          method: 'POST',
          timeoutMs: Math.max(timeoutMs, 18_000),
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': MOBILE_CHROME_UA,
            Referer: 'https://save-tube.com/',
            Origin: 'https://save-tube.com',
          },
          body: JSON.stringify({
            id: videoId,
            downloadType: type,
            quality: effectiveQ,
            key: info.key,
          }),
        });
        if (!dlRes.ok) continue;
        const dlJson: any = await dlRes.json();
        const downloadUrl = dlJson?.data?.downloadUrl;
        if (typeof downloadUrl === 'string' && downloadUrl.startsWith('http')) {
          const isValid = await validateStreamUrl(downloadUrl);
          if (isValid) {
            const entry = {
              url: isValid,
              expiresAt: Date.now() + 25 * 60 * 1000,
            };
            savetubeStreamCache.set(cacheKey, entry);
            if (effectiveQ !== qStr) {
              savetubeStreamCache.set(`${videoId}:${type}:${effectiveQ}`, entry);
            }
            return isValid;
          }
        }
        // If SaveTube says "This video is busy right now", do not retry SaveTube immediately
        if (typeof dlJson?.message === 'string' && dlJson.message.toLowerCase().includes('busy')) {
          break;
        }
      } catch {
        continue;
      }
    }
    return null;
  })();

  savetubeInFlightStreams.set(cacheKey, task);
  task.finally(() => {
    if (savetubeInFlightStreams.get(cacheKey) === task) {
      savetubeInFlightStreams.delete(cacheKey);
    }
  });

  return Promise.race([
    task,
    new Promise<string | null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

export async function resolveYouTubeVideoStream(
  videoId: string,
  quality: string | number = '720',
  type: 'video' | 'audio' = 'video',
  timeoutMs = 32_000,
  inline = false
): Promise<string | null> {
  const qStr = String(quality);
  const targetQualities =
    type === 'video'
      ? Array.from(new Set([qStr, '360', '480', '720', '1080']))
      : Array.from(new Set([qStr, '128']));

  // 0. Check in-memory caches for exact quality hit (<1ms)
  const exactYts = ytsStreamCache.get(`${videoId}:${type}:${qStr}`);
  if (exactYts && exactYts.expiresAt > Date.now()) {
    return exactYts.url;
  }
  const exactSt = savetubeStreamCache.get(`${videoId}:${type}:${qStr}`);
  if (exactSt && exactSt.expiresAt > Date.now()) {
    return exactSt.url;
  }

  const vrCached = androidVrMetaCache.get(videoId);
  const hasValidVrMuxed = Boolean(vrCached && vrCached.expiresAt > Date.now() && vrCached.muxedUrl);

  // 1. INSTANT INLINE PREVIEW FAST-PATH:
  // For the <video> preview player in the card (inline=true), prefer yt-dlp's extracted progressive MP4,
  // then Range-capable direct ANDROID_VR muxed MP4, then fast ytsdownloader stream, then SaveTube / Vidsnap.
  if (inline && type === 'video') {
    const ytDlpCached = getCachedYtDlpInfo(videoId);
    if (ytDlpCached?.previewUrl) {
      const validatedYtDlp = await validateStreamUrl(ytDlpCached.previewUrl, 2_500);
      if (validatedYtDlp) return validatedYtDlp;
    }

    if (hasValidVrMuxed && vrCached?.muxedUrl) {
      const validatedVr = await validateStreamUrl(vrCached.muxedUrl, 2_500);
      if (validatedVr) return validatedVr;
    }

    for (const qCandidate of ['360', '480', '720', '1080']) {
      const anyYts = ytsStreamCache.get(`${videoId}:video:${qCandidate}`);
      if (anyYts && anyYts.expiresAt > Date.now()) {
        return anyYts.url;
      }
      const anySt = savetubeStreamCache.get(`${videoId}:video:${qCandidate}`);
      if (anySt && anySt.expiresAt > Date.now()) {
        return anySt.url;
      }
    }

    const ytsInline = await resolveYouTubeYtsStream(videoId, '360', 'video', 8_000);
    if (ytsInline) return ytsInline;

    const cachedInfo = savetubeInfoCache.get(videoId);
    const fastMuxedQ = getFastMuxedQuality(cachedInfo);
    const fastSaveTubeInline = await resolveYouTubeSaveTubeStream(videoId, fastMuxedQ, 'video', 4_500);
    if (fastSaveTubeInline) return fastSaveTubeInline;

    const cachedVs = vidsnapStreamCache.get(videoId);
    if (cachedVs && cachedVs.expiresAt > Date.now() && cachedVs.mp4) {
      return cachedVs.mp4;
    }
    const vsInline = await resolveYouTubeVidsnapStreams(videoId, 5_000);
    if (vsInline?.mp4) return vsInline.mp4;
    return null;
  }

  // 2. PRIMARY FAST RESOLVER: ytsdownloader.com direct API (~500-1200ms, supports 1080p/720p/480p/360p & MP3)
  try {
    const primaryYts = await resolveYouTubeYtsStream(
      videoId,
      qStr,
      type,
      Math.min(timeoutMs, 14_000)
    );
    if (primaryYts) return primaryYts;
  } catch {}

  // 3. Direct ANDROID_VR muxed fallback for standard 360p video (instant when YouTube allows datacenter IP)
  if (type === 'video' && (qStr === '360' || Number(qStr) <= 480)) {
    const meta = hasValidVrMuxed ? vrCached : await fetchYouTubeFastMetadata(videoId);
    if (meta?.muxedUrl) {
      const validatedVr = await validateStreamUrl(meta.muxedUrl, 2_500);
      if (validatedVr) return validatedVr;
    }
  }

  // 4. Secondary fallback: SaveTube CDN (fast timeout so an upstream SaveTube outage never hangs downloads)
  try {
    const primarySt = await resolveYouTubeSaveTubeStream(videoId, qStr, type, 5_000);
    if (primarySt) return primarySt;
  } catch {}

  const cachedInfo = savetubeInfoCache.get(videoId);
  if (cachedInfo) {
    const fastMuxedQ = getFastMuxedQuality(cachedInfo);
    for (const fallbackQ of [fastMuxedQ, ...targetQualities]) {
      if (fallbackQ !== qStr) {
        const stFallback = await resolveYouTubeSaveTubeStream(videoId, fallbackQ, type, 4_500);
        if (stFallback) return stFallback;
      }
    }
  }

  // 5. Tertiary fallback: btch-downloader / ab-downloader
  const cachedVs = vidsnapStreamCache.get(videoId);
  if (cachedVs && cachedVs.expiresAt > Date.now()) {
    const candidate = type === 'audio' ? cachedVs.mp3 || cachedVs.mp4 : cachedVs.mp4;
    if (candidate) return candidate;
  }

  const vsFallback = await resolveYouTubeVidsnapStreams(videoId, 7_500);
  if (vsFallback) {
    const candidate = type === 'audio' ? vsFallback.mp3 || vsFallback.mp4 : vsFallback.mp4;
    if (candidate) return candidate;
  }

  // 6. Final fallback for any video quality: direct ANDROID_VR muxed stream if available
  if (type === 'video') {
    const meta = androidVrMetaCache.get(videoId) || (await fetchYouTubeFastMetadata(videoId));
    if (meta?.muxedUrl) {
      const validatedVr = await validateStreamUrl(meta.muxedUrl, 2_500);
      if (validatedVr) return validatedVr;
    }
  }

  return null;
}

export type PreparedYouTubeDownload =
  | {
      kind: 'turbo-stream';
      streamId: string;
      spec: TurboStreamSpec;
      url: string;
      sizeBytes?: number;
      ext: 'mp4' | 'mp3';
      engine: 'yt-turbo';
    }
  | {
      kind: 'local-file';
      fileId: string;
      url: string;
      sizeBytes: number;
      ext: 'mp4' | 'mp3';
      engine: 'yt-dlp';
    }
  | {
      kind: 'remote-url';
      url: string;
      directAttachment: boolean;
      engine: 'fallback';
    };

function buildTurboSpecFromMeta(
  videoId: string,
  quality: string | number,
  type: 'video' | 'audio',
  meta: AndroidVrMeta
): TurboStreamSpec | null {
  const qNum = Number(String(quality).replace(/[^0-9]/g, '')) || (type === 'audio' ? 128 : 720);

  if (type === 'audio') {
    if (!meta.audioUrl) return null;
    const safeBitrate = [320, 192, 128].includes(qNum) ? qNum : 128;
    const estBytes =
      meta.audioBytes && meta.audioBytes > 0
        ? safeBitrate >= 256
          ? Math.round(meta.audioBytes * (safeBitrate / 128))
          : meta.audioBytes
        : undefined;
    return registerTurboStream({
      videoId,
      type: 'audio',
      quality: safeBitrate,
      ext: 'mp3',
      audioUrl: meta.audioUrl,
      audioBytes: meta.audioBytes,
      totalEstimatedBytes: estBytes,
      userAgent: ANDROID_VR_UA,
    });
  }

  // Video: for 360p, direct progressive MP4 (itag 18) streams instantly without even needing FFmpeg!
  if (qNum <= 360 && meta.muxedUrl) {
    return registerTurboStream({
      videoId,
      type: 'video',
      quality: 360,
      ext: 'mp4',
      progressiveUrl: meta.muxedUrl,
      progressiveBytes: meta.muxedBytes,
      totalEstimatedBytes: meta.muxedBytes,
      userAgent: ANDROID_VR_UA,
    });
  }

  // Video: 480p / 720p / 1080p / 2K / 4K via parallel-chunk dual-pipe live FFmpeg `-c copy` mux!
  if (meta.audioUrl && Array.isArray(meta.adaptiveVideos) && meta.adaptiveVideos.length > 0) {
    const exact = meta.adaptiveVideos.find((v) => v.height === qNum);
    const sortedDesc = [...meta.adaptiveVideos].sort((a, b) => b.height - a.height);
    const chosen = exact || sortedDesc.find((v) => v.height <= qNum) || sortedDesc[sortedDesc.length - 1];
    if (chosen) {
      const totalEst =
        chosen.bytes > 0 && meta.audioBytes && meta.audioBytes > 0
          ? chosen.bytes + meta.audioBytes
          : undefined;
      return registerTurboStream({
        videoId,
        type: 'video',
        quality: chosen.height,
        ext: 'mp4',
        videoUrl: chosen.url,
        videoBytes: chosen.bytes,
        audioUrl: meta.audioUrl,
        audioBytes: meta.audioBytes,
        totalEstimatedBytes: totalEst,
        userAgent: ANDROID_VR_UA,
      });
    }
  }

  // Fallback to progressive MP4 if only muxedUrl exists
  if (meta.muxedUrl) {
    return registerTurboStream({
      videoId,
      type: 'video',
      quality: 360,
      ext: 'mp4',
      progressiveUrl: meta.muxedUrl,
      progressiveBytes: meta.muxedBytes,
      totalEstimatedBytes: meta.muxedBytes,
      userAgent: ANDROID_VR_UA,
    });
  }

  return null;
}

/**
 * High-speed YouTube download pipeline:
 * 1. TURBO LIVE STREAM (~2ms when cached, <1s browser download start, 5–12 MB/s parallel chunks):
 *    Streams parallel Range chunks straight through live FFmpeg pipe muxing (`-c copy`) into the browser
 *    with zero server disk wait!
 * 2. OPTIMIZED `yt-dlp` ENGINE (when adaptive streams require JS signature deciphering & not bot-checked):
 *    12-fragment / 2MB chunked parallel download + FFmpeg merge.
 * 3. INSTANT BOT-CHECK FALLBACK:
 *    Skips wasted `yt-dlp` retries on bot-checked videos and routes straight to fast pre-warmed external CDN.
 */
export async function prepareYouTubeDownload(
  videoId: string,
  quality: string | number = '720',
  type: 'video' | 'audio' = 'video'
): Promise<PreparedYouTubeDownload | null> {
  const qStr = String(quality);

  // 1. FASTEST PATH: Turbo parallel-chunk live stream (starts browser download in <1 second!)
  const cachedVr = androidVrMetaCache.get(videoId);
  const vrMeta =
    cachedVr && cachedVr.expiresAt > Date.now()
      ? cachedVr
      : await fetchYouTubeFastMetadata(videoId);
  if (vrMeta) {
    const turboSpec = buildTurboSpecFromMeta(videoId, qStr, type, vrMeta);
    if (turboSpec) {
      return {
        kind: 'turbo-stream',
        streamId: turboSpec.id,
        spec: turboSpec,
        url: `/api/yt-stream?id=${turboSpec.id}`,
        sizeBytes: turboSpec.totalEstimatedBytes,
        ext: turboSpec.ext,
        engine: 'yt-turbo',
      };
    }
  }

  // 2. SECONDARY ENGINE: Optimized yt-dlp + FFmpeg local muxing (skip if video is known bot-checked)
  if (!isYtDlpBotChecked(videoId)) {
    const ytFile = await ytDlpDownloadMedia(videoId, qStr, type, 75_000);
    if (ytFile) {
      return {
        kind: 'local-file',
        fileId: ytFile.fileId,
        url: `/api/yt-file?id=${ytFile.fileId}`,
        sizeBytes: ytFile.sizeBytes,
        ext: ytFile.ext,
        engine: 'yt-dlp',
      };
    }
  }

  // 3. RESILIENT FALLBACK: External fast resolver (ytsdownloader / SaveTube / Vidsnap)
  let fallbackUrl = await resolveYouTubeVideoStream(videoId, qStr, type, 24_000, false);
  if (!fallbackUrl && type === 'video' && qStr !== '720') {
    fallbackUrl = await resolveYouTubeVideoStream(videoId, '720', 'video', 12_000, false);
  }
  if (!fallbackUrl && type === 'video' && qStr !== '360') {
    fallbackUrl = await resolveYouTubeVideoStream(videoId, '360', 'video', 10_000, false);
  }
  if (!fallbackUrl) return null;

  return {
    kind: 'remote-url',
    url: fallbackUrl,
    directAttachment: isDirectAttachmentCdnUrl(fallbackUrl),
    engine: 'fallback',
  };
}

/**
 * Non-blocking background stream pre-warmer for bot-checked videos so clicking Download is instant.
 */
function prewarmYouTubeStreams(videoId: string, fastQ = '360'): void {
  setTimeout(() => {
    resolveYouTubeYtsStream(videoId, fastQ, 'video', 12_000).catch(() => {});
    if (fastQ !== '720') {
      resolveYouTubeYtsStream(videoId, '720', 'video', 12_000).catch(() => {});
    }
  }, 1);
}

export async function extractYouTube(rawUrl: string): Promise<DownloadResult> {
  // 1. Check if URL is a YouTube Community Post (photo / multi-photo post)
  const postId = parseYouTubePostId(rawUrl);
  if (postId) {
    return extractYouTubePost(postId);
  }

  // 2. Check if URL is a YouTube Video or Short
  const videoId = parseYouTubeId(rawUrl);
  if (!videoId) {
    const channelTarget = parseYouTubeChannel(rawUrl);
    if (channelTarget) {
      return extractYouTubeChannel(rawUrl);
    }
    const playlistId = parseYouTubePlaylistId(rawUrl);
    if (playlistId) {
      return extractYouTubePlaylist(playlistId);
    }
    throw new Error(
      'Invalid YouTube URL. Paste a valid YouTube video, Shorts, channel, community post, or playlist link.'
    );
  }

  const idEnc = encodeURIComponent(videoId);

  // 3. ULTRA-FAST PRIMARY METADATA (~250ms): ANDROID_VR adaptive + progressive streams + oEmbed in parallel!
  const [fastMeta, oembed] = await Promise.all([
    fetchYouTubeFastMetadata(videoId),
    fetchYouTubeOEmbed(videoId),
  ]);

  if (fastMeta && fastMeta.audioUrl && Array.isArray(fastMeta.adaptiveVideos) && fastMeta.adaptiveVideos.length > 0) {
    const duration = fastMeta.duration || 0;
    if (duration > 0) boundedSet(videoDurationCache, videoId, duration, 300);

    const audio128Size =
      fastMeta.audioBytes && fastMeta.audioBytes > 0
        ? formatMediaSize(fastMeta.audioBytes)
        : estimateYouTubeSize(duration, 128, 'audio');
    const audio320Size = estimateYouTubeSize(duration, 320, 'audio');

    const qualities: MediaQuality[] = [
      ...fastMeta.adaptiveVideos.map((vf) => {
        const exactBytes =
          vf.height === 360 && fastMeta.muxedBytes && fastMeta.muxedBytes > 0
            ? fastMeta.muxedBytes
            : fastMeta.formatSizes?.[`video:${vf.height}`];
        return {
          label: vf.label,
          url: `/api/youtube-dl?videoId=${idEnc}&quality=${vf.height}&type=video`,
          ext: 'mp4',
          size:
            exactBytes && exactBytes > 0
              ? formatMediaSize(exactBytes)
              : estimateYouTubeSize(duration, vf.height, 'video'),
          isAudio: false,
        };
      }),
      {
        label: 'MP3 Audio (320kbps HD)',
        url: `/api/youtube-dl?videoId=${idEnc}&quality=320&type=audio`,
        ext: 'mp3',
        size: audio320Size,
        isAudio: true,
      },
      {
        label: 'MP3 Audio (128kbps)',
        url: `/api/youtube-dl?videoId=${idEnc}&quality=128&type=audio`,
        ext: 'mp3',
        size: audio128Size,
        isAudio: true,
      },
    ];

    return {
      success: true,
      source: 'youtube',
      title: fastMeta.title || oembed.title || `YouTube Video (${videoId})`,
      author: fastMeta.author || oembed.author || 'YouTube',
      description: fastMeta.description,
      thumbnail: oembed.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      length: duration,
      mediaType: 'video',
      url:
        fastMeta.muxedUrl ||
        `/api/youtube-dl?videoId=${idEnc}&quality=360&type=video`,
      qualities,
    };
  }

  // 4. SECONDARY ENGINE: Run yt-dlp & ytsdownloader in parallel when ANDROID_VR did not return streams
  const [ytDlpInfo, ytsInfo] = await Promise.all([
    isYtDlpBotChecked(videoId) ? Promise.resolve(null) : ytDlpGetVideoInfo(videoId, 9_500),
    fetchYtsDownloaderInfo(videoId, 4_500),
  ]);

  if (ytDlpInfo) {
    const duration = ytDlpInfo.duration || 0;
    if (duration > 0) {
      boundedSet(videoDurationCache, videoId, duration, 300);
    }

    const videoEntries =
      ytDlpInfo.videoFormats.length > 0
        ? ytDlpInfo.videoFormats
        : [
            { height: 1080, label: '1080p Full HD Video (MP4)', ext: 'mp4' as const },
            { height: 720, label: '720p HD Video (MP4)', ext: 'mp4' as const },
            { height: 480, label: '480p SD Video (MP4)', ext: 'mp4' as const },
            { height: 360, label: '360p Video (MP4)', ext: 'mp4' as const },
          ];

    const audio128Size =
      ytDlpInfo.audioSizeBytes && ytDlpInfo.audioSizeBytes > 0
        ? formatMediaSize(ytDlpInfo.audioSizeBytes)
        : estimateYouTubeSize(duration, 128, 'audio');
    const audio320Size = estimateYouTubeSize(duration, 320, 'audio');

    const qualities: MediaQuality[] = [
      ...videoEntries.map((vf) => ({
        label: vf.label,
        url: `/api/youtube-dl?videoId=${idEnc}&quality=${vf.height}&type=video`,
        ext: 'mp4',
        size:
          vf.sizeBytes && vf.sizeBytes > 0
            ? formatMediaSize(vf.sizeBytes)
            : estimateYouTubeSize(duration, vf.height, 'video'),
        isAudio: false,
      })),
      {
        label: 'MP3 Audio (320kbps HD)',
        url: `/api/youtube-dl?videoId=${idEnc}&quality=320&type=audio`,
        ext: 'mp3',
        size: audio320Size,
        isAudio: true,
      },
      {
        label: 'MP3 Audio (128kbps)',
        url: `/api/youtube-dl?videoId=${idEnc}&quality=128&type=audio`,
        ext: 'mp3',
        size: audio128Size,
        isAudio: true,
      },
    ];

    return {
      success: true,
      source: 'youtube',
      title: ytDlpInfo.title || oembed.title || `YouTube Video (${videoId})`,
      author: ytDlpInfo.author || oembed.author || 'YouTube',
      description: ytDlpInfo.description,
      thumbnail: ytDlpInfo.thumbnail || oembed.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      length: duration,
      mediaType: 'video',
      url:
        ytDlpInfo.previewUrl ||
        `/api/youtube-dl?videoId=${idEnc}&quality=360&type=video`,
      qualities,
    };
  }

  // 5. FALLBACK METADATA (bot-checked on datacenter IP without cookies):
  let savetubeInfo: SavetubeInfo | null = null;
  if (!ytsInfo && !fastMeta?.duration) {
    savetubeInfo = await fetchSavetubeInfo(videoId, 3_500);
  }

  const vsCached = vidsnapStreamCache.get(videoId);
  const title =
    ytsInfo?.title ||
    oembed.title ||
    fastMeta?.title ||
    savetubeInfo?.title ||
    vsCached?.title ||
    `YouTube Video (${videoId})`;
  const author =
    ytsInfo?.author ||
    oembed.author ||
    fastMeta?.author ||
    vsCached?.author ||
    'YouTube';
  const duration =
    ytsInfo?.duration ||
    fastMeta?.duration ||
    savetubeInfo?.duration ||
    videoDurationCache.get(videoId) ||
    0;
  if (duration > 0) {
    boundedSet(videoDurationCache, videoId, duration, 300);
  }
  const thumbnail =
    ytsInfo?.thumbnail ||
    oembed.thumbnail ||
    savetubeInfo?.thumbnail ||
    vsCached?.thumbnail ||
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const findFormatSize = (targetQ: number, type: 'video' | 'audio'): string | undefined => {
    const exactBytes = fastMeta?.formatSizes?.[`${type}:${targetQ}`];
    if (exactBytes && exactBytes > 0) {
      return formatMediaSize(exactBytes);
    }
    if (type === 'video' && Array.isArray(savetubeInfo?.video_formats)) {
      const matched: any = savetubeInfo.video_formats.find(
        (vf) => Number(vf?.quality || vf?.height || 0) === targetQ
      );
      const rawBytes = Number(matched?.filesize || matched?.contentLength || matched?.sizeBytes || 0);
      if (rawBytes > 0) return formatMediaSize(rawBytes);
      if (typeof matched?.size === 'string' && /\d/.test(matched.size)) {
        return matched.size.trim();
      }
    }
    return estimateYouTubeSize(duration, targetQ, type);
  };

  const ytsHeights = (ytsInfo?.formats || []).map((f) => f.height).filter((h) => h > 0);
  const maxYtsHeight = ytsHeights.length > 0 ? Math.max(...ytsHeights) : 1080;

  const qualitySpecs: Array<{ q: number; label: string }> = [
    { q: 1080, label: '1080p Full HD Video (MP4)' },
    { q: 720, label: '720p HD Video (MP4)' },
    { q: 480, label: '480p SD Video (MP4)' },
    { q: 360, label: '360p Video (MP4)' },
  ];

  const orderedVideoSpecs =
    ytsHeights.length > 0 && maxYtsHeight <= 360
      ? [
          { q: 360, label: '360p Video (MP4) — Instant Ready' },
          { q: 720, label: '720p HD Video (MP4)' },
          { q: 480, label: '480p SD Video (MP4)' },
        ]
      : qualitySpecs;

  const qualities: MediaQuality[] = [
    ...orderedVideoSpecs.map(({ q, label }) => ({
      label,
      url: `/api/youtube-dl?videoId=${idEnc}&quality=${q}&type=video`,
      ext: 'mp4',
      size: findFormatSize(q, 'video'),
      isAudio: false,
    })),
    {
      label: 'MP3 Audio (320kbps HD)',
      url: `/api/youtube-dl?videoId=${idEnc}&quality=320&type=audio`,
      ext: 'mp3',
      size: findFormatSize(320, 'audio'),
      isAudio: true,
    },
    {
      label: 'MP3 Audio (128kbps)',
      url: `/api/youtube-dl?videoId=${idEnc}&quality=128&type=audio`,
      ext: 'mp3',
      size: findFormatSize(128, 'audio'),
      isAudio: true,
    },
  ];

  const fastPreviewQ = ytsHeights.length > 0 ? String(Math.min(...ytsHeights)) : '360';
  prewarmYouTubeStreams(videoId, fastPreviewQ);

  return {
    success: true,
    source: 'youtube',
    title,
    author,
    description: fastMeta?.description,
    thumbnail,
    length: duration,
    mediaType: 'video',
    url:
      fastMeta?.muxedUrl ||
      `/api/youtube-dl?videoId=${idEnc}&quality=${encodeURIComponent(fastPreviewQ)}&type=video`,
    qualities,
  };
}

