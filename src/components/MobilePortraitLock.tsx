import { useCallback, useEffect, useState } from 'react';
import { RotateCcw, Smartphone, Tablet } from 'lucide-react';
import type { ThemePresetId } from '../types/media';
import {
  detectDeviceFormFactor,
  hasUserLandscapeOverride,
  isViewportLandscape,
  setUserLandscapeOverride,
} from '../utils/deviceFormFactor';

interface MobilePortraitLockProps {
  theme?: ThemePresetId;
  allowLandscape?: boolean;
}

/**
 * Device-specific orientation behavior across all operating systems:
 * - Mobile phones: Portrait-only by default (with an optional tablet override, and unrestricted in Car Mode / Kiosk Mode).
 * - Tablet devices (iPadOS, Android tablets, HarmonyOS, FireOS, ChromeOS, Windows 2-in-1s,
 *   and unfolded foldables): Unrestricted — both portrait and landscape views are allowed.
 * - Desktop / Laptop: Unrestricted.
 */
export function MobilePortraitLock({
  theme = 'default',
  allowLandscape = false,
}: MobilePortraitLockProps) {
  const [allowLandscapeOverride, setAllowLandscapeOverride] = useState<boolean>(() =>
    hasUserLandscapeOverride()
  );

  const isLandscapeAllowed = allowLandscape || allowLandscapeOverride;

  const computeShouldLock = useCallback((allowed: boolean) => {
    if (allowed) return false;
    return detectDeviceFormFactor() === 'phone' && isViewportLandscape();
  }, []);

  const [isLockedLandscape, setIsLockedLandscape] = useState<boolean>(() =>
    computeShouldLock(isLandscapeAllowed)
  );

  const syncNativeOrientationLock = useCallback(async (allowed: boolean) => {
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & {
          lock?: (orientation: string) => Promise<void>;
          unlock?: () => void;
        })
      | undefined;

    const formFactor = detectDeviceFormFactor();
    const isLandscape = isViewportLandscape();

    if (typeof document !== 'undefined') {
      document.documentElement.dataset.deviceFormFactor =
        allowLandscapeOverride ? 'tablet' : formFactor;
      document.documentElement.dataset.orientation = isLandscape
        ? 'landscape'
        : 'portrait';
    }

    if (!orientation) return;

    // Explicitly unlock native screen orientation on tablets, desktops, unfolded foldables, Car/Kiosk modes, or user override
    if (allowed || formFactor !== 'phone') {
      try {
        orientation.unlock?.();
      } catch {
        // Ignore unlock errors on unsupported browsers (e.g. iOS Safari)
      }
      return;
    }

    if (typeof orientation.lock !== 'function') return;
    try {
      await orientation.lock('portrait-primary');
    } catch {
      try {
        await orientation.lock('portrait');
      } catch {
        // Expected on iOS Safari / non-fullscreen browser tabs
      }
    }
  }, [allowLandscapeOverride]);

  useEffect(() => {
    const syncOrientationState = () => {
      const shouldLock = computeShouldLock(isLandscapeAllowed);
      setIsLockedLandscape(shouldLock);
      void syncNativeOrientationLock(isLandscapeAllowed);
    };

    syncOrientationState();

    const handleGestureLock = () => {
      void syncNativeOrientationLock(isLandscapeAllowed);
    };

    window.addEventListener('resize', syncOrientationState, { passive: true });
    window.addEventListener('orientationchange', syncOrientationState, { passive: true });
    window.visualViewport?.addEventListener('resize', syncOrientationState, { passive: true });
    window.screen?.orientation?.addEventListener?.('change', syncOrientationState);
    window.addEventListener('pointerdown', handleGestureLock, { passive: true, once: true });

    return () => {
      window.removeEventListener('resize', syncOrientationState);
      window.removeEventListener('orientationchange', syncOrientationState);
      window.visualViewport?.removeEventListener('resize', syncOrientationState);
      window.screen?.orientation?.removeEventListener?.('change', syncOrientationState);
      window.removeEventListener('pointerdown', handleGestureLock);
    };
  }, [computeShouldLock, isLandscapeAllowed, syncNativeOrientationLock]);

  useEffect(() => {
    if (!isLockedLandscape) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [isLockedLandscape]);

  const handleAllowTabletLandscape = () => {
    setUserLandscapeOverride(true);
    setAllowLandscapeOverride(true);
    setIsLockedLandscape(false);
    void syncNativeOrientationLock(true);
  };

  if (!isLockedLandscape) return null;

  const isLightTheme = theme === 'silver-hifi';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="verlune-portrait-lock-title"
      className={`fixed inset-0 z-[9999] flex items-center justify-center p-6 select-none ${
        isLightTheme
          ? 'bg-[#d6d9df] text-[#111827]'
          : 'bg-[#070709]/96 text-white backdrop-blur-2xl'
      }`}
    >
      <div
        className={`tvos-glass-elevated flex max-w-sm w-full flex-col items-center text-center rounded-3xl px-7 py-8 border ${
          isLightTheme
            ? 'border-slate-900/15 bg-white/80 text-[#111827]'
            : 'border-white/15 bg-white/[0.06] text-white'
        }`}
      >
        <div
          className={`relative mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border ${
            isLightTheme
              ? 'border-slate-900/15 bg-slate-900/[0.06]'
              : 'border-white/15 bg-white/[0.08]'
          }`}
        >
          <Smartphone className="h-8 w-8" />
          <span
            className={`absolute -bottom-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-full border ${
              isLightTheme
                ? 'border-slate-900/15 bg-white text-blue-600'
                : 'border-white/20 bg-[#0d1018] text-sky-400'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </span>
        </div>
        <h2
          id="verlune-portrait-lock-title"
          className="font-display text-lg font-bold tracking-[-0.015em]"
        >
          Portrait View Only
        </h2>
        <p
          className={`mt-2 text-xs leading-relaxed ${
            isLightTheme ? 'text-slate-600' : 'text-[#9CA3AF]'
          }`}
        >
          Landscape orientation is disabled on phones. Rotate your device back to portrait to continue.
        </p>
        <button
          type="button"
          onClick={handleAllowTabletLandscape}
          className={`mt-5 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-medium transition-colors ${
            isLightTheme
              ? 'border-slate-900/15 bg-slate-900/[0.06] text-slate-800 hover:bg-slate-900/10'
              : 'border-white/15 bg-white/[0.08] text-white/90 hover:bg-white/15'
          }`}
        >
          <Tablet className="h-3.5 w-3.5" />
          <span>Using a tablet? Allow landscape view</span>
        </button>
      </div>
    </div>
  );
}
