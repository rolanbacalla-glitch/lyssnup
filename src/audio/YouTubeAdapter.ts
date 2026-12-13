import { connectionStatusStore } from '../services/connectionStatusStore';
import type { Track } from '../types/media';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';

interface YTPlayerOptions {
  height?: string | number;
  width?: string | number;
  videoId?: string;
  host?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: { target: YTPlayerInstance }) => void;
    onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
    onError?: (event: { data: number; target: YTPlayerInstance }) => void;
  };
}

interface YTPlayerInstance {
  loadVideoById(videoId: string, startSeconds?: number): void;
  cueVideoById(videoId: string, startSeconds?: number): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  setVolume(volume: number): void;
  getVolume(): number;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
}

interface YTNamespace {
  Player: new (element: HTMLElement | string, options: YTPlayerOptions) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YOUTUBE_IFRAME_API_URL = 'https://www.youtube.com/iframe_api';
const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
let youtubeApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser environment required'));
  }
  if (window.YT?.Player) {
    return Promise.resolve();
  }
  if (youtubeApiPromise) {
    return youtubeApiPromise;
  }

  youtubeApiPromise = new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      youtubeApiPromise = null;
      reject(new Error('Timed out loading YouTube IFrame Player API'));
    }, 12000);

    const finish = () => {
      if (window.YT?.Player) {
        window.clearTimeout(timeout);
        resolve();
        return true;
      }
      return false;
    };

    if (finish()) return;

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      try {
        prevReady?.();
      } catch {
        // Ignore previous callback error
      }
      if (!finish()) {
        window.clearTimeout(timeout);
        youtubeApiPromise = null;
        reject(new Error('YouTube IFrame API loaded without YT.Player'));
      }
    };

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${YOUTUBE_IFRAME_API_URL}"]`
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = YOUTUBE_IFRAME_API_URL;
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        youtubeApiPromise = null;
        reject(new Error('Failed to load YouTube IFrame Player API script'));
      };
      document.head.appendChild(script);
    }
  });

  return youtubeApiPromise;
}

export function extractYouTubeVideoId(track: Track): string {
  if (track.youtubeVideoId && YOUTUBE_VIDEO_ID_RE.test(track.youtubeVideoId.trim())) {
    return track.youtubeVideoId.trim();
  }
  const candidates = [track.externalUrl, track.streamUrl].filter(
    (v): v is string => typeof v === 'string' && v.length > 0
  );
  for (const raw of candidates) {
    try {
      const parsed = new URL(raw);
      const v = parsed.searchParams.get('v')?.trim();
      if (v && YOUTUBE_VIDEO_ID_RE.test(v)) return v;
      const host = parsed.hostname.toLowerCase();
      if (host === 'youtu.be' || host === 'www.youtu.be') {
        const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
        if (YOUTUBE_VIDEO_ID_RE.test(seg)) return seg;
      }
      const match = /^\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]{11})/.exec(parsed.pathname);
      if (match && YOUTUBE_VIDEO_ID_RE.test(match[1])) return match[1];
    } catch {
      // Ignore malformed candidate URL
    }
  }
  return '';
}

function describeYouTubeErrorCode(code: number): string {
  switch (code) {
    case 2:
      return 'Invalid YouTube video ID.';
    case 5:
      return 'This YouTube track could not be played in HTML5 mode.';
    case 100:
      return 'This YouTube video was removed or marked private.';
    case 101:
    case 150:
      return 'The rights holder disabled embedded playback for this track. Open it on YouTube Music or try another version.';
    default:
      return 'YouTube Music playback error.';
  }
}

export class YouTubeAdapter implements PlaybackAdapter {
  readonly id = 'youtube-music' as const;
  readonly label = 'YouTube Music & Official Video Player';

  private hostEl: HTMLDivElement | null = null;
  private stageAnchorEl: HTMLElement | null = null;
  private anchorResizeObserver: ResizeObserver | null = null;
  private anchorLayoutListenerBound = false;
  private rafSyncId: number | null = null;
  private player: YTPlayerInstance | null = null;
  private callbacks: PlaybackCallbacks | null = null;
  private loadSequence = 0;
  private readyPromise: Promise<void> | null = null;
  private currentTime = 0;
  private duration = 0;
  private currentVolume = 0.8;
  private currentMuted = false;
  private currentTitle = 'YouTube Music';
  private pollTimerId: number | null = null;
  private activeVideoId = '';
  private hasStartedPlaying = false;

  /**
   * Attaches the visible YouTube player overlay smoothly over a target DOM anchor
   * (either the NowPlayingStage deck frame or a visible mini dock when away from Listen Now)
   * without ever moving the underlying iframe node in the DOM, preventing reloads.
   * Per YouTube API ToS, the container always remains visible and >= 260x200px while active.
   */
  attachStageHost(anchorEl: HTMLElement | null): void {
    if (this.stageAnchorEl === anchorEl) {
      this.syncHostGeometry();
      return;
    }

    if (this.anchorResizeObserver) {
      this.anchorResizeObserver.disconnect();
      this.anchorResizeObserver = null;
    }

    this.stageAnchorEl = anchorEl;

    if (anchorEl && typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(() => this.syncHostGeometry());
      obs.observe(anchorEl);
      this.anchorResizeObserver = obs;
    }

    this.ensureAnchorListeners();
    this.syncHostGeometry();
  }

  private ensureAnchorListeners(): void {
    if (this.anchorLayoutListenerBound || typeof window === 'undefined') return;
    this.anchorLayoutListenerBound = true;
    window.addEventListener('scroll', this.handleWindowLayoutChange, { passive: true });
    window.addEventListener('resize', this.handleWindowLayoutChange, { passive: true });
  }

  private removeAnchorListeners(): void {
    if (!this.anchorLayoutListenerBound || typeof window === 'undefined') return;
    this.anchorLayoutListenerBound = false;
    window.removeEventListener('scroll', this.handleWindowLayoutChange);
    window.removeEventListener('resize', this.handleWindowLayoutChange);
  }

  private handleWindowLayoutChange = (): void => {
    if (this.rafSyncId !== null) return;
    this.rafSyncId = window.requestAnimationFrame(() => {
      this.rafSyncId = null;
      this.syncHostGeometry();
    });
  };

  private ensureHostElement(): HTMLDivElement {
    if (this.hostEl && document.body.contains(this.hostEl)) {
      return this.hostEl;
    }
    const el = document.createElement('div');
    el.dataset.verluneWidgetHost = 'youtube-music';
    el.style.cssText =
      'position:fixed;left:0;top:0;width:320px;height:200px;z-index:20;overflow:hidden;border-radius:16px;background:#070709;box-shadow:0 20px 50px rgba(0,0,0,0.75);pointer-events:auto;';
    document.body.appendChild(el);
    this.hostEl = el;
    this.ensureAnchorListeners();
    return el;
  }

  private syncHostGeometry(): void {
    const el = this.hostEl;
    if (!el) return;

    const anchor = this.stageAnchorEl;
    if (anchor && document.body.contains(anchor)) {
      const rect = anchor.getBoundingClientRect();
      if (rect.width >= 200 && rect.height >= 200) {
        const computedRadius = window.getComputedStyle(anchor).borderRadius || '16px';
        el.style.left = `${Math.round(rect.left)}px`;
        el.style.top = `${Math.round(rect.top)}px`;
        el.style.right = 'auto';
        el.style.bottom = 'auto';
        el.style.width = `${Math.round(rect.width)}px`;
        el.style.height = `${Math.round(rect.height)}px`;
        el.style.borderRadius = computedRadius;
        el.style.display = 'block';
        return;
      }
    }

    // Visible compliant fallback dock (>= 260x200px) during route/layout transitions
    el.style.left = 'auto';
    el.style.top = 'auto';
    el.style.right = '16px';
    el.style.bottom = '112px';
    el.style.width = '300px';
    el.style.height = '200px';
    el.style.borderRadius = '16px';
    el.style.display = 'block';
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollTimerId = window.setInterval(() => {
      if (!this.player) return;
      try {
        const pos = this.player.getCurrentTime();
        if (typeof pos === 'number' && Number.isFinite(pos) && pos >= 0) {
          this.currentTime = pos;
          this.callbacks?.onTimeUpdate(pos);
        }
        const dur = this.player.getDuration();
        if (
          typeof dur === 'number' &&
          Number.isFinite(dur) &&
          dur > 0 &&
          Math.abs(dur - this.duration) > 1
        ) {
          this.duration = dur;
          this.callbacks?.onDurationChange(dur);
        }
      } catch {
        // Ignore transient YT getters before iframe is ready
      }
    }, 250);
  }

  private stopPolling(): void {
    if (this.pollTimerId !== null) {
      window.clearInterval(this.pollTimerId);
      this.pollTimerId = null;
    }
  }

  private teardownPlayer(): void {
    this.stopPolling();
    if (this.player) {
      try {
        this.player.destroy();
      } catch {
        // Ignore destroy errors
      }
      this.player = null;
    }
    if (this.hostEl) {
      try {
        this.hostEl.remove();
      } catch {
        // Ignore
      }
      this.hostEl = null;
    }
    this.readyPromise = null;
    this.activeVideoId = '';
    this.hasStartedPlaying = false;
  }

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    const seq = ++this.loadSequence;
    this.callbacks = callbacks;
    this.currentTime = 0;
    this.duration = track.duration > 0 ? track.duration : 0;
    this.currentTitle = track.title || 'YouTube Music';
    this.hasStartedPlaying = false;

    const videoId = extractYouTubeVideoId(track);
    if (!videoId) {
      this.teardownPlayer();
      const errMsg = 'Missing valid YouTube video ID for playback.';
      connectionStatusStore.reportSource('youtube-music', {
        phase: 'error',
        detail: errMsg,
      });
      callbacks.onError(errMsg);
      return;
    }

    connectionStatusStore.reportSource('youtube-music', {
      phase: 'connecting',
      detail: `Loading "${this.currentTitle}" via YouTube…`,
    });

    await loadYouTubeIframeApi();
    if (seq !== this.loadSequence) return;

    if (!window.YT?.Player) {
      const errMsg = 'YouTube IFrame Player API is unavailable.';
      connectionStatusStore.reportSource('youtube-music', {
        phase: 'error',
        detail: errMsg,
      });
      callbacks.onError(errMsg);
      return;
    }

    const host = this.ensureHostElement();
    this.syncHostGeometry();

    // If a live YT.Player instance already exists, cue the next video ID directly without recreating the iframe
    if (this.player && this.readyPromise) {
      try {
        await this.readyPromise;
        if (seq !== this.loadSequence || !this.player) return;
        this.activeVideoId = videoId;
        this.player.cueVideoById(videoId, 0);
        return;
      } catch {
        this.teardownPlayer();
      }
    }

    host.replaceChildren();
    const mountTarget = document.createElement('div');
    mountTarget.style.cssText = 'width:100%;height:100%;';
    host.appendChild(mountTarget);

    this.activeVideoId = videoId;

    const readyPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Timed out initializing YouTube player.'));
        }
      }, 15000);

      const player = new window.YT!.Player(mountTarget, {
        width: '100%',
        height: '100%',
        videoId,
        host: 'https://www.youtube-nocookie.com',
        playerVars: {
          autoplay: 0,
          controls: 1,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          enablejsapi: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (ev) => {
            window.clearTimeout(timer);
            if (seq !== this.loadSequence) {
              if (!settled) {
                settled = true;
                resolve();
              }
              return;
            }
            this.applyPlayerVolume(ev.target);
            const dur = ev.target.getDuration();
            if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
              this.duration = dur;
              this.callbacks?.onDurationChange(dur);
            }
            if (!settled) {
              settled = true;
              resolve();
            }
          },
          onStateChange: (ev) => {
            if (seq !== this.loadSequence) return;
            const YTState = window.YT?.PlayerState;
            if (!YTState) return;

            if (ev.data === YTState.PLAYING) {
              this.hasStartedPlaying = true;
              this.startPolling();
              this.applyPlayerVolume(ev.target);
              const dur = ev.target.getDuration();
              if (
                typeof dur === 'number' &&
                Number.isFinite(dur) &&
                dur > 0 &&
                Math.abs(dur - this.duration) > 1
              ) {
                this.duration = dur;
                this.callbacks?.onDurationChange(dur);
              }
              this.callbacks?.onPlayStateChange?.(true);
              connectionStatusStore.reportSource('youtube-music', {
                phase: 'connected',
                detail: `Playing "${this.currentTitle}" via YouTube`,
              });
            } else if (ev.data === YTState.BUFFERING) {
              connectionStatusStore.reportSource('youtube-music', {
                phase: 'buffering',
                detail: `Buffering "${this.currentTitle}"…`,
              });
            } else if (ev.data === YTState.PAUSED) {
              this.stopPolling();
              const pos = ev.target.getCurrentTime();
              if (typeof pos === 'number' && Number.isFinite(pos) && pos >= 0) {
                this.currentTime = pos;
                this.callbacks?.onTimeUpdate(pos);
              }
              if (this.hasStartedPlaying) {
                this.callbacks?.onPlayStateChange?.(false);
                connectionStatusStore.reportSource('youtube-music', {
                  phase: 'idle',
                  label: 'Paused',
                  detail: `"${this.currentTitle}" paused.`,
                });
              }
            } else if (ev.data === YTState.ENDED) {
              this.stopPolling();
              this.callbacks?.onEnded();
            }
          },
          onError: (ev) => {
            window.clearTimeout(timer);
            const msg = describeYouTubeErrorCode(ev.data);
            if (!settled) {
              settled = true;
              reject(new Error(msg));
            }
            if (seq === this.loadSequence) {
              this.stopPolling();
              connectionStatusStore.reportSource('youtube-music', {
                phase: 'error',
                detail: msg,
                action: { kind: 'retry', label: 'Retry' },
              });
              this.callbacks?.onError(msg);
            }
          },
        },
      });

      this.player = player;
    });

    this.readyPromise = readyPromise;
    try {
      await readyPromise;
    } catch (err) {
      if (seq === this.loadSequence) {
        const errMsg =
          err instanceof Error ? err.message : 'Unable to initialize YouTube player.';
        connectionStatusStore.reportSource('youtube-music', {
          phase: 'error',
          detail: errMsg,
          action: { kind: 'retry', label: 'Retry' },
        });
        callbacks.onError(errMsg);
      }
    }
  }

  private applyPlayerVolume(player: YTPlayerInstance): void {
    try {
      const pct = Math.round(Math.max(0, Math.min(1, this.currentVolume)) * 100);
      player.setVolume(pct);
      if (this.currentMuted || pct === 0) {
        player.mute();
      } else {
        player.unMute();
      }
    } catch {
      // Ignore volume sync errors during player startup
    }
  }

  async play(): Promise<void> {
    const seq = this.loadSequence;
    if (this.readyPromise) {
      await this.readyPromise;
    }
    if (seq !== this.loadSequence || !this.player) return;
    this.syncHostGeometry();
    this.applyPlayerVolume(this.player);
    this.player.playVideo();
  }

  pause(): void {
    this.stopPolling();
    try {
      this.player?.pauseVideo();
    } catch {
      // Ignore pause errors
    }
  }

  stop(): void {
    this.loadSequence += 1;
    try {
      this.player?.stopVideo();
    } catch {
      // Ignore stop errors
    }
    this.teardownPlayer();
    this.callbacks = null;
    this.currentTime = 0;
    this.duration = 0;
  }

  seek(seconds: number): void {
    const clamped = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    this.currentTime = clamped;
    try {
      this.player?.seekTo(clamped, true);
    } catch {
      // Ignore seek errors before player ready
    }
  }

  setVolume(volume: number, muted: boolean): void {
    this.currentVolume = Math.max(0, Math.min(1, volume));
    this.currentMuted = Boolean(muted);
    if (this.player) {
      this.applyPlayerVolume(this.player);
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

  isActive(): boolean {
    return this.player !== null && Boolean(this.activeVideoId);
  }

  dispose(): void {
    this.stop();
    if (this.anchorResizeObserver) {
      this.anchorResizeObserver.disconnect();
      this.anchorResizeObserver = null;
    }
    if (this.rafSyncId !== null) {
      window.cancelAnimationFrame(this.rafSyncId);
      this.rafSyncId = null;
    }
    this.removeAnchorListeners();
    this.stageAnchorEl = null;
  }
}
