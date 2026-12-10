/**
 * Media proxy Referer rules and structured error classification.
 * Isolated server-side provider module.
 */

const REFERER_RULES: Array<{ match: RegExp; referer: string }> = [
  {
    match: /(?:^|\.)(?:tiktokcdn\.com|tiktokcdn-[a-z0-9-]+\.com|tiktokv\.com|musical\.ly|byteoversea\.com|ibytedtos\.com|ibyteimg\.com|tikwm\.com)$/i,
    referer: 'https://www.tiktok.com/',
  },
  {
    match: /(?:^|\.)(?:bilivideo\.com|bilivideo\.cn|hdslb\.com)$/i,
    referer: 'https://www.bilibili.com/',
  },
  {
    match: /(?:^|\.)pximg\.net$/i,
    referer: 'https://www.pixiv.net/',
  },
  {
    match: /(?:^|\.)(?:weibo\.cn|sinaimg\.cn|weibocdn\.com)$/i,
    referer: 'https://weibo.com/',
  },
  {
    match: /(?:^|\.)(?:googlevideo\.com|youtube\.com|youtu\.be|ytimg\.com)$/i,
    referer: 'https://www.youtube.com/',
  },
  {
    match: /(?:^|\.)vidsnap\.app$/i,
    referer: 'https://vidsnap.app/',
  },
  {
    match: /savetube\.(?:vip|me|io|app)$/i,
    referer: 'https://savetube.me/',
  },
  {
    match: /(?:^|\.)ytsdownloader\.com$/i,
    referer: 'https://ytsdownloader.com/',
  },
  {
    match: /(?:^|\.)(?:redd\.it|reddit\.com|redditmedia\.com)$/i,
    referer: 'https://www.reddit.com/',
  },
  {
    match: /(?:^|\.)rapidsave\.com$/i,
    referer: 'https://rapidsave.com/',
  },
];

export function getMediaReferer(rawUrl: string): string | undefined {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    for (const rule of REFERER_RULES) {
      if (rule.match.test(host)) {
        return rule.referer;
      }
    }
  } catch {
    // ignore invalid URL
  }
  return undefined;
}

export interface FriendlyErrorInfo {
  title: string;
  message: string;
  code:
    | 'OFFLINE'
    | 'STORY_LOGIN_REQUIRED'
    | 'PRIVATE_OR_LOGIN'
    | 'AGE_RESTRICTED'
    | 'NOT_FOUND'
    | 'RATE_LIMITED'
    | 'TIMEOUT'
    | 'INVALID_URL'
    | 'EXTRACTION_FAILED';
  retryable: boolean;
}

const PRIVATE_RE = /private|login|log in|logged[- ]in|sign[- ]in|authenticat/i;
const AGE_RE = /age[- ]restrict|18\+|nsfw|sensitive/i;
const GONE_RE = /deleted|removed|unavailable|not found|no longer|404|expired/i;
const INVALID_RE = /unsupported|invalid url|couldn'?t? (?:parse|recogni)|not a valid/i;
const RATE_RE = /rate[- ]?limit|too many|429|throttl|blocking requests/i;
const TIMEOUT_RE = /timeout|timed out|network|econn|fetch failed|failed to fetch|load failed|socket|aborted/i;
const STORY_RE = /story|stories|highlight/i;

export function classifyExtractionError(
  rawError: string | undefined,
  url?: string,
  isOffline: boolean = false
): FriendlyErrorInfo {
  const text = (rawError || '').trim();
  const isIgStory = Boolean(url && /instagram\.com\/(?:stories|s)\//i.test(url));

  if (isOffline) {
    return {
      title: 'You Are Offline',
      message: 'Please check your internet connection and try again.',
      code: 'OFFLINE',
      retryable: true,
    };
  }
  if (isIgStory || (STORY_RE.test(text) && PRIVATE_RE.test(text))) {
    return {
      title: 'Login Required for Stories',
      message:
        'Stories and highlights are only served to logged-in accounts. Public posts, reels, and videos work without signing in.',
      code: 'STORY_LOGIN_REQUIRED',
      retryable: false,
    };
  }
  if (AGE_RE.test(text)) {
    return {
      title: 'Age-Restricted Content',
      message:
        'This post is gated behind an age check by the platform and cannot be extracted anonymously.',
      code: 'AGE_RESTRICTED',
      retryable: false,
    };
  }
  if (PRIVATE_RE.test(text)) {
    return {
      title: 'Private or Login-Restricted Post',
      message:
        'Only public posts can be downloaded. Make sure the account and post are public, then try again.',
      code: 'PRIVATE_OR_LOGIN',
      retryable: false,
    };
  }
  if (GONE_RE.test(text)) {
    return {
      title: 'Post Unavailable or Removed',
      message:
        'This post may have been deleted, expired, or made private. Verify that the link opens in a browser.',
      code: 'NOT_FOUND',
      retryable: false,
    };
  }
  if (INVALID_RE.test(text)) {
    return {
      title: 'Invalid or Unsupported Link',
      message:
        'Paste a full, public post or video URL from a supported social media platform.',
      code: 'INVALID_URL',
      retryable: false,
    };
  }
  if (RATE_RE.test(text)) {
    return {
      title: 'Temporarily Rate-Limited',
      message:
        'The platform is temporarily throttling extraction requests. Wait a moment and click Retry.',
      code: 'RATE_LIMITED',
      retryable: true,
    };
  }
  if (TIMEOUT_RE.test(text)) {
    return {
      title: 'Extraction Timed Out',
      message:
        'The upstream media source took too long to respond. Click Retry to try again.',
      code: 'TIMEOUT',
      retryable: true,
    };
  }

  return {
    title: 'Could Not Extract Media',
    message:
      'Unable to resolve a direct media stream from this link. Ensure the post is public and try again.',
    code: 'EXTRACTION_FAILED',
    retryable: true,
  };
}
