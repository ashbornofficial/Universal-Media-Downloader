import type { Express } from "express";
import { validateUrl, normalizeInputUrl, detectPlatform } from "../validator";
import { buildResolveCacheKey, getCachedResult, setCachedResult, coalesceInFlight } from "../cache/responseCache";
import { classifyExtractionError } from "../providers/proxyHeaders";
import { extractMediaForPlatform } from "../engine/extractors";
import { verifyDeliveryToken } from "../security/cryptoTokens";
import { sanitizeAndSecureExtractionResult, sanitizeSecurityError } from "../security/sanitizer";
import { warmVideoStreamHead } from "../delivery/streamProxy";
import { extractSpotify } from "../services/spotify";
import { extractionLimiter } from "../security/rateLimiter";
import { log } from "../logger";

/** Remove duplicate items (same URL / id) from carousels and playlists. */
function dedupeExtractorMedia(result: any): any {
  if (!result || typeof result !== "object") return result;

  if (Array.isArray(result.media) && result.media.length > 0) {
    const seenKeys = new Set<string>();
    const deduplicatedMedia: any[] = [];

    for (let i = 0; i < result.media.length; i++) {
      const item = result.media[i];
      if (!item || typeof item !== "object") continue;

      const directId = item.id || item.mediaId || item.pk || item.child_id;
      const idx = item.index !== undefined ? item.index : i;
      const rawUrl = item.url || item.downloadUrl || item.mediaUrl || "";

      let key = "";
      if (rawUrl) {
        key = `url:${rawUrl}`;
      } else if (directId) {
        key = `id:${directId}`;
      } else {
        key = `idx:${idx}`;
      }

      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        deduplicatedMedia.push({
          ...item,
          index: deduplicatedMedia.length
        });
      }
    }

    result.media = deduplicatedMedia;
  }

  return result;
}

export function registerDownloadRoutes(app: Express): void {
  // Browsers/bots that GET this endpoint get a helpful message instead of a 404.
  app.get("/api/download", (_req, res) => {
    res.status(405).json({
      success: false,
      message: "This endpoint requires a POST request with a JSON body containing a 'url' field."
    });
  });

  // Fast multi-platform extraction with URL-expiry-aware caching and in-flight de-duplication.
  app.post("/api/download", extractionLimiter, async (req, res) => {
    const startTime = Date.now();
    const rawUrl = req.body?.url;
    if (!rawUrl || typeof rawUrl !== "string" || rawUrl.length > 2048) {
      return res.status(400).json({
        success: false,
        code: "INVALID_URL",
        error: "URL is required",
        message: "Please paste a valid social media link."
      });
    }

    const normalizedUrl = normalizeInputUrl(rawUrl);
    if (!validateUrl(normalizedUrl)) {
      return res.status(400).json({
        success: false,
        code: "INVALID_URL",
        error: "Invalid URL format. Please paste a valid public link from TikTok, Instagram, YouTube, X, Facebook, Pinterest, Reddit, Threads, Snapchat, LinkedIn, or Spotify.",
        message: "Invalid URL format. Please paste a valid public link."
      });
    }

    const platform = detectPlatform(normalizedUrl);
    const cacheKey = buildResolveCacheKey(normalizedUrl, platform);

    // 1. Check URL-expiry-aware in-memory LRU cache
    const cached = getCachedResult(cacheKey);
    if (cached) {
      if (cached.mediaType === "video" && typeof cached.url === "string") {
        try {
          const parsedCached = new URL(cached.url, "http://127.0.0.1");
          const tok = parsedCached.searchParams.get("token");
          if (tok && tok.startsWith("dt_")) {
            const ver = verifyDeliveryToken(tok);
            if (ver.valid && ver.payload?.url) {
              await warmVideoStreamHead(ver.payload.url, 1_500);
            }
          }
        } catch {}
      }
      res.setHeader("X-Cache", "HIT");
      res.setHeader("X-Response-Time", `${Date.now() - startTime}ms`);
      return res.json(cached);
    }

    try {
      // 2. Coalesce simultaneous identical requests
      const resolvedPayload = await coalesceInFlight(cacheKey, async () => {
        if (platform === "spotify") {
          const spotifyResult = await extractSpotify(normalizedUrl);
          if (!spotifyResult || !spotifyResult.success) {
            throw new Error(
              spotifyResult?.message ||
                "Spotify extraction failed. Please verify the track or playlist link is public."
            );
          }
          return dedupeExtractorMedia(spotifyResult);
        }

        const extracted = await extractMediaForPlatform(normalizedUrl, platform);
        return dedupeExtractorMedia(extracted);
      });

      // 2.5 Pre-buffer initial MP4 header (ftyp + complete moov + 512KB mdat) in RAM so <video> preview plays in <5ms!
      if (resolvedPayload?.mediaType === "video" && typeof resolvedPayload.url === "string") {
        await warmVideoStreamHead(resolvedPayload.url, 2_400);
      } else if (Array.isArray(resolvedPayload?.media)) {
        const firstVideo = resolvedPayload.media.find((m: any) => m?.type === "video" && typeof m?.url === "string");
        if (firstVideo?.url) {
          warmVideoStreamHead(firstVideo.url, 1).catch(() => {});
        }
      }

      // 3. Encrypt and wrap media URLs into short-lived, signed delivery tokens
      const securedPayload = sanitizeAndSecureExtractionResult(resolvedPayload, platform);

      setCachedResult(cacheKey, securedPayload);
      res.setHeader("X-Cache", "MISS");
      res.setHeader("X-Response-Time", `${Date.now() - startTime}ms`);
      return res.json(securedPayload);
    } catch (error: any) {
      const sanitized = sanitizeSecurityError(error);
      const classified = classifyExtractionError(error?.message, normalizedUrl);
      const status =
        classified.code === "INVALID_URL"
          ? 400
          : classified.code === "RATE_LIMITED"
          ? 429
          : classified.code === "TIMEOUT"
          ? 504
          : 422;
      res.setHeader("X-Response-Time", `${Date.now() - startTime}ms`);
      log.warn("Extraction failed", { platform, code: classified.code, status });
      return res.status(status).json({
        success: false,
        error: sanitized.message || "Could not extract media from this link.",
        ...sanitized
      });
    }
  });

}
