import React, { useRef, useState, useEffect, createContext, useContext } from "react";
import {
  motion,
  AnimatePresence,
  useMotionValue,
  useSpring,
  useTransform,
  useReducedMotion,
  animate,
  type HTMLMotionProps,
} from "motion/react";
import { Check, Copy, ArrowRight, Sun, Moon, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/* ============================================================================
 * 1. VENGENCE UI COMPONENTS
 * Source: https://www.vengenceui.com/components (Ashutoshx7/VengeanceUI)
 * - AnimatedButton (animated-button.tsx)
 * - InteractiveHoverButton (interactive-hover-button.tsx)
 * - RadialGlowButton (radial-glow-button.tsx)
 * - SpotlightNavbar (spotlight-navbar.tsx)
 * - BorderBeam & GlowBorderCard (border-beam.tsx, glow-border-card.tsx)
 * - VengenceCopyButton (copy-button.tsx)
 * ========================================================================== */

export interface AnimatedButtonProps extends HTMLMotionProps<"button"> {
  children?: React.ReactNode;
  variant?: "default" | "outline" | "ghost" | "primary" | "amber";
  size?: "sm" | "md" | "lg" | "icon";
}

/**
 * Vengence UI — AnimatedButton (`animated-button.tsx`)
 * Uses masked linear-gradient text & border shimmer with spring hover/tap states.
 */
export const AnimatedButton: React.FC<AnimatedButtonProps> = ({
  children = "Browse Components",
  className = "",
  variant = "default",
  size = "md",
  disabled,
  ...restProps
}) => {
  const shouldReduceMotion = useReducedMotion();

  const variantClasses: Record<NonNullable<AnimatedButtonProps["variant"]>, string> = {
    default:
      "bg-white dark:bg-slate-900/90 border-slate-200/90 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/80 dark:hover:bg-slate-800/80 shadow-xs",
    outline:
      "bg-transparent border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/60",
    ghost:
      "bg-transparent border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white",
    primary:
      "bg-slate-900 dark:bg-white border-slate-900 dark:border-white text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-100 shadow-sm",
    amber:
      "bg-amber-50/90 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-900/40",
  };

  const sizeClasses: Record<NonNullable<AnimatedButtonProps["size"]>, string> = {
    sm: "px-3 py-1.5 text-xs rounded-lg gap-1.5",
    md: "px-4 py-2 text-xs font-semibold rounded-xl gap-2",
    lg: "px-5 py-2.5 text-sm font-semibold rounded-xl gap-2.5",
    icon: "p-2 text-xs rounded-xl",
  };

  return (
    <motion.button
      {...restProps}
      disabled={disabled}
      whileHover={shouldReduceMotion || disabled ? undefined : { scale: 1.015, y: -1 }}
      whileTap={shouldReduceMotion || disabled ? undefined : { scale: 0.975 }}
      transition={{
        type: "spring",
        stiffness: 400,
        damping: 25,
      }}
      className={cn(
        "group relative inline-flex items-center justify-center border font-medium tracking-tight transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40 disabled:opacity-50 disabled:pointer-events-none overflow-hidden cursor-pointer select-none",
        variantClasses[variant],
        sizeClasses[size],
        className
      )}
    >
      <span className="relative z-10 inline-flex items-center justify-center gap-2">
        {children}
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 group-hover:opacity-100 transition-opacity duration-300 bg-gradient-to-r from-transparent via-white/20 dark:via-white/10 to-transparent -translate-x-full group-hover:translate-x-full ease-out"
        style={{ transitionDuration: "650ms" }}
      />
    </motion.button>
  );
};

/**
 * Vengence UI — InteractiveHoverButton (`interactive-hover-button.tsx`)
 * Expands an accent background dot into a full fill while sliding the label and revealing an arrow.
 */
export interface InteractiveHoverButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  text?: string;
  children?: React.ReactNode;
  accentColor?: string;
  icon?: React.ReactNode;
}

export const InteractiveHoverButton = React.forwardRef<
  HTMLButtonElement,
  InteractiveHoverButtonProps
>(({ text, children, className, icon, disabled, ...props }, ref) => {
  return (
    <button
      ref={ref}
      disabled={disabled}
      className={cn(
        "group relative inline-flex items-center justify-center overflow-hidden rounded-xl border border-rose-600/20 bg-rose-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:bg-rose-700 hover:shadow-md hover:shadow-rose-500/15 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 disabled:opacity-50 disabled:pointer-events-none cursor-pointer",
        className
      )}
      {...props}
    >
      <span className="relative z-10 inline-flex items-center gap-2 transition-transform duration-200 group-hover:-translate-x-1">
        {children || text || "Extract"}
      </span>
      <span className="relative z-10 inline-flex items-center overflow-hidden w-0 opacity-0 transition-all duration-200 group-hover:w-5 group-hover:opacity-100 group-hover:translate-x-0.5">
        {icon || <ArrowRight className="w-4 h-4 shrink-0" />}
      </span>
    </button>
  );
});
InteractiveHoverButton.displayName = "InteractiveHoverButton";

/**
 * Vengence UI — RadialGlowButton (`radial-glow-button.tsx`)
 * Tracks cursor position with motion springs to illuminate a subtle radial spotlight on hover.
 */
export interface RadialGlowButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  glowColor?: string;
  variant?: "primary" | "secondary" | "dark";
}

export const RadialGlowButton: React.FC<RadialGlowButtonProps> = ({
  children,
  className,
  glowColor = "rgba(244, 63, 94, 0.28)",
  variant = "secondary",
  disabled,
  ...props
}) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [isHovered, setIsHovered] = useState(false);
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);

  const springX = useSpring(mouseX, { stiffness: 300, damping: 30 });
  const springY = useSpring(mouseY, { stiffness: 300, damping: 30 });

  const handleMouseMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    mouseX.set(e.clientX - rect.left);
    mouseY.set(e.clientY - rect.top);
  };

  const background = useTransform(
    [springX, springY],
    ([x, y]) =>
      `radial-gradient(130px circle at ${x}px ${y}px, ${glowColor}, transparent 80%)`
  );

  const variantStyles = {
    primary:
      "bg-rose-600 text-white border-rose-500 hover:bg-rose-500 shadow-sm shadow-rose-600/20",
    secondary:
      "bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-xs",
    dark:
      "bg-slate-900 dark:bg-slate-800 text-white border-slate-800 dark:border-slate-700 hover:border-slate-700",
  };

  return (
    <button
      ref={buttonRef}
      disabled={disabled}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={cn(
        "relative inline-flex items-center justify-center overflow-hidden rounded-xl border px-4 py-2.5 text-xs font-semibold tracking-tight transition-all duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40 disabled:opacity-50 disabled:pointer-events-none cursor-pointer",
        variantStyles[variant],
        className
      )}
      {...props}
    >
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          background,
          opacity: isHovered ? 1 : 0,
        }}
      />
      <span className="relative z-10 flex items-center justify-center gap-2 w-full">
        {children}
      </span>
    </button>
  );
};

/**
 * Vengence UI — SpotlightNavbar (`spotlight-navbar.tsx`)
 * Desktop top navigation bar with mouse-tracking radial spotlight and spring-animated active line.
 */
export interface SpotlightNavItem {
  id?: string;
  label: string;
  href?: string;
  icon?: React.ReactNode;
  badge?: number | string;
}

export type SpotlightNavbarItem = SpotlightNavItem;

export interface SpotlightNavbarProps {
  items: SpotlightNavItem[];
  activeId?: string;
  defaultActiveIndex?: number;
  isLight?: boolean;
  onSelect: (item: SpotlightNavItem, index: number) => void;
  className?: string;
}

export const SpotlightNavbar: React.FC<SpotlightNavbarProps> = ({
  items,
  activeId,
  defaultActiveIndex = 0,
  onSelect,
  className,
}) => {
  const navRef = useRef<HTMLDivElement>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number>(defaultActiveIndex);
  const ambienceX = useRef(0);

  const resolvedActiveIndex =
    activeId !== undefined
      ? Math.max(
          0,
          items.findIndex((i) => (i.id ?? i.href) === activeId)
        )
      : selectedIdx;

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!navRef.current) return;
    const rect = navRef.current.getBoundingClientRect();
    setHoverX(e.clientX - rect.left);
  };

  const handleMouseLeave = () => {
    setHoverX(null);
  };

  useEffect(() => {
    if (!navRef.current) return;
    const activeItem = navRef.current.querySelector(
      `[data-nav-index="${resolvedActiveIndex}"]`
    ) as HTMLElement | null;

    if (activeItem) {
      const navRect = navRef.current.getBoundingClientRect();
      const itemRect = activeItem.getBoundingClientRect();
      const targetX = itemRect.left - navRect.left + itemRect.width / 2;

      animate(ambienceX.current, targetX, {
        type: "spring",
        stiffness: 320,
        damping: 30,
        onUpdate: (v) => {
          ambienceX.current = v;
          navRef.current?.style.setProperty("--ambience-x", `${v}px`);
        },
      });
    }
  }, [resolvedActiveIndex, items]);

  return (
    <div className={cn("relative flex items-center", className)}>
      <div
        ref={navRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        style={
          {
            "--spotlight-x": `${hoverX ?? 0}px`,
            "--ambience-x": "36px",
          } as React.CSSProperties
        }
        className={cn(
          "relative flex items-center h-10 rounded-full px-1.5 overflow-hidden",
          "bg-slate-100/80 dark:bg-slate-900/80 backdrop-blur-md",
          "border border-slate-200/80 dark:border-slate-800/80 shadow-xs"
        )}
      >
        {/* Dynamic Mouse Spotlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: hoverX !== null ? 1 : 0,
            background:
              "radial-gradient(110px circle at var(--spotlight-x) 50%, rgba(244, 63, 94, 0.12), transparent 80%)",
          }}
        />

        {/* Items */}
        <ul className="relative z-10 flex items-center gap-0.5">
          {items.map((item, idx) => {
            const isActive = idx === resolvedActiveIndex;
            const itemKey = `${item.id ?? item.href ?? item.label}-${idx}`;
            return (
              <li key={itemKey}>
                <button
                  type="button"
                  data-nav-index={idx}
                  onClick={() => {
                    setSelectedIdx(idx);
                    onSelect(item, idx);
                  }}
                  className={cn(
                    "relative flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40",
                    isActive
                      ? "text-slate-900 dark:text-white font-semibold bg-white dark:bg-slate-800 shadow-2xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  )}
                >
                  {item.icon && <span className="shrink-0">{item.icon}</span>}
                  <span>{item.label}</span>
                  {item.badge !== undefined && Number(item.badge) > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400">
                      {item.badge}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        {/* Bottom Active Ambience Line */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 w-full h-[2px]"
          style={{
            background:
              "radial-gradient(28px circle at var(--ambience-x) 0%, rgba(244, 63, 94, 0.85), transparent 100%)",
          }}
        />
      </div>
    </div>
  );
};

/**
 * Vengence UI — BorderBeam (`border-beam.tsx`)
 * Animated light beam traveling along the border of a container.
 */
export interface BorderBeamProps {
  className?: string;
  size?: number;
  duration?: number;
  colorFrom?: string;
  colorTo?: string;
  borderWidth?: number;
}

export const BorderBeam: React.FC<BorderBeamProps> = ({
  className,
  size = 90,
  duration = 8,
  colorFrom = "#f43f5e",
  colorTo = "#fb923c",
  borderWidth = 1.5,
}) => {
  const shouldReduceMotion = useReducedMotion();
  if (shouldReduceMotion) return null;

  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 rounded-[inherit] border border-transparent [mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]",
        className
      )}
      style={{ borderWidth: `${borderWidth}px` }}
    >
      <motion.div
        className="absolute aspect-square"
        style={{
          width: size,
          offsetPath: `rect(0 auto auto 0 round ${size}px)`,
          background: `linear-gradient(to left, ${colorFrom}, ${colorTo}, transparent)`,
        }}
        animate={{
          offsetDistance: ["0%", "100%"],
        }}
        transition={{
          repeat: Infinity,
          ease: "linear",
          duration,
        }}
      />
    </div>
  );
};

/**
 * Vengence UI — CopyButton (`copy-button.tsx`)
 */
export const VengenceCopyButton: React.FC<{
  code: string;
  label?: string;
  onCopied?: () => void;
  className?: string;
}> = ({ code, label = "Copy Link", onCopied, className }) => {
  const [hasCopied, setHasCopied] = useState(false);

  useEffect(() => {
    if (!hasCopied) return;
    const t = setTimeout(() => setHasCopied(false), 2000);
    return () => clearTimeout(t);
  }, [hasCopied]);

  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard.writeText(code);
        setHasCopied(true);
        onCopied?.();
      }}
      className={cn(
        "relative inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all duration-200 cursor-pointer",
        "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700 active:scale-[0.98]",
        className
      )}
    >
      {hasCopied ? (
        <>
          <Check className="h-3.5 w-3.5 text-emerald-500" />
          <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5 text-slate-400" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
};

/* ============================================================================
 * 2. THREE UI COMPONENTS
 * Source: https://threeui.com/browse?sort=recent (MengTo/threeui)
 * - ThemeButtons (ThemeButtons.tsx)
 * - GradientPillButton (NeuformIsolatedEffects.tsx - transformGradientPillButtonSource)
 * - DotBorderButton (NeuformIsolatedEffects.tsx - transformDotBorderButtonSource)
 * - ThreeUIDockBar (AnimatedTopDock.tsx - atd-modern dock pattern)
 * ========================================================================== */

/**
 * Three UI — ThemeButtons (`ThemeButtons.tsx`)
 * Segmented appearance control for Light and Dark modes.
 */
export interface ThreeUIThemeButtonsProps {
  darkMode?: boolean;
  isLight?: boolean;
  onToggle: (value: boolean) => void;
  compact?: boolean;
  className?: string;
}

export const ThreeUIThemeButtons: React.FC<ThreeUIThemeButtonsProps> = ({
  darkMode,
  isLight,
  onToggle,
  compact = false,
  className,
}) => {
  const usesIsLight = isLight !== undefined;
  const resolvedDark = usesIsLight ? !isLight : Boolean(darkMode);

  return (
    <div
      role="group"
      aria-label="Appearance"
      className={cn(
        "inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800",
        className
      )}
    >
      <button
        type="button"
        aria-pressed={!resolvedDark}
        title="Use light mode"
        onClick={() => onToggle(usesIsLight ? true : false)}
        className={cn(
          "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer",
          !resolvedDark
            ? "bg-white text-slate-900 shadow-2xs font-semibold"
            : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
        )}
      >
        <Sun className="w-3.5 h-3.5 text-amber-500" />
        {!compact && <span>Light</span>}
      </button>
      <button
        type="button"
        aria-pressed={resolvedDark}
        title="Use dark mode"
        onClick={() => onToggle(usesIsLight ? false : true)}
        className={cn(
          "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer",
          resolvedDark
            ? "bg-slate-800 text-white shadow-2xs font-semibold"
            : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
        )}
      >
        <Moon className="w-3.5 h-3.5 text-indigo-400" />
        {!compact && <span>Dark</span>}
      </button>
    </div>
  );
};

/**
 * Three UI — GradientPillButton (`NeuformIsolatedEffects.tsx` - gradientPillButton)
 * Concave metallic gradient pill plate with subtle rim highlight.
 */
export const GradientPillButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; isLight?: boolean }
> = ({ children, className, active, isLight: _isLight, ...props }) => {
  return (
    <button
      type="button"
      className={cn(
        "group relative inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200 cursor-pointer",
        "bg-gradient-to-r from-black/[0.04] via-black/[0.08] to-black/[0.04] dark:from-white/[0.12] dark:via-white/[0.06] dark:to-white/[0.12]",
        "border border-slate-200/90 dark:border-white/[0.12]",
        "text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.14] hover:border-slate-300 dark:hover:border-white/20",
        "shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]",
        "active:scale-[0.97]",
        active && "ring-2 ring-rose-500/30 border-rose-500/40 text-rose-600 dark:text-rose-400",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
};

/**
 * Three UI — DotBorderButton (`NeuformIsolatedEffects.tsx` - dotBorderButton)
 * Technical button with corner registration dots and subtle border transition.
 */
export const DotBorderButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { isLight?: boolean }
> = ({ children, className, isLight: _isLight, ...props }) => {
  return (
    <button
      type="button"
      className={cn(
        "group relative inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-solid hover:border-slate-400 dark:hover:border-slate-500 hover:bg-slate-100/60 dark:hover:bg-slate-800/60 transition-all duration-150 cursor-pointer active:scale-[0.97]",
        className
      )}
      {...props}
    >
      <span className="pointer-events-none absolute -top-[1.5px] -left-[1.5px] w-1 h-1 rounded-full bg-slate-400 dark:bg-slate-500 opacity-60 group-hover:opacity-100" />
      <span className="pointer-events-none absolute -top-[1.5px] -right-[1.5px] w-1 h-1 rounded-full bg-slate-400 dark:bg-slate-500 opacity-60 group-hover:opacity-100" />
      <span className="pointer-events-none absolute -bottom-[1.5px] -left-[1.5px] w-1 h-1 rounded-full bg-slate-400 dark:bg-slate-500 opacity-60 group-hover:opacity-100" />
      <span className="pointer-events-none absolute -bottom-[1.5px] -right-[1.5px] w-1 h-1 rounded-full bg-slate-400 dark:bg-slate-500 opacity-60 group-hover:opacity-100" />
      {children}
    </button>
  );
};

/* ============================================================================
 * 3. LIGHTSWIND UI COMPONENTS
 * Source: https://lightswind.com/components (codewithMUHILAN/Lightswind-UI-Library)
 * - SidebarProvider, Sidebar, SidebarMenu, SidebarMenuButton (sidebar.tsx)
 * - Tabs, TabsList, TabsTrigger, TabsContent (tabs.tsx)
 * - ScrollArea (scroll-area.tsx)
 * - GlowingCards, GlowingCard (glowing-cards.tsx)
 * - MagicCard (magic-card.tsx)
 * - ShineButton (shine-button.tsx)
 * - AnimatedCopyButton (animated-copy-button.tsx)
 * ========================================================================== */

interface SidebarContextType {
  expanded: boolean;
  setExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  activeMenuItem: string | null;
  setActiveMenuItem: (id: string | null) => void;
}

const SidebarContext = createContext<SidebarContextType | undefined>(undefined);

export function useSidebar() {
  const context = useContext(SidebarContext);
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider");
  }
  return context;
}

export const SidebarProvider: React.FC<{
  children: React.ReactNode;
  defaultExpanded?: boolean;
  activeId?: string | null;
}> = ({ children, defaultExpanded = true, activeId = null }) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [activeMenuItem, setActiveMenuItem] = useState<string | null>(activeId);

  useEffect(() => {
    if (activeId !== undefined) {
      setActiveMenuItem(activeId);
    }
  }, [activeId]);

  return (
    <SidebarContext.Provider
      value={{
        expanded,
        setExpanded,
        activeMenuItem,
        setActiveMenuItem,
      }}
    >
      {children}
    </SidebarContext.Provider>
  );
};

export const Sidebar: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => {
  const { expanded } = useSidebar();

  return (
    <aside
      role="navigation"
      aria-label="Desktop Workspace Sidebar"
      data-state={expanded ? "expanded" : "collapsed"}
      className={cn(
        "hidden md:flex flex-col shrink-0 h-screen fixed top-0 left-0 bottom-0 z-40 border-r border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] select-none",
        expanded ? "w-64" : "w-[72px]",
        className
      )}
      {...props}
    >
      {children}
    </aside>
  );
};

export const DesktopMainWrapper: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => {
  const { expanded } = useSidebar();
  return (
    <div
      className={cn(
        "transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
        expanded ? "md:pl-64" : "md:pl-[72px]",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

export const DesktopHeaderWrapper: React.FC<React.HTMLAttributes<HTMLElement>> = ({
  className,
  children,
  ...props
}) => {
  const { expanded } = useSidebar();
  return (
    <header
      className={cn(
        "hidden md:flex fixed top-0 right-0 h-16 border-b backdrop-blur-xl z-30 items-center justify-between px-6 lg:px-8 transition-[left,background-color,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
        expanded ? "left-64" : "left-[72px]",
        className
      )}
      {...props}
    >
      {children}
    </header>
  );
};

/**
 * Three UI — ThreeUIDockBar (`AnimatedTopDock.tsx` - atd-modern dock pattern)
 * Interactive desktop platform dock with spring scale magnification and active pill indicator.
 */
export interface ThreeUIDockItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  color?: string;
}

export const ThreeUIDockBar: React.FC<{
  items: ThreeUIDockItem[];
  activeId: string;
  onSelect: (id: string) => void;
  isLight?: boolean;
  className?: string;
}> = ({ items, activeId, onSelect, isLight, className }) => {
  return (
    <div
      className={cn(
        "hidden md:flex items-center justify-center gap-1.5 lg:gap-2 p-2 rounded-2xl border backdrop-blur-xl shadow-lg transition-colors",
        isLight
          ? "bg-white/90 border-slate-200/90 shadow-slate-200/50"
          : "bg-[#111114]/90 border-white/10 shadow-black/50",
        className
      )}
    >
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <motion.button
            key={item.id}
            type="button"
            whileHover={{ y: -4, scale: 1.08 }}
            whileTap={{ scale: 0.95 }}
            transition={{ type: "spring", stiffness: 400, damping: 22 }}
            onClick={() => onSelect(item.id)}
            className={cn(
              "group relative flex flex-col items-center justify-center px-2.5 py-2 rounded-xl transition-colors cursor-pointer select-none min-w-[64px]",
              isActive
                ? isLight
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white/12 text-white border border-white/15 shadow-sm"
                : isLight
                ? "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                : "text-slate-400 hover:bg-white/[0.06] hover:text-white"
            )}
          >
            <div className="w-8 h-8 flex items-center justify-center shrink-0">
              {item.icon}
            </div>
            <span className="text-[11px] font-semibold tracking-tight mt-1 truncate max-w-[72px]">
              {item.label}
            </span>
            {isActive && (
              <motion.span
                layoutId="threeui-dock-active-dot"
                className="absolute -bottom-0.5 w-5 h-0.5 rounded-full"
                style={{ backgroundColor: item.color || "#f43f5e" }}
                transition={{ type: "spring", stiffness: 380, damping: 28 }}
              />
            )}
          </motion.button>
        );
      })}
    </div>
  );
};

export const SidebarTrigger: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({
  className,
  ...props
}) => {
  const { expanded, setExpanded } = useSidebar();
  return (
    <button
      type="button"
      onClick={() => setExpanded((prev) => !prev)}
      aria-label={expanded ? "Collapse sidebar" : "Expand sidebar"}
      title={expanded ? "Collapse sidebar" : "Expand sidebar"}
      className={cn(
        "inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer",
        className
      )}
      {...props}
    >
      {expanded ? (
        <PanelLeftClose className="w-4 h-4" />
      ) : (
        <PanelLeftOpen className="w-4 h-4" />
      )}
    </button>
  );
};

export const SidebarHeader: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => {
  const { expanded } = useSidebar();
  return (
    <div
      className={cn(
        "flex items-center h-16 border-b border-slate-200/70 dark:border-slate-800/70 px-4 shrink-0",
        expanded ? "justify-between" : "justify-center px-2",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

export const SidebarContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => {
  return (
    <div
      className={cn(
        "flex-1 overflow-y-auto themed-scrollbar custom-scrollbar py-3 px-2.5 space-y-5",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

export const SidebarGroup: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => {
  return (
    <div className={cn("space-y-1", className)} {...props}>
      {children}
    </div>
  );
};

export const SidebarGroupLabel: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => {
  const { expanded } = useSidebar();
  if (!expanded) {
    return <div className="h-px bg-slate-200/70 dark:bg-slate-800 my-2 mx-2" />;
  }
  return (
    <div
      className={cn(
        "px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

export const SidebarMenu: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => {
  return (
    <div className={cn("flex flex-col gap-0.5", className)} {...props}>
      {children}
    </div>
  );
};

export const SidebarMenuItem: React.FC<{
  id?: string;
  active?: boolean;
  onClick?: () => void;
  icon?: React.ReactNode;
  label?: string;
  title?: string;
  children?: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
}> = ({ id, active, onClick, icon, label, title, children, badge, className }) => {
  const { expanded, activeMenuItem, setActiveMenuItem } = useSidebar();
  const isActive = active !== undefined ? active : id !== undefined && activeMenuItem === id;
  const displayText = children ?? label;
  const tooltipText = title ?? (typeof displayText === "string" ? displayText : label);

  return (
    <div className="relative">
      {isActive && (
        <motion.div
          layoutId="sidebar-active-indicator"
          className="absolute inset-0 rounded-xl bg-rose-500/10 dark:bg-rose-500/15 border border-rose-500/20 dark:border-rose-500/30 pointer-events-none"
          transition={{ type: "spring", stiffness: 350, damping: 30 }}
        />
      )}
      <button
        type="button"
        title={!expanded ? tooltipText : title}
        onClick={() => {
          if (id) setActiveMenuItem(id);
          onClick?.();
        }}
        className={cn(
          "relative z-10 flex items-center w-full rounded-xl text-xs font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40",
          expanded ? "px-3 py-2 gap-3 justify-between" : "p-2.5 justify-center",
          isActive
            ? "text-rose-600 dark:text-rose-400 font-semibold"
            : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/50",
          className
        )}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          {icon && <span className="shrink-0 flex items-center justify-center">{icon}</span>}
          {expanded && <span className="truncate">{displayText}</span>}
        </span>
        {expanded && badge !== undefined && badge !== null && (
          <span className="shrink-0">{badge}</span>
        )}
      </button>
    </div>
  );
};

export const SidebarFooter: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => {
  return (
    <div
      className={cn(
        "border-t border-slate-200/70 dark:border-slate-800/70 p-3 shrink-0",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

/**
 * Lightswind — ScrollArea (`scroll-area.tsx`)
 * Clean, subtle, accessible scroll container without nested scrollbar conflicts.
 */
export interface ScrollAreaProps extends React.HTMLAttributes<HTMLDivElement> {
  maxHeight?: string;
}

export const ScrollArea = React.forwardRef<HTMLDivElement, ScrollAreaProps>(
  ({ className, children, style, maxHeight, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          "relative overflow-y-auto overflow-x-hidden themed-scrollbar custom-scrollbar scroll-smooth",
          className
        )}
        style={{
          ...(maxHeight ? { maxHeight } : {}),
          ...style,
        }}
        {...props}
      >
        {children}
      </div>
    );
  }
);
ScrollArea.displayName = "ScrollArea";

/**
 * Lightswind — GlowingCards & GlowingCard (`glowing-cards.tsx` / `magic-card.tsx`)
 * Mouse-tracking radial glow spotlight card for bento grids and platform cards.
 */
export const GlowingCard: React.FC<
  React.HTMLAttributes<HTMLDivElement> & {
    glowColor?: string;
    active?: boolean;
  }
> = ({ children, className, glowColor = "rgba(0, 240, 255, 0.13)", active, ...props }) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [hovered, setHovered] = useState(false);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    setPos({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        "group relative overflow-hidden rounded-2xl border backdrop-blur-xl transition-all duration-300",
        active
          ? "border-rose-500/40 bg-rose-50/40 dark:bg-rose-950/25 shadow-sm"
          : "border-slate-900/[0.08] dark:border-white/[0.08] bg-white/80 dark:bg-[#0e111a]/75 hover:border-slate-900/[0.15] dark:hover:border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_10px_28px_-14px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_16px_38px_-18px_rgba(0,0,0,0.7)]",
        className
      )}
      {...props}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: hovered ? 1 : 0,
          background: `radial-gradient(240px circle at ${pos.x}px ${pos.y}px, ${glowColor}, transparent 75%)`,
        }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
};

/**
 * Lightswind — ShineButton (`shine-button.tsx`)
 * Premium CTA button with diagonal specular shine sweep on hover.
 */
export interface ShineButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "rose" | "emerald" | "dark";
  size?: "sm" | "md" | "lg";
}

export const ShineButton: React.FC<ShineButtonProps> = ({
  children,
  className,
  variant = "rose",
  size = "md",
  disabled,
  ...props
}) => {
  const variants = {
    rose: "bg-gradient-to-r from-rose-600 via-rose-500 to-orange-500 text-white shadow-sm shadow-rose-500/20 hover:shadow-md hover:shadow-rose-500/25",
    emerald:
      "bg-gradient-to-r from-emerald-600 to-teal-500 text-white shadow-sm shadow-emerald-500/20 hover:shadow-md hover:shadow-emerald-500/25",
    dark: "bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm hover:bg-slate-800 dark:hover:bg-slate-100",
  };

  const sizes = {
    sm: "px-3.5 py-2 text-xs rounded-xl",
    md: "px-5 py-2.5 text-sm rounded-xl",
    lg: "px-6 py-3.5 text-sm rounded-xl",
  };

  return (
    <button
      type="button"
      disabled={disabled}
      className={cn(
        "group relative inline-flex items-center justify-center gap-2 font-semibold tracking-tight overflow-hidden transition-all duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 disabled:opacity-50 disabled:pointer-events-none cursor-pointer",
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 -left-[100%] h-full w-1/2 bg-gradient-to-r from-transparent via-white/30 to-transparent skew-x-[-20deg] transition-all duration-700 group-hover:left-[130%]"
      />
    </button>
  );
};

/**
 * Lightswind — AnimatedCopyButton (`animated-copy-button.tsx`)
 * Spring-animated copy/check toggle with ripple feedback.
 */
export const AnimatedCopyButton: React.FC<{
  textToCopy: string;
  label?: string;
  onCopy?: () => void;
  className?: string;
}> = ({ textToCopy, label = "Copy Link", onCopy, className }) => {
  const [isCopied, setIsCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(textToCopy);
      setIsCopied(true);
      onCopy?.();
      setTimeout(() => setIsCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy text:", err);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn(
        "relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40 cursor-pointer",
        className
      )}
    >
      <AnimatePresence mode="wait" initial={false}>
        {isCopied ? (
          <motion.span
            key="check"
            initial={{ opacity: 0, scale: 0.6, rotate: -30 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            exit={{ opacity: 0, scale: 0.6, rotate: 30 }}
            transition={{ type: "spring", stiffness: 320, damping: 20 }}
            className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"
          >
            <Check className="w-4 h-4" />
            <span>Copied!</span>
          </motion.span>
        ) : (
          <motion.span
            key="copy"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={{ type: "spring", stiffness: 320, damping: 20 }}
            className="inline-flex items-center gap-1.5"
          >
            <Copy className="w-4 h-4 text-slate-400" />
            <span>{label}</span>
          </motion.span>
        )}
      </AnimatePresence>
      {isCopied && (
        <motion.span
          initial={{ opacity: 0.45, scale: 0.8 }}
          animate={{ opacity: 0, scale: 2.2 }}
          transition={{ duration: 0.45 }}
          className="pointer-events-none absolute inset-0 rounded-xl bg-emerald-500/15"
        />
      )}
    </button>
  );
};
