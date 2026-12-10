import React from 'react';
import clsx from 'clsx';
import ninjaLogoImg from '../assets/images/ninja_logo_128.webp';

interface NinjaLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<NinjaLogoProps['size']>, string> = {
  xs: 'w-8 h-8 rounded-lg',
  sm: 'w-10 h-10 rounded-xl',
  md: 'w-11 h-11 sm:w-12 sm:h-12 rounded-2xl',
  lg: 'w-12 h-12 rounded-2xl',
  xl: 'w-16 h-16 rounded-2xl',
};

const SIZE_PX: Record<NonNullable<NinjaLogoProps['size']>, number> = {
  xs: 32,
  sm: 40,
  md: 48,
  lg: 48,
  xl: 64,
};

export const NinjaLogo: React.FC<NinjaLogoProps> = ({ size = 'lg', className }) => {
  const px = SIZE_PX[size];
  return (
    <div
      className={clsx(
        'relative shrink-0 overflow-hidden bg-[#05080f] p-[1.5px] bg-gradient-to-br from-cyan-400/80 via-fuchsia-500/60 to-rose-500/90 shadow-[0_0_18px_rgba(0,240,255,0.28),0_4px_16px_rgba(255,22,93,0.32)] transition-transform duration-300 hover:scale-105 select-none',
        SIZE_CLASSES[size],
        className
      )}
    >
      <div className="relative w-full h-full rounded-[inherit] overflow-hidden bg-[#05080f]">
        <img
          src={ninjaLogoImg}
          alt="Ninja Downloader Logo"
          width={px}
          height={px}
          decoding="async"
          {...({ fetchpriority: 'high' } as Record<string, string>)}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover scale-[1.16] select-none pointer-events-none"
          draggable={false}
        />
        <div className="absolute inset-0 bg-gradient-to-tr from-cyan-400/10 via-transparent to-rose-500/15 pointer-events-none" />
      </div>
    </div>
  );
};
