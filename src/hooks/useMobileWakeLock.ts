import { useEffect, useRef } from 'react';
import { debugLogger } from '../services/debugLogger';
import type { ScreenWakeLockMode } from '../types/media';

interface NavigatorWithUAData extends Navigator {
  userAgentData?: {
    mobile?: boolean;
    platform?: string;
  };
}

interface WakeLockSentinelLike extends EventTarget {
  released?: boolean;
  release: () => Promise<void>;
}

type WakeLockCapableNavigator = Navigator & {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
};

type CaptureStreamCanvas = HTMLCanvasElement & {
  captureStream?: (frameRate?: number) => MediaStream;
};

type RemotePlaybackVideo = HTMLVideoElement & {
  disableRemotePlayback?: boolean;
};

/**
 * Detects phones and tablets (including iPadOS Safari, which spoofs Macintosh desktop UA).
 */
export function isMobileOrTabletDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  const nav = navigator as NavigatorWithUAData;
  if (nav.userAgentData?.mobile) return true;

  const ua = navigator.userAgent || '';
  if (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Tablet|Silk|Kindle|PlayBook/i.test(
      ua
    )
  ) {
    return true;
  }

  // iPadOS 13+ desktop mode reports Macintosh + multi-touch points
  const touchPoints = navigator.maxTouchPoints ?? 0;
  if (/Macintosh/i.test(ua) && touchPoints > 1) {
    return true;
  }

  // Coarse primary pointer (touchscreen tablet/handheld) without fine mouse pointer
  const isCoarsePrimary = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasFinePrimary = window.matchMedia?.('(pointer: fine)').matches ?? false;
  if (isCoarsePrimary && !hasFinePrimary && touchPoints > 0) {
    return true;
  }

  return false;
}

/**
 * Detects handheld mobile phones (iPhone, Android phone, etc.), excluding larger tablets
 * like iPadOS where desktop-class playback policies often apply.
 */
export function isMobilePhoneDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  const nav = navigator as NavigatorWithUAData;
  if (nav.userAgentData?.mobile) return true;

  const ua = navigator.userAgent || '';
  if (/iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return true;
  }
  // Android phones include "Mobile" in UA; Android tablets typically omit "Mobile"
  if (/Android/i.test(ua) && /Mobile/i.test(ua)) {
    return true;
  }

  const touchPoints = navigator.maxTouchPoints ?? 0;
  const shortestSide = Math.min(window.innerWidth || 0, window.innerHeight || 0);
  if (touchPoints > 0 && shortestSide > 0 && shortestSide <= 540) {
    return true;
  }

  return false;
}

export interface UseMobileWakeLockOptions {
  mode: ScreenWakeLockMode;
  isPlaying: boolean;
  /** Forces the screen wake lock active regardless of user wake-lock preference (e.g., Car Mode). */
  forceAwake?: boolean;
}

/**
 * Prevents screen idle / dimming / auto-lock on mobile and tablet browsers while Verlune is visible.
 * Uses the W3C Screen Wake Lock API first, with automatic re-acquisition on tab return/focus,
 * and falls back to an ultra-lightweight silent 1fps muted inline canvas video stream when
 * Wake Lock is unsupported or blocked by an iframe permissions policy.
 */
export function useMobileWakeLock({
  mode,
  isPlaying,
  forceAwake = false,
}: UseMobileWakeLockOptions): void {
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const acquiringRef = useRef<boolean>(false);
  const wakeLockBlockedRef = useRef<boolean>(false);
  const fallbackActiveRef = useRef<boolean>(false);
  const fallbackVideoRef = useRef<RemotePlaybackVideo | null>(null);
  const fallbackStreamRef = useRef<MediaStream | null>(null);
  const loggedModeRef = useRef<string | null>(null);

  const isMobileTablet = isMobileOrTabletDevice();
  const shouldKeepAwake =
    forceAwake ||
    (isMobileTablet && (mode === 'always' || (mode === 'playing' && isPlaying)));

  useEffect(() => {
    const releaseFallbackVideo = () => {
      if (fallbackVideoRef.current) {
        try {
          fallbackVideoRef.current.pause();
          fallbackVideoRef.current.srcObject = null;
          fallbackVideoRef.current.remove();
        } catch {
          // Ignore DOM cleanup errors
        }
        fallbackVideoRef.current = null;
      }
      if (fallbackStreamRef.current) {
        try {
          fallbackStreamRef.current.getTracks().forEach((t) => t.stop());
        } catch {
          // Ignore stream cleanup errors
        }
        fallbackStreamRef.current = null;
      }
      fallbackActiveRef.current = false;
    };

    const releaseWakeLock = async () => {
      const sentinel = sentinelRef.current;
      sentinelRef.current = null;
      if (sentinel && !sentinel.released) {
        try {
          await sentinel.release();
        } catch {
          // Ignore release errors
        }
      }
      releaseFallbackVideo();
    };

    if (!shouldKeepAwake) {
      void releaseWakeLock();
      return;
    }

    let cancelled = false;

    const startSilentVideoFallback = async (fromUserGesture: boolean) => {
      if (cancelled || fallbackActiveRef.current || !fromUserGesture) return;
      if (document.visibilityState !== 'visible') return;

      try {
        const canvas = document.createElement('canvas') as CaptureStreamCanvas;
        canvas.width = 2;
        canvas.height = 2;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#070709';
          ctx.fillRect(0, 0, 2, 2);
        }
        if (typeof canvas.captureStream !== 'function') return;

        const stream = canvas.captureStream(1);
        const video = document.createElement('video') as RemotePlaybackVideo;
        video.muted = true;
        video.defaultMuted = true;
        video.playsInline = true;
        video.loop = true;
        video.disableRemotePlayback = true;
        video.setAttribute('playsinline', '');
        video.setAttribute('webkit-playsinline', '');
        video.setAttribute('aria-hidden', 'true');
        video.tabIndex = -1;
        video.style.position = 'fixed';
        video.style.bottom = '0px';
        video.style.right = '0px';
        video.style.width = '1px';
        video.style.height = '1px';
        video.style.opacity = '0.001';
        video.style.pointerEvents = 'none';
        video.style.zIndex = '-1';
        video.srcObject = stream;

        document.body.appendChild(video);
        fallbackVideoRef.current = video;
        fallbackStreamRef.current = stream;

        await video.play();
        if (cancelled) {
          releaseFallbackVideo();
          return;
        }
        fallbackActiveRef.current = true;
        if (loggedModeRef.current !== 'fallback') {
          loggedModeRef.current = 'fallback';
          debugLogger.implementation(
            'wake-lock',
            'Mobile/tablet screen wake lock active via silent video fallback'
          );
        }
      } catch {
        releaseFallbackVideo();
      }
    };

    const requestWakeLock = async (fromUserGesture = false) => {
      if (cancelled) return;
      if (document.visibilityState !== 'visible') return;
      if (sentinelRef.current && !sentinelRef.current.released) return;
      if (acquiringRef.current) return;

      const nav = navigator as WakeLockCapableNavigator;
      if (nav.wakeLock && typeof nav.wakeLock.request === 'function' && !wakeLockBlockedRef.current) {
        acquiringRef.current = true;
        try {
          const sentinel = await nav.wakeLock.request('screen');
          if (cancelled) {
            await sentinel.release().catch(() => {});
            return;
          }
          sentinelRef.current = sentinel;
          sentinel.addEventListener('release', () => {
            if (sentinelRef.current === sentinel) {
              sentinelRef.current = null;
            }
          });
          if (loggedModeRef.current !== 'native') {
            loggedModeRef.current = 'native';
            debugLogger.implementation(
              'wake-lock',
              'Mobile/tablet Screen Wake Lock API active'
            );
          }
          return;
        } catch (err) {
          const errName = err instanceof Error ? err.name : '';
          const errMsg = err instanceof Error ? err.message : String(err);
          // Permissions-Policy or permanent security restriction in an iframe
          if (
            errName === 'SecurityError' ||
            /permissions policy|disallowed/i.test(errMsg)
          ) {
            wakeLockBlockedRef.current = true;
          }
        } finally {
          acquiringRef.current = false;
        }
      }

      // If native Wake Lock is unsupported or blocked, only use the silent inline video fallback
      // in explicit forceAwake modes (e.g. Car Mode) so a hidden <video> stream never competes
      // for Android/iOS media audio focus during regular mobile audio playback.
      if (!sentinelRef.current && fromUserGesture && forceAwake) {
        await startSilentVideoFallback(fromUserGesture);
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock(false);
      } else {
        void releaseWakeLock();
      }
    };

    const handleUserGesture = () => {
      void requestWakeLock(true);
    };

    void requestWakeLock(false);

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handleVisibilityOrFocus);
    window.addEventListener('pointerdown', handleUserGesture, { passive: true });
    window.addEventListener('touchstart', handleUserGesture, { passive: true });
    window.addEventListener('keydown', handleUserGesture, { passive: true });

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handleVisibilityOrFocus);
      window.removeEventListener('pointerdown', handleUserGesture);
      window.removeEventListener('touchstart', handleUserGesture);
      window.removeEventListener('keydown', handleUserGesture);
      void releaseWakeLock();
    };
  }, [shouldKeepAwake, forceAwake]);
}
