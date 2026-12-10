import React, { useState, useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { StaticPageView } from '../components/StaticPageView';
import { Youtube, ExternalLink } from 'lucide-react';

function useThemeState() {
  const [isLight, setIsLightState] = useState<boolean>(() => {
    try {
      const explicit = localStorage.getItem('theme_user_set');
      if (explicit) {
        return localStorage.getItem('theme') === 'light';
      }
      return false;
    } catch (e) {
      return false;
    }
  });

  const setIsLight = (val: boolean) => {
    try {
      localStorage.setItem('theme_user_set', 'true');
    } catch {}
    setIsLightState(val);
  };

  useEffect(() => {
    try {
      localStorage.setItem('theme', isLight ? 'light' : 'dark');
      const bg = isLight ? '#f6f7fb' : '#06070b';
      if (isLight) {
        document.documentElement.classList.remove('dark');
      } else {
        document.documentElement.classList.add('dark');
      }
      document.documentElement.style.backgroundColor = bg;
      document.body.style.backgroundColor = bg;
    } catch {}
  }, [isLight]);

  return { isLight, setIsLight };
}

export function PrivacyPolicy() {
  const theme = useThemeState();
  return (
    <StaticPageView title="Privacy Policy" description="How Ninja Downloader handles user data and privacy." {...theme}>
      <div className="space-y-6">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">1. Introduction</h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            Welcome to Ninja Downloader. We respect your privacy and are committed to protecting your personal data. This privacy policy informs you about how we handle information when you visit and use our web application.
          </p>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">2. Data We Do Not Collect</h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            Ninja Downloader does not collect personal identity information, create user profiles, or store any media downloaded through our service. The application functions strictly as a client utility to fetch and direct public content URLs to your device. Media files are transferred on-the-fly and never retained on our servers.
          </p>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">3. Local Storage Usage</h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            We use your browser's local storage exclusively for essential user preferences:
          </p>
          <ul className="list-disc pl-5 mt-2 space-y-1 text-slate-600 dark:text-slate-300">
            <li>Remembering your Light or Dark appearance theme preference.</li>
            <li>Storing your recent search and download history locally on your own device.</li>
            <li>Remembering your agreement to usage terms.</li>
          </ul>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed mt-2">
            This data never leaves your browser and can be cleared by you at any time via your browser settings or the in-app history clear button.
          </p>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">4. Third-Party Links & Services</h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            Our tool processes URLs provided by you that point to third-party social media platforms (such as YouTube, Instagram, Pinterest, TikTok, Facebook, Reddit, X, LinkedIn). When accessing external media, their respective terms of service and privacy policies apply.
          </p>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">5. Children's Privacy</h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            Our service is intended for general audiences and does not knowingly collect information from children under 13.
          </p>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">6. Changes to this Policy</h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            Any updates to this policy will be published on this page with an updated revision date.
          </p>
        </div>
      </div>
    </StaticPageView>
  );
}

export function TermsConditions() {
  const theme = useThemeState();

  const clauses = [
    {
      id: '01',
      title: '1. Acceptance of Terms',
      body: 'By accessing and using Ninja Downloader, you agree to be bound by these Terms and Conditions and all applicable laws and regulations. If you do not agree with any of these terms, you are prohibited from using or accessing this site.',
    },
    {
      id: '02',
      title: '2. Permitted Use & Personal License',
      body: 'Ninja Downloader is provided strictly for personal, non-commercial offline viewing and archival purposes. You agree to only download content for which you possess the legal right, ownership, or explicit permission from the copyright owner.',
    },
    {
      id: '03',
      title: '3. Platform Terms Compliance',
      body: 'Users are responsible for complying with the terms of service of any third-party platform (such as YouTube, Instagram, Pinterest, TikTok, etc.) whose URLs they process through this service.',
    },
    {
      id: '04',
      title: '4. Disclaimer of Warranties',
      body: 'The service is provided on an "as is" and "as available" basis without warranties of any kind, whether express or implied. Ninja Downloader does not guarantee uninterrupted or error-free service.',
    },
    {
      id: '05',
      title: '5. Limitation of Liability',
      body: 'In no event shall Ninja Downloader or its operators be liable for any direct, indirect, incidental, or consequential damages resulting from the use or inability to use this service, or any legal claims arising from downloaded media.',
    },
    {
      id: '06',
      title: '6. Age Requirement',
      body: 'You must be at least 13 years of age (or the minimum legal age required in your jurisdiction) to access and use this service.',
    },
    {
      id: '07',
      title: '7. Service Modifications',
      body: 'We reserve the right to modify, suspend, or discontinue any aspect of the service at any time without prior notice.',
    },
    {
      id: '08',
      title: '8. Governing Law',
      body: 'These Terms are governed by and construed in accordance with the laws of India, and disputes shall be subject to the exclusive jurisdiction of the competent courts in Jaipur, India.',
    },
  ];

  return (
    <StaticPageView title="Terms & Conditions" description="Terms of service and user agreement for Ninja Downloader." {...theme}>
      <div className="space-y-4">
        {clauses.map((clause) => (
          <div
            key={clause.id}
            className="p-5 rounded-2xl border border-slate-900/[0.07] dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03]"
          >
            <div className="flex items-start gap-3.5">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-mono font-bold shrink-0 bg-gradient-to-br from-[#ff165d]/15 to-[#00f0ff]/15 border border-rose-500/20 dark:border-cyan-400/25 text-rose-600 dark:text-cyan-300">
                {clause.id}
              </span>
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white mb-1.5">
                  {clause.title}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {clause.body}
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </StaticPageView>
  );
}

export function DMCA() {
  const theme = useThemeState();
  return (
    <StaticPageView title="DMCA Notice" description="Digital Millennium Copyright Act policy and copyright agent contact." {...theme}>
      <div className="space-y-6">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">
            Notice & Takedown Policy
          </h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            Ninja Downloader respects intellectual property rights. We do not host, store, or archive any copyrighted video, audio, or media files on our servers. Our utility functions exclusively as an automated tool that extracts direct public URLs provided by external hosting platforms upon user request.
          </p>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">
            Third-Party Content
          </h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            Because media processed through this website is stored on external platforms (such as YouTube, Instagram, TikTok, Pinterest, etc.), we cannot delete content from third-party hosting providers. To have material permanently taken down from the web, please contact the hosting service directly.
          </p>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">
            Submitting a DMCA Request
          </h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed mb-3">
            If you are a copyright owner or authorized representative and wish to request removal of protected work, please contact the original hosting platform directly so the source media is removed globally.
          </p>
          
          <div className="p-5 rounded-2xl border border-slate-900/[0.07] dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] space-y-2 text-sm text-slate-700 dark:text-slate-300">
            <p className="text-xs text-slate-500 dark:text-slate-400">When submitting a copyright notice to a hosting provider, please include: (1) Identification of the copyrighted work, (2) The exact URL(s) in question, (3) Your contact details, and (4) A statement made under penalty of perjury of your authority to act.</p>
          </div>
        </div>
      </div>
    </StaticPageView>
  );
}

export function About() {
  const theme = useThemeState();
  return (
    <StaticPageView title="About Us" description="Learn more about Ninja Downloader, our mission, and our technology." {...theme}>
      <div className="space-y-6">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">
            Universal Media Utility
          </h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            Ninja Downloader is a high-speed, reliable, and secure web utility designed to simplify media saving for creators, researchers, and everyday internet users.
          </p>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">
            Our Mission
          </h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            We believe saving your own creative assets, reference videos, and audio clips for offline viewing should be straightforward, fast, and free of unnecessary barriers. Ninja Downloader does not require browser extensions, software installations, or user accounts.
          </p>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">
            Supported Platforms
          </h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            We support media extraction across leading social and content platforms including YouTube (Videos, Shorts, and Audio), Instagram (Reels, Posts, Carousels), Pinterest (Pins and Videos), TikTok, Facebook, Reddit, X (Twitter), LinkedIn, Threads, and Spotify.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <div className="p-4 rounded-2xl border border-slate-900/[0.07] dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03]">
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white mb-1">Fast & Direct</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Instant extraction without waiting queues or intrusive redirects.</p>
          </div>
          <div className="p-4 rounded-2xl border border-slate-900/[0.07] dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03]">
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white mb-1">High Quality</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Preserves original resolutions up to 1080p, 4K, and high-bitrate audio.</p>
          </div>
          <div className="p-4 rounded-2xl border border-slate-900/[0.07] dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03]">
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white mb-1">Privacy Focused</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">No account creation required; no media stored on our servers.</p>
          </div>
        </div>
      </div>
    </StaticPageView>
  );
}

export function CookiePolicy() {
  const theme = useThemeState();
  return (
    <StaticPageView title="Cookie Policy" description="Information regarding cookies and client storage in Ninja Downloader." {...theme}>
      <div className="space-y-6">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">1. What are Cookies and Local Storage?</h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            Cookies and browser Local Storage are standard web browser mechanisms that allow web applications to store small pieces of configuration information directly on your device.
          </p>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">2. How Ninja Downloader Uses Client Storage</h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed mb-3">
            Ninja Downloader uses browser <code>localStorage</code> strictly for functional utility purposes:
          </p>
          <ul className="list-disc pl-5 space-y-2 text-slate-600 dark:text-slate-300">
            <li><strong>Theme Preference:</strong> To remember whether you prefer Light Mode or Dark Mode between sessions.</li>
            <li><strong>Local Download History:</strong> To display your recent downloads in your private History tab on your device. This history is stored strictly on your local device and is never uploaded to any server.</li>
            <li><strong>Terms Acknowledgement:</strong> To remember that you have accepted our usage guidelines so you are not asked repeatedly.</li>
          </ul>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">3. No Advertising or Tracking Cookies</h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            We do not use third-party advertising cookies, behavioral tracking scripts, or cross-site profiling tools. Your usage data remains private to you.
          </p>
        </div>

        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-2">4. Managing Your Storage</h2>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            You can clear your local data at any time directly through your web browser's "Clear Browsing Data" or "Site Settings" section, or by clicking the "Clear All History" button within the app's History panel.
          </p>
        </div>
      </div>
    </StaticPageView>
  );
}

export function Contact() {
  const theme = useThemeState();
  return (
    <StaticPageView title="Contact Us" description="Get in touch with the Ninja Downloader support and developer team." {...theme}>
      <div className="space-y-6">
        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
          Have feedback, found a bug with a specific platform, or need to contact our team? We are here to help.
        </p>

        <div className="p-6 rounded-2xl border border-slate-900/[0.07] dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] space-y-6">
          <div>
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white uppercase tracking-wider mb-2">
              Official Community & Updates
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 mb-4">
              For tutorials, service status updates, and feature demonstrations:
            </p>
            <a
              href="https://youtube.com/@ashborn7x?si=Gi7jL1RXMG1VZbJd"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 bg-gradient-to-r from-[#ff165d] to-[#e11d48] hover:brightness-110 text-white font-semibold text-xs py-2.5 px-5 rounded-xl transition-all shadow-[0_8px_20px_-6px_rgba(255,22,93,0.5)]"
            >
              <Youtube className="w-4 h-4" />
              <span>Visit Official YouTube Channel</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-80" />
            </a>
          </div>
        </div>
      </div>
    </StaticPageView>
  );
}

export function FAQ() {
  const theme = useThemeState();
  const faqItems = [
    {
      q: 'Is Ninja Downloader completely free to use?',
      a: 'Yes. Ninja Downloader is 100% free to use. There are no subscriptions, hidden fees, or daily download limits.',
    },
    {
      q: 'Are there any download limits?',
      a: 'No. You can download as many videos, shorts, reels, audio clips, and images as you need.',
    },
    {
      q: 'Why did my download or extraction fail?',
      a: 'Extractions usually fail if: (1) The post or video is private or region-restricted, (2) The URL is malformed or invalid, or (3) The platform has recently updated their endpoint protections. Please make sure the post is public.',
    },
    {
      q: 'Do you store or archive my downloaded files?',
      a: 'No. We do not store any user files on our servers. All extraction is done live and media files stream directly to your device browser.',
    },
    {
      q: 'Can I download videos in Full HD (1080p) or 4K?',
      a: 'Yes. When the source video provides 1080p or 4K streams, our system provides direct download links with those qualities.',
    },
    {
      q: 'How do I download on mobile devices (iOS or Android)?',
      a: 'On Android, the file downloads straight to your Downloads folder. On iPhone/iPad (iOS Safari), tap Download, then tap the Safari download arrow at top/bottom, and choose "Save Video" to store it directly in your Camera Roll.',
    },
  ];

  return (
    <StaticPageView title="Frequently Asked Questions" description="Common questions and troubleshooting answers for Ninja Downloader." {...theme}>
      <Helmet>
        <script type="application/ld+json">
          {`
            {
              "@context": "https://schema.org",
              "@type": "FAQPage",
              "mainEntity": ${JSON.stringify(
                faqItems.map((item) => ({
                  '@type': 'Question',
                  name: item.q,
                  acceptedAnswer: {
                    '@type': 'Answer',
                    text: item.a,
                  },
                }))
              )}
            }
          `}
        </script>
      </Helmet>

      <div className="space-y-4">
        {faqItems.map((item, idx) => (
          <div
            key={idx}
            className="p-5 rounded-2xl border border-slate-900/[0.07] dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03]"
          >
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white mb-1.5 flex items-start gap-2">
              <span className="text-rose-600 dark:text-cyan-400 font-mono text-sm">Q.</span>
              <span>{item.q}</span>
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed pl-5">
              {item.a}
            </p>
          </div>
        ))}
      </div>
    </StaticPageView>
  );
}

export function NotFound() {
  const theme = useThemeState();
  return (
    <StaticPageView title="Page Not Found" {...theme}>
      <div className="text-center py-12 space-y-4">
        <h2 className="text-6xl font-black opacity-25">404</h2>
        <p className="text-base font-medium text-slate-600 dark:text-slate-400">
          The requested page could not be found.
        </p>
      </div>
    </StaticPageView>
  );
}

export function ServerError() {
  const theme = useThemeState();
  return (
    <StaticPageView title="Server Error" {...theme}>
      <div className="text-center py-12 space-y-4">
        <h2 className="text-6xl font-black opacity-25">500</h2>
        <p className="text-base font-medium text-slate-600 dark:text-slate-400">
          An unexpected error occurred. Please try again later.
        </p>
      </div>
    </StaticPageView>
  );
}
