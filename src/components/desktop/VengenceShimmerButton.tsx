import React from 'react';
import clsx from 'clsx';

interface VengenceShimmerButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
  shimmerColor?: string;
  isLight?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export const VengenceShimmerButton = React.forwardRef<HTMLButtonElement, VengenceShimmerButtonProps>(
  ({ children, className = '', isLight = false, size = 'md', disabled, ...props }, ref) => {
    const sizeClasses = {
      sm: 'px-4 py-2 text-xs',
      md: 'px-6 py-3 text-sm',
      lg: 'px-7 py-3.5 text-sm',
    }[size];

    return (
      <button
        ref={ref}
        disabled={disabled}
        className={clsx(
          'group relative inline-flex items-center justify-center font-display font-bold tracking-wide rounded-2xl overflow-hidden transition-all duration-200 select-none whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400',
          sizeClasses,
          disabled
            ? isLight
              ? 'opacity-50 cursor-not-allowed bg-slate-200 text-slate-500'
              : 'opacity-45 cursor-not-allowed bg-white/[0.08] text-slate-400 border border-white/[0.06]'
            : 'bg-gradient-to-r from-[#ff165d] via-[#f43f5e] to-[#e11d48] text-white border border-white/20 shadow-[0_8px_24px_-6px_rgba(255,22,93,0.55),inset_0_1px_0_rgba(255,255,255,0.3)] hover:brightness-110 hover:shadow-[0_12px_30px_-6px_rgba(255,22,93,0.68),0_0_20px_-6px_rgba(0,240,255,0.35)] hover:-translate-y-0.5 active:translate-y-0',
          className
        )}
        {...props}
      >
        {!disabled && (
          <div
            aria-hidden="true"
            className="absolute inset-y-0 left-0 block h-full w-1/2 -translate-x-full -skew-x-12 bg-gradient-to-r from-transparent via-white/30 to-transparent opacity-0 group-hover:opacity-100 group-hover:animate-shimmer pointer-events-none"
          />
        )}
        <span className="relative z-10 flex items-center justify-center gap-2">{children}</span>
      </button>
    );
  }
);

VengenceShimmerButton.displayName = 'VengenceShimmerButton';
