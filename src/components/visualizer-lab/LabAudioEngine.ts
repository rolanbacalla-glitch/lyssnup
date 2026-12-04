import type { LabAudioFrame, LabPresetTrackId } from './types';

export interface LabPresetInfo {
  id: Exclude<LabPresetTrackId, 'local-file'>;
  name: string;
  subtitle: string;
  bpm: number;
}

export const LAB_AUDIO_PRESETS: LabPresetInfo[] = [
  {
    id: 'synthwave',
    name: 'Synthwave Sub & Pulse',
    subtitle: '118 BPM punchy sub-bass, stereo arpeggios & crisp transient hats',
    bpm: 118,
  },
  {
    id: 'ambient',
    name: 'Spatial Chord Drift',
    subtitle: '82 BPM lush stereo pads & harmonic bell overtones',
    bpm: 82,
  },
  {
    id: 'breakbeat',
    name: 'Breakbeat Transient Test',
    subtitle: '138 BPM tight kicks, syncopated snares & resonant sweeps',
    bpm: 138,
  },
];

export class LabAudioEngine {
  private ctx: AudioContext | null = null;
  private inputBus: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private analyserMain: AnalyserNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;

  private audioEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private activeFileUrl: string | null = null;

  private activePreset: LabPresetTrackId = 'synthwave';
  private isPlaying = false;
  private volume = 0.72;
  private muted = false;
  private sensitivity = 0.5;
  private simulateDrmFallback = false;

  private stepTimer: number | null = null;
  private stepCount = 0;
  private padNodes: AudioNode[] = [];
  private noiseBuffer: AudioBuffer | null = null;

  // Frame extraction buffers (zero per-frame allocations)
  private freqBytes = new Uint8Array(1024);
  private waveBytesL = new Uint8Array(1024);
  private waveBytesR = new Uint8Array(1024);
  private bands = new Float32Array(64);
  private waveformL = new Float32Array(256);
  private waveformR = new Float32Array(256);
  private smoothedBass = 0;
  private smoothedMid = 0;
  private smoothedTreble = 0;
  private prevBass = 0;
  private beatPulse = 0;
  private smoothedCorrelation = 0.7;

  private ensureGraph(): AudioContext {
    if (this.ctx && this.ctx.state === 'closed') {
      this.ctx = null;
      this.inputBus = null;
      this.masterGain = null;
      this.analyserMain = null;
      this.analyserL = null;
      this.analyserR = null;
      this.mediaSource = null;
    }

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const inputBus = ctx.createGain();
      inputBus.gain.value = 1;
      this.inputBus = inputBus;

      const analyserMain = ctx.createAnalyser();
      analyserMain.fftSize = 2048;
      analyserMain.smoothingTimeConstant = 0.32;
      analyserMain.minDecibels = -88;
      analyserMain.maxDecibels = -14;
      this.analyserMain = analyserMain;

      const splitter = ctx.createChannelSplitter(2);

      const analyserL = ctx.createAnalyser();
      analyserL.fftSize = 1024;
      analyserL.smoothingTimeConstant = 0.35;
      this.analyserL = analyserL;

      const analyserR = ctx.createAnalyser();
      analyserR.fftSize = 1024;
      analyserR.smoothingTimeConstant = 0.35;
      this.analyserR = analyserR;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain = masterGain;

      // Pre-fader analysers so sensitivity stays true regardless of volume slider
      inputBus.connect(analyserMain);
      inputBus.connect(splitter);
      splitter.connect(analyserL, 0);
      splitter.connect(analyserR, 1);

      analyserMain.connect(masterGain);
      masterGain.connect(ctx.destination);

      this.freqBytes = new Uint8Array(analyserMain.frequencyBinCount);
      this.waveBytesL = new Uint8Array(analyserL.fftSize);
      this.waveBytesR = new Uint8Array(analyserR.fftSize);
      this.noiseBuffer = this.createNoiseBuffer(ctx);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }

    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.6);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private ensureAudioElement(ctx: AudioContext): HTMLAudioElement {
    if (!this.audioEl) {
      const el = new Audio();
      el.crossOrigin = 'anonymous';
      el.loop = true;
      el.preload = 'auto';
      this.audioEl = el;
    }
    if (!this.mediaSource && this.inputBus) {
      this.mediaSource = ctx.createMediaElementSource(this.audioEl);
      this.mediaSource.connect(this.inputBus);
    }
    return this.audioEl;
  }

  setVolume(vol: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, vol));
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      const target = this.muted ? 0 : this.volume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
    }
  }

  setSensitivity(value: number): void {
    this.sensitivity = Math.max(0.25, Math.min(2.5, value));
  }

  setSimulateDrmFallback(enabled: boolean): void {
    this.simulateDrmFallback = enabled;
  }

  getActivePreset(): LabPresetTrackId {
    return this.activePreset;
  }

  getIsPlaying(): boolean {
    return this.isPlaying;
  }

  async loadLocalFile(file: File): Promise<void> {
    const ctx = this.ensureGraph();
    this.stopSynthLoop();
    const el = this.ensureAudioElement(ctx);

    if (this.activeFileUrl) {
      URL.revokeObjectURL(this.activeFileUrl);
    }
    this.activeFileUrl = URL.createObjectURL(file);
    el.src = this.activeFileUrl;
    this.activePreset = 'local-file';
    await this.play();
  }

  async selectPreset(preset: Exclude<LabPresetTrackId, 'local-file'>): Promise<void> {
    this.activePreset = preset;
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
    if (this.isPlaying) {
      this.stopSynthLoop();
      this.startSynthLoop();
    }
  }

  async play(): Promise<void> {
    const ctx = this.ensureGraph();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    this.isPlaying = true;

    if (this.activePreset === 'local-file' && this.audioEl?.src) {
      this.stopSynthLoop();
      await this.audioEl.play();
      return;
    }

    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
    this.stopSynthLoop();
    this.startSynthLoop();
  }

  pause(): void {
    this.isPlaying = false;
    this.stopSynthLoop();
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
  }

  private stopSynthLoop(): void {
    if (this.stepTimer !== null) {
      window.clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
    for (const node of this.padNodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already stopped nodes
      }
    }
    this.padNodes = [];
  }

  private startSynthLoop(): void {
    const ctx = this.ensureGraph();
    if (!this.inputBus) return;

    const preset = this.activePreset === 'local-file' ? 'synthwave' : this.activePreset;
    const bpm = preset === 'ambient' ? 82 : preset === 'breakbeat' ? 138 : 118;
    const stepMs = (60 / bpm / 4) * 1000; // 16th-note grid

    // Continuous wide-stereo ambient pad foundation for rich stereo vectorscope width
    this.spawnStereoPad(ctx, this.inputBus, preset);

    this.stepCount = 0;
    this.triggerStep(ctx, this.inputBus, preset, 0);
    this.stepTimer = window.setInterval(() => {
      if (!this.isPlaying || !this.ctx || !this.inputBus) return;
      this.stepCount += 1;
      this.triggerStep(this.ctx, this.inputBus, preset, this.stepCount);
    }, stepMs);
  }

  private spawnStereoPad(
    ctx: AudioContext,
    dest: AudioNode,
    preset: Exclude<LabPresetTrackId, 'local-file'>
  ): void {
    const baseFreq = preset === 'ambient' ? 110 : preset === 'breakbeat' ? 98 : 82.41;
    const chord = preset === 'ambient' ? [1, 1.5, 1.875, 2.25] : [1, 1.498, 2];

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = preset === 'ambient' ? 1350 : 900;
    filter.Q.value = 1.4;

    const padGain = ctx.createGain();
    padGain.gain.value = preset === 'ambient' ? 0.14 : 0.08;
    filter.connect(padGain);
    padGain.connect(dest);
    this.padNodes.push(filter, padGain);

    chord.forEach((ratio, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.value = baseFreq * ratio;
      osc.detune.value = (idx - 1.5) * 9;

      const panner = ctx.createStereoPanner();
      panner.pan.value = ((idx % 2 === 0 ? -1 : 1) * (0.35 + idx * 0.12));

      osc.connect(panner);
      panner.connect(filter);
      osc.start();
      this.padNodes.push(osc, panner);
    });
  }

  private triggerStep(
    ctx: AudioContext,
    dest: AudioNode,
    preset: Exclude<LabPresetTrackId, 'local-file'>,
    step: number
  ): void {
    const now = ctx.currentTime;
    const stepInBar = step % 16;

    // 1. Sub-bass kick drum
    const isKick =
      preset === 'synthwave'
        ? stepInBar % 4 === 0
        : preset === 'breakbeat'
          ? stepInBar === 0 || stepInBar === 3 || stepInBar === 10
          : stepInBar === 0 || stepInBar === 8;

    if (isKick) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(preset === 'breakbeat' ? 145 : 122, now);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.14);
      gain.gain.setValueAtTime(0.68, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.3);
    }

    // 2. Crisp snare / clap
    const isSnare =
      preset === 'synthwave'
        ? stepInBar === 4 || stepInBar === 12
        : preset === 'breakbeat'
          ? stepInBar === 4 || stepInBar === 12 || stepInBar === 15
          : stepInBar === 12;

    if (isSnare && this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2100;
      bp.Q.value = 0.85;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(preset === 'ambient' ? 0.12 : 0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(dest);
      noise.start(now);
      noise.stop(now + 0.18);
    }

    // 3. Stereo hi-hat shimmer
    const isHat =
      preset === 'ambient'
        ? stepInBar % 4 === 2
        : stepInBar % 2 === 1 || (preset === 'breakbeat' && stepInBar % 4 === 0);

    if (isHat && this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6800;
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.sin(step * 0.9) * 0.65;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(preset === 'ambient' ? 0.05 : 0.13, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      noise.connect(hp);
      hp.connect(panner);
      panner.connect(gain);
      gain.connect(dest);
      noise.start(now);
      noise.stop(now + 0.07);
    }

    // 4. Melodic stereo arpeggio / lead harmonics
    const scale =
      preset === 'ambient'
        ? [220, 261.63, 329.63, 392, 493.88, 523.25]
        : preset === 'breakbeat'
          ? [146.83, 174.61, 220, 261.63, 293.66, 349.23, 440]
          : [164.81, 196, 246.94, 293.66, 329.63, 392, 493.88];

    const playNote =
      preset === 'ambient'
        ? stepInBar % 3 === 0
        : preset === 'breakbeat'
          ? stepInBar % 2 === 0 || stepInBar === 7
          : true;

    if (playNote) {
      const noteFreq = scale[(step * 3 + (step >> 3)) % scale.length];
      const osc = ctx.createOscillator();
      osc.type = preset === 'ambient' ? 'sine' : preset === 'breakbeat' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(noteFreq, now);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const sweep = 900 + Math.abs(Math.sin(step * 0.35)) * 3400;
      filter.frequency.setValueAtTime(sweep, now);
      filter.frequency.exponentialRampToValueAtTime(420, now + 0.16);

      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.cos(step * 0.65) * 0.72;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(preset === 'ambient' ? 0.14 : 0.17, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (preset === 'ambient' ? 0.55 : 0.18));

      osc.connect(filter);
      filter.connect(panner);
      panner.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + (preset === 'ambient' ? 0.58 : 0.2));
    }
  }

  sampleFrame(nowMs: number): LabAudioFrame {
    const t = nowMs * 0.001;
    const bandCount = 64;
    const sens = this.sensitivity;

    let hasLiveSignal = false;
    if (
      this.isPlaying &&
      !this.simulateDrmFallback &&
      this.analyserMain &&
      this.analyserL &&
      this.analyserR &&
      this.ctx?.state === 'running'
    ) {
      this.analyserMain.getByteFrequencyData(this.freqBytes);
      this.analyserL.getByteTimeDomainData(this.waveBytesL);
      this.analyserR.getByteTimeDomainData(this.waveBytesR);

      let peak = 0;
      for (let i = 0; i < this.freqBytes.length; i += 4) {
        if (this.freqBytes[i] > peak) peak = this.freqBytes[i];
      }
      hasLiveSignal = peak > 4;
    }

    if (hasLiveSignal && this.analyserMain && this.ctx) {
      const nyquist = this.ctx.sampleRate / 2;
      const binCount = this.freqBytes.length;
      const minFreq = 32;
      const maxFreq = Math.min(16000, nyquist * 0.9);
      const gainFactor = 0.65 + sens * 0.85;

      for (let i = 0; i < bandCount; i++) {
        const p0 = i / bandCount;
        const p1 = (i + 1) / bandCount;
        const f0 = minFreq * Math.pow(maxFreq / minFreq, p0);
        const f1 = minFreq * Math.pow(maxFreq / minFreq, p1);
        const b0 = Math.max(1, Math.floor((f0 / nyquist) * binCount));
        const b1 = Math.max(b0, Math.min(binCount - 1, Math.ceil((f1 / nyquist) * binCount)));

        let sum = 0;
        let maxVal = 0;
        for (let b = b0; b <= b1; b++) {
          const v = this.freqBytes[b] / 255;
          sum += v;
          if (v > maxVal) maxVal = v;
        }
        const raw = (maxVal * 0.65 + (sum / (b1 - b0 + 1)) * 0.35) * gainFactor;
        const clamped = Math.max(0, Math.min(1, Math.pow(raw, 0.92)));
        const attack = clamped > this.bands[i] ? 0.52 : 0.18;
        this.bands[i] += (clamped - this.bands[i]) * attack;
      }

      // Extract stereo waveform & compute true correlation
      const lenL = this.waveBytesL.length;
      const stride = Math.max(1, Math.floor(lenL / 256));
      let sumLR = 0;
      let sumLL = 0;
      let sumRR = 0;
      for (let i = 0; i < 256; i++) {
        const idx = Math.min(lenL - 1, i * stride);
        const l = Math.max(-1, Math.min(1, ((this.waveBytesL[idx] - 128) / 128) * (0.8 + sens * 0.6)));
        const r = Math.max(-1, Math.min(1, ((this.waveBytesR[idx] - 128) / 128) * (0.8 + sens * 0.6)));
        this.waveformL[i] = l;
        this.waveformR[i] = r;
        sumLR += l * r;
        sumLL += l * l;
        sumRR += r * r;
      }
      const denom = Math.sqrt(sumLL * sumRR);
      const instCorr = denom > 0.0005 ? Math.max(-1, Math.min(1, sumLR / denom)) : 0.7;
      this.smoothedCorrelation += (instCorr - this.smoothedCorrelation) * 0.14;
    } else if (this.isPlaying) {
      // Synthetic BPM-locked DRM fallback mode (for evaluating how visualizers behave on Spotify DRM)
      const bpm = this.activePreset === 'ambient' ? 82 : this.activePreset === 'breakbeat' ? 138 : 118;
      const bps = bpm / 60;
      const beatFrac = (t * bps) % 1;
      const kickEnv = Math.exp(-beatFrac * 6.5);
      const gainFactor = 0.6 + sens * 0.65;

      for (let i = 0; i < bandCount; i++) {
        const norm = i / (bandCount - 1);
        const bassShape = Math.exp(-norm * 4.5) * kickEnv * 0.85;
        const midShape =
          Math.exp(-Math.pow((norm - 0.42) / 0.24, 2)) *
          (0.32 + 0.28 * Math.sin(t * bps * Math.PI + i * 0.25));
        const highShape =
          Math.exp(-Math.pow((norm - 0.82) / 0.18, 2)) *
          (0.18 + 0.24 * Math.abs(Math.sin(t * bps * Math.PI * 2 + i * 0.5)));
        const target = Math.max(0.02, Math.min(1, (bassShape + midShape + highShape) * gainFactor));
        this.bands[i] += (target - this.bands[i]) * 0.28;
      }

      // Harmonic stereo Lissajous waveforms
      for (let i = 0; i < 256; i++) {
        const phase = (i / 256) * Math.PI * 2;
        const env = 0.38 + kickEnv * 0.42;
        this.waveformL[i] =
          env *
          (0.65 * Math.sin(phase * 2 + t * 2.1) + 0.35 * Math.cos(phase * 3 - t * 3.4));
        this.waveformR[i] =
          env *
          (0.65 * Math.sin(phase * 2 + t * 2.1 + 1.05) + 0.35 * Math.sin(phase * 5 + t * 2.7));
      }
      this.smoothedCorrelation += (0.55 + 0.25 * Math.sin(t * 0.8) - this.smoothedCorrelation) * 0.08;
    } else {
      // Idle gentle decay
      for (let i = 0; i < bandCount; i++) {
        this.bands[i] *= 0.88;
      }
      for (let i = 0; i < 256; i++) {
        this.waveformL[i] *= 0.86;
        this.waveformR[i] *= 0.86;
      }
      this.smoothedCorrelation += (1 - this.smoothedCorrelation) * 0.05;
    }

    let bassSum = 0;
    let midSum = 0;
    let trebleSum = 0;
    for (let i = 0; i < 14; i++) bassSum += this.bands[i];
    for (let i = 14; i < 40; i++) midSum += this.bands[i];
    for (let i = 40; i < 64; i++) trebleSum += this.bands[i];

    const instBass = bassSum / 14;
    const instMid = midSum / 26;
    const instTreble = trebleSum / 24;

    this.smoothedBass += (instBass - this.smoothedBass) * 0.3;
    this.smoothedMid += (instMid - this.smoothedMid) * 0.26;
    this.smoothedTreble += (instTreble - this.smoothedTreble) * 0.32;

    const deltaBass = instBass - this.prevBass;
    this.prevBass = instBass;
    if (deltaBass > 0.065 && this.isPlaying) {
      this.beatPulse = Math.min(1, this.beatPulse + deltaBass * 4.5);
    } else {
      this.beatPulse *= 0.86;
    }

    const overall = this.smoothedBass * 0.42 + this.smoothedMid * 0.36 + this.smoothedTreble * 0.22;

    return {
      bands: this.bands,
      waveformL: this.waveformL,
      waveformR: this.waveformR,
      bass: this.smoothedBass,
      mid: this.smoothedMid,
      treble: this.smoothedTreble,
      overall,
      beatPulse: this.beatPulse,
      correlation: this.smoothedCorrelation,
      hasLiveSignal,
      timeSec: t,
    };
  }

  dispose(): void {
    this.pause();
    if (this.activeFileUrl) {
      URL.revokeObjectURL(this.activeFileUrl);
      this.activeFileUrl = null;
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => undefined);
    }
    this.ctx = null;
  }
}
