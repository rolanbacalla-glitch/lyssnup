import type { SynthProfile, Track } from '../types/media';
import { encodePcm16ToWavBlob } from '../utils/universalAudioTranscoder';

export type CastConnectionState =
  | 'NO_DEVICES_AVAILABLE'
  | 'NOT_CONNECTED'
  | 'CONNECTING'
  | 'CONNECTED';

export interface GoogleCastStatus {
  sdkLoaded: boolean;
  isAvailable: boolean;
  isConnected: boolean;
  castState: CastConnectionState;
  deviceName: string;
  sessionId: string;
  receiverAppId: string;
  isMediaLoaded: boolean;
  isRemotePaused: boolean;
  remoteCurrentTime: number;
  remoteDuration: number;
  remoteVolume: number;
  remoteMuted: boolean;
  activeCastTrackId: string | null;
  statusMessage: string;
}

export interface GoogleCastTransportCallbacks {
  onStatusChange?: (status: GoogleCastStatus) => void;
  onRemoteTimeUpdate?: (seconds: number) => void;
  onRemoteDurationChange?: (seconds: number) => void;
  onRemotePlayStateChange?: (isPlaying: boolean) => void;
  onRemoteVolumeChange?: (volume: number, muted: boolean) => void;
  onRemoteTrackEnded?: () => void;
  onError?: (message: string) => void;
}

// Minimal TypeScript declarations for Google Cast Web Sender CAF SDK (`cast_sender.js?loadCastFramework=1`)
interface CastSenderWindow extends Window {
  __onGCastApiAvailable?: (isAvailable: boolean) => void;
  chrome?: {
    cast?: {
      AutoJoinPolicy: {
        TAB_AND_ORIGIN_SCOPED: string;
        ORIGIN_SCOPED: string;
      };
      Volume: new (level?: number, muted?: boolean) => { level: number; muted: boolean };
      Image: new (url: string) => { url: string };
      media: {
        DEFAULT_MEDIA_RECEIVER_APP_ID: string;
        StreamType: {
          BUFFERED: string;
          LIVE: string;
          OTHER: string;
        };
        MetadataType: {
          MUSIC_TRACK: number;
          GENERIC: number;
        };
        MediaInfo: new (contentId: string, contentType: string) => {
          contentId: string;
          contentType: string;
          streamType: string;
          duration?: number;
          metadata?: unknown;
        };
        MusicTrackMediaMetadata: new () => {
          metadataType: number;
          title?: string;
          artist?: string;
          albumName?: string;
          albumArtist?: string;
          trackNumber?: number;
          discNumber?: number;
          images?: { url: string }[];
        };
        LoadRequest: new (mediaInfo: unknown) => {
          autoplay: boolean;
          currentTime: number;
        };
      };
    };
  };
  cast?: {
    framework?: {
      CastContextEventType: {
        CAST_STATE_CHANGED: string;
        SESSION_STATE_CHANGED: string;
      };
      RemotePlayerEventType: {
        IS_CONNECTED_CHANGED: string;
        IS_PAUSED_CHANGED: string;
        CURRENT_TIME_CHANGED: string;
        DURATION_CHANGED: string;
        VOLUME_LEVEL_CHANGED: string;
        IS_MUTED_CHANGED: string;
        IS_MEDIA_LOADED_CHANGED: string;
        PLAYER_STATE_CHANGED: string;
      };
      CastState: {
        NO_DEVICES_AVAILABLE: CastConnectionState;
        NOT_CONNECTED: CastConnectionState;
        CONNECTING: CastConnectionState;
        CONNECTED: CastConnectionState;
      };
      SessionState: {
        SESSION_STARTED: string;
        SESSION_RESUMED: string;
        SESSION_ENDED: string;
        SESSION_START_FAILED: string;
      };
      CastContext: {
        getInstance: () => {
          setOptions: (options: {
            receiverApplicationId: string;
            autoJoinPolicy: string;
            resumeSavedSession?: boolean;
          }) => void;
          getCastState: () => CastConnectionState;
          getCurrentSession: () => {
            getSessionId: () => string;
            getCastDevice: () => {
              friendlyName?: string;
              modelName?: string;
            };
            loadMedia: (req: unknown) => Promise<string | undefined>;
            endSession: (stopCasting: boolean) => void;
          } | null;
          requestSession: () => Promise<string | undefined>;
          endCurrentSession: (stopCasting: boolean) => void;
          addEventListener: (type: string, handler: (event: unknown) => void) => void;
        };
      };
      RemotePlayer: new () => {
        isConnected: boolean;
        isMediaLoaded: boolean;
        isPaused: boolean;
        currentTime: number;
        duration: number;
        volumeLevel: number;
        isMuted: boolean;
        playerState: string | null;
      };
      RemotePlayerController: new (player: unknown) => {
        playOrPause: () => void;
        stop: () => void;
        seek: () => void;
        setVolumeLevel: () => void;
        muteOrUnmute: () => void;
        addEventListener: (type: string, handler: (event: unknown) => void) => void;
      };
    };
  };
}

const CAST_SDK_SCRIPT_URL =
  'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';

function toAbsoluteUrl(urlOrPath: string): string {
  if (!urlOrPath) return '';
  if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
    return urlOrPath;
  }
  if (typeof window === 'undefined') return urlOrPath;
  return new URL(urlOrPath, window.location.origin).toString();
}

function inferMimeTypeForTrack(track: Track): string {
  const fmt = (track.format || '').toUpperCase();
  const streamLower = (track.streamUrl || '').split('?')[0].toLowerCase();
  if (streamLower.endsWith('.m3u8') || fmt.includes('HLS')) {
    return 'application/x-mpegurl';
  }
  if (fmt.includes('FLAC') || streamLower.endsWith('.flac')) {
    return 'audio/flac';
  }
  if (fmt.includes('WAV') || fmt.includes('PCM') || streamLower.endsWith('.wav')) {
    return 'audio/wav';
  }
  if (fmt.includes('AAC') || fmt.includes('M4A') || fmt.includes('ALAC') || streamLower.endsWith('.aac') || streamLower.endsWith('.m4a')) {
    return 'audio/mp4';
  }
  if (fmt.includes('OGG') || fmt.includes('VORBIS') || streamLower.endsWith('.ogg')) {
    return 'audio/ogg';
  }
  if (fmt.includes('OPUS') || streamLower.endsWith('.opus')) {
    return 'audio/ogg';
  }
  return 'audio/mpeg';
}

/**
 * Renders a track's SynthProfile offline into a standard 16-bit Stereo RIFF WAVE Blob
 * so curated ambient/synth tracks without an external stream URL can be cast cleanly
 * to any Google Cast receiver on the user's network.
 */
async function renderSynthProfileToWavBlob(
  profile: SynthProfile,
  durationSeconds: number
): Promise<Blob> {
  const sampleRate = 44100;
  const renderSeconds = Math.max(12, Math.min(90, Math.round(durationSeconds || 45)));
  const totalFrames = sampleRate * renderSeconds;

  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  const offline = new OfflineCtx(2, totalFrames, sampleRate);
  const masterBus = offline.createGain();
  masterBus.gain.setValueAtTime(0.04, 0);
  masterBus.gain.exponentialRampToValueAtTime(0.55, 0.25);
  masterBus.gain.setValueAtTime(0.55, Math.max(0.5, renderSeconds - 1.5));
  masterBus.gain.linearRampToValueAtTime(0.01, renderSeconds);

  const lowpass = offline.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = Math.max(2600, profile.filterBaseHz * 3.4);
  lowpass.Q.value = 0.85;

  lowpass.connect(masterBus);
  masterBus.connect(offline.destination);

  profile.chordRatios.forEach((ratio, index) => {
    const osc = offline.createOscillator();
    const voiceGain = offline.createGain();
    osc.type =
      index === 0
        ? 'sine'
        : profile.waveform === 'sine'
          ? 'triangle'
          : profile.waveform;
    osc.frequency.value = profile.rootHz * ratio;
    osc.detune.value = index % 2 === 0 ? -5 : 5;
    voiceGain.gain.value =
      index === 0 ? profile.subDepth * 0.78 : 0.15 / profile.chordRatios.length;

    osc.connect(voiceGain);
    voiceGain.connect(lowpass);
    osc.start(0);
    osc.stop(renderSeconds);
  });

  const stepSec = Math.max(0.24, 60 / Math.max(40, profile.tempoBpm));
  let stepIdx = 0;
  for (let t = 0; t < renderSeconds - 0.5; t += stepSec) {
    const ratio = profile.arpRatios[stepIdx % profile.arpRatios.length];
    stepIdx += 1;

    const pluckOsc = offline.createOscillator();
    const pluckGain = offline.createGain();
    pluckOsc.type = 'triangle';
    pluckOsc.frequency.setValueAtTime(profile.rootHz * ratio * 2, t);

    pluckGain.gain.setValueAtTime(0.0001, t);
    pluckGain.gain.linearRampToValueAtTime(0.09, t + 0.035);
    pluckGain.gain.exponentialRampToValueAtTime(0.0001, Math.min(renderSeconds, t + 1.35));

    pluckOsc.connect(pluckGain);
    pluckGain.connect(lowpass);
    pluckOsc.start(t);
    pluckOsc.stop(Math.min(renderSeconds, t + 1.4));
  }

  const rendered = await offline.startRendering();
  const left = rendered.getChannelData(0);
  const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
  const interleaved = new Int16Array(rendered.length * 2);

  for (let i = 0; i < rendered.length; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    interleaved[i * 2] = l < 0 ? Math.round(l * 32768) : Math.round(l * 32767);
    interleaved[i * 2 + 1] = r < 0 ? Math.round(r * 32768) : Math.round(r * 32767);
  }

  return encodePcm16ToWavBlob(interleaved, sampleRate, 2);
}

export class GoogleCastManager {
  private status: GoogleCastStatus = {
    sdkLoaded: false,
    isAvailable: false,
    isConnected: false,
    castState: 'NO_DEVICES_AVAILABLE',
    deviceName: '',
    sessionId: '',
    receiverAppId: 'CC1AD845',
    isMediaLoaded: false,
    isRemotePaused: true,
    remoteCurrentTime: 0,
    remoteDuration: 0,
    remoteVolume: 0.8,
    remoteMuted: false,
    activeCastTrackId: null,
    statusMessage: 'Initializing Google Cast SDK...',
  };

  private callbacks: GoogleCastTransportCallbacks = {};
  private remotePlayer: InstanceType<
    NonNullable<NonNullable<CastSenderWindow['cast']>['framework']>['RemotePlayer']
  > | null = null;
  private remoteController: InstanceType<
    NonNullable<NonNullable<CastSenderWindow['cast']>['framework']>['RemotePlayerController']
  > | null = null;
  private stagedUrlCache = new Map<string, { url: string; contentType: string }>();
  private wasPlayingTrack = false;
  private scriptInjected = false;
  private disposed = false;
  private lastInternalVolumeWriteAt = 0;
  private pendingMuteTarget: { muted: boolean; until: number } | null = null;
  private fallbackRemoteEl: (HTMLAudioElement & {
    remote?: {
      state?: string;
      prompt: () => Promise<void>;
      addEventListener?: (type: string, cb: () => void) => void;
      removeEventListener?: (type: string, cb: () => void) => void;
    };
  }) | null = null;
  private fallbackCleanup: (() => void) | null = null;

  constructor(callbacks?: GoogleCastTransportCallbacks) {
    if (callbacks) {
      this.callbacks = callbacks;
    }
    this.initSdk();
  }

  setCallbacks(callbacks: GoogleCastTransportCallbacks): void {
    this.callbacks = callbacks;
  }

  dispose(): void {
    this.disposed = true;
    this.cleanupFallbackRemote();
    this.callbacks = {};
  }

  getStatus(): GoogleCastStatus {
    return { ...this.status };
  }

  isUsingFallbackRemotePlayback(): boolean {
    return Boolean(this.fallbackRemoteEl && this.status.isConnected && !this.remoteController);
  }

  isInIframe(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  }

  private emitStatus(patch?: Partial<GoogleCastStatus>): void {
    if (this.disposed) return;
    if (patch) {
      this.status = { ...this.status, ...patch };
    }
    this.callbacks.onStatusChange?.(this.getStatus());
  }

  private initSdk(): void {
    if (typeof window === 'undefined') return;
    const win = window as CastSenderWindow;

    // If Cast framework is already loaded in the page
    if (win.cast?.framework && win.chrome?.cast) {
      this.configureCastFramework();
      return;
    }

    const prevHandler = win.__onGCastApiAvailable;
    win.__onGCastApiAvailable = (isAvailable: boolean) => {
      if (typeof prevHandler === 'function') {
        try {
          prevHandler(isAvailable);
        } catch {
          // Ignore prior handler errors
        }
      }
      if (isAvailable) {
        this.configureCastFramework();
      } else {
        this.emitStatus({
          sdkLoaded: true,
          isAvailable: false,
          statusMessage:
            'Google Cast extension/service unavailable in this browser. Use Google Chrome or Edge on desktop/Android.',
        });
      }
    };

    if (!this.scriptInjected) {
      this.scriptInjected = true;
      const existing = document.querySelector(`script[src*="cast_sender.js"]`);
      if (!existing) {
        const script = document.createElement('script');
        script.src = CAST_SDK_SCRIPT_URL;
        script.async = true;
        script.onerror = () => {
          this.emitStatus({
            sdkLoaded: false,
            isAvailable: false,
            statusMessage:
              'Unable to load Google Cast Sender SDK. Check network or browser support.',
          });
        };
        document.head.appendChild(script);
      }
    }
  }

  private configureCastFramework(): void {
    const win = window as CastSenderWindow;
    const framework = win.cast?.framework;
    const chromeCast = win.chrome?.cast;
    if (!framework || !chromeCast) return;

    try {
      const context = framework.CastContext.getInstance();
      const appId = chromeCast.media.DEFAULT_MEDIA_RECEIVER_APP_ID || 'CC1AD845';
      const autoJoinPolicies = chromeCast.AutoJoinPolicy as unknown as Record<string, string>;
      context.setOptions({
        receiverApplicationId: appId,
        autoJoinPolicy: (autoJoinPolicies.PAGE_SCOPED || 'page_scoped') as typeof chromeCast.AutoJoinPolicy.TAB_AND_ORIGIN_SCOPED,
        resumeSavedSession: false,
      });

      this.remotePlayer = new framework.RemotePlayer();
      this.remoteController = new framework.RemotePlayerController(this.remotePlayer);

      context.addEventListener(
        framework.CastContextEventType.CAST_STATE_CHANGED,
        () => {
          if (!this.disposed) this.syncSessionState();
        }
      );

      context.addEventListener(
        framework.CastContextEventType.SESSION_STATE_CHANGED,
        () => {
          if (!this.disposed) this.syncSessionState();
        }
      );

      const ev = framework.RemotePlayerEventType;
      this.remoteController.addEventListener(ev.IS_CONNECTED_CHANGED, () => {
        if (!this.disposed) this.syncSessionState();
      });

      this.remoteController.addEventListener(ev.CURRENT_TIME_CHANGED, () => {
        if (this.disposed || !this.remotePlayer || !this.status.isConnected) return;
        const t = Number(this.remotePlayer.currentTime) || 0;
        this.status.remoteCurrentTime = t;
        this.callbacks.onRemoteTimeUpdate?.(t);
      });

      this.remoteController.addEventListener(ev.DURATION_CHANGED, () => {
        if (this.disposed || !this.remotePlayer || !this.status.isConnected) return;
        const d = Number(this.remotePlayer.duration) || 0;
        if (d > 0) {
          this.status.remoteDuration = d;
          this.callbacks.onRemoteDurationChange?.(d);
        }
      });

      this.remoteController.addEventListener(ev.IS_PAUSED_CHANGED, () => {
        if (this.disposed || !this.remotePlayer || !this.status.isConnected) return;
        const paused = Boolean(this.remotePlayer.isPaused);
        this.emitStatus({ isRemotePaused: paused });
        this.callbacks.onRemotePlayStateChange?.(!paused);
      });

      this.remoteController.addEventListener(ev.VOLUME_LEVEL_CHANGED, () => {
        if (this.disposed || !this.remotePlayer || !this.status.isConnected) return;
        const vol = Number(this.remotePlayer.volumeLevel);
        const safeVol = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : this.status.remoteVolume;
        const muted = Boolean(this.remotePlayer.isMuted);
        this.status.remoteVolume = safeVol;
        this.status.remoteMuted = muted;
        if (performance.now() - this.lastInternalVolumeWriteAt >= 450) {
          this.callbacks.onRemoteVolumeChange?.(safeVol, muted);
        }
      });

      this.remoteController.addEventListener(ev.IS_MUTED_CHANGED, () => {
        if (this.disposed || !this.remotePlayer || !this.status.isConnected) return;
        const vol = Number(this.remotePlayer.volumeLevel);
        const safeVol = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : this.status.remoteVolume;
        const muted = Boolean(this.remotePlayer.isMuted);
        if (this.pendingMuteTarget && this.pendingMuteTarget.muted === muted) {
          this.pendingMuteTarget = null;
        }
        this.status.remoteVolume = safeVol;
        this.status.remoteMuted = muted;
        if (performance.now() - this.lastInternalVolumeWriteAt >= 450) {
          this.callbacks.onRemoteVolumeChange?.(safeVol, muted);
        }
      });

      this.remoteController.addEventListener(ev.PLAYER_STATE_CHANGED, () => {
        if (this.disposed || !this.remotePlayer || !this.status.isConnected) return;
        const pState = this.remotePlayer.playerState;
        if (pState === 'PLAYING' || pState === 'BUFFERING') {
          this.wasPlayingTrack = true;
        } else if (pState === 'IDLE' && this.wasPlayingTrack && !this.remotePlayer.isMediaLoaded) {
          this.wasPlayingTrack = false;
          this.callbacks.onRemoteTrackEnded?.();
        }
      });

      this.syncSessionState();
    } catch {
      this.emitStatus({
        sdkLoaded: true,
        isAvailable: false,
        statusMessage:
          'Google Cast is restricted in this browser frame. Open Verlune in a standalone Chrome tab to discover Cast devices.',
      });
    }
  }

  private syncSessionState(): void {
    const win = window as CastSenderWindow;
    const framework = win.cast?.framework;
    if (!framework) return;

    const context = framework.CastContext.getInstance();
    const castState = context.getCastState();
    const session = context.getCurrentSession();
    const connected = Boolean(session && castState === 'CONNECTED');
    const deviceName = session?.getCastDevice()?.friendlyName || '';
    const sessionId = session?.getSessionId() || '';

    let statusMessage = 'Google Cast Ready';
    if (connected) {
      statusMessage = `Casting to ${deviceName || 'Google Cast Receiver'}`;
    } else if (castState === 'CONNECTING') {
      statusMessage = 'Connecting to Google Cast device...';
    } else if (castState === 'NO_DEVICES_AVAILABLE') {
      statusMessage = this.isInIframe()
        ? 'No Cast devices visible inside preview frame — open in a standalone Chrome tab to cast to home devices'
        : 'Scanning local Wi-Fi for Google Cast / Nest / Chromecast devices...';
    } else {
      statusMessage = 'Google Cast devices available on your network';
    }

    const rawRemoteVol = this.remotePlayer?.volumeLevel;
    const remoteVolume =
      typeof rawRemoteVol === 'number' && Number.isFinite(rawRemoteVol)
        ? Math.max(0, Math.min(1, rawRemoteVol))
        : this.status.remoteVolume;
    const remoteMuted =
      typeof this.remotePlayer?.isMuted === 'boolean'
        ? this.remotePlayer.isMuted
        : this.status.remoteMuted;

    this.emitStatus({
      sdkLoaded: true,
      isAvailable: true,
      isConnected: connected,
      castState,
      deviceName,
      sessionId,
      isMediaLoaded: Boolean(this.remotePlayer?.isMediaLoaded),
      isRemotePaused: Boolean(this.remotePlayer?.isPaused ?? true),
      remoteVolume,
      remoteMuted,
      statusMessage,
    });

    if (connected && typeof rawRemoteVol === 'number' && Number.isFinite(rawRemoteVol)) {
      this.callbacks.onRemoteVolumeChange?.(remoteVolume, remoteMuted);
    }
  }

  /**
   * Opens the native Google Chrome Cast device chooser dialog (or falls back to HTMLMediaElement.remote.prompt()).
   */
  async requestSession(fallbackMediaEl?: HTMLAudioElement | null): Promise<{
    connected: boolean;
    deviceName: string;
    message: string;
  }> {
    const win = window as CastSenderWindow;
    const framework = win.cast?.framework;

    if (framework) {
      try {
        const context = framework.CastContext.getInstance();
        const existing = context.getCurrentSession();
        if (existing) {
          this.syncSessionState();
          const name = existing.getCastDevice()?.friendlyName || 'Google Cast Device';
          return {
            connected: true,
            deviceName: name,
            message: `Connected to ${name}`,
          };
        }

        await context.requestSession();
        this.syncSessionState();
        const session = context.getCurrentSession();
        const name = session?.getCastDevice()?.friendlyName || 'Google Cast Receiver';
        return {
          connected: Boolean(session),
          deviceName: name,
          message: session ? `Connected to ${name}` : 'Cast session cancelled',
        };
      } catch (err) {
        const code =
          typeof err === 'string'
            ? err
            : (err as { code?: string; message?: string })?.code ||
              (err as { message?: string })?.message ||
              'cancel';
        if (code === 'cancel') {
          return {
            connected: false,
            deviceName: '',
            message: 'Cast device picker closed',
          };
        }
      }
    }

    // Fallback: W3C Remote Playback API on HTMLAudioElement (supported on Android Chrome & Safari/Edge)
    if (fallbackMediaEl && 'remote' in fallbackMediaEl) {
      const remote = (
        fallbackMediaEl as HTMLAudioElement & {
          remote?: {
            state?: string;
            prompt: () => Promise<void>;
            addEventListener?: (type: string, cb: () => void) => void;
            removeEventListener?: (type: string, cb: () => void) => void;
          };
        }
      ).remote;
      if (remote && typeof remote.prompt === 'function') {
        try {
          await remote.prompt();
          this.attachFallbackRemote(fallbackMediaEl);
          return {
            connected: true,
            deviceName: 'Remote Playback Device',
            message: 'Connected via Browser Remote Playback',
          };
        } catch {
          // Ignore or fall through
        }
      }
    }

    const iframeHint = this.isInIframe()
      ? 'Open Verlune in a full browser tab (top-right pop-out button) so Chrome can open the Google Cast device picker.'
      : 'Ensure you are using Google Chrome or Edge on the same Wi-Fi network as your Google Cast devices.';

    return {
      connected: false,
      deviceName: '',
      message: iframeHint,
    };
  }

  private cleanupFallbackRemote(): void {
    if (this.fallbackCleanup) {
      try {
        this.fallbackCleanup();
      } catch {
        // Ignore cleanup errors
      }
      this.fallbackCleanup = null;
    }
    this.fallbackRemoteEl = null;
  }

  private attachFallbackRemote(mediaEl: HTMLAudioElement): void {
    this.cleanupFallbackRemote();
    const typedEl = mediaEl as NonNullable<typeof this.fallbackRemoteEl>;
    this.fallbackRemoteEl = typedEl;

    const syncVolumeFromEl = () => {
      if (this.disposed || !this.fallbackRemoteEl) return;
      if (performance.now() - this.lastInternalVolumeWriteAt < 300) return;
      const vol = Number.isFinite(typedEl.volume) ? Math.max(0, Math.min(1, typedEl.volume)) : 0.8;
      const muted = Boolean(typedEl.muted);
      this.status.remoteVolume = vol;
      this.status.remoteMuted = muted;
      this.callbacks.onRemoteVolumeChange?.(vol, muted);
    };

    const handleDisconnect = () => {
      if (this.disposed) return;
      this.cleanupFallbackRemote();
      this.emitStatus({
        isConnected: false,
        castState: 'NOT_CONNECTED',
        deviceName: '',
        sessionId: '',
        activeCastTrackId: null,
        isMediaLoaded: false,
        statusMessage: 'Disconnected from Remote Playback device',
      });
    };

    typedEl.addEventListener('volumechange', syncVolumeFromEl);
    typedEl.remote?.addEventListener?.('disconnect', handleDisconnect);

    this.fallbackCleanup = () => {
      typedEl.removeEventListener('volumechange', syncVolumeFromEl);
      typedEl.remote?.removeEventListener?.('disconnect', handleDisconnect);
    };

    const initialVol = Number.isFinite(typedEl.volume) ? Math.max(0, Math.min(1, typedEl.volume)) : 0.8;
    const initialMuted = Boolean(typedEl.muted);
    this.emitStatus({
      sdkLoaded: true,
      isAvailable: true,
      isConnected: true,
      castState: 'CONNECTED',
      deviceName: 'Remote Playback Device',
      sessionId: 'remote-playback',
      isMediaLoaded: Boolean(typedEl.currentSrc || typedEl.src),
      isRemotePaused: typedEl.paused,
      remoteVolume: initialVol,
      remoteMuted: initialMuted,
      statusMessage: 'Connected via Browser Remote Playback',
    });
    this.callbacks.onRemoteVolumeChange?.(initialVol, initialMuted);
  }

  disconnectSession(stopCasting = true): void {
    this.cleanupFallbackRemote();
    this.pendingMuteTarget = null;
    const win = window as CastSenderWindow;
    const framework = win.cast?.framework;
    if (framework) {
      try {
        const context = framework.CastContext.getInstance();
        context.endCurrentSession(stopCasting);
      } catch {
        // Ignore
      }
    }
    this.wasPlayingTrack = false;
    this.emitStatus({
      isConnected: false,
      castState: 'NOT_CONNECTED',
      deviceName: '',
      sessionId: '',
      activeCastTrackId: null,
      isMediaLoaded: false,
      statusMessage: 'Disconnected from Google Cast device',
    });
  }

  /**
   * Resolves a castable public HTTP/HTTPS URL and MIME type for any Track:
   * - Live Radio / HTTP(S) streams: uses direct stream URL (or same-origin `/api/radio-stream` relay)
   * - Local File (`blob:` URL): uploads binary buffer to `/api/cast-media` once and returns an HTTPS stream URL
   * - Curated Synth tracks: renders offline PCM WAV once, stages via `/api/cast-media`, and returns the HTTPS URL
   */
  private async resolveCastableStreamForTrack(
    track: Track
  ): Promise<{ contentId: string; contentType: string }> {
    const cached = this.stagedUrlCache.get(track.id);
    if (cached) {
      return { contentId: cached.url, contentType: cached.contentType };
    }

    // 1. Direct HTTP/HTTPS stream (Live Radio, UPnP HTTP streams, public tracks)
    if (
      track.streamUrl &&
      (track.streamUrl.startsWith('https://') || track.streamUrl.startsWith('http://'))
    ) {
      const contentType = inferMimeTypeForTrack(track);
      // For Live Radio, Cast receivers can either pull the station stream directly or via our CORS proxy
      return {
        contentId: track.streamUrl,
        contentType,
      };
    }

    // 2. Relative server stream URL
    if (track.streamUrl && track.streamUrl.startsWith('/')) {
      return {
        contentId: toAbsoluteUrl(track.streamUrl),
        contentType: inferMimeTypeForTrack(track),
      };
    }

    // 3. Local imported audio file (`blob:` objectUrl) -> stage on `/api/cast-media`
    if (track.objectUrl) {
      const blobResp = await fetch(track.objectUrl);
      const blob = await blobResp.blob();
      const mime = blob.type || inferMimeTypeForTrack(track);
      const staged = await this.uploadBlobForCast(blob, mime);
      this.stagedUrlCache.set(track.id, staged);
      return { contentId: staged.url, contentType: staged.contentType };
    }

    // 4. Curated Web Audio Synth track -> render to Stereo 16-bit WAV & stage on `/api/cast-media`
    const profile: SynthProfile = track.synthProfile ?? {
      rootHz: 73.42,
      chordRatios: [1, 1.5, 2.25, 2.5],
      arpRatios: [2, 3, 4, 4.5],
      tempoBpm: 76,
      waveform: 'sine',
      filterBaseHz: 720,
      subDepth: 0.35,
    };
    const wavBlob = await renderSynthProfileToWavBlob(profile, track.duration);
    const staged = await this.uploadBlobForCast(wavBlob, 'audio/wav');
    this.stagedUrlCache.set(track.id, staged);
    return { contentId: staged.url, contentType: staged.contentType };
  }

  private async uploadBlobForCast(
    blob: Blob,
    mimeType: string
  ): Promise<{ url: string; contentType: string }> {
    const arrayBuffer = await blob.arrayBuffer();
    const res = await fetch(
      `/api/cast-media?mime=${encodeURIComponent(mimeType || 'audio/wav')}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': mimeType || 'application/octet-stream',
        },
        body: arrayBuffer,
      }
    );
    if (!res.ok) {
      throw new Error('Failed to stage local audio stream for Google Cast device');
    }
    const data = (await res.json()) as { urlPath: string; contentType: string };
    return {
      url: toAbsoluteUrl(data.urlPath),
      contentType: data.contentType || mimeType || 'audio/wav',
    };
  }

  /**
   * Loads and starts playing a Track on the active Google Cast receiver device.
   */
  async loadAndCastTrack(
    track: Track,
    options?: { startTime?: number; autoPlay?: boolean }
  ): Promise<boolean> {
    const win = window as CastSenderWindow;
    const framework = win.cast?.framework;
    const chromeCast = win.chrome?.cast;
    if (!framework || !chromeCast) return false;

    const session = framework.CastContext.getInstance().getCurrentSession();
    if (!session) return false;

    if (track.source === 'spotify' && track.spotifyUri) {
      this.callbacks.onError?.(
        'Spotify DRM tracks use Spotify Connect for external speakers. Use Live Radio, Local Audio, or UPnP for Google Cast.'
      );
      return false;
    }

    if (
      track.source === 'mixcloud' ||
      track.source === 'soundcloud' ||
      track.source === 'youtube-music'
    ) {
      const label =
        track.source === 'mixcloud'
          ? 'Mixcloud'
          : track.source === 'soundcloud'
            ? 'SoundCloud'
            : 'YouTube Music';
      const msg = `${label} uses an embedded widget player that Google Cast cannot pull directly. Use Chrome Cast Tab (⋮ → Cast) or AirPlay / Bluetooth to send ${label} audio to your speaker.`;
      this.emitStatus({ statusMessage: msg });
      this.callbacks.onError?.(msg);
      return false;
    }

    try {
      this.emitStatus({
        statusMessage: `Preparing "${track.title}" for ${this.status.deviceName || 'Google Cast'}...`,
      });

      const { contentId, contentType } = await this.resolveCastableStreamForTrack(track);
      const mediaInfo = new chromeCast.media.MediaInfo(contentId, contentType);
      mediaInfo.streamType = track.isLiveRadio
        ? chromeCast.media.StreamType.LIVE
        : chromeCast.media.StreamType.BUFFERED;

      if (!track.isLiveRadio && track.duration > 0 && Number.isFinite(track.duration)) {
        mediaInfo.duration = track.duration;
      }

      const metadata = new chromeCast.media.MusicTrackMediaMetadata();
      metadata.metadataType = chromeCast.media.MetadataType.MUSIC_TRACK;
      metadata.title = track.liveTrackTitle
        ? `${track.liveTrackTitle} (${track.title})`
        : track.title;
      metadata.artist = track.liveTrackArtist || track.artist;
      metadata.albumName = track.album;
      if (track.trackNumber) metadata.trackNumber = track.trackNumber;
      if (track.discNumber) metadata.discNumber = track.discNumber;

      if (track.coverUrl && !track.coverUrl.startsWith('blob:')) {
        metadata.images = [new chromeCast.Image(toAbsoluteUrl(track.coverUrl))];
      }
      mediaInfo.metadata = metadata;

      const request = new chromeCast.media.LoadRequest(mediaInfo);
      request.autoplay = options?.autoPlay ?? true;
      request.currentTime =
        !track.isLiveRadio && options?.startTime && options.startTime > 0
          ? Math.floor(options.startTime)
          : 0;

      const errCode = await session.loadMedia(request);
      if (errCode) {
        // If direct live radio stream failed on receiver (e.g., mixed content or redirect), retry via same-origin relay
        if (
          track.isLiveRadio &&
          track.streamUrl &&
          !contentId.includes('/api/radio-stream')
        ) {
          const proxiedUrl = toAbsoluteUrl(
            `/api/radio-stream?url=${encodeURIComponent(track.streamUrl)}`
          );
          const fallbackInfo = new chromeCast.media.MediaInfo(proxiedUrl, 'audio/mpeg');
          fallbackInfo.streamType = chromeCast.media.StreamType.LIVE;
          fallbackInfo.metadata = metadata;
          const fallbackReq = new chromeCast.media.LoadRequest(fallbackInfo);
          fallbackReq.autoplay = options?.autoPlay ?? true;
          const retryErr = await session.loadMedia(fallbackReq);
          if (!retryErr) {
            this.wasPlayingTrack = true;
            this.emitStatus({
              activeCastTrackId: track.id,
              isMediaLoaded: true,
              isRemotePaused: !(options?.autoPlay ?? true),
              statusMessage: `Casting "${track.title}" to ${this.status.deviceName}`,
            });
            return true;
          }
        }
        throw new Error(`Cast receiver rejected media load (${errCode})`);
      }

      this.wasPlayingTrack = Boolean(options?.autoPlay ?? true);
      this.emitStatus({
        activeCastTrackId: track.id,
        isMediaLoaded: true,
        isRemotePaused: !(options?.autoPlay ?? true),
        statusMessage: `Casting "${track.title}" to ${this.status.deviceName}`,
      });
      return true;
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : `Unable to cast "${track.title}" to Google Cast device`;
      this.callbacks.onError?.(msg);
      return false;
    }
  }

  playRemote(): void {
    if (!this.status.isConnected) return;
    if (this.fallbackRemoteEl && !this.remoteController) {
      void this.fallbackRemoteEl.play().catch(() => undefined);
      return;
    }
    if (!this.remotePlayer || !this.remoteController) return;
    if (this.remotePlayer.isPaused) {
      this.remoteController.playOrPause();
    }
  }

  pauseRemote(): void {
    if (!this.status.isConnected) return;
    if (this.fallbackRemoteEl && !this.remoteController) {
      this.fallbackRemoteEl.pause();
      return;
    }
    if (!this.remotePlayer || !this.remoteController) return;
    if (!this.remotePlayer.isPaused) {
      this.remoteController.playOrPause();
    }
  }

  seekRemote(seconds: number): void {
    if (!this.status.isConnected) return;
    if (this.fallbackRemoteEl && !this.remoteController) {
      this.fallbackRemoteEl.currentTime = Math.max(0, seconds);
      return;
    }
    if (!this.remotePlayer || !this.remoteController) return;
    this.remotePlayer.currentTime = Math.max(0, seconds);
    this.remoteController.seek();
  }

  setRemoteVolume(volume: number, muted: boolean): void {
    if (!this.status.isConnected) return;
    const clamped = Math.max(0, Math.min(1, volume));
    const nextMuted = Boolean(muted);
    this.lastInternalVolumeWriteAt = performance.now();
    this.status.remoteVolume = clamped;
    this.status.remoteMuted = nextMuted;

    if (this.fallbackRemoteEl && !this.remoteController) {
      try {
        this.fallbackRemoteEl.volume = clamped;
        this.fallbackRemoteEl.muted = nextMuted;
      } catch {
        // Ignore read-only volume exceptions on restricted routes
      }
      return;
    }

    if (!this.remotePlayer || !this.remoteController) return;
    if (Math.abs((this.remotePlayer.volumeLevel ?? clamped) - clamped) > 0.005) {
      this.remotePlayer.volumeLevel = clamped;
      this.remoteController.setVolumeLevel();
    }

    const now = performance.now();
    const remoteMuted = Boolean(this.remotePlayer.isMuted);
    const hasPendingSameMute =
      this.pendingMuteTarget !== null &&
      this.pendingMuteTarget.until > now &&
      this.pendingMuteTarget.muted === nextMuted;
    if (remoteMuted !== nextMuted && !hasPendingSameMute) {
      this.pendingMuteTarget = { muted: nextMuted, until: now + 500 };
      this.remoteController.muteOrUnmute();
    }
  }
}
