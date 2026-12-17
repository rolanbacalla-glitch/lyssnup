import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';
import {
  formatSampleRateKhz,
  wasapiEngineService,
  type WasapiEngineEvent,
  type WasapiEngineService,
  type WasapiPlaybackState,
  type WasapiShareMode,
} from '../services/wasapiEngineService';
import type { Track } from '../types/media';

export interface WasapiTargetConfig {
  deviceId: string;
  deviceName: string;
  mode: WasapiShareMode;
}

function guessTrackExtension(track: Track): string {
  const formatLower = (track.format || '').trim().toLowerCase();
  if (formatLower.includes('flac')) return 'flac';
  if (formatLower.includes('wav')) return 'wav';
  if (formatLower.includes('aiff') || formatLower.includes('aif')) return 'aiff';
  if (formatLower.includes('alac') || formatLower.includes('m4a') || formatLower.includes('aac')) {
    return 'm4a';
  }
  if (formatLower.includes('m4b')) return 'm4b';
  if (formatLower.includes('opus')) return 'opus';
  if (formatLower.includes('ogg') || formatLower.includes('vorbis')) return 'ogg';
  if (formatLower.includes('mp3')) return 'mp3';

  const rel = track.relativePath || track.streamUrl || '';
  const clean = rel.split('?')[0];
  const dot = clean.lastIndexOf('.');
  if (dot >= 0 && dot < clean.length - 1) {
    const ext = clean.slice(dot + 1).toLowerCase();
    if (/^[a-z0-9]{2,5}$/.test(ext)) return ext;
  }
  return 'flac';
}

export class WasapiAdapter implements PlaybackAdapter {
  readonly id = 'local' as const;
  readonly label = 'Windows WASAPI Native Engine';

  private engine: WasapiEngineService;
  private target: WasapiTargetConfig | null = null;
  private callbacks: PlaybackCallbacks | null = null;
  private unsubscribeEvents: (() => void) | null = null;
  private currentTime = 0;
  private duration = 0;
  private volume = 0.8;
  private muted = false;
  private isTrackActive = false;
  private wantPlaying = false;
  private hasReachedPlaying = false;
  private hasSyncedEngineVolume = false;
  private lastLocalVolumeWriteAt = 0;
  private mediaSessionKeepaliveAudio: HTMLAudioElement | null = null;

  // Minimal 1-second silent PCM WAV (8 kHz, 8-bit mono) to keep browser MediaSession /
  // Windows SMTC active while audio is offloaded to the native WASAPI engine.
  private static readonly SILENT_WAV_DATA_URI =
    'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

  private startMediaSessionKeepalive(): void {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    try {
      if (!this.mediaSessionKeepaliveAudio) {
        const audio = new Audio(WasapiAdapter.SILENT_WAV_DATA_URI);
        audio.loop = true;
        audio.volume = 0.0001;
        audio.setAttribute('aria-hidden', 'true');
        this.mediaSessionKeepaliveAudio = audio;
      }
      if (this.mediaSessionKeepaliveAudio.paused) {
        void this.mediaSessionKeepaliveAudio.play().catch(() => undefined);
      }
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
    } catch {
      // Non-fatal in headless/test environments
    }
  }

  private stopMediaSessionKeepalive(nextState: 'paused' | 'none' = 'paused'): void {
    try {
      if (this.mediaSessionKeepaliveAudio && !this.mediaSessionKeepaliveAudio.paused) {
        this.mediaSessionKeepaliveAudio.pause();
      }
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        navigator.mediaSession.playbackState = nextState;
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  constructor(engine: WasapiEngineService = wasapiEngineService) {
    this.engine = engine;
  }

  setTarget(target: WasapiTargetConfig | null): void {
    this.target = target;
  }

  getTarget(): WasapiTargetConfig | null {
    return this.target;
  }

  private ensureSubscribed(): void {
    if (this.unsubscribeEvents) return;
    this.unsubscribeEvents = this.engine.subscribeEvents((event) => {
      this.handleEngineEvent(event);
    });
  }

  private handleEngineEvent(event: WasapiEngineEvent): void {
    if (!this.isTrackActive || !this.callbacks) return;

    switch (event.type) {
      case 'state':
        this.applyPlaybackState(event.state);
        break;
      case 'ended':
        this.isTrackActive = false;
        this.stopMediaSessionKeepalive('paused');
        this.callbacks.onPlayStateChange?.(false);
        this.callbacks.onEnded();
        break;
      case 'error':
        this.callbacks.onPlayStateChange?.(false);
        this.callbacks.onError(event.message || 'Windows WASAPI playback error');
        break;
      case 'meter':
        break;
    }
  }

  private applyPlaybackState(state: WasapiPlaybackState): void {
    if (!this.callbacks) return;
    if (Number.isFinite(state.currentTime) && state.currentTime >= 0) {
      this.currentTime = state.currentTime;
      this.callbacks.onTimeUpdate(state.currentTime);
    }
    if (Number.isFinite(state.duration) && state.duration > 0) {
      if (Math.abs(state.duration - this.duration) > 0.25) {
        this.duration = state.duration;
        this.callbacks.onDurationChange(state.duration);
      }
    }
    if (state.status === 'playing') {
      this.hasReachedPlaying = true;
      this.callbacks.onPlayStateChange?.(true);
    } else if (state.status === 'paused') {
      // Ignore transient initial "paused" status emitted by load() when play() has already been requested
      if (!this.wantPlaying || this.hasReachedPlaying) {
        this.callbacks.onPlayStateChange?.(false);
      }
    } else if (state.status === 'stopped') {
      this.hasReachedPlaying = false;
      this.callbacks.onPlayStateChange?.(false);
    }
    if (typeof state.volume === 'number' && Number.isFinite(state.volume)) {
      const clampedVol = Math.max(0, Math.min(1, state.volume));
      const nextMuted = Boolean(state.muted);
      const withinLocalWriteSettle =
        this.hasSyncedEngineVolume && Date.now() - this.lastLocalVolumeWriteAt < 220;
      const changed =
        !this.hasSyncedEngineVolume ||
        Math.abs(clampedVol - this.volume) > 0.004 ||
        nextMuted !== this.muted;
      if (!withinLocalWriteSettle && changed) {
        this.hasSyncedEngineVolume = true;
        this.volume = clampedVol;
        this.muted = nextMuted;
        this.callbacks.onVolumeChange?.(clampedVol, nextMuted);
      }
    }
    if (state.outputSampleRate > 0) {
      this.callbacks.onMetadataUpdate?.({
        sampleRate: formatSampleRateKhz(state.outputSampleRate),
        ...(state.outputBitDepth > 0 ? { bitDepth: `${state.outputBitDepth}-bit` } : {}),
      });
    }
  }

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    this.ensureSubscribed();
    this.callbacks = callbacks;
    this.currentTime = 0;
    this.duration = track.duration || 0;
    this.wantPlaying = false;
    this.hasReachedPlaying = false;
    this.hasSyncedEngineVolume = false;
    this.lastLocalVolumeWriteAt = 0;

    const ext = guessTrackExtension(track);
    const mode: WasapiShareMode = this.target?.mode ?? this.engine.getStatus().preferredMode;
    const deviceId = this.target?.deviceId || this.engine.getStatus().defaultDeviceId || undefined;

    if (track.objectUrl && track.objectUrl.startsWith('blob:')) {
      const resp = await fetch(track.objectUrl);
      if (!resp.ok) {
        throw new Error('Could not read local audio blob for WASAPI playback');
      }
      const blob = await resp.blob();
      const stagedId = await this.engine.stageAudioBlob(blob, ext);
      await this.engine.loadTrack({
        sourceType: 'staged',
        stagedId,
        fileExtension: ext,
        deviceId,
        mode,
        autoSampleRate: true,
        volume: this.volume,
        muted: this.muted,
      });
    } else if (
      track.streamUrl &&
      (track.streamUrl.startsWith('http://') || track.streamUrl.startsWith('https://'))
    ) {
      await this.engine.loadTrack({
        sourceType: 'url',
        url: track.streamUrl,
        fileExtension: ext,
        deviceId,
        mode,
        autoSampleRate: true,
        volume: this.volume,
        muted: this.muted,
      });
    } else {
      throw new Error('Track has no readable local blob or HTTP stream URL for WASAPI');
    }

    this.isTrackActive = true;
  }

  async play(): Promise<void> {
    this.isTrackActive = true;
    this.wantPlaying = true;
    this.startMediaSessionKeepalive();
    await this.engine.play();
  }

  pause(): void {
    this.wantPlaying = false;
    this.stopMediaSessionKeepalive('paused');
    void this.engine.pause().catch(() => undefined);
  }

  stop(): void {
    this.isTrackActive = false;
    this.wantPlaying = false;
    this.hasReachedPlaying = false;
    this.currentTime = 0;
    this.stopMediaSessionKeepalive('none');
    void this.engine.stop();
  }

  seek(seconds: number): void {
    this.currentTime = Math.max(0, seconds);
    void this.engine.seek(this.currentTime).catch(() => undefined);
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = Boolean(muted);
    if (this.isTrackActive) {
      this.hasSyncedEngineVolume = true;
      this.lastLocalVolumeWriteAt = Date.now();
      void this.engine.setVolume(this.volume, this.muted).catch(() => undefined);
    }
  }

  getAnalyserNode(): AnalyserNode | null {
    return null;
  }

  getCurrentTime(): number {
    return this.currentTime;
  }

  getDuration(): number {
    return this.duration;
  }

  dispose(): void {
    this.isTrackActive = false;
    this.callbacks = null;
    this.stopMediaSessionKeepalive('none');
    this.mediaSessionKeepaliveAudio = null;
    if (this.unsubscribeEvents) {
      this.unsubscribeEvents();
      this.unsubscribeEvents = null;
    }
    void this.engine.stop();
  }
}
