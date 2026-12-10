import React, { useRef, useEffect } from 'react';
import { motion } from 'motion/react';
import clsx from 'clsx';

export type TabId = 'pinterest' | 'youtube' | 'instagram' | 'snapchat' | 'tiktok' | 'facebook' | 'reddit' | 'x' | 'linkedin' | 'spotify' | 'threads';

export interface TabItem {
  id: TabId;
  label: string;
  name: string;
  icon?: React.ReactNode;
}

interface LightswindTabsProps {
  tabs: TabItem[];
  activeTab: TabId;
  onTabChange: (id: TabId) => void;
  isLight: boolean;
  className?: string;
}

export function LightswindTabs({
  tabs,
  activeTab,
  onTabChange,
  isLight,
  className = '',
}: LightswindTabsProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const tabButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const el = tabButtonRefs.current[activeTab];
    if (el && containerRef.current) {
      const container = containerRef.current;
      const elLeft = el.offsetLeft;
      const elWidth = el.clientWidth;
      const cWidth = container.clientWidth;
      container.scrollTo({
        left: elLeft - cWidth / 2 + elWidth / 2,
        behavior: 'smooth',
      });
    }
  }, [activeTab]);

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label="Supported Platforms"
      className={clsx(
        'relative flex items-center p-1.5 rounded-2xl border backdrop-blur-2xl transition-all duration-300 overflow-x-auto no-scrollbar',
        isLight
          ? 'bg-white/75 border-slate-900/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_8px_28px_-12px_rgba(15,23,42,0.08)]'
          : 'bg-[#0e111a]/75 border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_12px_36px_-14px_rgba(0,0,0,0.65)]',
        className
      )}
    >
      <div className="flex items-center gap-1 min-w-max mx-auto">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              ref={(el) => {
                tabButtonRefs.current[tab.id] = el;
              }}
              role="tab"
              aria-selected={isActive}
              onClick={() => onTabChange(tab.id)}
              className={clsx(
                'relative z-10 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors duration-200 flex items-center gap-2 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-cyan-400',
                isActive
                  ? isLight
                    ? 'text-slate-950 font-bold'
                    : 'text-white font-bold'
                  : isLight
                    ? 'text-slate-500 hover:text-slate-900'
                    : 'text-slate-400 hover:text-slate-100'
              )}
            >
              {isActive && (
                <motion.div
                  layoutId="lightswindActiveTab"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className={clsx(
                    'absolute inset-0 rounded-xl -z-10 border',
                    isLight
                      ? 'bg-white border-slate-900/[0.1] shadow-[0_4px_14px_-4px_rgba(2,132,199,0.2),0_2px_8px_rgba(15,23,42,0.06)]'
                      : 'bg-gradient-to-b from-white/[0.13] to-white/[0.06] border-cyan-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_0_20px_-6px_rgba(0,240,255,0.4),0_4px_14px_-6px_rgba(255,22,93,0.3)]'
                  )}
                />
              )}
              {tab.icon && <span className="shrink-0">{tab.icon}</span>}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
