import { debugLogger } from '../services/debugLogger';
import { liveAudioBridge } from '../services/liveAudioBridge';
import { spotifyService } from '../services/spotifyService';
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
  if (sdkScriptPromise) {
    return sdkScriptPromise;
  }

  sdkScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://sdk.scdn.co/spotify-player.js"]'
    );

    const timeout = window.setTimeout(() => {
      reject(new Error('Timed out loading Spotify Web Playback SDK'));
    }, 8000);

    const prevCallback = window.onSpotifyWebPlaybackSDKReady;
    window.onSpotifyWebPlaybackSDKReady = () => {
      window.clearTimeout(timeout);
      prevCallback?.();
      resolve();
    };

    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://sdk.scdn.co/spotify-player.js';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        sdkScriptPromise = null;
        reject(new Error('Failed to load Spotify Web Playback SDK script'));
      };
      document.head.appendChild(script);
    }
  });

  return sdkScriptPromise;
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
  private readyWaiters = new Set<() => void>();

  private currentTrack: Track | null = null;
  private callbacks: PlaybackCallbacks | null = null;
  private onStatusChange: ((status: SpotifyAdapterStatus) => void) | null = null;
  private onGraphChange: (() => void) | null = null;

  private volume = 0.8;
  private muted = false;
  private lastInternalVolumeWriteAt = 0;
  private isPlaying = false;
  private userPaused = false;
  private hasStartedCurrentTrack = false;
  private lastPositionMs = 0;
  private lastDurationMs = 0;
  private lastStateTimestamp = 0;
  private endedEmittedForTrack = false;
  private liveContextTrackUri: string | null = null;
  private ignoreStateSyncUntil = 0;
  private startupGraceUntil = 0;
  private isLocalSdkActive = false;
  private lastSdkStateSyncAt = 0;
  private tickTimer: number | null = null;
  private pollTimer: number | null = null;
  private loadSequence = 0;

  private tabCaptureCtx: AudioContext | null = null;
  private tabCaptureStream: MediaStream | null = null;
  private tabCaptureSource: MediaStreamAudioSourceNode | null = null;
  private tabCaptureAnalyser: AnalyserNode | null = null;
  private unsubBridge: (() => void) | null = null;
  private lastBridgeActive = false;

  constructor(sharedAudio: LocalWebAudioAdapter) {
    this.sharedAudio = sharedAudio;
    this.lastBridgeActive = liveAudioBridge.isBridgeCaptureActive();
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
    this.sdkConfigured = configured;
    if (configured) {
      void this.ensureSdkInitialized();
    } else {
      this.disconnectSdk();
    }
  }

  isConfigured(): boolean {
    return this.sdkConfigured;
  }

  setPreferredDeviceId(deviceId: string | null): void {
    this.preferredDeviceId = deviceId;
    const isLocalSdkDevice =
      !deviceId || deviceId === this.sdkDeviceId || this.knownLocalSdkDeviceIds.has(deviceId);
    if (!isLocalSdkDevice && this.isTabCaptureActive()) {
      this.stopTabAudioCapture();
      return;
    }
    this.emitStatus();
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

  async ensureSdkInitialized(): Promise<void> {
    if (!this.sdkConfigured) return;
    if (this.sdkPlayer && this.sdkReady && this.sdkDeviceId) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        await loadSpotifySdkScript();
        if (!window.Spotify?.Player || !this.sdkConfigured) return;

        // If an existing healthy player only went temporarily not_ready, give it a chance
        // to reconnect cleanly instead of tearing down its EME session & forcing re-registration.
        if (this.sdkPlayer && !this.sdkError) {
          const reconnected = await this.sdkPlayer.connect().catch(() => false);
          if (reconnected) {
            await this.waitForSdkSignal(2200);
            if (this.sdkReady && this.sdkDeviceId) {
              return;
            }
          }
        }

        if (this.sdkPlayer) {
          this.sdkPlayer.disconnect();
          this.sdkPlayer = null;
        }

        const player = new window.Spotify.Player({
          name: 'Verlune Spatial Player',
          getOAuthToken: (cb) => {
            void spotifyService
              .getSdkAccessToken()
              .then((token) => cb(token))
              .catch(() => cb(''));
          },
          volume: this.muted ? 0 : this.volume,
        });

        player.addListener('ready', ({ device_id }) => {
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
          this.notifyReadyWaiters();
          this.emitStatus();
        });

        player.addListener('not_ready', () => {
          this.sdkReady = false;
          this.sdkDeviceId = null;
          debugLogger.warn('integration', 'SpotifyAdapter', 'Spotify Web Playback SDK device went offline');
          this.emitStatus();
        });

        player.addListener('initialization_error', ({ message }) => {
          this.sdkReady = false;
          this.sdkError =
            window.self !== window.top
              ? `Browser preview iframe restricted Spotify DRM (${message}). Open Verlune in a new tab or select a Spotify Connect device.`
              : `Spotify SDK initialization failed: ${message}`;
          debugLogger.error('integration', 'SpotifyAdapter:init', this.sdkError);
          this.notifyReadyWaiters();
          this.emitStatus();
        });

        player.addListener('authentication_error', ({ message }) => {
          this.sdkReady = false;
          this.sdkError = `Spotify authentication error: ${message}`;
          debugLogger.error('integration', 'SpotifyAdapter:auth', this.sdkError);
          this.notifyReadyWaiters();
          this.emitStatus();
        });

        player.addListener('account_error', ({ message }) => {
          this.sdkReady = false;
          this.sdkError = `Spotify Premium account required: ${message}`;
          debugLogger.warn('integration', 'SpotifyAdapter:account', this.sdkError);
          this.notifyReadyWaiters();
          this.emitStatus();
        });

        player.addListener('playback_error', ({ message }) => {
          debugLogger.error('playback', 'SpotifyAdapter:playback', `Spotify playback error: ${message}`, undefined, {
            trackUri: this.currentTrack?.spotifyUri,
          });
          if (this.currentTrack?.spotifyUri) {
            this.callbacks?.onError(`Spotify playback error: ${message}`);
          }
        });

        player.addListener('player_state_changed', (state) => {
          if (!this.isSpotifyTarget(this.currentTrack)) return;

          if (!state) {
            // Some browsers emit a null state when single-track playback finishes and clears
            const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
            if (
              this.hasStartedCurrentTrack &&
              !this.endedEmittedForTrack &&
              !this.userPaused &&
              durMs > 3000 &&
              this.lastPositionMs >= Math.max(1500, durMs - 3000)
            ) {
              this.handleTrackCompleted(durMs);
            }
            return;
          }

          const activeTrack = state.track_window?.current_track;
          const activeUri = activeTrack?.uri;
          const isContextPlayback = Boolean(this.currentTrack?.spotifyContextUri);

          if (!isContextPlayback && activeUri && this.currentTrack?.spotifyUri && activeUri !== this.currentTrack.spotifyUri) {
            // If Spotify auto-advanced past a queued single track at the end of playback, treat as ended
            const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
            if (
              this.hasStartedCurrentTrack &&
              !this.endedEmittedForTrack &&
              !this.userPaused &&
              durMs > 3000 &&
              this.lastPositionMs >= Math.max(1500, durMs - 3500)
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

          const now = performance.now();
          const prevPos = contextTrackChanged ? 0 : this.lastPositionMs;
          const prevPlaying = this.isPlaying;
          const nextDurationMs = state.duration || activeTrack?.duration_ms || this.lastDurationMs;
          if (nextDurationMs > 0) {
            this.lastDurationMs = nextDurationMs;
            this.callbacks?.onDurationChange(nextDurationMs / 1000);
          }

          // During transient startup buffering, ignore initial { paused: true, position: 0 } frames
          if (
            state.paused &&
            state.position === 0 &&
            prevPos === 0 &&
            now < this.startupGraceUntil
          ) {
            return;
          }

          // Ignore stale position snapshots immediately after a manual seek
          if (now >= this.ignoreStateSyncUntil || !state.paused) {
            const stampLagMs =
              !state.paused && typeof state.timestamp === 'number' && state.timestamp > 0
                ? Math.max(0, Math.min(450, Date.now() - state.timestamp))
                : 0;
            const compensatedPos = state.position + stampLagMs;
            this.lastPositionMs = compensatedPos;
            this.lastStateTimestamp = now;
            this.lastSdkStateSyncAt = now;
            this.callbacks?.onTimeUpdate(compensatedPos / 1000);
          }

          this.isPlaying = !state.paused;

          const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
          const pausedAtStartReset = state.paused && state.position === 0 && prevPos > 1500;
          const pausedAtTrackTail =
            state.paused &&
            durMs > 4000 &&
            state.position >= durMs - 1800 &&
            prevPos > 1500;

          const endedNow =
            !this.endedEmittedForTrack &&
            !this.userPaused &&
            !contextTrackChanged &&
            (pausedAtStartReset || pausedAtTrackTail);

          if (endedNow) {
            this.handleTrackCompleted(durMs);
          } else if (
            prevPlaying !== this.isPlaying &&
            (this.hasStartedCurrentTrack || this.isPlaying)
          ) {
            this.callbacks?.onPlayStateChange?.(this.isPlaying);
          }
        });

        this.sdkPlayer = player;
        const connected = await player.connect();
        if (!connected && !this.sdkError) {
          this.sdkError = 'Unable to connect Spotify Web Playback SDK';
          this.emitStatus();
          return;
        }
        // Wait for Spotify's 'ready' event with device_id before resolving so immediate Play calls succeed
        await this.waitForSdkSignal(4500);
      } catch (err) {
        this.sdkError =
          err instanceof Error ? err.message : 'Unable to initialize Spotify Web Playback SDK';
        this.emitStatus();
      } finally {
        this.notifyReadyWaiters();
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  private disconnectSdk(): void {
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

  private stopTimers(): void {
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private handleTrackCompleted(durMs: number): void {
    if (this.endedEmittedForTrack) return;
    this.endedEmittedForTrack = true;
    this.isPlaying = false;
    this.hasStartedCurrentTrack = false;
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

    const state = await this.sdkPlayer.getCurrentState().catch(() => null);
    if (!this.isSpotifyTarget(this.currentTrack)) return;

    const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
    if (!state) {
      if (
        this.hasStartedCurrentTrack &&
        !this.endedEmittedForTrack &&
        !this.userPaused &&
        durMs > 3000 &&
        this.lastPositionMs >= Math.max(1500, durMs - 2500)
      ) {
        this.handleTrackCompleted(durMs);
      }
      return;
    }

    const activeUri = state.track_window?.current_track?.uri;
    const isContextPlayback = Boolean(this.currentTrack?.spotifyContextUri);
    if (!isContextPlayback && activeUri && this.currentTrack?.spotifyUri && activeUri !== this.currentTrack.spotifyUri) {
      return;
    }

    const activeDur = state.duration || state.track_window?.current_track?.duration_ms || 0;
    if (activeDur > 0 && Math.abs(activeDur - this.lastDurationMs) > 250) {
      this.lastDurationMs = activeDur;
      this.callbacks?.onDurationChange(activeDur / 1000);
    }

    const resolvedDur = this.lastDurationMs || durMs;
    const prevPos = this.lastPositionMs;

    if (state.paused && !this.userPaused && !this.endedEmittedForTrack) {
      if (now < this.startupGraceUntil && state.position === 0 && prevPos < 1500) {
        return;
      }
      const atResetEnd = state.position === 0 && prevPos > 1500;
      const atTailEnd = resolvedDur > 4000 && state.position >= resolvedDur - 1800 && prevPos > 1500;
      if (atResetEnd || atTailEnd) {
        this.handleTrackCompleted(resolvedDur);
        return;
      }
    }

    const stampLagMs =
      !state.paused && typeof state.timestamp === 'number' && state.timestamp > 0
        ? Math.max(0, Math.min(450, Date.now() - state.timestamp))
        : 0;
    const compensatedPos = state.position + stampLagMs;
    if (state.paused || Math.abs(compensatedPos - this.lastPositionMs) > 160) {
      this.lastPositionMs = compensatedPos;
      this.lastStateTimestamp = performance.now();
      this.callbacks?.onTimeUpdate(compensatedPos / 1000);
    }
    this.isPlaying = !state.paused;
  }

  private startProgressTimers(useConnectPolling: boolean): void {
    this.stopTimers();
    this.isLocalSdkActive = !useConnectPolling;
    this.lastStateTimestamp = performance.now();
    this.lastSdkStateSyncAt = 0;

    this.tickTimer = window.setInterval(() => {
      if (!this.isPlaying || !this.isSpotifyTarget(this.currentTrack)) return;
      const now = performance.now();
      const elapsed = now - this.lastStateTimestamp;
      this.lastStateTimestamp = now;

      // Avoid running timer ahead of local Web Playback SDK before first DRM frame decrypts;
      // on Spotify Connect advance smoothly right away without freezing for the first poll interval.
      if (this.isLocalSdkActive && this.lastPositionMs === 0 && now < this.startupGraceUntil - 1300) {
        // Brief 900ms startup buffer window for local Web Playback SDK initialization
      } else {
        this.lastPositionMs += elapsed;
      }

      const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
      const clampedMs = durMs > 0 ? Math.min(durMs, this.lastPositionMs) : this.lastPositionMs;
      this.callbacks?.onTimeUpdate(clampedMs / 1000);

      // Periodically reconcile with local Spotify Web Playback SDK so progress never drifts ahead
      // and never prematurely cuts off the end of a track.
      if (this.isLocalSdkActive && this.sdkPlayer && this.sdkReady) {
        const nearEnd = durMs > 0 && clampedMs >= Math.max(0, durMs - 5000);
        const syncInterval = nearEnd ? 400 : 1200;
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

        const expectedUri = this.currentTrack?.spotifyUri;
        const isContext = Boolean(this.currentTrack?.spotifyContextUri);
        const pollSentAt = performance.now();
        void spotifyService
          .getPlaybackState()
          .then((snap) => {
            const rttMs = Math.max(0, performance.now() - pollSentAt);
            if (!this.isSpotifyTarget(this.currentTrack) || this.endedEmittedForTrack) return;
            if (performance.now() < this.ignoreStateSyncUntil) return;

            const activeDur = snap.durationMs || durMs;
            if (!snap.active) {
              if (
                this.hasStartedCurrentTrack &&
                !this.userPaused &&
                activeDur > 3000 &&
                this.lastPositionMs >= Math.max(1500, activeDur - 3500)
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
                this.lastPositionMs >= Math.max(1500, activeDur - 4000)
              ) {
                this.handleTrackCompleted(activeDur);
              }
              return;
            }

            if (isContext && snap.currentTrack && snap.trackUri && snap.trackUri !== this.liveContextTrackUri) {
              this.liveContextTrackUri = snap.trackUri;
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
            if (
              !snap.isPlaying &&
              !this.userPaused &&
              this.hasStartedCurrentTrack &&
              ((snap.progressMs === 0 && prevPos > 1500) ||
                (resolvedDur > 4000 && snap.progressMs >= resolvedDur - 1800 && prevPos > 1500))
            ) {
              this.handleTrackCompleted(resolvedDur);
              return;
            }

            const compensatedProgress = snap.isPlaying
              ? snap.progressMs + Math.min(350, rttMs * 0.5)
              : snap.progressMs;
            if (!snap.isPlaying || Math.abs(compensatedProgress - this.lastPositionMs) > 220) {
              this.lastPositionMs = compensatedProgress;
              this.lastStateTimestamp = performance.now();
              this.callbacks?.onTimeUpdate(compensatedProgress / 1000);
            }

            if (snap.isPlaying !== this.isPlaying) {
              this.isPlaying = snap.isPlaying;
              this.callbacks?.onPlayStateChange?.(snap.isPlaying);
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
          })
          .catch(() => undefined);
      }, 450);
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
      if (!this.isDeviceNotFoundError(err)) throw err;
    }

    // Retry the exact target device with progressive waits (handles Spotify Connect registration lag
    // of ~2-5s right after SDK 'ready' fires). Never fall back to an unselected external speaker!
    if (target.isLocalSdk) {
      const retryDelays = [350, 600, 900, 1200, 1500];
      for (let i = 0; i < retryDelays.length; i += 1) {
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
      throw new Error(
        'Verlune browser player is still connecting to Spotify. Press Play again in a moment, or choose a speaker from the Output menu.'
      );
    }

    throw new Error(
      'The selected Spotify Connect speaker is offline or asleep. Wake it up or choose another speaker from the Output menu.'
    );
  }

  private async resolveTargetDeviceId(): Promise<{ deviceId: string; isLocalSdk: boolean }> {
    // 1. If the user explicitly selected an external speaker via the Output menu, honor that device.
    // If preferredDeviceId matches a current or previous local browser SDK session, treat it as local SDK.
    const preferredIsLocalSdk = Boolean(
      this.preferredDeviceId &&
        (this.preferredDeviceId === this.sdkDeviceId ||
          this.knownLocalSdkDeviceIds.has(this.preferredDeviceId))
    );

    if (this.preferredDeviceId && !preferredIsLocalSdk) {
      return { deviceId: this.preferredDeviceId, isLocalSdk: false };
    }

    // 2. Otherwise use ONLY the local browser SDK.
    if (this.sdkReady && this.sdkDeviceId) {
      return { deviceId: this.sdkDeviceId, isLocalSdk: true };
    }

    if (this.sdkConfigured && !this.sdkError) {
      await Promise.race([
        this.ensureSdkInitialized(),
        new Promise<void>((r) => window.setTimeout(r, 5000)),
      ]);
      if (this.sdkReady && this.sdkDeviceId) {
        return { deviceId: this.sdkDeviceId, isLocalSdk: true };
      }
    }

    throw new Error(
      this.sdkError ||
        'Spotify browser player is not ready on this device. Open Verlune in a supported browser tab or select a speaker via the Speaker icon.'
    );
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
    this.endedEmittedForTrack = false;
    this.lastPositionMs = 0;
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

    const { deviceId, isLocalSdk } = await this.resolveTargetDeviceId();
    if (this.loadSequence !== seq || this.userPaused) return;

    const durMs = this.lastDurationMs || track.duration * 1000;
    if (durMs > 0 && this.lastPositionMs >= durMs - 1000) {
      this.lastPositionMs = 0;
      this.hasStartedCurrentTrack = false;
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
    this.isPlaying = true;
    this.startupGraceUntil = performance.now() + 2200;
    this.startProgressTimers(!isLocalSdk);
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
    this.endedEmittedForTrack = false;
    this.lastPositionMs = ms;
    this.lastStateTimestamp = performance.now();
    this.ignoreStateSyncUntil = performance.now() + 900;
    this.callbacks?.onTimeUpdate(ms / 1000);

    if (this.hasStartedCurrentTrack) {
      if (
        this.sdkPlayer &&
        this.sdkReady &&
        (!this.preferredDeviceId || this.preferredDeviceId === this.sdkDeviceId)
      ) {
        void this.sdkPlayer.seek(ms).catch(() => undefined);
      } else if (this.preferredDeviceId) {
        void spotifyService
          .seekPlayback(ms, this.preferredDeviceId)
          .catch(() => undefined);
      }
    }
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
    if (
      this.sdkPlayer &&
      this.sdkReady &&
      (!this.preferredDeviceId || this.preferredDeviceId === this.sdkDeviceId)
    ) {
      void this.sdkPlayer.setVolume(effective).catch(() => undefined);
    } else if (this.isPlaying && this.preferredDeviceId) {
      void spotifyService
        .setVolume(effective * 100, this.preferredDeviceId)
        .catch(() => undefined);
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
