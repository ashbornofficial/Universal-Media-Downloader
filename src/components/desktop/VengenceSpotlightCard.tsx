import React, { useRef, useState, useCallback } from 'react';
import clsx from 'clsx';

interface VengenceSpotlightCardProps {
  children: React.ReactNode;
  className?: string;
  spotlightColor?: string;
  isLight?: boolean;
}

export function VengenceSpotlightCard({
  children,
  className = '',
  spotlightColor,
  isLight = false,
}: VengenceSpotlightCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [opacity, setOpacity] = useState(0);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    setPosition({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  }, []);

  const handleMouseEnter = () => setOpacity(1);
  const handleMouseLeave = () => setOpacity(0);

  const defaultSpotlight = isLight
    ? `radial-gradient(460px circle at ${position.x}px ${position.y}px, rgba(2, 132, 199, 0.10), rgba(225, 29, 72, 0.05) 45%, transparent 78%)`
    : `radial-gradient(460px circle at ${position.x}px ${position.y}px, rgba(0, 240, 255, 0.14), rgba(255, 22, 93, 0.07) 45%, transparent 78%)`;

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={clsx(
        'relative rounded-3xl border backdrop-blur-2xl transition-all duration-300 overflow-hidden',
        isLight
          ? 'bg-white/85 border-slate-900/[0.09] focus-within:border-sky-500/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_20px_50px_-22px_rgba(15,23,42,0.14)]'
          : 'bg-[#0e111a]/80 border-white/[0.10] focus-within:border-cyan-400/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_24px_60px_-20px_rgba(0,0,0,0.75),0_0_32px_-16px_rgba(0,240,255,0.22)]',
        className
      )}
    >
      {/* Balanced Dual-Tone Cursor Spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-px transition-opacity duration-300 z-10"
        style={{
          opacity,
          background: spotlightColor || defaultSpotlight,
        }}
      />
      <div className="relative z-20 w-full">{children}</div>
    </div>
  );
}
