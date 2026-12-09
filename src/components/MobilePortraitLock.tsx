import { useEffect, useState } from 'react';
import { RotateCcw, Smartphone } from 'lucide-react';
import type { ThemePresetId } from '../types/media';

/**
 * Identifies tablet devices (iPadOS, Android tablets, Kindle/Fire/PlayBook),
 * which are explicitly allowed to use both portrait and landscape orientations.
 */
function isTabletDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  const ua = navigator.userAgent || '';
  const touchPoints = navigator.maxTouchPoints ?? 0;

  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) {
    return true;
  }

  if (/Android/i.test(ua) && !/Mobile/i.test(ua)) {
    return true;
  }

  if (/Tablet|Silk|Kindle|PlayBook/i.test(ua)) {
    return true;
  }

  return false;
}

/**
 * Identifies mobile phone / handheld viewports (excluding desktop browsers and tablets).
 */
function isMobilePhoneViewport(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (isTabletDevice()) return false;

  const ua = navigator.userAgent || '';
  const shortEdge = Math.min(window.innerWidth, window.innerHeight);

  if (/iPhone|iPod/i.test(ua)) {
    return true;
  }

  if (/Android/i.test(ua) && /Mobile/i.test(ua)) {
    return true;
  }

  if (/Windows Phone|IEMobile|Opera Mini|BlackBerry/i.test(ua)) {
    return true;
  }

  const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasFinePointer = window.matchMedia?.('(pointer: fine)').matches ?? false;
  const hasTouch = (navigator.maxTouchPoints ?? 0) > 0;
  if ((isCoarsePointer || (hasTouch && !hasFinePointer)) && shortEdge > 0 && shortEdge < 600) {
    return true;
  }

  return false;
}

function isViewportLandscape(): boolean {
  if (typeof window === 'undefined') return false;

  if (window.innerWidth <= window.innerHeight) {
    return false;
  }

  const orientationType = window.screen?.orientation?.type;
  if (orientationType && orientationType.startsWith('portrait')) {
    return false;
  }

  const legacyWindow = window as Window & { orientation?: number };
  if (typeof legacyWindow.orientation === 'number' && legacyWindow.orientation === 0) {
    return false;
  }

  const activeTag = document.activeElement?.tagName;
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
    return false;
  }

  return true;
}

interface MobilePortraitLockProps {
  theme?: ThemePresetId;
}

/**
 * Device-specific orientation behavior:
 * - Mobile phones: Portrait-only (disables landscape view).
 * - Tablet devices: Unrestricted (allows both portrait and landscape views).
 * - Desktop / Laptop: Unrestricted.
 */
export function MobilePortraitLock({ theme = 'default' }: MobilePortraitLockProps) {
  const [isLockedLandscape, setIsLockedLandscape] = useState<boolean>(() => {
    return isMobilePhoneViewport() && isViewportLandscape();
  });

  useEffect(() => {
    const syncOrientationState = () => {
      setIsLockedLandscape(isMobilePhoneViewport() && isViewportLandscape());
    };

    const tryNativePortraitLock = async () => {
      const orientation = window.screen?.orientation as
        | (ScreenOrientation & {
            lock?: (orientation: string) => Promise<void>;
            unlock?: () => void;
          })
        | undefined;
      if (!orientation) return;

      if (!isMobilePhoneViewport()) {
        try {
          orientation.unlock?.();
        } catch {
          // Ignore unlock errors on unsupported browsers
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
    };

    syncOrientationState();
    void tryNativePortraitLock();

    const handleGestureLock = () => {
      void tryNativePortraitLock();
    };

    window.addEventListener('resize', syncOrientationState, { passive: true });
    window.addEventListener('orientationchange', syncOrientationState, { passive: true });
    window.screen?.orientation?.addEventListener?.('change', syncOrientationState);
    window.addEventListener('pointerdown', handleGestureLock, { passive: true, once: true });

    return () => {
      window.removeEventListener('resize', syncOrientationState);
      window.removeEventListener('orientationchange', syncOrientationState);
      window.screen?.orientation?.removeEventListener?.('change', syncOrientationState);
      window.removeEventListener('pointerdown', handleGestureLock);
    };
  }, []);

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
          Landscape orientation is disabled for mobile view. Rotate your device back to portrait to continue.
        </p>
      </div>
    </div>
  );
}
