import { URL } from 'node:url';
import type { AppConfig } from '../config';
import { isSafeUpstreamUrl } from './ssrfGuard';

/**
 * Which upstream hosts the server will fetch for a *raw* `?url=` parameter.
 *
 * Everything the extractor returns is wrapped in a signed delivery token, so those links can point
 * anywhere. A raw URL, however, is attacker-controlled input – without a policy the server would be
 * an open proxy (bandwidth abuse, hiding behind your IP). Raw URLs are therefore limited to the
 * supported platforms' own CDNs unless the operator opts out (PROXY_ALLOW_ANY_HOST=true) or adds
 * hosts (PROXY_EXTRA_ALLOWED_HOSTS=cdn.example.com,...).
 */
export const DEFAULT_PROXY_HOST_SUFFIXES = [
  // YouTube / Google
  'youtube.com', 'youtu.be', 'ytimg.com', 'ggpht.com', 'googlevideo.com', 'googleusercontent.com',
  // Meta
  'instagram.com', 'cdninstagram.com', 'fbcdn.net', 'facebook.com', 'fbsbx.com', 'fb.com', 'fb.watch',
  'threads.net', 'threads.com',
  // TikTok
  'tiktok.com', 'tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokv.com', 'byteoversea.com', 'ttwstatic.com', 'tikwm.com',
  // X / Twitter
  'twimg.com', 'twitter.com', 'x.com', 't.co',
  // Pinterest
  'pinimg.com', 'pinterest.com', 'pin.it',
  // Reddit
  'redd.it', 'redditmedia.com', 'redditstatic.com', 'reddit.com',
  // LinkedIn
  'licdn.com', 'linkedin.com', 'lnkd.in',
  // Snapchat
  'snapchat.com', 'sc-cdn.net',
  // Spotify
  'spotify.com', 'scdn.co', 'spotifycdn.com',
  // Others the extractor can resolve
  'vimeo.com', 'vimeocdn.com', 'twitch.tv', 'ttvnw.net',
  // Download providers used by the YouTube engine
  'savetube.vip', 'savetube.me', 'save-tube.com', 'vidsnap.app', 'rapidsave.com',
];

export function hostMatchesSuffix(host: string, suffix: string): boolean {
  return host === suffix || host.endsWith(`.${suffix}`);
}

/** True if the server may fetch this raw (non-token) URL on behalf of a client. */
export function isAllowedRawProxyUrl(rawUrl: string, config: Pick<AppConfig, 'proxyAllowAnyHost' | 'proxyExtraAllowedHosts'>): boolean {
  if (!isSafeUpstreamUrl(rawUrl)) return false;
  if (config.proxyAllowAnyHost) return true;
  let host: string;
  try {
    host = new URL(rawUrl).hostname.toLowerCase().replace(/\.+$/, '');
  } catch {
    return false;
  }
  return (
    DEFAULT_PROXY_HOST_SUFFIXES.some((s) => hostMatchesSuffix(host, s)) ||
    config.proxyExtraAllowedHosts.some((s) => hostMatchesSuffix(host, s))
  );
}
