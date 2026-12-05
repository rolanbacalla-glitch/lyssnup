import type { AudioSourceType, Track } from '../types/media';

export interface PlaybackCallbacks {
  onTimeUpdate: (time: number) => void;
  onDurationChange: (duration: number) => void;
  onEnded: () => void;
  onError: (message: string) => void;
  onPlayStateChange?: (isPlaying: boolean) => void;
  onMetadataUpdate?: (patch: Partial<Track>) => void;
  onVolumeChange?: (volume: number, muted: boolean) => void;
}

export interface PlaybackAdapter {
  readonly id: AudioSourceType;
  readonly label: string;
  load(track: Track, callbacks: PlaybackCallbacks): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  stop(): void;
  seek(seconds: number): void;
  setVolume(volume: number, muted: boolean): void;
  getAnalyserNode(): AnalyserNode | null;
  getCurrentTime(): number;
  getDuration(): number;
  dispose(): void;
}
