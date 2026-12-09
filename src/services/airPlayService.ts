import type { Track } from '../types/media';

/**
 * AirPlay support for Safari / iOS / macOS (WebKit).
 *
 * The main players route their <audio> elements through Web Audio
 * (`createMediaElementSource`), which makes the element's native output silent
 * and therefore un-AirPlayable. We use a dedicated, hidden <audio> element that
 * plays the same stream URL natively; when the user picks an AirPlay target we
 * hand playback over to it and pause the local player (and hand back on stop).
 */

interface WebKitAudioElement extends HTMLAudioElement {
  webkitShowPlaybackTargetPicker?: () => void;
  webkitCurrentPlaybackTargetIsWireless?: boolean;
}

export interface AirPlayStatus {
  /** Browser exposes the AirPlay API (Safari / WebKit). */
  isSupported: boolean;
  /** At least one AirPlay target has been detected nearby. */
  isAvailable: boolean;
  /** Audio is currently routed to an AirPlay target. */
  isActive: boolean;
}

export interface AirPlayHandoff {
  /** Current local playback position, used to start the AirPlay stream in sync. */
  getLocalPosition?: () => number;
  /** Called when the user routes audio to an AirPlay device. */
  onActivated: (positionSeconds: number) => void;
  /** Called when AirPlay stops; receives the last known position. */
  onDeactivated: (positionSeconds: number, wasPlaying: boolean) => void;
  /** Called when OS / hardware / AirPlay route volume changes externally. */
  onVolumeChange?: (volume: number, muted: boolean) => void;
}

type Listener = (status: AirPlayStatus) => void;

export function resolveAirPlayUrl(track: Track): string | null {
  if (track.source === 'spotify' && track.spotifyUri) return null; // DRM, cannot be re-streamed
  const url = track.streamUrl || track.objectUrl;
  if (!url) return null;
  if (url.startsWith('/')) return new URL(url, window.location.origin).toString();
  return url;
}

class AirPlayController {
  private el: WebKitAudioElement | null = null;
  private status: AirPlayStatus = { isSupported: false, isAvailable: false, isActive: false };
  private listeners = new Set<Listener>();
  private handoff: AirPlayHandoff | null = null;
  private loadedUrl: string | null = null;
  private desiredVolume = 0.8;
  private desiredMuted = false;
  private lastInternalWriteAt = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      this.status.isSupported =
        'WebKitPlaybackTargetAvailabilityEvent' in window ||
        typeof (document.createElement('audio') as WebKitAudioElement)
          .webkitShowPlaybackTargetPicker === 'function';
    }
  }

  getStatus(): AirPlayStatus {
    return this.status;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setHandoff(handoff: AirPlayHandoff | null): void {
    this.handoff = handoff;
  }

  private emit(patch: Partial<AirPlayStatus>): void {
    this.status = { ...this.status, ...patch };
    this.listeners.forEach((l) => l(this.status));
  }

  private ensureElement(): WebKitAudioElement {
    if (this.el) return this.el;
    const el = document.createElement('audio') as WebKitAudioElement;
    el.preload = 'none';
    el.setAttribute('x-webkit-airplay', 'allow');
    el.setAttribute('playsinline', '');
    el.style.display = 'none';
    this.lastInternalWriteAt = performance.now();
    el.volume = this.desiredVolume;
    el.muted = this.desiredMuted;
    document.body.appendChild(el);

    el.addEventListener('webkitplaybacktargetavailabilitychanged', (event: Event) => {
      const availability = (event as Event & { availability?: string }).availability;
      this.emit({ isAvailable: availability === 'available' });
    });

    el.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', () => {
      const wireless = Boolean(el.webkitCurrentPlaybackTargetIsWireless);
      if (wireless === this.status.isActive) return;
      if (wireless) {
        this.lastInternalWriteAt = performance.now();
        try {
          el.volume = this.desiredVolume;
          el.muted = this.desiredMuted;
        } catch {
          // Ignore if read-only in this WebKit route
        }
        this.emit({ isActive: true });
        this.handoff?.onActivated(el.currentTime);
        void el.play().catch(() => undefined);
      } else {
        const position = el.currentTime;
        const wasPlaying = !el.paused;
        el.pause();
        this.emit({ isActive: false });
        this.handoff?.onDeactivated(position, wasPlaying);
      }
    });

    el.addEventListener('volumechange', () => {
      if (!this.status.isActive) return;
      if (performance.now() - this.lastInternalWriteAt < 250) return;
      const nextVol = Number.isFinite(el.volume) ? Math.max(0, Math.min(1, el.volume)) : this.desiredVolume;
      const nextMuted = Boolean(el.muted) || nextVol === 0;
      if (
        Math.abs(nextVol - this.desiredVolume) > 0.008 ||
        nextMuted !== this.desiredMuted
      ) {
        this.desiredVolume = nextVol;
        this.desiredMuted = nextMuted;
        this.handoff?.onVolumeChange?.(nextVol, nextMuted);
      }
    });

    this.el = el;
    return el;
  }

  /**
   * Prepare the hidden element for the given track and open the native
   * AirPlay picker. Must be called synchronously from a user gesture (tap).
   */
  showPicker(track: Track, startSeconds?: number): 'ok' | 'unsupported' | 'unavailable' {
    if (!this.status.isSupported) return 'unsupported';
    const start = startSeconds ?? this.handoff?.getLocalPosition?.() ?? 0;
    const url = resolveAirPlayUrl(track);
    if (!url) return 'unavailable';

    const el = this.ensureElement();
    if (this.loadedUrl !== url) {
      el.src = url;
      this.loadedUrl = url;
      if (!track.isLiveRadio && start > 0) {
        el.addEventListener(
          'loadedmetadata',
          () => {
            try {
              el.currentTime = start;
            } catch {
              /* ignore seek errors */
            }
          },
          { once: true }
        );
      }
    }
    if (typeof el.webkitShowPlaybackTargetPicker !== 'function') return 'unsupported';
    el.webkitShowPlaybackTargetPicker();
    return 'ok';
  }

  /** Swap the stream while AirPlay is active (track changed). */
  loadTrack(track: Track, autoPlay: boolean): void {
    if (!this.el || !this.status.isActive) return;
    const url = resolveAirPlayUrl(track);
    if (!url) {
      this.el.pause();
      return;
    }
    if (this.loadedUrl !== url) {
      this.el.src = url;
      this.loadedUrl = url;
    }
    if (autoPlay) void this.el.play().catch(() => undefined);
  }

  /** Stop AirPlay output (e.g. user picked another output). */
  stop(): void {
    if (!this.el) return;
    const wasActive = this.status.isActive;
    const position = this.el.currentTime;
    this.el.pause();
    this.loadedUrl = null;
    if (wasActive) {
      this.emit({ isActive: false });
      this.handoff?.onDeactivated(position, false);
    }
    this.el.removeAttribute('src');
    this.el.load();
  }

  getPosition(): number {
    return this.el?.currentTime ?? 0;
  }

  pause(): void {
    this.el?.pause();
  }

  play(): void {
    void this.el?.play().catch(() => undefined);
  }

  seek(seconds: number): void {
    if (this.el) this.el.currentTime = seconds;
  }

  setVolume(volume: number, muted: boolean): void {
    const clamped = Math.max(0, Math.min(1, volume));
    this.desiredVolume = clamped;
    this.desiredMuted = Boolean(muted);
    if (!this.el) return;
    this.lastInternalWriteAt = performance.now();
    try {
      this.el.volume = clamped;
      this.el.muted = Boolean(muted);
    } catch {
      // Ignore read-only volume exceptions on restricted iOS routes
    }
  }
}

export const airPlayController = new AirPlayController();
