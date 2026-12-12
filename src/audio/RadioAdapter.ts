import type HlsType from 'hls.js';
import { connectionStatusStore } from '../services/connectionStatusStore';
import { debugLogger, sanitizeUrlForLog } from '../services/debugLogger';
import type { Track } from '../types/media';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';

type FallbackStep = 'proxy' | 'hls-proxy' | 'hls-direct' | 'direct-cors' | 'direct-nocors';

function isNotAllowedError(err: unknown): boolean {
  return Boolean(
    err && typeof err === 'object' && (err as { name?: unknown }).name === 'NotAllowedError'
  );
}

interface NetworkInformationLike extends EventTarget {
  type?: string;
  effectiveType?: string;
  downlink?: number;
}

type NavigatorWithConnection = Navigator & {
  connection?: NetworkInformationLike;
  mozConnection?: NetworkInformationLike;
  webkitConnection?: NetworkInformationLike;
};

let cachedHlsModulePromise: Promise<typeof HlsType> | null = null;

function preloadHlsModule(): Promise<typeof HlsType> {
  if (!cachedHlsModulePromise) {
    cachedHlsModulePromise = import('hls.js')
      .then((mod) => mod.default)
      .catch((err) => {
        cachedHlsModulePromise = null;
        throw err;
      });
  }
  return cachedHlsModulePromise;
}

/**
 * Detects phones and tablets across all OSes — including iPadOS Safari
 * (which reports a Macintosh UA) and Android tablets in Desktop site mode.
 * On touch/mobile/tablet engines, routing live radio through
 * createMediaElementSource frequently produces silence on first play or
 * under MSE/HLS and gets suspended on iOS screen lock; playing natively via
 * HTMLAudioElement guarantees uninterrupted mobile playback.
 */
function isMobileOrTabletDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|KFAPWI|HarmonyOS/i.test(ua)) {
    return true;
  }
  if (typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(pointer: coarse)').matches) {
        return true;
      }
    } catch {
      // Ignore matchMedia errors
    }
  }
  return false;
}

/**
 * Detects iPhone / iPad / iPod Safari & WebKit engines where native HLS
 * (`application/vnd.apple.mpegurl`) survives lock-screen/pocket playback far
 * more reliably than JS MSE (`hls.js`).
 */
function isAppleTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1) return true;
  return false;
}

function getNetworkConnection(): NetworkInformationLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as NavigatorWithConnection;
  return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

function isHlsStreamUrl(rawUrl: string): boolean {
  const pathOnly = rawUrl.split('?')[0].split('#')[0].toLowerCase();
  return pathOnly.endsWith('.m3u8');
}

function appendCacheBuster(url: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}_rt=${Date.now()}`;
}

function decodeBrowserId3Sample(bytes: Uint8Array): { title?: string; artist?: string } | null {
  if (bytes.length < 10) return null;
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null; // "ID3"
  const majorVersion = bytes[3];
  if (majorVersion < 2 || majorVersion > 4) return null;

  const tagSize =
    ((bytes[6] & 0x7f) << 21) |
    ((bytes[7] & 0x7f) << 14) |
    ((bytes[8] & 0x7f) << 7) |
    (bytes[9] & 0x7f);

  const end = Math.min(bytes.length, 10 + tagSize);
  let pos = 10;
  let title: string | undefined;
  let artist: string | undefined;

  const decodeText = (slice: Uint8Array): string => {
    if (slice.length === 0) return '';
    const enc = slice[0];
    const body = slice.subarray(1);
    try {
      if (enc === 0) return new TextDecoder('iso-8859-1').decode(body).replace(/\0/g, '').trim();
      if (enc === 1 || enc === 2) {
        return new TextDecoder(enc === 1 ? 'utf-16' : 'utf-16be')
          .decode(body)
          .replace(/^\ufeff|\0/g, '')
          .trim();
      }
      return new TextDecoder('utf-8').decode(body).replace(/\0/g, '').trim();
    } catch {
      return '';
    }
  };

  while (pos + 10 <= end) {
    const id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const size =
      majorVersion === 4
        ? ((bytes[pos + 4] & 0x7f) << 21) |
          ((bytes[pos + 5] & 0x7f) << 14) |
          ((bytes[pos + 6] & 0x7f) << 7) |
          (bytes[pos + 7] & 0x7f)
        : (bytes[pos + 4] << 24) |
          (bytes[pos + 5] << 16) |
          (bytes[pos + 6] << 8) |
          bytes[pos + 7];
    if (size <= 0 || pos + 10 + size > end) break;
    const payload = bytes.subarray(pos + 10, pos + 10 + size);
    if (id === 'TIT2') title = decodeText(payload) || title;
    else if (id === 'TPE1') artist = decodeText(payload) || artist;
    pos += 10 + size;
  }

  return title || artist ? { title, artist } : null;
}

export class RadioAdapter implements PlaybackAdapter {
  readonly id = 'radio' as const;
  readonly label = 'Live Radio Stream';

  private audioEl: HTMLAudioElement | null = null;
  private activeElementSeq = 0;
  private hlsInstance: HlsType | null = null;
  private audioCtx: AudioContext | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private mediaSourceElement: HTMLAudioElement | null = null;
  private gainNode: GainNode | null = null;
  private analyserNode: AnalyserNode | null = null;

  private currentTrack: Track | null = null;
  private callbacks: PlaybackCallbacks | null = null;
  private onGraphChange: (() => void) | null = null;
  private volume = 0.8;
  private muted = false;
  private lastInternalVolumeWriteAt = 0;
  private currentSinkId = '';

  private corsRestricted = true;
  private webAudioDisabled = false;
  private silenceWatchdogTimer: number | null = null;
  private fallbackStep: FallbackStep = 'direct-cors';
  private triedStepsForCandidate = new Set<FallbackStep>();
  private candidateUrls: string[] = [];
  private candidateIndex = 0;
  private loadSequence = 0;
  private proxyUnavailable = false;
  private activeFallbackSeq = -1;
  private activeFallbackPromise: Promise<void> | null = null;

  // Mobile network-handoff & walking dropout resilience state
  private userWantsPlaying = false;
  private hasStartedPlaybackInSeq = false;
  private isSoftReconnecting = false;
  private reconnectAttempt = 0;
  private hlsNetworkRetryCount = 0;
  private hlsMediaRecoverCount = 0;
  private reconnectTimer: number | null = null;
  private waitingTimer: number | null = null;
  private stallTimer: number | null = null;
  private stableResetTimer: number | null = null;
  private progressWatchdogInterval: number | null = null;
  private lastObservedAudioTime = -1;
  private stuckCheckCount = 0;
  private startupStuckCheckCount = 0;
  private networkListenersBound = false;
  // Single persistent DOM-attached <audio> element reused on mobile/tablet so the
  // user-gesture playback blessing survives async proxy probes, HLS loads, and reconnects.
  private persistentMobileEl: HTMLAudioElement | null = null;
  private persistentMobileElBound = false;

  private formatStepLabel(step: FallbackStep = this.fallbackStep): string {
    switch (step) {
      case 'hls-direct':
        return 'HLS Direct';
      case 'hls-proxy':
        return 'HLS Relay';
      case 'proxy':
        return 'Stream Relay';
      case 'direct-cors':
      case 'direct-nocors':
      default:
        return 'Direct Stream';
    }
  }

  private getStationLabel(): string {
    return this.currentTrack?.radioStation?.name || this.currentTrack?.title || 'Live Radio';
  }

  private readonly handleOnlineEvent = () => {
    if (!this.userWantsPlaying || !this.currentTrack) return;
    debugLogger.implementation(
      'RadioAdapter',
      `Network online detected — checking live stream for "${this.currentTrack.title}"`
    );
    this.reconnectAttempt = 0;
    this.hlsNetworkRetryCount = 0;
    this.clearReconnectTimer();

    const seq = this.loadSequence;
    if (this.hlsInstance) {
      try {
        this.hlsInstance.stopLoad();
        this.hlsInstance.startLoad(-1);
        if (this.audioEl?.paused) {
          this.syncNativeVolume(this.audioEl);
          void this.audioEl.play().catch(() => {
            this.scheduleSoftReconnect(seq, 'online-hls-resume-failed');
          });
        }
        return;
      } catch {
        // Fall through to full soft reconnect
      }
    }

    if (!this.audioEl || this.audioEl.paused || this.audioEl.error || this.audioEl.readyState < 3) {
      void this.performSoftReconnect(seq, 'network-online');
    }
  };

  private readonly handleNetworkConnectionChange = () => {
    if (!this.userWantsPlaying || !this.currentTrack) return;
    const seq = this.loadSequence;
    // Give Wi-Fi <-> 4G/5G handoff 1.5s to settle, then verify stream health
    window.setTimeout(() => {
      if (this.loadSequence !== seq || !this.userWantsPlaying) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const el = this.audioEl;
      if (!el || el.error || el.readyState < 3 || el.paused) {
        if (this.hlsInstance) {
          try {
            this.hlsInstance.stopLoad();
            this.hlsInstance.startLoad(-1);
            if (el && el.paused) {
              this.syncNativeVolume(el);
              void el.play().catch(() => {
                this.scheduleSoftReconnect(seq, 'connection-change-hls');
              });
            }
            return;
          } catch {
            // Fall through
          }
        }
        void this.performSoftReconnect(seq, 'connection-handoff');
      }
    }, 1500);
  };

  private readonly handleVisibilityChange = () => {
    if (document.visibilityState !== 'visible') return;
    if (!this.userWantsPlaying || !this.currentTrack) return;
    const seq = this.loadSequence;
    const el = this.audioEl;
    if (!el) {
      void this.performSoftReconnect(seq, 'visibility-restore');
      return;
    }
    if (!this.corsRestricted && this.audioCtx?.state === 'suspended') {
      void this.audioCtx.resume().catch(() => undefined);
    }
    if (el.paused || el.error || el.readyState < 2) {
      this.syncNativeVolume(el);
      void el.play().catch(() => {
        if (this.loadSequence === seq && this.userWantsPlaying) {
          void this.performSoftReconnect(seq, 'visibility-resume-failed');
        }
      });
    }
  };

  private bindNetworkListeners(): void {
    if (this.networkListenersBound || typeof window === 'undefined') return;
    this.networkListenersBound = true;
    window.addEventListener('online', this.handleOnlineEvent);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    const conn = getNetworkConnection();
    conn?.addEventListener?.('change', this.handleNetworkConnectionChange);
  }

  private unbindNetworkListeners(): void {
    if (!this.networkListenersBound || typeof window === 'undefined') return;
    this.networkListenersBound = false;
    window.removeEventListener('online', this.handleOnlineEvent);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    const conn = getNetworkConnection();
    conn?.removeEventListener?.('change', this.handleNetworkConnectionChange);
  }

  private clearRecoveryTimers(): void {
    this.clearReconnectTimer();
    if (this.waitingTimer !== null) {
      window.clearTimeout(this.waitingTimer);
      this.waitingTimer = null;
    }
    if (this.stallTimer !== null) {
      window.clearTimeout(this.stallTimer);
      this.stallTimer = null;
    }
    if (this.stableResetTimer !== null) {
      window.clearTimeout(this.stableResetTimer);
      this.stableResetTimer = null;
    }
    this.stopProgressWatchdog();
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private startProgressWatchdog(expectedSeq: number): void {
    this.stopProgressWatchdog();
    this.lastObservedAudioTime = this.audioEl?.currentTime ?? -1;
    this.stuckCheckCount = 0;
    this.startupStuckCheckCount = 0;

    // Poll every 3.5s to detect both silent startup stalls (readyState < 3, currentTime stuck at 0)
    // and mid-stream silent half-open TCP sockets after mobile IP changes.
    this.progressWatchdogInterval = window.setInterval(() => {
      if (
        this.loadSequence !== expectedSeq ||
        !this.userWantsPlaying ||
        !this.currentTrack ||
        this.isSoftReconnecting
      ) {
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        connectionStatusStore.reportSource('radio', {
          phase: 'lost-connection',
          detail: `Offline while listening to ${this.getStationLabel()} — waiting for network.`,
          action: { kind: 'retry', label: 'Retry' },
        });
        return;
      }
      const el = this.audioEl;
      if (!el || el.paused) return;

      const t = el.currentTime;
      if (!this.hasStartedPlaybackInSeq) {
        if (Number.isFinite(t) && t > 0.15 && el.readyState >= 3) {
          this.hasStartedPlaybackInSeq = true;
          this.startupStuckCheckCount = 0;
          this.lastObservedAudioTime = t;
          connectionStatusStore.reportSource('radio', {
            phase: 'connected',
            detail: `Streaming ${this.getStationLabel()} (${this.formatStepLabel()})`,
          });
          return;
        }
        this.startupStuckCheckCount += 1;
        // ~7s with zero decoded audio frames after play() -> automatically advance relay instead of silent UI
        if (this.startupStuckCheckCount >= 2) {
          this.startupStuckCheckCount = 0;
          debugLogger.warn(
            'playback',
            'RadioAdapter',
            `Live radio stream produced no audio after start for "${this.getStationLabel()}" — switching relay`,
            { step: this.fallbackStep, readyState: el.readyState, currentTime: t }
          );
          connectionStatusStore.reportSource('radio', {
            phase: 'retrying',
            attempt: Math.max(1, this.reconnectAttempt + 1),
            maxAttempts: 10,
            detail: `No audio received from ${this.formatStepLabel()} — trying alternate relay…`,
          });
          void this.triggerFallback(expectedSeq, el);
        }
        return;
      }

      if (
        Number.isFinite(t) &&
        this.lastObservedAudioTime >= 0 &&
        Math.abs(t - this.lastObservedAudioTime) < 0.05
      ) {
        this.stuckCheckCount += 1;
        // 2 consecutive checks (~7s frozen) indicates a silent half-open socket
        if (this.stuckCheckCount >= 2) {
          this.stuckCheckCount = 0;
          debugLogger.warn(
            'playback',
            'RadioAdapter',
            `Detected frozen live radio socket for "${this.currentTrack.title}" — reconnecting`,
            { step: this.fallbackStep, readyState: el.readyState }
          );
          connectionStatusStore.reportSource('radio', {
            phase: 'retrying',
            attempt: Math.max(1, this.reconnectAttempt + 1),
            maxAttempts: 10,
            detail: `Stream stalled for ${this.getStationLabel()} — reconnecting…`,
          });
          if (this.hlsInstance) {
            try {
              const livePos = this.hlsInstance.liveSyncPosition;
              if (typeof livePos === 'number' && Number.isFinite(livePos) && livePos > 0) {
                el.currentTime = livePos;
              }
              this.hlsInstance.stopLoad();
              this.hlsInstance.startLoad(-1);
              void el.play().catch(() => {
                this.scheduleSoftReconnect(expectedSeq, 'watchdog-hls-restart');
              });
              return;
            } catch {
              // Fall through to full soft reconnect
            }
          }
          void this.performSoftReconnect(expectedSeq, 'frozen-socket-watchdog');
        }
      } else {
        this.lastObservedAudioTime = t;
        this.stuckCheckCount = 0;
      }
    }, 3500);
  }

  private stopProgressWatchdog(): void {
    if (this.progressWatchdogInterval !== null) {
      window.clearInterval(this.progressWatchdogInterval);
      this.progressWatchdogInterval = null;
    }
    this.lastObservedAudioTime = -1;
    this.stuckCheckCount = 0;
    this.startupStuckCheckCount = 0;
  }

  private scheduleSoftReconnect(expectedSeq: number, reason: string): void {
    if (this.loadSequence !== expectedSeq || !this.userWantsPlaying || !this.currentTrack) {
      return;
    }
    // If browser knows it's offline, wait cleanly for 'online' event without burning attempts
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      debugLogger.warn(
        'playback',
        'RadioAdapter',
        `Offline during "${this.currentTrack.title}" (${reason}) — awaiting network return`
      );
      connectionStatusStore.reportSource('radio', {
        phase: 'lost-connection',
        detail: `Offline during ${this.getStationLabel()} — waiting for network to return.`,
        action: { kind: 'retry', label: 'Retry' },
      });
      return;
    }
    if (this.reconnectTimer !== null) return;

    const backoffMs = Math.min(12000, Math.round(1500 * Math.pow(1.65, Math.min(this.reconnectAttempt, 6))));
    this.reconnectAttempt += 1;

    connectionStatusStore.reportSource('radio', {
      phase: 'retrying',
      attempt: this.reconnectAttempt,
      maxAttempts: 10,
      detail: `Reconnecting to ${this.getStationLabel()} (attempt ${this.reconnectAttempt}/10)…`,
      action: { kind: 'retry', label: 'Retry now' },
    });

    debugLogger.warn(
      'playback',
      'RadioAdapter',
      `Scheduling live radio reconnect #${this.reconnectAttempt} in ${backoffMs}ms (${reason})`,
      { station: this.currentTrack.title, step: this.fallbackStep }
    );

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.loadSequence !== expectedSeq || !this.userWantsPlaying) return;
      void this.performSoftReconnect(expectedSeq, reason);
    }, backoffMs);
  }

  private async performSoftReconnect(expectedSeq: number, reason: string): Promise<void> {
    if (
      this.loadSequence !== expectedSeq ||
      !this.userWantsPlaying ||
      !this.currentTrack ||
      this.isSoftReconnecting
    ) {
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      connectionStatusStore.reportSource('radio', {
        phase: 'lost-connection',
        detail: `Offline during ${this.getStationLabel()} — waiting for network.`,
        action: { kind: 'retry', label: 'Retry' },
      });
      return;
    }

    this.isSoftReconnecting = true;
    connectionStatusStore.reportSource('radio', {
      phase: 'retrying',
      attempt: Math.max(1, this.reconnectAttempt),
      maxAttempts: 10,
      detail: `Reconnecting to ${this.getStationLabel()} via ${this.formatStepLabel()}…`,
      action: { kind: 'retry', label: 'Retry now' },
    });

    const rawUrl = this.getActiveCandidateUrl();
    const step = this.fallbackStep;

    try {
      if (step === 'hls-proxy' || step === 'hls-direct' || (rawUrl && isHlsStreamUrl(rawUrl))) {
        await this.startHlsPlayback(
          rawUrl,
          expectedSeq,
          true,
          step === 'hls-direct' ? 'hls-direct' : 'hls-proxy'
        );
        return;
      }

      const wantCors =
        !isMobileOrTabletDevice() &&
        !this.webAudioDisabled &&
        (step === 'proxy' || step === 'direct-cors');
      const el = this.ensureAudioElement(wantCors, expectedSeq);
      const baseSrc = this.getTargetSrc(step, rawUrl);
      // Cache-bust proxy URLs cleanly; direct streams reconnect fresh
      el.src = step === 'proxy' ? appendCacheBuster(baseSrc) : baseSrc;
      this.syncNativeVolume(el);
      await el.play();
      if (this.loadSequence !== expectedSeq || this.audioEl !== el || !this.userWantsPlaying) {
        this.pauseIfAbandoned(el);
        return;
      }
      if (wantCors && step === 'proxy') {
        this.attachDesktopWebAudioAfterPlay(el, expectedSeq);
      }
    } catch (err) {
      if (this.loadSequence !== expectedSeq || !this.userWantsPlaying) return;
      if (isNotAllowedError(err)) {
        this.userWantsPlaying = false;
        this.callbacks?.onPlayStateChange?.(false);
        connectionStatusStore.reportSource('radio', {
          phase: 'audio-blocked',
          detail: 'Mobile browser paused audio output — tap to resume sound.',
          action: { kind: 'unlock-audio', label: 'Tap to Enable Sound' },
        });
        return;
      }
      // Keep retrying smoothly across walking dead zones instead of giving up permanently
      if (this.reconnectAttempt < 10) {
        this.scheduleSoftReconnect(expectedSeq, `${reason}-retry`);
      } else {
        void this.triggerFallback(expectedSeq);
      }
    } finally {
      this.isSoftReconnecting = false;
    }
  }

  async setOutputSinkId(sinkId: string): Promise<boolean> {
    this.currentSinkId = sinkId;
    let applied = false;

    if (this.audioCtx && 'setSinkId' in this.audioCtx) {
      try {
        await (
          this.audioCtx as AudioContext & { setSinkId: (id: string) => Promise<void> }
        ).setSinkId(sinkId);
        applied = true;
      } catch {
        // Ignore
      }
    }

    if (this.audioEl && 'setSinkId' in this.audioEl) {
      try {
        await (
          this.audioEl as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> }
        ).setSinkId(sinkId);
        applied = true;
      } catch {
        // Ignore
      }
    }

    return applied;
  }

  setGraphChangeListener(listener: (() => void) | null): void {
    this.onGraphChange = listener;
  }

  prepareForUserGesture(): void {
    if (isMobileOrTabletDevice()) {
      // On mobile/tablet, bless ONE persistent DOM-attached <audio> element synchronously
      // inside the user tap via el.load() (official WebKit/Blink pattern) without writing
      // a racing silent WAV src. Reusing this exact element across all async fallbacks,
      // HLS module imports, and soft reconnects preserves mobile audio output unlock!
      const el = this.ensurePersistentMobileElement();
      this.lastInternalVolumeWriteAt = performance.now();
      el.muted = this.muted;
      el.volume = this.muted ? 0 : this.volume;
      if (el.paused && !el.currentSrc && !el.src) {
        try {
          el.load();
        } catch {
          // Ignore load error on empty element
        }
      }
      if (!isAppleTouchDevice()) {
        const primaryUrl = this.getActiveCandidateUrl();
        if (
          this.fallbackStep === 'hls-direct' ||
          this.fallbackStep === 'hls-proxy' ||
          (primaryUrl && isHlsStreamUrl(primaryUrl))
        ) {
          void preloadHlsModule().catch(() => undefined);
        }
      }
      return;
    }
    if (this.webAudioDisabled) {
      return;
    }
    try {
      if (this.audioCtx && this.audioCtx.state === 'closed') {
        this.audioCtx = null;
        this.gainNode = null;
        this.analyserNode = null;
        this.mediaSource = null;
        this.mediaSourceElement = null;
      }
      if (!this.audioCtx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.audioCtx = new AudioCtx();
        if (this.currentSinkId && 'setSinkId' in this.audioCtx) {
          void (
            this.audioCtx as AudioContext & { setSinkId: (id: string) => Promise<void> }
          )
            .setSinkId(this.currentSinkId)
            .catch(() => undefined);
        }
      }
      if (!this.gainNode || !this.analyserNode) {
        this.analyserNode = this.audioCtx.createAnalyser();
        this.analyserNode.fftSize = 2048;
        this.analyserNode.smoothingTimeConstant = 0.32;
        this.analyserNode.minDecibels = -88;
        this.analyserNode.maxDecibels = -16;

        this.gainNode = this.audioCtx.createGain();
        this.gainNode.gain.value = this.muted ? 0 : this.volume;
        this.analyserNode.connect(this.gainNode);
        this.gainNode.connect(this.audioCtx.destination);
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }
    } catch {
      // Ignore if AudioContext creation is deferred
    }
  }

  private clearSilenceWatchdog(): void {
    if (this.silenceWatchdogTimer !== null) {
      window.clearTimeout(this.silenceWatchdogTimer);
      this.silenceWatchdogTimer = null;
    }
  }

  private getActiveCandidateUrl(): string {
    return this.candidateUrls[this.candidateIndex] || this.currentTrack?.streamUrl || '';
  }

  private getInitialStepForUrl(rawUrl: string, isMobile: boolean): FallbackStep {
    const isHttps = rawUrl.startsWith('https://');
    if (rawUrl && isHlsStreamUrl(rawUrl)) {
      return isHttps ? 'hls-direct' : 'hls-proxy';
    }
    if (isHttps) {
      // Prefer direct browser HTTPS playback on both desktop (CORS-enabled first for Web Audio EQ)
      // and mobile (zero proxy hops), reserving /api/radio-stream for http:// mixed-content or fallback.
      return isMobile ? 'direct-nocors' : 'direct-cors';
    }
    return 'proxy';
  }

  private getTargetSrc(step: FallbackStep, rawUrl = this.getActiveCandidateUrl()): string {
    if (!rawUrl) return '';
    if (step === 'hls-proxy') {
      return `/api/hls-proxy?url=${encodeURIComponent(rawUrl)}`;
    }
    if (step === 'hls-direct') {
      return rawUrl;
    }
    if (step === 'proxy' && (rawUrl.startsWith('https://') || rawUrl.startsWith('http://'))) {
      return `/api/radio-stream?url=${encodeURIComponent(rawUrl)}`;
    }
    return rawUrl;
  }

  private teardownHls(): void {
    if (this.hlsInstance) {
      try {
        this.hlsInstance.destroy();
      } catch {
        // Ignore
      }
      this.hlsInstance = null;
    }
  }

  private teardownActiveElement(destroyPersistentMobile = false): void {
    this.clearSilenceWatchdog();
    this.teardownHls();

    if (this.audioEl) {
      const prevEl = this.audioEl;
      this.audioEl = null;
      const isPersistentMobile = prevEl === this.persistentMobileEl;
      prevEl.pause();
      if (!isPersistentMobile || destroyPersistentMobile) {
        prevEl.removeAttribute('src');
        prevEl.load();
      } else {
        // Keep the blessed mobile element alive; only clear its previous source cleanly
        const hasSrc =
          typeof prevEl.hasAttribute === 'function'
            ? prevEl.hasAttribute('src')
            : Boolean(prevEl.src);
        if (hasSrc) {
          prevEl.removeAttribute('src');
        }
      }
    }

    if (destroyPersistentMobile && this.persistentMobileEl) {
      try {
        this.persistentMobileEl.pause();
        this.persistentMobileEl.removeAttribute('src');
        if (typeof this.persistentMobileEl.remove === 'function') {
          this.persistentMobileEl.remove();
        }
      } catch {
        // Ignore DOM cleanup errors
      }
      this.persistentMobileEl = null;
      this.persistentMobileElBound = false;
    }

    if (this.mediaSource) {
      try {
        this.mediaSource.disconnect();
      } catch {
        // Ignore
      }
      this.mediaSource = null;
      this.mediaSourceElement = null;
    }

    this.corsRestricted = true;
  }

  private pauseIfAbandoned(el: HTMLAudioElement): void {
    // Only pause `el` if it is no longer the active element, or if playback is no longer wanted.
    // Never pause the shared persistent mobile <audio> element when a newer station now owns it!
    if (this.audioEl !== el || !this.userWantsPlaying) {
      el.pause();
    }
  }

  private syncNativeVolume(el: HTMLAudioElement): void {
    const effective = this.muted ? 0 : this.volume;
    this.lastInternalVolumeWriteAt = performance.now();
    el.muted = this.corsRestricted ? this.muted : false;
    el.volume = this.corsRestricted ? effective : 1;
    if (!this.corsRestricted && this.gainNode && this.audioCtx) {
      this.gainNode.gain.cancelScheduledValues(this.audioCtx.currentTime);
      this.gainNode.gain.value = effective;
    }
  }

  private bindElementListeners(el: HTMLAudioElement): void {
    el.addEventListener('play', () => {
      if (this.audioEl !== el || this.loadSequence !== this.activeElementSeq) return;
      if (!this.corsRestricted && this.audioCtx?.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }
      this.syncNativeVolume(el);
      if (el.readyState >= 3 || this.hasStartedPlaybackInSeq) {
        this.callbacks?.onPlayStateChange?.(true);
        connectionStatusStore.reportSource('radio', {
          phase: 'connected',
          detail: `Streaming ${this.getStationLabel()} (${this.formatStepLabel()})`,
        });
      } else {
        connectionStatusStore.reportSource('radio', {
          phase: 'connecting',
          detail: `Connecting to ${this.getStationLabel()} (${this.formatStepLabel()})…`,
        });
      }
    });

    el.addEventListener('pause', () => {
      if (this.audioEl !== el || this.loadSequence !== this.activeElementSeq) return;
      // Do not flip UI to paused during transparent mobile network soft-reconnects
      if (this.isSoftReconnecting) return;
      this.callbacks?.onPlayStateChange?.(false);
    });

    el.addEventListener('playing', () => {
      if (this.audioEl !== el || this.loadSequence !== this.activeElementSeq) return;
      const playingSeq = this.activeElementSeq;
      this.hasStartedPlaybackInSeq = true;
      this.stuckCheckCount = 0;
      this.startupStuckCheckCount = 0;
      this.lastObservedAudioTime = el.currentTime;
      if (this.waitingTimer !== null) {
        window.clearTimeout(this.waitingTimer);
        this.waitingTimer = null;
      }
      if (this.stallTimer !== null) {
        window.clearTimeout(this.stallTimer);
        this.stallTimer = null;
      }
      // Reset backoff counters once playback has been stable for 10s
      if (this.stableResetTimer !== null) {
        window.clearTimeout(this.stableResetTimer);
      }
      this.stableResetTimer = window.setTimeout(() => {
        if (this.audioEl === el && this.loadSequence === playingSeq && !el.paused) {
          this.reconnectAttempt = 0;
          this.hlsNetworkRetryCount = 0;
          this.hlsMediaRecoverCount = 0;
        }
      }, 10000);

      this.syncNativeVolume(el);
      this.callbacks?.onPlayStateChange?.(true);
      this.callbacks?.onTimeUpdate(0);
      connectionStatusStore.reportSource('radio', {
        phase: 'connected',
        detail: `Streaming ${this.getStationLabel()} (${this.formatStepLabel()})`,
      });
    });

    el.addEventListener('volumechange', () => {
      if (this.audioEl !== el || this.loadSequence !== this.activeElementSeq) return;
      if (performance.now() - this.lastInternalVolumeWriteAt < 450) return;
      if (!this.userWantsPlaying) return;
      const nextVol = Number.isFinite(el.volume) ? Math.max(0, Math.min(1, el.volume)) : this.volume;
      const nextMuted = Boolean(el.muted) || (this.corsRestricted && nextVol === 0);
      if (
        nextMuted !== this.muted ||
        (this.corsRestricted && Math.abs(nextVol - this.volume) > 0.015)
      ) {
        this.volume = this.corsRestricted ? nextVol : this.volume;
        this.muted = nextMuted;
        this.callbacks?.onVolumeChange?.(this.volume, this.muted);
      }
    });

    el.addEventListener('error', () => {
      if (this.audioEl !== el || this.loadSequence !== this.activeElementSeq) {
        return;
      }
      // Ignore empty-src reset errors during persistent element reuse
      if (!el.getAttribute('src') && !this.hlsInstance) {
        return;
      }
      const errSeq = this.activeElementSeq;
      // If stream had already been playing and dropped mid-walk (network blip/proxy timeout),
      // soft-reconnect first instead of exhausting all fallbacks while offline.
      if (this.hasStartedPlaybackInSeq && this.userWantsPlaying) {
        this.scheduleSoftReconnect(errSeq, 'audio-error');
        return;
      }
      void this.triggerFallback(errSeq, el);
    });

    // Live radio streams should never "end"; an ended event happens when a server proxy
    // (such as Cloud Run's 300s timeout) or carrier NAT closes the TCP connection cleanly.
    el.addEventListener('ended', () => {
      if (this.audioEl !== el || this.loadSequence !== this.activeElementSeq || !this.userWantsPlaying) {
        return;
      }
      this.scheduleSoftReconnect(this.activeElementSeq, 'stream-ended');
    });

    el.addEventListener('waiting', () => {
      if (this.audioEl !== el || this.loadSequence !== this.activeElementSeq || !this.userWantsPlaying) {
        return;
      }
      connectionStatusStore.reportSource('radio', {
        phase: 'buffering',
        detail: `Buffering ${this.getStationLabel()}…`,
      });
      const waitSeq = this.activeElementSeq;
      if (this.waitingTimer !== null) {
        window.clearTimeout(this.waitingTimer);
      }
      this.waitingTimer = window.setTimeout(() => {
        this.waitingTimer = null;
        if (
          this.audioEl !== el ||
          this.loadSequence !== waitSeq ||
          !this.userWantsPlaying ||
          el.paused ||
          el.readyState >= 3
        ) {
          return;
        }
        if (this.hlsInstance) {
          try {
            const livePos = this.hlsInstance.liveSyncPosition;
            if (typeof livePos === 'number' && Number.isFinite(livePos) && livePos > 0) {
              el.currentTime = livePos;
            }
            this.hlsInstance.startLoad(-1);
            void el.play().catch(() => {
              this.scheduleSoftReconnect(waitSeq, 'hls-waiting-timeout');
            });
            return;
          } catch {
            // Fall through to soft reconnect
          }
        }
        this.scheduleSoftReconnect(waitSeq, 'audio-waiting-timeout');
      }, 5500);
    });

    el.addEventListener('stalled', () => {
      if (this.audioEl !== el || this.loadSequence !== this.activeElementSeq) return;
      if (this.userWantsPlaying) {
        connectionStatusStore.reportSource('radio', {
          phase: 'buffering',
          detail: `Stream stalled for ${this.getStationLabel()} — recovering…`,
        });
      }
      const stallSeq = this.activeElementSeq;
      if (this.stallTimer !== null) {
        window.clearTimeout(this.stallTimer);
      }
      this.stallTimer = window.setTimeout(() => {
        this.stallTimer = null;
        if (
          this.audioEl === el &&
          this.loadSequence === stallSeq &&
          !el.paused &&
          el.readyState < 3
        ) {
          if (this.hasStartedPlaybackInSeq && this.userWantsPlaying) {
            this.scheduleSoftReconnect(stallSeq, 'audio-stalled');
          } else {
            void this.triggerFallback(stallSeq, el);
          }
        }
      }, 5000);
    });
  }

  private ensurePersistentMobileElement(): HTMLAudioElement {
    if (!this.persistentMobileEl) {
      const el =
        typeof document !== 'undefined' && typeof document.createElement === 'function'
          ? document.createElement('audio')
          : new Audio();
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      el.setAttribute('x-webkit-airplay', 'allow');
      el.setAttribute('aria-hidden', 'true');
      el.preload = 'none';
      if (el.style) {
        el.style.display = 'none';
      }
      if (typeof document !== 'undefined' && document.body && !el.isConnected) {
        document.body.appendChild(el);
      }
      this.persistentMobileEl = el;
    }
    if (!this.persistentMobileElBound) {
      this.persistentMobileElBound = true;
      this.bindElementListeners(this.persistentMobileEl);
    }
    return this.persistentMobileEl;
  }

  private ensureAudioElement(useCors: boolean, expectedSeq: number): HTMLAudioElement {
    this.teardownActiveElement(false);
    this.activeElementSeq = expectedSeq;

    if (isMobileOrTabletDevice()) {
      const el = this.ensurePersistentMobileElement();
      el.removeAttribute('crossorigin');
      el.preload = 'none';
      this.corsRestricted = true;
      this.lastInternalVolumeWriteAt = performance.now();
      el.muted = this.muted;
      el.volume = this.muted ? 0 : this.volume;
      if (this.currentSinkId && 'setSinkId' in el) {
        void (el as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> })
          .setSinkId(this.currentSinkId)
          .catch(() => undefined);
      }
      this.audioEl = el;
      return el;
    }

    const el = new Audio();
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');
    if (useCors) {
      el.crossOrigin = 'anonymous';
    }
    el.preload = 'none';
    this.corsRestricted = true;
    this.lastInternalVolumeWriteAt = performance.now();
    el.muted = this.muted;
    // Always start with target user volume directly on the element; only raise to 1.0
    // if/when Web Audio createMediaElementSource actually attaches later.
    el.volume = this.muted ? 0 : this.volume;
    if (this.currentSinkId && 'setSinkId' in el) {
      void (el as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> })
        .setSinkId(this.currentSinkId)
        .catch(() => undefined);
    }

    this.bindElementListeners(el);
    this.audioEl = el;
    return el;
  }

  private triggerFallback(expectedSeq: number, failedEl?: HTMLAudioElement): Promise<void> {
    if (this.loadSequence !== expectedSeq || !this.currentTrack) {
      return Promise.resolve();
    }
    if (this.activeFallbackPromise && this.activeFallbackSeq === expectedSeq) {
      return this.activeFallbackPromise;
    }
    if (failedEl && this.audioEl !== failedEl) {
      return Promise.resolve();
    }

    this.activeFallbackSeq = expectedSeq;
    const run = this.advanceFallbackAndPlay(expectedSeq).finally(() => {
      if (this.activeFallbackPromise === run) {
        this.activeFallbackPromise = null;
        this.activeFallbackSeq = -1;
      }
    });
    this.activeFallbackPromise = run;
    return run;
  }

  private async detectIfProxyReturnedHls(rawUrl: string): Promise<string | null> {
    if (this.proxyUnavailable) {
      return null;
    }
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 3000);
      const res = await fetch(this.getTargetSrc('proxy', rawUrl), {
        method: 'GET',
        signal: controller.signal,
      });
      window.clearTimeout(timeout);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404 || ct.includes('text/html')) {
        this.proxyUnavailable = true;
        void res.body?.cancel?.().catch(() => undefined);
        return null;
      }
      if (res.status === 415 || res.headers.get('X-Stream-Is-HLS') === 'true') {
        const resolved = res.headers.get('X-Resolved-Url') || rawUrl;
        void res.body?.cancel?.().catch(() => undefined);
        return resolved;
      }
      void res.body?.cancel?.().catch(() => undefined);
    } catch {
      // Ignore probe error
    }
    return null;
  }

  private async startHlsPlayback(
    rawHlsUrl: string,
    expectedSeq: number,
    autoPlay: boolean,
    step: 'hls-proxy' | 'hls-direct' = 'hls-proxy'
  ): Promise<void> {
    if (this.loadSequence !== expectedSeq) {
      return;
    }

    const preferNativeAppleHls = isAppleTouchDevice();
    const Hls = preferNativeAppleHls ? null : await preloadHlsModule();
    if (this.loadSequence !== expectedSeq) {
      return;
    }

    return new Promise((resolve, reject) => {
      if (this.loadSequence !== expectedSeq) {
        resolve();
        return;
      }

      this.fallbackStep = step;
      // Never route HLS/MSE through createMediaElementSource: Chromium & WebKit have
      // well-known MSE + MediaElementAudioSourceNode silence bugs on first play.
      // Native HTMLAudioElement output guarantees immediate sound across all OSes.
      const el = this.ensureAudioElement(false, expectedSeq);
      const manifestUrl = this.getTargetSrc(step, rawHlsUrl);
      this.corsRestricted = true;
      this.onGraphChange?.();

      // Native HLS (iPhone / iPad Safari — survives lock-screen & pocket playback reliably)
      if (preferNativeAppleHls && el.canPlayType('application/vnd.apple.mpegurl')) {
        el.src = manifestUrl;
        if (!autoPlay) {
          resolve();
          return;
        }
        this.syncNativeVolume(el);
        el.play()
          .then(() => {
            if (this.loadSequence !== expectedSeq || this.audioEl !== el) {
              this.pauseIfAbandoned(el);
            }
            resolve();
          })
          .catch(reject);
        return;
      }

      if (Hls && Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          backBufferLength: 30,
          maxBufferLength: 45,
          maxMaxBufferLength: 90,
          maxBufferHole: 0.75,
          liveSyncDurationCount: 3,
          liveMaxLatencyDurationCount: 10,
          manifestLoadingTimeOut: 15000,
          manifestLoadingMaxRetry: 6,
          manifestLoadingRetryDelay: 1500,
          levelLoadingTimeOut: 15000,
          levelLoadingMaxRetry: 6,
          levelLoadingRetryDelay: 1500,
          fragLoadingTimeOut: 20000,
          fragLoadingMaxRetry: 8,
          fragLoadingRetryDelay: 1500,
        });
        this.hlsInstance = hls;

        let settled = false;
        const finishResolve = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };

        hls.on(Hls.Events.MANIFEST_PARSED, async () => {
          if (this.loadSequence !== expectedSeq || this.hlsInstance !== hls) {
            finishResolve();
            return;
          }
          if (!autoPlay) {
            finishResolve();
            return;
          }
          try {
            this.syncNativeVolume(el);
            await el.play();
            if (this.loadSequence !== expectedSeq || this.audioEl !== el) {
              this.pauseIfAbandoned(el);
            }
            finishResolve();
          } catch (err) {
            if (!settled) {
              settled = true;
              reject(err);
            }
          }
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (this.loadSequence !== expectedSeq || this.hlsInstance !== hls) return;
          if (!data.fatal) return;

          debugLogger.warn(
            'playback',
            'RadioAdapter:HLS',
            `Fatal HLS error (${data.type}): ${data.details || 'unknown'}`,
            {
              station: this.currentTrack?.title,
              step,
              url: sanitizeUrlForLog(rawHlsUrl),
            }
          );

          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            this.hlsMediaRecoverCount += 1;
            if (this.hlsMediaRecoverCount === 2) {
              try {
                hls.swapAudioCodec();
              } catch {
                // Ignore
              }
            }
            if (this.hlsMediaRecoverCount <= 3) {
              hls.recoverMediaError();
              return;
            }
          }

          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && settled && this.userWantsPlaying) {
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
              // Stay alive and let 'online' handler call hls.startLoad(-1)
              return;
            }
            if (this.hlsNetworkRetryCount < 3) {
              this.hlsNetworkRetryCount += 1;
              const retryDelayMs = 1500 * this.hlsNetworkRetryCount;
              window.setTimeout(() => {
                if (
                  this.loadSequence === expectedSeq &&
                  this.hlsInstance === hls &&
                  this.userWantsPlaying
                ) {
                  try {
                    hls.startLoad(-1);
                  } catch {
                    this.scheduleSoftReconnect(expectedSeq, 'hls-startLoad-failed');
                  }
                }
              }, retryDelayMs);
              return;
            }
            this.teardownHls();
            this.scheduleSoftReconnect(expectedSeq, 'hls-network-exhausted');
            return;
          }

          this.teardownHls();
          if (!settled) {
            settled = true;
            reject(new Error(`HLS fatal error: ${data.details || data.type}`));
          } else if (this.hasStartedPlaybackInSeq && this.userWantsPlaying) {
            this.scheduleSoftReconnect(expectedSeq, `hls-${data.type}`);
          } else {
            void this.triggerFallback(expectedSeq);
          }
        });

        hls.on(Hls.Events.FRAG_PARSING_METADATA, (_event, data) => {
          if (this.loadSequence !== expectedSeq || this.hlsInstance !== hls) return;
          const samples = (data as { samples?: Array<{ data?: Uint8Array }> })?.samples;
          if (!Array.isArray(samples)) return;
          for (const sample of samples) {
            const bytes = sample?.data;
            if (!bytes || bytes.length < 10) continue;
            const parsed = decodeBrowserId3Sample(bytes);
            if (parsed?.title || parsed?.artist) {
              this.callbacks?.onMetadataUpdate?.({
                liveMetadataKind: 'track',
                liveTrackTitle: parsed.title || parsed.artist,
                liveTrackArtist: parsed.artist || this.currentTrack?.title || 'Live Radio',
                liveMetadataSource: 'HLS ID3',
                liveMetadataUpdatedAt: new Date().toISOString(),
              });
              break;
            }
          }
        });

        hls.on(Hls.Events.LEVEL_UPDATED, (_event, data) => {
          if (this.loadSequence !== expectedSeq || this.hlsInstance !== hls) return;
          const dateRanges = (
            data as { details?: { dateRanges?: Record<string, { attr?: Record<string, string> }> } }
          )?.details?.dateRanges;
          if (!dateRanges || typeof dateRanges !== 'object') return;
          const entries = Object.values(dateRanges);
          for (let i = entries.length - 1; i >= 0; i--) {
            const attr = entries[i]?.attr;
            if (!attr) continue;
            const title = (attr['X-TITLE'] || attr['TITLE'] || attr['X-SONG-TITLE'] || '').trim();
            const artist = (attr['X-ARTIST'] || attr['ARTIST'] || attr['X-SONG-ARTIST'] || '').trim();
            const show = (attr['X-PROGRAM'] || attr['X-SHOW'] || '').trim();
            if (title && artist) {
              this.callbacks?.onMetadataUpdate?.({
                liveMetadataKind: 'track',
                liveTrackTitle: title,
                liveTrackArtist: artist,
                liveMetadataSource: 'HLS Timed Metadata',
                liveMetadataUpdatedAt: new Date().toISOString(),
              });
              break;
            }
            if (show) {
              this.callbacks?.onMetadataUpdate?.({
                liveMetadataKind: 'show',
                liveShowName: show,
                liveTrackTitle: undefined,
                liveTrackArtist: undefined,
                liveMetadataSource: 'HLS Schedule',
                liveMetadataUpdatedAt: new Date().toISOString(),
              });
              break;
            }
          }
        });

        hls.loadSource(manifestUrl);
        hls.attachMedia(el);
        return;
      }

      // Native HLS fallback (Safari / iOS)
      if (el.canPlayType('application/vnd.apple.mpegurl')) {
        el.src = manifestUrl;
        if (!autoPlay) {
          resolve();
          return;
        }
        this.syncNativeVolume(el);
        el.play()
          .then(() => {
            if (this.loadSequence !== expectedSeq || this.audioEl !== el) {
              this.pauseIfAbandoned(el);
            }
            resolve();
          })
          .catch(reject);
        return;
      }

      reject(new Error('HLS playback not supported in this browser'));
    });
  }

  private async advanceFallbackAndPlay(expectedSeq: number): Promise<void> {
    if (this.loadSequence !== expectedSeq || !this.currentTrack) return;

    const currentRawUrl = this.getActiveCandidateUrl();
    const isHttps = currentRawUrl.startsWith('https://');
    const isMobile = isMobileOrTabletDevice();
    this.triedStepsForCandidate.add(this.fallbackStep);

    // 1. If direct HTTPS CORS failed on desktop, try direct HTTPS without CORS first
    // (still zero server bandwidth; organic visualizer fallback takes over smoothly).
    if (
      this.fallbackStep === 'direct-cors' &&
      isHttps &&
      !this.triedStepsForCandidate.has('direct-nocors')
    ) {
      this.fallbackStep = 'direct-nocors';
      this.triedStepsForCandidate.add('direct-nocors');
      this.corsRestricted = true;
      this.onGraphChange?.();
      const noCorsEl = this.ensureAudioElement(false, expectedSeq);
      noCorsEl.src = currentRawUrl;
      try {
        this.syncNativeVolume(noCorsEl);
        await noCorsEl.play();
        if (this.loadSequence !== expectedSeq || this.audioEl !== noCorsEl) {
          this.pauseIfAbandoned(noCorsEl);
        }
        return;
      } catch (err) {
        if (this.loadSequence !== expectedSeq || this.audioEl !== noCorsEl) return;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw err;
        }
      }
    }

    // 2. If direct HLS failed, fall back to server /api/hls-proxy
    if (
      this.fallbackStep === 'hls-direct' &&
      !this.proxyUnavailable &&
      currentRawUrl &&
      !this.triedStepsForCandidate.has('hls-proxy')
    ) {
      this.triedStepsForCandidate.add('hls-proxy');
      try {
        await this.startHlsPlayback(currentRawUrl, expectedSeq, true, 'hls-proxy');
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw err;
        }
      }
    }

    // 3. If HLS proxy failed on HTTPS (e.g., static deployment), try direct HTTPS HLS
    if (
      this.fallbackStep === 'hls-proxy' &&
      isHttps &&
      !this.triedStepsForCandidate.has('hls-direct')
    ) {
      this.triedStepsForCandidate.add('hls-direct');
      try {
        await this.startHlsPlayback(currentRawUrl, expectedSeq, true, 'hls-direct');
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw err;
        }
      }
    }

    // 4. If direct HTTPS playback failed (e.g. .pls/.m3u/hidden HLS redirect or TLS quirk),
    // fall back to /api/radio-stream (probing first if upstream redirects to an HLS playlist).
    if (
      (this.fallbackStep === 'direct-nocors' || this.fallbackStep === 'direct-cors') &&
      !this.proxyUnavailable &&
      currentRawUrl &&
      !this.triedStepsForCandidate.has('proxy')
    ) {
      const hlsUrl = await this.detectIfProxyReturnedHls(currentRawUrl);
      if (this.loadSequence !== expectedSeq) return;
      if (hlsUrl) {
        const nextHlsStep: FallbackStep = hlsUrl.startsWith('https://') ? 'hls-direct' : 'hls-proxy';
        this.triedStepsForCandidate.add(nextHlsStep);
        try {
          await this.startHlsPlayback(hlsUrl, expectedSeq, true, nextHlsStep);
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            throw err;
          }
          if (nextHlsStep === 'hls-direct' && !this.proxyUnavailable) {
            this.triedStepsForCandidate.add('hls-proxy');
            try {
              await this.startHlsPlayback(hlsUrl, expectedSeq, true, 'hls-proxy');
              return;
            } catch (proxyErr) {
              if (proxyErr instanceof DOMException && proxyErr.name === 'NotAllowedError') {
                throw proxyErr;
              }
            }
          }
        }
      }

      this.fallbackStep = 'proxy';
      this.triedStepsForCandidate.add('proxy');
      const wantCors = !isMobile && !this.webAudioDisabled;
      const proxyEl = this.ensureAudioElement(wantCors, expectedSeq);
      proxyEl.src = this.getTargetSrc('proxy', currentRawUrl);
      try {
        this.syncNativeVolume(proxyEl);
        await proxyEl.play();
        if (this.loadSequence !== expectedSeq || this.audioEl !== proxyEl) {
          this.pauseIfAbandoned(proxyEl);
        } else if (wantCors) {
          this.attachDesktopWebAudioAfterPlay(proxyEl, expectedSeq);
        }
        return;
      } catch (err) {
        if (this.loadSequence !== expectedSeq || this.audioEl !== proxyEl) return;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw err;
        }
      }
    }

    // 5. If proxy failed (e.g. HTTP stream that turned out to be HLS), probe HLS once
    if (this.fallbackStep === 'proxy' && currentRawUrl && !this.triedStepsForCandidate.has('hls-proxy')) {
      const hlsUrl = await this.detectIfProxyReturnedHls(currentRawUrl);
      if (this.loadSequence !== expectedSeq) return;
      if (hlsUrl) {
        const nextHlsStep: FallbackStep = hlsUrl.startsWith('https://') ? 'hls-direct' : 'hls-proxy';
        this.triedStepsForCandidate.add(nextHlsStep);
        try {
          await this.startHlsPlayback(hlsUrl, expectedSeq, true, nextHlsStep);
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            throw err;
          }
        }
      }
    }

    // 6. Last-chance direct HTTPS fallback if HLS or proxy steps failed on an HTTPS candidate
    if (isHttps && !this.triedStepsForCandidate.has('direct-nocors')) {
      this.fallbackStep = 'direct-nocors';
      this.triedStepsForCandidate.add('direct-nocors');
      this.corsRestricted = true;
      this.onGraphChange?.();
      const noCorsEl = this.ensureAudioElement(false, expectedSeq);
      noCorsEl.src = currentRawUrl;
      try {
        this.syncNativeVolume(noCorsEl);
        await noCorsEl.play();
        if (this.loadSequence !== expectedSeq || this.audioEl !== noCorsEl) {
          this.pauseIfAbandoned(noCorsEl);
        }
        return;
      } catch (err) {
        if (this.loadSequence !== expectedSeq || this.audioEl !== noCorsEl) return;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw err;
        }
      }
    }

    // 7. Try next mirror / fallback URL if the station has alternates
    if (this.candidateIndex + 1 < this.candidateUrls.length) {
      this.candidateIndex += 1;
      this.triedStepsForCandidate.clear();
      const nextUrl = this.getActiveCandidateUrl();
      const initialStep = this.getInitialStepForUrl(nextUrl, isMobile);
      this.triedStepsForCandidate.add(initialStep);

      if (initialStep === 'hls-direct' || initialStep === 'hls-proxy') {
        try {
          await this.startHlsPlayback(nextUrl, expectedSeq, true, initialStep);
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            throw err;
          }
          await this.advanceFallbackAndPlay(expectedSeq);
          return;
        }
      }

      this.fallbackStep = initialStep;
      const wantCors =
        !isMobile &&
        !this.webAudioDisabled &&
        (initialStep === 'direct-cors' || initialStep === 'proxy');
      const nextEl = this.ensureAudioElement(wantCors, expectedSeq);
      nextEl.src = this.getTargetSrc(initialStep, nextUrl);
      try {
        this.syncNativeVolume(nextEl);
        await nextEl.play();
        if (this.loadSequence !== expectedSeq || this.audioEl !== nextEl) {
          this.pauseIfAbandoned(nextEl);
        } else if (wantCors) {
          this.attachDesktopWebAudioAfterPlay(nextEl, expectedSeq);
        }
        return;
      } catch (err) {
        if (this.loadSequence !== expectedSeq || this.audioEl !== nextEl) return;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw err;
        }
        await this.advanceFallbackAndPlay(expectedSeq);
        return;
      }
    }

    // If the user was already listening and the phone went offline while walking,
    // wait for connectivity to return instead of permanently erroring out.
    if (
      this.hasStartedPlaybackInSeq &&
      this.userWantsPlaying &&
      typeof navigator !== 'undefined' &&
      navigator.onLine === false
    ) {
      connectionStatusStore.reportSource('radio', {
        phase: 'lost-connection',
        detail: `Offline while listening to ${this.getStationLabel()} — waiting for network.`,
        action: { kind: 'retry', label: 'Retry' },
      });
      return;
    }

    debugLogger.error('playback', 'RadioAdapter', `All stream relays exhausted for "${this.currentTrack?.title ?? 'station'}"`, undefined, {
      station: this.currentTrack?.title,
      candidatesAttempted: this.candidateUrls.length,
      lastStep: this.fallbackStep,
      lastUrl: sanitizeUrlForLog(currentRawUrl),
    });

    const errMsg = `Live stream unavailable for "${this.currentTrack?.title ?? 'station'}". Try another station.`;
    connectionStatusStore.reportSource('radio', {
      phase: 'error',
      detail: errMsg,
      action: { kind: 'retry', label: 'Retry stream' },
    });
    this.callbacks?.onError(errMsg);
  }

  /**
   * Attaches Web Audio AnalyserNode on desktop browsers ONLY AFTER native audio
   * playback has already started and AudioContext is confirmed running.
   * Includes a digital-silence watchdog that transparently restores native output
   * if the browser outputs zero samples through MediaElementAudioSourceNode.
   */
  private attachDesktopWebAudioAfterPlay(el: HTMLAudioElement, expectedSeq: number): void {
    if (isMobileOrTabletDevice() || this.webAudioDisabled) {
      return;
    }
    if (this.audioEl !== el || this.loadSequence !== expectedSeq) {
      return;
    }
    if (el.crossOrigin !== 'anonymous') {
      return;
    }

    try {
      this.prepareForUserGesture();
      if (!this.audioCtx || this.audioCtx.state !== 'running' || !this.analyserNode || !this.gainNode) {
        // Never hijack a playing <audio> element with a non-running AudioContext.
        return;
      }

      const effective = this.muted ? 0 : this.volume;
      this.gainNode.gain.cancelScheduledValues(this.audioCtx.currentTime);
      this.gainNode.gain.value = effective;

      if (this.mediaSourceElement !== el) {
        if (this.mediaSource) {
          try {
            this.mediaSource.disconnect();
          } catch {
            // Ignore
          }
        }
        this.mediaSource = this.audioCtx.createMediaElementSource(el);
        this.mediaSourceElement = el;
        this.mediaSource.connect(this.analyserNode);
      }

      this.lastInternalVolumeWriteAt = performance.now();
      el.muted = false;
      el.volume = 1;
      this.corsRestricted = false;
      this.onGraphChange?.();
      this.scheduleWebAudioSilenceWatchdog(el, expectedSeq);
    } catch {
      this.corsRestricted = true;
      this.syncNativeVolume(el);
      this.onGraphChange?.();
    }
  }

  /**
   * Verifies that MediaElementAudioSourceNode is actually outputting non-zero PCM.
   * If a browser/stream outputs pure digital silence despite the element actively playing,
   * automatically switches to native HTMLAudioElement playback so the user always hears sound.
   */
  private scheduleWebAudioSilenceWatchdog(el: HTMLAudioElement, expectedSeq: number): void {
    this.clearSilenceWatchdog();
    const checkAfterMs = 1500;
    this.silenceWatchdogTimer = window.setTimeout(() => {
      this.silenceWatchdogTimer = null;
      if (
        this.audioEl !== el ||
        this.loadSequence !== expectedSeq ||
        this.corsRestricted ||
        !this.analyserNode ||
        el.paused ||
        this.muted ||
        this.volume <= 0.02
      ) {
        return;
      }
      if (el.readyState < 3 || el.currentTime < 0.35) {
        return;
      }

      const buf = new Float32Array(this.analyserNode.fftSize);
      this.analyserNode.getFloatTimeDomainData(buf);
      let maxAbs = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = Math.abs(buf[i]);
        if (v > maxAbs) maxAbs = v;
      }

      if (maxAbs < 1e-6) {
        debugLogger.warn(
          'playback',
          'RadioAdapter',
          'Detected silent Web Audio MediaElementSource on live radio — switching to native audio output',
          { station: this.currentTrack?.title }
        );
        this.webAudioDisabled = true;
        const activeSrc = el.currentSrc || el.src;
        if (!activeSrc) return;
        const nativeEl = this.ensureAudioElement(false, expectedSeq);
        nativeEl.src = activeSrc;
        this.corsRestricted = true;
        this.onGraphChange?.();
        this.syncNativeVolume(nativeEl);
        void nativeEl.play().catch(() => undefined);
      }
    }, checkAfterMs);
  }

  isCorsRestricted(): boolean {
    return this.corsRestricted;
  }

  stop(): void {
    this.loadSequence += 1;
    this.userWantsPlaying = false;
    this.hasStartedPlaybackInSeq = false;
    this.isSoftReconnecting = false;
    this.reconnectAttempt = 0;
    this.hlsNetworkRetryCount = 0;
    this.hlsMediaRecoverCount = 0;
    this.clearRecoveryTimers();
    this.currentTrack = null;
    this.callbacks = null;
    this.candidateUrls = [];
    this.candidateIndex = 0;
    this.teardownActiveElement();
  }

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    this.stop();
    this.bindNetworkListeners();
    const seq = this.loadSequence;

    this.currentTrack = track;
    this.callbacks = callbacks;

    const normalizeLegacyUrl = (raw: string): string => {
      if (raw.includes('stream.live.vc.bbcmedia.co.uk/bbc_6music')) {
        return 'https://as-hls-ww-live.akamaized.net/pool_81827798/live/ww/bbc_6music/bbc_6music.isml/bbc_6music-audio%3d320000.norewind.m3u8';
      }
      if (raw.includes('stream.live.vc.bbcmedia.co.uk/bbc_radio_one')) {
        return 'https://as-hls-ww-live.akamaized.net/pool_01505109/live/ww/bbc_radio_one/bbc_radio_one.isml/bbc_radio_one-audio%3d320000.norewind.m3u8';
      }
      if (raw.includes('stream.live.vc.bbcmedia.co.uk/bbc_radio_two')) {
        return 'https://as-hls-ww-live.akamaized.net/pool_74208725/live/ww/bbc_radio_two/bbc_radio_two.isml/bbc_radio_two-audio%3d320000.norewind.m3u8';
      }
      if (raw.includes('stream.live.vc.bbcmedia.co.uk/bbc_1xtra')) {
        return 'https://as-hls-ww-live.akamaized.net/pool_92079267/live/ww/bbc_1xtra/bbc_1xtra.isml/bbc_1xtra-audio%3d128000.norewind.m3u8';
      }
      if (raw.includes('edge-bauerall-01-gos2.sharp-stream.com/jazz.mp3')) {
        return 'https://radio.canstream.co.uk:8075/live.mp3';
      }
      return raw;
    };

    const urlSet = new Set<string>();
    if (track.streamUrl) urlSet.add(normalizeLegacyUrl(track.streamUrl));
    if (track.fallbackStreamUrls) {
      for (const alt of track.fallbackStreamUrls) {
        if (alt) urlSet.add(normalizeLegacyUrl(alt));
      }
    }
    if (track.radioStation?.urlResolved) urlSet.add(normalizeLegacyUrl(track.radioStation.urlResolved));
    if (track.radioStation?.url && /^https?:\/\//i.test(track.radioStation.url)) {
      urlSet.add(normalizeLegacyUrl(track.radioStation.url));
    }

    this.candidateUrls = Array.from(urlSet);
    this.candidateIndex = 0;
    this.triedStepsForCandidate.clear();
    this.corsRestricted = true;

    const primaryUrl = this.getActiveCandidateUrl();
    const isMobile = isMobileOrTabletDevice();

    this.fallbackStep = this.getInitialStepForUrl(primaryUrl, isMobile);
    this.triedStepsForCandidate.add(this.fallbackStep);

    if (
      (this.fallbackStep === 'hls-direct' || this.fallbackStep === 'hls-proxy') &&
      !isAppleTouchDevice()
    ) {
      // Eagerly warm up hls.js in the background so first play never stalls waiting for the chunk
      void preloadHlsModule().catch(() => undefined);
    }

    // Do NOT open or pre-assign live HTTP stream URLs while idle on startup:
    // live radio streams expire/stall if pre-assigned before Play is pressed.
    // The fresh stream URL is attached right inside play().
    const wantInitialCors =
      !isMobile &&
      !this.webAudioDisabled &&
      (this.fallbackStep === 'direct-cors' || this.fallbackStep === 'proxy');
    this.ensureAudioElement(wantInitialCors, seq);

    callbacks.onTimeUpdate(0);
    callbacks.onDurationChange(0);
    this.onGraphChange?.();
  }

  async play(): Promise<void> {
    if (!this.currentTrack) return;
    this.bindNetworkListeners();
    this.userWantsPlaying = true;
    this.clearReconnectTimer();

    const seq = this.loadSequence;
    const primaryUrl = this.getActiveCandidateUrl();
    const isMobile = isMobileOrTabletDevice();

    connectionStatusStore.reportSource('radio', {
      phase: 'connecting',
      detail: `Connecting to ${this.getStationLabel()} (${this.formatStepLabel()})…`,
    });

    // Non-blocking warm-up on desktop only; never delay el.play() behind AudioContext.resume()
    if (!isMobile) {
      this.prepareForUserGesture();
    }
    this.startProgressWatchdog(seq);

    // If HLS stream, start/resume natively via Safari native HLS or hls.js
    if (
      this.fallbackStep === 'hls-proxy' ||
      this.fallbackStep === 'hls-direct' ||
      (primaryUrl && isHlsStreamUrl(primaryUrl))
    ) {
      if (this.hlsInstance && this.audioEl && !this.audioEl.error) {
        this.syncNativeVolume(this.audioEl);
        await this.audioEl.play();
        return;
      }
      try {
        await this.startHlsPlayback(
          primaryUrl,
          seq,
          true,
          this.fallbackStep === 'hls-direct' ? 'hls-direct' : 'hls-proxy'
        );
      } catch (err) {
        if (this.loadSequence !== seq) return;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          this.userWantsPlaying = false;
          this.stopProgressWatchdog();
          connectionStatusStore.reportSource('radio', {
            phase: 'audio-blocked',
            detail: 'Browser blocked audio playback — tap to enable sound.',
            action: { kind: 'unlock-audio', label: 'Tap to Enable Sound' },
          });
          throw err;
        }
        await this.triggerFallback(seq);
      }
      return;
    }

    const wantCors =
      !isMobile &&
      !this.webAudioDisabled &&
      (this.fallbackStep === 'proxy' || this.fallbackStep === 'direct-cors');
    if (!this.audioEl || this.audioEl.error) {
      this.ensureAudioElement(wantCors, seq);
    }

    const activeEl = this.audioEl;
    if (!activeEl) return;

    const targetSrc = this.getTargetSrc(this.fallbackStep, primaryUrl);
    let currentSrcMatchesTarget = false;
    if (targetSrc && activeEl.src) {
      try {
        const base =
          typeof window !== 'undefined' && window.location?.href
            ? window.location.href
            : 'https://localhost/';
        currentSrcMatchesTarget =
          activeEl.src === targetSrc ||
          new URL(activeEl.src, base).href === new URL(targetSrc, base).href;
      } catch {
        currentSrcMatchesTarget = activeEl.src === targetSrc;
      }
    }
    if (targetSrc && (!currentSrcMatchesTarget || activeEl.paused || activeEl.error)) {
      // Always attach a fresh live radio source when starting from idle/paused or mismatched src
      activeEl.src = targetSrc;
    }

    try {
      this.syncNativeVolume(activeEl);
      await activeEl.play();
      if (this.loadSequence !== seq || this.audioEl !== activeEl) {
        this.pauseIfAbandoned(activeEl);
        return;
      }
      if (
        wantCors &&
        (this.fallbackStep === 'proxy' || this.fallbackStep === 'direct-cors')
      ) {
        this.attachDesktopWebAudioAfterPlay(activeEl, seq);
      }
    } catch (err) {
      if (this.loadSequence !== seq) return;
      if (isNotAllowedError(err)) {
        this.userWantsPlaying = false;
        this.stopProgressWatchdog();
        this.callbacks?.onPlayStateChange?.(false);
        connectionStatusStore.reportSource('radio', {
          phase: 'audio-blocked',
          detail: 'Browser blocked audio playback — tap to enable sound.',
          action: { kind: 'unlock-audio', label: 'Tap to Enable Sound' },
        });
        throw err;
      }
      await this.triggerFallback(seq, activeEl);
    }
  }

  pause(): void {
    this.userWantsPlaying = false;
    this.isSoftReconnecting = false;
    this.clearSilenceWatchdog();
    this.clearRecoveryTimers();
    this.audioEl?.pause();
    connectionStatusStore.reportSource('radio', {
      phase: 'idle',
      label: 'Paused',
      detail: `${this.getStationLabel()} paused.`,
    });
  }

  seek(_seconds: number): void {
    // Live radio streams do not support arbitrary seeking
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    const effective = muted ? 0 : this.volume;
    if (this.audioEl) {
      this.lastInternalVolumeWriteAt = performance.now();
      this.audioEl.muted = this.corsRestricted ? muted : false;
      this.audioEl.volume = this.corsRestricted ? effective : 1;
    }
    if (!this.corsRestricted && this.gainNode && this.audioCtx) {
      const now = this.audioCtx.currentTime;
      this.gainNode.gain.cancelScheduledValues(now);
      if (this.audioCtx.state === 'running') {
        this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
        this.gainNode.gain.linearRampToValueAtTime(effective, now + 0.03);
      } else {
        this.gainNode.gain.value = effective;
      }
    }
  }

  getAnalyserNode(): AnalyserNode | null {
    return this.corsRestricted ? null : this.analyserNode;
  }

  getMediaElement(): HTMLAudioElement | null {
    return this.audioEl;
  }

  getCurrentTime(): number {
    return 0;
  }

  getDuration(): number {
    return 0;
  }

  dispose(): void {
    this.stop();
    this.teardownActiveElement(true);
    this.unbindNetworkListeners();
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
    this.gainNode = null;
    this.analyserNode = null;
  }
}
