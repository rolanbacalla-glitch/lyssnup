import type { Track } from '../types/media';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';

export class RadioAdapter implements PlaybackAdapter {
  readonly id = 'radio' as const;
  readonly label = 'Live Radio Stream';

  private audioEl: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private mediaSourceElement: HTMLAudioElement | null = null;
  private gainNode: GainNode | null = null;
  private analyserNode: AnalyserNode | null = null;

  private currentTrack: Track | null = null;
  private callbacks: PlaybackCallbacks | null = null;
  private onGraphChange: (() => void) | null = null;
  private volume = 0.8;
  private muted = false;
  private corsRestricted = true;
  private fallbackStep: 'proxy' | 'direct-cors' | 'direct-nocors' = 'proxy';

  setGraphChangeListener(listener: (() => void) | null): void {
    this.onGraphChange = listener;
  }

  private getTargetSrc(step: 'proxy' | 'direct-cors' | 'direct-nocors'): string {
    const raw = this.currentTrack?.streamUrl || '';
    if (!raw) return '';
    if (step === 'proxy' && raw.startsWith('https://')) {
      return `/api/radio-stream?url=${encodeURIComponent(raw)}`;
    }
    return raw;
  }

  private ensureAudioElement(useCors: boolean): HTMLAudioElement {
    // Detach previous element reference BEFORE clearing src so queued error events from it are ignored.
    if (this.audioEl) {
      const prevEl = this.audioEl;
      this.audioEl = null;
      prevEl.pause();
      prevEl.removeAttribute('src');
      prevEl.load();
    }

    if (this.mediaSource) {
      try {
        this.mediaSource.disconnect();
      } catch {
        // Ignore
      }
      this.mediaSource = null;
      this.mediaSourceElement = null;
    }

    const el = new Audio();
    if (useCors) {
      el.crossOrigin = 'anonymous';
    }
    el.preload = 'none';
    el.volume = useCors ? 1 : this.muted ? 0 : this.volume;

    el.addEventListener('playing', () => {
      if (this.audioEl !== el) return;
      this.callbacks?.onTimeUpdate(0);
    });

    el.addEventListener('error', () => {
      if (this.audioEl !== el || !this.currentTrack?.streamUrl) return;

      if (this.fallbackStep === 'proxy') {
        this.fallbackStep = 'direct-cors';
        const directCorsEl = this.ensureAudioElement(true);
        directCorsEl.src = this.getTargetSrc('direct-cors');
        this.tryAttachWebAudio(directCorsEl);
        void directCorsEl.play().catch((err) => {
          if (this.audioEl !== directCorsEl) return;
          if (err instanceof DOMException && err.name === 'NotAllowedError') return;
          this.fallbackToDirectNoCors();
        });
        return;
      }

      if (this.fallbackStep === 'direct-cors') {
        this.fallbackToDirectNoCors();
        return;
      }

      this.callbacks?.onError(
        `Stream connection interrupted for "${this.currentTrack?.title ?? 'station'}".`
      );
    });

    this.audioEl = el;
    return el;
  }

  private fallbackToDirectNoCors(): void {
    if (!this.currentTrack?.streamUrl) return;
    this.fallbackStep = 'direct-nocors';
    this.corsRestricted = true;
    this.onGraphChange?.();
    const fallbackEl = this.ensureAudioElement(false);
    fallbackEl.src = this.getTargetSrc('direct-nocors');
    void fallbackEl.play().catch((err) => {
      if (this.audioEl !== fallbackEl) return;
      if (err instanceof DOMException && err.name === 'NotAllowedError') return;
      this.callbacks?.onError(
        `Live stream unavailable for "${this.currentTrack?.title ?? 'station'}". Try another station.`
      );
    });
  }

  private tryAttachWebAudio(el: HTMLAudioElement): void {
    try {
      if (!this.audioCtx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.audioCtx = new AudioCtx();
      }

      if (!this.gainNode || !this.analyserNode) {
        this.analyserNode = this.audioCtx.createAnalyser();
        this.analyserNode.fftSize = 4096;
        this.analyserNode.smoothingTimeConstant = 0.72;
        this.analyserNode.minDecibels = -88;
        this.analyserNode.maxDecibels = -16;

        this.gainNode = this.audioCtx.createGain();
        // Pre-fader routing: analyser sits BEFORE gainNode so EQ stays responsive at any volume
        this.analyserNode.connect(this.gainNode);
        this.gainNode.connect(this.audioCtx.destination);
      }

      this.gainNode.gain.value = this.muted ? 0 : this.volume;
      // Avoid double attenuation when Web Audio drives output gain
      el.volume = 1;

      if (this.mediaSourceElement !== el) {
        if (this.mediaSource) {
          try {
            this.mediaSource.disconnect();
          } catch {
            // Ignore
          }
        }
        this.mediaSource = this.audioCtx.createMediaElementSource(el);
        this.mediaSourceElement = el;
        this.mediaSource.connect(this.analyserNode);
      }

      this.corsRestricted = false;
      this.onGraphChange?.();
    } catch {
      el.volume = this.muted ? 0 : this.volume;
      this.corsRestricted = true;
      this.onGraphChange?.();
    }
  }

  isCorsRestricted(): boolean {
    return this.corsRestricted;
  }

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    this.currentTrack = track;
    this.callbacks = callbacks;
    this.fallbackStep = track.streamUrl?.startsWith('https://') ? 'proxy' : 'direct-cors';
    this.corsRestricted = true;

    const el = this.ensureAudioElement(true);
    el.src = this.getTargetSrc(this.fallbackStep);
    callbacks.onTimeUpdate(0);
    callbacks.onDurationChange(0);
    this.onGraphChange?.();
  }

  async play(): Promise<void> {
    if (!this.audioEl || !this.currentTrack) return;

    if (this.fallbackStep !== 'direct-nocors' && this.audioEl.crossOrigin === 'anonymous') {
      this.tryAttachWebAudio(this.audioEl);
    }

    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await Promise.race([
        this.audioCtx.resume().catch(() => undefined),
        new Promise<void>((resolve) => window.setTimeout(resolve, 180)),
      ]);
    }

    const activeEl = this.audioEl;
    if (!activeEl) return;

    try {
      await activeEl.play();
    } catch (err) {
      if (this.audioEl !== activeEl) return;
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        throw err;
      }

      if (this.fallbackStep === 'proxy' && this.currentTrack.streamUrl) {
        this.fallbackStep = 'direct-cors';
        const directCorsEl = this.ensureAudioElement(true);
        directCorsEl.src = this.getTargetSrc('direct-cors');
        this.tryAttachWebAudio(directCorsEl);
        try {
          await directCorsEl.play();
          return;
        } catch (directErr) {
          if (this.audioEl !== directCorsEl) return;
          if (directErr instanceof DOMException && directErr.name === 'NotAllowedError') {
            throw directErr;
          }
        }
      }

      if (this.fallbackStep !== 'direct-nocors' && this.currentTrack.streamUrl) {
        this.fallbackStep = 'direct-nocors';
        this.corsRestricted = true;
        this.onGraphChange?.();
        const fallbackEl = this.ensureAudioElement(false);
        fallbackEl.src = this.getTargetSrc('direct-nocors');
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
      this.audioEl.volume = this.corsRestricted ? effective : 1;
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
      const prevEl = this.audioEl;
      this.audioEl = null;
      prevEl.pause();
      prevEl.removeAttribute('src');
      prevEl.load();
    }
    if (this.mediaSource) {
      try {
        this.mediaSource.disconnect();
      } catch {
        // Ignore
      }
      this.mediaSource = null;
      this.mediaSourceElement = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
  }
}
