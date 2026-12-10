/**
 * Live integration tests hit real third-party services and are therefore flaky by nature.
 * They are skipped unless explicitly enabled:  RUN_LIVE_TESTS=1 npm run test:live
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  extractInstagram,
  extractYouTube,
  extractTikTok,
  extractTwitter,
  extractPinterest,
} from '../server/engine/extractors';

describe('Live Integration Verification (Bug A, Bug B & Core Platforms)', { skip: !process.env.RUN_LIVE_TESTS }, () => {
  it('Bug A Live: extracts Instagram profile picture and metadata for a public profile URL', async () => {
    const res = await extractInstagram('https://www.instagram.com/nasa/?igsh=test123');
    assert.equal(res.success, true);
    assert.equal(res.mediaType, 'profile');
    assert.ok(res.profile?.avatarUrl && res.profile.avatarUrl.startsWith('https://'));
    assert.equal(res.profile?.username.toLowerCase(), 'nasa');
  });

  it('Bug B Live: extracts YouTube channel logo and banner for a public channel URL', async () => {
    const res = await extractYouTube('https://www.youtube.com/@NASA?si=shared_link');
    assert.equal(res.success, true);
    assert.equal(res.mediaType, 'profile');
    assert.ok(res.profile?.avatarUrl && res.profile.avatarUrl.startsWith('https://'));
    assert.ok(res.profile?.bannerUrl && res.profile.bannerUrl.startsWith('https://'));
    assert.ok((res.qualities?.length || 0) >= 2);
  });

  it('Live: extracts X/Twitter profile avatar and banner', async () => {
    const res = await extractTwitter('https://x.com/NASA');
    assert.equal(res.success, true);
    assert.equal(res.mediaType, 'profile');
    assert.ok(res.profile?.avatarUrl?.includes('pbs.twimg.com'));
  });

  it('Live: extracts TikTok video and TikTok profile', async () => {
    const videoRes = await extractTikTok('https://www.tiktok.com/@tiktok/video/7106594312292453675');
    assert.equal(videoRes.success, true);
    assert.equal(videoRes.mediaType, 'video');

    const profileRes = await extractTikTok('https://www.tiktok.com/@tiktok');
    assert.equal(profileRes.success, true);
    assert.equal(profileRes.mediaType, 'profile');
    assert.ok(profileRes.profile?.avatarUrl);
  });

  it('Live: extracts Pinterest pin and Pinterest profile', async () => {
    const pinRes = await extractPinterest('https://www.pinterest.com/pin/142567144449027286/');
    assert.equal(pinRes.success, true);
    assert.ok(pinRes.url?.includes('pinimg.com'));

    const profileRes = await extractPinterest('https://www.pinterest.com/nasa/');
    assert.equal(profileRes.success, true);
    assert.equal(profileRes.mediaType, 'profile');
    assert.ok(profileRes.profile?.avatarUrl?.includes('pinimg.com'));
  });
});


