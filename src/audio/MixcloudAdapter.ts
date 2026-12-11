import type { Track } from '../types/media';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';

interface MixcloudWidgetEventHandle<T extends (...args: never[]) => void> {
  on(cb: T): void;
  off?(cb?: T): void;
}

interface MixcloudPlayerWidgetInstance {
  ready: Promise<void>;
  play(): Promise<void> | void;
  pause(): Promise<void> | void;
  togglePlay?(): Promise<void> | void;
  seek(seconds: number): Promise<boolean> | void;
  load(feedKey: string, startPlaying?: boolean): Promise<void> | void;
  getPosition?(): Promise<number>;
  getDuration?(): Promise<number>;
  events: {
    play: MixcloudWidgetEventHandle<() => void>;
    pause: MixcloudWidgetEventHandle<() => void>;
    ended: MixcloudWidgetEventHandle<() => void>;
    progress: MixcloudWidgetEventHandle<(seconds: number, duration: number) => void>;
    buffering?: MixcloudWidgetEventHandle<() => void>;
    error?: MixcloudWidgetEventHandle<(err: unknown) => void>;
  };
}

interface MixcloudNamespace {
  PlayerWidget: (iframe: HTMLIFrameElement) => MixcloudPlayerWidgetInstance;
}

declare global {
  interface Window {
    Mixcloud?: MixcloudNamespace;
  }
}

const MIXCLOUD_WIDGET_API_URL = 'https://widget.mixcloud.com/media/js/widgetApi.js';
let mixcloudApiPromise: Promise<void> | null = null;

function loadMixcloudWidgetApi(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser environment required'));
  }
  if (window.Mixcloud?.PlayerWidget) {
    return Promise.resolve();
  }
  if (mixcloudApiPromise) {
    return mixcloudApiPromise;
  }

  mixcloudApiPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${MIXCLOUD_WIDGET_API_URL}"]`
    );
    const timeout = window.setTimeout(() => {
      mixcloudApiPromise = null;
      reject(new Error('Timed out loading Mixcloud Player Widget API'));
    }, 10000);

    const finishIfReady = () => {
      if (window.Mixcloud?.PlayerWidget) {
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
        mixcloudApiPromise = null;
        reject(new Error('Mixcloud Widget API loaded without PlayerWidget'));
      }
    };
    const onError = () => {
      window.clearTimeout(timeout);
      mixcloudApiPromise = null;
      reject(new Error('Failed to load Mixcloud Widget API script'));
    };

    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });

    if (!existing) {
      script.src = MIXCLOUD_WIDGET_API_URL;
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return mixcloudApiPromise;
}

function extractMixcloudFeedKey(track: Track): string {
  if (track.mixcloudKey && track.mixcloudKey.startsWith('/')) {
    return track.mixcloudKey.endsWith('/') ? track.mixcloudKey : `${track.mixcloudKey}/`;
  }
  const urlCandidate = track.externalUrl || track.streamUrl || '';
  if (urlCandidate) {
    try {
      const parsed = new URL(urlCandidate);
      const path = parsed.pathname.replace(/\/+$/, '');
      if (path && path !== '/') {
        return `${path}/`;
      }
    } catch {
      // Fall through
    }
  }
  return '';
}

export class MixcloudAdapter implements PlaybackAdapter {
  readonly id = 'mixcloud' as const;
  readonly label = 'Mixcloud Widget Player';

  private hostEl: HTMLDivElement | null = null;
  private iframe: HTMLIFrameElement | null = null;
  private widget: MixcloudPlayerWidgetInstance | null = null;
  private callbacks: PlaybackCallbacks | null = null;
  private loadSequence = 0;
  private readyPromise: Promise<void> | null = null;
  private currentTime = 0;
  private duration = 0;
  private pendingSeekSeconds = 0;
  private positionPollId: number | null = null;

  private ensureHost(): HTMLDivElement {
    if (this.hostEl && document.body.contains(this.hostEl)) {
      return this.hostEl;
    }
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.dataset.verluneWidgetHost = 'mixcloud';
    el.style.cssText =
      'position:fixed;bottom:0;right:0;width:320px;height:64px;opacity:0.001;pointer-events:none;z-index:-1;overflow:hidden;';
    document.body.appendChild(el);
    this.hostEl = el;
    return el;
  }

  private clearPolling(): void {
    if (this.positionPollId !== null) {
      window.clearInterval(this.positionPollId);
      this.positionPollId = null;
    }
  }

  private teardownIframe(): void {
    this.clearPolling();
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

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    const seq = ++this.loadSequence;
    this.teardownIframe();

    this.callbacks = callbacks;
    this.currentTime = 0;
    this.duration = track.duration > 0 ? track.duration : 0;
    this.pendingSeekSeconds = 0;

    const feedKey = extractMixcloudFeedKey(track);
    if (!feedKey) {
      callbacks.onError('Missing Mixcloud show path for playback.');
      return;
    }

    await loadMixcloudWidgetApi();
    if (seq !== this.loadSequence) return;

    const host = this.ensureHost();
    const iframe = document.createElement('iframe');
    iframe.width = '320';
    iframe.height = '60';
    iframe.allow = 'autoplay; encrypted-media';
    iframe.title = `${track.title} — Mixcloud Player`;
    iframe.src = `https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&mini=1&feed=${encodeURIComponent(feedKey)}`;
    host.appendChild(iframe);
    this.iframe = iframe;

    if (!window.Mixcloud?.PlayerWidget) {
      callbacks.onError('Mixcloud Widget API is unavailable.');
      return;
    }

    const widget = window.Mixcloud.PlayerWidget(iframe);
    this.widget = widget;

    const readyPromise = new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        reject(new Error('Timed out waiting for Mixcloud player widget'));
      }, 12000);

      Promise.resolve(widget.ready)
        .then(() => {
          window.clearTimeout(timer);
          if (seq !== this.loadSequence) {
            resolve();
            return;
          }

          widget.events.play.on(() => {
            if (seq !== this.loadSequence) return;
            this.callbacks?.onPlayStateChange?.(true);
            void Promise.resolve(widget.getDuration?.()).then((dur) => {
              if (
                seq === this.loadSequence &&
                typeof dur === 'number' &&
                Number.isFinite(dur) &&
                dur > 0 &&
                Math.abs(dur - this.duration) > 1
              ) {
                this.duration = dur;
                this.callbacks?.onDurationChange(dur);
              }
            });
          });

          widget.events.pause.on(() => {
            if (seq !== this.loadSequence) return;
            this.callbacks?.onPlayStateChange?.(false);
          });

          widget.events.ended.on(() => {
            if (seq !== this.loadSequence) return;
            this.callbacks?.onEnded();
          });

          widget.events.progress.on((pos, dur) => {
            if (seq !== this.loadSequence) return;
            if (typeof pos === 'number' && Number.isFinite(pos) && pos >= 0) {
              this.currentTime = pos;
              this.callbacks?.onTimeUpdate(pos);
            }
            if (
              typeof dur === 'number' &&
              Number.isFinite(dur) &&
              dur > 0 &&
              Math.abs(dur - this.duration) > 1
            ) {
              this.duration = dur;
              this.callbacks?.onDurationChange(dur);
            }
          });

          widget.events.error?.on(() => {
            if (seq !== this.loadSequence) return;
            this.callbacks?.onError('Mixcloud could not play this mix. Try opening it on mixcloud.com.');
          });

          if (this.pendingSeekSeconds > 0) {
            const target = this.pendingSeekSeconds;
            this.pendingSeekSeconds = 0;
            void widget.seek(target);
          }

          resolve();
        })
        .catch((err) => {
          window.clearTimeout(timer);
          reject(err);
        });
    });

    this.readyPromise = readyPromise;
    try {
      await readyPromise;
    } catch (err) {
      if (seq === this.loadSequence) {
        callbacks.onError(
          err instanceof Error ? err.message : 'Unable to initialize Mixcloud player widget'
        );
      }
    }
  }

  async play(): Promise<void> {
    const seq = this.loadSequence;
    if (this.readyPromise) {
      await this.readyPromise;
    }
    if (seq !== this.loadSequence || !this.widget) return;
    await Promise.resolve(this.widget.play());
    this.callbacks?.onPlayStateChange?.(true);
  }

  pause(): void {
    try {
      void this.widget?.pause();
    } catch {
      // Ignore pause failures
    }
  }

  stop(): void {
    this.loadSequence += 1;
    try {
      void this.widget?.pause();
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
      void this.widget.seek(clamped);
    } catch {
      this.pendingSeekSeconds = clamped;
    }
  }

  setVolume(_volume: number, muted: boolean): void {
    // Mixcloud Widget API does not expose fine-grained volume attenuation;
    // pause cleanly if user explicitly mutes? Keep playback uninterrupted on drag,
    // and let system/tab mixer control hardware output level.
    void muted;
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

  isActive(): boolean {
    return this.widget !== null;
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
