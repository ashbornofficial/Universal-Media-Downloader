import React from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ArrowLeft, Heart, Sun, Moon } from 'lucide-react';
import { NinjaLogo } from './NinjaLogo';

const TABS = [
  { id: 'all', name: 'All' },
  { id: 'pinterest', name: 'Pinterest' },
  { id: 'youtube', name: 'YouTube' },
  { id: 'instagram', name: 'Instagram' },
  { id: 'snapchat', name: 'Snapchat' },
  { id: 'tiktok', name: 'TikTok' },
  { id: 'facebook', name: 'Facebook' },
  { id: 'reddit', name: 'Reddit' },
  { id: 'x', name: 'X (Twitter)' },
  { id: 'linkedin', name: 'LinkedIn' },
  { id: 'spotify', name: 'Spotify' },
  { id: 'threads', name: 'Threads' },
];

const STATIC_NAV_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/faq', label: 'FAQ' },
  { href: '/about', label: 'About' },
  { href: '/privacy-policy', label: 'Privacy Policy' },
  { href: '/terms', label: 'Terms & Conditions' },
  { href: '/cookie-policy', label: 'Cookie Policy' },
  { href: '/contact', label: 'Contact' },
];

export const StaticPageView = ({
  title,
  description,
  children,
  isLight = false,
  setIsLight,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  isLight?: boolean;
  setIsLight?: (val: boolean) => void;
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const seoDesc = description || `${title} - Ninja Downloader Universal Media Downloader.`;
  const canonicalUrl = `${window.location.origin}${location.pathname}`;

  return (
    <div className="min-h-screen flex flex-col font-sans bg-[#f6f7fb] dark:bg-[#06070b] text-slate-900 dark:text-slate-100 transition-colors duration-300 relative overflow-x-hidden">
      <Helmet>
        <title>{`${title} | Ninja Downloader`}</title>
        <meta name="description" content={seoDesc} />
        <link rel="canonical" href={canonicalUrl} />
      </Helmet>

      {/* Subtle Ambient Top Aura & Grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_75%_50%_at_50%_-10%,rgba(255,22,93,0.12),transparent_70%),radial-gradient(ellipse_55%_45%_at_85%_10%,rgba(0,240,255,0.08),transparent_65%)] dark:bg-[radial-gradient(ellipse_75%_50%_at_50%_-10%,rgba(255,22,93,0.18),transparent_70%),radial-gradient(ellipse_55%_45%_at_85%_10%,rgba(0,240,255,0.10),transparent_65%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] luxury-ambient-grid opacity-60 [mask-image:radial-gradient(ellipse_75%_65%_at_50%_15%,#000_25%,transparent_100%)]"
      />

      {/* Luxury Glass Header */}
      <header className="sticky top-0 z-30 bg-white/75 dark:bg-[#06070b]/75 backdrop-blur-2xl border-b border-slate-900/[0.07] dark:border-white/[0.08] transition-colors duration-300">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Brand */}
          <div
            className="flex items-center gap-3 cursor-pointer select-none"
            onClick={() => navigate('/')}
          >
            <NinjaLogo size="sm" />
            <span className="font-display font-extrabold text-base sm:text-lg tracking-tight text-slate-950 dark:text-white uppercase">
              Ninja Downloader
            </span>
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-6 text-xs font-semibold">
            {STATIC_NAV_LINKS.map((link) => {
              const isActive = location.pathname === link.href;
              return (
                <Link
                  key={link.href}
                  to={link.href}
                  className={`transition-colors py-1 relative ${
                    isActive
                      ? 'text-rose-600 dark:text-cyan-400 font-bold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  {link.label}
                  {isActive && (
                    <span className="absolute -bottom-[2px] left-0 right-0 h-[2px] rounded-full bg-gradient-to-r from-[#ff165d] to-[#00f0ff]" />
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Actions: Theme Toggle + Back to Home */}
          <div className="flex items-center gap-2.5">
            {setIsLight && (
              <button
                type="button"
                onClick={() => setIsLight(!isLight)}
                className="p-2 rounded-xl border border-slate-900/[0.08] dark:border-white/[0.09] bg-white/80 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-white dark:hover:bg-white/[0.10] transition-colors cursor-pointer"
                aria-label="Toggle theme"
              >
                {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-amber-300" />}
              </button>
            )}

            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-900/[0.08] dark:border-white/[0.09] bg-white/80 dark:bg-white/[0.05] text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-white/[0.10] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Home</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 max-w-4xl w-full mx-auto px-4 py-8 sm:py-12">
        <div className="bg-white/85 dark:bg-[#0e111a]/80 backdrop-blur-2xl rounded-3xl p-6 sm:p-10 border border-slate-900/[0.08] dark:border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_24px_60px_-24px_rgba(15,23,42,0.12)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_28px_70px_-24px_rgba(0,0,0,0.8)]">
          {/* Page Header */}
          <div className="border-b border-slate-900/[0.07] dark:border-white/[0.08] pb-6 mb-8">
            <div className="font-mono text-[11px] uppercase tracking-wider font-medium text-slate-400 dark:text-slate-500 mb-2.5">
              <Link to="/" className="hover:text-rose-600 dark:hover:text-cyan-400 transition-colors">Home</Link>
              <span className="mx-2 opacity-40">/</span>
              <span className="text-slate-700 dark:text-slate-300">{title}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white tracking-tight">
              {title}
            </h1>
            {description && (
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
                {description}
              </p>
            )}
          </div>

          {/* Page Body */}
          <div className="text-slate-700 dark:text-slate-300 text-sm sm:text-base leading-relaxed space-y-5">
            {children}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 bg-white/60 dark:bg-[#06070b]/80 backdrop-blur-xl border-t border-slate-900/[0.07] dark:border-white/[0.08] py-10 px-4 mt-auto transition-colors duration-300">
        <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
          <div className="md:col-span-1">
            <div className="flex items-center gap-2.5 mb-3">
              <NinjaLogo size="xs" />
              <span className="font-display font-extrabold text-base tracking-tight text-slate-950 dark:text-white uppercase">
                Ninja Downloader
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Fast, secure, and reliable universal media downloader. Free for all creators.
            </p>
          </div>

          <div>
            <h3 className="font-display font-bold text-slate-900 dark:text-white text-xs mb-3 uppercase tracking-wider">
              Popular Tools
            </h3>
            <ul className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
              {TABS.slice(1, 7).map((tab) => (
                <li key={tab.id}>
                  <Link to={`/${tab.id}-downloader`} className="hover:text-rose-600 dark:hover:text-cyan-400 transition-colors">
                    {tab.name} Downloader
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="font-display font-bold text-slate-900 dark:text-white text-xs mb-3 uppercase tracking-wider">
              More Tools
            </h3>
            <ul className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
              {TABS.slice(7).map((tab) => (
                <li key={tab.id}>
                  <Link to={`/${tab.id}-downloader`} className="hover:text-rose-600 dark:hover:text-cyan-400 transition-colors">
                    {tab.name} Downloader
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="font-display font-bold text-slate-900 dark:text-white text-xs mb-3 uppercase tracking-wider">
              Legal & Support
            </h3>
            <ul className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
              <li><Link to="/about" className="hover:text-rose-600 dark:hover:text-cyan-400 transition-colors">About Us</Link></li>
              <li><Link to="/faq" className="hover:text-rose-600 dark:hover:text-cyan-400 transition-colors">FAQ</Link></li>
              <li><Link to="/contact" className="hover:text-rose-600 dark:hover:text-cyan-400 transition-colors">Contact Us</Link></li>
              <li><Link to="/privacy-policy" className="hover:text-rose-600 dark:hover:text-cyan-400 transition-colors">Privacy Policy</Link></li>
              <li><Link to="/terms" className="hover:text-rose-600 dark:hover:text-cyan-400 transition-colors">Terms & Conditions</Link></li>
              <li><Link to="/cookie-policy" className="hover:text-rose-600 dark:hover:text-cyan-400 transition-colors">Cookie Policy</Link></li>
              <li><Link to="/dmca" className="hover:text-rose-600 dark:hover:text-cyan-400 transition-colors">DMCA Notice</Link></li>
            </ul>
          </div>
        </div>

        <div className="max-w-6xl mx-auto pt-6 border-t border-slate-900/[0.07] dark:border-white/[0.08] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <p>© {new Date().getFullYear()} Ninja Downloader. All rights reserved.</p>
          <p className="flex items-center gap-1">
            Built for creators with <Heart className="w-3.5 h-3.5 text-[#ff165d] fill-[#ff165d] inline" /> everywhere.
          </p>
        </div>
      </footer>
    </div>
  );
};
