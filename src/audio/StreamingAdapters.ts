import type { AudioSourceType, StreamingProviderId, Track } from '../types/media';
import type { LocalWebAudioAdapter } from './LocalWebAudioAdapter';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';

class BaseStreamingAdapter implements PlaybackAdapter {
  readonly id: AudioSourceType;
  readonly label: string;
  protected sharedAudio: LocalWebAudioAdapter;
  protected sdkConfigured = false;

  constructor(
    id: StreamingProviderId,
    label: string,
    sharedAudio: LocalWebAudioAdapter
  ) {
    this.id = id;
    this.label = label;
    this.sharedAudio = sharedAudio;
  }

  configureSession(configured: boolean): void {
    this.sdkConfigured = configured;
  }

  isConfigured(): boolean {
    return this.sdkConfigured;
  }

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    await this.sharedAudio.load(track, callbacks);
  }

  async play(): Promise<void> {
    await this.sharedAudio.play();
  }

  pause(): void {
    this.sharedAudio.pause();
  }

  stop(): void {
    this.sharedAudio.stop();
  }

  seek(seconds: number): void {
    this.sharedAudio.seek(seconds);
  }

  setVolume(volume: number, muted: boolean): void {
    this.sharedAudio.setVolume(volume, muted);
  }

  getAnalyserNode(): AnalyserNode | null {
    return this.sharedAudio.getAnalyserNode();
  }

  getCurrentTime(): number {
    return this.sharedAudio.getCurrentTime();
  }

  getDuration(): number {
    return this.sharedAudio.getDuration();
  }

  dispose(): void {
    // Delegated audio graph is owned by LocalWebAudioAdapter
  }
}

export class SpotifyAdapter extends BaseStreamingAdapter {
  constructor(sharedAudio: LocalWebAudioAdapter) {
    super('spotify', 'Spotify Web Playback SDK', sharedAudio);
  }
}

export class AppleMusicAdapter extends BaseStreamingAdapter {
  constructor(sharedAudio: LocalWebAudioAdapter) {
    super('apple-music', 'Apple MusicKit JS', sharedAudio);
  }
}

export class DeezerAdapter extends BaseStreamingAdapter {
  constructor(sharedAudio: LocalWebAudioAdapter) {
    super('deezer', 'Deezer Web SDK', sharedAudio);
  }
}

export class AmazonMusicAdapter extends BaseStreamingAdapter {
  constructor(sharedAudio: LocalWebAudioAdapter) {
    super('amazon-music', 'Amazon Music HD', sharedAudio);
  }
}
