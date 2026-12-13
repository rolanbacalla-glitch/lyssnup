import { isMobileOrTabletDevice } from '../hooks/useMobileWakeLock';
import { connectionStatusStore } from '../services/connectionStatusStore';
import type { Track } from '../types/media';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';

interface SoundCloudSoundMetadata {
  id?: number;
  title?: string;
  duration?: number;
  artwork_url?: string;
  permalink_url?: string;
  user?: {
    username?: string;
    avatar_url?: string;
  };
}

interface SoundCloudWidgetInstance {
  bind(eventName: string, listener: (payload?: unknown) => void): void;
  unbind(eventName: string): void;
  load(url: string, options?: Record<string, unknown>): void;
  play(): void;
  pause(): void;
  toggle(): void;
  seekTo(milliseconds: number): void;
  setVolume(volumePercent: number): void;
  next?(): void;
  prev?(): void;
  getDuration(callback: (durationMs: number) => void): void;
  getPosition(callback: (positionMs: number) => void): void;
  getCurrentSound(callback: (sound: SoundCloudSoundMetadata | null) => void): void;
  getSounds?(callback: (sounds: SoundCloudSoundMetadata[]) => void): void;
  getCurrentSoundIndex?(callback: (idx: number) => void): void;
}

interface SoundCloudWidgetNamespace {
  (iframe: HTMLIFrameElement): SoundCloudWidgetInstance;
  Events: {
    READY: string;
    PLAY: string;
    PAUSE: string;
    FINISH: string;
    PLAY_PROGRESS: string;
    SEEK: string;
    ERROR: string;
  };
}

declare global {
  interface Window {
    SC?: {
      Widget: SoundCloudWidgetNamespace;
    };
  }
}

const SOUNDCLOUD_WIDGET_API_URL = 'https://w.soundcloud.com/player/api.js';
let soundCloudApiPromise: Promise<void> | null = null;

function loadSoundCloudWidgetApi(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser environment required'));
  }
  if (window.SC?.Widget) {
    return Promise.resolve();
  }
  if (soundCloudApiPromise) {
    return soundCloudApiPromise;
  }

  soundCloudApiPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${SOUNDCLOUD_WIDGET_API_URL}"]`
    );
    const timeout = window.setTimeout(() => {
      soundCloudApiPromise = null;
      reject(new Error('Timed out loading SoundCloud Widget API'));
    }, 10000);

    const finishIfReady = () => {
      if (window.SC?.Widget) {
        window.clearTimeout(timeout);
        resolve();
        return true;
      }
      return false;
    };

    if (finishIfReady()) return;

    const script = existing ?? document.createElement('script');
    const onLoad = () => {
      if (!finishIfReady()) {
        window.clearTimeout(timeout);
        soundCloudApiPromise = null;
        reject(new Error('SoundCloud Widget API loaded without SC.Widget'));
      }
    };
    const onError = () => {
      window.clearTimeout(timeout);
      soundCloudApiPromise = null;
      reject(new Error('Failed to load SoundCloud Widget API script'));
    };

    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });

    if (!existing) {
      script.src = SOUNDCLOUD_WIDGET_API_URL;
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return soundCloudApiPromise;
}

export class SoundCloudAdapter implements PlaybackAdapter {
  readonly id = 'soundcloud' as const;
  readonly label = 'SoundCloud Widget Player';

  private hostEl: HTMLDivElement | null = null;
  private iframe: HTMLIFrameElement | null = null;
  private widget: SoundCloudWidgetInstance | null = null;
  private callbacks: PlaybackCallbacks | null = null;
  private loadSequence = 0;
  private readyPromise: Promise<void> | null = null;
  private currentTime = 0;
  private duration = 0;
  private pendingVolume = 0.85;
  private pendingMuted = false;
  private pendingSeekSeconds = 0;
  private soundsCount = 1;
  private currentSoundIndex = 0;
  private playConfirmTimer: number | null = null;
  private confirmedPlaying = false;
  private currentTitle = 'SoundCloud';

  private ensureHost(): HTMLDivElement {
    if (this.hostEl && document.body.contains(this.hostEl)) {
      return this.hostEl;
    }
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.dataset.verluneWidgetHost = 'soundcloud';
    el.style.cssText =
      'position:fixed;bottom:0;right:0;width:320px;height:120px;opacity:0.001;pointer-events:none;z-index:-1;overflow:hidden;';
    document.body.appendChild(el);
    this.hostEl = el;
    return el;
  }

  private clearConfirmTimer(): void {
    if (this.playConfirmTimer !== null) {
      window.clearTimeout(this.playConfirmTimer);
      this.playConfirmTimer = null;
    }
  }

  private teardownIframe(): void {
    this.clearConfirmTimer();
    if (this.widget && window.SC?.Widget?.Events) {
      const ev = window.SC.Widget.Events;
      try {
        this.widget.unbind(ev.READY);
        this.widget.unbind(ev.PLAY);
        this.widget.unbind(ev.PAUSE);
        this.widget.unbind(ev.PLAY_PROGRESS);
        this.widget.unbind(ev.FINISH);
        this.widget.unbind(ev.ERROR);
      } catch {
        // Ignore unbind errors
      }
    }
    if (this.iframe) {
      try {
        this.iframe.src = 'about:blank';
        this.iframe.remove();
      } catch {
        // Ignore cleanup errors
      }
      this.iframe = null;
    }
    this.widget = null;
    this.readyPromise = null;
  }

  private syncMetadataFromWidget(seq: number): void {
    const widget = this.widget;
    if (!widget || seq !== this.loadSequence) return;

    widget.getDuration((durationMs) => {
      if (seq !== this.loadSequence) return;
      const secs = Number.isFinite(durationMs) && durationMs > 0 ? durationMs / 1000 : 0;
      if (secs > 0 && Math.abs(secs - this.duration) > 0.5) {
        this.duration = secs;
        this.callbacks?.onDurationChange(secs);
      }
    });

    widget.getSounds?.((sounds) => {
      if (seq === this.loadSequence && Array.isArray(sounds) && sounds.length > 0) {
        this.soundsCount = sounds.length;
      }
    });

    widget.getCurrentSoundIndex?.((idx) => {
      if (seq === this.loadSequence && typeof idx === 'number') {
        this.currentSoundIndex = idx;
      }
    });

    widget.getCurrentSound((sound) => {
      if (seq !== this.loadSequence || !sound) return;
      const durSecs =
        typeof sound.duration === 'number' && sound.duration > 0 ? sound.duration / 1000 : 0;
      const art = (sound.artwork_url || sound.user?.avatar_url || '')
        .replace('http://', 'https://')
        .replace('-large.', '-t500x500.');
      const patch: Partial<Track> = {};
      if (sound.title) patch.title = sound.title;
      if (sound.user?.username) patch.artist = sound.user.username;
      if (art) patch.coverUrl = art;
      if (durSecs > 0) {
        patch.duration = durSecs;
        this.duration = durSecs;
      }
      if (Object.keys(patch).length > 0) {
        this.callbacks?.onMetadataUpdate?.(patch);
      }
    });
  }

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    const seq = ++this.loadSequence;
    this.teardownIframe();

    this.callbacks = callbacks;
    this.currentTime = 0;
    this.duration = track.duration > 0 ? track.duration : 0;
    this.pendingSeekSeconds = 0;
    this.soundsCount = 1;
    this.currentSoundIndex = 0;
    this.confirmedPlaying = false;
    this.currentTitle = track.title || 'SoundCloud';
    connectionStatusStore.reportSource('soundcloud', {
      phase: 'connecting',
      detail: `Loading SoundCloud player for "${this.currentTitle}"…`,
    });

    const scUrl = track.soundcloudUrl || track.externalUrl || '';
    if (!scUrl) {
      callbacks.onError('Missing SoundCloud URL for playback.');
      return;
    }

    await loadSoundCloudWidgetApi();
    if (seq !== this.loadSequence) return;

    const host = this.ensureHost();
    const iframe = document.createElement('iframe');
    iframe.width = '320';
    iframe.height = '120';
    iframe.allow = 'autoplay; encrypted-media';
    iframe.title = `${track.title} — SoundCloud Player`;
    iframe.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(
      scUrl
    )}&auto_play=false&buying=false&liking=false&download=false&sharing=false&show_artwork=false&show_comments=false&show_playcount=false&show_user=false&hide_related=true&visual=false`;
    host.appendChild(iframe);
    this.iframe = iframe;

    const scNamespace = window.SC?.Widget;
    if (!scNamespace) {
      callbacks.onError('SoundCloud Widget API is unavailable.');
      return;
    }

    const widget = scNamespace(iframe);
    this.widget = widget;
    const ev = scNamespace.Events;

    const readyPromise = new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        reject(new Error('Timed out waiting for SoundCloud player widget'));
      }, 12000);

      widget.bind(ev.READY, () => {
        window.clearTimeout(timer);
        if (seq !== this.loadSequence) {
          resolve();
          return;
        }

        widget.setVolume(
          this.pendingMuted ? 0 : Math.round(Math.max(0, Math.min(1, this.pendingVolume)) * 100)
        );
        this.syncMetadataFromWidget(seq);

        if (this.pendingSeekSeconds > 0) {
          const ms = Math.round(this.pendingSeekSeconds * 1000);
          this.pendingSeekSeconds = 0;
          widget.seekTo(ms);
        }

        resolve();
      });

      widget.bind(ev.PLAY, () => {
        if (seq !== this.loadSequence) return;
        this.confirmedPlaying = true;
        this.clearConfirmTimer();
        this.callbacks?.onPlayStateChange?.(true);
        connectionStatusStore.reportSource('soundcloud', {
          phase: 'connected',
          detail: `Playing "${this.currentTitle}" via SoundCloud`,
        });
        this.syncMetadataFromWidget(seq);
      });

      widget.bind(ev.PAUSE, () => {
        if (seq !== this.loadSequence) return;
        this.callbacks?.onPlayStateChange?.(false);
        connectionStatusStore.reportSource('soundcloud', {
          phase: 'idle',
          label: 'Paused',
          detail: `"${this.currentTitle}" paused.`,
        });
      });

      widget.bind(ev.PLAY_PROGRESS, (payload) => {
        if (seq !== this.loadSequence) return;
        const p = payload as { currentPosition?: number } | undefined;
        const ms = typeof p?.currentPosition === 'number' ? p.currentPosition : 0;
        const sec = ms > 0 ? ms / 1000 : 0;
        if (sec > 0 && !this.confirmedPlaying) {
          this.confirmedPlaying = true;
          this.clearConfirmTimer();
          this.callbacks?.onPlayStateChange?.(true);
          connectionStatusStore.reportSource('soundcloud', {
            phase: 'connected',
            detail: `Playing "${this.currentTitle}" via SoundCloud`,
          });
        }
        this.currentTime = sec;
        this.callbacks?.onTimeUpdate(sec);
      });

      widget.bind(ev.FINISH, () => {
        if (seq !== this.loadSequence) return;
        if (this.soundsCount > 1 && this.currentSoundIndex + 1 < this.soundsCount) {
          // Multi-track set/playlist: SoundCloud Widget automatically advances to next sound
          this.currentSoundIndex += 1;
          return;
        }
        this.callbacks?.onEnded();
      });

      widget.bind(ev.ERROR, () => {
        if (seq !== this.loadSequence) return;
        const errMsg =
          'SoundCloud could not stream this item inside the widget. It may be private or embed-restricted.';
        connectionStatusStore.reportSource('soundcloud', {
          phase: 'error',
          detail: errMsg,
          action: { kind: 'retry', label: 'Retry' },
        });
        this.callbacks?.onError(errMsg);
      });
    });

    this.readyPromise = readyPromise;
    try {
      await readyPromise;
    } catch (err) {
      if (seq === this.loadSequence) {
        const errMsg =
          err instanceof Error ? err.message : 'Unable to initialize SoundCloud widget';
        connectionStatusStore.reportSource('soundcloud', {
          phase: 'error',
          detail: errMsg,
          action: { kind: 'retry', label: 'Retry' },
        });
        callbacks.onError(errMsg);
      }
    }
  }

  async play(): Promise<void> {
    const seq = this.loadSequence;
    this.confirmedPlaying = false;
    connectionStatusStore.reportSource('soundcloud', {
      phase: 'connecting',
      detail: `Starting SoundCloud audio for "${this.currentTitle}"…`,
    });
    if (this.readyPromise) {
      await this.readyPromise;
    }
    if (seq !== this.loadSequence || !this.widget) return;
    this.widget.play();

    this.clearConfirmTimer();
    const waitMs = isMobileOrTabletDevice() ? 4200 : 6000;
    this.playConfirmTimer = window.setTimeout(() => {
      this.playConfirmTimer = null;
      if (seq !== this.loadSequence || this.confirmedPlaying) return;
      this.callbacks?.onPlayStateChange?.(false);
      connectionStatusStore.reportSource('soundcloud', {
        phase: 'audio-blocked',
        label: 'Tap for sound',
        detail:
          'Mobile browser blocked embedded SoundCloud audio — tap Retry or open this track in the SoundCloud app.',
        action: { kind: 'unlock-audio', label: 'Retry SoundCloud' },
      });
    }, waitMs);
  }

  pause(): void {
    this.clearConfirmTimer();
    try {
      this.widget?.pause();
    } catch {
      // Ignore pause errors
    }
  }

  stop(): void {
    this.loadSequence += 1;
    try {
      this.widget?.pause();
    } catch {
      // Ignore pause errors
    }
    this.teardownIframe();
    this.callbacks = null;
    this.currentTime = 0;
    this.duration = 0;
  }

  seek(seconds: number): void {
    const clamped = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    this.currentTime = clamped;
    if (!this.widget) {
      this.pendingSeekSeconds = clamped;
      return;
    }
    try {
      this.widget.seekTo(Math.round(clamped * 1000));
    } catch {
      this.pendingSeekSeconds = clamped;
    }
  }

  setVolume(volume: number, muted: boolean): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.85));
    this.pendingVolume = clamped;
    this.pendingMuted = muted;
    try {
      this.widget?.setVolume(muted ? 0 : Math.round(clamped * 100));
    } catch {
      // Ignore pre-ready volume errors
    }
  }

  nextSound(): boolean {
    if (this.widget && this.soundsCount > 1 && this.currentSoundIndex + 1 < this.soundsCount) {
      this.widget.next?.();
      return true;
    }
    return false;
  }

  prevSound(): boolean {
    if (this.widget && this.soundsCount > 1 && this.currentSoundIndex > 0) {
      this.widget.prev?.();
      return true;
    }
    return false;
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

  isPlaylistActive(): boolean {
    return this.soundsCount > 1;
  }

  dispose(): void {
    this.stop();
    if (this.hostEl) {
      try {
        this.hostEl.remove();
      } catch {
        // Ignore
      }
      this.hostEl = null;
    }
  }
}
