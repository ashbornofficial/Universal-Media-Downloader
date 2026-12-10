import https from "https";
import http from "http";
import path from "path";
import { URL } from "url";
import { Transform } from "stream";
import { isSafeUpstreamUrl } from "../security/ssrfGuard";
import { safeHttpAgent, safeHttpsAgent } from "../security/safeHttp";
import { getMediaReferer } from "../providers/proxyHeaders";
import { resolveYouTubeVideoStream } from "../engine/extractors";
import { serveLocalAudioFromUrl } from "../services/localAudio";
import { log } from "../logger";

/**
 * Upstream media streaming: Range-aware proxying with redirect validation, MP4 "head" pre-buffering
 * for instant <video> previews, and optional throttling.
 * (Moved out of the old monolithic server.ts; behaviour preserved, caches now bounded + swept.)
 */

class ThrottleStream extends Transform {
  private bytesPassed = 0;
  private startTime = Date.now();
  private maxBytesPerSecond: number;

  constructor(maxBytesPerSecond: number) {
    super();
    this.maxBytesPerSecond = maxBytesPerSecond;
  }

  _transform(chunk: any, encoding: string, callback: Function) {
    this.bytesPassed += chunk.length;

    const now = Date.now();
    const elapsed = (now - this.startTime) / 1000;
    const expectedBytes = elapsed * this.maxBytesPerSecond;

    if (this.bytesPassed > expectedBytes) {
      const waitTime = ((this.bytesPassed - expectedBytes) / this.maxBytesPerSecond) * 1000;
      setTimeout(() => {
        this.push(chunk);
        callback();
      }, waitTime);
    } else {
      this.push(chunk);
      callback();
    }
  }
}

const redirectTargetCache = new Map<string, { target: string; expiresAt: number }>();

interface VideoHeadEntry {
  originalUrl: string;
  finalUrl: string;
  contentType: string;
  totalSize: number;
  playableThreshold: number;
  chunks: Buffer[];
  bufferedBytes: number;
  complete: boolean;
  failed: boolean;
  expiresAt: number;
  readyPromise: Promise<boolean>;
  completePromise: Promise<boolean>;
}

const videoHeadCache = new Map<string, VideoHeadEntry>();
const MAX_VIDEO_HEAD_ENTRIES = 16; // 16 x 5MB worst case = 80MB RAM
const MAX_REDIRECT_CACHE_ENTRIES = 500;
const MAX_IMAGE_CACHE_ENTRIES = 150;
const MAX_VIDEO_HEAD_BYTES = 5 * 1024 * 1024; // Pre-buffer up to 5MB in RAM (covers ftyp + large moov atom + initial mdat video frames)
const MAX_INLINE_CHUNK_BYTES = 4 * 1024 * 1024; // Cap open-ended inline Range chunks to 4MB (well below Cloud Run's 32MiB response limit)

function setRedirectTarget(key: string, target: string, ttlMs: number): void {
  if (redirectTargetCache.size >= MAX_REDIRECT_CACHE_ENTRIES) {
    const oldest = redirectTargetCache.keys().next().value;
    if (oldest) redirectTargetCache.delete(oldest);
  }
  redirectTargetCache.set(key, { target, expiresAt: Date.now() + ttlMs });
}

/** Periodically drop expired entries so idle caches release memory. Returns a stop function. */
export function startStreamCacheSweeper(intervalMs = 60_000): () => void {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of videoHeadCache) if (v.expiresAt <= now || v.failed) videoHeadCache.delete(k);
    for (const [k, v] of redirectTargetCache) if (v.expiresAt <= now) redirectTargetCache.delete(k);
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

// Inspects the initial MP4 box headers (ftyp, free, moov, mdat) in the first TCP packet
// to compute the exact byte offset where `moov` finishes + 512KB of `mdat` keyframes!
function getMp4PlayableThresholdBytes(firstChunk: Buffer, totalSize: number): number {
  const clampToMax = (val: number) => {
    const cap = totalSize > 0 ? Math.min(MAX_VIDEO_HEAD_BYTES, totalSize) : MAX_VIDEO_HEAD_BYTES;
    return Math.min(cap, Math.max(512 * 1024, val));
  };
  try {
    let offset = 0;
    while (offset + 8 <= firstChunk.length) {
      let boxSize = firstChunk.readUInt32BE(offset);
      const boxType = firstChunk.subarray(offset + 4, offset + 8).toString("ascii");
      if (boxSize === 1 && offset + 16 <= firstChunk.length) {
        boxSize = Number(firstChunk.readBigUInt64BE(offset + 8));
      }
      if (!Number.isFinite(boxSize) || boxSize < 8) break;
      if (boxType === "moov") {
        // Complete moov atom + 512KB of mdat video/audio frames so <video> plays in 0ms!
        return clampToMax(offset + boxSize + 512 * 1024);
      }
      if (boxType === "mdat") {
        return clampToMax(offset + 512 * 1024);
      }
      offset += boxSize;
    }
  } catch {}
  return clampToMax(512 * 1024);
}

export function warmVideoStreamHead(rawUrl: string, waitMsForPlayableHead = 2_200): Promise<boolean> {
  if (!rawUrl || typeof rawUrl !== "string") return Promise.resolve(false);

  // If it's a /api/youtube-dl route, resolve the underlying stream URL in the background and warm it
  if (rawUrl.startsWith("/api/youtube-dl")) {
    try {
      const parsedYt = new URL(rawUrl, "http://127.0.0.1");
      const vId = (parsedYt.searchParams.get("videoId") || "").replace(/[^a-zA-Z0-9_-]/g, "");
      const q = (parsedYt.searchParams.get("quality") || "360").replace(/[^0-9]/g, "") || "360";
      if (vId && vId.length === 11) {
        const p = resolveYouTubeVideoStream(vId, q, "video", 12_000, true)
          .then((resolvedUrl) => (resolvedUrl ? warmVideoStreamHead(resolvedUrl, waitMsForPlayableHead) : false))
          .catch(() => false);
        return Promise.race([
          p,
          new Promise<boolean>((r) => setTimeout(() => r(false), waitMsForPlayableHead))
        ]);
      }
    } catch {}
    return Promise.resolve(false);
  }

  if (!rawUrl.startsWith("http://") && !rawUrl.startsWith("https://")) {
    return Promise.resolve(false);
  }
  if (/\.(jpg|jpeg|png|webp|gif|mp3|m4a|m3u8)(\?|$)/i.test(rawUrl)) {
    return Promise.resolve(false);
  }
  if (!isSafeUpstreamUrl(rawUrl)) {
    return Promise.resolve(false);
  }

  const existing = videoHeadCache.get(rawUrl);
  if (existing && !existing.failed && existing.expiresAt > Date.now()) {
    if (existing.complete || existing.bufferedBytes >= existing.playableThreshold) {
      return Promise.resolve(true);
    }
    return Promise.race([
      existing.readyPromise,
      new Promise<boolean>((r) =>
        setTimeout(() => r(existing.bufferedBytes >= existing.playableThreshold), waitMsForPlayableHead)
      )
    ]);
  }

  let resolveReady!: (val: boolean) => void;
  const readyPromise = new Promise<boolean>((r) => {
    resolveReady = r;
  });

  let resolveComplete!: (val: boolean) => void;
  const completePromise = new Promise<boolean>((r) => {
    resolveComplete = r;
  });

  const entry: VideoHeadEntry = {
    originalUrl: rawUrl,
    finalUrl: rawUrl,
    contentType: "video/mp4",
    totalSize: 0,
    playableThreshold: 512 * 1024,
    chunks: [],
    bufferedBytes: 0,
    complete: false,
    failed: false,
    expiresAt: Date.now() + 15 * 60 * 1000,
    readyPromise,
    completePromise
  };

  if (videoHeadCache.size >= MAX_VIDEO_HEAD_ENTRIES) {
    const oldestKey = videoHeadCache.keys().next().value;
    if (oldestKey) videoHeadCache.delete(oldestKey);
  }
  videoHeadCache.set(rawUrl, entry);

  const fetchHeadWithRedirects = (currentUrl: string, redirectsLeft: number) => {
    if (redirectsLeft <= 0 || !isSafeUpstreamUrl(currentUrl)) {
      entry.failed = true;
      videoHeadCache.delete(rawUrl);
      resolveReady(false);
      resolveComplete(false);
      return;
    }

    try {
      const parsed = new URL(currentUrl);
      const isHttps = parsed.protocol === "https:";
      const client = isHttps ? https : http;
      const agent = isHttps ? safeHttpsAgent : safeHttpAgent;
      const referer = getMediaReferer(currentUrl);
      const isFbLookaside = parsed.hostname.toLowerCase().includes("fbsbx.com");

      const headers: Record<string, string> = {
        "User-Agent": isFbLookaside
          ? "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"
          : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept": "*/*",
        "Accept-Encoding": "identity",
        "Connection": "keep-alive",
        "Range": `bytes=0-${MAX_VIDEO_HEAD_BYTES - 1}`
      };
      if (referer) headers["Referer"] = referer;

      const req = client.get(parsed, { headers, agent, timeout: 12_000 }, (resp) => {
        if (
          resp.statusCode &&
          resp.statusCode >= 300 &&
          resp.statusCode < 400 &&
          resp.headers.location
        ) {
          let nextUrl = resp.headers.location;
          if (!nextUrl.startsWith("http")) {
            nextUrl = new URL(nextUrl, currentUrl).href;
          }
          resp.destroy();
          setRedirectTarget(rawUrl, nextUrl, 15 * 60 * 1000);
          entry.finalUrl = nextUrl;
          videoHeadCache.set(nextUrl, entry);
          fetchHeadWithRedirects(nextUrl, redirectsLeft - 1);
          return;
        }

        if (!resp.statusCode || resp.statusCode >= 400) {
          resp.destroy();
          entry.failed = true;
          videoHeadCache.delete(rawUrl);
          resolveReady(false);
          resolveComplete(false);
          return;
        }

        const ct = String(resp.headers["content-type"] || "video/mp4").toLowerCase();
        if (
          ct.includes("text/html") ||
          ct.includes("text/plain") ||
          ct.includes("application/json") ||
          ct.includes("application/xhtml")
        ) {
          resp.destroy();
          entry.failed = true;
          videoHeadCache.delete(rawUrl);
          resolveReady(false);
          resolveComplete(false);
          return;
        }

        entry.contentType = ct.includes("octet-stream")
          ? "video/mp4"
          : String(resp.headers["content-type"] || "video/mp4");

        const cr = String(resp.headers["content-range"] || "");
        const cl = Number(resp.headers["content-length"] || 0);
        if (resp.statusCode === 206 && cr) {
          const slashIdx = cr.lastIndexOf("/");
          if (slashIdx !== -1) {
            const totalStr = cr.slice(slashIdx + 1).trim();
            const parsedTotal = Number(totalStr);
            if (Number.isFinite(parsedTotal) && parsedTotal > 0) {
              entry.totalSize = parsedTotal;
            }
          }
          if (!/^bytes\s+0-/i.test(cr)) {
            resp.destroy();
            entry.failed = true;
            videoHeadCache.delete(rawUrl);
            resolveReady(false);
            resolveComplete(false);
            return;
          }
        } else if (resp.statusCode === 200 && cl > 0) {
          entry.totalSize = cl;
        }

        if (entry.totalSize <= 0) {
          resp.destroy();
          entry.failed = true;
          videoHeadCache.delete(rawUrl);
          resolveReady(false);
          resolveComplete(false);
          return;
        }

        let settledReady = false;
        let parsedMp4Header = false;
        resp.on("data", (chunk: Buffer) => {
          if (entry.failed) return;
          if (!parsedMp4Header && chunk.length >= 16) {
            parsedMp4Header = true;
            entry.playableThreshold = getMp4PlayableThresholdBytes(chunk, entry.totalSize);
          }

          const remainingRoom = MAX_VIDEO_HEAD_BYTES - entry.bufferedBytes;
          if (remainingRoom > 0) {
            const slice = chunk.length <= remainingRoom ? chunk : chunk.subarray(0, remainingRoom);
            entry.chunks.push(slice);
            entry.bufferedBytes += slice.length;
          }

          if (!settledReady && entry.bufferedBytes >= entry.playableThreshold) {
            settledReady = true;
            resolveReady(true);
          }

          if (entry.bufferedBytes >= MAX_VIDEO_HEAD_BYTES || entry.bufferedBytes >= entry.totalSize) {
            entry.complete = true;
            if (!settledReady) {
              settledReady = true;
              resolveReady(true);
            }
            resolveComplete(true);
            resp.destroy();
            req.destroy();
          }
        });

        resp.on("end", () => {
          entry.complete = true;
          if (!settledReady) {
            settledReady = true;
            resolveReady(entry.bufferedBytes > 0);
          }
          resolveComplete(entry.bufferedBytes > 0);
        });

        resp.on("error", () => {
          entry.complete = true;
          if (!settledReady) {
            settledReady = true;
            resolveReady(entry.bufferedBytes > 0);
          }
          resolveComplete(entry.bufferedBytes > 0);
        });
      });

      req.on("error", () => {
        entry.failed = true;
        videoHeadCache.delete(rawUrl);
        resolveReady(false);
        resolveComplete(false);
      });

      req.on("timeout", () => {
        req.destroy();
        if (entry.bufferedBytes === 0) {
          entry.failed = true;
          videoHeadCache.delete(rawUrl);
        } else {
          entry.complete = true;
        }
        resolveReady(entry.bufferedBytes > 0);
        resolveComplete(entry.bufferedBytes > 0);
      });
    } catch {
      entry.failed = true;
      videoHeadCache.delete(rawUrl);
      resolveReady(false);
      resolveComplete(false);
    }
  };

  fetchHeadWithRedirects(rawUrl, 4);

  return Promise.race([
    readyPromise,
    new Promise<boolean>((r) =>
      setTimeout(() => r(entry.bufferedBytes >= entry.playableThreshold), waitMsForPlayableHead)
    )
  ]);
}

// Robust download streaming helper supporting SSRF guard, Range requests, Referer headers, redirects, and client aborts
export async function pipeUrlStream(
  fileUrl: string,
  res: any,
  customFilename: string,
  inline = false,
  maxRedirects = 5,
  throttleMBps = 0,
  rangeHeader?: string
) {
  if (maxRedirects <= 0) {
    log.warn("Too many redirects while proxying media");
    return res.status(500).send("Too many redirects");
  }

  // Internal Spotify audio files are served straight from disk.
  if (fileUrl.startsWith("/api/local-audio")) {
    const served = serveLocalAudioFromUrl(res, fileUrl, { download: !inline, filename: customFilename || "spotify_track.mp3" });
    if (!served && !res.headersSent) res.status(404).send("File expired or not found");
    return;
  }

  try {
    let targetUrl = fileUrl;
    const cachedRedirect = redirectTargetCache.get(targetUrl);
    if (cachedRedirect && cachedRedirect.expiresAt > Date.now()) {
      targetUrl = cachedRedirect.target;
    }

    // ZERO-LATENCY RAM VIDEO HEAD RESPONDER:
    // Serves the pre-buffered MP4 header (`ftyp` + complete `moov` + initial `mdat` frames)
    // directly from RAM via immediate `res.end(slice)` in <2ms!
    // Never keeps a 40MB+ open stream (avoiding Google Cloud Run's 32MiB response limit & GFE buffering).
    if (inline && throttleMBps === 0) {
      let headEntry = videoHeadCache.get(fileUrl) || videoHeadCache.get(targetUrl);
      if (
        !headEntry &&
        (targetUrl.startsWith("http://") || targetUrl.startsWith("https://")) &&
        !/\.(jpg|jpeg|png|webp|gif|mp3|m4a|m3u8)(\?|$)/i.test(targetUrl)
      ) {
        await warmVideoStreamHead(targetUrl, 2_500);
        headEntry = videoHeadCache.get(fileUrl) || videoHeadCache.get(targetUrl);
      }

      if (headEntry && !headEntry.failed && headEntry.expiresAt > Date.now()) {
        if (!headEntry.complete && headEntry.bufferedBytes < headEntry.playableThreshold) {
          await Promise.race([
            headEntry.readyPromise,
            new Promise((r) => setTimeout(r, 3_000))
          ]);
        }

        if (headEntry.bufferedBytes > 0 && headEntry.totalSize > 0) {
          let start = 0;
          let requestedEnd = headEntry.totalSize - 1;
          let hasExplicitRange = false;

          if (rangeHeader) {
            const m = rangeHeader.match(/^bytes=(\d+)-(\d*)\s*$/i);
            if (m) {
              hasExplicitRange = true;
              start = Number(m[1]);
              if (m[2]) {
                requestedEnd = Math.min(Number(m[2]), headEntry.totalSize - 1);
              }
            }
          }

          // If the browser requests a range inside the 5MB head window while the background head fetch is finishing,
          // wait briefly for the single background connection rather than opening a competing CDN request.
          if (
            start > 0 &&
            start < MAX_VIDEO_HEAD_BYTES &&
            !headEntry.complete &&
            headEntry.bufferedBytes < Math.min(headEntry.totalSize, start + 512 * 1024)
          ) {
            await Promise.race([
              headEntry.completePromise,
              new Promise((r) => setTimeout(r, 1_500))
            ]);
          }

          if (
            start >= 0 &&
            start < headEntry.bufferedBytes &&
            (hasExplicitRange || headEntry.bufferedBytes >= headEntry.totalSize)
          ) {
            const fullBuf = Buffer.concat(headEntry.chunks, headEntry.bufferedBytes);
            const sliceEnd = Math.min(requestedEnd, fullBuf.length - 1);
            if (sliceEnd >= start) {
              const slice = fullBuf.subarray(start, sliceEnd + 1);
              res.socket?.setNoDelay?.(true);
              res.removeHeader("Pragma");
              res.removeHeader("Expires");
              res.setHeader("Accept-Ranges", "bytes");
              res.setHeader("Content-Disposition", "inline");
              res.setHeader("Content-Type", headEntry.contentType || "video/mp4");
              res.setHeader("Cache-Control", "public, max-age=3600");
              res.setHeader("X-Accel-Buffering", "no");

              if (hasExplicitRange || slice.length < headEntry.totalSize) {
                res.status(206);
                res.setHeader("Content-Range", `bytes ${start}-${sliceEnd}/${headEntry.totalSize}`);
              } else {
                res.status(200);
              }
              res.setHeader("Content-Length", String(slice.length));
              return res.end(slice);
            }
          }
        }
      }
    }

    if (!targetUrl.startsWith("http://") && !targetUrl.startsWith("https://")) {
      targetUrl = "https://" + targetUrl;
    }
    if (!isSafeUpstreamUrl(targetUrl)) {
      return res.status(400).json({ error: "Invalid or restricted upstream media URL" });
    }

    const parsedUrl = new URL(targetUrl);
    const isHttps = parsedUrl.protocol === "https:";
    const client = isHttps ? https : http;
    const agent = isHttps ? safeHttpsAgent : safeHttpAgent;
    const referer = getMediaReferer(targetUrl);

    const isFbLookaside = parsedUrl.hostname.toLowerCase().includes("fbsbx.com");
    const headers: Record<string, string> = {
      "User-Agent": isFbLookaside
        ? "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"
        : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      "Accept": "*/*",
      "Accept-Encoding": "identity",
      "Connection": "keep-alive"
    };
    if (referer) headers["Referer"] = referer;

    // For inline video preview playback, cap open-ended or large Range requests to MAX_INLINE_CHUNK_BYTES (4MB)
    // so responses NEVER exceed Google Cloud Run's 32MiB response limit and always complete quickly!
    let effectiveRangeHeader = rangeHeader;
    if (inline) {
      const knownTotal =
        (videoHeadCache.get(fileUrl) || videoHeadCache.get(targetUrl))?.totalSize || 0;
      if (rangeHeader) {
        const rm = rangeHeader.match(/^bytes=(\d+)-(\d*)\s*$/i);
        if (rm) {
          const rStart = Number(rm[1]);
          const rEndRaw = rm[2] ? Number(rm[2]) : rStart + MAX_INLINE_CHUNK_BYTES - 1;
          let rEnd = Math.min(rEndRaw, rStart + MAX_INLINE_CHUNK_BYTES - 1);
          if (knownTotal > 0) {
            rEnd = Math.min(rEnd, knownTotal - 1);
          }
          if (rEnd >= rStart) {
            effectiveRangeHeader = `bytes=${rStart}-${rEnd}`;
          }
        }
      }
    }
    if (effectiveRangeHeader) headers["Range"] = effectiveRangeHeader;

    res.socket?.setNoDelay?.(true);
    const requestOptions = { headers, agent };

    const request = client.get(parsedUrl, requestOptions, (response) => {
      if (
        response.statusCode &&
        response.statusCode >= 300 &&
        response.statusCode < 400 &&
        response.headers.location
      ) {
        let redirectUrl = response.headers.location;
        if (!redirectUrl.startsWith("http")) {
          redirectUrl = new URL(redirectUrl, targetUrl).href;
        }
        response.destroy();

        // Reject redirects to cookie policies or login walls
        const lowerRedirect = redirectUrl.toLowerCase();
        if (
          lowerRedirect.includes("/cookie") ||
          lowerRedirect.includes("consent.youtube.com") ||
          lowerRedirect.includes("consent.google.com") ||
          lowerRedirect.includes("/accounts/login") ||
          lowerRedirect.includes("/login") ||
          lowerRedirect.includes("checkpoint")
        ) {
          return res.status(403).json({
            success: false,
            error: "Error 403: Source server redirected to cookie consent or login."
          });
        }

        if (!isSafeUpstreamUrl(redirectUrl)) {
          return res.status(403).json({
            success: false,
            error: "Redirect to restricted host blocked"
          });
        }
        setRedirectTarget(fileUrl, redirectUrl, 10 * 60 * 1000);
        pipeUrlStream(redirectUrl, res, customFilename, inline, maxRedirects - 1, throttleMBps, rangeHeader);
        return;
      }

      if (response.statusCode && response.statusCode >= 400) {
        response.destroy();
        if (
          response.statusCode === 404 &&
          fileUrl.includes("ytimg.com") &&
          fileUrl.includes("maxresdefault") &&
          maxRedirects > 0
        ) {
          const fallbackThumb = fileUrl.replace("maxresdefault", "hqdefault");
          return pipeUrlStream(
            fallbackThumb,
            res,
            customFilename,
            inline,
            maxRedirects - 1,
            throttleMBps,
            rangeHeader
          );
        }
        return res.status(response.statusCode).json({
          success: false,
          error: `Error ${response.statusCode}: Failed to download media from upstream server.`
        });
      }

      const contentType = response.headers["content-type"] || "application/octet-stream";
      const ctLower = contentType.toLowerCase();
      if (
        ctLower.includes("text/html") ||
        ctLower.includes("text/plain") ||
        ctLower.includes("application/json") ||
        ctLower.includes("application/xhtml+xml") ||
        ctLower.includes("svg") ||
        ctLower.includes("xml") ||
        ctLower.includes("javascript")
      ) {
        response.destroy();
        return res.status(403).json({
          success: false,
          error: "Error 403: Link expired or access denied by source server."
        });
      }
      const contentLength = response.headers["content-length"];
      const contentRange = response.headers["content-range"];

      let ext = "mp4";
      if (ctLower.includes("image/jpeg") || ctLower.includes("image/jpg")) {
        ext = "jpg";
      } else if (ctLower.includes("image/png")) {
        ext = "png";
      } else if (ctLower.includes("image/webp")) {
        ext = "webp";
      } else if (ctLower.includes("image/gif")) {
        ext = "gif";
      } else if (ctLower.includes("audio/mpeg") || ctLower.includes("audio/mp3") || ctLower.includes("audio/mp4")) {
        ext = "mp3";
      } else if (ctLower.includes("video/mp4") || ctLower.includes("application/mp4")) {
        ext = "mp4";
      } else if (customFilename.toLowerCase().endsWith(".jpg") || customFilename.toLowerCase().endsWith(".jpeg")) {
        ext = "jpg";
      } else if (customFilename.toLowerCase().endsWith(".png")) {
        ext = "png";
      } else if (customFilename.toLowerCase().endsWith(".gif")) {
        ext = "gif";
      } else if (customFilename.toLowerCase().endsWith(".mp3")) {
        ext = "mp3";
      }

      let filename = customFilename || "download";
      const validMediaExts = [".mp4", ".jpg", ".jpeg", ".png", ".gif", ".webp", ".mp3", ".m4a", ".webm"];
      const currentExt = path.extname(filename).toLowerCase();
      if (!validMediaExts.includes(currentExt)) {
        filename = `${filename.replace(/\.[a-z0-9]+$/i, "")}.${ext}`;
      }

      filename = filename.replace(/[^a-zA-Z0-9_.-]/g, "_");

      res.setHeader("Accept-Ranges", "bytes");

      const encodedFilename = encodeURIComponent(filename.replace(/[\r\n]+/g, ""))
        .replace(/['()]/g, escape)
        .replace(/\*/g, "%2A");
      const safeFilename = filename.replace(/[^a-zA-Z0-9_.-]/g, "_");
      const disposition = inline ? "inline" : `attachment; filename="${safeFilename}"; filename*=UTF-8''${encodedFilename}`;
      res.setHeader("Content-Disposition", disposition);

      let finalContentType = contentType;
      const isGenericUpstreamType =
        !ctLower ||
        ctLower.includes("application/octet-stream") ||
        ctLower.includes("binary/octet-stream");
      if (isGenericUpstreamType) {
        if (filename.toLowerCase().endsWith(".mp3")) {
          finalContentType = "audio/mpeg";
        } else if (filename.toLowerCase().endsWith(".mp4")) {
          finalContentType = "video/mp4";
        } else if (filename.toLowerCase().endsWith(".jpg") || filename.toLowerCase().endsWith(".jpeg")) {
          finalContentType = "image/jpeg";
        } else if (filename.toLowerCase().endsWith(".png")) {
          finalContentType = "image/png";
        } else if (filename.toLowerCase().endsWith(".webp")) {
          finalContentType = "image/webp";
        } else if (filename.toLowerCase().endsWith(".gif")) {
          finalContentType = "image/gif";
        }
      }
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.setHeader("Cache-Control", inline ? "public, max-age=3600" : "private, max-age=300");
      res.setHeader("X-Accel-Buffering", "no");

      res.setHeader("Content-Type", finalContentType);
      // Defence in depth: proxied bytes are media, never a document that may run script on our origin.
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      if (contentLength) {
        res.setHeader("Content-Length", contentLength);
      }
      if (contentRange) {
        res.setHeader("Content-Range", contentRange);
      }
      if (response.statusCode === 206 && contentRange) {
        res.status(206);
      }

      if (typeof res.flushHeaders === "function") {
        res.flushHeaders();
      }

      response.on("error", () => {
        response.destroy();
      });

      res.on("close", () => {
        response.destroy();
        request.destroy();
      });

      if (throttleMBps > 0) {
        const bytesPerSecond = throttleMBps * 1024 * 1024;
        const throttler = new ThrottleStream(bytesPerSecond);
        response.pipe(throttler).pipe(res);
      } else {
        response.pipe(res);
      }
    });

    request.on("error", () => {
      request.destroy();
      if (!res.headersSent) {
        res.status(502).json({ error: "Failed to connect to upstream media server" });
      }
    });

    res.on("close", () => {
      request.destroy();
    });
  } catch (err: any) {
    if (!res.headersSent) {
      res.status(500).json({ error: "Stream initialization failed" });
    }
  }
}
