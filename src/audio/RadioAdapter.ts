import type HlsType from 'hls.js';
import { debugLogger, sanitizeUrlForLog } from '../services/debugLogger';
import type { Track } from '../types/media';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';

type FallbackStep = 'proxy' | 'hls-proxy' | 'hls-direct' | 'direct-cors' | 'direct-nocors';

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
  }

  private ensureAudioElement(useCors: boolean, expectedSeq: number): HTMLAudioElement {
    this.teardownActiveElement();

    const el = new Audio();
    if (useCors) {
      el.crossOrigin = 'anonymous';
    }
    el.preload = 'none';
    this.lastInternalVolumeWriteAt = performance.now();
    el.muted = false;
    el.volume = useCors ? 1 : this.muted ? 0 : this.volume;
    if (this.currentSinkId && 'setSinkId' in el) {
      void (el as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> })
        .setSinkId(this.currentSinkId)
        .catch(() => undefined);
    }

    el.addEventListener('play', () => {
      if (this.audioEl !== el || this.loadSequence !== expectedSeq) return;
      if (this.audioCtx?.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }
      this.callbacks?.onPlayStateChange?.(true);
    });

    el.addEventListener('pause', () => {
      if (this.audioEl !== el || this.loadSequence !== expectedSeq) return;
      this.callbacks?.onPlayStateChange?.(false);
    });

    el.addEventListener('playing', () => {
      if (this.audioEl !== el || this.loadSequence !== expectedSeq) return;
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
      }, 4000);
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

    const { default: Hls } = await import('hls.js');
    if (this.loadSequence !== expectedSeq) {
      return;
    }

    await this.resumeAudioContextIfPossible();
    if (this.loadSequence !== expectedSeq) {
      return;
    }

    return new Promise((resolve, reject) => {
      if (this.loadSequence !== expectedSeq) {
        resolve();
        return;
      }

      this.fallbackStep = step;
      const el = this.ensureAudioElement(true, expectedSeq);
      const manifestUrl = this.getTargetSrc(step, rawHlsUrl);
      this.tryAttachWebAudio(el);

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
      this.tryAttachWebAudio(directEl);
      try {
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
      const nextEl = this.ensureAudioElement(true, expectedSeq);
      nextEl.src = this.getTargetSrc(initialStep, nextUrl);
      this.tryAttachWebAudio(nextEl);
      try {
        await nextEl.play();
        if (this.loadSequence !== expectedSeq || this.audioEl !== nextEl) {
          nextEl.pause();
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

  private async resumeAudioContextIfPossible(): Promise<boolean> {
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
      if (this.audioCtx.state === 'suspended') {
        await Promise.race([
          this.audioCtx.resume().catch(() => undefined),
          new Promise<void>((resolve) => window.setTimeout(resolve, 400)),
        ]);
      }
      return this.audioCtx.state === 'running';
    } catch {
      return false;
    }
  }

  private tryAttachWebAudio(el: HTMLAudioElement): void {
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
      }

      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }

      if (!this.gainNode || !this.analyserNode) {
        this.analyserNode = this.audioCtx.createAnalyser();
        this.analyserNode.fftSize = 2048;
        this.analyserNode.smoothingTimeConstant = 0.32;
        this.analyserNode.minDecibels = -88;
        this.analyserNode.maxDecibels = -16;

        this.gainNode = this.audioCtx.createGain();
        // Pre-fader routing: analyser sits BEFORE gainNode so EQ stays responsive at any volume
        this.analyserNode.connect(this.gainNode);
        this.gainNode.connect(this.audioCtx.destination);
      }

      if (this.gainNode) {
        this.gainNode.gain.cancelScheduledValues(this.audioCtx.currentTime);
        this.gainNode.gain.value = this.muted ? 0 : this.volume;
      }
      const isMobile =
        typeof navigator !== 'undefined' &&
        /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      // Never trap an <audio> element inside a suspended AudioContext on cold start:
      // once createMediaElementSource(el) runs, native output is permanently disconnected
      // and a suspended context produces complete silence even while el.play() succeeds.
      if (isMobile || this.audioCtx.state !== 'running') {
        this.lastInternalVolumeWriteAt = performance.now();
        el.muted = false;
        el.volume = this.muted ? 0 : this.volume;
        this.corsRestricted = true;
        this.onGraphChange?.();
        return;
      }

      // Avoid double attenuation when Web Audio drives output gain
      this.lastInternalVolumeWriteAt = performance.now();
      el.muted = false;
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
      this.lastInternalVolumeWriteAt = performance.now();
      el.muted = false;
      el.volume = this.muted ? 0 : this.volume;
      this.corsRestricted = true;
      this.onGraphChange?.();
    }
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
      // Prepare audio element; Hls attaches on play() to avoid prefetching segments while idle
      this.ensureAudioElement(true, seq);
    } else {
      this.fallbackStep = this.proxyUnavailable && isHttpsPrimary ? 'direct-cors' : 'proxy';
      const el = this.ensureAudioElement(true, seq);
      el.src = this.getTargetSrc(this.fallbackStep, primaryUrl);
    }

    callbacks.onTimeUpdate(0);
    callbacks.onDurationChange(0);
    this.onGraphChange?.();
  }

  private async ensureAudioContextRunning(): Promise<void> {
    if (!this.audioCtx || this.corsRestricted) return;
    if (this.audioCtx.state === 'suspended') {
      await Promise.race([
        this.audioCtx.resume().catch(() => undefined),
        new Promise<void>((resolve) => window.setTimeout(resolve, 500)),
      ]);
    }
    if (this.audioCtx.state === 'suspended') {
      throw new Error('Playback awaiting user gesture');
    }
    if (this.gainNode) {
      const effective = this.muted ? 0 : this.volume;
      this.gainNode.gain.cancelScheduledValues(this.audioCtx.currentTime);
      this.gainNode.gain.value = effective;
    }
  }

  async play(): Promise<void> {
    if (!this.currentTrack) return;
    const seq = this.loadSequence;
    const primaryUrl = this.getActiveCandidateUrl();

    await this.resumeAudioContextIfPossible();

    if (this.loadSequence !== seq || !this.currentTrack) return;

    // If HLS stream, start/resume via hls.js
    if (
      this.fallbackStep === 'hls-proxy' ||
      this.fallbackStep === 'hls-direct' ||
      (primaryUrl && isHlsStreamUrl(primaryUrl))
    ) {
      if (this.hlsInstance && this.audioEl && !this.audioEl.error) {
        this.tryAttachWebAudio(this.audioEl);
        await this.ensureAudioContextRunning();
        this.audioEl.muted = false;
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
        await this.ensureAudioContextRunning();
      } catch (err) {
        if (this.loadSequence !== seq) return;
        if (
          (err instanceof DOMException && err.name === 'NotAllowedError') ||
          (err instanceof Error && err.message === 'Playback awaiting user gesture')
        ) {
          throw err;
        }
        await this.triggerFallback(seq);
      }
      return;
    }

    if (!this.audioEl || this.audioEl.error) {
      const useCors = this.fallbackStep !== 'direct-nocors';
      const freshEl = this.ensureAudioElement(useCors, seq);
      if (primaryUrl) {
        freshEl.src = this.getTargetSrc(this.fallbackStep, primaryUrl);
      }
    }

    if (!this.audioEl) return;

    if (this.fallbackStep !== 'direct-nocors' && this.audioEl.crossOrigin === 'anonymous') {
      this.tryAttachWebAudio(this.audioEl);
    } else {
      this.lastInternalVolumeWriteAt = performance.now();
      this.audioEl.muted = false;
      this.audioEl.volume = this.muted ? 0 : this.volume;
    }

    const activeEl = this.audioEl;
    if (!activeEl.src && primaryUrl) {
      activeEl.src = this.getTargetSrc(this.fallbackStep, primaryUrl);
    }

    try {
      await this.ensureAudioContextRunning();
      activeEl.muted = false;
      await activeEl.play();
      if (this.loadSequence !== seq || this.audioEl !== activeEl) {
        activeEl.pause();
      }
    } catch (err) {
      if (this.loadSequence !== seq) return;
      if (
        (err instanceof DOMException && err.name === 'NotAllowedError') ||
        (err instanceof Error && err.message === 'Playback awaiting user gesture')
      ) {
        throw err;
      }
      await this.triggerFallback(seq, activeEl);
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
      this.lastInternalVolumeWriteAt = performance.now();
      this.audioEl.muted = false;
      this.audioEl.volume = this.corsRestricted ? effective : 1;
    }
    if (this.gainNode && this.audioCtx) {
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
