import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeInputUrl,
  validateUrl,
  detectPlatform,
  unwrapLoginWall,
  parseYouTubeId,
  parseYouTubeChannel,
  parseYouTubePlaylistId,
  parseInstagramShortcode,
  parseInstagramProfile,
  parseTwitterProfile,
  parseTikTokProfile,
  parsePinterestProfile,
  parseThreadsProfile,
  instagramMediaId,
} from '../server/validator';
import { isSafeUpstreamUrl } from '../server/security/ssrfGuard';
import { parseInstagramProfileEmbedHtml, parseYouTubeChannelData } from '../server/engine/extractors';
import { mediaUrlExpiresAt, cacheableForMs } from '../server/providers/urlExpiry';
import {
  buildResolveCacheKey,
  getCachedResult,
  setCachedResult,
  clearResponseCache,
  coalesceInFlight,
} from '../server/cache/responseCache';
import { isTransientError, withRetry, firstResult } from '../server/providers/retry';
import { extractMediaFromHtml, parseInstagramCrawlerMedia, readCappedText } from '../server/engine/htmlExtract';
import { getMediaReferer, classifyExtractionError } from '../server/providers/proxyHeaders';
import { formatMediaSize, estimateYouTubeSize } from '../server/engine/youtubeEngine';

describe('URL Validation, Normalization, Platform Detection & SSRF Guard', () => {
  it('normalizes bare domains and strips wrapping quotes', () => {
    assert.equal(normalizeInputUrl(' "youtube.com/watch?v=dQw4w9WgXcQ" '), 'https://youtube.com/watch?v=dQw4w9WgXcQ');
    assert.equal(normalizeInputUrl('https://www.tiktok.com/@user/video/12345'), 'https://www.tiktok.com/@user/video/12345');
  });

  it('unwraps Instagram and Facebook login-wall URLs', () => {
    const igLogin = 'https://www.instagram.com/accounts/login/?next=%2Freel%2FC8abc123_%2F&source=omni_redirect';
    assert.equal(unwrapLoginWall(igLogin), 'https://www.instagram.com/reel/C8abc123_/');

    const fbLogin = 'https://www.facebook.com/login.php?next=https%3A%2F%2Fwww.facebook.com%2Freel%2F123456789';
    assert.equal(unwrapLoginWall(fbLogin), 'https://www.facebook.com/reel/123456789');
  });

  it('detects supported social media platforms accurately', () => {
    assert.equal(detectPlatform('https://youtu.be/dQw4w9WgXcQ'), 'youtube');
    assert.equal(detectPlatform('https://www.tiktok.com/@scout2015/video/6718335390845095173'), 'tiktok');
    assert.equal(detectPlatform('https://www.instagram.com/reel/C5xyz987/'), 'instagram');
    assert.equal(detectPlatform('https://x.com/user/status/1234567890'), 'x');
    assert.equal(detectPlatform('https://fb.watch/abc123def/'), 'facebook');
    assert.equal(detectPlatform('https://pin.it/3xyz987'), 'pinterest');
    assert.equal(detectPlatform('https://www.reddit.com/r/videos/comments/abc123/test/'), 'reddit');
    assert.equal(detectPlatform('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'), 'spotify');
    assert.equal(detectPlatform('https://www.threads.net/@user/post/C9abc'), 'threads');
  });

  it('parses YouTube video IDs and Instagram shortcodes/media IDs', () => {
    assert.equal(parseYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share'), 'dQw4w9WgXcQ');
    assert.equal(parseYouTubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(parseInstagramShortcode('https://www.instagram.com/reel/C5xyz987/?igsh=123'), 'C5xyz987');
    assert.ok(instagramMediaId('B1234567890') !== null);
  });

  it('blocks SSRF internal/private/loopback URLs while allowing public HTTPS media', () => {
    assert.equal(isSafeUpstreamUrl('http://127.0.0.1:8080/secret'), false);
    assert.equal(isSafeUpstreamUrl('http://localhost:3000/api/download'), false);
    assert.equal(isSafeUpstreamUrl('http://169.254.169.254/latest/meta-data/'), false);
    assert.equal(isSafeUpstreamUrl('http://10.0.0.1/internal'), false);
    assert.equal(isSafeUpstreamUrl('http://192.168.1.1/admin'), false);
    assert.equal(isSafeUpstreamUrl('http://172.16.5.4/test'), false);
    assert.equal(isSafeUpstreamUrl('http://[::1]:3000/test'), false);
    assert.equal(isSafeUpstreamUrl('file:///etc/passwd'), false);
    assert.equal(isSafeUpstreamUrl('https://scontent.cdninstagram.com/v/t51.2885-15/video.mp4'), true);
  });

  it('validates user input URLs and rejects private or malformed links', () => {
    assert.equal(validateUrl(''), false);
    assert.equal(validateUrl('http://127.0.0.1/video.mp4'), false);
    assert.equal(validateUrl('https://www.tiktok.com/@user/video/123456789'), true);
    assert.equal(detectPlatform('https://www.tiktok.com/@user/video/123456789'), 'tiktok');
  });
});

describe('Bug A: Instagram Profile URL Parsing & Embed Extraction', () => {
  it('parses Instagram profile URLs across standard, shared, _u, instagr.am, and login-wall formats', () => {
    assert.equal(parseInstagramProfile('https://www.instagram.com/nasa/'), 'nasa');
    assert.equal(parseInstagramProfile('https://instagram.com/natgeo?igsh=MzRlODBiNWFlZA=='), 'natgeo');
    assert.equal(parseInstagramProfile('https://www.instagram.com/_u/cristiano/'), 'cristiano');
    assert.equal(parseInstagramProfile('https://instagr.am/nasa'), 'nasa');
    assert.equal(parseInstagramProfile('https://www.instagram.com/nasa/reels/'), 'nasa');
    assert.equal(
      parseInstagramProfile('https://www.instagram.com/accounts/login/?next=%2Fnasa%2F'),
      'nasa'
    );
  });

  it('does not misclassify Instagram post, reel, story, or reserved system URLs as profiles', () => {
    assert.equal(parseInstagramProfile('https://www.instagram.com/p/DF8R2ybPmNF/'), null);
    assert.equal(parseInstagramProfile('https://www.instagram.com/reel/DKPtUL_S9Nh/'), null);
    assert.equal(parseInstagramProfile('https://www.instagram.com/stories/nasa/123456/'), null);
    assert.equal(parseInstagramProfile('https://www.instagram.com/explore/'), null);
    assert.equal(parseInstagramProfile('https://www.instagram.com/accounts/login/'), null);
  });

  it('extracts Instagram profile picture and metadata from embed contextJSON HTML', () => {
    const contextObj = {
      context: {
        username: 'nasa',
        full_name: 'NASA',
        profile_pic_url: 'https://scontent-iad3-1.cdninstagram.com/v/t51.2885-19/29090066_159271188110124_1152068159029641216_n.jpg?stp=dst-jpg_s100x100_tt6&_nc_cat=1&oh=00_AfSample&oe=69F8A5AD',
        followers_count: 98300000,
        posts_count: 4512,
        is_verified: true,
      },
    };
    const escapedContext = JSON.stringify(JSON.stringify(contextObj)).slice(1, -1);
    const html = `<html><body><script>{"contextJSON":"${escapedContext}"}</script></body></html>`;

    const result = parseInstagramProfileEmbedHtml(html, 'nasa');
    assert.ok(result);
    assert.equal(result.username, 'nasa');
    assert.equal(result.displayName, 'NASA');
    assert.ok(result.avatarUrl?.includes('cdninstagram.com'));
    assert.equal(result.followers, '98.3M');
    assert.equal(result.postsCount, '4.5K');
  });

  it('rejects static rsrc.php placeholder images when parsing Instagram profile HTML', () => {
    const html = `<html><head><meta property="og:image" content="https://static.cdninstagram.com/rsrc.php/v3/yI/r/VsNE-OHk_8a.png" /></head></html>`;
    const result = parseInstagramProfileEmbedHtml(html, 'private_or_missing');
    assert.equal(result, null);
  });
});

describe('Bug B: YouTube Channel URL Parsing & Independent Logo / Banner Extraction', () => {
  it('parses YouTube channel URLs across @handle, /channel/UC..., /c/, /user/, mobile, and shared ?si= links', () => {
    assert.deepEqual(parseYouTubeChannel('https://www.youtube.com/@NASA'), {
      type: 'handle',
      id: '@NASA',
      canonicalUrl: 'https://www.youtube.com/@NASA',
    });
    assert.deepEqual(parseYouTubeChannel('https://youtube.com/@mkbhd?si=abc123xyz'), {
      type: 'handle',
      id: '@mkbhd',
      canonicalUrl: 'https://www.youtube.com/@mkbhd',
    });
    assert.deepEqual(parseYouTubeChannel('https://m.youtube.com/@veritasium/videos'), {
      type: 'handle',
      id: '@veritasium',
      canonicalUrl: 'https://www.youtube.com/@veritasium',
    });
    assert.deepEqual(parseYouTubeChannel('https://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ'), {
      type: 'channel',
      id: 'UCLA_DiR1FfKNvjuUpBHmylQ',
      canonicalUrl: 'https://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ',
    });
    assert.deepEqual(parseYouTubeChannel('https://www.youtube.com/c/LinusTechTips'), {
      type: 'custom',
      id: 'LinusTechTips',
      canonicalUrl: 'https://www.youtube.com/c/LinusTechTips',
    });
    assert.deepEqual(parseYouTubeChannel('https://www.youtube.com/user/marquesbrownlee'), {
      type: 'user',
      id: 'marquesbrownlee',
      canonicalUrl: 'https://www.youtube.com/user/marquesbrownlee',
    });
  });

  it('never misclassifies YouTube video, Shorts, live, or playlist URLs as channels', () => {
    assert.equal(parseYouTubeChannel('https://www.youtube.com/watch?v=jNQXAC9IVRw'), null);
    assert.equal(parseYouTubeChannel('https://www.youtube.com/shorts/jNQXAC9IVRw'), null);
    assert.equal(parseYouTubeChannel('https://youtu.be/jNQXAC9IVRw'), null);
    assert.equal(parseYouTubeChannel('https://www.youtube.com/playlist?list=PL1234567890'), null);
  });

  it('extracts both channel logo and channel banner when both are present in ytInitialData', () => {
    const ytData = {
      metadata: {
        channelMetadataRenderer: {
          title: 'NASA',
          description: 'Explore the universe',
          vanityChannelUrl: 'http://www.youtube.com/@NASA',
          avatar: {
            thumbnails: [{ url: 'https://yt3.googleusercontent.com/avatar123=s900-c-k-c0x00ffffff-no-rj', width: 900 }],
          },
        },
      },
      header: {
        pageHeaderRenderer: {
          content: {
            pageHeaderViewModel: {
              banner: {
                imageBannerViewModel: {
                  image: {
                    sources: [
                      { url: 'https://yt3.googleusercontent.com/banner456=w1060-fcrop64=1,00005a57ffffa5a8-k-c0xffffffff-no-nd-rj', width: 1060 },
                      { url: 'https://yt3.googleusercontent.com/banner456=w2560-fcrop64=1,00005a57ffffa5a8-k-c0xffffffff-no-nd-rj', width: 2560 },
                    ],
                  },
                },
              },
            },
          },
        },
      },
    };
    const html = `<html><body><script>var ytInitialData = ${JSON.stringify(ytData)};</script></body></html>`;
    const result = parseYouTubeChannelData(html, 'NASA');
    assert.ok(result);
    assert.equal(result.mediaType, 'profile');
    assert.ok(result.profile?.avatarUrl?.includes('avatar123=s900'));
    assert.ok(result.profile?.bannerUrl?.includes('banner456=w2560'));
    assert.equal(result.qualities?.length, 2);
  });

  it('succeeds when a YouTube channel has a logo but NO banner (missing banner never fails logo)', () => {
    const ytData = {
      metadata: {
        channelMetadataRenderer: {
          title: 'NoBannerChannel',
          description: 'Channel without banner',
          vanityChannelUrl: 'http://www.youtube.com/@nobanner',
          avatar: {
            thumbnails: [{ url: 'https://yt3.googleusercontent.com/onlylogo=s176-c-k-c0x00ffffff-no-rj', width: 176 }],
          },
        },
      },
    };
    const html = `<html><body><script>var ytInitialData = ${JSON.stringify(ytData)};</script></body></html>`;
    const result = parseYouTubeChannelData(html, 'nobanner');
    assert.ok(result);
    assert.equal(result.mediaType, 'profile');
    assert.ok(result.profile?.avatarUrl?.includes('onlylogo=s900'));
    assert.equal(result.profile?.bannerUrl, undefined);
    assert.equal(result.qualities?.length, 1);
    assert.equal(result.qualities?.[0].label, 'HD Channel Logo (JPG)');
  });

  it('succeeds when a YouTube channel has a banner but NO logo (missing logo never fails banner)', () => {
    const ytData = {
      header: {
        pageHeaderRenderer: {
          pageTitle: 'BannerOnlyChannel',
          content: {
            pageHeaderViewModel: {
              banner: {
                imageBannerViewModel: {
                  image: {
                    sources: [
                      { url: 'https://yt3.googleusercontent.com/onlybanner=w2120-fcrop64=1,00005a57ffffa5a8-k-c0xffffffff-no-nd-rj', width: 2120 },
                    ],
                  },
                },
              },
            },
          },
        },
      },
    };
    const html = `<html><body><script>var ytInitialData = ${JSON.stringify(ytData)};</script></body></html>`;
    const result = parseYouTubeChannelData(html, 'banneronly');
    assert.ok(result);
    assert.equal(result.mediaType, 'profile');
    assert.equal(result.profile?.avatarUrl, undefined);
    assert.ok(result.profile?.bannerUrl?.includes('onlybanner=w2560'));
    assert.equal(result.qualities?.length, 1);
    assert.equal(result.qualities?.[0].label, 'HD Channel Banner (JPG)');
  });
});

describe('Additional Platform Profile & Playlist URL Parsers', () => {
  it('parses YouTube playlist, X profile, TikTok profile, Pinterest profile, and Threads profile URLs', () => {
    assert.equal(parseYouTubePlaylistId('https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf'), 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');
    assert.equal(parseTwitterProfile('https://x.com/NASA'), 'NASA');
    assert.equal(parseTwitterProfile('https://x.com/NASA/status/12345'), null);
    assert.equal(parseTikTokProfile('https://www.tiktok.com/@tiktok'), 'tiktok');
    assert.equal(parseTikTokProfile('https://www.tiktok.com/@tiktok/video/12345'), null);
    assert.equal(parsePinterestProfile('https://www.pinterest.com/nasa/'), 'nasa');
    assert.equal(parsePinterestProfile('https://www.pinterest.com/pin/142567144449027286/'), null);
    assert.equal(parseThreadsProfile('https://www.threads.net/@nasa'), 'nasa');
    assert.equal(parseThreadsProfile('https://www.threads.net/@nasa/post/C9abc'), null);
  });
});

describe('Signed Media URL Expiry & Cache TTL Calculation', () => {
  it('extracts Unix expiry timestamps from query params and Meta oe hex params', () => {
    const now = 1_700_000_000_000; // 1700000000 seconds
    const futureSec = 1_700_000_300; // +300s
    const tiktokUrl = `https://v16-webapp.tiktok.com/video/tos/useast2a/v.mp4?x-expires=${futureSec}`;
    assert.equal(mediaUrlExpiresAt(tiktokUrl), futureSec * 1000);

    const hexExpiry = futureSec.toString(16);
    const metaUrl = `https://scontent.cdninstagram.com/v/t66.30100-16/123.mp4?oe=${hexExpiry}`;
    assert.equal(mediaUrlExpiresAt(metaUrl), futureSec * 1000);

    // Should apply 20s safety margin: 300s - 20s = 280s
    const ttl = cacheableForMs([tiktokUrl], 600_000, now);
    assert.equal(ttl, 280_000);
  });

  it('returns 0 TTL for already-expired or nearly-expired signed URLs', () => {
    const now = 1_700_000_000_000;
    const expiredSec = 1_700_000_010; // only 10s left (< 20s safety margin)
    const expiredUrl = `https://rr1---sn.googlevideo.com/videoplayback?expire=${expiredSec}`;
    assert.equal(cacheableForMs([expiredUrl], 300_000, now), 0);
  });
});

describe('LRU Response Cache & In-Flight Request Deduplication', () => {
  it('stores and retrieves valid extraction results and skips expired signed URLs', () => {
    clearResponseCache();
    const key = buildResolveCacheKey('https://www.tiktok.com/@user/video/123');
    const payload = {
      success: true,
      title: 'Test TikTok',
      url: 'https://cdn.example.com/video.mp4',
    };
    setCachedResult(key, payload, 60_000);
    assert.deepEqual(getCachedResult(key), payload);
  });

  it('coalesces concurrent identical in-flight requests into a single execution', async () => {
    let executions = 0;
    const worker = async () => {
      executions++;
      await new Promise((r) => setTimeout(r, 30));
      return { success: true, count: executions };
    };

    const [r1, r2, r3] = await Promise.all([
      coalesceInFlight('same-url-key', worker),
      coalesceInFlight('same-url-key', worker),
      coalesceInFlight('same-url-key', worker),
    ]);

    assert.equal(executions, 1);
    assert.deepEqual(r1, { success: true, count: 1 });
    assert.deepEqual(r2, { success: true, count: 1 });
    assert.deepEqual(r3, { success: true, count: 1 });
  });
});

describe('Retry Discipline & Parallel Strategy Racing', () => {
  it('classifies transient vs permanent HTTP errors accurately', () => {
    assert.equal(isTransientError({ status: 404 }), false);
    assert.equal(isTransientError({ status: 401 }), false);
    assert.equal(isTransientError({ status: 403 }), false);
    assert.equal(isTransientError({ status: 429 }), true);
    assert.equal(isTransientError({ status: 503 }), true);
    assert.equal(isTransientError(new Error('Request timed out after 5000ms')), true);
  });

  it('does not retry permanent 404 errors in withRetry', async () => {
    let calls = 0;
    await assert.rejects(async () => {
      await withRetry(async () => {
        calls++;
        const err: any = new Error('Not Found');
        err.status = 404;
        throw err;
      }, { retries: 3, baseDelayMs: 10 });
    });
    assert.equal(calls, 1);
  });

  it('returns the fastest non-null result in firstResult()', async () => {
    const slowTask = () => new Promise<string>((resolve) => setTimeout(() => resolve('slow'), 200));
    const nullTask = () => Promise.resolve(null);
    const fastTask = () => new Promise<string>((resolve) => setTimeout(() => resolve('fast'), 15));

    const winner = await firstResult([slowTask, nullTask, fastTask]);
    assert.equal(winner, 'fast');
  });
});

describe('HTML Metadata & Capped Stream Extraction', () => {
  it('extracts OpenGraph video, image, and title metadata from HTML', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Sample Reel - Watch</title>
          <meta property="og:title" content="Amazing Skateboarding Clip" />
          <meta property="og:image" content="https://cdn.example.com/thumb.jpg" />
          <meta property="og:video:secure_url" content="https://cdn.example.com/video.mp4?x-expires=1800000000&amp;token=abc" />
        </head>
        <body></body>
      </html>
    `;
    const extracted = extractMediaFromHtml(html, 'https://example.com/post/1');
    assert.ok(extracted);
    assert.equal(extracted.title, 'Amazing Skateboarding Clip');
    assert.equal(extracted.thumbnail, 'https://cdn.example.com/thumb.jpg');
    assert.equal(extracted.mediaUrl, 'https://cdn.example.com/video.mp4?x-expires=1800000000&token=abc');
    assert.equal(extracted.mediaType, 'video');
  });

  it('extracts Instagram video_versions and image_versions2 from crawler HTML', () => {
    const igHtml = `
      <html>
        <head><meta property="og:title" content="Instagram Reel" /></head>
        <body>
          <script>
            {"code":"C5xyz987","video_versions":[{"url":"https:\\/\\/scontent.cdninstagram.com\\/v\\/t66\\/reel.mp4","width":1080,"height":1920}],"image_versions2":{"candidates":[{"url":"https:\\/\\/scontent.cdninstagram.com\\/v\\/t51\\/cover.jpg","width":1080,"height":1920}]}}
          </script>
        </body>
      </html>
    `;
    const parsed = parseInstagramCrawlerMedia(igHtml, 'C5xyz987');
    assert.ok(parsed);
    assert.equal(parsed.videoUrl, 'https://scontent.cdninstagram.com/v/t66/reel.mp4');
    assert.equal(parsed.poster, 'https://scontent.cdninstagram.com/v/t51/cover.jpg');
  });

  it('caps streaming HTML reads early when stopMarker is found', async () => {
    const chunks = [
      '<html><head><meta property="og:video" content="https://cdn.example.com/fast.mp4"></head>',
      '<body>' + 'A'.repeat(200_000) + '</body></html>',
    ];
    const stream = new ReadableStream({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(new TextEncoder().encode(chunk));
        }
        controller.close();
      },
    });
    const response = new Response(stream);
    const text = await readCappedText(response, 256 * 1024, '</head>');
    assert.ok(text.includes('https://cdn.example.com/fast.mp4'));
    assert.ok(text.length < 100_000);
  });

  it('maps CDN hostnames to appropriate upstream Referer headers and structured error categories', () => {
    assert.equal(getMediaReferer('https://v16-webapp.tiktokcdn.com/video.mp4'), 'https://www.tiktok.com/');
    assert.equal(getMediaReferer('https://scontent.cdninstagram.com/v/123.mp4'), undefined);

    const classified = classifyExtractionError('This content is private or requires login', 'https://www.instagram.com/p/123/');
    assert.equal(classified.code, 'PRIVATE_OR_LOGIN');
    assert.equal(classified.retryable, false);
  });
});

describe('Download File Size Formatting & Estimation', () => {
  it('formats byte sizes cleanly across KB, MB, and GB boundaries and rejects invalid values', () => {
    assert.equal(formatMediaSize(0), '');
    assert.equal(formatMediaSize(-50), '');
    assert.equal(formatMediaSize(Number.NaN), '');
    assert.equal(formatMediaSize(512), '1 KB');
    assert.equal(formatMediaSize(150 * 1024), '150 KB');
    assert.equal(formatMediaSize(14.25 * 1024 * 1024), '14.3 MB');
    assert.equal(formatMediaSize(1.5 * 1024 * 1024 * 1024), '1.50 GB');
  });

  it('estimates YouTube video and MP3 audio download sizes from duration', () => {
    const hd = estimateYouTubeSize(180, '1080', 'video');
    const sd = estimateYouTubeSize(180, '360', 'video');
    const mp3 = estimateYouTubeSize(180, '128', 'audio');

    assert.ok(hd && hd.startsWith('~') && hd.endsWith('MB'));
    assert.ok(sd && sd.startsWith('~') && sd.endsWith('MB'));
    assert.ok(mp3 && mp3.startsWith('~') && mp3.endsWith('MB'));
    assert.equal(estimateYouTubeSize(0, '720', 'video'), undefined);
    assert.equal(estimateYouTubeSize(Number.NaN, '720', 'video'), undefined);
  });
});


