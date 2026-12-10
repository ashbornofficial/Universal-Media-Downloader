import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import { log } from '../logger';

/**
 * Dedicated yt-dlp service for YouTube extraction, metadata, playlists, and FFmpeg-merged downloads.
 *
 * Security invariants:
 * - Never invokes a shell (`shell: false` on every `spawn`).
 * - Strictly validates YouTube videoId (`/^[a-zA-Z0-9_-]{11}$/`), playlistId, quality, and media IDs.
 * - Confines all temporary media files inside a dedicated directory with `path.resolve` boundary checks.
 * - Enforces concurrency limits, process timeouts, max file size caps, and automatic TTL cleanup.
 */

const VALID_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const VALID_PLAYLIST_ID_RE = /^[a-zA-Z0-9_-]{10,64}$/;
const VALID_FILE_ID_RE = /^[a-f0-9]{24}$/;

const ALLOWED_VIDEO_HEIGHTS = new Set([2160, 1440, 1080, 720, 480, 360, 240, 144]);
const ALLOWED_AUDIO_BITRATES = new Set([320, 192, 128]);

const YTDLP_BIN_DIR = path.resolve(os.tmpdir(), 'ninja-ytdlp-bin');
const YTDLP_MEDIA_DIR = path.resolve(os.tmpdir(), 'ninja-ytdlp-media');
const YTDLP_COOKIE_FILE = path.resolve(os.tmpdir(), 'ninja-ytdlp-cookies.txt');

const MAX_CACHED_FILES = 24;
const FILE_TTL_MS = 25 * 60 * 1000;
const INFO_TTL_MS = 15 * 60 * 1000;
const MAX_INFO_CACHE = 200;
const MAX_CONCURRENT_DOWNLOADS = 4;
const MAX_CONCURRENT_INFO = 6;
const MAX_STDERR_BYTES = 16 * 1024;
const MAX_STDOUT_JSON_BYTES = 12 * 1024 * 1024;

export interface YtDlpFormatEntry {
  height: number;
  label: string;
  sizeBytes?: number;
  ext: 'mp4';
}

export interface YtDlpVideoInfo {
  videoId: string;
  title: string;
  author: string;
  description?: string;
  thumbnail: string;
  duration: number;
  views?: number;
  previewUrl?: string;
  videoFormats: YtDlpFormatEntry[];
  audioSizeBytes?: number;
  expiresAt: number;
}

export interface YtDlpDownloadedFile {
  fileId: string;
  filePath: string;
  ext: 'mp4' | 'mp3';
  contentType: string;
  sizeBytes: number;
  expiresAt: number;
}

export interface YtDlpPlaylistEntry {
  videoId: string;
  title: string;
  author: string;
  duration: number;
  thumbnail: string;
}

export interface YtDlpPlaylistInfo {
  title: string;
  author: string;
  entries: YtDlpPlaylistEntry[];
}

const infoCache = new Map<string, YtDlpVideoInfo>();
const infoInFlight = new Map<string, Promise<YtDlpVideoInfo | null>>();
const fileCacheByKey = new Map<string, YtDlpDownloadedFile>();
const fileCacheById = new Map<string, YtDlpDownloadedFile>();
const downloadInFlight = new Map<string, Promise<YtDlpDownloadedFile | null>>();
const botCheckedVideos = new Map<string, number>();

export function isYtDlpBotChecked(videoId: string): boolean {
  const exp = botCheckedVideos.get(videoId);
  if (!exp) return false;
  if (exp <= Date.now()) {
    botCheckedVideos.delete(videoId);
    return false;
  }
  return true;
}

export function markYtDlpBotChecked(videoId: string, ttlMs = 15 * 60 * 1000): void {
  if (botCheckedVideos.size >= 300) {
    const oldest = botCheckedVideos.keys().next().value;
    if (oldest) botCheckedVideos.delete(oldest);
  }
  botCheckedVideos.set(videoId, Date.now() + ttlMs);
}

let resolvedBinPath: string | null = null;
let binInstallPromise: Promise<string | null> | null = null;
let preparedCookiesPath: string | null | undefined = undefined;
let activeDownloads = 0;
let activeInfoQueries = 0;

function ensureDir(dir: string): void {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  } catch {
    /* ignore */
  }
}

export function initYtDlpStorage(): void {
  ensureDir(YTDLP_BIN_DIR);
  ensureDir(YTDLP_MEDIA_DIR);
  // Clean stale files from previous process runs
  try {
    const now = Date.now();
    for (const entry of fs.readdirSync(YTDLP_MEDIA_DIR)) {
      const full = path.resolve(YTDLP_MEDIA_DIR, entry);
      if (!full.startsWith(YTDLP_MEDIA_DIR + path.sep)) continue;
      try {
        const stat = fs.statSync(full);
        if (now - stat.mtimeMs > FILE_TTL_MS) {
          fs.unlinkSync(full);
        }
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }
}

export function startYtDlpCacheSweeper(intervalMs = 120_000): () => void {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of infoCache) {
      if (v.expiresAt <= now) infoCache.delete(k);
    }
    for (const [key, entry] of fileCacheByKey) {
      if (entry.expiresAt <= now) {
        fileCacheByKey.delete(key);
        fileCacheById.delete(entry.fileId);
        fs.unlink(entry.filePath, () => {});
      }
    }
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

function isExecutable(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    const stat = fs.statSync(filePath);
    return stat.isFile() && stat.size > 100_000;
  } catch {
    return false;
  }
}

function hasPython3(): boolean {
  for (const p of ['/usr/bin/python3', '/usr/local/bin/python3']) {
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return true;
    } catch {
      /* continue */
    }
  }
  return false;
}

/**
 * Locates an installed yt-dlp binary or fetches the official standalone release once.
 */
export async function ensureYtDlpBinary(): Promise<string | null> {
  if (resolvedBinPath && isExecutable(resolvedBinPath)) {
    return resolvedBinPath;
  }

  const candidates = [
    process.env.YTDLP_PATH,
    '/usr/local/bin/yt-dlp',
    '/usr/bin/yt-dlp',
    path.join(YTDLP_BIN_DIR, 'yt-dlp'),
  ].filter((p): p is string => Boolean(p && p.trim()));

  for (const candidate of candidates) {
    if (isExecutable(candidate)) {
      resolvedBinPath = candidate;
      return candidate;
    }
  }

  if (binInstallPromise) return binInstallPromise;

  binInstallPromise = (async (): Promise<string | null> => {
    try {
      ensureDir(YTDLP_BIN_DIR);
      const targetPath = path.join(YTDLP_BIN_DIR, 'yt-dlp');
      const tmpPath = path.join(YTDLP_BIN_DIR, `yt-dlp.${crypto.randomBytes(6).toString('hex')}.tmp`);

      // Prefer the lightweight Python zipapp (~3MB) when python3 is available, else self-contained Linux ELF binary
      const releaseUrl = hasPython3()
        ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp'
        : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux';

      log.info('Bootstrapping yt-dlp binary', { target: targetPath });
      const res = await fetch(releaseUrl, {
        redirect: 'follow',
        signal: AbortSignal.timeout(25_000),
        headers: { 'User-Agent': 'NinjaDownloader/2.6' },
      });
      if (!res.ok) {
        log.warn('Failed to download yt-dlp binary', { status: res.status });
        return null;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 100_000) {
        log.warn('Downloaded yt-dlp binary appears truncated', { bytes: buf.length });
        return null;
      }

      fs.writeFileSync(tmpPath, buf, { mode: 0o755 });
      fs.renameSync(tmpPath, targetPath);
      fs.chmodSync(targetPath, 0o755);
      resolvedBinPath = targetPath;
      log.info('yt-dlp binary ready', { bytes: buf.length });
      return targetPath;
    } catch (err) {
      log.warn('Error bootstrapping yt-dlp binary', {}, err);
      return null;
    } finally {
      binInstallPromise = null;
    }
  })();

  return binInstallPromise;
}

function getCookiesArgs(): string[] {
  if (preparedCookiesPath === undefined) {
    const fileEnv = process.env.YOUTUBE_COOKIES_FILE?.trim();
    const b64Env = process.env.YOUTUBE_COOKIES_B64?.trim();
    if (fileEnv && fs.existsSync(fileEnv)) {
      preparedCookiesPath = fileEnv;
    } else if (b64Env) {
      try {
        const decoded = Buffer.from(b64Env, 'base64').toString('utf8');
        if (decoded.includes('youtube.com') || decoded.includes('.google.com')) {
          fs.writeFileSync(YTDLP_COOKIE_FILE, decoded, { mode: 0o600 });
          preparedCookiesPath = YTDLP_COOKIE_FILE;
        } else {
          preparedCookiesPath = null;
        }
      } catch {
        preparedCookiesPath = null;
      }
    } else {
      preparedCookiesPath = null;
    }
  }
  return preparedCookiesPath ? ['--cookies', preparedCookiesPath] : [];
}

function buildBaseArgs(): string[] {
  return [
    '--no-warnings',
    '--no-color',
    '--no-call-home',
    '--no-check-certificates',
    '--force-ipv4',
    '--js-runtimes',
    'node',
    '--socket-timeout',
    '10',
    '--retries',
    '2',
    ...getCookiesArgs(),
  ];
}

function runYtDlp(
  binPath: string,
  args: string[],
  timeoutMs: number
): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    let stdoutBytes = 0;
    let stderrBytes = 0;
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let settled = false;
    let timedOut = false;

    const child = spawn(binPath, args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
      },
    });

    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        code,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
        timedOut,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
      finish(-1);
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdoutBytes < MAX_STDOUT_JSON_BYTES) {
        const remaining = MAX_STDOUT_JSON_BYTES - stdoutBytes;
        const slice = chunk.length <= remaining ? chunk : chunk.subarray(0, remaining);
        outChunks.push(slice);
        stdoutBytes += slice.length;
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes < MAX_STDERR_BYTES) {
        const remaining = MAX_STDERR_BYTES - stderrBytes;
        const slice = chunk.length <= remaining ? chunk : chunk.subarray(0, remaining);
        errChunks.push(slice);
        stderrBytes += slice.length;
      }
    });

    child.on('error', (err) => {
      errChunks.push(Buffer.from(String(err.message || err)));
      finish(-1);
    });

    child.on('close', (code) => finish(code));
  });
}

function isBotOrLoginError(stderr: string): boolean {
  const lower = stderr.toLowerCase();
  return (
    lower.includes('sign in to confirm') ||
    lower.includes('not a bot') ||
    lower.includes('login_required') ||
    lower.includes('cookies-from-browser')
  );
}

function resolutionLabel(height: number): string {
  if (height >= 2160) return '4K Ultra HD Video (MP4)';
  if (height >= 1440) return '2K QHD Video (MP4)';
  if (height >= 1080) return '1080p Full HD Video (MP4)';
  if (height >= 720) return '720p HD Video (MP4)';
  if (height >= 480) return '480p SD Video (MP4)';
  return `${height}p Video (MP4)`;
}

/**
 * Extracts full YouTube video metadata, exact available MP4 resolutions, and byte sizes using yt-dlp.
 */
export async function ytDlpGetVideoInfo(
  videoId: string,
  timeoutMs = 14_000
): Promise<YtDlpVideoInfo | null> {
  if (!VALID_VIDEO_ID_RE.test(videoId)) return null;

  const cached = infoCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  const inflight = infoInFlight.get(videoId);
  if (inflight) {
    return Promise.race([
      inflight,
      new Promise<YtDlpVideoInfo | null>((r) => setTimeout(() => r(null), timeoutMs)),
    ]);
  }

  if (activeInfoQueries >= MAX_CONCURRENT_INFO) {
    return null;
  }

  const task = (async (): Promise<YtDlpVideoInfo | null> => {
    activeInfoQueries++;
    try {
      const binPath = await ensureYtDlpBinary();
      if (!binPath) return null;

      const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const res = await runYtDlp(
        binPath,
        [...buildBaseArgs(), '--no-playlist', '--dump-single-json', '--skip-download', canonicalUrl],
        timeoutMs
      );

      if (res.code !== 0 || !res.stdout.trim()) {
        if (res.stderr && isBotOrLoginError(res.stderr)) {
          markYtDlpBotChecked(videoId);
        } else if (res.stderr) {
          log.debug('yt-dlp info failed', { videoId, code: res.code, err: res.stderr.slice(0, 180) });
        }
        return null;
      }

      const jsonStart = res.stdout.indexOf('{');
      if (jsonStart === -1) return null;
      const data: any = JSON.parse(res.stdout.slice(jsonStart));
      const formats: any[] = Array.isArray(data.formats) ? data.formats : [];

      // Find best M4A/audio stream size for accurate merged MP4 size calculation
      const audioStreams = formats
        .filter((f) => f && f.vcodec === 'none' && f.acodec && f.acodec !== 'none')
        .sort((a, b) => Number(b.abr || 0) - Number(a.abr || 0));
      const bestM4a =
        audioStreams.find((f) => String(f.ext || '').toLowerCase() === 'm4a') || audioStreams[0];
      const audioBytes = Number(bestM4a?.filesize || bestM4a?.filesize_approx || 0);

      // Find progressive MP4 stream (usually itag 18, 360p) for instant seekable inline preview
      const progressiveMp4 = formats.find(
        (f) =>
          f &&
          typeof f.url === 'string' &&
          f.url.startsWith('https://') &&
          String(f.ext || '').toLowerCase() === 'mp4' &&
          f.vcodec &&
          f.vcodec !== 'none' &&
          f.acodec &&
          f.acodec !== 'none'
      );

      // Collect best format per standard height (prefer H.264 avc1 MP4 for universal playback)
      const standardHeights = [2160, 1440, 1080, 720, 480, 360];
      const videoFormats: YtDlpFormatEntry[] = [];

      for (const h of standardHeights) {
        const candidates = formats.filter(
          (f) =>
            f &&
            Number(f.height || 0) === h &&
            f.vcodec &&
            f.vcodec !== 'none' &&
            String(f.protocol || '').startsWith('http')
        );
        if (candidates.length === 0) continue;

        const bestH264 = candidates.find(
          (f) =>
            String(f.ext || '').toLowerCase() === 'mp4' &&
            String(f.vcodec || '').toLowerCase().startsWith('avc1')
        );
        const bestMp4 = candidates.find((f) => String(f.ext || '').toLowerCase() === 'mp4');
        const chosen = bestH264 || bestMp4 || candidates[0];

        const rawVideoBytes = Number(chosen?.filesize || chosen?.filesize_approx || 0);
        const hasAudio = Boolean(chosen?.acodec && chosen.acodec !== 'none');
        const totalBytes = rawVideoBytes > 0 ? rawVideoBytes + (hasAudio ? 0 : audioBytes) : undefined;

        videoFormats.push({
          height: h,
          label: resolutionLabel(h),
          sizeBytes: totalBytes && totalBytes > 0 ? totalBytes : undefined,
          ext: 'mp4',
        });
      }

      const duration = Math.round(Number(data.duration || 0));
      const info: YtDlpVideoInfo = {
        videoId,
        title: String(data.title || `YouTube Video (${videoId})`),
        author: String(data.uploader || data.channel || 'YouTube'),
        description:
          typeof data.description === 'string' ? data.description.slice(0, 260) : undefined,
        thumbnail:
          (typeof data.thumbnail === 'string' && data.thumbnail.startsWith('http')
            ? data.thumbnail
            : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`),
        duration,
        views: typeof data.view_count === 'number' ? data.view_count : undefined,
        previewUrl: progressiveMp4?.url,
        videoFormats,
        audioSizeBytes: audioBytes > 0 ? audioBytes : undefined,
        expiresAt: Date.now() + INFO_TTL_MS,
      };

      if (infoCache.size >= MAX_INFO_CACHE) {
        const oldest = infoCache.keys().next().value;
        if (oldest) infoCache.delete(oldest);
      }
      infoCache.set(videoId, info);
      return info;
    } catch {
      return null;
    } finally {
      activeInfoQueries = Math.max(0, activeInfoQueries - 1);
    }
  })();

  infoInFlight.set(videoId, task);
  task.finally(() => {
    if (infoInFlight.get(videoId) === task) infoInFlight.delete(videoId);
  });

  return Promise.race([
    task,
    new Promise<YtDlpVideoInfo | null>((r) => setTimeout(() => r(null), timeoutMs)),
  ]);
}

export function getCachedYtDlpInfo(videoId: string): YtDlpVideoInfo | null {
  const cached = infoCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) return cached;
  return null;
}

function evictOldestFile(): void {
  while (fileCacheByKey.size >= MAX_CACHED_FILES) {
    const oldestKey = fileCacheByKey.keys().next().value;
    if (!oldestKey) break;
    const entry = fileCacheByKey.get(oldestKey);
    fileCacheByKey.delete(oldestKey);
    if (entry) {
      fileCacheById.delete(entry.fileId);
      fs.unlink(entry.filePath, () => {});
    }
  }
}

/**
 * Downloads and FFmpeg-merges the requested YouTube video (H.264/AAC MP4 with +faststart) or MP3 audio
 * into a local confined cache file using yt-dlp.
 */
export async function ytDlpDownloadMedia(
  videoId: string,
  quality: string | number,
  type: 'video' | 'audio',
  timeoutMs = 90_000
): Promise<YtDlpDownloadedFile | null> {
  if (!VALID_VIDEO_ID_RE.test(videoId)) return null;

  const qNum = Number(String(quality).replace(/[^0-9]/g, '')) || (type === 'audio' ? 128 : 720);
  const safeQ =
    type === 'audio'
      ? ALLOWED_AUDIO_BITRATES.has(qNum)
        ? qNum
        : 128
      : ALLOWED_VIDEO_HEIGHTS.has(qNum)
      ? qNum
      : 720;

  const cacheKey = `${videoId}:${type}:${safeQ}`;
  const existing = fileCacheByKey.get(cacheKey);
  if (existing && existing.expiresAt > Date.now() && fs.existsSync(existing.filePath)) {
    return existing;
  }

  const inflight = downloadInFlight.get(cacheKey);
  if (inflight) {
    return Promise.race([
      inflight,
      new Promise<YtDlpDownloadedFile | null>((r) => setTimeout(() => r(null), timeoutMs)),
    ]);
  }

  if (activeDownloads >= MAX_CONCURRENT_DOWNLOADS) {
    return null;
  }

  const task = (async (): Promise<YtDlpDownloadedFile | null> => {
    activeDownloads++;
    ensureDir(YTDLP_MEDIA_DIR);
    const fileId = crypto.randomBytes(12).toString('hex');
    const outExt: 'mp4' | 'mp3' = type === 'audio' ? 'mp3' : 'mp4';
    const outTemplate = path.resolve(YTDLP_MEDIA_DIR, `${fileId}.%(ext)s`);
    const expectedFinalPath = path.resolve(YTDLP_MEDIA_DIR, `${fileId}.${outExt}`);

    if (!expectedFinalPath.startsWith(YTDLP_MEDIA_DIR + path.sep)) {
      activeDownloads = Math.max(0, activeDownloads - 1);
      return null;
    }

    const cleanupPartials = () => {
      try {
        for (const f of fs.readdirSync(YTDLP_MEDIA_DIR)) {
          if (f.startsWith(`${fileId}.`)) {
            const p = path.resolve(YTDLP_MEDIA_DIR, f);
            if (p.startsWith(YTDLP_MEDIA_DIR + path.sep)) {
              fs.unlink(p, () => {});
            }
          }
        }
      } catch {
        /* ignore */
      }
    };

    try {
      const binPath = await ensureYtDlpBinary();
      if (!binPath) return null;

      const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const formatArgs: string[] =
        type === 'audio'
          ? [
              '-f',
              'bestaudio[ext=m4a]/bestaudio',
              '-x',
              '--audio-format',
              'mp3',
              '--audio-quality',
              `${safeQ}K`,
            ]
          : [
              '-f',
              `bestvideo[height<=${safeQ}][vcodec^=avc1][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${safeQ}][ext=mp4]+bestaudio[ext=m4a]/best[height<=${safeQ}][ext=mp4]/best[height<=${safeQ}]/best`,
              '--merge-output-format',
              'mp4',
            ];

      const args = [
        ...buildBaseArgs(),
        '--no-playlist',
        '--no-part',
        '--max-filesize',
        '500M',
        '--concurrent-fragments',
        '12',
        '--http-chunk-size',
        '2M',
        ...formatArgs,
        '-o',
        outTemplate,
        canonicalUrl,
      ];

      const res = await runYtDlp(binPath, args, timeoutMs);
      if (res.code !== 0) {
        cleanupPartials();
        if (res.stderr && isBotOrLoginError(res.stderr)) {
          markYtDlpBotChecked(videoId);
        } else if (res.stderr) {
          log.warn('yt-dlp download failed', {
            videoId,
            type,
            quality: safeQ,
            code: res.code,
            err: res.stderr.slice(0, 220),
          });
        }
        return null;
      }

      if (!fs.existsSync(expectedFinalPath)) {
        cleanupPartials();
        return null;
      }

      const stat = fs.statSync(expectedFinalPath);
      if (!stat.isFile() || stat.size < 1024) {
        cleanupPartials();
        return null;
      }

      evictOldestFile();
      const entry: YtDlpDownloadedFile = {
        fileId,
        filePath: expectedFinalPath,
        ext: outExt,
        contentType: outExt === 'mp3' ? 'audio/mpeg' : 'video/mp4',
        sizeBytes: stat.size,
        expiresAt: Date.now() + FILE_TTL_MS,
      };
      fileCacheByKey.set(cacheKey, entry);
      fileCacheById.set(fileId, entry);
      return entry;
    } catch {
      cleanupPartials();
      return null;
    } finally {
      activeDownloads = Math.max(0, activeDownloads - 1);
    }
  })();

  downloadInFlight.set(cacheKey, task);
  task.finally(() => {
    if (downloadInFlight.get(cacheKey) === task) downloadInFlight.delete(cacheKey);
  });

  return Promise.race([
    task,
    new Promise<YtDlpDownloadedFile | null>((r) => setTimeout(() => r(null), timeoutMs)),
  ]);
}

/**
 * Extracts YouTube playlist entries quickly via yt-dlp `--flat-playlist`.
 */
export async function ytDlpGetPlaylist(
  playlistId: string,
  timeoutMs = 12_000
): Promise<YtDlpPlaylistInfo | null> {
  if (!VALID_PLAYLIST_ID_RE.test(playlistId)) return null;
  try {
    const binPath = await ensureYtDlpBinary();
    if (!binPath) return null;

    const playlistUrl = `https://www.youtube.com/playlist?list=${playlistId}`;
    const res = await runYtDlp(
      binPath,
      [
        ...buildBaseArgs(),
        '--flat-playlist',
        '--playlist-end',
        '40',
        '--dump-single-json',
        playlistUrl,
      ],
      timeoutMs
    );
    if (res.code !== 0 || !res.stdout.trim()) return null;
    const jsonStart = res.stdout.indexOf('{');
    if (jsonStart === -1) return null;
    const data: any = JSON.parse(res.stdout.slice(jsonStart));
    const rawEntries: any[] = Array.isArray(data.entries) ? data.entries : [];
    const entries: YtDlpPlaylistEntry[] = [];
    for (const item of rawEntries) {
      const id = typeof item?.id === 'string' ? item.id : '';
      if (!VALID_VIDEO_ID_RE.test(id)) continue;
      entries.push({
        videoId: id,
        title: String(item.title || `Video (${id})`),
        author: String(item.uploader || item.channel || data.uploader || 'YouTube'),
        duration: Math.round(Number(item.duration || 0)),
        thumbnail:
          (typeof item.thumbnails?.[0]?.url === 'string' && item.thumbnails[0].url) ||
          `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      });
    }
    if (entries.length === 0) return null;
    return {
      title: String(data.title || 'YouTube Playlist'),
      author: String(data.uploader || data.channel || 'YouTube'),
      entries,
    };
  } catch {
    return null;
  }
}

export function findYtDlpFile(fileId: string): YtDlpDownloadedFile | null {
  if (!VALID_FILE_ID_RE.test(fileId)) return null;
  const entry = fileCacheById.get(fileId);
  if (!entry || entry.expiresAt <= Date.now()) return null;
  const resolved = path.resolve(entry.filePath);
  if (!resolved.startsWith(YTDLP_MEDIA_DIR + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return entry;
}

/**
 * Streams a yt-dlp prepared local MP4/MP3 file with full HTTP Range (206) support and exact Content-Length.
 */
export function serveYtDlpLocalFile(
  req: Request,
  res: Response,
  fileId: string,
  options: { inline?: boolean; filename?: string } = {}
): boolean {
  const entry = findYtDlpFile(fileId);
  if (!entry) return false;

  const stat = fs.statSync(entry.filePath);
  const totalSize = stat.size;
  const baseName = (options.filename || `youtube_media.${entry.ext}`)
    .replace(/[\r\n]+/g, '')
    .replace(/[^a-zA-Z0-9_.-]/g, '_');
  const finalName = baseName.toLowerCase().endsWith(`.${entry.ext}`)
    ? baseName
    : `${baseName.replace(/\.[a-z0-9]+$/i, '')}.${entry.ext}`;
  const encodedName = encodeURIComponent(finalName)
    .replace(/['()]/g, escape)
    .replace(/\*/g, '%2A');

  res.setHeader('Content-Type', entry.contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader(
    'Content-Disposition',
    options.inline
      ? 'inline'
      : `attachment; filename="${finalName}"; filename*=UTF-8''${encodedName}`
  );
  res.setHeader('Cache-Control', options.inline ? 'public, max-age=1800' : 'private, max-age=300');
  res.setHeader('X-Accel-Buffering', 'no');

  const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
  if (rangeHeader) {
    const m = rangeHeader.match(/^bytes=(\d+)-(\d*)\s*$/i);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Math.min(Number(m[2]), totalSize - 1) : totalSize - 1;
      if (start >= 0 && start < totalSize && end >= start) {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
        res.setHeader('Content-Length', String(end - start + 1));
        const stream = fs.createReadStream(entry.filePath, { start, end });
        res.on('close', () => stream.destroy());
        stream.on('error', () => {
          if (!res.headersSent) res.status(500).end();
        });
        stream.pipe(res);
        return true;
      }
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return true;
    }
  }

  res.status(200);
  res.setHeader('Content-Length', String(totalSize));
  const stream = fs.createReadStream(entry.filePath);
  res.on('close', () => stream.destroy());
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
  });
  stream.pipe(res);
  return true;
}
