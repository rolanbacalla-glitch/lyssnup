import type { AudioSourceType, Track } from '../types/media';
import { LocalWebAudioAdapter } from './LocalWebAudioAdapter';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';
import { RadioAdapter } from './RadioAdapter';
import {
  AmazonMusicAdapter,
  AppleMusicAdapter,
  DeezerAdapter,
  SpotifyAdapter,
} from './StreamingAdapters';
import { UPnPBridgeAdapter } from './UPnPBridgeAdapter';

export class PlaybackManager {
  readonly localAdapter: LocalWebAudioAdapter;
  readonly radioAdapter: RadioAdapter;
  readonly upnpAdapter: UPnPBridgeAdapter;
  readonly spotifyAdapter: SpotifyAdapter;
  readonly appleMusicAdapter: AppleMusicAdapter;
  readonly deezerAdapter: DeezerAdapter;
  readonly amazonMusicAdapter: AmazonMusicAdapter;

  private activeAdapter: PlaybackAdapter;
  private adapters: Record<AudioSourceType, PlaybackAdapter>;
  private onGraphChange: (() => void) | null = null;

  constructor() {
    this.localAdapter = new LocalWebAudioAdapter();
    this.radioAdapter = new RadioAdapter();
    this.upnpAdapter = new UPnPBridgeAdapter(this.localAdapter);
    this.spotifyAdapter = new SpotifyAdapter(this.localAdapter);
    this.appleMusicAdapter = new AppleMusicAdapter(this.localAdapter);
    this.deezerAdapter = new DeezerAdapter(this.localAdapter);
    this.amazonMusicAdapter = new AmazonMusicAdapter(this.localAdapter);

    this.adapters = {
      local: this.localAdapter,
      radio: this.radioAdapter,
      upnp: this.upnpAdapter,
      spotify: this.spotifyAdapter,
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
  }

  isCorsWaveFallback(): boolean {
    return this.activeAdapter === this.radioAdapter && this.radioAdapter.isCorsRestricted();
  }

  async loadTrack(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    this.activeAdapter.pause();
    this.activeAdapter = this.getAdapterForSource(track.source);
    await this.activeAdapter.load(track, callbacks);
    this.onGraphChange?.();
  }

  async play(): Promise<void> {
    await this.activeAdapter.play();
  }

  pause(): void {
    this.activeAdapter.pause();
  }

  seek(seconds: number): void {
    this.activeAdapter.seek(seconds);
  }

  setVolume(volume: number, muted: boolean): void {
    this.activeAdapter.setVolume(volume, muted);
  }

  getAnalyserNode(): AnalyserNode | null {
    return this.activeAdapter.getAnalyserNode();
  }

  dispose(): void {
    Object.values(this.adapters).forEach((adapter) => {
      if (adapter !== this.localAdapter) {
        adapter.dispose();
      }
    });
    this.localAdapter.dispose();
  }
}
