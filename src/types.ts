export type Tab =
    | 'pinterest'
    | 'youtube'
    | 'instagram'
    | 'snapchat'
    | 'tiktok'
    | 'facebook'
    | 'reddit'
    | 'x'
    | 'linkedin'
    | 'spotify'
    | 'threads';

export interface MediaQuality {
    label: string;
    url: string;
    ext?: string;
    size?: string;
    isAudio?: boolean;
}

export interface DownloadResult {
    success: boolean;
    url?: string;
    title?: string;
    description?: string;
    thumbnail?: string;
    mediaType?: 'video' | 'image' | 'profile' | 'carousel' | 'playlist' | 'audio';
    qualities?: MediaQuality[];
    lyrics?: string;
    syncedLyrics?: string;
    media?: Array<{
        id?: string;
        url: string;
        type: 'video' | 'image' | 'audio';
        title?: string;
        artist?: string;
        duration?: number;
        thumbnail?: string;
        qualities?: MediaQuality[];
    }>;
    profile?: {
        username: string;
        displayName?: string;
        avatarUrl?: string;
        bannerUrl?: string;
        bio?: string;
        followers?: string;
        following?: string;
        postsCount?: string;
    };
    originalUrl?: string;
    error?: string;
    message?: string;
    warning?: string;
    source?: string;
    isFlaskBackend?: boolean;
    availableResolutions?: string[];
    author?: string;
    views?: number;
    length?: number;
}
