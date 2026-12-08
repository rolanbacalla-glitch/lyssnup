export interface LiveAudioBridgeFrame {
  rmsL: number;
  rmsR: number;
  peakDbfsL: number;
  peakDbfsR: number;
  sampleRate: number;
  freq: number[];
  wave: number[];
  updatedAt: number;
}

type BridgeStatusListener = (status: {
  extensionInstalled: boolean;
  captureActive: boolean;
  desktopWrapper: boolean;
}) => void;

const BRIDGE_SOURCE = 'verlune-audio-bridge';
const PAGE_SOURCE = 'verlune-player-page';

declare global {
  interface Window {
    __VERLUNE_DESKTOP__?: {
      isElectron?: boolean;
      silentLoopbackAvailable?: boolean;
      platform?: string;
    };
  }
}

class LiveAudioBridgeClient {
  private extensionInstalled = false;
  private captureActive = false;
  private latestFrame: LiveAudioBridgeFrame | null = null;
  private listeners = new Set<BridgeStatusListener>();
  private pendingStartResolver:
    | ((result: { ok: boolean; reason?: 'needs-gesture' | 'error'; message?: string }) => void)
    | null = null;
  private initialized = false;

  constructor() {
    this.init();
  }

  private init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    window.addEventListener('message', (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || data.source !== BRIDGE_SOURCE) return;

      const type = data.type;
      if (type === 'hello-ack') {
        if (!this.extensionInstalled) {
          this.extensionInstalled = true;
          this.emitStatus();
        }
        return;
      }

      if (type === 'status') {
        const nextInstalled = Boolean(data.installed ?? true);
        const nextActive = Boolean(data.active);
        const changed =
          nextInstalled !== this.extensionInstalled || nextActive !== this.captureActive;
        this.extensionInstalled = nextInstalled;
        this.captureActive = nextActive;
        if (!nextActive) {
          this.latestFrame = null;
        }
        if (nextActive && this.pendingStartResolver) {
          const resolve = this.pendingStartResolver;
          this.pendingStartResolver = null;
          resolve({ ok: true });
        }
        if (changed) {
          this.emitStatus();
        }
        return;
      }

      if (type === 'needs-gesture') {
        this.captureActive = false;
        this.latestFrame = null;
        if (this.pendingStartResolver) {
          const resolve = this.pendingStartResolver;
          this.pendingStartResolver = null;
          resolve({
            ok: false,
            reason: 'needs-gesture',
            message: typeof data.message === 'string' ? data.message : undefined,
          });
        }
        this.emitStatus();
        return;
      }

      if (type === 'error') {
        this.captureActive = false;
        this.latestFrame = null;
        if (this.pendingStartResolver) {
          const resolve = this.pendingStartResolver;
          this.pendingStartResolver = null;
          resolve({
            ok: false,
            reason: 'error',
            message: typeof data.message === 'string' ? data.message : 'Audio bridge capture error',
          });
        }
        this.emitStatus();
        return;
      }

      if (type === 'audio-frame') {
        const wasActive = this.captureActive;
        this.extensionInstalled = true;
        this.captureActive = true;
        this.latestFrame = {
          rmsL: Number(data.rmsL) || 0,
          rmsR: Number(data.rmsR) || 0,
          peakDbfsL: typeof data.peakDbfsL === 'number' ? data.peakDbfsL : -144,
          peakDbfsR: typeof data.peakDbfsR === 'number' ? data.peakDbfsR : -144,
          sampleRate: typeof data.sampleRate === 'number' ? data.sampleRate : 48000,
          freq: Array.isArray(data.freq) ? (data.freq as number[]) : [],
          wave: Array.isArray(data.wave) ? (data.wave as number[]) : [],
          updatedAt: performance.now(),
        };
        if (!wasActive) {
          this.emitStatus();
        }
      }
    });

    this.ping();
    window.setTimeout(() => {
      if (!this.extensionInstalled) {
        this.ping();
      }
    }, 800);
  }

  ping(): void {
    if (typeof window === 'undefined') return;
    window.postMessage({ source: PAGE_SOURCE, type: 'hello' }, window.location.origin);
  }

  isDesktopWrapper(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean(
      window.__VERLUNE_DESKTOP__?.isElectron &&
        window.__VERLUNE_DESKTOP__?.silentLoopbackAvailable
    );
  }

  isExtensionInstalled(): boolean {
    return this.extensionInstalled;
  }

  isBridgeCaptureActive(): boolean {
    return this.captureActive;
  }

  getLatestFrame(): LiveAudioBridgeFrame | null {
    if (!this.captureActive || !this.latestFrame) return null;
    if (performance.now() - this.latestFrame.updatedAt > 450) {
      return null;
    }
    return this.latestFrame;
  }

  subscribe(listener: BridgeStatusListener): () => void {
    this.listeners.add(listener);
    listener({
      extensionInstalled: this.extensionInstalled,
      captureActive: this.captureActive,
      desktopWrapper: this.isDesktopWrapper(),
    });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitStatus(): void {
    const snapshot = {
      extensionInstalled: this.extensionInstalled,
      captureActive: this.captureActive,
      desktopWrapper: this.isDesktopWrapper(),
    };
    this.listeners.forEach((listener) => listener(snapshot));
  }

  async requestStart(): Promise<{
    ok: boolean;
    reason?: 'needs-gesture' | 'error' | 'unavailable';
    message?: string;
  }> {
    if (typeof window === 'undefined' || !this.extensionInstalled) {
      return { ok: false, reason: 'unavailable' };
    }
    if (this.captureActive) {
      return { ok: true };
    }

    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        if (this.pendingStartResolver) {
          this.pendingStartResolver = null;
          resolve({ ok: false, reason: 'needs-gesture' });
        }
      }, 900);

      this.pendingStartResolver = (result) => {
        window.clearTimeout(timer);
        resolve(result);
      };

      window.postMessage({ source: PAGE_SOURCE, type: 'try-start' }, window.location.origin);
    });
  }

  requestStop(): void {
    const wasActive = this.captureActive;
    this.captureActive = false;
    this.latestFrame = null;
    if (typeof window !== 'undefined' && this.extensionInstalled) {
      window.postMessage({ source: PAGE_SOURCE, type: 'stop' }, window.location.origin);
    }
    if (wasActive) {
      this.emitStatus();
    }
  }
}

export const liveAudioBridge = new LiveAudioBridgeClient();
