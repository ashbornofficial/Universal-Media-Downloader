import React, { useRef, useState, useCallback, useEffect } from 'react';
import clsx from 'clsx';

interface ThreeTiltCardProps {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
  isLight?: boolean;
}

/**
 * ThreeUI Interactive 3D Perspective Tilt Card
 * Provides smooth spring-damped 3D perspective tilt (rotateX, rotateY) on desktop.
 * Contrast-altering glare and specular overlays are completely removed to preserve
 * true video/media contrast, colors, and clarity.
 */
export function ThreeTiltCard({
  children,
  className = "",
  maxTilt = 3,
  isLight = false,
}: ThreeTiltCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [transformStyle, setTransformStyle] = useState("");
  const [isHovered, setIsHovered] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 1024 || !window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  });

  useEffect(() => {
    const handleResize = () => {
      const isTouchOrNarrow = window.innerWidth < 1024 || !window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      setIsMobile(isTouchOrNarrow);
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (isMobile || !cardRef.current) return;
      const rect = cardRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      const centerX = rect.width / 2;
      const centerY = rect.height / 2;

      const rotateX = ((y - centerY) / centerY) * -maxTilt;
      const rotateY = ((x - centerX) / centerX) * maxTilt;

      setTransformStyle(
        `perspective(1000px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg)`
      );
    },
    [maxTilt, isMobile]
  );

  const handleMouseEnter = () => {
    if (isMobile) return;
    setIsHovered(true);
  };

  const handleMouseLeave = () => {
    if (isMobile) return;
    setIsHovered(false);
    setTransformStyle("perspective(1000px) rotateX(0deg) rotateY(0deg)");
  };

  // Pure container on mobile or when 3D tilt is disabled (e.g. for interactive <video> players)
  if (isMobile || maxTilt <= 0) {
    return (
      <div className={clsx("relative rounded-2xl overflow-hidden w-full", className)}>
        <div className="relative z-10 w-full">{children}</div>
      </div>
    );
  }

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      style={{
        transform: transformStyle,
        transition: isHovered ? 'transform 0.08s ease-out' : 'transform 0.5s cubic-bezier(0.16, 1, 0.3, 1)',
        filter: 'none',
        WebkitFilter: 'none',
        isolation: 'isolate',
        backfaceVisibility: 'hidden',
        WebkitFontSmoothing: 'antialiased',
      }}
      className={clsx("relative rounded-2xl overflow-hidden will-change-transform", className)}
    >
      <div className="relative z-10 w-full">{children}</div>
    </div>
  );
}
