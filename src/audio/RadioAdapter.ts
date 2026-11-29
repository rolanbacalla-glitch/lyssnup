import type { Track } from '../types/media';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';

export class RadioAdapter implements PlaybackAdapter {
  readonly id = 'radio' as const;
  readonly label = 'Live Radio Stream';

  private audioEl: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private analyserNode: AnalyserNode | null = null;

  private currentTrack: Track | null = null;
  private callbacks: PlaybackCallbacks | null = null;
  private volume = 0.8;
  private muted = false;
  private corsRestricted = true;
  private retriedWithoutCors = false;

  private ensureAudioElement(useCors: boolean): HTMLAudioElement {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
    }

    const el = new Audio();
    if (useCors) {
      el.crossOrigin = 'anonymous';
    }
    el.preload = 'none';
    el.volume = this.muted ? 0 : this.volume;

    el.addEventListener('playing', () => {
      this.callbacks?.onTimeUpdate(0);
    });

    el.addEventListener('error', () => {
      if (useCors && !this.retriedWithoutCors && this.currentTrack?.streamUrl) {
        this.retriedWithoutCors = true;
        this.corsRestricted = true;
        const fallbackEl = this.ensureAudioElement(false);
        fallbackEl.src = this.currentTrack.streamUrl;
        void fallbackEl.play().catch(() => {
          this.callbacks?.onError(
            `Live stream unavailable for "${this.currentTrack?.title ?? 'station'}". Try another station.`
          );
        });
        return;
      }
      this.callbacks?.onError(
        `Stream connection interrupted for "${this.currentTrack?.title ?? 'station'}".`
      );
    });

    this.audioEl = el;
    return el;
  }

  private tryAttachWebAudio(el: HTMLAudioElement): void {
    try {
      if (!this.audioCtx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      if (this.mediaSource) {
        try {
          this.mediaSource.disconnect();
        } catch {
          // Ignore
        }
      }
      this.mediaSource = this.audioCtx.createMediaElementSource(el);
      this.gainNode = this.audioCtx.createGain();
      this.analyserNode = this.audioCtx.createAnalyser();
      this.analyserNode.fftSize = 256;
      this.analyserNode.smoothingTimeConstant = 0.82;

      this.gainNode.gain.value = this.muted ? 0 : this.volume;
      this.mediaSource.connect(this.gainNode);
      this.gainNode.connect(this.analyserNode);
      this.analyserNode.connect(this.audioCtx.destination);
      this.corsRestricted = false;
    } catch {
      this.corsRestricted = true;
    }
  }

  isCorsRestricted(): boolean {
    return this.corsRestricted;
  }

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    this.currentTrack = track;
    this.callbacks = callbacks;
    this.retriedWithoutCors = false;
    this.corsRestricted = true;

    const el = this.ensureAudioElement(true);
    el.src = track.streamUrl || '';
    callbacks.onTimeUpdate(0);
    callbacks.onDurationChange(0);
  }

  async play(): Promise<void> {
    if (!this.audioEl || !this.currentTrack) return;

    if (!this.retriedWithoutCors && this.audioEl.crossOrigin === 'anonymous' && !this.mediaSource) {
      this.tryAttachWebAudio(this.audioEl);
    }

    try {
      await this.audioEl.play();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        throw err;
      }
      if (!this.retriedWithoutCors && this.currentTrack.streamUrl) {
        this.retriedWithoutCors = true;
        this.corsRestricted = true;
        const fallbackEl = this.ensureAudioElement(false);
        fallbackEl.src = this.currentTrack.streamUrl;
        await fallbackEl.play();
      } else {
        throw new Error('Playback blocked or stream offline');
      }
    }
  }

  pause(): void {
    this.audioEl?.pause();
  }

  seek(_seconds: number): void {
    // Live radio streams do not support arbitrary seeking
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    const effective = muted ? 0 : this.volume;
    if (this.audioEl) {
      this.audioEl.volume = effective;
    }
    if (this.gainNode && this.audioCtx) {
      this.gainNode.gain.setTargetAtTime(effective, this.audioCtx.currentTime, 0.03);
    }
  }

  getAnalyserNode(): AnalyserNode | null {
    return this.corsRestricted ? null : this.analyserNode;
  }

  getCurrentTime(): number {
    return this.audioEl?.currentTime ?? 0;
  }

  getDuration(): number {
    return 0;
  }

  dispose(): void {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
      this.audioEl = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
  }
}
