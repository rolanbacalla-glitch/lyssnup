import { connectionStatusStore } from '../services/connectionStatusStore';
import { debugLogger } from '../services/debugLogger';
import { liveAudioBridge } from '../services/liveAudioBridge';
import {
  isSpotifyAuthError,
  isSpotifyTransientError,
  spotifyService,
} from '../services/spotifyService';
import { isMobileOrTabletDevice, isMobilePhoneDevice } from '../hooks/useMobileWakeLock';
import type { Track } from '../types/media';
import type { LocalWebAudioAdapter } from './LocalWebAudioAdapter';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';

interface SpotifyWebPlayerTrack {
  uri?: string;
  id?: string;
  name?: string;
  duration_ms?: number;
  artists?: Array<{ name?: string; uri?: string }>;
  album?: {
    name?: string;
    uri?: string;
    images?: Array<{ url?: string }>;
  };
}

interface SpotifyWebPlayerState {
  paused: boolean;
  position: number;
  duration: number;
  timestamp?: number;
  track_window?: {
    current_track?: SpotifyWebPlayerTrack;
    previous_tracks?: SpotifyWebPlayerTrack[];
  };
}

interface SpotifyWebPlayerInstance {
  connect(): Promise<boolean>;
  disconnect(): void;
  activateElement?(): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  nextTrack?(): Promise<void>;
  previousTrack?(): Promise<void>;
  seek(positionMs: number): Promise<void>;
  setVolume(volume: number): Promise<void>;
  getCurrentState(): Promise<SpotifyWebPlayerState | null>;
  addListener(event: 'ready', cb: (data: { device_id: string }) => void): void;
  addListener(event: 'not_ready', cb: (data: { device_id: string }) => void): void;
  addListener(
    event: 'player_state_changed',
    cb: (state: SpotifyWebPlayerState | null) => void
  ): void;
  addListener(event: 'autoplay_failed', cb: () => void): void;
  addListener(
    event:
      | 'initialization_error'
      | 'authentication_error'
      | 'account_error'
      | 'playback_error',
    cb: (data: { message: string }) => void
  ): void;
}

interface SpotifyGlobalNamespace {
  Player: new (options: {
    name: string;
    getOAuthToken: (cb: (token: string) => void) => void;
    volume?: number;
  }) => SpotifyWebPlayerInstance;
}

declare global {
  interface Window {
    Spotify?: SpotifyGlobalNamespace;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

export interface SpotifyAdapterStatus {
  sdkReady: boolean;
  sdkDeviceId: string | null;
  sdkError: string | null;
  preferredDeviceId: string | null;
  tabCaptureActive: boolean;
  tabCaptureSupported: boolean;
}

let sdkScriptPromise: Promise<void> | null = null;

function loadSpotifySdkScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser environment required'));
  }
  if (window.Spotify?.Player) {
    return Promise.resolve();
  }
  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function' ||
    !document.head
  ) {
    return Promise.reject(new Error('DOM environment required to load Spotify SDK'));
  }
  if (sdkScriptPromise) {
    return sdkScriptPromise;
  }

  let pendingPromise!: Promise<void>;
  pendingPromise = new Promise<void>((resolve, reject) => {
    const existing =
      typeof document.querySelector === 'function'
        ? document.querySelector<HTMLScriptElement>(
            'script[src="https://sdk.scdn.co/spotify-player.js"]'
          )
        : null;

    if (existing) {
      existing.remove();
    }

    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.async = true;

    const timeout = globalThis.setTimeout(() => {
      if (sdkScriptPromise === pendingPromise) {
        sdkScriptPromise = null;
      }
      script.remove();
      reject(new Error('Timed out loading Spotify Web Playback SDK'));
    }, 10_000);

    const prevCallback = window.onSpotifyWebPlaybackSDKReady;
    window.onSpotifyWebPlaybackSDKReady = () => {
      globalThis.clearTimeout(timeout);
      prevCallback?.();
      resolve();
    };

    script.onerror = () => {
      globalThis.clearTimeout(timeout);
      if (sdkScriptPromise === pendingPromise) {
        sdkScriptPromise = null;
      }
      script.remove();
      reject(new Error('Failed to load Spotify Web Playback SDK script'));
    };
    document.head.appendChild(script);
  });

  sdkScriptPromise = pendingPromise;
  return pendingPromise;
}

export function preloadSpotifySdk(): void {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function' ||
    !document.head ||
    window.Spotify?.Player
  ) {
    return;
  }
  void loadSpotifySdkScript().catch(() => undefined);
}

export class SpotifyAdapter implements PlaybackAdapter {
  readonly id = 'spotify' as const;
  readonly label = 'Spotify Web Playback SDK';

  private sharedAudio: LocalWebAudioAdapter;
  private sdkConfigured = false;
  private sdkPlayer: SpotifyWebPlayerInstance | null = null;
  private sdkReady = false;
  private sdkDeviceId: string | null = null;
  private knownLocalSdkDeviceIds = new Set<string>();
  private sdkError: string | null = null;
  private preferredDeviceId: string | null = null;
  private initPromise: Promise<void> | null = null;
  private initPromiseEpoch = 0;
  private sdkPlayerConnected = false;
  private readyWaiters = new Set<() => void>();
  private forceNextSdkTokenRefresh = false;
  private lastAuthRecoveryAt = 0;
  private authRecoveryPromise: Promise<boolean> | null = null;
  private sessionEpoch = 0;

  private currentTrack: Track | null = null;
  private callbacks: PlaybackCallbacks | null = null;
  private onStatusChange: ((status: SpotifyAdapterStatus) => void) | null = null;
  private onGraphChange: (() => void) | null = null;
  private onVolumeError: ((message: string) => void) | null = null;

  private volume = 0.8;
  private muted = false;
  private lastInternalVolumeWriteAt = 0;
  private pendingRemoteVolume: { percent: number; deviceId: string } | null = null;
  private remoteVolumeFlushPromise: Promise<void> | null = null;
  private lastVolumeErrorToastAt = 0;
  private isPlaying = false;
  private userPaused = false;
  private hasStartedCurrentTrack = false;
  private hasConfirmedSdkPlayForTrack = false;
  private startupResumeAttemptedForTrack = false;
  private lastPositionMs = 0;
  private peakPositionMs = 0;
  private lastDurationMs = 0;
  private lastStateTimestamp = 0;
  private activePlayWallStartedAt = 0;
  private activePlayBasePosMs = 0;
  private endedEmittedForTrack = false;
  private liveContextTrackUri: string | null = null;
  private ignoreStateSyncUntil = 0;
  private startupGraceUntil = 0;
  private isLocalSdkActive = false;
  private lastSdkStateSyncAt = 0;
  private tickTimer: number | null = null;
  private pollTimer: number | null = null;
  private tailVerifyTimer: number | null = null;
  private endProbeTimer: number | null = null;
  private loadSequence = 0;

  private tabCaptureCtx: AudioContext | null = null;
  private tabCaptureStream: MediaStream | null = null;
  private tabCaptureSource: MediaStreamAudioSourceNode | null = null;
  private tabCaptureAnalyser: AnalyserNode | null = null;
  private unsubBridge: (() => void) | null = null;
  private lastBridgeActive = false;
  private activeTargetDeviceName: string | null = null;
  private sdkPlayConfirmTimer: number | null = null;

  constructor(sharedAudio: LocalWebAudioAdapter) {
    this.sharedAudio = sharedAudio;
    this.lastBridgeActive = liveAudioBridge.isBridgeCaptureActive();
    preloadSpotifySdk();
    this.unsubBridge = liveAudioBridge.subscribe((status) => {
      const changed = status.captureActive !== this.lastBridgeActive;
      this.lastBridgeActive = status.captureActive;
      this.emitStatus();
      if (changed) {
        this.onGraphChange?.();
      }
    });
  }

  setStatusListener(listener: ((status: SpotifyAdapterStatus) => void) | null): void {
    this.onStatusChange = listener;
    if (listener) {
      listener(this.getStatus());
    }
  }

  setGraphChangeListener(listener: (() => void) | null): void {
    this.onGraphChange = listener;
  }

  setVolumeErrorListener(listener: ((message: string) => void) | null): void {
    this.onVolumeError = listener;
  }

  private isLocalSdkDeviceId(deviceId: string | null): boolean {
    return (
      !deviceId ||
      deviceId === this.sdkDeviceId ||
      this.knownLocalSdkDeviceIds.has(deviceId)
    );
  }

  isTabCaptureSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      (liveAudioBridge.isExtensionInstalled() || liveAudioBridge.isDesktopWrapper())
    );
  }

  isTabCaptureActive(): boolean {
    if (liveAudioBridge.isBridgeCaptureActive()) return true;
    if (!this.tabCaptureAnalyser || !this.tabCaptureStream) return false;
    return this.tabCaptureStream.getAudioTracks().some((t) => t.readyState === 'live');
  }

  getStatus(): SpotifyAdapterStatus {
    return {
      sdkReady: this.sdkReady,
      sdkDeviceId: this.sdkDeviceId,
      sdkError: this.sdkError,
      preferredDeviceId: this.preferredDeviceId,
      tabCaptureActive: this.isTabCaptureActive(),
      tabCaptureSupported: this.isTabCaptureSupported(),
    };
  }

  private emitStatus(): void {
    this.onStatusChange?.(this.getStatus());
  }

  configureSession(configured: boolean): void {
    if (configured) {
      const wasConfigured = this.sdkConfigured;
      this.sdkConfigured = true;
      if (!wasConfigured) {
        this.sessionEpoch += 1;
        this.initPromise = null;
        this.forceNextSdkTokenRefresh = false;
        this.lastAuthRecoveryAt = 0;
      }
      this.sdkError = null;
      if (!this.sdkReady || !this.sdkDeviceId) {
        connectionStatusStore.reportSource('spotify', {
          phase: 'connecting',
          detail: 'Connecting to Spotify player…',
        });
        void this.ensureSdkInitialized();
      }
    } else {
      this.sdkConfigured = false;
      this.disconnectSdk();
      connectionStatusStore.reportSource('spotify', {
        phase: 'no-credentials',
        label: 'No credentials',
        detail: 'Sign in with Spotify Premium to stream tracks or control Spotify Connect.',
        action: { kind: 'sign-in-spotify', label: 'Sign in to Spotify' },
      });
    }
  }

  isConfigured(): boolean {
    return this.sdkConfigured;
  }

  setPreferredDeviceId(deviceId: string | null): void {
    this.preferredDeviceId = deviceId;
    const isLocalSdkDevice = this.isLocalSdkDeviceId(deviceId);
    if (!isLocalSdkDevice && this.isTabCaptureActive()) {
      this.stopTabAudioCapture();
      return;
    }
    this.emitStatus();
  }

  syncExternalVolumeState(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = Boolean(muted);
    this.lastInternalVolumeWriteAt = performance.now();
  }

  notifyDeviceTransferred(toLocalSdk: boolean): void {
    this.isLocalSdkActive = toLocalSdk;
    if (this.isSpotifyTarget(this.currentTrack)) {
      this.startProgressTimers(!toLocalSdk);
      if (!toLocalSdk) {
        window.setTimeout(() => {
          void this.pollConnectPlaybackState();
        }, 350);
      }
    }
  }

  private isSpotifyTarget(track: Track | null): boolean {
    return Boolean(track?.spotifyUri || track?.spotifyContextUri);
  }

  isDrmStreamActive(): boolean {
    return this.isSpotifyTarget(this.currentTrack) && !this.isTabCaptureActive();
  }

  async startTabAudioCapture(): Promise<boolean> {
    if (this.isTabCaptureActive()) {
      return true;
    }

    // Only engage silent bridge if companion MV3 extension is explicitly active;
    // never invoke browser getDisplayMedia() which triggers Chrome's "Sharing this tab" banner.
    if (!liveAudioBridge.isDesktopWrapper() && liveAudioBridge.isExtensionInstalled()) {
      const bridgeResult = await liveAudioBridge.requestStart();
      if (bridgeResult.ok) {
        this.emitStatus();
        this.onGraphChange?.();
        return true;
      }
      if (bridgeResult.reason === 'error') {
        throw new Error(bridgeResult.message || 'Unable to start companion audio bridge capture.');
      }
    }

    // Built-in automatic track-synced VU & FFT handles everything natively without tab sharing
    return false;
  }

  private stopTabAudioCaptureInternal(notify: boolean): void {
    const hadBridge = liveAudioBridge.isBridgeCaptureActive();
    if (hadBridge) {
      liveAudioBridge.requestStop();
    }
    if (this.tabCaptureSource) {
      try {
        this.tabCaptureSource.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.tabCaptureSource = null;
    }
    if (this.tabCaptureStream) {
      this.tabCaptureStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore stop errors
        }
      });
      this.tabCaptureStream = null;
    }
    const hadAnalyser = Boolean(this.tabCaptureAnalyser);
    this.tabCaptureAnalyser = null;

    if (notify && (hadAnalyser || hadBridge)) {
      this.emitStatus();
      this.onGraphChange?.();
    }
  }

  stopTabAudioCapture(): void {
    this.stopTabAudioCaptureInternal(true);
  }

  prepareForUserGesture(): void {
    if (this.sdkConfigured && !this.sdkPlayer && typeof window !== 'undefined' && window.Spotify?.Player) {
      try {
        this.createSdkPlayer(this.sessionEpoch);
      } catch {
        // Ignore synchronous player instantiation errors; ensureSdkInitialized will surface
      }
    } else if (typeof window !== 'undefined' && !window.Spotify?.Player) {
      preloadSpotifySdk();
    }
    try {
      void this.sdkPlayer?.activateElement?.();
    } catch {
      // Ignore if not supported
    }
  }

  private notifyReadyWaiters(): void {
    if (this.readyWaiters.size === 0) return;
    const waiters = Array.from(this.readyWaiters);
    this.readyWaiters.clear();
    waiters.forEach((resolve) => resolve());
  }

  private waitForSdkSignal(timeoutMs: number): Promise<void> {
    if ((this.sdkReady && this.sdkDeviceId) || this.sdkError) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.readyWaiters.delete(done);
        resolve();
      };
      const timer = window.setTimeout(done, timeoutMs);
      this.readyWaiters.add(done);
    });
  }

  private async provideSdkOAuthToken(cb: (token: string) => void): Promise<void> {
    const epochAtStart = this.sessionEpoch;
    const force = this.forceNextSdkTokenRefresh;
    this.forceNextSdkTokenRefresh = false;

    const retryDelays = [0, 350, 1000];
    let lastErr: unknown = null;

    for (let i = 0; i < retryDelays.length; i += 1) {
      if (retryDelays[i] > 0) {
        await new Promise<void>((r) => window.setTimeout(r, retryDelays[i]));
      }
      if (!this.sdkConfigured || this.sessionEpoch !== epochAtStart) {
        cb('');
        return;
      }
      try {
        const token = await spotifyService.getSdkAccessToken(force || i > 0);
        if (this.sessionEpoch !== epochAtStart || !this.sdkConfigured) {
          cb('');
          return;
        }
        if (token) {
          cb(token);
          return;
        }
      } catch (err) {
        lastErr = err;
        if (isSpotifyAuthError(err) && !isSpotifyTransientError(err)) {
          break;
        }
      }
    }

    if (this.sessionEpoch !== epochAtStart || !this.sdkConfigured) {
      cb('');
      return;
    }

    const msg =
      lastErr instanceof Error && lastErr.message
        ? lastErr.message
        : 'Unable to retrieve Spotify playback token';
    debugLogger.error('integration', 'SpotifyAdapter:token', msg);
    if (isSpotifyAuthError(lastErr)) {
      this.handleFatalSdkAuthFailure(msg);
    }
    cb('');
  }

  private handleFatalSdkAuthFailure(message: string): void {
    this.stopTimers();
    const wasActive = this.isPlaying || this.isSpotifyTarget(this.currentTrack);
    this.isPlaying = false;
    this.sdkReady = false;
    this.sdkDeviceId = null;
    this.sdkError = /please sign in/i.test(message)
      ? message
      : `Spotify session expired or credentials were rejected (${message}). Please sign in again.`;
    debugLogger.error('integration', 'SpotifyAdapter:auth', this.sdkError);
    connectionStatusStore.reportSource('spotify', {
      phase: 'auth-expired',
      label: 'Session expired',
      detail: this.sdkError,
      action: { kind: 'sign-in-spotify', label: 'Sign in again' },
    });
    this.notifyReadyWaiters();
    this.emitStatus();
    if (wasActive) {
      this.callbacks?.onPlayStateChange?.(false);
      this.callbacks?.onError(this.sdkError);
    }
  }

  private recoverFromSdkAuthError(message: string): Promise<boolean> {
    if (this.authRecoveryPromise) {
      return this.authRecoveryPromise;
    }

    this.authRecoveryPromise = (async () => {
      this.lastAuthRecoveryAt = Date.now();
      const resumeNeeded =
        this.isPlaying && !this.userPaused && this.isSpotifyTarget(this.currentTrack);
      const resumePosMs = this.lastPositionMs;

      try {
        await spotifyService.getSdkAccessToken(true);
      } catch (err) {
        const errMsg = err instanceof Error && err.message ? err.message : message;
        this.handleFatalSdkAuthFailure(errMsg);
        return false;
      }

      if (!this.sdkConfigured) {
        return false;
      }

      this.stopTimers();
      this.sdkReady = false;
      this.sdkDeviceId = null;
      this.sdkError = null;
      this.forceNextSdkTokenRefresh = true;
      if (this.sdkPlayer) {
        try {
          this.sdkPlayer.disconnect();
        } catch {
          // Ignore disconnect errors during recovery
        }
        this.sdkPlayer = null;
        this.sdkPlayerConnected = false;
      }

      await this.ensureSdkInitialized();
      if (!this.sdkReady || !this.sdkDeviceId) {
        if (!this.sdkError) {
          this.handleFatalSdkAuthFailure(message);
        }
        return false;
      }

      if (resumeNeeded && this.currentTrack && !this.userPaused) {
        this.lastPositionMs = resumePosMs;
        this.hasStartedCurrentTrack = false;
        await this.play().catch((playErr) => {
          debugLogger.warn(
            'playback',
            'SpotifyAdapter:recovery',
            playErr instanceof Error ? playErr.message : 'Unable to resume after token refresh'
          );
        });
      }
      return true;
    })().finally(() => {
      this.authRecoveryPromise = null;
    });

    return this.authRecoveryPromise;
  }

  private createSdkPlayer(initEpoch: number): SpotifyWebPlayerInstance {
    if (!window.Spotify?.Player) {
      throw new Error('Spotify Web Playback SDK is not loaded');
    }
    const player = new window.Spotify.Player({
      name: 'Verlune Spatial Player',
      getOAuthToken: (cb) => {
        void this.provideSdkOAuthToken(cb);
      },
      volume: this.muted ? 0 : this.volume,
    });

    player.addListener('ready', ({ device_id }) => {
      if (this.sessionEpoch !== initEpoch || !this.sdkConfigured) return;
      this.sdkReady = true;
      this.sdkDeviceId = device_id;
      this.knownLocalSdkDeviceIds.add(device_id);
      if (this.preferredDeviceId && this.knownLocalSdkDeviceIds.has(this.preferredDeviceId)) {
        this.preferredDeviceId = device_id;
      }
      this.sdkError = null;
      debugLogger.implementation('SpotifyAdapter', 'Spotify Web Playback SDK ready', {
        hasDeviceId: Boolean(device_id),
      });
      connectionStatusStore.reportSource('spotify', {
        phase: this.isPlaying ? 'connected' : 'idle',
        label: this.isPlaying ? 'Connected' : 'Ready',
        detail: 'Spotify Web Playback SDK ready.',
        outputTarget: 'This Device',
        isRemoteOutput: false,
      });
      this.notifyReadyWaiters();
      this.emitStatus();
    });

    player.addListener('not_ready', () => {
      if (this.sessionEpoch !== initEpoch || !this.sdkConfigured) return;
      this.sdkReady = false;
      this.sdkDeviceId = null;
      debugLogger.warn('integration', 'SpotifyAdapter', 'Spotify Web Playback SDK device went offline');
      connectionStatusStore.reportSource('spotify', {
        phase: 'lost-connection',
        detail: 'Spotify Web Playback connection lost — retrying…',
        action: { kind: 'retry', label: 'Reconnect' },
      });
      this.emitStatus();
    });

    player.addListener('initialization_error', ({ message }) => {
      if (this.sessionEpoch !== initEpoch || !this.sdkConfigured) return;
      this.sdkReady = false;
      this.sdkError =
        window.self !== window.top
          ? `Browser preview iframe restricted Spotify DRM (${message}). Open Verlune in a new tab or select a Spotify Connect device.`
          : `Spotify SDK initialization failed: ${message}`;
      debugLogger.error('integration', 'SpotifyAdapter:init', this.sdkError);
      connectionStatusStore.reportSource('spotify', {
        phase: isMobileOrTabletDevice() ? 'no-device' : 'error',
        label: isMobileOrTabletDevice() ? 'Connect speaker' : 'SDK unavailable',
        detail: isMobileOrTabletDevice()
          ? 'Mobile browsers require Spotify Connect — open Spotify app on your phone or pick a speaker.'
          : this.sdkError,
        action: { kind: 'select-output', label: 'Choose Speaker' },
      });
      this.notifyReadyWaiters();
      this.emitStatus();
    });

    player.addListener('authentication_error', ({ message }) => {
      if (this.sessionEpoch !== initEpoch || !this.sdkConfigured) return;
      this.sdkReady = false;
      this.sdkDeviceId = null;
      const canAttemptRecovery =
        this.sdkConfigured && Date.now() - this.lastAuthRecoveryAt > 25_000;
      if (canAttemptRecovery) {
        debugLogger.warn(
          'integration',
          'SpotifyAdapter:auth',
          `Spotify authentication error (${message}); attempting automatic token refresh & reconnect`
        );
        connectionStatusStore.reportSource('spotify', {
          phase: 'retrying',
          detail: 'Refreshing Spotify session credentials…',
        });
        void this.recoverFromSdkAuthError(message);
        return;
      }
      this.handleFatalSdkAuthFailure(message);
    });

    player.addListener('account_error', ({ message }) => {
      if (this.sessionEpoch !== initEpoch || !this.sdkConfigured) return;
      this.sdkReady = false;
      this.sdkError = `Spotify Premium account required: ${message}`;
      debugLogger.warn('integration', 'SpotifyAdapter:account', this.sdkError);
      connectionStatusStore.reportSource('spotify', {
        phase: this.sdkConfigured ? 'error' : 'no-credentials',
        label: 'Premium required',
        detail: this.sdkError,
        action: { kind: 'sign-in-spotify', label: 'Account settings' },
      });
      this.notifyReadyWaiters();
      this.emitStatus();
    });

    player.addListener('playback_error', ({ message }) => {
      if (this.sessionEpoch !== initEpoch || !this.sdkConfigured) return;
      debugLogger.error('playback', 'SpotifyAdapter:playback', `Spotify playback error: ${message}`, undefined, {
        trackUri: this.currentTrack?.spotifyUri,
      });
      connectionStatusStore.reportSource('spotify', {
        phase: 'error',
        detail: `Spotify playback error: ${message}`,
        action: { kind: 'retry', label: 'Retry' },
      });
      if (this.currentTrack?.spotifyUri) {
        this.callbacks?.onError(`Spotify playback error: ${message}`);
      }
    });

    player.addListener('autoplay_failed', () => {
      if (this.sessionEpoch !== initEpoch || !this.sdkConfigured) return;
      this.stopTimers();
      this.isPlaying = false;
      this.hasConfirmedSdkPlayForTrack = false;
      const msg = 'Browser blocked Spotify autoplay. Tap Play again to enable audio.';
      debugLogger.warn('playback', 'SpotifyAdapter:autoplay', msg);
      connectionStatusStore.reportSource('spotify', {
        phase: 'audio-blocked',
        label: 'Tap for sound',
        detail: msg,
        action: { kind: 'unlock-audio', label: 'Tap to Play' },
      });
      this.callbacks?.onPlayStateChange?.(false);
      this.callbacks?.onError(msg);
    });

    player.addListener('player_state_changed', (state) => {
      if (this.sessionEpoch !== initEpoch || !this.sdkConfigured) return;
      if (!this.isSpotifyTarget(this.currentTrack)) return;

      const now = performance.now();
      const estimatedNowMs = this.getEstimatedPositionMs(now);

      if (!state) {
        // Some browsers emit a null state when single-track playback finishes and clears
        const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
        const reachedMs = Math.max(this.lastPositionMs, this.peakPositionMs, estimatedNowMs);
        if (
          this.hasStartedCurrentTrack &&
          !this.endedEmittedForTrack &&
          !this.userPaused &&
          durMs > 3000 &&
          reachedMs >= Math.max(1500, durMs - 6500)
        ) {
          this.handleTrackCompleted(durMs);
        }
        return;
      }

      const activeTrack = state.track_window?.current_track;
      const activeUri = activeTrack?.uri;
      const isContextPlayback = Boolean(this.currentTrack?.spotifyContextUri);

      if (!isContextPlayback && activeUri && this.currentTrack?.spotifyUri && activeUri !== this.currentTrack.spotifyUri) {
        // If Spotify moved the current track to previous_tracks (e.g. Autoplay) or finished near the tail,
        // treat the queued track as ended even if background-tab throttling delayed tickTimer.
        const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
        const prevUris =
          state.track_window?.previous_tracks?.map((t) => t?.uri).filter(Boolean) ?? [];
        const movedToPrevious = prevUris.includes(this.currentTrack.spotifyUri);
        const reachedMs = Math.max(this.lastPositionMs, this.peakPositionMs, estimatedNowMs);
        const playedEnoughForPrevious =
          this.hasConfirmedSdkPlayForTrack ||
          reachedMs > 1500 ||
          (this.activePlayWallStartedAt > 0 && now - this.activePlayWallStartedAt > 3500);

        if (
          this.hasStartedCurrentTrack &&
          !this.endedEmittedForTrack &&
          !this.userPaused &&
          durMs > 3000 &&
          ((movedToPrevious && playedEnoughForPrevious) ||
            reachedMs >= Math.max(1500, durMs - 6500))
        ) {
          this.handleTrackCompleted(durMs);
        }
        return;
      }

      let contextTrackChanged = false;
      if (isContextPlayback && activeTrack?.name && activeUri && activeUri !== this.liveContextTrackUri) {
        contextTrackChanged = Boolean(this.liveContextTrackUri);
        this.liveContextTrackUri = activeUri;
        this.endedEmittedForTrack = false;
        this.peakPositionMs = 0;
        this.activePlayBasePosMs = 0;
        this.activePlayWallStartedAt = now;
        const artistStr =
          activeTrack.artists?.map((a) => a.name).filter(Boolean).join(', ') ||
          this.currentTrack?.artist ||
          'Spotify';
        const coverStr = activeTrack.album?.images?.[0]?.url || this.currentTrack?.coverUrl || '';
        const durSec =
          activeTrack.duration_ms && activeTrack.duration_ms > 0
            ? Math.max(1, Math.round(activeTrack.duration_ms / 1000))
            : state.duration > 0
              ? Math.max(1, Math.round(state.duration / 1000))
              : this.currentTrack?.duration || 180;
        const parsedSpotifyId =
          activeTrack.id ||
          (activeUri.startsWith('spotify:track:') ? activeUri.split(':')[2] : undefined);
        this.callbacks?.onMetadataUpdate?.({
          title: activeTrack.name,
          artist: artistStr,
          album: activeTrack.album?.name || this.currentTrack?.spotifyContextTitle || this.currentTrack?.album || 'Spotify',
          coverUrl: coverStr,
          duration: durSec,
          spotifyUri: activeUri,
          spotifyId: parsedSpotifyId,
          lrcLyrics: '',
          audioProfile: undefined,
        });
      }

      const prevPos = contextTrackChanged ? 0 : this.lastPositionMs;
      const prevPeak = contextTrackChanged ? 0 : this.peakPositionMs;
      const prevPlaying = this.isPlaying;
      const nextDurationMs = state.duration || activeTrack?.duration_ms || this.lastDurationMs;
      if (nextDurationMs > 0) {
        this.lastDurationMs = nextDurationMs;
        this.callbacks?.onDurationChange(nextDurationMs / 1000);
      }

      // During transient startup buffering before playback has started on this track,
      // ignore initial { paused: true, position: 0 } frames.
      if (
        state.paused &&
        state.position === 0 &&
        prevPos === 0 &&
        prevPeak === 0 &&
        !this.hasConfirmedSdkPlayForTrack &&
        now < this.startupGraceUntil
      ) {
        return;
      }

      if (!state.paused || state.position > 0) {
        this.hasConfirmedSdkPlayForTrack = true;
      }

      // Ignore stale position snapshots immediately after a manual seek
      if (now >= this.ignoreStateSyncUntil || !state.paused) {
        const stampLagMs =
          !state.paused && typeof state.timestamp === 'number' && state.timestamp > 0
            ? Math.max(0, Math.min(450, Date.now() - state.timestamp))
            : 0;
        const compensatedPos = state.position + stampLagMs;
        if (!state.paused || state.position > 0 || prevPeak === 0) {
          this.lastPositionMs = compensatedPos;
          this.lastStateTimestamp = now;
          this.lastSdkStateSyncAt = now;
          this.callbacks?.onTimeUpdate(compensatedPos / 1000);
        }
        if ((!state.paused || state.position > 0) && compensatedPos > this.peakPositionMs) {
          this.peakPositionMs = compensatedPos;
        }
        if (!state.paused) {
          this.activePlayBasePosMs = compensatedPos;
          this.activePlayWallStartedAt = now;
        }
      }

      this.isPlaying = !state.paused;
      if (this.isPlaying) {
        this.clearTailVerifyTimer();
        this.scheduleEndProbeTimer();
      }

      const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
      const maxObservedPos = Math.max(
        prevPos,
        prevPeak,
        this.hasConfirmedSdkPlayForTrack ? estimatedNowMs : 0
      );
      const pausedAtStartReset =
        state.paused && state.position === 0 && maxObservedPos > 1500;
      const pausedAtTrackTail =
        state.paused &&
        durMs > 4000 &&
        state.position >= durMs - 3500 &&
        maxObservedPos > 1500;

      const endedNow =
        !this.endedEmittedForTrack &&
        !this.userPaused &&
        !contextTrackChanged &&
        (pausedAtStartReset || pausedAtTrackTail);

      if (endedNow) {
        this.handleTrackCompleted(durMs);
      } else {
        if (
          state.paused &&
          !this.userPaused &&
          !contextTrackChanged &&
          !this.endedEmittedForTrack &&
          durMs > 4000 &&
          state.position >= durMs - 7500 &&
          maxObservedPos > 1500
        ) {
          this.scheduleTailVerifyCheck(650);
        }
        if (
          prevPlaying !== this.isPlaying &&
          (this.hasStartedCurrentTrack || this.isPlaying)
        ) {
          this.callbacks?.onPlayStateChange?.(this.isPlaying);
        }
      }
    });

    this.sdkPlayer = player;
    this.sdkPlayerConnected = false;
    this.sdkError = null;
    return player;
  }

  async ensureSdkInitialized(): Promise<void> {
    if (!this.sdkConfigured) return;
    if (this.sdkPlayer && this.sdkReady && this.sdkDeviceId) return;
    if (this.initPromise && this.initPromiseEpoch === this.sessionEpoch) {
      return this.initPromise;
    }

    const initEpoch = this.sessionEpoch;
    this.initPromiseEpoch = initEpoch;
    let promise!: Promise<void>;
    promise = (async () => {
      try {
        if (!window.Spotify?.Player) {
          await loadSpotifySdkScript();
        }
        if (!window.Spotify?.Player || !this.sdkConfigured || this.sessionEpoch !== initEpoch) return;

        // Reuse an existing player cleanly: either one synchronously pre-created inside
        // prepareForUserGesture() (not yet connected — preserves activateElement()) or one
        // that temporarily went not_ready.
        if (this.sdkPlayer && !this.sdkError) {
          const waitMs = this.sdkPlayerConnected ? 3000 : 8000;
          const connected = await this.sdkPlayer.connect().catch(() => false);
          if (this.sessionEpoch !== initEpoch || !this.sdkConfigured) return;
          if (connected) {
            this.sdkPlayerConnected = true;
            await this.waitForSdkSignal(waitMs);
            if (this.sdkReady && this.sdkDeviceId) {
              return;
            }
          }
        }

        if (this.sdkPlayer) {
          try {
            this.sdkPlayer.disconnect();
          } catch {
            // Ignore disconnect error
          }
          this.sdkPlayer = null;
          this.sdkPlayerConnected = false;
        }

        const player = this.createSdkPlayer(initEpoch);
        const connected = await player.connect();
        if (this.sessionEpoch !== initEpoch || !this.sdkConfigured) return;
        if (!connected) {
          this.sdkPlayerConnected = false;
          if (!this.sdkError) {
            this.sdkError = 'Unable to connect Spotify Web Playback SDK';
            this.emitStatus();
          }
          return;
        }
        this.sdkPlayerConnected = true;
        // Wait for Spotify's 'ready' event with device_id before resolving so immediate Play calls succeed
        await this.waitForSdkSignal(8000);
      } catch (err) {
        if (this.sessionEpoch === initEpoch) {
          this.sdkError =
            err instanceof Error ? err.message : 'Unable to initialize Spotify Web Playback SDK';
          this.emitStatus();
        }
      } finally {
        this.notifyReadyWaiters();
        if (this.initPromise === promise) {
          this.initPromise = null;
        }
      }
    })();

    this.initPromise = promise;
    return promise;
  }

  private disconnectSdk(): void {
    this.sessionEpoch += 1;
    this.initPromise = null;
    this.sdkPlayerConnected = false;
    this.stopTimers();
    this.sdkReady = false;
    this.sdkDeviceId = null;
    this.sdkError = null;
    this.notifyReadyWaiters();
    if (this.sdkPlayer) {
      try {
        this.sdkPlayer.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.sdkPlayer = null;
    }
    this.emitStatus();
  }

  private clearTailVerifyTimer(): void {
    if (this.tailVerifyTimer !== null) {
      window.clearTimeout(this.tailVerifyTimer);
      this.tailVerifyTimer = null;
    }
  }

  private clearEndProbeTimer(): void {
    if (this.endProbeTimer !== null) {
      window.clearTimeout(this.endProbeTimer);
      this.endProbeTimer = null;
    }
  }

  private clearSdkPlayConfirmTimer(): void {
    if (this.sdkPlayConfirmTimer !== null) {
      window.clearTimeout(this.sdkPlayConfirmTimer);
      this.sdkPlayConfirmTimer = null;
    }
  }

  private stopTimers(): void {
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.clearTailVerifyTimer();
    this.clearEndProbeTimer();
    this.clearSdkPlayConfirmTimer();
  }

  private getEstimatedPositionMs(now = performance.now()): number {
    if (this.isPlaying && this.activePlayWallStartedAt > 0) {
      return Math.max(
        this.lastPositionMs,
        this.peakPositionMs,
        this.activePlayBasePosMs + Math.max(0, now - this.activePlayWallStartedAt)
      );
    }
    return Math.max(this.lastPositionMs, this.peakPositionMs);
  }

  private scheduleTailVerifyCheck(delayMs: number): void {
    this.clearTailVerifyTimer();
    const seq = this.loadSequence;
    this.tailVerifyTimer = window.setTimeout(() => {
      this.tailVerifyTimer = null;
      if (this.loadSequence !== seq || this.userPaused || this.endedEmittedForTrack) return;
      if (this.isLocalSdkActive) {
        void this.syncLocalSdkState();
      }
    }, delayMs);
  }

  private scheduleEndProbeTimer(): void {
    this.clearEndProbeTimer();
    if (!this.isPlaying || this.userPaused || this.endedEmittedForTrack) return;
    if (!this.isSpotifyTarget(this.currentTrack)) return;

    const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
    if (durMs <= 0) return;
    const estPos = this.getEstimatedPositionMs();
    const delayMs = Math.max(450, Math.min(durMs + 1000, durMs - estPos + 500));
    const seq = this.loadSequence;

    this.endProbeTimer = window.setTimeout(() => {
      this.endProbeTimer = null;
      if (this.loadSequence !== seq || this.userPaused || this.endedEmittedForTrack) return;
      if (!this.isSpotifyTarget(this.currentTrack)) return;

      if (this.isLocalSdkActive && this.sdkPlayer && this.sdkReady) {
        void this.syncLocalSdkState();
      } else {
        void this.pollConnectPlaybackState();
      }
    }, delayMs);
  }

  private handleTrackCompleted(durMs: number): void {
    if (this.endedEmittedForTrack) return;
    this.endedEmittedForTrack = true;
    this.isPlaying = false;
    this.hasStartedCurrentTrack = false;
    this.hasConfirmedSdkPlayForTrack = false;
    this.activePlayWallStartedAt = 0;
    this.activePlayBasePosMs = 0;
    this.peakPositionMs = 0;
    this.stopTimers();
    if (durMs > 0) {
      this.lastPositionMs = durMs;
      this.callbacks?.onTimeUpdate(durMs / 1000);
    }
    this.lastPositionMs = 0;
    this.callbacks?.onEnded();
  }

  private async syncLocalSdkState(): Promise<void> {
    if (!this.sdkPlayer || !this.sdkReady || !this.isSpotifyTarget(this.currentTrack)) return;
    const now = performance.now();
    if (now < this.ignoreStateSyncUntil) return;

    const seqAtCall = this.loadSequence;
    const state = await this.sdkPlayer.getCurrentState().catch(() => null);
    if (this.loadSequence !== seqAtCall || !this.isSpotifyTarget(this.currentTrack)) return;

    const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
    const estimatedNowMs = this.getEstimatedPositionMs(now);

    if (!state) {
      const reachedMs = Math.max(this.lastPositionMs, this.peakPositionMs, estimatedNowMs);
      if (
        this.hasStartedCurrentTrack &&
        !this.endedEmittedForTrack &&
        !this.userPaused &&
        durMs > 3000 &&
        reachedMs >= Math.max(1500, durMs - 6500)
      ) {
        this.handleTrackCompleted(durMs);
      }
      return;
    }

    const activeUri = state.track_window?.current_track?.uri;
    const isContextPlayback = Boolean(this.currentTrack?.spotifyContextUri);
    if (!isContextPlayback && activeUri && this.currentTrack?.spotifyUri && activeUri !== this.currentTrack.spotifyUri) {
      const prevUris =
        state.track_window?.previous_tracks?.map((t) => t?.uri).filter(Boolean) ?? [];
      const movedToPrevious = prevUris.includes(this.currentTrack.spotifyUri);
      const reachedMs = Math.max(this.lastPositionMs, this.peakPositionMs, estimatedNowMs);
      const playedEnoughForPrevious =
        this.hasConfirmedSdkPlayForTrack ||
        reachedMs > 1500 ||
        (this.activePlayWallStartedAt > 0 && now - this.activePlayWallStartedAt > 3500);
      if (
        this.hasStartedCurrentTrack &&
        !this.endedEmittedForTrack &&
        !this.userPaused &&
        durMs > 3000 &&
        ((movedToPrevious && playedEnoughForPrevious) ||
          reachedMs >= Math.max(1500, durMs - 6500))
      ) {
        this.handleTrackCompleted(durMs);
      }
      return;
    }

    const activeDur = state.duration || state.track_window?.current_track?.duration_ms || 0;
    if (activeDur > 0 && Math.abs(activeDur - this.lastDurationMs) > 250) {
      this.lastDurationMs = activeDur;
      this.callbacks?.onDurationChange(activeDur / 1000);
    }

    const resolvedDur = this.lastDurationMs || durMs;
    const prevPos = this.lastPositionMs;
    const maxObservedPos = Math.max(
      prevPos,
      this.peakPositionMs,
      this.hasConfirmedSdkPlayForTrack ? estimatedNowMs : 0
    );

    if (state.paused && !this.userPaused && !this.endedEmittedForTrack) {
      if (
        now < this.startupGraceUntil &&
        state.position === 0 &&
        !this.hasConfirmedSdkPlayForTrack &&
        this.peakPositionMs < 1500
      ) {
        // If Spotify Web SDK stalled paused at 0 right after playOnDevice without user pausing, nudge resume once
        if (
          this.hasStartedCurrentTrack &&
          this.isPlaying &&
          !this.startupResumeAttemptedForTrack &&
          now > this.startupGraceUntil - 1100
        ) {
          this.startupResumeAttemptedForTrack = true;
          void this.sdkPlayer.resume().catch(() => undefined);
        }
        return;
      }
      const atResetEnd =
        state.position === 0 &&
        (this.peakPositionMs > 1500 || (this.hasConfirmedSdkPlayForTrack && maxObservedPos > 1500));
      const atTailEnd =
        resolvedDur > 4000 &&
        state.position >= resolvedDur - 3500 &&
        (this.peakPositionMs > 1500 || maxObservedPos > 1500);
      if (atResetEnd || atTailEnd) {
        this.handleTrackCompleted(resolvedDur);
        return;
      }
      if (
        resolvedDur > 4000 &&
        state.position >= resolvedDur - 7500 &&
        maxObservedPos > 1500
      ) {
        this.scheduleTailVerifyCheck(650);
      }
    }

    if (!state.paused || state.position > 0) {
      this.hasConfirmedSdkPlayForTrack = true;
      this.clearSdkPlayConfirmTimer();
      connectionStatusStore.reportSource('spotify', {
        phase: 'connected',
        detail: `Playing "${this.currentTrack?.title || 'Spotify'}" on This Device`,
        outputTarget: 'This Device',
        isRemoteOutput: false,
      });
    }

    const stampLagMs =
      !state.paused && typeof state.timestamp === 'number' && state.timestamp > 0
        ? Math.max(0, Math.min(450, Date.now() - state.timestamp))
        : 0;
    const compensatedPos = state.position + stampLagMs;
    if ((!state.paused || state.position > 0 || this.peakPositionMs === 0) &&
        (state.paused || Math.abs(compensatedPos - this.lastPositionMs) > 160)) {
      this.lastPositionMs = compensatedPos;
      this.lastStateTimestamp = performance.now();
      this.callbacks?.onTimeUpdate(compensatedPos / 1000);
    }
    if ((!state.paused || state.position > 0) && compensatedPos > this.peakPositionMs) {
      this.peakPositionMs = compensatedPos;
    }
    if (!state.paused) {
      this.activePlayBasePosMs = compensatedPos;
      this.activePlayWallStartedAt = now;
    }
    this.isPlaying = !state.paused;
    if (this.isPlaying) {
      this.scheduleEndProbeTimer();
    }
  }

  private scheduleSdkPlayConfirmWatchdog(seq: number): void {
    this.clearSdkPlayConfirmTimer();
    this.sdkPlayConfirmTimer = window.setTimeout(() => {
      this.sdkPlayConfirmTimer = null;
      if (
        this.loadSequence !== seq ||
        this.userPaused ||
        !this.isPlaying ||
        !this.isLocalSdkActive ||
        this.hasConfirmedSdkPlayForTrack
      ) {
        return;
      }

      // Local Spotify Web Playback SDK never confirmed actual audio decoding (common on
      // mobile phone browsers where EME DRM fires 'ready' yet remains silent/paused at 0).
      void (async () => {
        try {
          const state = await this.sdkPlayer?.getCurrentState().catch(() => null);
          if (this.loadSequence !== seq || this.userPaused) return;
          if (state && (!state.paused || state.position > 0)) {
            this.hasConfirmedSdkPlayForTrack = true;
            connectionStatusStore.reportSource('spotify', {
              phase: 'connected',
              detail: `Playing "${this.currentTrack?.title || 'Spotify'}" on This Device`,
              outputTarget: 'This Device',
              isRemoteOutput: false,
            });
            return;
          }

          if (isMobileOrTabletDevice()) {
            const devices = await spotifyService.getDevices().catch(() => []);
            if (this.loadSequence !== seq || this.userPaused) return;
            const external = devices.filter(
              (d) => !d.is_restricted && Boolean(d.id) && d.id !== this.sdkDeviceId
            );
            const activeExternal = external.find((d) => d.is_active);
            if (activeExternal && this.currentTrack) {
              this.preferredDeviceId = activeExternal.id;
              this.activeTargetDeviceName = activeExternal.name;
              this.emitStatus();
              const playParams = this.currentTrack.spotifyContextUri
                ? {
                    contextUri: this.currentTrack.spotifyContextUri,
                    offsetUri: this.currentTrack.spotifyUri,
                    positionMs: Math.max(0, Math.floor(this.lastPositionMs)),
                  }
                : {
                    uris: this.currentTrack.spotifyUri ? [this.currentTrack.spotifyUri] : [],
                    positionMs: Math.max(0, Math.floor(this.lastPositionMs)),
                  };
              await spotifyService.playOnDevice({ deviceId: activeExternal.id, ...playParams });
              if (this.loadSequence !== seq || this.userPaused) return;
              this.isLocalSdkActive = false;
              this.startProgressTimers(true);
              connectionStatusStore.reportSource('spotify', {
                phase: 'connected',
                detail: `Playing via Spotify Connect on ${activeExternal.name}`,
                outputTarget: activeExternal.name,
                isRemoteOutput: true,
                action: { kind: 'select-output', label: 'Change Output' },
              });
              return;
            }
          }

          this.isPlaying = false;
          this.stopTimers();
          this.callbacks?.onPlayStateChange?.(false);
          const msg = isMobilePhoneDevice()
            ? 'Mobile browsers cannot decode Spotify DRM audio directly. Open the Spotify app on your phone or pick a Spotify Connect speaker.'
            : 'Spotify browser audio did not start — tap Play again or choose a Spotify Connect speaker.';
          connectionStatusStore.reportSource('spotify', {
            phase: isMobilePhoneDevice() ? 'no-device' : 'audio-blocked',
            label: isMobilePhoneDevice() ? 'No mobile audio' : 'Tap for sound',
            detail: msg,
            action: {
              kind: isMobilePhoneDevice() ? 'select-output' : 'unlock-audio',
              label: isMobilePhoneDevice() ? 'Choose Speaker' : 'Tap to Retry',
            },
          });
          this.callbacks?.onError(msg);
        } catch {
          // Ignore watchdog recovery errors
        }
      })();
    }, 4500);
  }

  private startProgressTimers(useConnectPolling: boolean): void {
    this.stopTimers();
    this.isLocalSdkActive = !useConnectPolling;
    this.lastStateTimestamp = performance.now();
    this.lastSdkStateSyncAt = 0;
    this.scheduleEndProbeTimer();

    this.tickTimer = window.setInterval(() => {
      if (!this.isPlaying || !this.isSpotifyTarget(this.currentTrack)) return;
      const now = performance.now();
      const elapsed = now - this.lastStateTimestamp;
      this.lastStateTimestamp = now;

      // Never fake-advance the progress bar while local Web Playback SDK has NOT confirmed
      // real DRM playback yet — prevents showing a moving timer with total silence on phones!
      if (this.isLocalSdkActive && !this.hasConfirmedSdkPlayForTrack) {
        // Hold at current position until SDK confirms unpaused playback
      } else {
        this.lastPositionMs += elapsed;
        if (this.hasConfirmedSdkPlayForTrack && this.lastPositionMs > this.peakPositionMs) {
          this.peakPositionMs = this.lastPositionMs;
        }
      }

      const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
      const clampedMs = durMs > 0 ? Math.min(durMs, this.lastPositionMs) : this.lastPositionMs;
      this.callbacks?.onTimeUpdate(clampedMs / 1000);

      // Periodically reconcile with local Spotify Web Playback SDK so progress never drifts ahead
      // and never prematurely cuts off the end of a track.
      if (this.isLocalSdkActive && this.sdkPlayer && this.sdkReady) {
        const nearEnd = durMs > 0 && clampedMs >= Math.max(0, durMs - 5000);
        const pastEnd = durMs > 0 && clampedMs >= durMs - 250;
        const syncInterval = pastEnd ? 250 : nearEnd ? 400 : 1200;
        if (now - this.lastSdkStateSyncAt >= syncInterval) {
          this.lastSdkStateSyncAt = now;
          void this.syncLocalSdkState();
        }
      }
    }, 250);

    if (useConnectPolling) {
      let lastPollAt = 0;
      this.pollTimer = window.setInterval(() => {
        if (!this.isSpotifyTarget(this.currentTrack) || this.endedEmittedForTrack) return;
        const now = performance.now();
        if (now < this.ignoreStateSyncUntil) return;

        const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
        const nearEnd = durMs > 0 && this.lastPositionMs >= Math.max(0, durMs - 6000);
        const minInterval = nearEnd ? 750 : 1500;
        if (now - lastPollAt < minInterval) return;
        lastPollAt = now;
        void this.pollConnectPlaybackState();
      }, 450);
    }
  }

  private async pollConnectPlaybackState(): Promise<void> {
    if (!this.isSpotifyTarget(this.currentTrack) || this.endedEmittedForTrack) return;
    if (performance.now() < this.ignoreStateSyncUntil) return;

    const seqAtCall = this.loadSequence;
    const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
    const expectedUri = this.currentTrack?.spotifyUri;
    const isContext = Boolean(this.currentTrack?.spotifyContextUri);
    const pollSentAt = performance.now();

    try {
      const snap = await spotifyService.getPlaybackState();
      const now = performance.now();
      const rttMs = Math.max(0, now - pollSentAt);
      if (this.loadSequence !== seqAtCall || !this.isSpotifyTarget(this.currentTrack) || this.endedEmittedForTrack) return;
      if (now < this.ignoreStateSyncUntil) return;

      const activeDur = snap.durationMs || durMs;
      const reachedMs = Math.max(this.lastPositionMs, this.peakPositionMs, this.getEstimatedPositionMs(now));

      if (!snap.active) {
        if (
          this.hasStartedCurrentTrack &&
          !this.userPaused &&
          activeDur > 3000 &&
          reachedMs >= Math.max(1500, activeDur - 6500)
        ) {
          this.handleTrackCompleted(activeDur);
        }
        return;
      }

      if (!isContext && expectedUri && snap.trackUri !== expectedUri) {
        if (
          this.hasStartedCurrentTrack &&
          !this.userPaused &&
          activeDur > 3000 &&
          reachedMs >= Math.max(1500, activeDur - 6500)
        ) {
          this.handleTrackCompleted(activeDur);
        }
        return;
      }

      if (isContext && snap.currentTrack && snap.trackUri && snap.trackUri !== this.liveContextTrackUri) {
        this.liveContextTrackUri = snap.trackUri;
        this.peakPositionMs = 0;
        this.activePlayBasePosMs = 0;
        this.activePlayWallStartedAt = now;
        const parsedSpotifyId =
          snap.currentTrack.spotifyId ||
          (snap.trackUri.startsWith('spotify:track:') ? snap.trackUri.split(':')[2] : undefined);
        this.callbacks?.onMetadataUpdate?.({
          title: snap.currentTrack.title,
          artist: snap.currentTrack.artist,
          album: snap.currentTrack.album,
          coverUrl: snap.currentTrack.coverUrl,
          duration: snap.currentTrack.duration,
          spotifyUri: snap.trackUri,
          spotifyId: parsedSpotifyId,
          spotifyArtistId: snap.currentTrack.spotifyArtistId,
          lrcLyrics: '',
          audioProfile: undefined,
        });
      }

      if (snap.durationMs > 0) {
        this.lastDurationMs = snap.durationMs;
        this.callbacks?.onDurationChange(snap.durationMs / 1000);
      }

      const prevPos = this.lastPositionMs;
      const resolvedDur = snap.durationMs || durMs;
      const maxObservedPos = Math.max(
        prevPos,
        this.peakPositionMs,
        this.hasConfirmedSdkPlayForTrack ? this.getEstimatedPositionMs(now) : 0
      );
      if (
        !snap.isPlaying &&
        !this.userPaused &&
        this.hasStartedCurrentTrack &&
        ((snap.progressMs === 0 && (this.peakPositionMs > 1500 || (this.hasConfirmedSdkPlayForTrack && maxObservedPos > 1500))) ||
          (resolvedDur > 4000 && snap.progressMs >= resolvedDur - 3500 && maxObservedPos > 1500))
      ) {
        this.handleTrackCompleted(resolvedDur);
        return;
      }

      if (snap.isPlaying || snap.progressMs > 0) {
        this.hasConfirmedSdkPlayForTrack = true;
        if (snap.isPlaying) {
          const targetLabel = this.activeTargetDeviceName || 'Spotify Connect';
          connectionStatusStore.reportSource('spotify', {
            phase: 'connected',
            detail: `Playing via Spotify Connect on ${targetLabel}`,
            outputTarget: targetLabel,
            isRemoteOutput: true,
            action: { kind: 'select-output', label: 'Change Output' },
          });
        }
      }

      const compensatedProgress = snap.isPlaying
        ? snap.progressMs + Math.min(350, rttMs * 0.5)
        : snap.progressMs;
      if (!snap.isPlaying || Math.abs(compensatedProgress - this.lastPositionMs) > 220) {
        this.lastPositionMs = compensatedProgress;
        this.lastStateTimestamp = performance.now();
        this.callbacks?.onTimeUpdate(compensatedProgress / 1000);
      }
      if ((snap.isPlaying || snap.progressMs > 0) && compensatedProgress > this.peakPositionMs) {
        this.peakPositionMs = compensatedProgress;
      }
      if (snap.isPlaying) {
        this.activePlayBasePosMs = compensatedProgress;
        this.activePlayWallStartedAt = now;
      }

      if (snap.isPlaying !== this.isPlaying) {
        this.isPlaying = snap.isPlaying;
        this.callbacks?.onPlayStateChange?.(snap.isPlaying);
      }
      if (this.isPlaying) {
        this.scheduleEndProbeTimer();
      }
      if (
        typeof snap.volumePercent === 'number' &&
        Number.isFinite(snap.volumePercent) &&
        performance.now() - this.lastInternalVolumeWriteAt > 1800
      ) {
        const remoteVol = Math.max(0, Math.min(1, snap.volumePercent / 100));
        const remoteMuted = remoteVol === 0;
        if (Math.abs(remoteVol - this.volume) > 0.015 || remoteMuted !== this.muted) {
          this.volume = remoteVol;
          this.muted = remoteMuted;
          this.callbacks?.onVolumeChange?.(remoteVol, remoteMuted);
        }
      }
    } catch (err) {
      if (isSpotifyAuthError(err)) {
        this.handleFatalSdkAuthFailure(
          err instanceof Error ? err.message : 'Spotify session expired'
        );
      }
    }
  }

  private isDeviceNotFoundError(err: unknown): boolean {
    if (!(err instanceof Error)) return false;
    return /device not found|no active device|404/i.test(err.message);
  }

  private async playWithDeviceRecovery(
    target: { deviceId: string; isLocalSdk: boolean },
    playParams: {
      uris?: string[];
      contextUri?: string;
      offsetUri?: string;
      positionMs?: number;
    },
    seq: number
  ): Promise<void> {
    let activeDeviceId = target.isLocalSdk ? (this.sdkDeviceId || target.deviceId) : target.deviceId;
    try {
      await spotifyService.playOnDevice({ deviceId: activeDeviceId, ...playParams });
      return;
    } catch (err) {
      if (isSpotifyTransientError(err)) {
        await new Promise<void>((r) => window.setTimeout(r, 350));
        if (this.loadSequence !== seq || this.userPaused) return;
        try {
          await spotifyService.playOnDevice({ deviceId: activeDeviceId, ...playParams });
          return;
        } catch (retryTransientErr) {
          if (!this.isDeviceNotFoundError(retryTransientErr)) throw retryTransientErr;
        }
      } else if (!this.isDeviceNotFoundError(err)) {
        throw err;
      }
    }

    // Retry the exact target device with progressive waits (handles Spotify Connect registration lag
    // of ~2-5s right after SDK 'ready' fires). Never fall back to an unselected external speaker!
    if (target.isLocalSdk) {
      const retryDelays = [350, 600, 900, 1200, 1500];
      for (let i = 0; i < retryDelays.length; i += 1) {
        connectionStatusStore.reportSource('spotify', {
          phase: 'retrying',
          attempt: i + 1,
          maxAttempts: retryDelays.length,
          detail: `Waiting for Spotify player registration (${i + 1}/${retryDelays.length})…`,
        });
        await new Promise<void>((r) => window.setTimeout(r, retryDelays[i]));
        if (this.loadSequence !== seq || this.userPaused) return;

        // Pick up any refreshed local SDK device_id or re-wait briefly if SDK blinked not_ready
        if (!this.sdkReady && this.sdkConfigured && !this.sdkError) {
          await this.waitForSdkSignal(1200);
          if (this.loadSequence !== seq || this.userPaused) return;
        }
        activeDeviceId = this.sdkDeviceId || activeDeviceId;

        try {
          if (i === 1 || i === 3) {
            await spotifyService.transferPlayback(activeDeviceId, false).catch(() => undefined);
            await new Promise<void>((r) => window.setTimeout(r, 180));
            if (this.loadSequence !== seq || this.userPaused) return;
          }
          await spotifyService.playOnDevice({ deviceId: activeDeviceId, ...playParams });
          return;
        } catch (retryErr) {
          if (!this.isDeviceNotFoundError(retryErr)) throw retryErr;
        }
      }
      const msg =
        'Verlune browser player is still connecting to Spotify. Press Play again in a moment, or choose a speaker from the Output menu.';
      connectionStatusStore.reportSource('spotify', {
        phase: 'no-device',
        detail: msg,
        action: { kind: 'select-output', label: 'Choose Speaker' },
      });
      throw new Error(msg);
    }

    const offlineMsg =
      'The selected Spotify Connect speaker is offline or asleep. Wake it up or choose another speaker from the Output menu.';
    connectionStatusStore.reportSource('spotify', {
      phase: 'no-device',
      detail: offlineMsg,
      action: { kind: 'select-output', label: 'Choose Speaker' },
    });
    throw new Error(offlineMsg);
  }

  private async resolveTargetDeviceId(): Promise<{
    deviceId: string;
    isLocalSdk: boolean;
    deviceName: string;
  }> {
    if (!this.sdkConfigured) {
      const msg = 'Sign in to Spotify to play Spotify tracks.';
      connectionStatusStore.reportSource('spotify', {
        phase: 'no-credentials',
        label: 'No credentials',
        detail: msg,
        action: { kind: 'sign-in-spotify', label: 'Sign in to Spotify' },
      });
      throw new Error(msg);
    }

    // 1. If the user explicitly selected an external speaker via the Output menu, honor that device.
    // If preferredDeviceId matches a current or previous local browser SDK session, treat it as local SDK.
    const preferredIsLocalSdk = Boolean(
      this.preferredDeviceId &&
        (this.preferredDeviceId === this.sdkDeviceId ||
          this.knownLocalSdkDeviceIds.has(this.preferredDeviceId))
    );

    if (this.preferredDeviceId && !preferredIsLocalSdk) {
      return {
        deviceId: this.preferredDeviceId,
        isLocalSdk: false,
        deviceName: this.activeTargetDeviceName || 'Spotify Connect Speaker',
      };
    }

    // 2. Otherwise use the local browser SDK (works on desktop & Android Chrome/tablets).
    if (this.sdkReady && this.sdkDeviceId) {
      return { deviceId: this.sdkDeviceId, isLocalSdk: true, deviceName: 'This Device' };
    }

    if (
      this.sdkConfigured &&
      this.sdkError &&
      !/premium account required|iframe restricted/i.test(this.sdkError) &&
      Date.now() - this.lastAuthRecoveryAt > 25_000
    ) {
      this.sdkError = null;
    }

    if (this.sdkConfigured && !this.sdkError) {
      await Promise.race([
        this.ensureSdkInitialized(),
        new Promise<void>((r) => window.setTimeout(r, isMobileOrTabletDevice() ? 7000 : 9000)),
      ]);
      if (this.sdkReady && this.sdkDeviceId) {
        return { deviceId: this.sdkDeviceId, isLocalSdk: true, deviceName: 'This Device' };
      }
    }

    // 3. On mobile/tablet browsers or when browser SDK initialization failed, look for an
    // active Spotify Connect device and clearly report its exact name to the user.
    if (this.sdkConfigured && (isMobileOrTabletDevice() || Boolean(this.sdkError))) {
      try {
        const devices = await spotifyService.getDevices();
        const controllable = devices.filter((d) => !d.is_restricted && Boolean(d.id));
        const fallbackDevice =
          controllable.find((d) => d.is_active) ||
          (isMobileOrTabletDevice() ? controllable[0] : undefined);
        if (fallbackDevice) {
          this.activeTargetDeviceName = fallbackDevice.name;
          this.emitStatus();
          return {
            deviceId: fallbackDevice.id,
            isLocalSdk: false,
            deviceName: fallbackDevice.name,
          };
        }
      } catch {
        // Ignore device discovery errors and surface actionable error below
      }
    }

    if (isMobileOrTabletDevice()) {
      const mobileMsg =
        'Spotify web playback is not supported in mobile phone browsers. Open the Spotify app on your phone (or pick a speaker in Output) and tap Play again.';
      connectionStatusStore.reportSource('spotify', {
        phase: 'no-device',
        label: 'No active device',
        detail: mobileMsg,
        action: { kind: 'select-output', label: 'Choose Speaker' },
      });
      throw new Error(mobileMsg);
    }

    const desktopMsg =
      this.sdkError ||
      'Spotify browser player is not ready on this device. Open Verlune in a supported browser tab or select a speaker via the Speaker icon.';
    connectionStatusStore.reportSource('spotify', {
      phase: 'no-device',
      label: 'Player not ready',
      detail: desktopMsg,
      action: { kind: 'select-output', label: 'Choose Speaker' },
    });
    throw new Error(desktopMsg);
  }

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    this.loadSequence += 1;
    this.stopTimers();

    if (!this.isSpotifyTarget(track)) {
      if (this.isSpotifyTarget(this.currentTrack) && this.isPlaying) {
        this.stop();
      }
      this.currentTrack = track;
      this.callbacks = callbacks;
      this.liveContextTrackUri = null;
      await this.sharedAudio.load(track, callbacks);
      this.onGraphChange?.();
      return;
    }

    // Never await pause() when switching between Spotify tracks; playOnDevice() replaces
    // the active stream atomically and avoiding pre-pause prevents delayed paused:true races.
    this.currentTrack = track;
    this.callbacks = callbacks;
    this.liveContextTrackUri = null;
    this.isPlaying = false;
    this.userPaused = false;
    this.hasStartedCurrentTrack = false;
    this.hasConfirmedSdkPlayForTrack = false;
    this.startupResumeAttemptedForTrack = false;
    this.endedEmittedForTrack = false;
    this.lastPositionMs = 0;
    this.peakPositionMs = 0;
    this.activePlayWallStartedAt = 0;
    this.activePlayBasePosMs = 0;
    this.startupGraceUntil = performance.now() + 3000;
    this.lastDurationMs = track.duration * 1000;

    callbacks.onTimeUpdate(0);
    callbacks.onDurationChange(track.duration);
    this.onGraphChange?.();

    if (this.sdkConfigured && (!this.sdkReady || !this.sdkDeviceId) && !this.sdkError) {
      void this.ensureSdkInitialized();
    }
  }

  async play(): Promise<void> {
    if (!this.currentTrack) return;
    if (!this.isSpotifyTarget(this.currentTrack)) {
      await this.sharedAudio.play();
      return;
    }

    const seq = this.loadSequence;
    const track = this.currentTrack;
    this.userPaused = false;
    this.endedEmittedForTrack = false;
    this.startupGraceUntil = performance.now() + 2600;

    connectionStatusStore.reportSource('spotify', {
      phase: 'connecting',
      detail: `Connecting Spotify for "${track.title}"…`,
    });

    const { deviceId, isLocalSdk, deviceName } = await this.resolveTargetDeviceId();
    if (this.loadSequence !== seq || this.userPaused) return;
    this.activeTargetDeviceName = deviceName;

    const durMs = this.lastDurationMs || track.duration * 1000;
    if (durMs > 0 && this.lastPositionMs >= durMs - 1000) {
      this.lastPositionMs = 0;
      this.peakPositionMs = 0;
      this.hasStartedCurrentTrack = false;
      this.hasConfirmedSdkPlayForTrack = false;
    }

    if (isLocalSdk && this.sdkPlayer) {
      try {
        await this.sdkPlayer.activateElement?.();
      } catch {
        // Ignore
      }
    }

    const buildPlayParams = () =>
      track.spotifyContextUri
        ? {
            contextUri: track.spotifyContextUri,
            offsetUri: track.spotifyUri,
            positionMs: Math.max(0, Math.floor(this.lastPositionMs)),
          }
        : {
            uris: track.spotifyUri ? [track.spotifyUri] : [],
            positionMs: Math.max(0, Math.floor(this.lastPositionMs)),
          };

    if (this.hasStartedCurrentTrack && isLocalSdk && this.sdkPlayer) {
      let resumedCleanly = false;
      try {
        const sdkState = await this.sdkPlayer.getCurrentState().catch(() => null);
        const stateUri = sdkState?.track_window?.current_track?.uri;
        const uriMatches =
          Boolean(sdkState) &&
          (Boolean(track.spotifyContextUri) || !track.spotifyUri || stateUri === track.spotifyUri);
        if (uriMatches) {
          await this.sdkPlayer.resume();
          resumedCleanly = true;
        }
      } catch {
        resumedCleanly = false;
      }

      if (!resumedCleanly) {
        await this.playWithDeviceRecovery({ deviceId, isLocalSdk }, buildPlayParams(), seq);
        this.hasStartedCurrentTrack = true;
      }
    } else {
      await this.playWithDeviceRecovery({ deviceId, isLocalSdk }, buildPlayParams(), seq);
      this.hasStartedCurrentTrack = true;
    }

    if (this.loadSequence !== seq || this.userPaused) return;
    if (isLocalSdk && this.sdkPlayer) {
      try {
        this.lastInternalVolumeWriteAt = performance.now();
        void this.sdkPlayer.setVolume(this.muted ? 0 : this.volume).catch(() => undefined);
      } catch {
        // Ignore volume sync errors
      }
    }
    const startedNow = performance.now();
    this.isPlaying = true;
    this.activePlayBasePosMs = this.lastPositionMs;
    this.activePlayWallStartedAt = startedNow;
    this.startupGraceUntil = startedNow + 2200;
    this.startProgressTimers(!isLocalSdk);

    if (isLocalSdk) {
      if (this.hasConfirmedSdkPlayForTrack) {
        connectionStatusStore.reportSource('spotify', {
          phase: 'connected',
          detail: `Playing "${track.title}" on This Device`,
          outputTarget: 'This Device',
          isRemoteOutput: false,
        });
      } else {
        connectionStatusStore.reportSource('spotify', {
          phase: 'connecting',
          detail: `Starting Spotify audio for "${track.title}"…`,
          outputTarget: 'This Device',
          isRemoteOutput: false,
        });
        this.scheduleSdkPlayConfirmWatchdog(seq);
      }
    } else {
      connectionStatusStore.reportSource('spotify', {
        phase: 'connected',
        detail: `Playing via Spotify Connect on ${deviceName}`,
        outputTarget: deviceName,
        isRemoteOutput: true,
        action: { kind: 'select-output', label: 'Change Output' },
      });
    }
  }

  async nextTrack(): Promise<void> {
    if (!this.isSpotifyTarget(this.currentTrack)) return;
    if (
      this.sdkPlayer &&
      this.sdkReady &&
      (!this.preferredDeviceId || this.preferredDeviceId === this.sdkDeviceId) &&
      typeof this.sdkPlayer.nextTrack === 'function'
    ) {
      await this.sdkPlayer.nextTrack();
    } else if (this.preferredDeviceId) {
      await spotifyService.skipNext(this.preferredDeviceId);
    }
  }

  async previousTrack(): Promise<void> {
    if (!this.isSpotifyTarget(this.currentTrack)) return;
    if (
      this.sdkPlayer &&
      this.sdkReady &&
      (!this.preferredDeviceId || this.preferredDeviceId === this.sdkDeviceId) &&
      typeof this.sdkPlayer.previousTrack === 'function'
    ) {
      await this.sdkPlayer.previousTrack();
    } else if (this.preferredDeviceId) {
      await spotifyService.skipPrevious(this.preferredDeviceId);
    }
  }

  pause(): void {
    if (!this.isSpotifyTarget(this.currentTrack)) {
      this.sharedAudio.pause();
      return;
    }

    this.userPaused = true;
    this.isPlaying = false;
    this.activePlayWallStartedAt = 0;
    this.stopTimers();

    if (
      this.sdkPlayer &&
      this.sdkReady &&
      (!this.preferredDeviceId || this.preferredDeviceId === this.sdkDeviceId)
    ) {
      void this.sdkPlayer.pause().catch(() => undefined);
    } else if (this.preferredDeviceId) {
      void spotifyService
        .pausePlayback(this.preferredDeviceId)
        .catch(() => undefined);
    }
  }

  stop(): void {
    this.loadSequence += 1;
    this.stopTimers();
    if (this.isSpotifyTarget(this.currentTrack) && this.isPlaying) {
      this.userPaused = true;
      this.isPlaying = false;
      if (
        this.sdkPlayer &&
        this.sdkReady &&
        (!this.preferredDeviceId || this.preferredDeviceId === this.sdkDeviceId)
      ) {
        void this.sdkPlayer.pause().catch(() => undefined);
      } else if (this.preferredDeviceId) {
        void spotifyService
          .pausePlayback(this.preferredDeviceId)
          .catch(() => undefined);
      }
    }
    this.isPlaying = false;
    this.hasStartedCurrentTrack = false;
    this.hasConfirmedSdkPlayForTrack = false;
    this.activePlayWallStartedAt = 0;
    this.activePlayBasePosMs = 0;
    this.peakPositionMs = 0;
  }

  seek(seconds: number): void {
    if (!this.currentTrack) return;
    if (!this.isSpotifyTarget(this.currentTrack)) {
      this.sharedAudio.seek(seconds);
      return;
    }

    const durSec = this.getDuration() || this.currentTrack.duration;
    const clampedSec = Math.max(0, Math.min(durSec, seconds));
    const ms = Math.max(0, Math.floor(clampedSec * 1000));
    const now = performance.now();
    this.endedEmittedForTrack = false;
    this.lastPositionMs = ms;
    this.peakPositionMs = ms;
    this.activePlayBasePosMs = ms;
    if (this.isPlaying) {
      this.activePlayWallStartedAt = now;
    }
    this.lastStateTimestamp = now;
    this.ignoreStateSyncUntil = now + 900;
    this.callbacks?.onTimeUpdate(ms / 1000);
    if (this.isPlaying) {
      this.scheduleEndProbeTimer();
    }

    if (this.hasStartedCurrentTrack) {
      if (this.sdkPlayer && this.sdkReady && this.isLocalSdkDeviceId(this.preferredDeviceId)) {
        void this.sdkPlayer.seek(ms).catch(() => undefined);
      } else if (this.preferredDeviceId) {
        void spotifyService
          .seekPlayback(ms, this.preferredDeviceId)
          .catch(() => undefined);
      }
    }
  }

  private enqueueRemoteVolumeWrite(percent: number, deviceId: string): void {
    const clampedPercent = Math.max(0, Math.min(100, Math.round(percent)));
    this.pendingRemoteVolume = { percent: clampedPercent, deviceId };
    if (this.remoteVolumeFlushPromise) return;

    this.remoteVolumeFlushPromise = (async () => {
      try {
        while (this.pendingRemoteVolume) {
          await new Promise<void>((r) => window.setTimeout(r, 60));
          const next = this.pendingRemoteVolume;
          this.pendingRemoteVolume = null;
          if (!next) break;
          this.lastInternalVolumeWriteAt = performance.now();
          try {
            await spotifyService.setVolume(next.percent, next.deviceId);
          } catch (err) {
            if (isSpotifyAuthError(err)) {
              this.handleFatalSdkAuthFailure(
                err instanceof Error ? err.message : 'Spotify session expired'
              );
              continue;
            }
            const rawMsg = err instanceof Error ? err.message : 'Unable to adjust speaker volume';
            const now = performance.now();
            if (now - this.lastVolumeErrorToastAt > 4000) {
              this.lastVolumeErrorToastAt = now;
              if (/disallow|cannot control|403|restricted/i.test(rawMsg)) {
                this.onVolumeError?.(
                  'This Spotify Connect speaker controls volume from its own hardware buttons or Google Home app.'
                );
              } else if (/not found|no active|404/i.test(rawMsg)) {
                this.onVolumeError?.(
                  'Start or wake playback on the Spotify Connect speaker before adjusting its volume.'
                );
              } else {
                this.onVolumeError?.(`Spotify Connect volume: ${rawMsg}`);
              }
            }
          }
        }
      } finally {
        this.remoteVolumeFlushPromise = null;
      }
    })();
  }

  setRemoteConnectVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = Boolean(muted);
    this.lastInternalVolumeWriteAt = performance.now();
    if (!this.sdkConfigured || !this.preferredDeviceId) return;
    if (this.isLocalSdkDeviceId(this.preferredDeviceId)) return;
    const effective = this.muted ? 0 : this.volume;
    this.enqueueRemoteVolumeWrite(effective * 100, this.preferredDeviceId);
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    this.lastInternalVolumeWriteAt = performance.now();

    if (!this.isSpotifyTarget(this.currentTrack)) {
      this.sharedAudio.setVolume(volume, muted);
      return;
    }

    const effective = muted ? 0 : this.volume;
    if (this.sdkPlayer && this.sdkReady && this.isLocalSdkDeviceId(this.preferredDeviceId)) {
      void this.sdkPlayer.setVolume(effective).catch(() => undefined);
    } else if (this.sdkConfigured && this.preferredDeviceId) {
      this.enqueueRemoteVolumeWrite(effective * 100, this.preferredDeviceId);
    }
  }

  getAnalyserNode(): AnalyserNode | null {
    if (this.isSpotifyTarget(this.currentTrack)) {
      // Return live tab-captured FFT AnalyserNode when enabled; otherwise DRM blocks direct element tap
      return this.isTabCaptureActive() ? this.tabCaptureAnalyser : null;
    }
    return this.sharedAudio.getAnalyserNode();
  }

  getCurrentTime(): number {
    if (this.isSpotifyTarget(this.currentTrack)) {
      return this.lastPositionMs / 1000;
    }
    return this.sharedAudio.getCurrentTime();
  }

  getDuration(): number {
    if (this.isSpotifyTarget(this.currentTrack)) {
      return this.lastDurationMs > 0 ? this.lastDurationMs / 1000 : this.currentTrack?.duration || 0;
    }
    return this.sharedAudio.getDuration();
  }

  dispose(): void {
    this.pendingRemoteVolume = null;
    if (this.unsubBridge) {
      this.unsubBridge();
      this.unsubBridge = null;
    }
    this.stopTabAudioCaptureInternal(false);
    if (this.tabCaptureCtx && this.tabCaptureCtx.state !== 'closed') {
      void this.tabCaptureCtx.close().catch(() => undefined);
      this.tabCaptureCtx = null;
    }
    this.disconnectSdk();
  }
}
