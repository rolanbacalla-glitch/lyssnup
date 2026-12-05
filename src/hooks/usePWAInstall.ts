import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type DesktopOSPlatform = 'windows' | 'macos';
export type BrowserEngineHint = 'edge' | 'chrome' | 'safari' | 'firefox' | 'other';

interface SharedPromptStore {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  listeners: Set<() => void>;
  initialized: boolean;
}

const sharedStore: SharedPromptStore = {
  deferredPrompt: null,
  isInstalled: false,
  listeners: new Set(),
  initialized: false,
};

function checkStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function notifyStoreListeners(): void {
  sharedStore.listeners.forEach((fn) => fn());
}

function ensureGlobalPwaListeners(): void {
  if (typeof window === 'undefined' || sharedStore.initialized) return;
  sharedStore.initialized = true;
  sharedStore.isInstalled = checkStandaloneMode();

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedStore.deferredPrompt = e as BeforeInstallPromptEvent;
    notifyStoreListeners();
  });

  window.addEventListener('appinstalled', () => {
    sharedStore.isInstalled = true;
    sharedStore.deferredPrompt = null;
    notifyStoreListeners();
  });
}

// Register immediately at module load so early beforeinstallprompt events are captured
ensureGlobalPwaListeners();

export function detectDesktopOS(): DesktopOSPlatform {
  if (typeof navigator === 'undefined') return 'macos';
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const platform = (nav.userAgentData?.platform || navigator.platform || '').toLowerCase();
  const ua = navigator.userAgent.toLowerCase();
  if (platform.includes('win') || ua.includes('windows')) return 'windows';
  if (platform.includes('mac') || ua.includes('macintosh') || ua.includes('mac os x')) {
    return 'macos';
  }
  return 'macos';
}

export function detectBrowserEngine(): BrowserEngineHint {
  if (typeof navigator === 'undefined') return 'chrome';
  const ua = navigator.userAgent;
  if (/Edg\//i.test(ua)) return 'edge';
  if (/Firefox\//i.test(ua)) return 'firefox';
  if (/Safari\//i.test(ua) && !/Chrome|Chromium|Edg|OPR/i.test(ua)) return 'safari';
  if (/Chrome|Chromium/i.test(ua)) return 'chrome';
  return 'other';
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => sharedStore.deferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => checkStandaloneMode() || sharedStore.isInstalled);
  const [isIOS, setIsIOS] = useState<boolean>(false);
  const [isEmbeddedFrame, setIsEmbeddedFrame] = useState<boolean>(false);
  const [swRegistered, setSwRegistered] = useState<boolean>(false);

  useEffect(() => {
    ensureGlobalPwaListeners();

    const syncFromStore = () => {
      setDeferredPrompt(sharedStore.deferredPrompt);
      setIsInstalled(checkStandaloneMode() || sharedStore.isInstalled);
    };

    sharedStore.listeners.add(syncFromStore);
    syncFromStore();

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));
    try {
      setIsEmbeddedFrame(window.self !== window.top);
    } catch {
      setIsEmbeddedFrame(true);
    }

    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker
        .getRegistration()
        .then((reg) => setSwRegistered(Boolean(reg)))
        .catch(() => setSwRegistered(false));
    }

    const mq = window.matchMedia('(display-mode: standalone)');
    const onMqChange = () => syncFromStore();
    mq.addEventListener?.('change', onMqChange);

    return () => {
      sharedStore.listeners.delete(syncFromStore);
      mq.removeEventListener?.('change', onMqChange);
    };
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEv = sharedStore.deferredPrompt;
    if (!promptEv) return 'unavailable';
    await promptEv.prompt();
    const { outcome } = await promptEv.userChoice;
    if (outcome === 'accepted') {
      sharedStore.isInstalled = true;
      sharedStore.deferredPrompt = null;
      notifyStoreListeners();
      return 'accepted';
    }
    return 'dismissed';
  }, []);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isEmbeddedFrame,
    swRegistered,
    detectedOS: detectDesktopOS(),
    browserEngine: detectBrowserEngine(),
    install,
  };
}
