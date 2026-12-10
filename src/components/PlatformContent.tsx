import React from 'react';
import { CheckCircle2, Zap, Shield, Smartphone, HelpCircle, ArrowRight } from 'lucide-react';
import clsx from 'clsx';

interface PlatformInfo {
  id: string;
  name: string;
  title: string;
  subtitle: string;
  description: string;
  steps: { title: string; desc: string }[];
  features: { title: string; desc: string }[];
  faqs: { q: string; a: string }[];
}

const PLATFORM_DATA: Record<string, PlatformInfo> = {
  youtube: {
    id: 'youtube',
    name: 'YouTube',
    title: 'YouTube 4K Video, Shorts & MP3 Audio Downloader',
    subtitle: 'Download YouTube videos in 4K, 2K, 1080p HD MP4 and crystal-clear MP3 audio with Turbo Streaming.',
    description: 'Ninja Downloader is a high-speed YouTube video downloader built for Android, iPhone, and desktop. Save long-form YouTube videos in 4K, 2K, 1080p, or 720p MP4, grab vertical YouTube Shorts without watermarks, or convert YouTube links to MP3 audio—100% free with zero pop-ups or app installs.',
    steps: [
      { title: 'Copy YouTube URL', desc: 'Copy the YouTube video or Shorts link from your browser address bar or tap Share -> Copy Link in the YouTube app.' },
      { title: 'Paste & Extract', desc: 'Paste the link into Ninja Downloader above. Our engine instantly loads all available 4K, 1080p, 720p MP4, and MP3 formats.' },
      { title: 'Download Instantly', desc: 'Choose your preferred MP4 quality or MP3 audio and start an ultra-fast direct browser download.' }
    ],
    features: [
      { title: 'True 4K & 1080p Turbo Merging', desc: 'Streams high-resolution video and audio merged live so you never get muted HD videos.' },
      { title: 'YouTube Shorts Saver', desc: 'Download vertical YouTube Shorts in crisp 1080p Full HD directly to your gallery.' },
      { title: 'Fast YouTube to MP3', desc: 'Extract music, podcasts, and lectures into clean MP3 audio files in seconds.' }
    ],
    faqs: [
      { q: 'How do I download YouTube videos in 1080p or 4K with sound?', a: 'Paste your YouTube link into Ninja Downloader, click Extract, and pick 4K, 2K, or 1080p MP4. Our turbo stream engine merges HD video and audio live for fast playback.' },
      { q: 'Can I convert YouTube videos to MP3 for free?', a: 'Yes! Select MP3 Audio from the format list after extracting any YouTube video or Shorts URL to download high-quality audio for free.' },
      { q: 'Does Ninja YouTube Downloader work on Android and iPhone?', a: 'Yes, it works natively in Chrome, Safari, Firefox, and Edge on Android, iOS, Windows, and macOS with no app required.' }
    ]
  },
  instagram: {
    id: 'instagram',
    name: 'Instagram',
    title: 'Instagram Reels, Video, Photo & Carousel Downloader',
    subtitle: 'Download Instagram Reels without watermark, save full photo carousels, and archive HD posts anonymously.',
    description: 'Save trending Instagram Reels with original audio, HD photos, and multi-slide carousels effortlessly. Ninja Downloader extracts original MP4 videos and JPG images directly from public Instagram links with zero login required.',
    steps: [
      { title: 'Copy Instagram Link', desc: 'Open Instagram, tap the Share icon or three dots (...) on any Reel or post, and select Copy Link.' },
      { title: 'Paste Link Above', desc: 'Paste the instagram.com URL into the Ninja Downloader input box and click Extract.' },
      { title: 'Save Reels or Slides', desc: 'Preview the Reel or carousel slides, then click Download to save the HD file to your device.' }
    ],
    features: [
      { title: 'Reels with Original Audio', desc: 'Save Instagram Reels in crisp 1080p HD MP4 with perfectly synced sound.' },
      { title: 'Multi-Slide Carousels', desc: 'Automatically extracts every photo and video slide from an Instagram carousel post.' },
      { title: '100% Anonymous & No Login', desc: 'Download public Instagram media privately without signing into your account.' }
    ],
    faqs: [
      { q: 'How do I download Instagram Reels with audio?', a: 'Copy the Reel link from the Instagram app, paste it at ninjadownloader.ai.studio/instagram-downloader, click Extract, and tap Download to save the 1080p MP4 with audio.' },
      { q: 'Does the creator know when I download their Instagram Reel?', a: 'No. Ninja Downloader fetches public media anonymously and never notifies the creator.' },
      { q: 'Can I download all photos from an Instagram carousel?', a: 'Yes! Paste the carousel post link and Ninja Downloader displays every slide so you can save them individually or in bulk.' }
    ]
  },
  tiktok: {
    id: 'tiktok',
    name: 'TikTok',
    title: 'TikTok Video Downloader Without Watermark (HD MP4 & MP3)',
    subtitle: 'Remove the TikTok watermark and save viral TikTok videos, photo slideshows, and MP3 sounds in HD.',
    description: 'Save clean TikTok videos offline without the bouncing username watermark. Ninja Downloader supports tiktok.com and vm.tiktok.com links to download unwatermarked HD MP4 videos, TikTok photo mode slideshows, and trending MP3 audio tracks in one click.',
    steps: [
      { title: 'Copy TikTok Link', desc: 'In the TikTok app, tap the Share arrow on the video and select Copy Link.' },
      { title: 'Paste into Ninja Downloader', desc: 'Paste the tiktok.com or vm.tiktok.com link into the box above and tap Extract.' },
      { title: 'Download No-Watermark', desc: 'Choose HD Video (No Watermark) or MP3 Audio to save immediately.' }
    ],
    features: [
      { title: 'Zero Watermarks', desc: 'Downloads the clean original MP4 video stream with no TikTok logo or username overlay.' },
      { title: 'TikTok Photo Slideshows', desc: 'Full support for TikTok photo swipe carousels along with their background sound.' },
      { title: 'Extract Viral MP3 Sounds', desc: 'Save just the MP3 audio track from any TikTok video in one tap.' }
    ],
    faqs: [
      { q: 'How does Ninja Downloader remove the TikTok watermark?', a: 'Our engine locates the original uploaded MP4 stream before the watermark overlay is applied, giving you crisp, clean HD video.' },
      { q: 'Does it work with short vm.tiktok.com links?', a: 'Yes! Both mobile short share links and desktop browser URLs are supported automatically.' },
      { q: 'Is there any daily limit on TikTok downloads?', a: 'No limits at all—enjoy unlimited watermark-free TikTok downloads 24/7.' }
    ]
  },
  facebook: {
    id: 'facebook',
    name: 'Facebook',
    title: 'Facebook Video & Reels Downloader (1080p HD)',
    subtitle: 'Download public Facebook Watch videos, FB Reels, and fb.watch clips in full HD MP4 with audio.',
    description: 'Save your favorite Facebook videos, funny clips, and Facebook Reels directly to Android, iOS, or PC. Ninja Downloader parses both facebook.com and fb.watch short links to deliver 1080p HD MP4 downloads with audio included.',
    steps: [
      { title: 'Copy Facebook Link', desc: 'Tap Share beneath any public Facebook video or Reel and choose Copy Link.' },
      { title: 'Paste Link Above', desc: 'Insert the link into Ninja Downloader and click Extract to load available video qualities.' },
      { title: 'Choose HD or SD', desc: 'Select 1080p Full HD, 720p, or SD MP4 to save the file directly.' }
    ],
    features: [
      { title: 'Facebook Reels & Watch', desc: 'Works cleanly with short-form FB Reels as well as long Facebook Watch videos.' },
      { title: 'Audio + Video Included', desc: 'Delivers playable HD MP4 files with crisp synced sound.' },
      { title: 'Supports fb.watch Links', desc: 'Compatible with both mobile fb.watch share links and full desktop URLs.' }
    ],
    faqs: [
      { q: 'Can I download Facebook Reels in 1080p HD with sound?', a: 'Yes, paste any public Facebook video or Reel URL and choose HD MP4 to save the complete video with synced audio.' },
      { q: 'Does it support fb.watch links?', a: 'Yes, both fb.watch mobile links and full facebook.com URLs are supported.' }
    ]
  },
  pinterest: {
    id: 'pinterest',
    name: 'Pinterest',
    title: 'Pinterest Video, Image & Idea Pin Downloader',
    subtitle: 'Save Pinterest videos, high-resolution images, GIFs, and Idea Pins directly to your device for free.',
    description: 'Archive inspiration boards, DIY recipe videos, and HD wallpapers offline. Ninja Downloader extracts original-resolution MP4 videos, GIFs, and uncompressed JPG images from pinterest.com and pin.it links without watermarks.',
    steps: [
      { title: 'Copy the Pin Link', desc: 'Open Pinterest, tap Share on any video or image pin, and choose Copy Link.' },
      { title: 'Paste into Ninja Downloader', desc: 'Paste the copied pinterest.com or pin.it URL into the input bar above.' },
      { title: 'Download in HD', desc: 'Click Extract and save the 1080p MP4 video or original high-res image.' }
    ],
    features: [
      { title: 'Idea Pins & Video Stories', desc: 'Full support for multi-page Pinterest Idea Pins and HD video pins.' },
      { title: 'Original Resolution', desc: 'Fetches raw, uncompressed media directly from Pinterest CDNs.' },
      { title: 'GIFs & HD Wallpapers', desc: 'Save animated Pinterest GIFs and sharp aesthetic photos in one click.' }
    ],
    faqs: [
      { q: 'How do I download Pinterest videos on iPhone or Android?', a: 'Copy the Pin link from the Pinterest app, open ninjadownloader.ai.studio in Safari or Chrome, paste the link, and tap Download.' },
      { q: 'Are there any watermarks on downloaded Pins?', a: 'No! Ninja Downloader saves the clean, original media file with zero watermarks.' }
    ]
  },
  x: {
    id: 'x',
    name: 'X (Twitter)',
    title: 'X (Twitter) Video & GIF Downloader (HD MP4)',
    subtitle: 'Save videos, GIFs, and multi-media tweets from X (formerly Twitter) in highest MP4 resolution.',
    description: 'Convert any public X / Twitter post containing a video or GIF into a permanent HD MP4 file on your phone or PC. Supports both x.com and twitter.com links with multiple resolution options.',
    steps: [
      { title: 'Copy Post Link', desc: 'Tap the Share icon beneath any X/Twitter post and select Copy Link.' },
      { title: 'Paste URL Above', desc: 'Paste the x.com or twitter.com link into the Ninja Downloader input field.' },
      { title: 'Select Resolution', desc: 'Pick 1080p, 720p, or 480p MP4 and download instantly.' }
    ],
    features: [
      { title: 'Twitter GIFs to MP4', desc: 'Download looping X/Twitter GIFs as clean, shareable MP4 videos.' },
      { title: 'Multi-Video Tweets', desc: 'Extracts every attached photo or video when a tweet has multiple media items.' },
      { title: 'x.com & twitter.com Ready', desc: 'Updated for X’s latest domain and high-bitrate video formats.' }
    ],
    faqs: [
      { q: 'How do I save a GIF from X / Twitter?', a: 'Copy the link to the post containing the GIF, paste it into Ninja Downloader, and download the MP4 file.' },
      { q: 'Does it work with both x.com and twitter.com links?', a: 'Yes, both domains work automatically.' }
    ]
  },
  reddit: {
    id: 'reddit',
    name: 'Reddit',
    title: 'Reddit Video Downloader with Sound (v.redd.it to MP4)',
    subtitle: 'Download Reddit videos with audio, GIFs, and multi-image galleries in one click.',
    description: 'Never save a silent Reddit video again. Ninja Downloader solves the v.redd.it split-audio problem by automatically finding and merging the hidden Reddit audio track with the HD video into a single playable MP4.',
    steps: [
      { title: 'Copy Reddit Post URL', desc: 'Tap Share -> Copy Link on any Reddit video, GIF, or gallery post.' },
      { title: 'Paste into Ninja Downloader', desc: 'Paste the reddit.com or redd.it URL into the search bar above.' },
      { title: 'Download MP4 with Sound', desc: 'Click Download to get a combined HD MP4 video file with full audio intact.' }
    ],
    features: [
      { title: 'Fixes Missing Audio', desc: 'Automatically merges Reddit’s separate v.redd.it video and audio tracks.' },
      { title: 'Reddit Image Galleries', desc: 'Extract and download multi-image subreddit gallery posts in HD.' },
      { title: 'Subreddit GIFs', desc: 'Save animated Reddit GIFs cleanly for offline viewing and sharing.' }
    ],
    faqs: [
      { q: 'Why do Reddit videos have no sound when saved normally?', a: 'Reddit hosts video and audio in two separate files on v.redd.it. Ninja Downloader combines both streams into one normal MP4 with sound.' },
      { q: 'Does it work with the official Reddit mobile app?', a: 'Yes! Tap Share -> Copy Link in the Reddit app and paste it here.' }
    ]
  },
  spotify: {
    id: 'spotify',
    name: 'Spotify',
    title: 'Spotify to MP3 Track, Playlist & Cover Art Downloader',
    subtitle: 'Download Spotify song MP3 audio, playlist tracks, and high-resolution album cover artwork free.',
    description: 'Extract Spotify track metadata, crisp MP3 audio, and uncompressed album cover artwork from any public open.spotify.com track or playlist link—directly in your browser with no app install.',
    steps: [
      { title: 'Copy Spotify Link', desc: 'In Spotify, tap the three dots (...) on a track or playlist, choose Share, and tap Copy Link.' },
      { title: 'Paste into Ninja Downloader', desc: 'Paste the open.spotify.com URL into the input bar above.' },
      { title: 'Download MP3 or Cover', desc: 'Save the MP3 audio track or high-resolution square album artwork.' }
    ],
    features: [
      { title: 'MP3 Audio Extraction', desc: 'Convert and download Spotify tracks and playlists as playable MP3 files.' },
      { title: 'HD Album Artwork', desc: 'Grab crisp cover art from any song, album, or playlist.' },
      { title: 'Instant Metadata Lookup', desc: 'Automatically detects track title, artist, duration, and playlist items.' }
    ],
    faqs: [
      { q: 'How do I download Spotify songs as MP3?', a: 'Copy any public open.spotify.com track or playlist link, paste it into Ninja Downloader, and click Download to save MP3 audio and cover art.' },
      { q: 'Do I need a Spotify Premium account?', a: 'No! Ninja Downloader works directly in your browser without requiring any Spotify login.' }
    ]
  },
  threads: {
    id: 'threads',
    name: 'Threads',
    title: 'Threads Video, Carousel & Photo Downloader',
    subtitle: 'Download Meta Threads videos, HD photos, and multi-media carousels in original quality.',
    description: 'Save high-quality videos, photography threads, and multi-photo carousels from Meta Threads effortlessly. Supports both threads.net and threads.com share links on Android, iOS, and desktop.',
    steps: [
      { title: 'Copy Threads Link', desc: 'Tap the Share icon under any Threads post and select Copy link.' },
      { title: 'Paste on Ninja Downloader', desc: 'Paste the threads.net or threads.com link into the box above.' },
      { title: 'Download Media', desc: 'Save individual HD photos, MP4 videos, or the full carousel in one click.' }
    ],
    features: [
      { title: 'Multi-Media Threads', desc: 'Extracts every single photo and video attached to a Thread carousel.' },
      { title: 'Uncompressed Quality', desc: 'Saves the exact HD resolution uploaded by the creator.' },
      { title: 'threads.net & threads.com', desc: 'Works with all official Meta Threads share links.' }
    ],
    faqs: [
      { q: 'How do I download a video from Threads on Android or iPhone?', a: 'Tap Share on the Threads post, copy the link, paste it at ninjadownloader.ai.studio/threads-downloader, and tap Download.' },
      { q: 'Does it support multi-photo Threads?', a: 'Yes! Every photo and video in a Thread carousel is shown so you can save whichever ones you need.' }
    ]
  },
  snapchat: {
    id: 'snapchat',
    name: 'Snapchat',
    title: 'Snapchat Spotlight & Public Story Video Downloader',
    subtitle: 'Save Snapchat Spotlight videos and public stories in vertical HD MP4 without watermarks.',
    description: 'Download viral Snapchat Spotlight videos and Public Stories directly to your phone or PC in clean 9:16 HD MP4 format with full audio—anonymously and without installing any third-party app.',
    steps: [
      { title: 'Share the Snap', desc: 'While watching a Snapchat Spotlight or Public Story, tap Share and choose Copy Link.' },
      { title: 'Paste on Ninja Downloader', desc: 'Paste your snapchat.com link into the downloader bar above.' },
      { title: 'Save MP4 Video', desc: 'Click Download to save the vertical HD video straight to your device.' }
    ],
    features: [
      { title: 'Spotlight Ready', desc: 'Built for Snapchat Spotlight viral video streams and public creator stories.' },
      { title: 'Clean Vertical HD', desc: 'Preserves native 9:16 mobile resolution with crystal-clear audio.' },
      { title: 'Anonymous Browser Save', desc: 'No login required and never sends screenshot or download alerts.' }
    ],
    faqs: [
      { q: 'Will someone know if I download their Snapchat Spotlight?', a: 'No! Downloading public Spotlight or Story links via Ninja Downloader is completely anonymous and never triggers a notification.' },
      { q: 'Can I download private Snaps sent in chat?', a: 'No, Ninja Downloader only supports publicly shareable Snapchat Spotlight and Story links.' }
    ]
  },
  linkedin: {
    id: 'linkedin',
    name: 'LinkedIn',
    title: 'LinkedIn Video & Native Post Downloader',
    subtitle: 'Save public LinkedIn videos, keynote clips, and product demos in 1080p HD MP4 offline.',
    description: 'Download insightful industry presentations, tutorials, and native LinkedIn videos in crisp HD MP4 format for offline reference and study—no LinkedIn login required.',
    steps: [
      { title: 'Copy Link to Post', desc: 'Click the three dots (...) on a public LinkedIn post and choose Copy link to post.' },
      { title: 'Paste into Ninja Downloader', desc: 'Paste the linkedin.com URL into the extractor box above.' },
      { title: 'Save HD MP4', desc: 'Download the native MP4 video directly to your phone or computer.' }
    ],
    features: [
      { title: 'HD Keynote & Demo Quality', desc: 'Preserves crisp slide text and presentation audio in up to 1080p.' },
      { title: 'No Account Needed', desc: 'Save public LinkedIn feed videos without connecting your profile.' },
      { title: 'Instant Extraction', desc: 'Extracts direct MP4 files cleanly from LinkedIn feed embeds.' }
    ],
    faqs: [
      { q: 'Can I download LinkedIn Learning courses?', a: 'No, Ninja Downloader only supports public feed posts and native LinkedIn videos, not paid courses.' },
      { q: 'Is LinkedIn video downloading free?', a: 'Yes, 100% free with unlimited downloads and no registration.' }
    ]
  },
};

const GENERAL_FAQS = [
  {
    q: 'Is Ninja Downloader free to use on Android, iPhone, and PC?',
    a: 'Yes! Ninja Downloader is 100% free with unlimited downloads and works in Chrome, Safari, Firefox, and Edge on Android, iOS, Windows, and Mac—no app installation needed.',
  },
  {
    q: 'Which platforms are supported by Ninja Downloader?',
    a: 'We support 11+ platforms: YouTube (4K, 2K, 1080p, Shorts, MP3), Instagram Reels & Carousels, TikTok without watermark, Facebook Reels & Watch, Pinterest, X (Twitter), Reddit with sound, Spotify MP3, Threads, Snapchat Spotlight, and LinkedIn.',
  },
  {
    q: 'Do downloaded videos have watermarks?',
    a: 'Never. Ninja Downloader retrieves original, watermark-free HD MP4 videos and audio directly from platform CDNs.',
  },
];

export const PlatformContent: React.FC<{
  activeTab: string;
  isLight?: boolean;
  onSelectPlatform?: (id: string) => void;
}> = ({ activeTab, isLight = false, onSelectPlatform }) => {
  const key = activeTab === 'twitter' ? 'x' : activeTab;
  const info = PLATFORM_DATA[key];

  const cardSurface = isLight
    ? 'bg-white/80 border-slate-900/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_20px_50px_-22px_rgba(15,23,42,0.1)]'
    : 'bg-[#0e111a]/75 border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_24px_60px_-24px_rgba(0,0,0,0.8)]';

  const innerSurface = isLight
    ? 'bg-slate-50/80 border-slate-900/[0.06]'
    : 'bg-white/[0.03] border-white/[0.07]';

  const headingText = isLight ? 'text-slate-950' : 'text-white';
  const subHeadingText = isLight ? 'text-slate-900' : 'text-white';
  const bodyText = isLight ? 'text-slate-600' : 'text-slate-400';
  const accentLabel = isLight ? 'text-rose-600' : 'text-cyan-400';

  if (!info) {
    return (
      <section aria-label="How Ninja Downloader Works" className="w-full max-w-[920px] mx-auto mt-14 space-y-8 text-left relative z-10">
        {/* How It Works */}
        <div className={clsx('backdrop-blur-xl rounded-3xl p-6 sm:p-10 border', cardSurface)}>
          <div className="text-center max-w-2xl mx-auto mb-8">
            <p className={clsx('inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] mb-2.5', accentLabel)}>
              <Zap className="w-3.5 h-3.5" /> Fast 3-Step Guide
            </p>
            <h2 className={clsx('font-display text-2xl sm:text-3xl font-extrabold tracking-tight', headingText)}>
              How to Download HD Videos & MP3 Free Online
            </h2>
            <p className={clsx('text-sm mt-2', bodyText)}>
              Save 4K YouTube videos, Instagram Reels, TikToks without watermark, and MP3 audio across 11+ networks—no app or login required.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
            {[
              { step: '01', title: 'Copy the Video or Audio URL', desc: 'Open YouTube, Instagram, TikTok, Facebook, Pinterest, X, Reddit, or Spotify, tap Share, and copy the link.' },
              { step: '02', title: 'Paste into Ninja Downloader', desc: 'Paste the URL into the box above. Our smart extractor auto-detects the platform and loads every HD & MP3 stream.' },
              { step: '03', title: 'Download in 4K, 1080p or MP3', desc: 'Pick your preferred quality and save clean, watermark-free files directly to Android, iPhone, or PC.' }
            ].map((item) => (
              <div key={item.step} className={clsx('p-5 rounded-2xl border', innerSurface)}>
                <span className="font-mono text-2xl font-bold bg-gradient-to-r from-[#ff165d] to-[#00f0ff] bg-clip-text text-transparent block mb-2.5">
                  {item.step}
                </span>
                <h3 className={clsx('font-display text-base font-bold mb-1.5', subHeadingText)}>{item.title}</h3>
                <p className={clsx('text-xs leading-relaxed', bodyText)}>{item.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Why Choose Ninja Downloader */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
          <div className={clsx('p-6 rounded-3xl border backdrop-blur-xl', cardSurface)}>
            <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center justify-center mb-4">
              <Shield className="w-5 h-5" />
            </div>
            <h3 className={clsx('font-display font-bold text-base mb-1.5', subHeadingText)}>Zero Watermarks & 4K Quality</h3>
            <p className={clsx('text-xs leading-relaxed', bodyText)}>
              Direct CDN extraction and live Turbo stream merging deliver true 4K, 2K, 1080p HD MP4, and 320kbps MP3 without watermarks.
            </p>
          </div>
          <div className={clsx('p-6 rounded-3xl border backdrop-blur-xl', cardSurface)}>
            <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-500 flex items-center justify-center mb-4">
              <Smartphone className="w-5 h-5" />
            </div>
            <h3 className={clsx('font-display font-bold text-base mb-1.5', subHeadingText)}>Works on Android, iOS & PC</h3>
            <p className={clsx('text-xs leading-relaxed', bodyText)}>
              Use Ninja Downloader directly in Chrome, Safari, or Edge, or install our lightweight PWA to your home screen for 1-tap access.
            </p>
          </div>
          <div className={clsx('p-6 rounded-3xl border backdrop-blur-xl', cardSurface)}>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 flex items-center justify-center mb-4">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <h3 className={clsx('font-display font-bold text-base mb-1.5', subHeadingText)}>100% Free & Private</h3>
            <p className={clsx('text-xs leading-relaxed', bodyText)}>
              No accounts, no subscriptions, and zero server-side download logs. Your history stays strictly inside your own browser.
            </p>
          </div>
        </div>

        {/* General FAQs */}
        <div className={clsx('backdrop-blur-xl rounded-3xl p-6 sm:p-10 border', cardSurface)}>
          <div className="flex items-center gap-2.5 mb-5">
            <HelpCircle className="w-5 h-5 text-[#ff165d]" />
            <h2 className={clsx('font-display text-xl font-extrabold tracking-tight', headingText)}>
              Frequently Asked Questions
            </h2>
          </div>
          <div className="space-y-3">
            {GENERAL_FAQS.map((faq, idx) => (
              <div key={idx} className={clsx('p-4 sm:p-5 rounded-2xl border', innerSurface)}>
                <h3 className={clsx('font-display font-bold text-sm mb-1.5', subHeadingText)}>{faq.q}</h3>
                <p className={clsx('text-xs leading-relaxed', bodyText)}>{faq.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-label={`${info.name} Downloader Guide`} className="w-full max-w-[920px] mx-auto mt-14 space-y-8 text-left relative z-10">
      {/* Platform Overview & Steps */}
      <div className={clsx('backdrop-blur-xl rounded-3xl p-6 sm:p-10 border', cardSurface)}>
        <div className="max-w-3xl">
          <p className={clsx('inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] mb-2.5', accentLabel)}>
            <Zap className="w-3.5 h-3.5" /> Free {info.name} Downloader
          </p>
          <h2 className={clsx('font-display text-2xl sm:text-3xl font-extrabold tracking-tight mb-3', headingText)}>
            {info.title}
          </h2>
          <p className={clsx('text-sm leading-relaxed mb-7', bodyText)}>
            {info.description}
          </p>
        </div>

        <h3 className={clsx('font-display text-base font-bold mb-4', subHeadingText)}>
          How to Download from {info.name}
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 mb-8">
          {info.steps.map((s, idx) => (
            <div key={idx} className={clsx('p-5 rounded-2xl border', innerSurface)}>
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#ff165d] to-[#e11d48] text-white font-mono font-bold text-xs flex items-center justify-center mb-3 shadow-[0_6px_16px_-4px_rgba(255,22,93,0.45)]">
                0{idx + 1}
              </div>
              <h4 className={clsx('font-display font-bold text-sm mb-1.5', subHeadingText)}>{s.title}</h4>
              <p className={clsx('text-xs leading-relaxed', bodyText)}>{s.desc}</p>
            </div>
          ))}
        </div>

        <h3 className={clsx('font-display text-base font-bold mb-4', subHeadingText)}>
          Key Features of Our {info.name} Downloader
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {info.features.map((f, idx) => (
            <div key={idx} className={clsx('flex items-start gap-3 p-4 rounded-2xl border', innerSurface)}>
              <CheckCircle2 className="w-4 h-4 text-cyan-500 shrink-0 mt-0.5" />
              <div>
                <h4 className={clsx('font-semibold text-xs mb-1', subHeadingText)}>{f.title}</h4>
                <p className={clsx('text-xs leading-relaxed', bodyText)}>{f.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Platform Specific FAQs */}
      <div className={clsx('backdrop-blur-xl rounded-3xl p-6 sm:p-10 border', cardSurface)}>
        <div className="flex items-center gap-2.5 mb-5">
          <HelpCircle className="w-5 h-5 text-[#ff165d]" />
          <h3 className={clsx('font-display text-xl font-extrabold tracking-tight', headingText)}>
            Frequently Asked Questions ({info.name})
          </h3>
        </div>
        <div className="space-y-3">
          {info.faqs.map((faq, idx) => (
            <div key={idx} className={clsx('p-4 sm:p-5 rounded-2xl border', innerSurface)}>
              <h4 className={clsx('font-display font-bold text-sm mb-1.5', subHeadingText)}>{faq.q}</h4>
              <p className={clsx('text-xs leading-relaxed', bodyText)}>{faq.a}</p>
            </div>
          ))}
        </div>
        {onSelectPlatform && (
          <div className={clsx('mt-6 pt-5 border-t flex flex-wrap items-center justify-between gap-3', isLight ? 'border-slate-900/[0.07]' : 'border-white/[0.08]')}>
            <span className={clsx('text-xs', bodyText)}>Need to download from another network?</span>
            <button
              type="button"
              onClick={() => onSelectPlatform('all')}
              className={clsx('inline-flex items-center gap-1.5 text-xs font-bold hover:underline cursor-pointer', accentLabel)}
            >
              Explore All 11+ Supported Platforms <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
export default PlatformContent;
