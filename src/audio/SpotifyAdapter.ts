import { debugLogger } from '../services/debugLogger';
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
  private sdkError: string | null = null;
  private preferredDeviceId: string | null = null;
  private initPromise: Promise<void> | null = null;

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
  private tickTimer: number | null = null;
  private pollTimer: number | null = null;
  private loadSequence = 0;

  private tabCaptureCtx: AudioContext | null = null;
  private tabCaptureStream: MediaStream | null = null;
  private tabCaptureSource: MediaStreamAudioSourceNode | null = null;
  private tabCaptureAnalyser: AnalyserNode | null = null;

  constructor(sharedAudio: LocalWebAudioAdapter) {
    this.sharedAudio = sharedAudio;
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
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function'
    );
  }

  isTabCaptureActive(): boolean {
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
    const isExternalConnect = Boolean(deviceId && deviceId !== this.sdkDeviceId);
    if (isExternalConnect && this.isTabCaptureActive()) {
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
    if (!this.isTabCaptureSupported()) {
      throw new Error('Live tab audio capture is not supported in this browser.');
    }
    if (this.isTabCaptureActive()) {
      return true;
    }

    const constraints = {
      video: true,
      audio: {
        suppressLocalAudioPlayback: false,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
    } as unknown as DisplayMediaStreamOptions;

    const stream = await navigator.mediaDevices.getDisplayMedia(constraints);

    // Stop the mandatory video track immediately so only audio stays active
    stream.getVideoTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore stop errors
      }
    });

    const audioTrack = stream.getAudioTracks()[0];
    if (!audioTrack) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error(
        'No audio track shared. Select this browser tab and enable "Share tab audio".'
      );
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.tabCaptureCtx || this.tabCaptureCtx.state === 'closed') {
      this.tabCaptureCtx = new AudioCtx();
    }
    if (this.tabCaptureCtx.state === 'suspended') {
      await this.tabCaptureCtx.resume();
    }

    this.stopTabAudioCaptureInternal(false);

    const audioOnlyStream = new MediaStream([audioTrack]);
    const source = this.tabCaptureCtx.createMediaStreamSource(audioOnlyStream);
    const analyser = this.tabCaptureCtx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.32;
    // Connect only to analyser (never destination) so tab audio never doubles/echoes
    source.connect(analyser);

    this.tabCaptureStream = audioOnlyStream;
    this.tabCaptureSource = source;
    this.tabCaptureAnalyser = analyser;

    audioTrack.addEventListener(
      'ended',
      () => {
        this.stopTabAudioCapture();
      },
      { once: true }
    );

    this.emitStatus();
    this.onGraphChange?.();
    return true;
  }

  private stopTabAudioCaptureInternal(notify: boolean): void {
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

    if (notify && hadAnalyser) {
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

  async ensureSdkInitialized(): Promise<void> {
    if (!this.sdkConfigured) return;
    if (this.sdkPlayer && this.sdkReady) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        await loadSpotifySdkScript();
        if (!window.Spotify?.Player || !this.sdkConfigured) return;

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
          this.sdkError = null;
          debugLogger.implementation('SpotifyAdapter', 'Spotify Web Playback SDK ready', {
            hasDeviceId: Boolean(device_id),
          });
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
          this.emitStatus();
        });

        player.addListener('authentication_error', ({ message }) => {
          this.sdkReady = false;
          this.sdkError = `Spotify authentication error: ${message}`;
          debugLogger.error('integration', 'SpotifyAdapter:auth', this.sdkError);
          this.emitStatus();
        });

        player.addListener('account_error', ({ message }) => {
          this.sdkReady = false;
          this.sdkError = `Spotify Premium account required: ${message}`;
          debugLogger.warn('integration', 'SpotifyAdapter:account', this.sdkError);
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
          if (!state || !this.isSpotifyTarget(this.currentTrack)) return;
          const activeTrack = state.track_window?.current_track;
          const activeUri = activeTrack?.uri;
          const isContextPlayback = Boolean(this.currentTrack?.spotifyContextUri);

          if (!isContextPlayback && activeUri && this.currentTrack?.spotifyUri && activeUri !== this.currentTrack.spotifyUri) {
            return;
          }

          if (isContextPlayback && activeTrack?.name && activeUri && activeUri !== this.liveContextTrackUri) {
            this.liveContextTrackUri = activeUri;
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
            this.callbacks?.onMetadataUpdate?.({
              title: activeTrack.name,
              artist: artistStr,
              album: activeTrack.album?.name || this.currentTrack?.spotifyContextTitle || this.currentTrack?.album || 'Spotify',
              coverUrl: coverStr,
              duration: durSec,
              spotifyUri: activeUri,
            });
          }

          const prevPos = this.lastPositionMs;
          const prevPlaying = this.isPlaying;
          this.lastPositionMs = state.position;
          this.lastDurationMs = state.duration || activeTrack?.duration_ms || this.lastDurationMs;
          this.lastStateTimestamp = performance.now();
          this.isPlaying = !state.paused;

          if (this.lastDurationMs > 0) {
            this.callbacks?.onDurationChange(this.lastDurationMs / 1000);
          }
          this.callbacks?.onTimeUpdate(state.position / 1000);

          const endedNow =
            !this.endedEmittedForTrack &&
            !this.userPaused &&
            state.paused &&
            state.position === 0 &&
            prevPos > 1500;

          if (endedNow) {
            this.endedEmittedForTrack = true;
            this.isPlaying = false;
            this.stopTimers();
            this.callbacks?.onEnded();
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
        }
      } catch (err) {
        this.sdkError =
          err instanceof Error ? err.message : 'Unable to initialize Spotify Web Playback SDK';
        this.emitStatus();
      } finally {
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

  private startProgressTimers(useConnectPolling: boolean): void {
    this.stopTimers();
    this.lastStateTimestamp = performance.now();

    this.tickTimer = window.setInterval(() => {
      if (!this.isPlaying || !this.isSpotifyTarget(this.currentTrack)) return;
      const now = performance.now();
      const elapsed = now - this.lastStateTimestamp;
      this.lastStateTimestamp = now;
      this.lastPositionMs += elapsed;

      const durMs = this.lastDurationMs || (this.currentTrack?.duration || 0) * 1000;
      if (durMs > 0 && this.lastPositionMs >= durMs) {
        this.lastPositionMs = durMs;
        this.callbacks?.onTimeUpdate(durMs / 1000);
        if (!this.endedEmittedForTrack) {
          this.endedEmittedForTrack = true;
          this.isPlaying = false;
          this.stopTimers();
          this.callbacks?.onEnded();
        }
        return;
      }

      this.callbacks?.onTimeUpdate(this.lastPositionMs / 1000);
    }, 250);

    if (useConnectPolling) {
      this.pollTimer = window.setInterval(() => {
        if (!this.isPlaying || !this.isSpotifyTarget(this.currentTrack)) return;
        const expectedUri = this.currentTrack?.spotifyUri;
        const isContext = Boolean(this.currentTrack?.spotifyContextUri);
        void spotifyService
          .getPlaybackState()
          .then((snap) => {
            if (!snap.active) return;
            if (!isContext && expectedUri && snap.trackUri !== expectedUri) return;

            if (isContext && snap.currentTrack && snap.trackUri && snap.trackUri !== this.liveContextTrackUri) {
              this.liveContextTrackUri = snap.trackUri;
              this.callbacks?.onMetadataUpdate?.({
                title: snap.currentTrack.title,
                artist: snap.currentTrack.artist,
                album: snap.currentTrack.album,
                coverUrl: snap.currentTrack.coverUrl,
                duration: snap.currentTrack.duration,
                spotifyUri: snap.trackUri,
                spotifyArtistId: snap.currentTrack.spotifyArtistId,
              });
            }

            this.lastPositionMs = snap.progressMs;
            this.lastStateTimestamp = performance.now();
            if (snap.durationMs > 0) {
              this.lastDurationMs = snap.durationMs;
              this.callbacks?.onDurationChange(snap.durationMs / 1000);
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
      }, 2500);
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
    }
  ): Promise<void> {
    try {
      await spotifyService.playOnDevice({ deviceId: target.deviceId, ...playParams });
      return;
    } catch (err) {
      if (!this.isDeviceNotFoundError(err)) throw err;
    }

    // Retry local Web Playback SDK after short delay (Spotify backend registration lag after ready event)
    if (target.isLocalSdk) {
      for (const delayMs of [500, 900]) {
        await new Promise<void>((r) => window.setTimeout(r, delayMs));
        try {
          await spotifyService.transferPlayback(target.deviceId, false).catch(() => undefined);
          await spotifyService.playOnDevice({ deviceId: target.deviceId, ...playParams });
          return;
        } catch (retryErr) {
          if (!this.isDeviceNotFoundError(retryErr)) throw retryErr;
        }
      }
    }

    // Fallback: clear stale preferredDeviceId and resolve an online, non-restricted device
    if (!target.isLocalSdk && this.preferredDeviceId === target.deviceId) {
      this.preferredDeviceId = null;
      this.emitStatus();
    }

    const devices = await spotifyService.getDevices().catch(() => []);
    const fallback =
      devices.find((d) => d.id && d.id !== target.deviceId && d.is_active && !d.is_restricted) ||
      devices.find((d) => d.id && d.id !== target.deviceId && !d.is_restricted) ||
      (this.sdkReady && this.sdkDeviceId && this.sdkDeviceId !== target.deviceId
        ? { id: this.sdkDeviceId }
        : null);

    if (fallback?.id) {
      await spotifyService.playOnDevice({ deviceId: fallback.id, ...playParams });
      return;
    }

    throw new Error(
      'Spotify device not found or offline. Ensure your target Spotify Connect device is awake, or select Verlune Spatial Player.'
    );
  }

  private async resolveTargetDeviceId(): Promise<{ deviceId: string; isLocalSdk: boolean }> {
    if (this.preferredDeviceId) {
      if (this.preferredDeviceId === this.sdkDeviceId && this.sdkReady) {
        return { deviceId: this.preferredDeviceId, isLocalSdk: true };
      }
      return { deviceId: this.preferredDeviceId, isLocalSdk: false };
    }

    if (this.sdkReady && this.sdkDeviceId) {
      return { deviceId: this.sdkDeviceId, isLocalSdk: true };
    }

    // Attempt SDK init briefly if configured
    if (this.sdkConfigured && !this.sdkError) {
      await Promise.race([
        this.ensureSdkInitialized(),
        new Promise<void>((r) => window.setTimeout(r, 2000)),
      ]);
      if (this.sdkReady && this.sdkDeviceId) {
        return { deviceId: this.sdkDeviceId, isLocalSdk: true };
      }
    }

    // Fallback: look for an active or available Spotify Connect device
    const devices = await spotifyService.getDevices();
    const chosen = devices.find((d) => d.is_active && !d.is_restricted) ||
      devices.find((d) => !d.is_restricted);
    if (chosen?.id) {
      return { deviceId: chosen.id, isLocalSdk: chosen.id === this.sdkDeviceId };
    }

    throw new Error(
      this.sdkError ||
        'No active Spotify playback device found. Open Verlune in a new browser tab or open Spotify on your phone/desktop.'
    );
  }

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    this.loadSequence += 1;
    this.stopTimers();

    if (!this.isSpotifyTarget(track)) {
      this.currentTrack = track;
      this.callbacks = callbacks;
      this.liveContextTrackUri = null;
      await this.sharedAudio.load(track, callbacks);
      this.onGraphChange?.();
      return;
    }

    // Pause any active remote/SDK stream before loading new track
    if (this.isSpotifyTarget(this.currentTrack) && this.isPlaying) {
      try {
        if (this.sdkPlayer && this.sdkReady && (!this.preferredDeviceId || this.preferredDeviceId === this.sdkDeviceId)) {
          await this.sdkPlayer.pause();
        } else {
          await spotifyService.pausePlayback(this.preferredDeviceId ?? undefined);
        }
      } catch {
        // Ignore pause error on track switch
      }
    }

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

    if (this.sdkConfigured && !this.sdkReady && !this.sdkError) {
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

    const { deviceId, isLocalSdk } = await this.resolveTargetDeviceId();
    if (this.loadSequence !== seq) return;

    if (isLocalSdk && this.sdkPlayer) {
      try {
        await this.sdkPlayer.activateElement?.();
      } catch {
        // Ignore
      }
    }

    if (this.hasStartedCurrentTrack && isLocalSdk && this.sdkPlayer) {
      try {
        await this.sdkPlayer.resume();
      } catch (err) {
        if (!this.isDeviceNotFoundError(err)) throw err;
        await this.playWithDeviceRecovery(
          { deviceId, isLocalSdk },
          track.spotifyContextUri
            ? {
                contextUri: track.spotifyContextUri,
                offsetUri: track.spotifyUri,
                positionMs: Math.max(0, Math.floor(this.lastPositionMs)),
              }
            : {
                uris: [track.spotifyUri!],
                positionMs: Math.max(0, Math.floor(this.lastPositionMs)),
              }
        );
      }
    } else if (track.spotifyContextUri) {
      await this.playWithDeviceRecovery(
        { deviceId, isLocalSdk },
        {
          contextUri: track.spotifyContextUri,
          offsetUri: track.spotifyUri,
          positionMs: Math.max(0, Math.floor(this.lastPositionMs)),
        }
      );
      this.hasStartedCurrentTrack = true;
    } else {
      await this.playWithDeviceRecovery(
        { deviceId, isLocalSdk },
        {
          uris: [track.spotifyUri!],
          positionMs: Math.max(0, Math.floor(this.lastPositionMs)),
        }
      );
      this.hasStartedCurrentTrack = true;
    }

    if (this.loadSequence !== seq) return;
    this.isPlaying = true;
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
    } else {
      await spotifyService.skipNext(this.preferredDeviceId ?? this.sdkDeviceId ?? undefined);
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
    } else {
      await spotifyService.skipPrevious(this.preferredDeviceId ?? this.sdkDeviceId ?? undefined);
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
    } else {
      void spotifyService
        .pausePlayback(this.preferredDeviceId ?? this.sdkDeviceId ?? undefined)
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
      } else {
        void spotifyService
          .pausePlayback(this.preferredDeviceId ?? this.sdkDeviceId ?? undefined)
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
    const ms = Math.max(0, Math.min(durSec * 1000, Math.floor(seconds * 1000)));
    this.lastPositionMs = ms;
    this.lastStateTimestamp = performance.now();
    this.callbacks?.onTimeUpdate(ms / 1000);

    if (this.hasStartedCurrentTrack) {
      if (
        this.sdkPlayer &&
        this.sdkReady &&
        (!this.preferredDeviceId || this.preferredDeviceId === this.sdkDeviceId)
      ) {
        void this.sdkPlayer.seek(ms).catch(() => undefined);
      } else {
        void spotifyService
          .seekPlayback(ms, this.preferredDeviceId ?? this.sdkDeviceId ?? undefined)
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
    this.stopTabAudioCaptureInternal(false);
    if (this.tabCaptureCtx && this.tabCaptureCtx.state !== 'closed') {
      void this.tabCaptureCtx.close().catch(() => undefined);
      this.tabCaptureCtx = null;
    }
    this.disconnectSdk();
  }
}
