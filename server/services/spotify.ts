import axios from 'axios';
import { getConfig } from '../config';
import { log } from '../logger';
import { safeFetch } from '../security/safeHttp';
import { estimateYouTubeSize } from '../engine/youtubeEngine';

/**
 * Spotify support: metadata lookup, track -> YouTube audio matching and link extraction.
 * (Moved verbatim out of the old monolithic server.ts, with timeouts + host validation added.)
 */

export const spotifyAudioCache = new Map<
  string,
  { tempId: string; tmpFile: string; directUrl: string; videoId: string; expiresAt: number }
>();
export const spotifyInFlightMap = new Map<
  string,
  Promise<{ tempId: string; tmpFile: string; directUrl: string; videoId: string }>
>();

export async function getSpotifyTrackDetails(trackId: string) {
  let trackName = "";
  let primaryArtist = "";
  let allArtists: string[] = [];
  let albumName = "";
  let isrc = "";
  let durationMs = 0;
  let thumbnail = "";

  // 1. Try Spotify Web API if SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are configured
  const { clientId, clientSecret } = getConfig().spotify;
  if (clientId && clientSecret) {
    try {
      const authRes = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Authorization": "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64")
        },
        body: "grant_type=client_credentials",
        signal: AbortSignal.timeout(6_000)
      });
      const authData = await authRes.json();
      if (authData.access_token) {
        const trackRes = await fetch(`https://api.spotify.com/v1/tracks/${trackId}`, {
          headers: { "Authorization": `Bearer ${authData.access_token}` },
          signal: AbortSignal.timeout(6_000)
        });
        const trackData = await trackRes.json();
        if (trackData.name) {
          trackName = trackData.name;
          primaryArtist = trackData.artists?.[0]?.name || "";
          allArtists = trackData.artists?.map((a: any) => a.name) || [];
          albumName = trackData.album?.name || "";
          isrc = trackData.external_ids?.isrc || "";
          durationMs = trackData.duration_ms || 0;
          thumbnail = trackData.album?.images?.[0]?.url || "";
        }
      }
    } catch (e) {
      log.debug('Spotify Web API lookup failed', { trackId });
    }
  }

  // 2. Embed page NEXT_DATA extraction (Always works without credentials)
  if (!trackName) {
    try {
      const embedRes = await axios.get(`https://open.spotify.com/embed/track/${trackId}`, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
        timeout: 8_000
      });
      const match = embedRes.data.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/);
      if (match) {
        const json = JSON.parse(match[1]);
        const entity = json?.props?.pageProps?.state?.data?.entity;
        if (entity) {
          trackName = entity.name || entity.title || "";
          primaryArtist = entity.artists?.[0]?.name || "";
          allArtists = entity.artists?.map((a: any) => a.name) || [];
          durationMs = entity.duration || 0;
          thumbnail = entity.visualIdentity?.image?.[0]?.url || "";
        }
      }
    } catch (e) {}
  }

  return {
    trackId,
    trackName,
    primaryArtist,
    allArtists,
    albumName,
    isrc,
    durationMs,
    durationSeconds: durationMs / 1000,
    thumbnail
  };
}

export async function resolveSpotifyTrackToYouTube(trackMeta: {
  trackName: string;
  primaryArtist: string;
  allArtists: string[];
  albumName?: string;
  isrc?: string;
  durationMs: number;
}): Promise<string | null> {
  const { trackName, primaryArtist, allArtists, albumName = "", isrc = "", durationMs } = trackMeta;
  const targetDurationSec = durationMs / 1000;

  const BANNED_KEYWORDS = [
    "female version", "female cover", "female vocal", "male version", "male cover",
    "slowed", "reverb", "remix", "cover", "nightcore", "lofi", "lo-fi", "sped up",
    "speed up", "bass boosted", "boosted", "instrumental", "karaoke", "mashup",
    "live", "edit", "8d audio", "8d", "16d", "ringtone", "tiktok version", "acapella"
  ];

  const originalTitleLower = (trackName + " " + albumName).toLowerCase();
  const activeBannedKeywords = BANNED_KEYWORDS.filter(kw => !originalTitleLower.includes(kw));

  const queries: string[] = [];
  if (isrc) {
    queries.push(`"${isrc}"`);
  }
  if (primaryArtist && trackName) {
    queries.push(`"${primaryArtist}" "${trackName}" Topic`);
    queries.push(`"${trackName}" ${allArtists.join(" ")} Official Audio`);
    queries.push(`"${trackName}" ${primaryArtist} Official Audio`);
    queries.push(`"${trackName}" ${primaryArtist}`);
  }

  function parseDuration(durStr?: string): number {
    if (!durStr) return 0;
    const parts = durStr.split(":").map(Number);
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  }

  const candidates: { id: string; title: string; channel: string; durSec: number; score: number; durationDelta: number }[] = [];
  const seenIds = new Set<string>();

  // Fetch queries and resolve early if a highly confident match is found
  const videoId = await new Promise<string | null>((resolve) => {
    let completed = 0;
    let resolved = false;

    function checkResolve() {
      if (resolved) return;
      if (candidates.length > 0) {
        candidates.sort((a, b) => b.score - a.score);
        // Strong candidate (score >= 400 means Official Channel or ISRC)
        if (candidates[0].score >= 400 || completed === queries.length) {
          resolved = true;
          resolve(candidates[0].id);
        }
      } else if (completed === queries.length) {
        resolved = true;
        resolve(null);
      }
    }

    if (queries.length === 0) {
      resolve(null);
      return;
    }

    queries.forEach(async (q) => {
      try {
        const res = await axios.get(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, {
          headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
          timeout: 2500
        });

        if (resolved) return;

        const searchHtml = res.data;
        const jsonMatch = searchHtml.match(/var ytInitialData = ({.*?});<\/script>/);
        if (jsonMatch) {
          const data = JSON.parse(jsonMatch[1]);
          const contents = data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
          for (const c of contents) {
            const items = c.itemSectionRenderer?.contents || [];
            for (const item of items) {
              if (item.videoRenderer) {
                const v = item.videoRenderer;
                if (!v.videoId || seenIds.has(v.videoId)) continue;
                seenIds.add(v.videoId);

                const title = v.title?.runs?.[0]?.text || "";
                const channel = v.ownerText?.runs?.[0]?.text || "";
                const durSec = parseDuration(v.lengthText?.simpleText);

                const titleLower = title.toLowerCase();
                const channelLower = channel.toLowerCase();

                // Rejection Check 1: Banned Keywords
                let hasBanned = false;
                for (const kw of activeBannedKeywords) {
                  if (titleLower.includes(kw) || channelLower.includes(kw)) {
                    hasBanned = true;
                    break;
                  }
                }
                if (hasBanned) continue;

                // Rejection Check 2: Artist match
                const isIsrcMatch = isrc && (titleLower.includes(isrc.toLowerCase()) || channelLower.includes(isrc.toLowerCase()));
                const artistMatched = allArtists.some(artist =>
                  artist && (titleLower.includes(artist.toLowerCase()) || channelLower.includes(artist.toLowerCase()))
                );
                if (!artistMatched && !isIsrcMatch && allArtists.length > 0) continue;

                // Rejection Check 3: Duration match (max 6s delta)
                const maxAllowedDelta = 6;
                const durationDelta = Math.abs(durSec - targetDurationSec);
                if (targetDurationSec > 0 && durationDelta > maxAllowedDelta) continue;

                // Candidate Passed! Calculate preference score
                let score = 0;
                if (isIsrcMatch) score += 1000;

                const isOfficialArtistChannel = allArtists.some(a => a && channelLower.includes(a.toLowerCase()));
                if (isOfficialArtistChannel && !channelLower.includes("topic")) score += 400;

                if (titleLower.includes("official audio") || titleLower.includes("audio")) score += 300;
                if (titleLower.includes("official music video") || titleLower.includes("official video")) score += 200;
                if (channelLower.includes("- topic") || channelLower.endsWith("topic")) score += 100;

                score += (maxAllowedDelta - durationDelta) * 20;
                if (durationDelta <= 3) score += 50;

                candidates.push({ id: v.videoId, title, channel, durSec, score, durationDelta });
              }
            }
          }
        }
      } catch (e) {}
      completed++;
      checkResolve();
    });
  });

  if (videoId) return videoId;

  // Final fallback to youtube-sr if no candidates matched YouTube HTML search
  try {
    const ytModule: any = await import("youtube-sr");
    const YouTube = ytModule.default?.default || ytModule.default || ytModule;
    const cleanSearch = `${trackName} ${primaryArtist}`.trim();

    const ytRes = await YouTube.search(`${cleanSearch} Topic`, { limit: 5 });
    if (ytRes && ytRes.length > 0) {
      for (const video of ytRes) {
        const titleLower = (video.title || "").toLowerCase();
        const channelLower = (video.channel?.name || "").toLowerCase();

        let hasBanned = false;
        for (const kw of activeBannedKeywords) {
          if (titleLower.includes(kw) || channelLower.includes(kw)) {
            hasBanned = true;
            break;
          }
        }
        if (!hasBanned) return video.id;
      }
      return ytRes[0].id;
    }
  } catch (e) {}

  if (candidates.length > 0) {
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0].id;
  }

  return null;
}

export async function extractSpotify(url: string) {
  try {
    // Reject anything that is not a real Spotify host (the old code matched substrings anywhere in the URL).
    let parsedHost = "";
    try {
      parsedHost = new URL(url).hostname.toLowerCase();
    } catch {
      return { success: false, message: "Invalid Spotify link" };
    }
    const isSpotifyHost = (h: string) => h === "spotify.com" || h.endsWith(".spotify.com");
    const isShortHost = parsedHost === "spoti.fi" || parsedHost === "spotify.link";
    if (!isSpotifyHost(parsedHost) && !isShortHost) {
      return { success: false, message: "Invalid Spotify link" };
    }

    if (isShortHost) {
      try {
        const { response, url: finalUrl } = await safeFetch(url, {
          method: "GET",
          timeoutMs: 6_000,
          maxRedirects: 5,
          headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" }
        });
        await response.body?.cancel().catch(() => {});
        const finalHost = new URL(finalUrl).hostname.toLowerCase();
        if (!isSpotifyHost(finalHost)) {
          return { success: false, message: "Invalid Spotify link" };
        }
        url = finalUrl;
      } catch (e) {
        log.debug("Spotify short-link resolution failed");
      }
    }

    const isPlaylist = url.includes("/playlist/") || url.includes("/album/");
    const trackIdMatch = url.match(/track[\/:]([a-zA-Z0-9]+)/);

    if (!isPlaylist && trackIdMatch && trackIdMatch[1]) {
      const trackId = trackIdMatch[1];
      const details = await getSpotifyTrackDetails(trackId);

      const title = details.trackName
        ? details.trackName + (details.primaryArtist ? ` - ${details.primaryArtist}` : "")
        : "Spotify Track";

      let lyrics = "";
      let syncedLyrics = "";
      try {
        const lyricsRes = await axios.get(
          `https://lrclib.net/api/search?track_name=${encodeURIComponent(details.trackName)}&artist_name=${encodeURIComponent(details.primaryArtist)}`,
          { timeout: 1000 }
        );
        if (lyricsRes.data && lyricsRes.data.length > 0) {
          lyrics = lyricsRes.data[0].plainLyrics || "";
          syncedLyrics = lyricsRes.data[0].syncedLyrics || "";
        }
      } catch (e) {
        // Ignore lyrics fetch errors
      }

      const resolveUrl = `/api/spotify-resolve?trackId=${encodeURIComponent(trackId)}&title=${encodeURIComponent(details.trackName)}&artist=${encodeURIComponent(details.primaryArtist)}&artists=${encodeURIComponent(details.allArtists.join(","))}&durationMs=${details.durationMs}&isrc=${encodeURIComponent(details.isrc)}`;

      return {
        success: true,
        mediaType: "audio",
        title: title,
        thumbnail: details.thumbnail,
        source: "spotify",
        lyrics,
        syncedLyrics,
        qualities: [
          {
            label: "MP3 Audio",
            url: resolveUrl,
            ext: "mp3",
            isAudio: true,
            size: estimateYouTubeSize((details.durationMs || 0) / 1000, 128, "audio") || "",
            _query: `${details.trackName} ${details.primaryArtist}`
          }
        ]
      };
    }

    let embedUrl = url;
    if (url.includes("open.spotify.com/")) {
      embedUrl = url.replace("open.spotify.com/", "open.spotify.com/embed/");
    } else {
      embedUrl = `https://open.spotify.com/embed/${url.split("spotify.com/")[1] || ""}`;
    }

    const res = await axios.get(embedUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
      timeout: 10_000
    });

    const nextMatch = res.data.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/);
    if (!nextMatch) return { success: false, message: "Spotify extraction failed: No data found" };

    const json = JSON.parse(nextMatch[1]);
    const entity = json?.props?.pageProps?.state?.data?.entity;

    if (!entity) return { success: false, message: "Spotify data not found in page" };

    if (isPlaylist) {
      const tracks = entity.trackList || [];
      const playlistCover = entity.visualIdentity?.image?.[0]?.url || "";

      const resolvedTracks = await Promise.all(
        tracks.map(async (t: any) => {
          if (!t.title) return null;
          const trackName = t.title;
          const artistName = t.subtitle || (t.artists && t.artists[0] ? t.artists[0].name : "");
          let trackId = "";
          if (t.uri && t.uri.includes("track:")) {
            trackId = t.uri.split(":")[2] || "";
          }
          let thumb = t.image?.[0]?.url || "";
          if (!thumb) {
            thumb = playlistCover;
          }

          const resolveUrl = `/api/spotify-resolve?trackId=${encodeURIComponent(trackId)}&title=${encodeURIComponent(trackName)}&artist=${encodeURIComponent(artistName)}&durationMs=${t.duration || 0}`;

          return {
            type: "audio",
            url: resolveUrl,
            thumbnail: thumb,
            title: trackName + (artistName ? ` - ${artistName}` : ""),
            qualities: [
              {
                label: "MP3 Audio",
                url: resolveUrl,
                ext: "mp3",
                isAudio: true,
                size: estimateYouTubeSize((t.duration || 0) / 1000, 128, "audio") || "",
                _query: `${trackName} ${artistName}`
              }
            ]
          };
        })
      );

      const media = resolvedTracks.filter(Boolean);

      return {
        success: true,
        mediaType: "playlist",
        title: entity.name || "Spotify Playlist",
        thumbnail: playlistCover,
        source: "spotify",
        media: media
      };
    } else {
      const trackName = entity.title || entity.name;
      const artistName = entity.artists?.[0]?.name || "";
      const thumb = entity.visualIdentity?.image?.[0]?.url || "";
      const trackId = entity.id || "";
      const durationMs = entity.duration || 0;

      const resolveUrl = `/api/spotify-resolve?trackId=${encodeURIComponent(trackId)}&title=${encodeURIComponent(trackName)}&artist=${encodeURIComponent(artistName)}&durationMs=${durationMs}`;

      let lyrics = "";
      let syncedLyrics = "";
      try {
        const lyricsRes = await axios.get(
          `https://lrclib.net/api/search?track_name=${encodeURIComponent(trackName)}&artist_name=${encodeURIComponent(artistName)}`,
          { timeout: 1000 }
        );
        if (lyricsRes.data && lyricsRes.data.length > 0) {
          lyrics = lyricsRes.data[0].plainLyrics || "";
          syncedLyrics = lyricsRes.data[0].syncedLyrics || "";
        }
      } catch (e) {
        // Ignore lyrics fetch errors
      }

      return {
        success: true,
        mediaType: "audio",
        title: trackName + (artistName ? ` - ${artistName}` : ""),
        thumbnail: thumb,
        source: "spotify",
        lyrics,
        syncedLyrics,
        qualities: [
          {
            label: "MP3 Audio",
            url: resolveUrl,
            ext: "mp3",
            isAudio: true,
            size: estimateYouTubeSize((durationMs || 0) / 1000, 128, "audio") || "",
            _query: `${trackName} ${artistName}`
          }
        ]
      };
    }
  } catch (e: any) {
    log.warn("Spotify extraction failed", {}, e);
    return { success: false, message: "Extraction failed. Please try again later." };
  }
}
