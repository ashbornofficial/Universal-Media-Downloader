/** Server-side rendering of the SPA shell: deployment origin, per-route SEO meta tags & Schema.org JSON-LD. */

interface FaqItem {
  q: string;
  a: string;
}

interface RouteMeta {
  title: string;
  desc: string;
  keywords: string;
  breadcrumbName: string;
  appName?: string;
  platformName?: string;
  isDownloader?: boolean;
  faqs?: FaqItem[];
}

export const ROUTE_META: Record<string, RouteMeta> = {
  '/': {
    title: 'Free Video Downloader — YouTube, IG, TikTok | Ninja',
    desc: 'Download YouTube 4K videos, Shorts, Instagram Reels, TikTok without watermark, Facebook & MP3 audio free in HD. Ultra-fast online downloader for mobile & PC.',
    keywords: 'video downloader, free video downloader, online video downloader, youtube video downloader, instagram reels downloader, tiktok downloader without watermark, mp3 downloader, ninja downloader',
    breadcrumbName: 'Home',
    appName: 'Ninja Downloader — Free Online Video & Audio Downloader',
    isDownloader: true,
    faqs: [
      {
        q: 'Is Ninja Downloader free to use on Android, iPhone, and PC?',
        a: 'Yes, Ninja Downloader is 100% free with unlimited downloads and works directly in Chrome, Safari, Firefox, and Edge on Android, iOS, Windows, and Mac without installing any app.',
      },
      {
        q: 'Which platforms does Ninja Downloader support?',
        a: 'Ninja Downloader supports 11+ major platforms including YouTube (4K, 1080p, Shorts, MP3), Instagram Reels & Carousels, TikTok without watermark, Facebook, Pinterest, X (Twitter), Reddit with sound, Spotify, Threads, Snapchat, and LinkedIn.',
      },
      {
        q: 'Do downloaded videos have a watermark?',
        a: 'No. Ninja Downloader extracts original, watermark-free HD MP4 videos and audio directly from platform CDNs.',
      },
    ],
  },
  '/youtube-downloader': {
    title: 'YouTube Video Downloader — 4K, 1080p & MP3 | Ninja',
    desc: 'Download YouTube videos, Shorts, and playlists in 4K, 2K, 1080p HD MP4 or 320kbps MP3 audio free. Ultra-fast YouTube downloader with instant browser streaming.',
    keywords: 'youtube video downloader, download youtube videos, youtube downloader online free, youtube shorts downloader, youtube to mp3, 4k youtube downloader, youtube mp4 downloader',
    breadcrumbName: 'YouTube Downloader',
    appName: 'Ninja YouTube Video, Shorts & MP3 Downloader',
    platformName: 'YouTube',
    isDownloader: true,
    faqs: [
      {
        q: 'How do I download YouTube videos in 1080p or 4K with sound?',
        a: 'Paste any YouTube video or Shorts URL into Ninja Downloader, click Extract, and select 4K, 2K, or 1080p MP4. Our turbo engine merges HD video and audio live for instant download.',
      },
      {
        q: 'Can I convert YouTube videos to MP3 audio for free?',
        a: 'Yes, select the MP3 Audio format after pasting a YouTube link to download crisp audio directly to your phone or computer.',
      },
      {
        q: 'Does Ninja Downloader work for YouTube Shorts on Android and iPhone?',
        a: 'Yes! Copy any YouTube Shorts link from the YouTube app and paste it into Ninja Downloader to save vertical 1080p HD MP4 files with no watermark.',
      },
    ],
  },
  '/instagram-downloader': {
    title: 'Instagram Reels & Video Downloader HD Free | Ninja',
    desc: 'Download Instagram Reels, videos, HD photos, and multi-slide carousels free without watermark or login. Fast Instagram Reels downloader for Android, iOS & PC.',
    keywords: 'instagram reels downloader, instagram video downloader, download instagram reels, insta reel download, instagram photo downloader, ig downloader online free',
    breadcrumbName: 'Instagram Downloader',
    appName: 'Ninja Instagram Reels & Carousel Downloader',
    platformName: 'Instagram',
    isDownloader: true,
    faqs: [
      {
        q: 'How do I download Instagram Reels with audio?',
        a: 'Copy the Reel link from Instagram, paste it into Ninja Downloader, click Extract, and tap Download to save the 1080p HD MP4 video with original audio.',
      },
      {
        q: 'Do I need to log into my Instagram account?',
        a: 'No login is required. Ninja Downloader extracts public Instagram Reels, posts, and carousels anonymously without asking for your password.',
      },
      {
        q: 'Can I download all photos from an Instagram carousel?',
        a: 'Yes, pasting a multi-slide Instagram post displays every photo and video slide so you can save them individually or all at once.',
      },
    ],
  },
  '/tiktok-downloader': {
    title: 'TikTok Video Downloader Without Watermark HD | Ninja',
    desc: 'Download TikTok videos without watermark in HD MP4 or MP3 audio free. Save viral TikToks, photo slideshows, and sounds fast on Android, iPhone, and desktop.',
    keywords: 'tiktok downloader, tiktok video downloader without watermark, download tiktok video, tiktok no watermark, tiktok to mp4, tiktok mp3 downloader, save tiktok',
    breadcrumbName: 'TikTok Downloader',
    appName: 'Ninja TikTok No-Watermark Downloader',
    platformName: 'TikTok',
    isDownloader: true,
    faqs: [
      {
        q: 'How does Ninja Downloader remove the TikTok watermark?',
        a: 'Our extractor fetches the original clean MP4 stream before the username watermark overlay is applied, giving you crisp HD watermark-free videos.',
      },
      {
        q: 'Does it support short vm.tiktok.com share links?',
        a: 'Yes, both mobile share links and full tiktok.com browser URLs are supported automatically.',
      },
    ],
  },
  '/facebook-downloader': {
    title: 'Facebook Video & Reels Downloader 1080p HD | Ninja',
    desc: 'Download Facebook videos, FB Reels, and fb.watch clips in 1080p Full HD MP4 with audio free. Fast online Facebook video downloader with no app required.',
    keywords: 'facebook video downloader, fb video download, facebook reels downloader, download facebook video hd, fb watch downloader, facebook to mp4',
    breadcrumbName: 'Facebook Downloader',
    appName: 'Ninja Facebook Video & Reels Downloader',
    platformName: 'Facebook',
    isDownloader: true,
    faqs: [
      {
        q: 'Can I download Facebook Reels in 1080p HD with sound?',
        a: 'Yes, paste any public Facebook video or Reel URL and choose HD MP4 to save the complete video with synced audio.',
      },
      {
        q: 'Does Ninja Downloader support fb.watch short links?',
        a: 'Yes, both fb.watch mobile links and standard facebook.com URLs work seamlessly.',
      },
    ],
  },
  '/pinterest-downloader': {
    title: 'Pinterest Video, Image & GIF Downloader HD | Ninja',
    desc: 'Download Pinterest videos, high-resolution images, Idea Pins, and GIFs in HD MP4 & JPG free without watermark. Fast Pinterest downloader for mobile & PC.',
    keywords: 'pinterest video downloader, download pinterest video, pinterest image downloader, pinterest downloader online, pinterest pin saver, pinterest gif download',
    breadcrumbName: 'Pinterest Downloader',
    appName: 'Ninja Pinterest Video & Image Downloader',
    platformName: 'Pinterest',
    isDownloader: true,
    faqs: [
      {
        q: 'How do I download Pinterest videos on Android or iPhone?',
        a: 'Tap Share on any Pinterest video pin, select Copy Link, paste it into Ninja Downloader, and download the clean HD MP4 file directly to your gallery.',
      },
      {
        q: 'Are Pinterest images saved in original resolution?',
        a: 'Yes, Ninja Downloader fetches the raw uncompressed image or HD video stream directly from Pinterest servers.',
      },
    ],
  },
  '/x-downloader': {
    title: 'X (Twitter) Video & GIF Downloader HD MP4 | Ninja',
    desc: 'Download X (Twitter) videos, GIFs, and multi-video tweets in 1080p HD MP4 free. Supports x.com and twitter.com links instantly on Android, iPhone, and desktop.',
    keywords: 'twitter video downloader, x video downloader, download twitter video, twitter gif downloader, save tweet video, x to mp4 online free',
    breadcrumbName: 'X (Twitter) Downloader',
    appName: 'Ninja X (Twitter) Video & GIF Downloader',
    platformName: 'X (Twitter)',
    isDownloader: true,
    faqs: [
      {
        q: 'How do I download a GIF from X / Twitter?',
        a: 'Copy the link to any Tweet containing a GIF or video, paste it into Ninja Downloader, and save it as a crisp MP4 file.',
      },
      {
        q: 'Does it work with both x.com and twitter.com links?',
        a: 'Yes, both x.com and twitter.com post URLs are supported.',
      },
    ],
  },
  '/reddit-downloader': {
    title: 'Reddit Video Downloader With Sound (MP4) | Ninja',
    desc: 'Download Reddit videos with audio, GIFs, and image galleries in HD MP4 free. Automatically merges v.redd.it video and sound for instant saving on mobile & PC.',
    keywords: 'reddit video downloader, download reddit video with sound, reddit downloader with audio, v.redd.it downloader, reddit gif saver, reddit gallery downloader',
    breadcrumbName: 'Reddit Downloader',
    appName: 'Ninja Reddit Video Downloader with Sound',
    platformName: 'Reddit',
    isDownloader: true,
    faqs: [
      {
        q: 'Why do downloaded Reddit videos usually have no sound?',
        a: 'Reddit stores video and audio in two separate v.redd.it files. Ninja Downloader automatically combines both tracks into one standard MP4 with sound.',
      },
      {
        q: 'Can I download Reddit multi-image galleries?',
        a: 'Yes, pasting a Reddit gallery URL extracts every HD image so you can save them individually or in bulk.',
      },
    ],
  },
  '/spotify-downloader': {
    title: 'Spotify to MP3 Downloader — Free Song & Cover | Ninja',
    desc: 'Download Spotify tracks, playlist audio in MP3, and high-res album cover art free online. Fast Spotify downloader works on Android, iPhone, and desktop.',
    keywords: 'spotify downloader, spotify to mp3, download spotify songs free, spotify track downloader, spotify playlist downloader, spotify cover art downloader',
    breadcrumbName: 'Spotify Downloader',
    appName: 'Ninja Spotify to MP3 Audio Downloader',
    platformName: 'Spotify',
    isDownloader: true,
    faqs: [
      {
        q: 'How do I download Spotify songs as MP3?',
        a: 'Copy any open.spotify.com track or playlist link, paste it into Ninja Downloader, and click Download to save the MP3 audio and HD cover artwork.',
      },
      {
        q: 'Is Ninja Spotify Downloader free without Spotify Premium?',
        a: 'Yes, you can extract track metadata, album covers, and MP3 audio directly in your browser for free.',
      },
    ],
  },
  '/threads-downloader': {
    title: 'Threads Video & Photo Downloader HD Free | Ninja',
    desc: 'Download Meta Threads videos, HD photos, and multi-media carousels free in original quality. Supports threads.net and threads.com links on mobile & PC.',
    keywords: 'threads video downloader, download threads video, meta threads downloader, threads photo saver, threads carousel downloader, threads to mp4',
    breadcrumbName: 'Threads Downloader',
    appName: 'Ninja Threads Video & Photo Downloader',
    platformName: 'Threads',
    isDownloader: true,
    faqs: [
      {
        q: 'How do I save videos from Meta Threads?',
        a: 'Tap Share on a Threads post, copy the link, paste it into Ninja Downloader, and download the original HD MP4 video or photo.',
      },
    ],
  },
  '/snapchat-downloader': {
    title: 'Snapchat Spotlight & Story Video Downloader | Ninja',
    desc: 'Download Snapchat Spotlight videos and public stories in vertical HD MP4 without watermark free. Fast online Snapchat downloader for Android, iOS & PC.',
    keywords: 'snapchat video downloader, snapchat spotlight downloader, download snapchat story, save snapchat video hd, snapchat downloader online free',
    breadcrumbName: 'Snapchat Downloader',
    appName: 'Ninja Snapchat Spotlight Downloader',
    platformName: 'Snapchat',
    isDownloader: true,
    faqs: [
      {
        q: 'Does Snapchat notify the creator when I download a Spotlight video?',
        a: 'No. Downloading public Snapchat Spotlight and Story links via Ninja Downloader is anonymous and never triggers a notification.',
      },
    ],
  },
  '/linkedin-downloader': {
    title: 'LinkedIn Video & Post Downloader HD MP4 | Ninja',
    desc: 'Download public LinkedIn native videos, presentations, and keynote clips in 1080p HD MP4 free. No login needed — fast LinkedIn video downloader online.',
    keywords: 'linkedin video downloader, download linkedin video, linkedin post saver, save linkedin video mp4, linkedin media downloader free',
    breadcrumbName: 'LinkedIn Downloader',
    appName: 'Ninja LinkedIn Video Downloader',
    platformName: 'LinkedIn',
    isDownloader: true,
    faqs: [
      {
        q: 'How do I download a video from a LinkedIn post?',
        a: 'Click the three dots on the LinkedIn post, choose Copy link to post, paste it into Ninja Downloader, and save the HD MP4 video.',
      },
    ],
  },
  '/faq': {
    title: 'FAQ — Ninja Downloader Help & Guides',
    desc: 'Answers to frequently asked questions about downloading YouTube 4K videos, Instagram Reels, TikTok no-watermark clips, MP3 audio, and mobile saving.',
    keywords: 'ninja downloader faq, how to download youtube videos, how to download instagram reels, video downloader help',
    breadcrumbName: 'FAQ',
  },
  '/about': {
    title: 'About Ninja Downloader — Fast Universal Media Saver',
    desc: 'Learn how Ninja Downloader delivers fast, free, watermark-free HD video and MP3 audio downloads across 11+ social platforms with zero tracking.',
    keywords: 'about ninja downloader, universal video downloader, safe online video downloader',
    breadcrumbName: 'About',
  },
  '/contact': {
    title: 'Contact Ninja Downloader — Support & Inquiries',
    desc: 'Get in touch with the Ninja Downloader team for bug reports, feature requests, platform support, or legal inquiries.',
    keywords: 'contact ninja downloader, video downloader support',
    breadcrumbName: 'Contact',
  },
  '/privacy-policy': {
    title: 'Privacy Policy — Ninja Downloader',
    desc: 'Read Ninja Downloader’s Privacy Policy. We keep your downloads private with zero login, zero server history tracking, and browser-only storage.',
    keywords: 'ninja downloader privacy policy',
    breadcrumbName: 'Privacy Policy',
  },
  '/terms': {
    title: 'Terms & Conditions — Ninja Downloader',
    desc: 'Review the Terms and Conditions for using Ninja Downloader’s free online social media video and audio downloading tools.',
    keywords: 'ninja downloader terms and conditions',
    breadcrumbName: 'Terms & Conditions',
  },
  '/cookie-policy': {
    title: 'Cookie Policy — Ninja Downloader',
    desc: 'Learn how Ninja Downloader uses minimal browser storage for theme preferences and local download history.',
    keywords: 'ninja downloader cookie policy',
    breadcrumbName: 'Cookie Policy',
  },
  '/dmca': {
    title: 'DMCA & Copyright Policy — Ninja Downloader',
    desc: 'Ninja Downloader respects intellectual property rights. View our DMCA compliance and copyright notice guidelines.',
    keywords: 'ninja downloader dmca, copyright policy',
    breadcrumbName: 'DMCA',
  },
};

const escapeAttr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const safeJsonLd = (obj: unknown): string =>
  JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

function buildStructuredData(meta: RouteMeta, reqPath: string, siteUrl: string, canonical: string): string {
  const origin = siteUrl.replace(/\/+$/, '');
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'WebSite',
      '@id': `${origin}/#website`,
      name: 'Ninja Downloader',
      url: `${origin}/`,
      potentialAction: {
        '@type': 'SearchAction',
        target: `${origin}/?url={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
    {
      '@type': 'Organization',
      '@id': `${origin}/#organization`,
      name: 'Ninja Downloader',
      url: `${origin}/`,
      logo: {
        '@type': 'ImageObject',
        url: `${origin}/icon-512.png`,
        width: 512,
        height: 512,
      },
    },
  ];

  const breadcrumbItems: Record<string, unknown>[] = [
    { '@type': 'ListItem', position: 1, name: 'Home', item: `${origin}/` },
  ];
  if (reqPath !== '/') {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 2,
      name: meta.breadcrumbName,
      item: canonical,
    });
  }
  graph.push({
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems,
  });

  if (meta.isDownloader) {
    graph.push({
      '@type': 'WebApplication',
      name: meta.appName || meta.title,
      url: canonical,
      description: meta.desc,
      applicationCategory: 'MultimediaApplication',
      operatingSystem: 'Android, iOS, Windows, macOS, Linux',
      browserRequirements: 'Requires JavaScript. Works in Chrome, Safari, Firefox, Edge.',
      image: `${origin}/banner.jpg`,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
      featureList: [
        '4K, 2K, 1080p, 720p HD MP4 Video Downloads',
        '320kbps MP3 Audio Extraction',
        'No Watermarks & Original Quality',
        'Supports YouTube, Instagram, TikTok, Facebook, X, Pinterest, Reddit, Spotify, Threads, Snapchat, LinkedIn',
        'Free Online PWA — No Login or Software Required',
      ],
    });

    const targetLabel = meta.platformName || 'Social Media';
    graph.push({
      '@type': 'HowTo',
      name: `How to Download ${targetLabel} Videos with Ninja Downloader`,
      description: `Save ${targetLabel} videos, Reels, Shorts, or MP3 audio in 3 fast steps.`,
      totalTime: 'PT15S',
      step: [
        {
          '@type': 'HowToStep',
          position: 1,
          name: `Copy the ${targetLabel} link`,
          text: `Open ${targetLabel}, tap Share on the video or post you want to save, and select Copy Link.`,
        },
        {
          '@type': 'HowToStep',
          position: 2,
          name: 'Paste into Ninja Downloader',
          text: `Paste the copied URL into the input field at ${canonical} and click Extract.`,
        },
        {
          '@type': 'HowToStep',
          position: 3,
          name: 'Download in HD MP4 or MP3',
          text: 'Select your preferred quality (4K, 1080p, 720p MP4, or MP3 audio) and click Download.',
        },
      ],
    });
  }

  if (meta.faqs && meta.faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: meta.faqs.map((faq) => ({
        '@type': 'Question',
        name: faq.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.a,
        },
      })),
    });
  }

  return `<script type="application/ld+json">${safeJsonLd({
    '@context': 'https://schema.org',
    '@graph': graph,
  })}</script>`;
}

/** Fill in the deployment's real origin, per-route SEO tags, canonical link, and Schema.org JSON-LD. */
export function renderIndexHtml(html: string, reqPath: string, siteUrl: string): string {
  const origin = siteUrl.replace(/\/+$/, '');
  const normalizedPath = reqPath === '/' ? '/' : reqPath.replace(/\/+$/, '');
  let out = html.replaceAll('__SITE_URL__', origin);

  const meta = ROUTE_META[normalizedPath] || ROUTE_META['/'];
  const canonical = `${origin}${normalizedPath === '/' ? '/' : normalizedPath}`;
  const ogImage = `${origin}/banner.jpg`;
  const t = escapeAttr(meta.title);
  const d = escapeAttr(meta.desc);
  const k = escapeAttr(meta.keywords);
  const c = escapeAttr(canonical);
  const img = escapeAttr(ogImage);

  // Replace existing head tags cleanly
  if (/<title[^>]*>.*?<\/title>/is.test(out)) {
    out = out.replace(/<title[^>]*>.*?<\/title>/is, `<title data-rh="true">${t}</title>`);
  }
  if (/<meta[^>]*name="description"[^>]*\/?>/i.test(out)) {
    out = out.replace(/<meta[^>]*name="description"[^>]*\/?>/i, `<meta name="description" data-rh="true" content="${d}" />`);
  }
  if (/<meta[^>]*name="keywords"[^>]*\/?>/i.test(out)) {
    out = out.replace(/<meta[^>]*name="keywords"[^>]*\/?>/i, `<meta name="keywords" data-rh="true" content="${k}" />`);
  }
  if (/<meta[^>]*property="og:title"[^>]*\/?>/i.test(out)) {
    out = out.replace(/<meta[^>]*property="og:title"[^>]*\/?>/i, `<meta property="og:title" data-rh="true" content="${t}" />`);
  }
  if (/<meta[^>]*property="og:description"[^>]*\/?>/i.test(out)) {
    out = out.replace(/<meta[^>]*property="og:description"[^>]*\/?>/i, `<meta property="og:description" data-rh="true" content="${d}" />`);
  }
  if (/<meta[^>]*property="og:url"[^>]*\/?>/i.test(out)) {
    out = out.replace(/<meta[^>]*property="og:url"[^>]*\/?>/i, `<meta property="og:url" data-rh="true" content="${c}" />`);
  }
  if (/<meta[^>]*name="twitter:title"[^>]*\/?>/i.test(out)) {
    out = out.replace(/<meta[^>]*name="twitter:title"[^>]*\/?>/i, `<meta name="twitter:title" data-rh="true" content="${t}" />`);
  }
  if (/<meta[^>]*name="twitter:description"[^>]*\/?>/i.test(out)) {
    out = out.replace(/<meta[^>]*name="twitter:description"[^>]*\/?>/i, `<meta name="twitter:description" data-rh="true" content="${d}" />`);
  }

  // Canonical link (replace existing or inject before </head>)
  const canonicalTag = `<link rel="canonical" href="${c}" />`;
  if (/<link[^>]*rel="canonical"[^>]*\/?>/i.test(out)) {
    out = out.replace(/<link[^>]*rel="canonical"[^>]*\/?>/i, canonicalTag);
  } else {
    out = out.replace('</head>', `${canonicalTag}\n</head>`);
  }

  // Ensure OG & Twitter images exist
  if (!out.includes('property="og:image"')) {
    out = out.replace(
      '</head>',
      `<meta property="og:image" content="${img}" />\n<meta property="og:image:width" content="1200" />\n<meta property="og:image:height" content="630" />\n<meta property="og:image:alt" content="${t}" />\n</head>`
    );
  }
  if (!out.includes('name="twitter:image"')) {
    out = out.replace(
      '</head>',
      `<meta name="twitter:image" content="${img}" />\n<meta name="twitter:image:alt" content="${t}" />\n</head>`
    );
  }

  // Replace base JSON-LD block (or inject before </head>) with route-specific @graph
  const jsonLdScript = buildStructuredData(meta, normalizedPath, origin, canonical);
  if (/<script[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/i.test(out)) {
    out = out.replace(/<script[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/i, jsonLdScript);
  } else {
    out = out.replace('</head>', `${jsonLdScript}\n</head>`);
  }

  return out;
}
