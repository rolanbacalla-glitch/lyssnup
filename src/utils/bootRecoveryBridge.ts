export interface RevertNoticeInfo {
  fromReleaseId: string;
  toReleaseId: string;
  reason?: string;
  at?: string;
}

interface VerluneRecoveryGlobal {
  getReleaseId?: () => string;
  isStabilityConfirmed?: () => boolean;
  reportEarlyCrash?: (source: string, message: string, stack?: string) => Promise<boolean>;
  confirmHealthy?: () => Promise<RevertNoticeInfo | null>;
  applySafeModeReset?: () => void;
}

declare global {
  interface Window {
    __VERLUNE_APP_MOUNTED__?: boolean;
    __VERLUNE_RECOVERY__?: VerluneRecoveryGlobal;
  }
}

let earlyCrashObserved = false;

export function markEarlyBootCrashObserved(): void {
  earlyCrashObserved = true;
}

export function isBootStabilityConfirmed(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.__VERLUNE_RECOVERY__?.isStabilityConfirmed?.());
}

export function reportEarlyReactCrash(
  source: string,
  message: string,
  stack?: string
): Promise<boolean> {
  earlyCrashObserved = true;
  if (typeof window === 'undefined' || !window.__VERLUNE_RECOVERY__?.reportEarlyCrash) {
    return Promise.resolve(false);
  }
  return window.__VERLUNE_RECOVERY__.reportEarlyCrash(source, message, stack);
}

export async function confirmBootHealthyIfStable(): Promise<RevertNoticeInfo | null> {
  if (typeof window === 'undefined' || earlyCrashObserved) {
    return null;
  }
  if (!window.__VERLUNE_RECOVERY__?.confirmHealthy) {
    return null;
  }
  return window.__VERLUNE_RECOVERY__.confirmHealthy();
}

export function triggerSafeModeReset(): void {
  if (typeof window === 'undefined') return;
  if (window.__VERLUNE_RECOVERY__?.applySafeModeReset) {
    window.__VERLUNE_RECOVERY__.applySafeModeReset();
    return;
  }
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && (key.startsWith('lyssnup_') || key === 'verlune:chunk_reload_at')) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      window.localStorage.removeItem(key);
    }
    window.localStorage.removeItem('verlune_boot_guard_v1');
  } catch {
    // Ignore storage errors
  }
  window.location.reload();
}
