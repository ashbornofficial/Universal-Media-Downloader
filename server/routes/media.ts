import fs from "node:fs";
import axios from "axios";
import type { Express, Request } from "express";
import type { AppConfig } from "../config";
import { log } from "../logger";
import {
  isDirectAttachmentCdnUrl,
  prepareYouTubeDownload,
  resolveYouTubeVideoStream,
} from "../engine/extractors";
import {
  estimateYouTubeSize,
  formatMediaSize,
  getCachedYouTubeStreamSizeInfo,
} from "../engine/youtubeEngine";
import { getMediaReferer } from "../providers/proxyHeaders";
import { createDeliveryToken, verifyDeliveryToken } from "../security/cryptoTokens";
import { isAllowedRawProxyUrl } from "../security/proxyPolicy";
import { readBodyCapped, safeFetch } from "../security/safeHttp";
import { isSafeUpstreamUrl } from "../security/ssrfGuard";
import { pipeUrlStream, warmVideoStreamHead } from "../delivery/streamProxy";
import { streamThroughFfmpeg } from "../services/ffmpegStream";
import { findLocalAudio, handleLocalAudioRequest, serveLocalAudioFromUrl } from "../services/localAudio";
import { findYtDlpFile, serveYtDlpLocalFile } from "../services/ytdlp";
import { findTurboStream, serveTurboStream } from "../services/ytTurboStream";
import { deliveryLimiter, generalApiLimiter } from "../security/rateLimiter";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_CACHE_MAX_ENTRIES = 150;
const IMAGE_CACHE_MAX_ENTRY_BYTES = 1_500_000;
const IMAGE_CACHE_TTL_MS = 15 * 60 * 1000;

interface CachedImage {
  buffer: Buffer;
  contentType: string;
  expiresAt: number;
}

const imageCache = new Map<string, CachedImage>();
const imageInFlight = new Map<string, Promise<{ buffer: Buffer; contentType: string } | null>>();

/** Resolve `?token=` (signed) or `?url=` (policy-checked) into an upstream URL. */
function resolveUpstream(
  req: Request,
  config: AppConfig
): { url?: string; error?: { status: number; message: string }; fromToken: boolean; filename?: string } {
  const token = typeof req.query.token === "string" ? req.query.token : undefined;
  const rawUrl = typeof req.query.url === "string" ? req.query.url : undefined;

  if (token && token.startsWith("dt_")) {
    const verified = verifyDeliveryToken(token);
    if (!verified.valid || !verified.payload?.url) {
      return {
        fromToken: true,
        error: { status: 403, message: "Download reference has expired or is invalid. Please request a new download link." },
      };
    }
    return { url: verified.payload.url, fromToken: true, filename: verified.payload.filename };
  }

  if (!rawUrl) return { fromToken: false, error: { status: 400, message: "Missing url or token parameter" } };

  // A previous response may hand the client a relative proxy link; unwrap its token.
  if (rawUrl.startsWith("/api/proxy-download") || rawUrl.startsWith("/api/proxy-image")) {
    try {
      const inner = new URL(rawUrl, "http://localhost").searchParams.get("token");
      if (inner && inner.startsWith("dt_")) {
        const verified = verifyDeliveryToken(inner);
        if (verified.valid && verified.payload?.url) {
          return { url: verified.payload.url, fromToken: true, filename: verified.payload.filename };
        }
      }
    } catch {
      /* fall through */
    }
    return { fromToken: true, error: { status: 403, message: "Download reference has expired or is invalid." } };
  }

  if (rawUrl.startsWith("/api/local-audio") || rawUrl.startsWith("/api/yt-file") || rawUrl.startsWith("/api/yt-stream")) {
    return { url: rawUrl, fromToken: true };
  }

  if (!isAllowedRawProxyUrl(rawUrl, config)) {
    return { fromToken: false, error: { status: 403, message: "Forbidden upstream URL" } };
  }
  return { url: rawUrl, fromToken: false };
}

function isUnsafeImageType(contentType: string): boolean {
  return !/^image\/(?!svg)/i.test(contentType);
}

export function registerMediaRoutes(app: Express, config: AppConfig): void {
  // ---------------------------------------------------------------- Local yt-dlp prepared file delivery
  app.get("/api/yt-file", deliveryLimiter, (req, res) => {
    const fileId = String(req.query.id || "").trim();
    const inline = req.query.inline === "true" || req.query.inline === "1";
    const filename = typeof req.query.filename === "string" ? req.query.filename : undefined;
    const served = serveYtDlpLocalFile(req, res, fileId, { inline, filename });
    if (!served && !res.headersSent) {
      res.status(404).json({ success: false, error: "File expired or not found. Please request the download again." });
    }
  });

  // ---------------------------------------------------------------- Turbo live parallel-chunk YouTube stream
  app.get("/api/yt-stream", deliveryLimiter, async (req, res) => {
    const streamId = String(req.query.id || "").trim();
    const inline = req.query.inline === "true" || req.query.inline === "1";
    const filename = typeof req.query.filename === "string" ? req.query.filename : undefined;
    const spec = findTurboStream(streamId);
    if (!spec) {
      return res.status(404).json({ success: false, error: "Stream link expired. Please click download again." });
    }
    await serveTurboStream(req, res, spec, { inline, filename });
  });

  // ---------------------------------------------------------------- YouTube resolve + turbo/yt-dlp download
  app.get("/api/youtube-dl", deliveryLimiter, async (req, res) => {
    const videoId = String(req.query.videoId || "").replace(/[^a-zA-Z0-9_-]/g, "");
    const quality = String(req.query.quality || "720").replace(/[^0-9]/g, "") || "720";
    const type = req.query.type === "audio" ? "audio" : "video";
    const wantJson = req.query.json === "true" || req.query.json === "1";
    const inline = req.query.inline === "true" || req.query.inline === "1";
    const customFilename =
      (typeof req.query.filename === "string" && req.query.filename) ||
      `youtube_${videoId}_${quality}${type === "audio" ? "kbps.mp3" : "p.mp4"}`;

    if (!videoId || videoId.length !== 11) {
      return res.status(400).json({ success: false, error: "Invalid YouTube videoId" });
    }

    try {
      // Inline <video> preview fast-path: stream progressive MP4
      if (inline) {
        let previewUrl = await resolveYouTubeVideoStream(videoId, quality, type, 15_000, true);
        if (!previewUrl && type === "video" && quality !== "360") {
          previewUrl = await resolveYouTubeVideoStream(videoId, "360", "video", 10_000, true);
        }
        if (!previewUrl) {
          return res.status(502).json({ success: false, error: "Could not load YouTube video preview" });
        }
        const rangeHeader = typeof req.headers.range === "string" ? req.headers.range : undefined;
        if (type === "video") {
          await warmVideoStreamHead(previewUrl, 800);
        }
        return pipeUrlStream(previewUrl, res, customFilename, true, 5, 0, rangeHeader);
      }

      // Download path: Turbo live parallel stream FIRST, then optimized yt-dlp, then resilient fallback
      const prepared = await prepareYouTubeDownload(videoId, quality, type);
      if (!prepared) {
        return res.status(502).json({ success: false, error: "Could not download YouTube stream for this quality" });
      }

      if (prepared.kind === "turbo-stream") {
        if (wantJson) {
          return res.json({
            success: true,
            url: prepared.url,
            directAttachment: true,
            streaming: true,
            engine: "yt-turbo",
            size: prepared.sizeBytes ? formatMediaSize(prepared.sizeBytes) : undefined,
            bytes: prepared.sizeBytes,
            videoId,
            quality,
            type,
          });
        }
        await serveTurboStream(req, res, prepared.spec, {
          inline: false,
          filename: customFilename,
        });
        return;
      }

      if (prepared.kind === "local-file") {
        if (wantJson) {
          return res.json({
            success: true,
            url: prepared.url,
            directAttachment: true,
            localFile: true,
            engine: "yt-dlp",
            size: formatMediaSize(prepared.sizeBytes),
            bytes: prepared.sizeBytes,
            videoId,
            quality,
            type,
          });
        }
        const served = serveYtDlpLocalFile(req, res, prepared.fileId, {
          inline: false,
          filename: customFilename,
        });
        if (!served && !res.headersSent) {
          return res.status(500).json({ success: false, error: "Prepared file unavailable" });
        }
        return;
      }

      // Fallback remote URL path
      const downloadUrl = prepared.url;
      const directAttachment = prepared.directAttachment;

      if (wantJson) {
        const token = createDeliveryToken(downloadUrl, {
          platform: "youtube",
          mediaType: type,
          filename: customFilename,
          ttlMs: 30 * 60 * 1000,
        });
        return res.json({
          success: true,
          url: `/api/proxy-download?token=${token}`,
          directAttachment,
          engine: "fallback",
          videoId,
          quality,
          type,
        });
      }

      if (directAttachment) {
        res.removeHeader("Pragma");
        res.removeHeader("Expires");
        res.setHeader("Cache-Control", "public, max-age=3600");
        return res.redirect(302, downloadUrl);
      }

      const rangeHeader = typeof req.headers.range === "string" ? req.headers.range : undefined;
      return pipeUrlStream(downloadUrl, res, customFilename, false, 5, 0, rangeHeader);
    } catch (err) {
      log.warn("YouTube stream resolution failed", { videoId, quality, type }, err);
      return res.status(500).json({ success: false, error: "Failed to prepare YouTube download" });
    }
  });

  // ---------------------------------------------------------------- Lyrics (LRCLIB)
  app.get("/api/lyrics", generalApiLimiter, async (req, res) => {
    try {
      const trackName = String(req.query.track_name || req.query.title || "").slice(0, 200);
      const artistName = String(req.query.artist_name || req.query.artist || "").slice(0, 200);

      if (!trackName) {
        return res.status(400).json({ success: false, message: "Missing track name" });
      }

      let lyrics = "";
      let syncedLyrics = "";

      const queryUrl = `https://lrclib.net/api/search?track_name=${encodeURIComponent(trackName)}${
        artistName ? `&artist_name=${encodeURIComponent(artistName)}` : ""
      }`;
      const lyricsRes = await axios.get(queryUrl, { timeout: 6_000 });

      if (Array.isArray(lyricsRes.data) && lyricsRes.data.length > 0) {
        lyrics = lyricsRes.data[0].plainLyrics || "";
        syncedLyrics = lyricsRes.data[0].syncedLyrics || "";
      }

      return res.json({ success: true, lyrics, syncedLyrics });
    } catch (err) {
      log.warn("Lyrics fetch failed", {}, err);
      return res.status(500).json({ success: false, message: "Failed to fetch lyrics" });
    }
  });

  // ---------------------------------------------------------------- File size probe
  const FILE_SIZE_CACHE_MAX = 500;
  const FILE_SIZE_TTL_MS = 15 * 60 * 1000;
  const fileSizeCache = new Map<string, { size: string | null; bytes?: number; estimated?: boolean; expiresAt: number }>();
  const fileSizeInFlight = new Map<string, Promise<{ size: string | null; bytes?: number; estimated?: boolean }>>();

  const probeUpstreamBytes = async (targetUrl: string): Promise<number> => {
    if (!isSafeUpstreamUrl(targetUrl)) return 0;
    const referer = getMediaReferer(targetUrl);
    const baseHeaders: Record<string, string> = {
      "User-Agent": BROWSER_UA,
      ...(referer ? { Referer: referer } : {}),
    };

    // 1. Fast HEAD request first
    try {
      const { response } = await safeFetch(targetUrl, {
        method: "HEAD",
        timeoutMs: 4_000,
        headers: baseHeaders,
      });
      await response.body?.cancel().catch(() => {});
      const len = Number(response.headers.get("content-length") || 0);
      if (response.ok && Number.isFinite(len) && len > 0) {
        return len;
      }
    } catch {
      /* fall through to Range probe */
    }

    // 2. Fallback: GET with Range: bytes=0-0 (handles CDNs that block HEAD or omit Content-Length on HEAD)
    try {
      const { response } = await safeFetch(targetUrl, {
        method: "GET",
        timeoutMs: 4_500,
        headers: {
          ...baseHeaders,
          Range: "bytes=0-0",
        },
      });
      await response.body?.cancel().catch(() => {});

      const contentRange = response.headers.get("content-range") || "";
      const rangeMatch = contentRange.match(/\/(\d+)\s*$/);
      if (rangeMatch && rangeMatch[1]) {
        const total = Number(rangeMatch[1]);
        if (Number.isFinite(total) && total > 0) return total;
      }

      if (response.status === 200) {
        const len = Number(response.headers.get("content-length") || 0);
        if (Number.isFinite(len) && len > 0) return len;
      }
    } catch {
      /* ignore */
    }
    return 0;
  };

  app.get("/api/file-size", generalApiLimiter, async (req, res) => {
    const rawUrl = typeof req.query.url === "string" ? req.query.url : "";

    // Special internal routes: /api/yt-file, /api/youtube-dl, /api/spotify-resolve, /api/local-audio
    if (rawUrl.startsWith("/api/yt-file")) {
      try {
        const id = new URL(rawUrl, "http://localhost").searchParams.get("id") || "";
        const entry = findYtDlpFile(id);
        if (entry && entry.sizeBytes > 0) {
          return res.json({ size: formatMediaSize(entry.sizeBytes), bytes: entry.sizeBytes, estimated: false });
        }
      } catch {
        /* ignore */
      }
      return res.json({ size: null });
    }

    if (rawUrl.startsWith("/api/youtube-dl")) {
      try {
        const parsed = new URL(rawUrl, "http://localhost");
        const videoId = String(parsed.searchParams.get("videoId") || "").replace(/[^a-zA-Z0-9_-]/g, "");
        const quality = String(parsed.searchParams.get("quality") || "720").replace(/[^0-9]/g, "") || "720";
        const type = parsed.searchParams.get("type") === "audio" ? "audio" : "video";
        if (videoId.length === 11) {
          const info = getCachedYouTubeStreamSizeInfo(videoId, quality, type);
          if (info.exactBytes && info.exactBytes > 0) {
            return res.json({ size: formatMediaSize(info.exactBytes), bytes: info.exactBytes, estimated: false });
          }
          if (info.streamUrl) {
            const bytes = await probeUpstreamBytes(info.streamUrl);
            if (bytes > 0) {
              return res.json({ size: formatMediaSize(bytes), bytes, estimated: false });
            }
          }
          if (info.duration && info.duration > 0) {
            const est = estimateYouTubeSize(info.duration, quality, type);
            return res.json({ size: est || null, estimated: true });
          }
        }
      } catch {
        /* fall through */
      }
      return res.json({ size: null });
    }

    if (rawUrl.startsWith("/api/spotify-resolve")) {
      try {
        const parsed = new URL(rawUrl, "http://localhost");
        const durationMs = Number(parsed.searchParams.get("durationMs") || 0);
        if (Number.isFinite(durationMs) && durationMs > 0) {
          const est = estimateYouTubeSize(durationMs / 1000, 128, "audio");
          return res.json({ size: est || null, estimated: true });
        }
      } catch {
        /* ignore */
      }
      return res.json({ size: null });
    }

    if (rawUrl.startsWith("/api/local-audio")) {
      try {
        const id = new URL(rawUrl, "http://localhost").searchParams.get("id") || "";
        const file = findLocalAudio(id);
        if (file) {
          const bytes = fs.statSync(file).size;
          if (bytes > 0) {
            return res.json({ size: formatMediaSize(bytes), bytes, estimated: false });
          }
        }
      } catch {
        /* ignore */
      }
      return res.json({ size: null });
    }

    const target = resolveUpstream(req, config);
    if (!target.url || target.error || target.url.startsWith("/api/")) {
      return res.json({ size: null });
    }

    const cacheKey = target.url;
    const cached = fileSizeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ size: cached.size, bytes: cached.bytes, estimated: cached.estimated });
    }

    let pending = fileSizeInFlight.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        const bytes = await probeUpstreamBytes(cacheKey);
        const result = bytes > 0
          ? { size: formatMediaSize(bytes), bytes, estimated: false }
          : { size: null };
        if (fileSizeCache.size >= FILE_SIZE_CACHE_MAX) {
          const oldest = fileSizeCache.keys().next().value;
          if (oldest) fileSizeCache.delete(oldest);
        }
        fileSizeCache.set(cacheKey, {
          ...result,
          expiresAt: Date.now() + (bytes > 0 ? FILE_SIZE_TTL_MS : 60_000),
        });
        return result;
      })();
      fileSizeInFlight.set(cacheKey, pending);
      const current = pending;
      current.finally(() => {
        if (fileSizeInFlight.get(cacheKey) === current) fileSizeInFlight.delete(cacheKey);
      });
    }

    try {
      const resolved = await pending;
      return res.json(resolved);
    } catch {
      return res.json({ size: null });
    }
  });

  // ---------------------------------------------------------------- Image proxy
  app.get("/api/proxy-image", deliveryLimiter, async (req, res) => {
    const target = resolveUpstream(req, config);
    if (target.error || !target.url) {
      return res.status(target.error?.status ?? 400).send(target.error?.message ?? "Bad request");
    }
    const imageUrl = target.url;
    if (!isSafeUpstreamUrl(imageUrl)) {
      return res.status(400).send("Invalid or restricted image URL");
    }

    res.socket?.setNoDelay?.(true);

    const sendImage = (img: { buffer: Buffer; contentType: string }) => {
      res.setHeader("Content-Type", img.contentType);
      res.setHeader("Content-Length", String(img.buffer.length));
      res.setHeader("Cache-Control", "public, max-age=86400, immutable");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      return res.send(img.buffer);
    };

    const cached = imageCache.get(imageUrl);
    if (cached && cached.expiresAt > Date.now()) return sendImage(cached);

    // Coalesce concurrent requests for the same thumbnail (e.g. <video poster> + thumbnail card)
    let inFlight = imageInFlight.get(imageUrl);
    if (!inFlight) {
      inFlight = (async () => {
        const fetchOne = async (u: string) => {
          const referer = getMediaReferer(u);
          return safeFetch(u, {
            timeoutMs: 7_500,
            headers: {
              "User-Agent": BROWSER_UA,
              Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
              ...(referer ? { Referer: referer } : {}),
            },
          });
        };

        try {
          let { response } = await fetchOne(imageUrl);
          if (response.status === 404 && imageUrl.includes("ytimg.com") && imageUrl.includes("maxresdefault")) {
            ({ response } = await fetchOne(imageUrl.replace("maxresdefault", "hqdefault")));
          }
          if (!response.ok) {
            await response.body?.cancel().catch(() => {});
            return null;
          }

          const contentType = response.headers.get("content-type") || "image/jpeg";
          // Only real raster images: never relay HTML/SVG/JS from our own origin.
          if (isUnsafeImageType(contentType)) {
            await response.body?.cancel().catch(() => {});
            return null;
          }
          const buffer = await readBodyCapped(response, MAX_IMAGE_BYTES);
          if (!buffer || buffer.length === 0) return null;

          if (buffer.length <= IMAGE_CACHE_MAX_ENTRY_BYTES) {
            if (imageCache.size >= IMAGE_CACHE_MAX_ENTRIES) {
              const oldest = imageCache.keys().next().value;
              if (oldest) imageCache.delete(oldest);
            }
            imageCache.set(imageUrl, { buffer, contentType, expiresAt: Date.now() + IMAGE_CACHE_TTL_MS });
          }
          return { buffer, contentType };
        } catch {
          return null;
        }
      })();
      imageInFlight.set(imageUrl, inFlight);
      const current = inFlight;
      current.finally(() => {
        if (imageInFlight.get(imageUrl) === current) imageInFlight.delete(imageUrl);
      });
    }

    try {
      const resolved = await inFlight;
      if (!resolved) return res.status(404).send("Failed to fetch image");
      return sendImage(resolved);
    } catch {
      if (!res.headersSent) res.status(500).send("Error proxying image");
    }
  });

  // ---------------------------------------------------------------- Local (Spotify) audio
  app.get("/api/local-audio", deliveryLimiter, handleLocalAudioRequest);

  // ---------------------------------------------------------------- Generic download / stream proxy
  app.get("/api/proxy-download", deliveryLimiter, (req, res) => {
    const target = resolveUpstream(req, config);
    if (target.error || !target.url) {
      return res.status(target.error?.status ?? 400).json({ error: target.error?.message ?? "Bad request" });
    }
    const fileUrl = target.url;

    let customFilename = (typeof req.query.filename === "string" && req.query.filename) || "download";
    if ((!req.query.filename || req.query.filename === "download") && target.filename) {
      customFilename = target.filename;
    }
    const inline = req.query.inline === "true" || req.query.inline === "1";
    const extractAudio = req.query.extractAudio === "true" || req.query.extractAudio === "1";
    const mux = req.query.mux === "true" || req.query.mux === "1";

    const throttleRaw =
      req.query.throttle && req.query.throttle !== "unlimited" ? parseInt(String(req.query.throttle), 10) : 0;
    const throttleMBps = Number.isFinite(throttleRaw) ? Math.min(Math.max(throttleRaw, 0), 100) : 0;
    const rangeHeader = typeof req.headers.range === "string" ? req.headers.range : undefined;

    if (fileUrl.startsWith("/api/local-audio")) {
      const served = serveLocalAudioFromUrl(res, fileUrl, { download: !inline, filename: customFilename });
      if (!served && !res.headersSent) res.status(404).send("File expired or not found");
      return;
    }

    if (fileUrl.startsWith("/api/yt-file")) {
      const id = new URL(fileUrl, "http://localhost").searchParams.get("id") || "";
      const served = serveYtDlpLocalFile(req, res, id, { inline, filename: customFilename });
      if (!served && !res.headersSent) res.status(404).send("File expired or not found");
      return;
    }

    if (fileUrl.startsWith("/api/yt-stream")) {
      const id = new URL(fileUrl, "http://localhost").searchParams.get("id") || "";
      const spec = findTurboStream(id);
      if (!spec) {
        if (!res.headersSent) res.status(404).send("Stream expired or not found");
        return;
      }
      void serveTurboStream(req, res, spec, { inline, filename: customFilename });
      return;
    }

    if (!isSafeUpstreamUrl(fileUrl)) {
      return res.status(403).json({ error: "Forbidden upstream URL" });
    }

    // HLS (.m3u8) remuxing or MP4 -> MP3 audio extraction via ffmpeg
    if (extractAudio || mux || /\.m3u8(\?|$)/i.test(fileUrl)) {
      streamThroughFfmpeg(res, {
        inputUrl: fileUrl,
        mode: extractAudio ? "audio" : "mux",
        filename: customFilename,
        inline,
        maxConcurrent: config.maxFfmpegProcesses,
      });
      return;
    }

    if (!inline && throttleMBps === 0 && isDirectAttachmentCdnUrl(fileUrl)) {
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.setHeader("Cache-Control", "public, max-age=3600");
      return res.redirect(302, fileUrl);
    }

    pipeUrlStream(fileUrl, res, customFilename, inline, 5, throttleMBps, rangeHeader);
  });
}
