import React from 'react';
import { Link } from 'react-router-dom';
import { Youtube, Settings, History, Moon, Sun } from 'lucide-react';
import clsx from 'clsx';
import { NinjaLogo } from '../NinjaLogo';

interface DesktopNavbarProps {
  isLight: boolean;
  setIsLight: (val: boolean) => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  historyCount: number;
}

export function DesktopNavbar({
  isLight,
  setIsLight,
  onOpenHistory,
  onOpenSettings,
  historyCount,
}: DesktopNavbarProps) {
  return (
    <header className="hidden lg:block w-full sticky top-0 z-40 transition-all duration-300">
      <div
        className={clsx(
          'w-full border-b backdrop-blur-2xl transition-colors duration-300',
          isLight
            ? 'bg-white/75 border-slate-900/[0.08] shadow-[0_1px_0_rgba(255,255,255,0.9),0_12px_32px_-16px_rgba(15,23,42,0.08)]'
            : 'bg-[#06070b]/75 border-white/[0.08] shadow-[0_1px_0_rgba(255,255,255,0.04),0_16px_40px_-16px_rgba(0,0,0,0.65)]'
        )}
      >
        <div className="max-w-6xl mx-auto px-8 h-[72px] flex items-center justify-between gap-8">
          {/* Zone 1: Clean Single-Line Brand Lockup */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-3.5 text-left cursor-pointer group shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-xl"
          >
            <NinjaLogo
              size="md"
              className="transition-transform duration-200 group-hover:scale-105"
            />
            <span
              className={clsx(
                'font-display text-lg font-extrabold tracking-tight whitespace-nowrap',
                isLight ? 'text-slate-950' : 'text-white'
              )}
            >
              Ninja Downloader
            </span>
          </button>

          {/* Zone 2: Clean Single-Line Navigation Links */}
          <nav className="flex items-center gap-7" aria-label="Primary">
            <a
              href="#desktop-downloader"
              onClick={(e) => {
                e.preventDefault();
                const el = document.getElementById('desktop-downloader');
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                else window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={clsx(
                'relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-200 after:absolute after:left-0 after:bottom-0 after:h-[1.5px] after:w-0 after:bg-gradient-to-r after:from-cyan-400 after:to-rose-500 hover:after:w-full after:transition-all after:duration-200',
                isLight ? 'text-slate-600 hover:text-slate-950' : 'text-slate-300 hover:text-white'
              )}
            >
              Downloader
            </a>
            <a
              href="#desktop-platforms"
              onClick={(e) => {
                e.preventDefault();
                const el = document.getElementById('desktop-platforms');
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className={clsx(
                'relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-200 after:absolute after:left-0 after:bottom-0 after:h-[1.5px] after:w-0 after:bg-gradient-to-r after:from-cyan-400 after:to-rose-500 hover:after:w-full after:transition-all after:duration-200',
                isLight ? 'text-slate-600 hover:text-slate-950' : 'text-slate-300 hover:text-white'
              )}
            >
              Platforms
            </a>
            <Link
              to="/faq"
              className={clsx(
                'relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-200 after:absolute after:left-0 after:bottom-0 after:h-[1.5px] after:w-0 after:bg-gradient-to-r after:from-cyan-400 after:to-rose-500 hover:after:w-full after:transition-all after:duration-200',
                isLight ? 'text-slate-600 hover:text-slate-950' : 'text-slate-300 hover:text-white'
              )}
            >
              FAQ
            </Link>
            <Link
              to="/terms"
              className={clsx(
                'relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-200 after:absolute after:left-0 after:bottom-0 after:h-[1.5px] after:w-0 after:bg-gradient-to-r after:from-cyan-400 after:to-rose-500 hover:after:w-full after:transition-all after:duration-200',
                isLight ? 'text-slate-600 hover:text-slate-950' : 'text-slate-300 hover:text-white'
              )}
            >
              Terms
            </Link>
          </nav>

          {/* Zone 3: Cohesive Frosted Glass Actions */}
          <div className="flex items-center gap-2.5 shrink-0">
            <a
              href="https://youtube.com/@ashborn7x?si=Gi7jL1RXMG1VZbJd"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-[#ff165d] to-[#e11d48] hover:brightness-110 shadow-[0_6px_20px_-6px_rgba(255,22,93,0.55)] transition-all duration-200 hover:-translate-y-0.5 whitespace-nowrap shrink-0"
            >
              <Youtube className="w-4 h-4" />
              <span>Subscribe</span>
            </a>

            <button
              type="button"
              onClick={onOpenHistory}
              className={clsx(
                'relative w-10 h-10 rounded-xl border flex items-center justify-center transition-all duration-200 cursor-pointer hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400',
                isLight
                  ? 'bg-white/80 border-slate-900/[0.08] text-slate-700 hover:bg-white hover:border-slate-900/15 shadow-sm'
                  : 'bg-white/[0.04] border-white/[0.09] text-slate-200 hover:bg-white/[0.08] hover:border-cyan-400/35'
              )}
              title="Download History"
              aria-label="Download History"
            >
              <History className="w-4 h-4" />
              {historyCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-cyan-500 to-rose-500 font-mono tabular-nums text-[10px] font-bold text-white flex items-center justify-center ring-2 ring-[#f6f7fb] dark:ring-[#06070b]">
                  {historyCount > 99 ? '99+' : historyCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className={clsx(
                'w-10 h-10 rounded-xl border flex items-center justify-center transition-all duration-200 cursor-pointer hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400',
                isLight
                  ? 'bg-white/80 border-slate-900/[0.08] text-slate-700 hover:bg-white hover:border-slate-900/15 shadow-sm'
                  : 'bg-white/[0.04] border-white/[0.09] text-slate-200 hover:bg-white/[0.08] hover:border-cyan-400/35'
              )}
              title="Settings"
              aria-label="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.setItem('theme_user_set', 'true');
                } catch {}
                setIsLight(!isLight);
              }}
              className={clsx(
                'w-10 h-10 rounded-xl border flex items-center justify-center transition-all duration-200 cursor-pointer hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400',
                isLight
                  ? 'bg-white/80 border-slate-900/[0.08] text-slate-700 hover:bg-white hover:border-slate-900/15 shadow-sm'
                  : 'bg-white/[0.04] border-white/[0.09] text-cyan-300 hover:bg-white/[0.08] hover:border-cyan-400/40'
              )}
              title={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
              aria-label={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
            >
              {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
