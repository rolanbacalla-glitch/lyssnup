import type { SynthProfile, Track } from '../types/media';
import { isMobileOrTabletDevice } from '../hooks/useMobileWakeLock';
import { connectionStatusStore } from '../services/connectionStatusStore';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';
import { EqualizerChain, type EqPresetId } from './EqualizerChain';

export class LocalWebAudioAdapter implements PlaybackAdapter {
  readonly id = 'local' as const;
  readonly label = 'Local Web Audio';

  private audioCtx: AudioContext | null = null;
  private inputBus: GainNode | null = null;
  private equalizer: EqualizerChain | null = null;
  private gainNode: GainNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private eqPreset: EqPresetId | undefined = undefined;

  private audioEl: HTMLAudioElement | null = null;
  private mediaSourceNode: MediaElementAudioSourceNode | null = null;

  private currentTrack: Track | null = null;
  private callbacks: PlaybackCallbacks | null = null;
  private onGraphChange: (() => void) | null = null;
  private volume = 0.8;
  private muted = false;
  private lastInternalVolumeWriteAt = 0;
  private currentSinkId = '';
  private crossfadeSeconds: 0 | 3 | 5 | 8 = this.readCrossfadeSeconds();
  private fadeOutScheduledForTrackId: string | null = null;
  private nativeMobilePlayback = false;
  private lastKnownStreamTime = 0;
  private networkListenersBound = false;
  private playbackRate = 1.0;

  private readonly handleOnlineRecovery = () => {
    if (!this.isPlaying || !this.currentTrack?.streamUrl || !this.audioEl) return;
    const el = this.audioEl;
    if (el.paused || el.error || el.readyState < 3) {
      const resumeAt = Number.isFinite(el.currentTime) && el.currentTime > 0
        ? el.currentTime
        : this.lastKnownStreamTime;
      const src = this.currentTrack.streamUrl;
      el.src = src;
      el.load();
      if (resumeAt > 0.5) {
        const restorePos = () => {
          try {
            el.currentTime = resumeAt;
          } catch {
            // Ignore seek failure if server does not support range requests
          }
          el.removeEventListener('loadedmetadata', restorePos);
        };
        el.addEventListener('loadedmetadata', restorePos);
      }
      this.syncNativeVolume(el);
      void el.play().catch(() => undefined);
    }
  };

  private readonly handleVisibilityRecovery = () => {
    if (document.visibilityState !== 'visible' || !this.isPlaying) return;
    if (!this.nativeMobilePlayback && this.audioCtx?.state === 'suspended') {
      void this.audioCtx.resume().catch(() => undefined);
    }
    if (this.audioEl && this.audioEl.paused && (this.currentTrack?.objectUrl || this.currentTrack?.streamUrl)) {
      this.syncNativeVolume(this.audioEl);
      void this.audioEl.play().catch(() => undefined);
    }
  };

  private bindNetworkListeners(): void {
    if (this.networkListenersBound || typeof window === 'undefined') return;
    this.networkListenersBound = true;
    window.addEventListener('online', this.handleOnlineRecovery);
    document.addEventListener('visibilitychange', this.handleVisibilityRecovery);
  }

  private unbindNetworkListeners(): void {
    if (!this.networkListenersBound || typeof window === 'undefined') return;
    this.networkListenersBound = false;
    window.removeEventListener('online', this.handleOnlineRecovery);
    document.removeEventListener('visibilitychange', this.handleVisibilityRecovery);
  }

  private syncNativeVolume(el: HTMLAudioElement): void {
    const target = this.muted ? 0 : this.volume;
    const useDirect = this.nativeMobilePlayback || !this.mediaSourceNode;
    this.lastInternalVolumeWriteAt = performance.now();
    el.muted = useDirect ? this.muted : false;
    el.volume = useDirect ? target : 1;
  }

  private readCrossfadeSeconds(): 0 | 3 | 5 | 8 {
    try {
      const raw = window.localStorage.getItem('verlune_crossfade_seconds');
      const parsed = raw !== null ? Number(raw) : NaN;
      if (parsed === 0 || parsed === 3 || parsed === 5 || parsed === 8) {
        return parsed;
      }
    } catch {
      // Ignore storage access errors
    }
    return 0;
  }

  setCrossfadeSeconds(seconds: 0 | 3 | 5 | 8): void {
    this.crossfadeSeconds = seconds;
    try {
      window.localStorage.setItem('verlune_crossfade_seconds', String(seconds));
    } catch {
      // Ignore storage access errors
    }
  }

  getCrossfadeSeconds(): 0 | 3 | 5 | 8 {
    return this.crossfadeSeconds;
  }

  private applyPlaybackRateToElement(el: HTMLAudioElement): void {
    const rate = Math.max(0.8, Math.min(2.0, Number(this.playbackRate.toFixed(2))));
    el.defaultPlaybackRate = rate;
    el.playbackRate = rate;
    const pitchEl = el as HTMLAudioElement & {
      preservesPitch?: boolean;
      mozPreservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    if ('preservesPitch' in pitchEl) pitchEl.preservesPitch = true;
    if ('mozPreservesPitch' in pitchEl) pitchEl.mozPreservesPitch = true;
    if ('webkitPreservesPitch' in pitchEl) pitchEl.webkitPreservesPitch = true;
  }

  setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.8, Math.min(2.0, Number(rate.toFixed(2))));
    this.playbackRate = clamped;
    if (this.audioEl) {
      this.applyPlaybackRateToElement(this.audioEl);
    }
  }

  getPlaybackRate(): number {
    return this.playbackRate;
  }

  private maybeScheduleFadeOut(currentTime: number, duration: number): void {
    if (
      this.crossfadeSeconds <= 0 ||
      !this.isPlaying ||
      !this.currentTrack ||
      !this.gainNode ||
      !this.audioCtx ||
      this.muted ||
      this.fadeOutScheduledForTrackId === this.currentTrack.id
    ) {
      return;
    }
    const remaining = duration - currentTime;
    if (remaining > 0.05 && remaining <= this.crossfadeSeconds) {
      const now = this.audioCtx.currentTime;
      this.gainNode.gain.cancelScheduledValues(now);
      this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
      this.gainNode.gain.linearRampToValueAtTime(0, now + remaining);
      this.fadeOutScheduledForTrackId = this.currentTrack.id;
    }
  }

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
        // Fallback to HTMLAudioElement setSinkId if AudioContext.setSinkId is restricted
      }
    }

    if (this.audioEl && 'setSinkId' in this.audioEl) {
      try {
        await (
          this.audioEl as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> }
        ).setSinkId(sinkId);
        applied = true;
      } catch {
        // Ignore if device id is not a browser MediaDeviceInfo sink
      }
    }

    return applied;
  }

  // Synth engine state (used for curated demo tracks without external MP3 URLs)
  private isPlaying = false;
  private synthElapsed = 0;
  private synthLastTick = 0;
  private synthTickTimer: number | null = null;
  private arpTimer: number | null = null;
  private arpStep = 0;
  private activePadNodes: AudioNode[] = [];
  private activeOscillators: OscillatorNode[] = [];
  private loadSequence = 0;

  setEqPreset(presetId: EqPresetId): void {
    this.eqPreset = presetId;
    this.equalizer?.setPreset(presetId);
  }

  getEqPreset(): EqPresetId {
    return this.equalizer ? this.equalizer.getPreset() : (this.eqPreset ?? 'flat');
  }

  setGraphChangeListener(listener: (() => void) | null): void {
    this.onGraphChange = listener;
  }

  prepareForUserGesture(needsWebAudio = false): void {
    if (isMobileOrTabletDevice()) {
      // On mobile/tablet, bless the single persistent DOM-attached <audio> element synchronously
      // inside the user tap so subsequent async load/play calls retain audio playback permission.
      if (
        needsWebAudio ||
        (this.currentTrack && !this.currentTrack.objectUrl && !this.currentTrack.streamUrl)
      ) {
        try {
          const { ctx } = this.ensureAudioGraph();
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => undefined);
          }
        } catch {
          // Ignore if audio context creation is deferred
        }
      } else {
        const el = this.ensureAudioElement(true);
        this.lastInternalVolumeWriteAt = performance.now();
        el.muted = this.muted;
        el.volume = this.muted ? 0 : this.volume;
        if (el.paused && !el.currentSrc && !el.src) {
          try {
            el.load();
          } catch {
            // Ignore empty load error
          }
        }
      }
      return;
    }

    try {
      const { ctx } = this.ensureAudioGraph();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }
    } catch {
      // Ignore if audio context creation is deferred
    }
  }

  private ensureAudioGraph(): {
    ctx: AudioContext;
    gain: GainNode;
    analyser: AnalyserNode;
  } {
    if (this.audioCtx && this.audioCtx.state === 'closed') {
      this.audioCtx = null;
      this.inputBus = null;
      this.equalizer = null;
      this.gainNode = null;
      this.analyserNode = null;
      this.mediaSourceNode = null;
      this.audioEl = null;
    }

    if (!this.audioCtx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
      this.inputBus = this.audioCtx.createGain();
      this.inputBus.gain.value = 1;

      this.gainNode = this.audioCtx.createGain();
      this.analyserNode = this.audioCtx.createAnalyser();
      this.analyserNode.fftSize = 2048;
      this.analyserNode.smoothingTimeConstant = 0.32;
      this.analyserNode.minDecibels = -88;
      this.analyserNode.maxDecibels = -16;

      this.equalizer = new EqualizerChain(this.audioCtx, this.eqPreset);
      this.eqPreset = this.equalizer.getPreset();

      this.gainNode.gain.value = this.muted ? 0 : this.volume;
      // Pre-fader routing: inputBus -> equalizer -> analyser -> output gain -> speakers
      this.inputBus.connect(this.equalizer.input);
      this.equalizer.output.connect(this.analyserNode);
      this.analyserNode.connect(this.gainNode);
      this.gainNode.connect(this.audioCtx.destination);
      if (this.currentSinkId && 'setSinkId' in this.audioCtx) {
        void (
          this.audioCtx as AudioContext & { setSinkId: (id: string) => Promise<void> }
        )
          .setSinkId(this.currentSinkId)
          .catch(() => undefined);
      }
      this.onGraphChange?.();
    }

    return {
      ctx: this.audioCtx,
      gain: this.inputBus!,
      analyser: this.analyserNode!,
    };
  }

  private ensureAudioElement(useNativeMobile: boolean): HTMLAudioElement {
    if (!this.audioEl) {
      const el =
        typeof document !== 'undefined' && typeof document.createElement === 'function'
          ? document.createElement('audio')
          : new Audio();
      this.audioEl = el;
      this.audioEl.setAttribute('playsinline', '');
      this.audioEl.setAttribute('webkit-playsinline', '');
      this.audioEl.setAttribute('x-webkit-airplay', 'allow');
      this.audioEl.setAttribute('aria-hidden', 'true');
      if (this.audioEl.style) {
        this.audioEl.style.display = 'none';
      }
      if (!useNativeMobile) {
        this.audioEl.crossOrigin = 'anonymous';
      }
      this.audioEl.preload = 'metadata';
      if (typeof document !== 'undefined' && document.body && !this.audioEl.isConnected) {
        document.body.appendChild(this.audioEl);
      }
      if (this.currentSinkId && 'setSinkId' in this.audioEl) {
        void (
          this.audioEl as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> }
        )
          .setSinkId(this.currentSinkId)
          .catch(() => undefined);
      }

      this.audioEl.addEventListener('playing', () => {
        if (!this.currentTrack) return;
        const src = this.currentTrack.source;
        connectionStatusStore.reportSource(src, {
          phase: 'connected',
          detail: `Playing "${this.currentTrack.title}"`,
        });
      });

      this.audioEl.addEventListener('waiting', () => {
        if (!this.currentTrack || !this.isPlaying) return;
        connectionStatusStore.reportSource(this.currentTrack.source, {
          phase: 'buffering',
          detail: `Buffering "${this.currentTrack.title}"…`,
        });
      });

      this.audioEl.addEventListener('stalled', () => {
        if (!this.currentTrack || !this.isPlaying) return;
        connectionStatusStore.reportSource(this.currentTrack.source, {
          phase: 'retrying',
          detail: `Stream stalled for "${this.currentTrack.title}" — recovering…`,
          action: { kind: 'retry', label: 'Retry' },
        });
      });

      this.audioEl.addEventListener('timeupdate', () => {
        if (this.audioEl && this.currentTrack && (this.currentTrack.objectUrl || this.currentTrack.streamUrl)) {
          this.lastKnownStreamTime = this.audioEl.currentTime;
          this.callbacks?.onTimeUpdate(this.audioEl.currentTime);
          const duration = Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
            ? this.audioEl.duration
            : this.currentTrack.duration;
          this.maybeScheduleFadeOut(this.audioEl.currentTime, duration);
        }
      });

      this.audioEl.addEventListener('loadedmetadata', () => {
        if (this.audioEl && Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0) {
          this.callbacks?.onDurationChange(this.audioEl.duration);
        }
      });

      this.audioEl.addEventListener('ended', () => {
        this.isPlaying = false;
        this.callbacks?.onEnded();
      });

      this.audioEl.addEventListener('error', () => {
        if (!this.audioEl?.getAttribute('src')) return;
        if (this.currentTrack?.streamUrl && this.isPlaying && typeof navigator !== 'undefined' && navigator.onLine === false) {
          connectionStatusStore.reportSource(this.currentTrack.source, {
            phase: 'lost-connection',
            detail: `Offline while playing "${this.currentTrack.title}" — waiting for network.`,
            action: { kind: 'retry', label: 'Retry' },
          });
          // Wait for 'online' event to resume network/UPnP track smoothly
          return;
        }
        if (this.currentTrack && (this.currentTrack.objectUrl || this.currentTrack.streamUrl)) {
          const errMsg = `Unable to decode audio source for "${this.currentTrack.title}".`;
          connectionStatusStore.reportSource(this.currentTrack.source, {
            phase: 'error',
            detail: errMsg,
            action: { kind: 'retry', label: 'Retry' },
          });
          this.callbacks?.onError(errMsg);
        }
      });

      this.audioEl.addEventListener('volumechange', () => {
        if (!this.audioEl) return;
        if (performance.now() - this.lastInternalVolumeWriteAt < 450) return;
        if (!this.isPlaying) return;
        const nextVol = Number.isFinite(this.audioEl.volume)
          ? Math.max(0, Math.min(1, this.audioEl.volume))
          : this.volume;
        const nextMuted = Boolean(this.audioEl.muted) || nextVol === 0;
        if (
          nextMuted !== this.muted ||
          (this.nativeMobilePlayback
            ? Math.abs(nextVol - this.volume) > 0.015
            : nextVol < 0.995 && Math.abs(nextVol - this.volume) > 0.015)
        ) {
          this.volume = this.nativeMobilePlayback || nextVol < 0.995 ? nextVol : this.volume;
          this.muted = nextMuted;
          this.callbacks?.onVolumeChange?.(this.volume, this.muted);
        }
      });
    }

    if (!useNativeMobile && this.audioCtx && !this.mediaSourceNode) {
      this.mediaSourceNode = this.audioCtx.createMediaElementSource(this.audioEl);
      this.mediaSourceNode.connect(this.inputBus!);
    }

    return this.audioEl;
  }

  private stopSynthVoices(): void {
    if (this.synthTickTimer !== null) {
      window.clearInterval(this.synthTickTimer);
      this.synthTickTimer = null;
    }
    if (this.arpTimer !== null) {
      window.clearInterval(this.arpTimer);
      this.arpTimer = null;
    }
    for (const osc of this.activeOscillators) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore already stopped oscillators
      }
    }
    for (const node of this.activePadNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore already disconnected nodes
      }
    }
    this.activeOscillators = [];
    this.activePadNodes = [];
  }

  private startSynthVoices(profile: SynthProfile): void {
    this.stopSynthVoices();
    const { ctx, gain } = this.ensureAudioGraph();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const masterBus = ctx.createGain();
    masterBus.gain.setValueAtTime(0.04, ctx.currentTime);
    masterBus.gain.exponentialRampToValueAtTime(0.55, ctx.currentTime + 0.22);

    const qualityScale =
      this.currentTrack?.selectedQualityId === 'standard'
        ? 0.55
        : this.currentTrack?.selectedQualityId === 'high'
          ? 0.8
          : 1.0;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = Math.max(2600, profile.filterBaseHz * 3.6) * qualityScale;
    lowpass.Q.value = 0.85;

    // Gentle LFO modulating filter cutoff for breathing ambient texture
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.14;
    lfoGain.gain.value = Math.min(1800, profile.filterBaseHz * 0.9);
    lfo.connect(lfoGain);
    lfoGain.connect(lowpass.frequency);
    lfo.start();
    this.activeOscillators.push(lfo);
    this.activePadNodes.push(lfoGain);

    // Warm stereo-feel feedback delay
    const delay = ctx.createDelay(2.0);
    delay.delayTime.value = 60 / profile.tempoBpm / 2;
    const delayFeedback = ctx.createGain();
    delayFeedback.gain.value = 0.34;
    const delayWet = ctx.createGain();
    delayWet.gain.value = 0.28;

    lowpass.connect(masterBus);
    lowpass.connect(delay);
    delay.connect(delayFeedback);
    delayFeedback.connect(delay);
    delay.connect(delayWet);
    delayWet.connect(masterBus);
    masterBus.connect(gain);

    this.activePadNodes.push(masterBus, lowpass, delay, delayFeedback, delayWet);

    // Rich harmonic chord pad + airy upper octave shimmer
    profile.chordRatios.forEach((ratio, index) => {
      const osc = ctx.createOscillator();
      const voiceGain = ctx.createGain();
      osc.type =
        index === 0
          ? 'sine'
          : profile.waveform === 'sine'
            ? 'triangle'
            : profile.waveform;
      osc.frequency.value = profile.rootHz * ratio;
      osc.detune.value = index % 2 === 0 ? -5 : 5;
      voiceGain.gain.value =
        index === 0 ? profile.subDepth * 0.8 : 0.16 / profile.chordRatios.length;

      osc.connect(voiceGain);
      voiceGain.connect(lowpass);
      osc.start();

      this.activeOscillators.push(osc);
      this.activePadNodes.push(voiceGain);

      // Gentle upper-harmonic voice (2x / 4x) to give mid & presence bands genuine musical movement
      if (index > 0) {
        const harmonicOsc = ctx.createOscillator();
        const harmonicGain = ctx.createGain();
        harmonicOsc.type = 'triangle';
        harmonicOsc.frequency.value = profile.rootHz * ratio * (index % 2 === 0 ? 4 : 3);
        harmonicOsc.detune.value = index % 2 === 0 ? 7 : -7;
        harmonicGain.gain.value = 0.032 / profile.chordRatios.length;

        harmonicOsc.connect(harmonicGain);
        harmonicGain.connect(lowpass);
        harmonicOsc.start();

        this.activeOscillators.push(harmonicOsc);
        this.activePadNodes.push(harmonicGain);
      }
    });

    // Melodic crystalline pluck arpeggio synced to BPM (with harmonic overtone + soft airy shimmer)
    const stepMs = Math.max(240, Math.round((60 / profile.tempoBpm) * 1000));
    const triggerPluck = () => {
      if (!this.isPlaying || !this.audioCtx) return;
      const now = this.audioCtx.currentTime;
      const ratio = profile.arpRatios[this.arpStep % profile.arpRatios.length];
      this.arpStep += 1;

      const pluckOsc = this.audioCtx.createOscillator();
      const pluckGain = this.audioCtx.createGain();
      pluckOsc.type = 'triangle';
      pluckOsc.frequency.setValueAtTime(profile.rootHz * ratio * 2, now);

      pluckGain.gain.setValueAtTime(0.0001, now);
      pluckGain.gain.linearRampToValueAtTime(0.095, now + 0.035);
      pluckGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);

      pluckOsc.connect(pluckGain);
      pluckGain.connect(lowpass);
      pluckOsc.start(now);
      pluckOsc.stop(now + 1.5);

      // Crystalline upper overtone sparkle (5x-8x root) for natural high-frequency spectrum
      const sparkleOsc = this.audioCtx.createOscillator();
      const sparkleGain = this.audioCtx.createGain();
      sparkleOsc.type = 'triangle';
      sparkleOsc.frequency.setValueAtTime(profile.rootHz * ratio * 5, now);

      sparkleGain.gain.setValueAtTime(0.0001, now);
      sparkleGain.gain.linearRampToValueAtTime(0.026 * qualityScale, now + 0.025);
      sparkleGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);

      sparkleOsc.connect(sparkleGain);
      sparkleGain.connect(masterBus);
      sparkleOsc.start(now);
      sparkleOsc.stop(now + 1.1);

      const airOsc = this.audioCtx.createOscillator();
      const airGain = this.audioCtx.createGain();
      airOsc.type = 'triangle';
      airOsc.frequency.setValueAtTime(profile.rootHz * ratio * 8, now);

      airGain.gain.setValueAtTime(0.0001, now);
      airGain.gain.linearRampToValueAtTime(0.014 * qualityScale, now + 0.02);
      airGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);

      airOsc.connect(airGain);
      airGain.connect(masterBus);
      airOsc.start(now);
      airOsc.stop(now + 1.0);
    };

    triggerPluck();
    this.arpTimer = window.setInterval(triggerPluck, stepMs);

    // Track elapsed playback timer
    this.synthLastTick = performance.now();
    this.synthTickTimer = window.setInterval(() => {
      if (!this.isPlaying || !this.currentTrack) return;
      const now = performance.now();
      const delta = (now - this.synthLastTick) / 1000;
      this.synthLastTick = now;
      this.synthElapsed += delta;

      if (this.synthElapsed >= this.currentTrack.duration) {
        this.synthElapsed = this.currentTrack.duration;
        this.callbacks?.onTimeUpdate(this.synthElapsed);
        this.pause();
        this.callbacks?.onEnded();
        return;
      }

      this.callbacks?.onTimeUpdate(this.synthElapsed);
      this.maybeScheduleFadeOut(this.synthElapsed, this.currentTrack.duration);
    }, 100);
  }

  stop(): void {
    this.loadSequence += 1;
    this.isPlaying = false;
    this.fadeOutScheduledForTrackId = null;
    this.stopSynthVoices();
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.removeAttribute('src');
      this.audioEl.load();
    }
  }

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    this.stop();
    this.bindNetworkListeners();

    this.currentTrack = track;
    this.callbacks = callbacks;
    this.isPlaying = false;
    this.synthElapsed = 0;
    this.arpStep = 0;
    this.lastKnownStreamTime = 0;

    if (track.objectUrl || track.streamUrl) {
      const useNativeMobile = isMobileOrTabletDevice();
      this.nativeMobilePlayback = useNativeMobile;
      if (!useNativeMobile) {
        this.ensureAudioGraph();
      }
      const el = this.ensureAudioElement(useNativeMobile);
      el.src = track.objectUrl || track.streamUrl || '';
      this.applyPlaybackRateToElement(el);
      this.syncNativeVolume(el);
      el.load();
      callbacks.onTimeUpdate(0);
      callbacks.onDurationChange(track.duration);
      this.onGraphChange?.();
    } else {
      this.nativeMobilePlayback = false;
      callbacks.onTimeUpdate(0);
      callbacks.onDurationChange(track.duration);
    }
  }

  async play(): Promise<void> {
    if (!this.currentTrack) return;
    this.bindNetworkListeners();
    const seq = this.loadSequence;

    // On mobile/tablet, play local & UPnP audio directly via HTMLAudioElement without
    // routing through AudioContext so iOS Safari does not silence playback on screen lock.
    if ((this.currentTrack.objectUrl || this.currentTrack.streamUrl) && isMobileOrTabletDevice()) {
      this.nativeMobilePlayback = true;
      const el = this.ensureAudioElement(true);
      const targetSrc = this.currentTrack.objectUrl || this.currentTrack.streamUrl || '';
      if (targetSrc && !el.src) {
        el.src = targetSrc;
      }
      this.applyPlaybackRateToElement(el);
      this.syncNativeVolume(el);
      connectionStatusStore.reportSource(this.currentTrack.source, {
        phase: 'connecting',
        detail: `Loading "${this.currentTrack.title}"…`,
      });
      this.isPlaying = true;
      try {
        await el.play();
      } catch (err) {
        this.isPlaying = false;
        if (
          err &&
          typeof err === 'object' &&
          (err as { name?: unknown }).name === 'NotAllowedError'
        ) {
          this.callbacks?.onPlayStateChange?.(false);
          connectionStatusStore.reportSource(this.currentTrack.source, {
            phase: 'audio-blocked',
            detail: 'Mobile browser blocked audio — tap to enable sound.',
            action: { kind: 'unlock-audio', label: 'Tap to Enable Sound' },
          });
        }
        throw err;
      }
      if (this.loadSequence !== seq) {
        if (!this.isPlaying) {
          el.pause();
        }
        return;
      }
      if (el.readyState >= 3) {
        connectionStatusStore.reportSource(this.currentTrack.source, {
          phase: 'connected',
          detail: `Playing "${this.currentTrack.title}"`,
        });
      }
      return;
    }

    this.nativeMobilePlayback = false;
    const { ctx } = this.ensureAudioGraph();
    if (ctx.state === 'suspended') {
      await Promise.race([
        ctx.resume().catch(() => undefined),
        new Promise<void>((resolve) => window.setTimeout(resolve, 500)),
      ]);
      if (ctx.state === 'suspended') {
        throw new Error('Playback awaiting user gesture');
      }
    }

    if (this.gainNode) {
      const target = this.muted ? 0 : this.volume;
      const now = ctx.currentTime;
      this.gainNode.gain.cancelScheduledValues(now);
      if (this.crossfadeSeconds > 0 && target > 0) {
        this.gainNode.gain.setValueAtTime(0, now);
        this.gainNode.gain.linearRampToValueAtTime(target, now + this.crossfadeSeconds);
      } else {
        this.gainNode.gain.value = target;
      }
    }

    if (this.loadSequence !== seq || !this.currentTrack) return;

    if (this.currentTrack.objectUrl || this.currentTrack.streamUrl) {
      const el = this.ensureAudioElement(false);
      this.applyPlaybackRateToElement(el);
      this.syncNativeVolume(el);
      this.isPlaying = true;
      await el.play();
      if (this.loadSequence !== seq) {
        el.pause();
      }
      return;
    }

    // Curated Web Audio synthesized playback
    this.isPlaying = true;
    const profile: SynthProfile = this.currentTrack.synthProfile ?? {
      rootHz: 73.42,
      chordRatios: [1, 1.5, 2.25, 2.5],
      arpRatios: [2, 3, 4, 4.5],
      tempoBpm: 76,
      waveform: 'sine',
      filterBaseHz: 720,
      subDepth: 0.35,
    };
    this.startSynthVoices(profile);
  }

  pause(): void {
    this.isPlaying = false;
    this.stopSynthVoices();
    this.audioEl?.pause();
  }

  seek(seconds: number): void {
    if (!this.currentTrack) return;
    const elDur =
      this.audioEl && Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
        ? this.audioEl.duration
        : 0;
    const maxDur = Math.max(this.currentTrack.duration || 0, elDur);
    const clamped = maxDur > 0 ? Math.max(0, Math.min(maxDur, seconds)) : Math.max(0, seconds);
    this.fadeOutScheduledForTrackId = null;
    if (this.gainNode && this.audioCtx) {
      const target = this.muted ? 0 : this.volume;
      const now = this.audioCtx.currentTime;
      this.gainNode.gain.cancelScheduledValues(now);
      this.gainNode.gain.setValueAtTime(target, now);
    }

    if (this.currentTrack.objectUrl || this.currentTrack.streamUrl) {
      if (this.audioEl) {
        this.audioEl.currentTime = clamped;
      }
      this.callbacks?.onTimeUpdate(clamped);
    } else {
      this.synthElapsed = clamped;
      this.synthLastTick = performance.now();
      this.callbacks?.onTimeUpdate(clamped);
    }
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    this.lastInternalVolumeWriteAt = performance.now();
    if (this.audioEl && (this.nativeMobilePlayback || !this.mediaSourceNode)) {
      this.syncNativeVolume(this.audioEl);
    }
    if (this.gainNode && this.audioCtx && !this.nativeMobilePlayback) {
      const target = muted ? 0 : this.volume;
      const now = this.audioCtx.currentTime;
      this.gainNode.gain.cancelScheduledValues(now);
      if (this.audioCtx.state === 'running') {
        this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
        this.gainNode.gain.linearRampToValueAtTime(target, now + 0.03);
      } else {
        this.gainNode.gain.value = target;
        if (!muted && this.audioCtx.state === 'suspended') {
          void this.audioCtx.resume().catch(() => undefined);
        }
      }
    }
  }

  getAnalyserNode(): AnalyserNode | null {
    return this.nativeMobilePlayback ? null : this.analyserNode;
  }

  getMediaElement(): HTMLAudioElement | null {
    return this.audioEl;
  }

  getCurrentTime(): number {
    if (this.currentTrack && (this.currentTrack.objectUrl || this.currentTrack.streamUrl)) {
      return this.audioEl?.currentTime ?? 0;
    }
    return this.synthElapsed;
  }

  getDuration(): number {
    if (this.currentTrack && (this.currentTrack.objectUrl || this.currentTrack.streamUrl)) {
      const d = this.audioEl?.duration;
      return d && Number.isFinite(d) ? d : this.currentTrack.duration;
    }
    return this.currentTrack?.duration ?? 0;
  }

  dispose(): void {
    this.stop();
    this.unbindNetworkListeners();
    if (this.mediaSourceNode) {
      try {
        this.mediaSourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.mediaSourceNode = null;
    }
    this.audioEl = null;
    this.inputBus = null;
    this.gainNode = null;
    this.analyserNode = null;
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
  }
}
