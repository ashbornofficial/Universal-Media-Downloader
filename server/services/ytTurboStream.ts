import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import type { Writable } from 'node:stream';
import type { Request, Response } from 'express';
import { log } from '../logger';
import { isSafeUpstreamUrl } from '../security/ssrfGuard';

/**
 * Turbo YouTube live streaming & parallel-chunk muxing engine.
 *
 * Why this is 5x–15x faster than sequential single-stream or disk-first downloads:
 * - YouTube throttles single full-file GET requests on googlevideo.com to ~250 KB/s,
 *   but delivers 5–15 MB/s when fetched in parallel `&range=start-end` chunks.
 * - Instead of downloading the entire video to server disk and rewriting it before
 *   sending byte #1 to the browser, we fetch ordered parallel chunks into a live
 *   FFmpeg pipe (`-c copy` fragmented MP4 or live `libmp3lame` MP3) and stream directly
 *   into the HTTP response with immediate header flush (<1s download start!).
 *
 * Security invariants:
 * - Never invokes a shell (`shell: false`).
 * - Validates every streamId (`/^[a-f0-9]{24}$/`), upstream URL (`isSafeUpstreamUrl`),
 *   and bitrate before starting.
 * - Strict concurrency cap, chunk size limits, memory backpressure, and instant abort
 *   on client disconnect so no orphan FFmpeg processes or fetches can linger.
 */

export const ANDROID_VR_UA =
  'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12; en_US; Quest 3; Build/SQ3A.220605.009.A1; Cronet/132.0.6808.3)';

const VALID_STREAM_ID_RE = /^[a-f0-9]{24}$/;
const MAX_REGISTRY_ENTRIES = 250;
const REGISTRY_TTL_MS = 20 * 60 * 1000;
const MAX_CONCURRENT_STREAMS = 8;
const MAX_TOTAL_BYTES = 800 * 1024 * 1024; // 800 MB safety cap

export interface TurboStreamSpec {
  id: string;
  videoId: string;
  type: 'video' | 'audio';
  quality: number;
  ext: 'mp4' | 'mp3';
  /** Progressive (already muxed) MP4 URL (e.g. 360p itag 18) */
  progressiveUrl?: string;
  progressiveBytes?: number;
  /** Separate adaptive video + audio URLs for live FFmpeg muxing */
  videoUrl?: string;
  videoBytes?: number;
  audioUrl?: string;
  audioBytes?: number;
  totalEstimatedBytes?: number;
  userAgent: string;
  expiresAt: number;
}

const streamRegistry = new Map<string, TurboStreamSpec>();
let activeTurboStreams = 0;

export function registerTurboStream(
  spec: Omit<TurboStreamSpec, 'id' | 'expiresAt'>
): TurboStreamSpec | null {
  const urlsToCheck = [spec.progressiveUrl, spec.videoUrl, spec.audioUrl].filter(
    (u): u is string => Boolean(u)
  );
  if (urlsToCheck.length === 0) return null;
  for (const u of urlsToCheck) {
    if (!isSafeUpstreamUrl(u)) return null;
  }

  const totalBytes =
    (spec.progressiveBytes || 0) + (spec.videoBytes || 0) + (spec.audioBytes || 0);
  if (totalBytes > MAX_TOTAL_BYTES) return null;

  if (streamRegistry.size >= MAX_REGISTRY_ENTRIES) {
    const oldest = streamRegistry.keys().next().value;
    if (oldest) streamRegistry.delete(oldest);
  }

  const id = crypto.randomBytes(12).toString('hex');
  const full: TurboStreamSpec = {
    ...spec,
    id,
    expiresAt: Date.now() + REGISTRY_TTL_MS,
  };
  streamRegistry.set(id, full);
  return full;
}

export function findTurboStream(streamId: string): TurboStreamSpec | null {
  if (!VALID_STREAM_ID_RE.test(streamId)) return null;
  const entry = streamRegistry.get(streamId);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (entry) streamRegistry.delete(streamId);
    return null;
  }
  return entry;
}

export function startTurboStreamSweeper(intervalMs = 120_000): () => void {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of streamRegistry) {
      if (v.expiresAt <= now) streamRegistry.delete(k);
    }
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

function buildRangeUrl(baseUrl: string, start: number, end: number): string {
  // googlevideo.com natively handles `&range=start-end` without triggering CORS/preflight quirks
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}range=${start}-${end}`;
}

async function fetchChunkWithRetry(
  url: string,
  start: number,
  end: number,
  userAgent: string,
  signal: AbortSignal
): Promise<Buffer> {
  const rangeUrl = buildRangeUrl(url, start, end);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal.aborted) throw new Error('Aborted');
    try {
      const reqCtrl = new AbortController();
      const timer = setTimeout(() => reqCtrl.abort(), 18_000);
      const onParentAbort = () => reqCtrl.abort();
      signal.addEventListener('abort', onParentAbort, { once: true });
      try {
        const res = await fetch(rangeUrl, {
          signal: reqCtrl.signal,
          headers: { 'User-Agent': userAgent },
        });
        if (!res.ok && res.status !== 206) {
          throw new Error(`HTTP ${res.status}`);
        }
        const ab = await res.arrayBuffer();
        return Buffer.from(ab);
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', onParentAbort);
      }
    } catch (err) {
      lastErr = err;
      if (signal.aborted) throw err;
      await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Chunk fetch failed');
}

interface PumpOptions {
  concurrency: number;
  chunkSize: number;
  firstChunkSize: number;
  userAgent: string;
  signal: AbortSignal;
  endWritable?: boolean;
}

/**
 * Downloads `url` in parallel Range chunks while writing them strictly IN ORDER to `writable`
 * with bounded lookahead memory and proper Node stream drain backpressure.
 */
async function pumpParallelChunks(
  url: string,
  totalBytes: number,
  writable: Writable,
  opts: PumpOptions
): Promise<void> {
  const { concurrency, chunkSize, firstChunkSize, userAgent, signal, endWritable = true } = opts;

  // If Content-Length wasn't known (rare), stream directly in one request
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
    const res = await fetch(url, { signal, headers: { 'User-Agent': userAgent } });
    if (!res.ok || !res.body) throw new Error(`Stream fetch HTTP ${res.status}`);
    const reader = res.body.getReader();
    try {
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0 && !writable.destroyed) {
          if (!writable.write(Buffer.from(value))) {
            await new Promise<void>((r) => writable.once('drain', r));
          }
        }
      }
    } finally {
      reader.releaseLock();
      if (endWritable && !writable.destroyed) writable.end();
    }
    return;
  }

  const ranges: Array<[number, number]> = [];
  if (totalBytes <= firstChunkSize) {
    ranges.push([0, totalBytes - 1]);
  } else {
    ranges.push([0, firstChunkSize - 1]);
    for (let s = firstChunkSize; s < totalBytes; s += chunkSize) {
      ranges.push([s, Math.min(s + chunkSize - 1, totalBytes - 1)]);
    }
  }

  const ready = new Map<number, Buffer>();
  let nextFetch = 0;
  let nextWrite = 0;
  let flushing = false;
  let failed: unknown = null;
  let settleDone!: () => void;
  let rejectDone!: (err: unknown) => void;
  const donePromise = new Promise<void>((res, rej) => {
    settleDone = res;
    rejectDone = rej;
  });

  const maxBufferedChunks = Math.max(concurrency + 2, 6);

  const flush = async () => {
    if (flushing) return;
    flushing = true;
    try {
      while (!signal.aborted && !failed && ready.has(nextWrite)) {
        const buf = ready.get(nextWrite)!;
        ready.delete(nextWrite);
        nextWrite++;
        if (writable.destroyed) break;
        const ok = writable.write(buf);
        if (!ok && !writable.destroyed && !signal.aborted) {
          await new Promise<void>((r) => {
            const onDrain = () => {
              cleanup();
              r();
            };
            const onClose = () => {
              cleanup();
              r();
            };
            const cleanup = () => {
              writable.off('drain', onDrain);
              writable.off('close', onClose);
              writable.off('error', onClose);
            };
            writable.once('drain', onDrain);
            writable.once('close', onClose);
            writable.once('error', onClose);
          });
        }
      }
      if (!failed && (nextWrite >= ranges.length || signal.aborted || writable.destroyed)) {
        if (endWritable && !writable.destroyed) writable.end();
        settleDone();
      }
    } catch (err) {
      failed = err;
      rejectDone(err);
    } finally {
      flushing = false;
    }
  };

  const worker = async () => {
    while (!signal.aborted && !failed) {
      // Bound in-memory ahead buffer so slow clients never bloat server RAM
      while (!signal.aborted && !failed && nextFetch - nextWrite >= maxBufferedChunks) {
        await new Promise((r) => setTimeout(r, 15));
      }
      if (signal.aborted || failed) return;
      const idx = nextFetch++;
      if (idx >= ranges.length) return;
      const [start, end] = ranges[idx];
      try {
        const buf = await fetchChunkWithRetry(url, start, end, userAgent, signal);
        if (signal.aborted || failed) return;
        ready.set(idx, buf);
        void flush();
      } catch (err) {
        if (!failed) {
          failed = err;
          rejectDone(err);
        }
        return;
      }
    }
  };

  const workerCount = Math.min(concurrency, ranges.length);
  await Promise.all([
    donePromise,
    ...Array.from({ length: workerCount }, () => worker()),
  ]);
}

function sanitizeAttachmentName(raw: string | undefined, ext: 'mp4' | 'mp3'): {
  safeAscii: string;
  encoded: string;
} {
  const base = (raw || `youtube_media.${ext}`)
    .replace(/[\r\n]+/g, '')
    .replace(/[^a-zA-Z0-9_.-]/g, '_');
  const finalName = base.toLowerCase().endsWith(`.${ext}`)
    ? base
    : `${base.replace(/\.[a-z0-9]+$/i, '')}.${ext}`;
  const encoded = encodeURIComponent(finalName)
    .replace(/['()]/g, escape)
    .replace(/\*/g, '%2A');
  return { safeAscii: finalName, encoded };
}

/**
 * Streams a registered `TurboStreamSpec` straight to the HTTP response with immediate
 * header flush, parallel chunk downloading, and zero-disk-wait live FFmpeg muxing/transcoding.
 */
export async function serveTurboStream(
  req: Request,
  res: Response,
  spec: TurboStreamSpec,
  options: { inline?: boolean; filename?: string } = {}
): Promise<void> {
  if (activeTurboStreams >= MAX_CONCURRENT_STREAMS) {
    if (!res.headersSent) {
      res.status(503).json({ success: false, error: 'Server is busy processing downloads. Please retry in a few seconds.' });
    }
    return;
  }

  activeTurboStreams++;
  const abortCtrl = new AbortController();
  let childProc: ReturnType<typeof spawn> | null = null;

  const cleanup = () => {
    if (!abortCtrl.signal.aborted) abortCtrl.abort();
    if (childProc && !childProc.killed) {
      try {
        childProc.kill('SIGKILL');
      } catch {
        /* ignore */
      }
    }
  };

  req.on('close', cleanup);
  res.on('close', cleanup);

  const { safeAscii, encoded } = sanitizeAttachmentName(
    options.filename || `youtube_${spec.videoId}_${spec.quality}${spec.ext === 'mp3' ? 'kbps.mp3' : 'p.mp4'}`,
    spec.ext
  );

  res.socket?.setNoDelay?.(true);
  res.setHeader('Content-Type', spec.ext === 'mp3' ? 'audio/mpeg' : 'video/mp4');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader(
    'Content-Disposition',
    options.inline
      ? 'inline'
      : `attachment; filename="${safeAscii}"; filename*=UTF-8''${encoded}`
  );
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Accel-Buffering', 'no');

  try {
    // ------------------------------------------------------------------
    // CASE 1: Progressive MP4 (e.g. 360p itag 18) — Direct parallel pump!
    // ------------------------------------------------------------------
    if (spec.type === 'video' && spec.progressiveUrl) {
      if (spec.progressiveBytes && spec.progressiveBytes > 0) {
        res.setHeader('Content-Length', String(spec.progressiveBytes));
      }
      res.status(200);
      res.flushHeaders?.();
      await pumpParallelChunks(spec.progressiveUrl, spec.progressiveBytes || 0, res, {
        concurrency: 8,
        chunkSize: 2 * 1024 * 1024,
        firstChunkSize: 192 * 1024,
        userAgent: spec.userAgent,
        signal: abortCtrl.signal,
        endWritable: true,
      });
      return;
    }

    // ------------------------------------------------------------------
    // CASE 2: MP3 Audio — Parallel M4A pump -> live FFmpeg libmp3lame pipe!
    // ------------------------------------------------------------------
    if (spec.type === 'audio' && spec.audioUrl) {
      const bitrate = [320, 192, 128].includes(spec.quality) ? spec.quality : 128;
      res.status(200);
      res.flushHeaders?.();

      const ff = spawn(
        'ffmpeg',
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-probesize',
          '64k',
          '-analyzeduration',
          '100000',
          '-i',
          'pipe:0',
          '-vn',
          '-c:a',
          'libmp3lame',
          '-b:a',
          `${bitrate}k`,
          '-f',
          'mp3',
          'pipe:1',
        ],
        { shell: false, stdio: ['pipe', 'pipe', 'pipe'] }
      );
      childProc = ff;

      ff.stdin.on('error', () => {});
      ff.stderr.on('data', () => {});
      ff.stdout.pipe(res);

      const exitP = new Promise<void>((resolve) => {
        ff.once('close', () => resolve());
        ff.once('error', () => resolve());
      });

      await Promise.all([
        pumpParallelChunks(spec.audioUrl, spec.audioBytes || 0, ff.stdin, {
          concurrency: 6,
          chunkSize: 1024 * 1024,
          firstChunkSize: 192 * 1024,
          userAgent: spec.userAgent,
          signal: abortCtrl.signal,
          endWritable: true,
        }).catch(() => {
          try {
            ff.stdin.end();
          } catch {}
        }),
        exitP,
      ]);
      if (!res.writableEnded) res.end();
      return;
    }

    // ------------------------------------------------------------------
    // CASE 3: HD/4K Adaptive MP4 — Dual parallel pump -> live FFmpeg copy mux!
    // ------------------------------------------------------------------
    if (spec.type === 'video' && spec.videoUrl && spec.audioUrl) {
      res.status(200);
      res.flushHeaders?.();

      const ff = spawn(
        'ffmpeg',
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-probesize',
          '64k',
          '-analyzeduration',
          '100000',
          '-i',
          'pipe:3',
          '-probesize',
          '64k',
          '-analyzeduration',
          '100000',
          '-i',
          'pipe:4',
          '-map',
          '0:v:0',
          '-map',
          '1:a:0',
          '-c',
          'copy',
          '-f',
          'mp4',
          '-movflags',
          'frag_keyframe+empty_moov+default_base_moof',
          'pipe:1',
        ],
        { shell: false, stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] }
      );
      childProc = ff;

      const videoPipe = ff.stdio[3] as Writable;
      const audioPipe = ff.stdio[4] as Writable;
      videoPipe.on('error', () => {});
      audioPipe.on('error', () => {});
      ff.stderr.on('data', () => {});
      ff.stdout.pipe(res);

      const exitP = new Promise<void>((resolve) => {
        ff.once('close', () => resolve());
        ff.once('error', () => resolve());
      });

      await Promise.all([
        pumpParallelChunks(spec.videoUrl, spec.videoBytes || 0, videoPipe, {
          concurrency: 8,
          chunkSize: 3 * 1024 * 1024,
          firstChunkSize: 192 * 1024,
          userAgent: spec.userAgent,
          signal: abortCtrl.signal,
          endWritable: true,
        }).catch(() => {
          try {
            videoPipe.end();
          } catch {}
        }),
        pumpParallelChunks(spec.audioUrl, spec.audioBytes || 0, audioPipe, {
          concurrency: 4,
          chunkSize: 1024 * 1024,
          firstChunkSize: 192 * 1024,
          userAgent: spec.userAgent,
          signal: abortCtrl.signal,
          endWritable: true,
        }).catch(() => {
          try {
            audioPipe.end();
          } catch {}
        }),
        exitP,
      ]);

      if (!res.writableEnded) res.end();
      return;
    }

    if (!res.headersSent) {
      res.status(404).json({ success: false, error: 'Stream source unavailable' });
    }
  } catch (err) {
    if (!abortCtrl.signal.aborted) {
      log.warn('Turbo YouTube stream error', { videoId: spec.videoId, quality: spec.quality, type: spec.type }, err);
    }
    if (!res.headersSent) {
      res.status(502).json({ success: false, error: 'Stream interrupted' });
    } else if (!res.writableEnded) {
      res.end();
    }
  } finally {
    cleanup();
    activeTurboStreams = Math.max(0, activeTurboStreams - 1);
  }
}
