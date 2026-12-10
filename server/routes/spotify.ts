import crypto from "node:crypto";
import fs from "node:fs";
import axios from "axios";
import type { Express } from "express";
import { log } from "../logger";
import { resolveYouTubeVideoStream } from "../engine/extractors";
import { extractionLimiter } from "../security/rateLimiter";
import { isSafeUpstreamUrl } from "../security/ssrfGuard";
import { safeHttpAgent, safeHttpsAgent } from "../security/safeHttp";
import { getMediaReferer } from "../providers/proxyHeaders";
import { pipeUrlStream } from "../delivery/streamProxy";
import { audioFilePath, initAudioDir } from "../services/localAudio";
import { ytDlpDownloadMedia } from "../services/ytdlp";
import {
  getSpotifyTrackDetails,
  resolveSpotifyTrackToYouTube,
  spotifyAudioCache,
  spotifyInFlightMap,
} from "../services/spotify";

const CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHED_TRACKS = 40;
const MAX_AUDIO_BYTES = 60 * 1024 * 1024;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";

const q = (v: unknown, max = 300): string => (typeof v === "string" ? v.slice(0, max) : "");

function evictOldest(): void {
  while (spotifyAudioCache.size >= MAX_CACHED_TRACKS) {
    const oldestKey = spotifyAudioCache.keys().next().value;
    if (!oldestKey) break;
    const entry = spotifyAudioCache.get(oldestKey);
    spotifyAudioCache.delete(oldestKey);
    if (entry) fs.unlink(entry.tmpFile, () => {});
  }
}

/** Download `directUrl` into `tmpFile`, aborting if it exceeds MAX_AUDIO_BYTES. */
async function downloadToFile(directUrl: string, tmpFile: string): Promise<void> {
  if (!isSafeUpstreamUrl(directUrl)) {
    throw new Error("Blocked unsafe upstream audio URL");
  }
  const referer = getMediaReferer(directUrl);
  const response = await axios({
    method: "GET",
    url: directUrl,
    responseType: "stream",
    timeout: 45_000,
    maxRedirects: 3,
    httpAgent: safeHttpAgent,
    httpsAgent: safeHttpsAgent,
    headers: {
      "User-Agent": BROWSER_UA,
      ...(referer ? { Referer: referer } : {}),
    },
  });

  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(tmpFile);
    let bytes = 0;
    response.data.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_AUDIO_BYTES) {
        response.data.destroy(new Error("Audio file too large"));
      }
    });
    response.data.on("error", (err: Error) => {
      out.destroy();
      fs.unlink(tmpFile, () => {});
      reject(err);
    });
    out.on("error", reject);
    out.on("finish", () => resolve());
    response.data.pipe(out);
  });
}

async function findDirectAudioUrl(videoId: string): Promise<string> {
  const directUrl = (await resolveYouTubeVideoStream(videoId, 128, "audio", 22_000, false)) || "";
  if (directUrl && isSafeUpstreamUrl(directUrl)) {
    return directUrl;
  }

  const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const errs: string[] = [];
  const { ytmp3, ytmp4 } = await import("@vreden/youtube_scraper");

  for (const fn of [ytmp3, ytmp4]) {
    for (let i = 0; i < 2; i++) {
      try {
        const result: any = await fn(videoUrl);
        if (result?.status && result.download?.url && isSafeUpstreamUrl(result.download.url)) {
          return result.download.url as string;
        }
        errs.push(JSON.stringify(result).slice(0, 200));
      } catch (e: any) {
        errs.push(String(e?.message || e));
      }
      await new Promise((r) => setTimeout(r, 800));
    }
  }
  throw new Error("Failed to extract audio URL: " + errs.join(", "));
}

export function registerSpotifyRoutes(app: Express): void {
  initAudioDir();

  app.get("/api/spotify-resolve", extractionLimiter, async (req, res) => {
    const isSSE = req.query.sse === "true";
    if (isSSE) {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders();
    }

    let simulatedProgress = 0;
    let progressInterval: NodeJS.Timeout | null = null;
    const stopProgress = () => {
      if (progressInterval) clearInterval(progressInterval);
      progressInterval = null;
    };

    const sendProgress = (percent: number, msg: string) => {
      if (isSSE && !res.writableEnded) {
        res.write(`data: ${JSON.stringify({ progress: percent, message: msg })}\n\n`);
      }
    };

    if (isSSE) {
      progressInterval = setInterval(() => {
        const remaining = 99 - simulatedProgress;
        simulatedProgress = Math.min(99, simulatedProgress + Math.max(remaining * 0.03, 0.2));

        let msg = "Processing...";
        if (simulatedProgress < 30) msg = "Resolving track...";
        else if (simulatedProgress < 60) msg = "Finding audio source...";
        else if (simulatedProgress < 99) msg = "Extracting audio...";
        else msg = "Finalizing...";

        sendProgress(simulatedProgress, `${msg} ${Math.round(simulatedProgress)}%`);
      }, 150);
      // A client that disconnects must not leave the timer running forever.
      res.on("close", stopProgress);
    }

    const sendError = (msg: string) => {
      stopProgress();
      if (isSSE) {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify({ success: false, message: msg })}\n\n`);
          res.end();
        }
      } else {
        res.status(500).json({ success: false, message: msg });
      }
    };

    const sendSuccess = (data: unknown) => {
      stopProgress();
      if (isSSE) {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify(data)}\n\n`);
          res.end();
        }
      } else {
        res.json(data);
      }
    };

    try {
      let trackId = q(req.query.trackId, 64).replace(/[^a-zA-Z0-9]/g, "");
      let title = q(req.query.title) || q(req.query.trackName);
      let artist = q(req.query.artist) || q(req.query.artistName);
      const artistsParam = q(req.query.artists, 600);
      let durationMs = parseInt(q(req.query.durationMs, 12) || q(req.query.duration, 12) || "0", 10) || 0;
      let isrc = q(req.query.isrc, 20);
      const query = q(req.query.query, 500);

      if (!trackId && query) {
        const urlMatch = query.match(/track[/:]([a-zA-Z0-9]+)/);
        if (urlMatch?.[1]) trackId = urlMatch[1];
      }

      let allArtists = artistsParam ? artistsParam.split(",").map((s) => s.trim()).filter(Boolean) : [];
      if (artist && !allArtists.includes(artist)) allArtists.unshift(artist);

      let albumName = "";

      if (trackId && !title) {
        const details = await getSpotifyTrackDetails(trackId);
        if (details.trackName) {
          title = details.trackName;
          artist = details.primaryArtist || artist;
          allArtists = details.allArtists.length > 0 ? details.allArtists : allArtists;
          albumName = details.albumName || "";
          isrc = details.isrc || isrc;
          durationMs = details.durationMs || durationMs;
        }
      }

      if (!title && query) {
        title = query.replace(/\s*(full song|official audio|audio)\s*/gi, "").trim();
      }

      if (!title && !trackId) {
        return sendError("Missing track identifiers or query");
      }

      const videoId = await resolveSpotifyTrackToYouTube({
        trackName: title,
        primaryArtist: artist,
        allArtists: allArtists.length > 0 ? allArtists : [artist],
        albumName,
        isrc,
        durationMs,
      });

      if (!videoId) {
        return sendError("Could not resolve Spotify audio track");
      }

      const respond = (tempId: string) => {
        stopProgress();
        sendProgress(100, "Done!");
        const finalAudioUrl = `/api/local-audio?id=${tempId}`;
        if (req.query.stream === "true" && !isSSE) {
          return pipeUrlStream(finalAudioUrl, res, "spotify_audio.mp3", true);
        }
        // The raw provider URL is intentionally NOT returned to the client any more.
        return sendSuccess({ success: true, url: finalAudioUrl, videoId });
      };

      try {
        const cachedEntry = spotifyAudioCache.get(videoId);
        if (
          cachedEntry &&
          cachedEntry.expiresAt > Date.now() &&
          fs.existsSync(cachedEntry.tmpFile) &&
          fs.statSync(cachedEntry.tmpFile).size > 0
        ) {
          return respond(cachedEntry.tempId);
        }

        let resolutionTask = spotifyInFlightMap.get(videoId);
        if (!resolutionTask) {
          resolutionTask = (async () => {
            const tempId = crypto.randomBytes(12).toString("hex");
            const tmpFile = audioFilePath(tempId);

            // 1. Primary: yt-dlp + FFmpeg local MP3 extraction
            let directUrl = "yt-dlp://local";
            const ytAudio = await ytDlpDownloadMedia(videoId, 128, "audio", 45_000);
            if (ytAudio && fs.existsSync(ytAudio.filePath)) {
              fs.copyFileSync(ytAudio.filePath, tmpFile);
            } else {
              // 2. Fallback: external resolver if YouTube bot-checked datacenter IP
              directUrl = await findDirectAudioUrl(videoId);
              await downloadToFile(directUrl, tmpFile);
            }

            evictOldest();
            const entry = { tempId, tmpFile, directUrl, videoId, expiresAt: Date.now() + CACHE_TTL_MS };
            spotifyAudioCache.set(videoId, entry);

            const timer = setTimeout(() => {
              if (spotifyAudioCache.get(videoId) === entry) spotifyAudioCache.delete(videoId);
              fs.unlink(tmpFile, () => {});
            }, CACHE_TTL_MS);
            timer.unref();

            return entry;
          })();

          spotifyInFlightMap.set(videoId, resolutionTask);
          const task = resolutionTask;
          task
            .finally(() => {
              if (spotifyInFlightMap.get(videoId) === task) spotifyInFlightMap.delete(videoId);
            })
            .catch(() => {});
        }

        const resolvedEntry = await resolutionTask;
        return respond(resolvedEntry.tempId);
      } catch (err) {
        log.warn("Spotify audio resolution failed", { videoId }, err);
        return sendError("Extraction failed. Please try again later.");
      }
    } catch (err) {
      log.warn("Spotify resolve failed", {}, err);
      return sendError("Extraction failed. Please try again later.");
    }
  });
}
