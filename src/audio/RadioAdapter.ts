import type HlsType from 'hls.js';
import { debugLogger, sanitizeUrlForLog } from '../services/debugLogger';
import type { Track } from '../types/media';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';

type FallbackStep = 'proxy' | 'hls-proxy' | 'hls-direct' | 'direct-cors' | 'direct-nocors';

let cachedHlsModulePromise: Promise<typeof HlsType> | null = null;

function preloadHlsModule(): Promise<typeof HlsType> {
  if (!cachedHlsModulePromise) {
    cachedHlsModulePromise = import('hls.js')
      .then((mod) => mod.default)
      .catch((err) => {
        cachedHlsModulePromise = null;
        throw err;
      });
  }
  return cachedHlsModulePromise;
}

/**
 * Detects phones and tablets across all OSes — including iPadOS Safari
 * (which reports a Macintosh UA) and Android tablets in Desktop site mode.
 * On touch/mobile/tablet engines, routing live radio through
 * createMediaElementSource frequently produces silence on first play or
 * under MSE/HLS; playing natively via HTMLAudioElement guarantees audio output.
 */
function isMobileOrTabletDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|KFAPWI|HarmonyOS/i.test(ua)) {
    return true;
  }
  if (typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(pointer: coarse)').matches) {
        return true;
      }
    } catch {
      // Ignore matchMedia errors
    }
  }
  return false;
}

function isHlsStreamUrl(rawUrl: string): boolean {
  const pathOnly = rawUrl.split('?')[0].split('#')[0].toLowerCase();
  return pathOnly.endsWith('.m3u8');
}

function decodeBrowserId3Sample(bytes: Uint8Array): { title?: string; artist?: string } | null {
  if (bytes.length < 10) return null;
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null; // "ID3"
  const majorVersion = bytes[3];
  if (majorVersion < 2 || majorVersion > 4) return null;

  const tagSize =
    ((bytes[6] & 0x7f) << 21) |
    ((bytes[7] & 0x7f) << 14) |
    ((bytes[8] & 0x7f) << 7) |
    (bytes[9] & 0x7f);

  const end = Math.min(bytes.length, 10 + tagSize);
  let pos = 10;
  let title: string | undefined;
  let artist: string | undefined;

  const decodeText = (slice: Uint8Array): string => {
    if (slice.length === 0) return '';
    const enc = slice[0];
    const body = slice.subarray(1);
    try {
      if (enc === 0) return new TextDecoder('iso-8859-1').decode(body).replace(/\0/g, '').trim();
      if (enc === 1 || enc === 2) {
        return new TextDecoder(enc === 1 ? 'utf-16' : 'utf-16be')
          .decode(body)
          .replace(/^\ufeff|\0/g, '')
          .trim();
      }
      return new TextDecoder('utf-8').decode(body).replace(/\0/g, '').trim();
    } catch {
      return '';
    }
  };

  while (pos + 10 <= end) {
    const id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const size =
      majorVersion === 4
        ? ((bytes[pos + 4] & 0x7f) << 21) |
          ((bytes[pos + 5] & 0x7f) << 14) |
          ((bytes[pos + 6] & 0x7f) << 7) |
          (bytes[pos + 7] & 0x7f)
        : (bytes[pos + 4] << 24) |
          (bytes[pos + 5] << 16) |
          (bytes[pos + 6] << 8) |
          bytes[pos + 7];
    if (size <= 0 || pos + 10 + size > end) break;
    const payload = bytes.subarray(pos + 10, pos + 10 + size);
    if (id === 'TIT2') title = decodeText(payload) || title;
    else if (id === 'TPE1') artist = decodeText(payload) || artist;
    pos += 10 + size;
  }

  return title || artist ? { title, artist } : null;
}

export class RadioAdapter implements PlaybackAdapter {
  readonly id = 'radio' as const;
  readonly label = 'Live Radio Stream';

  private audioEl: HTMLAudioElement | null = null;
  private hlsInstance: HlsType | null = null;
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
  private lastInternalVolumeWriteAt = 0;
  private currentSinkId = '';

  private corsRestricted = true;
  private webAudioDisabled = false;
  private silenceWatchdogTimer: number | null = null;
  private fallbackStep: FallbackStep = 'proxy';
  private candidateUrls: string[] = [];
  private candidateIndex = 0;
  private loadSequence = 0;
  private proxyUnavailable = false;
  private activeFallbackSeq = -1;
  private activeFallbackPromise: Promise<void> | null = null;

  async setOutputSinkId(sinkId: string): Promise<boolean> {
    this.currentSinkId = sinkId;
    let applied = false;

    if (this.audioCtx && 'setSinkId' in this.audioCtx) {
      try {
        await (
          this.audioCtx as AudioContext & { setSinkId: (id: string) => Promise<void> }
        ).setSinkId(sinkId);
        applied = true;
      } catch {
        // Ignore
      }
    }

    if (this.audioEl && 'setSinkId' in this.audioEl) {
      try {
        await (
          this.audioEl as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> }
        ).setSinkId(sinkId);
        applied = true;
      } catch {
        // Ignore
      }
    }

    return applied;
  }

  setGraphChangeListener(listener: (() => void) | null): void {
    this.onGraphChange = listener;
  }

  prepareForUserGesture(): void {
    if (isMobileOrTabletDevice() || this.webAudioDisabled) {
      return;
    }
    try {
      if (this.audioCtx && this.audioCtx.state === 'closed') {
        this.audioCtx = null;
        this.gainNode = null;
        this.analyserNode = null;
        this.mediaSource = null;
        this.mediaSourceElement = null;
      }
      if (!this.audioCtx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.audioCtx = new AudioCtx();
        if (this.currentSinkId && 'setSinkId' in this.audioCtx) {
          void (
            this.audioCtx as AudioContext & { setSinkId: (id: string) => Promise<void> }
          )
            .setSinkId(this.currentSinkId)
            .catch(() => undefined);
        }
      }
      if (!this.gainNode || !this.analyserNode) {
        this.analyserNode = this.audioCtx.createAnalyser();
        this.analyserNode.fftSize = 2048;
        this.analyserNode.smoothingTimeConstant = 0.32;
        this.analyserNode.minDecibels = -88;
        this.analyserNode.maxDecibels = -16;

        this.gainNode = this.audioCtx.createGain();
        this.gainNode.gain.value = this.muted ? 0 : this.volume;
        this.analyserNode.connect(this.gainNode);
        this.gainNode.connect(this.audioCtx.destination);
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }
    } catch {
      // Ignore if AudioContext creation is deferred
    }
  }

  private clearSilenceWatchdog(): void {
    if (this.silenceWatchdogTimer !== null) {
      window.clearTimeout(this.silenceWatchdogTimer);
      this.silenceWatchdogTimer = null;
    }
  }

  private getActiveCandidateUrl(): string {
    return this.candidateUrls[this.candidateIndex] || this.currentTrack?.streamUrl || '';
  }

  private getTargetSrc(step: FallbackStep, rawUrl = this.getActiveCandidateUrl()): string {
    if (!rawUrl) return '';
    if (step === 'hls-proxy') {
      return `/api/hls-proxy?url=${encodeURIComponent(rawUrl)}`;
    }
    if (step === 'hls-direct') {
      return rawUrl;
    }
    if (step === 'proxy' && (rawUrl.startsWith('https://') || rawUrl.startsWith('http://'))) {
      return `/api/radio-stream?url=${encodeURIComponent(rawUrl)}`;
    }
    return rawUrl;
  }

  private teardownHls(): void {
    if (this.hlsInstance) {
      try {
        this.hlsInstance.destroy();
      } catch {
        // Ignore
      }
      this.hlsInstance = null;
    }
  }

  private teardownActiveElement(): void {
    this.clearSilenceWatchdog();
    this.teardownHls();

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

    this.corsRestricted = true;
  }

  private syncNativeVolume(el: HTMLAudioElement): void {
    const effective = this.muted ? 0 : this.volume;
    this.lastInternalVolumeWriteAt = performance.now();
    el.muted = false;
    el.volume = this.corsRestricted ? effective : 1;
    if (!this.corsRestricted && this.gainNode && this.audioCtx) {
      this.gainNode.gain.cancelScheduledValues(this.audioCtx.currentTime);
      this.gainNode.gain.value = effective;
    }
  }

  private ensureAudioElement(useCors: boolean, expectedSeq: number): HTMLAudioElement {
    this.teardownActiveElement();

    const el = new Audio();
    if (useCors) {
      el.crossOrigin = 'anonymous';
    }
    el.preload = 'none';
    this.corsRestricted = true;
    this.lastInternalVolumeWriteAt = performance.now();
    el.muted = false;
    // Always start with target user volume directly on the element; only raise to 1.0
    // if/when Web Audio createMediaElementSource actually attaches later.
    el.volume = this.muted ? 0 : this.volume;
    if (this.currentSinkId && 'setSinkId' in el) {
      void (el as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> })
        .setSinkId(this.currentSinkId)
        .catch(() => undefined);
    }

    el.addEventListener('play', () => {
      if (this.audioEl !== el || this.loadSequence !== expectedSeq) return;
      if (!this.corsRestricted && this.audioCtx?.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }
      this.syncNativeVolume(el);
      this.callbacks?.onPlayStateChange?.(true);
    });

    el.addEventListener('pause', () => {
      if (this.audioEl !== el || this.loadSequence !== expectedSeq) return;
      this.callbacks?.onPlayStateChange?.(false);
    });

    el.addEventListener('playing', () => {
      if (this.audioEl !== el || this.loadSequence !== expectedSeq) return;
      this.syncNativeVolume(el);
      this.callbacks?.onTimeUpdate(0);
    });

    el.addEventListener('volumechange', () => {
      if (this.audioEl !== el || this.loadSequence !== expectedSeq) return;
      if (performance.now() - this.lastInternalVolumeWriteAt < 250) return;
      const nextVol = Number.isFinite(el.volume) ? Math.max(0, Math.min(1, el.volume)) : this.volume;
      const nextMuted = Boolean(el.muted) || (this.corsRestricted && nextVol === 0);
      if (
        nextMuted !== this.muted ||
        (this.corsRestricted && Math.abs(nextVol - this.volume) > 0.015)
      ) {
        this.volume = this.corsRestricted ? nextVol : this.volume;
        this.muted = nextMuted;
        this.callbacks?.onVolumeChange?.(this.volume, this.muted);
      }
    });

    el.addEventListener('error', () => {
      if (this.audioEl !== el || this.loadSequence !== expectedSeq) {
        return;
      }
      void this.triggerFallback(expectedSeq, el);
    });

    el.addEventListener('stalled', () => {
      if (this.audioEl !== el || this.loadSequence !== expectedSeq) return;
      window.setTimeout(() => {
        if (
          this.audioEl === el &&
          this.loadSequence === expectedSeq &&
          !el.paused &&
          el.readyState < 3
        ) {
          void this.triggerFallback(expectedSeq, el);
        }
      }, 4500);
    });

    this.audioEl = el;
    return el;
  }

  private triggerFallback(expectedSeq: number, failedEl?: HTMLAudioElement): Promise<void> {
    if (this.loadSequence !== expectedSeq || !this.currentTrack) {
      return Promise.resolve();
    }
    if (this.activeFallbackPromise && this.activeFallbackSeq === expectedSeq) {
      return this.activeFallbackPromise;
    }
    if (failedEl && this.audioEl !== failedEl) {
      return Promise.resolve();
    }

    this.activeFallbackSeq = expectedSeq;
    const run = this.advanceFallbackAndPlay(expectedSeq).finally(() => {
      if (this.activeFallbackPromise === run) {
        this.activeFallbackPromise = null;
        this.activeFallbackSeq = -1;
      }
    });
    this.activeFallbackPromise = run;
    return run;
  }

  private async detectIfProxyReturnedHls(rawUrl: string): Promise<string | null> {
    if (this.proxyUnavailable) {
      return null;
    }
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 3000);
      const res = await fetch(this.getTargetSrc('proxy', rawUrl), {
        method: 'GET',
        signal: controller.signal,
      });
      window.clearTimeout(timeout);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404 || ct.includes('text/html')) {
        this.proxyUnavailable = true;
        void res.body?.cancel?.().catch(() => undefined);
        return null;
      }
      if (res.status === 415 || res.headers.get('X-Stream-Is-HLS') === 'true') {
        const resolved = res.headers.get('X-Resolved-Url') || rawUrl;
        void res.body?.cancel?.().catch(() => undefined);
        return resolved;
      }
      void res.body?.cancel?.().catch(() => undefined);
    } catch {
      // Ignore probe error
    }
    return null;
  }

  private async startHlsPlayback(
    rawHlsUrl: string,
    expectedSeq: number,
    autoPlay: boolean,
    step: 'hls-proxy' | 'hls-direct' = 'hls-proxy'
  ): Promise<void> {
    if (this.loadSequence !== expectedSeq) {
      return;
    }

    const Hls = await preloadHlsModule();
    if (this.loadSequence !== expectedSeq) {
      return;
    }

    return new Promise((resolve, reject) => {
      if (this.loadSequence !== expectedSeq) {
        resolve();
        return;
      }

      this.fallbackStep = step;
      // Never route HLS/MSE through createMediaElementSource: Chromium & WebKit have
      // well-known MSE + MediaElementAudioSourceNode silence bugs on first play.
      // Native HTMLAudioElement output guarantees immediate sound across all OSes.
      const el = this.ensureAudioElement(false, expectedSeq);
      const manifestUrl = this.getTargetSrc(step, rawHlsUrl);
      this.corsRestricted = true;
      this.onGraphChange?.();

      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          backBufferLength: 30,
          maxBufferLength: 30,
          manifestLoadingTimeOut: 12000,
          fragLoadingTimeOut: 15000,
        });
        this.hlsInstance = hls;

        let settled = false;
        const finishResolve = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };

        hls.on(Hls.Events.MANIFEST_PARSED, async () => {
          if (this.loadSequence !== expectedSeq || this.hlsInstance !== hls) {
            finishResolve();
            return;
          }
          if (!autoPlay) {
            finishResolve();
            return;
          }
          try {
            this.syncNativeVolume(el);
            await el.play();
            if (this.loadSequence !== expectedSeq || this.audioEl !== el) {
              el.pause();
            }
            finishResolve();
          } catch (err) {
            if (!settled) {
              settled = true;
              reject(err);
            }
          }
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (this.loadSequence !== expectedSeq || this.hlsInstance !== hls) return;
          if (data.fatal) {
            debugLogger.warn('playback', 'RadioAdapter:HLS', `Fatal HLS error (${data.type}): ${data.details || 'unknown'}`, {
              station: this.currentTrack?.title,
              step,
              url: sanitizeUrlForLog(rawHlsUrl),
            });
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
              hls.recoverMediaError();
              return;
            }
            this.teardownHls();
            if (!settled) {
              settled = true;
              reject(new Error(`HLS fatal error: ${data.details || data.type}`));
            } else {
              void this.triggerFallback(expectedSeq);
            }
          }
        });

        hls.on(Hls.Events.FRAG_PARSING_METADATA, (_event, data) => {
          if (this.loadSequence !== expectedSeq || this.hlsInstance !== hls) return;
          const samples = (data as { samples?: Array<{ data?: Uint8Array }> })?.samples;
          if (!Array.isArray(samples)) return;
          for (const sample of samples) {
            const bytes = sample?.data;
            if (!bytes || bytes.length < 10) continue;
            const parsed = decodeBrowserId3Sample(bytes);
            if (parsed?.title || parsed?.artist) {
              this.callbacks?.onMetadataUpdate?.({
                liveMetadataKind: 'track',
                liveTrackTitle: parsed.title || parsed.artist,
                liveTrackArtist: parsed.artist || this.currentTrack?.title || 'Live Radio',
                liveMetadataSource: 'HLS ID3',
                liveMetadataUpdatedAt: new Date().toISOString(),
              });
              break;
            }
          }
        });

        hls.on(Hls.Events.LEVEL_UPDATED, (_event, data) => {
          if (this.loadSequence !== expectedSeq || this.hlsInstance !== hls) return;
          const dateRanges = (
            data as { details?: { dateRanges?: Record<string, { attr?: Record<string, string> }> } }
          )?.details?.dateRanges;
          if (!dateRanges || typeof dateRanges !== 'object') return;
          const entries = Object.values(dateRanges);
          for (let i = entries.length - 1; i >= 0; i--) {
            const attr = entries[i]?.attr;
            if (!attr) continue;
            const title = (attr['X-TITLE'] || attr['TITLE'] || attr['X-SONG-TITLE'] || '').trim();
            const artist = (attr['X-ARTIST'] || attr['ARTIST'] || attr['X-SONG-ARTIST'] || '').trim();
            const show = (attr['X-PROGRAM'] || attr['X-SHOW'] || '').trim();
            if (title && artist) {
              this.callbacks?.onMetadataUpdate?.({
                liveMetadataKind: 'track',
                liveTrackTitle: title,
                liveTrackArtist: artist,
                liveMetadataSource: 'HLS Timed Metadata',
                liveMetadataUpdatedAt: new Date().toISOString(),
              });
              break;
            }
            if (show) {
              this.callbacks?.onMetadataUpdate?.({
                liveMetadataKind: 'show',
                liveShowName: show,
                liveTrackTitle: undefined,
                liveTrackArtist: undefined,
                liveMetadataSource: 'HLS Schedule',
                liveMetadataUpdatedAt: new Date().toISOString(),
              });
              break;
            }
          }
        });

        hls.loadSource(manifestUrl);
        hls.attachMedia(el);
        return;
      }

      // Native HLS (Safari / iOS)
      if (el.canPlayType('application/vnd.apple.mpegurl')) {
        el.src = manifestUrl;
        if (!autoPlay) {
          resolve();
          return;
        }
        this.syncNativeVolume(el);
        el.play()
          .then(() => {
            if (this.loadSequence !== expectedSeq || this.audioEl !== el) {
              el.pause();
            }
            resolve();
          })
          .catch(reject);
        return;
      }

      reject(new Error('HLS playback not supported in this browser'));
    });
  }

  private async advanceFallbackAndPlay(expectedSeq: number): Promise<void> {
    if (this.loadSequence !== expectedSeq || !this.currentTrack) return;

    const currentRawUrl = this.getActiveCandidateUrl();
    const isHttps = currentRawUrl.startsWith('https://');

    // 1. If proxy just failed, check if upstream actually returned an HLS playlist
    if (this.fallbackStep === 'proxy' && currentRawUrl) {
      const hlsUrl = await this.detectIfProxyReturnedHls(currentRawUrl);
      if (this.loadSequence !== expectedSeq) return;
      if (hlsUrl) {
        try {
          await this.startHlsPlayback(hlsUrl, expectedSeq, true);
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            throw err;
          }
        }
      }
    }

    // 1b. If HLS proxy failed (e.g. static deployment without Express), try direct HTTPS HLS via hls.js
    if (this.fallbackStep === 'hls-proxy' && isHttps) {
      try {
        await this.startHlsPlayback(currentRawUrl, expectedSeq, true, 'hls-direct');
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw err;
        }
      }
    }

    // 2. If candidate is HTTPS, try direct CORS then direct No-CORS
    if (
      (this.fallbackStep === 'proxy' ||
        this.fallbackStep === 'hls-proxy' ||
        this.fallbackStep === 'hls-direct') &&
      isHttps
    ) {
      this.fallbackStep = 'direct-cors';
      const directEl = this.ensureAudioElement(true, expectedSeq);
      directEl.src = currentRawUrl;
      try {
        this.syncNativeVolume(directEl);
        await directEl.play();
        if (this.loadSequence !== expectedSeq || this.audioEl !== directEl) {
          directEl.pause();
        }
        return;
      } catch (err) {
        if (this.loadSequence !== expectedSeq || this.audioEl !== directEl) return;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw err;
        }
      }
    }

    if (this.fallbackStep === 'direct-cors' && isHttps) {
      this.fallbackStep = 'direct-nocors';
      this.corsRestricted = true;
      this.onGraphChange?.();
      const noCorsEl = this.ensureAudioElement(false, expectedSeq);
      noCorsEl.src = currentRawUrl;
      try {
        this.syncNativeVolume(noCorsEl);
        await noCorsEl.play();
        if (this.loadSequence !== expectedSeq || this.audioEl !== noCorsEl) {
          noCorsEl.pause();
        }
        return;
      } catch (err) {
        if (this.loadSequence !== expectedSeq || this.audioEl !== noCorsEl) return;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw err;
        }
      }
    }

    // 3. Try next mirror / fallback URL if the station has alternates
    if (this.candidateIndex + 1 < this.candidateUrls.length) {
      this.candidateIndex += 1;
      const nextUrl = this.getActiveCandidateUrl();
      if (isHlsStreamUrl(nextUrl)) {
        const hlsStep: FallbackStep =
          this.proxyUnavailable && nextUrl.startsWith('https://') ? 'hls-direct' : 'hls-proxy';
        try {
          await this.startHlsPlayback(nextUrl, expectedSeq, true, hlsStep);
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            throw err;
          }
          await this.advanceFallbackAndPlay(expectedSeq);
          return;
        }
      }

      const initialStep: FallbackStep =
        this.proxyUnavailable && nextUrl.startsWith('https://') ? 'direct-cors' : 'proxy';
      this.fallbackStep = initialStep;
      const nextEl = this.ensureAudioElement(initialStep === 'proxy', expectedSeq);
      nextEl.src = this.getTargetSrc(initialStep, nextUrl);
      try {
        this.syncNativeVolume(nextEl);
        await nextEl.play();
        if (this.loadSequence !== expectedSeq || this.audioEl !== nextEl) {
          nextEl.pause();
        } else if (initialStep === 'proxy') {
          this.attachDesktopWebAudioAfterPlay(nextEl, expectedSeq);
        }
        return;
      } catch (err) {
        if (this.loadSequence !== expectedSeq || this.audioEl !== nextEl) return;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw err;
        }
        await this.advanceFallbackAndPlay(expectedSeq);
        return;
      }
    }

    debugLogger.error('playback', 'RadioAdapter', `All stream relays exhausted for "${this.currentTrack?.title ?? 'station'}"`, undefined, {
      station: this.currentTrack?.title,
      candidatesAttempted: this.candidateUrls.length,
      lastStep: this.fallbackStep,
      lastUrl: sanitizeUrlForLog(currentRawUrl),
    });

    this.callbacks?.onError(
      `Live stream unavailable for "${this.currentTrack?.title ?? 'station'}". Try another station.`
    );
  }

  /**
   * Attaches Web Audio AnalyserNode on desktop browsers ONLY AFTER native audio
   * playback has already started and AudioContext is confirmed running.
   * Includes a digital-silence watchdog that transparently restores native output
   * if the browser outputs zero samples through MediaElementAudioSourceNode.
   */
  private attachDesktopWebAudioAfterPlay(el: HTMLAudioElement, expectedSeq: number): void {
    if (isMobileOrTabletDevice() || this.webAudioDisabled) {
      return;
    }
    if (this.audioEl !== el || this.loadSequence !== expectedSeq) {
      return;
    }
    if (el.crossOrigin !== 'anonymous') {
      return;
    }

    try {
      this.prepareForUserGesture();
      if (!this.audioCtx || this.audioCtx.state !== 'running' || !this.analyserNode || !this.gainNode) {
        // Never hijack a playing <audio> element with a non-running AudioContext.
        return;
      }

      const effective = this.muted ? 0 : this.volume;
      this.gainNode.gain.cancelScheduledValues(this.audioCtx.currentTime);
      this.gainNode.gain.value = effective;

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

      this.lastInternalVolumeWriteAt = performance.now();
      el.muted = false;
      el.volume = 1;
      this.corsRestricted = false;
      this.onGraphChange?.();
      this.scheduleWebAudioSilenceWatchdog(el, expectedSeq);
    } catch {
      this.corsRestricted = true;
      this.syncNativeVolume(el);
      this.onGraphChange?.();
    }
  }

  /**
   * Verifies that MediaElementAudioSourceNode is actually outputting non-zero PCM.
   * If a browser/stream outputs pure digital silence despite the element actively playing,
   * automatically switches to native HTMLAudioElement playback so the user always hears sound.
   */
  private scheduleWebAudioSilenceWatchdog(el: HTMLAudioElement, expectedSeq: number): void {
    this.clearSilenceWatchdog();
    const checkAfterMs = 1500;
    this.silenceWatchdogTimer = window.setTimeout(() => {
      this.silenceWatchdogTimer = null;
      if (
        this.audioEl !== el ||
        this.loadSequence !== expectedSeq ||
        this.corsRestricted ||
        !this.analyserNode ||
        el.paused ||
        this.muted ||
        this.volume <= 0.02
      ) {
        return;
      }
      if (el.readyState < 3 || el.currentTime < 0.35) {
        return;
      }

      const buf = new Float32Array(this.analyserNode.fftSize);
      this.analyserNode.getFloatTimeDomainData(buf);
      let maxAbs = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = Math.abs(buf[i]);
        if (v > maxAbs) maxAbs = v;
      }

      if (maxAbs < 1e-6) {
        debugLogger.warn(
          'playback',
          'RadioAdapter',
          'Detected silent Web Audio MediaElementSource on live radio — switching to native audio output',
          { station: this.currentTrack?.title }
        );
        this.webAudioDisabled = true;
        const activeSrc = el.currentSrc || el.src;
        if (!activeSrc) return;
        const nativeEl = this.ensureAudioElement(false, expectedSeq);
        nativeEl.src = activeSrc;
        this.corsRestricted = true;
        this.onGraphChange?.();
        this.syncNativeVolume(nativeEl);
        void nativeEl.play().catch(() => undefined);
      }
    }, checkAfterMs);
  }

  isCorsRestricted(): boolean {
    return this.corsRestricted;
  }

  stop(): void {
    this.loadSequence += 1;
    this.currentTrack = null;
    this.callbacks = null;
    this.candidateUrls = [];
    this.candidateIndex = 0;
    this.teardownActiveElement();
  }

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    this.stop();
    const seq = this.loadSequence;

    this.currentTrack = track;
    this.callbacks = callbacks;

    const normalizeLegacyUrl = (raw: string): string => {
      if (raw.includes('stream.live.vc.bbcmedia.co.uk/bbc_6music')) {
        return 'https://as-hls-ww-live.akamaized.net/pool_81827798/live/ww/bbc_6music/bbc_6music.isml/bbc_6music-audio%3d320000.norewind.m3u8';
      }
      if (raw.includes('stream.live.vc.bbcmedia.co.uk/bbc_radio_one')) {
        return 'https://as-hls-ww-live.akamaized.net/pool_01505109/live/ww/bbc_radio_one/bbc_radio_one.isml/bbc_radio_one-audio%3d320000.norewind.m3u8';
      }
      if (raw.includes('stream.live.vc.bbcmedia.co.uk/bbc_radio_two')) {
        return 'https://as-hls-ww-live.akamaized.net/pool_74208725/live/ww/bbc_radio_two/bbc_radio_two.isml/bbc_radio_two-audio%3d320000.norewind.m3u8';
      }
      if (raw.includes('stream.live.vc.bbcmedia.co.uk/bbc_1xtra')) {
        return 'https://as-hls-ww-live.akamaized.net/pool_92079267/live/ww/bbc_1xtra/bbc_1xtra.isml/bbc_1xtra-audio%3d128000.norewind.m3u8';
      }
      if (raw.includes('edge-bauerall-01-gos2.sharp-stream.com/jazz.mp3')) {
        return 'https://radio.canstream.co.uk:8075/live.mp3';
      }
      return raw;
    };

    const urlSet = new Set<string>();
    if (track.streamUrl) urlSet.add(normalizeLegacyUrl(track.streamUrl));
    if (track.fallbackStreamUrls) {
      for (const alt of track.fallbackStreamUrls) {
        if (alt) urlSet.add(normalizeLegacyUrl(alt));
      }
    }
    if (track.radioStation?.urlResolved) urlSet.add(normalizeLegacyUrl(track.radioStation.urlResolved));
    if (track.radioStation?.url && /^https?:\/\//i.test(track.radioStation.url)) {
      urlSet.add(normalizeLegacyUrl(track.radioStation.url));
    }

    this.candidateUrls = Array.from(urlSet);
    this.candidateIndex = 0;
    this.corsRestricted = true;

    const primaryUrl = this.getActiveCandidateUrl();
    const isHttpsPrimary = primaryUrl.startsWith('https://');
    if (primaryUrl && isHlsStreamUrl(primaryUrl)) {
      this.fallbackStep = this.proxyUnavailable && isHttpsPrimary ? 'hls-direct' : 'hls-proxy';
      // Eagerly warm up hls.js in the background so first play never stalls waiting for the chunk
      void preloadHlsModule().catch(() => undefined);
    } else {
      this.fallbackStep = this.proxyUnavailable && isHttpsPrimary ? 'direct-cors' : 'proxy';
    }

    // Do NOT open or pre-assign live HTTP stream URLs while idle on startup:
    // live radio streams expire/stall if pre-assigned before Play is pressed.
    // The fresh stream URL is attached right inside play().
    this.ensureAudioElement(!isMobileOrTabletDevice() && this.fallbackStep === 'proxy', seq);

    callbacks.onTimeUpdate(0);
    callbacks.onDurationChange(0);
    this.onGraphChange?.();
  }

  async play(): Promise<void> {
    if (!this.currentTrack) return;
    const seq = this.loadSequence;
    const primaryUrl = this.getActiveCandidateUrl();

    // Non-blocking warm-up on desktop only; never delay el.play() behind AudioContext.resume()
    this.prepareForUserGesture();

    // If HLS stream, start/resume natively via hls.js or Safari native HLS
    if (
      this.fallbackStep === 'hls-proxy' ||
      this.fallbackStep === 'hls-direct' ||
      (primaryUrl && isHlsStreamUrl(primaryUrl))
    ) {
      if (this.hlsInstance && this.audioEl && !this.audioEl.error) {
        this.syncNativeVolume(this.audioEl);
        await this.audioEl.play();
        return;
      }
      try {
        await this.startHlsPlayback(
          primaryUrl,
          seq,
          true,
          this.fallbackStep === 'hls-direct' ? 'hls-direct' : 'hls-proxy'
        );
      } catch (err) {
        if (this.loadSequence !== seq) return;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw err;
        }
        await this.triggerFallback(seq);
      }
      return;
    }

    const wantCors = !isMobileOrTabletDevice() && !this.webAudioDisabled && this.fallbackStep === 'proxy';
    if (!this.audioEl || this.audioEl.error) {
      this.ensureAudioElement(wantCors, seq);
    }

    const activeEl = this.audioEl;
    if (!activeEl) return;

    const targetSrc = this.getTargetSrc(this.fallbackStep, primaryUrl);
    if (targetSrc && (!activeEl.src || activeEl.paused)) {
      // Always attach a fresh live radio source when starting from idle/paused
      activeEl.src = targetSrc;
    }

    try {
      this.syncNativeVolume(activeEl);
      await activeEl.play();
      if (this.loadSequence !== seq || this.audioEl !== activeEl) {
        activeEl.pause();
        return;
      }
      if (wantCors) {
        this.attachDesktopWebAudioAfterPlay(activeEl, seq);
      }
    } catch (err) {
      if (this.loadSequence !== seq) return;
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        throw err;
      }
      await this.triggerFallback(seq, activeEl);
    }
  }

  pause(): void {
    this.clearSilenceWatchdog();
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
      this.lastInternalVolumeWriteAt = performance.now();
      this.audioEl.muted = false;
      this.audioEl.volume = this.corsRestricted ? effective : 1;
    }
    if (!this.corsRestricted && this.gainNode && this.audioCtx) {
      const now = this.audioCtx.currentTime;
      this.gainNode.gain.cancelScheduledValues(now);
      if (this.audioCtx.state === 'running') {
        this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
        this.gainNode.gain.linearRampToValueAtTime(effective, now + 0.03);
      } else {
        this.gainNode.gain.value = effective;
        if (!muted && this.audioCtx.state === 'suspended') {
          void this.audioCtx.resume().catch(() => undefined);
        }
      }
    }
  }

  getAnalyserNode(): AnalyserNode | null {
    return this.corsRestricted ? null : this.analyserNode;
  }

  getMediaElement(): HTMLAudioElement | null {
    return this.audioEl;
  }

  getCurrentTime(): number {
    return this.audioEl?.currentTime ?? 0;
  }

  getDuration(): number {
    return 0;
  }

  dispose(): void {
    this.stop();
    this.gainNode = null;
    this.analyserNode = null;
    this.mediaSource = null;
    this.mediaSourceElement = null;
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
  }
}
