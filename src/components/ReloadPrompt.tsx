import React, { useEffect, useState, useRef } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { motion, AnimatePresence } from 'motion/react';
import { RefreshCw, X, Sparkles, Zap, Check } from 'lucide-react';
import clsx from 'clsx';

const RECENT_UPDATE_KEY = 'ninja_pwa_recently_updated_at';
const SNOOZE_KEY = 'ninja_pwa_update_snooze_until';

function isRecentlyUpdated(): boolean {
  try {
    const raw = sessionStorage.getItem(RECENT_UPDATE_KEY);
    if (!raw) return false;
    const time = Number(raw);
    // Ignore prompts within 60 seconds of a reload/refresh action
    return Date.now() - time < 60000;
  } catch (e) {
    return false;
  }
}

function isSnoozed(): boolean {
  try {
    const raw = sessionStorage.getItem(SNOOZE_KEY);
    if (!raw) return false;
    const snoozeUntil = Number(raw);
    return Date.now() < snoozeUntil;
  } catch (e) {
    return false;
  }
}

export default function ReloadPrompt({ isLight }: { isLight: boolean }) {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isDismissed, setIsDismissed] = useState(isSnoozed);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const initialBuildIdRef = useRef<string | null>(null);
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);
  const reloadTriggeredRef = useRef(false);

  // 1. Service Worker PWA integration
  const {
    needRefresh: [swNeedRefresh, setSwNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegistered(r) {
      if (r) {
        // Periodic background check every 5 minutes (not 15 seconds)
        const interval = setInterval(() => {
          try {
            r.update()?.catch?.(() => {});
          } catch (e) {}
        }, 5 * 60 * 1000);

        return () => clearInterval(interval);
      }
    },
    onRegisterError(error) {
      console.warn('SW registration error', error);
    },
  });

  // Sync SW refresh state
  useEffect(() => {
    if (swNeedRefresh) {
      if (isRecentlyUpdated()) {
        // Silently mark handled if we already refreshed just now
        setSwNeedRefresh(false);
        return;
      }
      setUpdateAvailable(true);
    }
  }, [swNeedRefresh, setSwNeedRefresh]);

  // Check version against backend API
  const checkServerVersion = async () => {
    if (isRecentlyUpdated()) return;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(`/api/version?t=${Date.now()}`, {
        headers: { 'Cache-Control': 'no-store, no-cache' },
        signal: controller.signal
      });
      if (!res.ok) return;
      const data = await res.json();

      if (data && data.buildId) {
        if (!initialBuildIdRef.current) {
          initialBuildIdRef.current = data.buildId;
        } else if (initialBuildIdRef.current !== data.buildId) {
          if (!isRecentlyUpdated() && !isSnoozed()) {
            setUpdateAvailable(true);
          }
        }
      }
    } catch (e) {
      // Ignore network errors during polling
    } finally {
      clearTimeout(timeoutId);
    }
  };

  useEffect(() => {
    // Check initial version
    checkServerVersion();

    // Setup Broadcast Channel for multi-tab synchronization
    if ('BroadcastChannel' in window) {
      try {
        const bc = new BroadcastChannel('ninja_app_update_channel');
        broadcastChannelRef.current = bc;
        bc.onmessage = (event) => {
          if (event.data?.type === 'NINJA_UPDATE_AVAILABLE' && !isRecentlyUpdated() && !isSnoozed()) {
            setUpdateAvailable(true);
          }
        };
      } catch (e) {}
    }

    // Periodic check every 2 minutes
    const interval = setInterval(() => {
      checkServerVersion();
    }, 2 * 60 * 1000);

    // Check on tab focus
    const handleFocus = () => {
      if (document.visibilityState === 'visible' && !isRecentlyUpdated()) {
        checkServerVersion();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
      if (broadcastChannelRef.current) {
        try { broadcastChannelRef.current.close(); } catch (e) {}
      }
    };
  }, []);

  // One-click robust hard refresh and SW activation
  const handlePerformRefresh = async () => {
    if (isRefreshing || reloadTriggeredRef.current) return;
    setIsRefreshing(true);
    reloadTriggeredRef.current = true;

    try {
      // 1. Immediately record in sessionStorage so popup NEVER re-triggers on load
      sessionStorage.setItem(RECENT_UPDATE_KEY, Date.now().toString());
      try {
        localStorage.removeItem('ninja_update_timestamp');
      } catch (e) {}

      // 2. Hide prompt state
      setSwNeedRefresh(false);
      setUpdateAvailable(false);

      // 3. Clear CacheStorage so user gets fresh build assets
      if ('caches' in window) {
        try {
          const cacheKeys = await caches.keys();
          await Promise.all(cacheKeys.map(k => caches.delete(k)));
        } catch (e) {}
      }

      // 4. Set up one-shot reload upon new worker taking control
      const doReload = () => {
        const url = new URL(window.location.href);
        url.searchParams.delete('_v');
        window.location.replace(url.toString());
      };

      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          doReload();
        }, { once: true });
      }

      // 5. Tell the waiting service worker to skipWaiting
      try {
        await updateServiceWorker(true);
      } catch (e) {
        console.warn('updateServiceWorker call', e);
      }

      // 6. Fallback safety reload after 500ms if controllerchange didn't fire
      setTimeout(() => {
        doReload();
      }, 500);
    } catch (err) {
      window.location.reload();
    }
  };

  const handleDismiss = () => {
    setIsDismissed(true);
    try {
      // Snooze for 15 minutes
      sessionStorage.setItem(SNOOZE_KEY, (Date.now() + 15 * 60 * 1000).toString());
    } catch (e) {}
  };

  return (
    <>
      <AnimatePresence>
        {updateAvailable && !isDismissed && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 50, scale: 0.9 }}
            transition={{ type: 'spring', damping: 22, stiffness: 350 }}
            className="fixed bottom-6 right-6 z-[9999] max-w-md w-[calc(100vw-3rem)]"
          >
            <div className={clsx(
              "relative p-5 rounded-2xl shadow-xl border backdrop-blur-2xl overflow-hidden",
              isLight 
                ? "bg-white/95 border-slate-200 text-neutral-900 shadow-slate-500/10" 
                : "bg-neutral-900/95 border-neutral-800 text-white shadow-black/80"
            )}>
              {/* Blue Accent Bar */}
              <div className="absolute top-0 left-0 right-0 h-1 bg-blue-600" />

              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-blue-600 text-white shadow-sm shrink-0">
                    <RefreshCw className="w-4 h-4 animate-spin-slow" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold tracking-tight">Update Available</h3>
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                        NEW
                      </span>
                    </div>
                    <p className={clsx("text-xs mt-0.5 leading-relaxed font-normal", isLight ? "text-neutral-600" : "text-neutral-400")}>
                      A fresh version of Ninja is ready. Click Refresh to apply.
                    </p>
                  </div>
                </div>

                <button 
                  onClick={handleDismiss}
                  className={clsx(
                    "p-1.5 rounded-lg transition-colors flex-shrink-0 cursor-pointer",
                    isLight ? "hover:bg-neutral-100 text-neutral-500" : "hover:bg-white/10 text-neutral-400"
                  )}
                  title="Dismiss popup"
                  aria-label="Dismiss update popup"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-3.5 flex gap-2">
                <button
                  onClick={handlePerformRefresh}
                  disabled={isRefreshing}
                  className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-75 text-white px-4 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-sm active:scale-98 cursor-pointer"
                >
                  <RefreshCw className={clsx("w-3.5 h-3.5", isRefreshing ? "animate-spin" : "animate-spin-slow")} />
                  {isRefreshing ? "Updating & Refreshing..." : "Refresh Now"}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Badge when dismissed */}
      <AnimatePresence>
        {updateAvailable && isDismissed && !isRefreshing && (
          <motion.button
            initial={{ opacity: 0, scale: 0.8, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.8, y: 20 }}
            onClick={handlePerformRefresh}
            className={clsx(
              "fixed bottom-6 right-6 z-[9999] px-4 py-2.5 rounded-full shadow-2xl border flex items-center gap-2 font-bold text-xs backdrop-blur-xl transition-all hover:scale-105 active:scale-95 cursor-pointer",
              isLight 
                ? "bg-white/95 border-rose-300 text-rose-600 shadow-rose-500/20 hover:bg-rose-50" 
                : "bg-neutral-900/95 border-rose-500/50 text-rose-400 shadow-black/80 hover:bg-neutral-800"
            )}
          >
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500"></span>
            </span>
            <Zap className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
            <span>Update Ready (Refresh)</span>
            <RefreshCw className="w-3.5 h-3.5 ml-0.5" />
          </motion.button>
        )}
      </AnimatePresence>
    </>
  );
}
