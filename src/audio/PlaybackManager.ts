import { connectionStatusStore } from '../services/connectionStatusStore';
import type { AudioSourceType, Track } from '../types/media';
import { LocalWebAudioAdapter } from './LocalWebAudioAdapter';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';
import { RadioAdapter } from './RadioAdapter';
import { MixcloudAdapter } from './MixcloudAdapter';
import { SoundCloudAdapter } from './SoundCloudAdapter';
import { SpotifyAdapter } from './SpotifyAdapter';
import { YouTubeAdapter } from './YouTubeAdapter';
import {
  AmazonMusicAdapter,
  AppleMusicAdapter,
  DeezerAdapter,
} from './StreamingAdapters';
import { UPnPBridgeAdapter } from './UPnPBridgeAdapter';

export class PlaybackManager {
  readonly localAdapter: LocalWebAudioAdapter;
  readonly radioAdapter: RadioAdapter;
  readonly upnpAdapter: UPnPBridgeAdapter;
  readonly spotifyAdapter: SpotifyAdapter;
  readonly mixcloudAdapter: MixcloudAdapter;
  readonly soundcloudAdapter: SoundCloudAdapter;
  readonly youtubeAdapter: YouTubeAdapter;
  readonly appleMusicAdapter: AppleMusicAdapter;
  readonly deezerAdapter: DeezerAdapter;
  readonly amazonMusicAdapter: AmazonMusicAdapter;

  private activeAdapter: PlaybackAdapter;
  private adapters: Record<AudioSourceType, PlaybackAdapter>;
  private onGraphChange: (() => void) | null = null;
  private onExternalVolumeChange: ((volume: number, muted: boolean) => void) | null = null;
  private switchSequence = 0;
  private loadedTrackId: string | null = null;
  private loadedTrackSource: AudioSourceType | null = null;
  private lastVolume = 0.8;
  private lastMuted = false;

  constructor() {
    this.localAdapter = new LocalWebAudioAdapter();
    this.radioAdapter = new RadioAdapter();
    this.upnpAdapter = new UPnPBridgeAdapter(this.localAdapter);
    this.spotifyAdapter = new SpotifyAdapter(this.localAdapter);
    this.mixcloudAdapter = new MixcloudAdapter();
    this.soundcloudAdapter = new SoundCloudAdapter();
    this.youtubeAdapter = new YouTubeAdapter();
    this.appleMusicAdapter = new AppleMusicAdapter(this.localAdapter);
    this.deezerAdapter = new DeezerAdapter(this.localAdapter);
    this.amazonMusicAdapter = new AmazonMusicAdapter(this.localAdapter);

    this.adapters = {
      local: this.localAdapter,
      radio: this.radioAdapter,
      podcast: this.localAdapter,
      audiobook: this.localAdapter,
      upnp: this.upnpAdapter,
      spotify: this.spotifyAdapter,
      mixcloud: this.mixcloudAdapter,
      soundcloud: this.soundcloudAdapter,
      'youtube-music': this.youtubeAdapter,
      'apple-music': this.appleMusicAdapter,
      deezer: this.deezerAdapter,
      'amazon-music': this.amazonMusicAdapter,
    };

    this.activeAdapter = this.localAdapter;
  }

  getAdapterForSource(source: AudioSourceType): PlaybackAdapter {
    return this.adapters[source] ?? this.localAdapter;
  }

  getActiveAdapter(): PlaybackAdapter {
    return this.activeAdapter;
  }

  setAudioGraphListener(listener: (() => void) | null): void {
    this.onGraphChange = listener;
    this.radioAdapter.setGraphChangeListener(listener);
    this.localAdapter.setGraphChangeListener(listener);
    this.spotifyAdapter.setGraphChangeListener(listener);
  }

  setExternalVolumeListener(
    listener: ((volume: number, muted: boolean) => void) | null
  ): void {
    this.onExternalVolumeChange = listener;
  }

  attachYouTubeStageHost(containerEl: HTMLElement | null): void {
    this.youtubeAdapter.attachStageHost(containerEl);
  }

  isCorsWaveFallback(): boolean {
    return (
      (this.activeAdapter === this.radioAdapter && this.radioAdapter.isCorsRestricted()) ||
      (this.activeAdapter === this.spotifyAdapter && this.spotifyAdapter.isDrmStreamActive()) ||
      this.activeAdapter === this.mixcloudAdapter ||
      this.activeAdapter === this.soundcloudAdapter ||
      this.activeAdapter === this.youtubeAdapter
    );
  }

  async toggleSpotifyLiveAudioSync(): Promise<boolean> {
    if (this.spotifyAdapter.isTabCaptureActive()) {
      this.spotifyAdapter.stopTabAudioCapture();
      return false;
    }
    return this.spotifyAdapter.startTabAudioCapture();
  }

  prepareForUserGesture(source?: AudioSourceType, needsWebAudio = false): void {
    const target = source ? this.getAdapterForSource(source) : this.activeAdapter;
    if (target === this.spotifyAdapter) {
      this.spotifyAdapter.prepareForUserGesture();
    } else if (target === this.radioAdapter) {
      this.radioAdapter.prepareForUserGesture();
    } else {
      this.localAdapter.prepareForUserGesture(needsWebAudio);
    }
  }

  isTrackLoaded(track: Track | null | undefined): boolean {
    if (!track) return false;
    return (
      this.loadedTrackId === track.id &&
      this.loadedTrackSource === track.source &&
      this.activeAdapter === this.getAdapterForSource(track.source)
    );
  }

  stopAll(): void {
    this.loadedTrackId = null;
    this.loadedTrackSource = null;
    this.radioAdapter.stop();
    this.localAdapter.stop();
    this.spotifyAdapter.stop();
    this.mixcloudAdapter.stop();
    this.soundcloudAdapter.stop();
    this.youtubeAdapter.stop();
  }

  async loadTrack(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    const seq = ++this.switchSequence;
    const stayingOnSpotify =
      this.activeAdapter === this.spotifyAdapter && track.source === 'spotify';

    if (stayingOnSpotify) {
      // Stop local/radio/widget adapters only; avoid sending an async sdkPlayer.pause() before switching Spotify tracks
      this.radioAdapter.stop();
      this.localAdapter.stop();
      this.mixcloudAdapter.stop();
      this.soundcloudAdapter.stop();
      this.youtubeAdapter.stop();
    } else {
      // Completely stop and unload all sources (radio streams, local files, synth voices, UPnP, streaming, widgets)
      this.stopAll();
    }

    const adapter = this.getAdapterForSource(track.source);
    this.activeAdapter = adapter;
    this.loadedTrackId = track.id;
    this.loadedTrackSource = track.source;
    connectionStatusStore.setActiveSource(track.source);
    const mergedCallbacks: PlaybackCallbacks = {
      ...callbacks,
      onVolumeChange: (nextVol, nextMuted) => {
        this.lastVolume = nextVol;
        this.lastMuted = nextMuted;
        callbacks.onVolumeChange?.(nextVol, nextMuted);
        this.onExternalVolumeChange?.(nextVol, nextMuted);
      },
    };
    await adapter.load(track, mergedCallbacks);
    if (seq !== this.switchSequence) {
      // Only stop if a different source adapter has since become active;
      // if the same adapter is now running a newer track, never kill the new track!
      if (this.activeAdapter !== adapter) {
        adapter.stop();
      }
      return;
    }
    adapter.setVolume(this.lastVolume, this.lastMuted);
    this.onGraphChange?.();
  }

  async play(): Promise<void> {
    const seq = this.switchSequence;
    const adapter = this.activeAdapter;
    await adapter.play();
    if (seq !== this.switchSequence && this.activeAdapter !== adapter) {
      adapter.stop();
    }
  }

  pause(): void {
    this.activeAdapter.pause();
  }

  seek(seconds: number): void {
    this.activeAdapter.seek(seconds);
  }

  setVolume(volume: number, muted: boolean): void {
    this.lastVolume = Math.max(0, Math.min(1, volume));
    this.lastMuted = Boolean(muted);
    this.activeAdapter.setVolume(this.lastVolume, this.lastMuted);
  }

  setPlaybackRate(rate: number): void {
    this.localAdapter.setPlaybackRate(rate);
  }

  getPlaybackRate(): number {
    return this.localAdapter.getPlaybackRate();
  }

  async setOutputSinkId(sinkId: string): Promise<boolean> {
    const [localApplied, radioApplied] = await Promise.all([
      this.localAdapter.setOutputSinkId(sinkId),
      this.radioAdapter.setOutputSinkId(sinkId),
    ]);
    return localApplied || radioApplied;
  }

  getAnalyserNode(): AnalyserNode | null {
    return this.activeAdapter.getAnalyserNode();
  }

  getActiveMediaElement(): HTMLAudioElement | null {
    if (this.activeAdapter === this.radioAdapter) {
      return this.radioAdapter.getMediaElement();
    }
    return this.localAdapter.getMediaElement();
  }

  dispose(): void {
    this.loadedTrackId = null;
    this.loadedTrackSource = null;
    Object.values(this.adapters).forEach((adapter) => {
      if (adapter !== this.localAdapter) {
        adapter.dispose();
      }
    });
    this.localAdapter.dispose();
  }
}
