import { createDeliveryToken } from './cryptoTokens';

/**
 * API Response Sanitizer & Upstream Protection Engine
 *
 * Conceals internal extraction engine architecture, third-party provider endpoints,
 * raw CDN URLs, and internal processing metadata from frontend network inspection.
 * Replaces direct external URLs with encrypted, HMAC-signed short-lived delivery tokens.
 */

export function sanitizeAndSecureExtractionResult(result: any, platform?: string): any {
  if (!result || typeof result !== 'object') return result;

  const clone: any = { ...result };

  // Remove internal scraper or processing markers
  delete clone.isFlaskBackend;
  delete clone.source; // Don't expose internal source handler name if not needed
  delete clone.availableResolutions; // Keep only qualities array

  // 1. Secure primary URL if present and external
  if (clone.url && typeof clone.url === 'string') {
    if (clone.url.startsWith('http://') || clone.url.startsWith('https://')) {
      const ext = clone.qualities?.[0]?.ext || (clone.mediaType === 'audio' ? 'mp3' : clone.mediaType === 'image' ? 'jpg' : 'mp4');
      const safeTitle = (clone.title || 'media_download').slice(0, 45).replace(/[^a-zA-Z0-9_-]/g, '_');
      const finalName = `${safeTitle}.${ext}`;
      const token = createDeliveryToken(clone.url, {
        platform,
        mediaType: clone.mediaType || 'video',
        filename: finalName
      });
      clone.url = `/api/proxy-download?token=${token}&ext=${ext}&filename=${encodeURIComponent(finalName)}`;
    }
  }

  // 2. Secure Thumbnail if external
  if (clone.thumbnail && typeof clone.thumbnail === 'string') {
    if (clone.thumbnail.startsWith('http://') || clone.thumbnail.startsWith('https://')) {
      const token = createDeliveryToken(clone.thumbnail, {
        platform,
        mediaType: 'image',
        filename: 'thumbnail.jpg'
      });
      clone.thumbnail = `/api/proxy-image?token=${token}`;
    }
  }

  // 3. Secure Qualities array
  if (Array.isArray(clone.qualities) && clone.qualities.length > 0) {
    clone.qualities = clone.qualities.map((q: any) => {
      if (!q || typeof q !== 'object') return q;
      const cleanQ: any = {
        label: q.label || 'Standard Quality',
        ext: q.ext || (q.isAudio ? 'mp3' : 'mp4'),
        size: q.size || '',
        isAudio: q.isAudio || false
      };

      if (q.url && typeof q.url === 'string') {
        if (q.url.startsWith('http://') || q.url.startsWith('https://')) {
          const safeTitle = (clone.title || 'download').slice(0, 35).replace(/[^a-zA-Z0-9_-]/g, '_');
          const safeLabel = String(cleanQ.label).slice(0, 20).replace(/[^a-zA-Z0-9_-]/g, '_');
          const finalName = `${safeTitle}_${safeLabel}.${cleanQ.ext}`;
          const token = createDeliveryToken(q.url, {
            platform,
            mediaType: cleanQ.isAudio ? 'audio' : 'video',
            filename: finalName
          });
          cleanQ.url = `/api/proxy-download?token=${token}&ext=${cleanQ.ext}&filename=${encodeURIComponent(finalName)}`;
        } else {
          // If already an internal route like /api/spotify-resolve or /api/youtube-dl, keep it
          cleanQ.url = q.url;
        }
      } else {
        cleanQ.url = clone.url || '';
      }

      return cleanQ;
    });
  }

  // 4. Secure Media Carousel / Playlist array
  if (Array.isArray(clone.media) && clone.media.length > 0) {
    clone.media = clone.media.map((item: any, idx: number) => {
      if (!item || typeof item !== 'object') return item;
      const cleanItem: any = {
        index: idx,
        type: item.type || 'video',
        title: item.title || `Item ${idx + 1}`
      };

      if (item.url && typeof item.url === 'string') {
        if (item.url.startsWith('http://') || item.url.startsWith('https://')) {
          const itemExt = cleanItem.type === 'audio' ? 'mp3' : (cleanItem.type === 'image' ? 'jpg' : 'mp4');
          const safeTitle = (cleanItem.title || 'item').slice(0, 35).replace(/[^a-zA-Z0-9_-]/g, '_');
          const finalName = `${safeTitle}_${idx + 1}.${itemExt}`;
          const token = createDeliveryToken(item.url, {
            platform,
            mediaType: cleanItem.type,
            filename: finalName
          });
          cleanItem.url = `/api/proxy-download?token=${token}&ext=${itemExt}&filename=${encodeURIComponent(finalName)}`;
        } else {
          cleanItem.url = item.url;
        }
      }

      if (item.thumbnail && typeof item.thumbnail === 'string') {
        if (item.thumbnail.startsWith('http://') || item.thumbnail.startsWith('https://')) {
          const thumbToken = createDeliveryToken(item.thumbnail, {
            platform,
            mediaType: 'image',
            filename: 'thumbnail.jpg'
          });
          cleanItem.thumbnail = `/api/proxy-image?token=${thumbToken}`;
        } else {
          cleanItem.thumbnail = item.thumbnail;
        }
      }

      // If item has child qualities, secure them as well
      if (Array.isArray(item.qualities) && item.qualities.length > 0) {
        cleanItem.qualities = item.qualities.map((q: any) => {
          if (!q || typeof q !== 'object') return q;
          const ext = q.ext || (cleanItem.type === 'image' ? 'jpg' : 'mp4');
          if (q.url && (q.url.startsWith('http://') || q.url.startsWith('https://'))) {
            const safeTitle = (cleanItem.title || 'media').slice(0, 30).replace(/[^a-zA-Z0-9_-]/g, '_');
            const safeLabel = String(q.label || 'quality').slice(0, 20).replace(/[^a-zA-Z0-9_-]/g, '_');
            const finalName = `${safeTitle}_${safeLabel}.${ext}`;
            const token = createDeliveryToken(q.url, {
              platform,
              mediaType: cleanItem.type,
              filename: finalName
            });
            return {
              label: q.label || 'Original Quality',
              ext,
              size: q.size || '',
              url: `/api/proxy-download?token=${token}&ext=${ext}&filename=${encodeURIComponent(finalName)}`
            };
          }
          return q;
        });
      }

      return cleanItem;
    });
  }

  // 5. Sanitize Profile avatar/banner if present
  if (clone.profile && typeof clone.profile === 'object') {
    if (clone.profile.avatarUrl && typeof clone.profile.avatarUrl === 'string') {
      if (clone.profile.avatarUrl.startsWith('http')) {
        const token = createDeliveryToken(clone.profile.avatarUrl, { platform, mediaType: 'image' });
        clone.profile.avatarUrl = `/api/proxy-image?token=${token}`;
      }
    }
    if (clone.profile.bannerUrl && typeof clone.profile.bannerUrl === 'string') {
      if (clone.profile.bannerUrl.startsWith('http')) {
        const token = createDeliveryToken(clone.profile.bannerUrl, { platform, mediaType: 'image' });
        clone.profile.bannerUrl = `/api/proxy-image?token=${token}`;
      }
    }
  }

  return clone;
}

/**
 * Sanitizes server error responses so that no internal stack traces, file paths,
 * or raw library error objects are ever exposed to the client.
 */
export function sanitizeSecurityError(err: any): {
  success: boolean;
  code: string;
  title: string;
  error: string;
  message: string;
  retryable: boolean;
} {
  const rawMsg = String(err?.message || err || '');
  const msg = rawMsg.toLowerCase();

  if (msg.includes('rate limit') || msg.includes('429') || msg.includes('too many requests')) {
    return {
      success: false,
      code: 'RATE_LIMITED',
      title: 'Platform Throttling',
      error: 'The platform is temporarily throttling requests. Please wait a moment and try again.',
      message: 'The platform is temporarily throttling requests. Please wait a moment and try again.',
      retryable: true
    };
  }

  if (msg.includes('login') || msg.includes('private') || msg.includes('restricted') || msg.includes('auth') || msg.includes('story')) {
    const errorText = rawMsg.includes('story')
      ? rawMsg
      : 'This post is private, login-restricted, or unavailable anonymously.';
    return {
      success: false,
      code: 'PRIVATE_MEDIA',
      title: 'Private Media',
      error: errorText,
      message: errorText,
      retryable: false
    };
  }

  if (msg.includes('timeout') || msg.includes('aborted') || msg.includes('timed out')) {
    return {
      success: false,
      code: 'TIMEOUT',
      title: 'Request Timed Out',
      error: 'The upstream server took too long to respond. Please try again.',
      message: 'The upstream server took too long to respond. Please try again.',
      retryable: true
    };
  }

  if (msg.includes('invalid') || msg.includes('malformed') || msg.includes('not supported')) {
    return {
      success: false,
      code: 'INVALID_URL',
      title: 'Invalid URL',
      error: 'The link provided is invalid or unsupported. Please verify the URL.',
      message: 'The link provided is invalid or unsupported. Please verify the URL.',
      retryable: false
    };
  }

  const cleanMsg =
    rawMsg &&
    !rawMsg.includes('Cannot read') &&
    !rawMsg.includes('Unexpected') &&
    !rawMsg.includes('SyntaxError') &&
    !rawMsg.includes('JSON') &&
    rawMsg.length < 180
      ? rawMsg
      : 'Could not extract media from this link. Please ensure the link is public and accessible.';

  // Generic sanitized fallback
  return {
    success: false,
    code: 'EXTRACTION_FAILED',
    title: 'Extraction Notice',
    error: cleanMsg,
    message: cleanMsg,
    retryable: true
  };
}
