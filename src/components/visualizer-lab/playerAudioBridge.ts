import { useCallback, useEffect, useRef } from 'react';
import { liveAudioBridge } from '../../services/liveAudioBridge';
import { playbackTimeStore } from '../../services/playbackTimeStore';
import type { TrackAudioProfile } from '../../types/media';
import type { LabAudioFrame } from './types';

interface StereoBridgeNodes {
  source: AnalyserNode;
  splitter: ChannelSplitterNode;
  left: AnalyserNode;
  right: AnalyserNode;
}

export interface PlayerAudioBridgeOptions {
  analyser: AnalyserNode | null;
  isPlaying: boolean;
  useOrganicFallback: boolean;
  sensitivity: number;
  trackTime: number;
  trackDuration: number;
  audioProfile?: TrackAudioProfile | null;
}

/**
 * Provides a zero-allocation 60fps LabAudioFrame sampler for the 5 studio visualizers
 * inside the main Verlune player, tapping live stereo L/R channels non-intrusively
 * from the active AnalyserNode or synthesizing track-synced organic stereo waves for DRM/CORS streams.
 */
export function usePlayerAudioFrameGetter(options: PlayerAudioBridgeOptions): () => LabAudioFrame {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const stereoRef = useRef<StereoBridgeNodes | null>(null);
  const clockAnchorRef = useRef<{ baseTime: number; basePerf: number }>({
    baseTime: options.trackTime || playbackTimeStore.getSnapshot(),
    basePerf: typeof performance !== 'undefined' ? performance.now() : 0,
  });

  useEffect(() => {
    clockAnchorRef.current = {
      baseTime: options.trackTime || playbackTimeStore.getSnapshot(),
      basePerf: performance.now(),
    };
  }, [options.trackTime, options.isPlaying]);

  useEffect(() => {
    return playbackTimeStore.subscribe(() => {
      clockAnchorRef.current = {
        baseTime: playbackTimeStore.getSnapshot(),
        basePerf: performance.now(),
      };
    });
  }, []);

  // Non-intrusive stereo tap matching AnalogVuMeter pattern
  useEffect(() => {
    const analyser = options.analyser;
    if (!analyser || !analyser.context || analyser.context.state === 'closed') {
      stereoRef.current = null;
      return;
    }

    const ctx = analyser.context;
    let splitter: ChannelSplitterNode | null = null;
    let left: AnalyserNode | null = null;
    let right: AnalyserNode | null = null;

    try {
      splitter = ctx.createChannelSplitter(2);
      left = ctx.createAnalyser();
      right = ctx.createAnalyser();
      left.fftSize = 1024;
      right.fftSize = 1024;
      left.smoothingTimeConstant = 0.35;
      right.smoothingTimeConstant = 0.35;

      analyser.connect(splitter);
      splitter.connect(left, 0);
      try {
        splitter.connect(right, 1);
      } catch {
        splitter.connect(right, 0);
      }

      stereoRef.current = { source: analyser, splitter, left, right };
    } catch {
      stereoRef.current = null;
    }

    return () => {
      if (splitter) {
        try {
          analyser.disconnect(splitter);
        } catch {
          // Ignore if node already torn down
        }
        try {
          splitter.disconnect();
        } catch {
          // Ignore
        }
      }
      if (stereoRef.current?.source === analyser) {
        stereoRef.current = null;
      }
    };
  }, [options.analyser]);

  const buffersRef = useRef<{
    freqBytes: Uint8Array<ArrayBuffer>;
    waveLBytes: Uint8Array<ArrayBuffer>;
    waveRBytes: Uint8Array<ArrayBuffer>;
    bands: Float32Array;
    waveformL: Float32Array;
    waveformR: Float32Array;
    smoothedBass: number;
    smoothedMid: number;
    smoothedTreble: number;
    prevBass: number;
    beatPulse: number;
    smoothedCorr: number;
    rollingPeak: number;
    lastSampleMs: number;
    cachedFrame: LabAudioFrame | null;
  }>({
    freqBytes: new Uint8Array(new ArrayBuffer(2048)),
    waveLBytes: new Uint8Array(new ArrayBuffer(1024)),
    waveRBytes: new Uint8Array(new ArrayBuffer(1024)),
    bands: new Float32Array(64),
    waveformL: new Float32Array(256),
    waveformR: new Float32Array(256),
    smoothedBass: 0,
    smoothedMid: 0,
    smoothedTreble: 0,
    prevBass: 0,
    beatPulse: 0,
    smoothedCorr: 0.72,
    rollingPeak: 0.42,
    lastSampleMs: 0,
    cachedFrame: null,
  });

  return useCallback((): LabAudioFrame => {
    const now = performance.now();
    const state = buffersRef.current;
    if (state.cachedFrame && now - state.lastSampleMs < 4) {
      return state.cachedFrame;
    }
    state.lastSampleMs = now;

    const {
      analyser,
      isPlaying,
      useOrganicFallback,
      sensitivity,
      trackDuration,
      audioProfile,
    } = optionsRef.current;

    const timeSec = now * 0.001;
    const playbackSec = isPlaying
      ? Math.max(0, clockAnchorRef.current.baseTime + (now - clockAnchorRef.current.basePerf) * 0.001)
      : Math.max(0, clockAnchorRef.current.baseTime);

    const bridgeFrame =
      isPlaying && !useOrganicFallback && !analyser ? liveAudioBridge.getLatestFrame() : null;
    const analyserLive = Boolean(
      (analyser && analyser.context?.state !== 'closed') || bridgeFrame
    );
    let hasLiveSignal = false;

    if (isPlaying && !useOrganicFallback && analyser && analyser.context?.state !== 'closed') {
      const binCount = analyser.frequencyBinCount;
      if (state.freqBytes.length !== binCount) {
        state.freqBytes = new Uint8Array(new ArrayBuffer(binCount));
      }
      analyser.getByteFrequencyData(state.freqBytes);

      const stereo = stereoRef.current;
      if (stereo && stereo.source === analyser) {
        const wLen = stereo.left.fftSize;
        if (state.waveLBytes.length !== wLen) {
          state.waveLBytes = new Uint8Array(new ArrayBuffer(wLen));
          state.waveRBytes = new Uint8Array(new ArrayBuffer(wLen));
        }
        stereo.left.getByteTimeDomainData(state.waveLBytes);
        stereo.right.getByteTimeDomainData(state.waveRBytes);
      } else {
        const wLen = analyser.fftSize;
        if (state.waveLBytes.length !== wLen) {
          state.waveLBytes = new Uint8Array(new ArrayBuffer(wLen));
          state.waveRBytes = new Uint8Array(new ArrayBuffer(wLen));
        }
        analyser.getByteTimeDomainData(state.waveLBytes);
        state.waveRBytes.set(state.waveLBytes);
      }

      let peakByte = 0;
      let peakWave = 0;
      for (let i = 0; i < state.freqBytes.length; i += 2) {
        if (state.freqBytes[i] > peakByte) peakByte = state.freqBytes[i];
      }
      for (let i = 0; i < state.waveLBytes.length; i += 4) {
        const dev = Math.abs(state.waveLBytes[i] - 128);
        if (dev > peakWave) peakWave = dev;
      }
      hasLiveSignal = peakByte > 6 || peakWave > 2;
    } else if (bridgeFrame && bridgeFrame.freq.length > 0) {
      const binCount = bridgeFrame.freq.length;
      if (state.freqBytes.length !== binCount) {
        state.freqBytes = new Uint8Array(new ArrayBuffer(binCount));
      }
      const wLen = Math.max(1, bridgeFrame.wave.length);
      if (state.waveLBytes.length !== wLen) {
        state.waveLBytes = new Uint8Array(new ArrayBuffer(wLen));
        state.waveRBytes = new Uint8Array(new ArrayBuffer(wLen));
      }
      let peakByte = 0;
      let peakWave = 0;
      for (let i = 0; i < binCount; i++) {
        const fv = bridgeFrame.freq[i] ?? 0;
        state.freqBytes[i] = fv;
        if (fv > peakByte) peakByte = fv;
      }
      for (let i = 0; i < wLen; i++) {
        const wv = bridgeFrame.wave[i] ?? 128;
        state.waveLBytes[i] = wv;
        state.waveRBytes[i] = wv;
        const dev = Math.abs(wv - 128);
        if (dev > peakWave) peakWave = dev;
      }
      hasLiveSignal = peakByte > 6 || peakWave > 2;
    }

    const bands = state.bands;
    const waveL = state.waveformL;
    const waveR = state.waveformR;

    if (!isPlaying) {
      // Gentle idle ambient drift
      for (let i = 0; i < 64; i++) {
        const target = 0.02 + 0.015 * Math.sin(timeSec * 0.9 + i * 0.25);
        bands[i] += (target - bands[i]) * 0.12;
      }
      for (let i = 0; i < 256; i++) {
        waveL[i] *= 0.85;
        waveR[i] *= 0.85;
      }
      state.smoothedBass *= 0.88;
      state.smoothedMid *= 0.88;
      state.smoothedTreble *= 0.88;
      state.beatPulse *= 0.82;
    } else if (analyserLive && !useOrganicFallback && hasLiveSignal && (analyser || bridgeFrame)) {
      const sampleRate = analyser
        ? analyser.context.sampleRate || 48000
        : bridgeFrame?.sampleRate || 48000;
      const nyquist = sampleRate * 0.5;
      const binCount = state.freqBytes.length;
      const minFreq = 36;
      const maxFreq = Math.min(16000, nyquist * 0.88);

      let framePeak = 0.14;
      for (let i = 0; i < 64; i++) {
        const fLow = minFreq * Math.pow(maxFreq / minFreq, i / 64);
        const fHigh = minFreq * Math.pow(maxFreq / minFreq, (i + 1) / 64);
        const bLow = (fLow / nyquist) * binCount;
        const bHigh = (fHigh / nyquist) * binCount;

        let rawVal = 0;
        if (bHigh - bLow <= 1.25) {
          const midBin = Math.min(binCount - 1.001, Math.max(1, (bLow + bHigh) * 0.5));
          const i0 = Math.floor(midBin);
          const i1 = Math.min(binCount - 1, i0 + 1);
          const frac = midBin - i0;
          rawVal = (state.freqBytes[i0] * (1 - frac) + state.freqBytes[i1] * frac) / 255;
        } else {
          const s = Math.max(1, Math.floor(bLow));
          const e = Math.min(binCount - 1, Math.ceil(bHigh));
          let maxB = 0;
          let sumB = 0;
          for (let b = s; b <= e; b++) {
            const v = state.freqBytes[b];
            if (v > maxB) maxB = v;
            sumB += v;
          }
          rawVal = (maxB * 0.65 + (sumB / Math.max(1, e - s + 1)) * 0.35) / 255;
        }

        const tilt = 0.58 + Math.pow(i / 63, 0.78) * 1.65;
        const tilted = Math.min(1, rawVal * tilt);
        if (tilted > framePeak) framePeak = tilted;
        bands[i] = tilted;
      }

      const targetPeak = framePeak * 1.05;
      state.rollingPeak = Math.max(
        0.26,
        targetPeak > state.rollingPeak
          ? state.rollingPeak * 0.62 + targetPeak * 0.38
          : state.rollingPeak * 0.992
      );

      for (let i = 0; i < 64; i++) {
        const normalized = Math.min(1.5, (bands[i] / state.rollingPeak) * sensitivity);
        const soft = Math.min(1, Math.pow(normalized / (1 + 0.14 * normalized), 0.8));
        bands[i] = soft;
      }

      const step = Math.max(1, Math.floor(state.waveLBytes.length / 256));
      let sumLR = 0;
      let sumLL = 0;
      let sumRR = 0;
      const gain = Math.min(1.8, 0.75 + sensitivity * 0.65);

      for (let i = 0; i < 256; i++) {
        const idx = Math.min(state.waveLBytes.length - 1, i * step);
        const l = Math.max(-1, Math.min(1, ((state.waveLBytes[idx] - 128) / 128) * gain));
        const r = Math.max(-1, Math.min(1, ((state.waveRBytes[idx] - 128) / 128) * gain));
        waveL[i] = l;
        waveR[i] = r;
        sumLR += l * r;
        sumLL += l * l;
        sumRR += r * r;
      }
      const denom = Math.sqrt(sumLL * sumRR);
      const instantCorr = denom > 0.0001 ? sumLR / denom : 0.95;
      state.smoothedCorr += (instantCorr - state.smoothedCorr) * 0.15;
    } else if (analyserLive && !useOrganicFallback && !hasLiveSignal) {
      // Live Web Audio connected & silent (lead-in / pause between tracks)
      for (let i = 0; i < 64; i++) {
        bands[i] += (0.03 - bands[i]) * 0.18;
      }
      for (let i = 0; i < 256; i++) {
        waveL[i] *= 0.75;
        waveR[i] *= 0.75;
      }
    } else {
      // Organic BPM + TrackAudioProfile model for DRM (Spotify without Live Tab Sync) / No-CORS radio
      const bpm = Math.max(48, Math.min(195, audioProfile?.tempo ?? 114));
      const energy = audioProfile?.energy ?? 0.64;
      const dance = audioProfile?.danceability ?? 0.6;
      const acoustic = audioProfile?.acousticness ?? 0.25;
      const instrumental = audioProfile?.instrumentalness ?? 0.15;
      const valence = audioProfile?.valence ?? 0.5;
      const loudnessDb = audioProfile?.loudnessDb ?? -7.5;
      const loudnessScale = Math.min(1.16, Math.max(0.45, (loudnessDb + 23) / 16.5));

      const beats = playbackSec * (bpm / 60);
      const beatInBar = Math.floor(beats) % 4;
      const barIndex = Math.floor(beats / 4);
      const sectionBar = barIndex % 16;
      const sectionIntensity =
        sectionBar < 4
          ? 0.72
          : sectionBar < 7
            ? 0.86
            : sectionBar === 7
              ? 0.54
              : sectionBar < 14
                ? 1.04
                : 0.78;
      const introGain = trackDuration > 24 ? Math.min(1, 0.28 + (playbackSec / 6.5) * 0.72) : 1;
      const outroGain =
        trackDuration > 24 && trackDuration - playbackSec < 8
          ? Math.max(0.25, (trackDuration - playbackSec) / 8)
          : 1;
      const phraseGain = sectionIntensity * introGain * outroGain * loudnessScale;

      const beatPhase = beats % 1;
      const kickAccent = beatInBar === 0 ? 1.0 : beatInBar === 2 ? 0.86 : 0.42;
      const kickEnv =
        Math.exp(-beatPhase * (5.2 + (1 - acoustic) * 2.4)) *
        kickAccent *
        (0.45 + dance * 0.55) *
        (1 - acoustic * 0.48);
      const snarePhase = (beats + 1) % 2;
      const snareEnv = Math.exp(-snarePhase * (7.5 + energy * 3.0)) * (0.38 + energy * 0.62);
      const hatPhase = (beats * 2 + 0.5) % 1;
      const hatEnv =
        Math.exp(-hatPhase * (9.5 + energy * 3.5)) *
        (0.28 + energy * 0.72) *
        (1 - acoustic * 0.42);

      for (let i = 0; i < 64; i++) {
        const normPos = i / 63;
        const bassWeight = Math.exp(-normPos * 4.2);
        const midBell = Math.exp(-Math.pow((normPos - 0.36) / 0.27, 2));
        const vocalFlow =
          (0.48 + 0.52 * Math.sin(beats * Math.PI * 0.5 + i * 0.34)) *
          (0.4 + 0.6 * Math.cos(beats * Math.PI * 1.25 - i * 0.21)) *
          (0.55 + (1 - instrumental) * 0.45);
        const melodicSpark =
          (0.5 + 0.5 * Math.sin(beats * Math.PI * (1.5 + valence) + i * 0.87)) *
          Math.pow(normPos, 1.1);

        const bassHit = kickEnv * (0.48 + energy * 0.48) * bassWeight;
        const midSnap = (snareEnv * 0.46 + vocalFlow * (0.28 + energy * 0.26)) * midBell;
        const airSparkle = (hatEnv * 0.44 + melodicSpark * 0.34 * energy) * Math.pow(normPos, 1.05);

        const combined = 0.05 + (bassHit + midSnap + airSparkle) * phraseGain;
        const target = Math.min(0.95, Math.max(0.05, combined * Math.min(1.25, sensitivity)));
        bands[i] += (target - bands[i]) * (target > bands[i] ? 0.65 : 0.28);
      }

      // Synthesize stereo L/R Lissajous waveforms synced to beat/harmonics
      let sumLR = 0;
      let sumLL = 0;
      let sumRR = 0;
      const bassAmp = 0.28 + kickEnv * 0.55;
      const midAmp = 0.2 + snareEnv * 0.32 + energy * 0.22;
      const stereoSpread = 0.75 + Math.sin(timeSec * 0.9) * 0.4;

      for (let i = 0; i < 256; i++) {
        const p = (i / 256) * Math.PI * 2;
        const sub = Math.sin(p * 2 + timeSec * 5.2) * bassAmp;
        const midL = Math.sin(p * 5 + timeSec * 8.4) * midAmp;
        const midR = Math.sin(p * 5 + timeSec * 8.4 + stereoSpread) * midAmp;
        const airL = Math.cos(p * 11 - timeSec * 14) * hatEnv * 0.22;
        const airR = Math.sin(p * 12 - timeSec * 13.3) * hatEnv * 0.22;
        const l = Math.max(-1, Math.min(1, sub * 0.65 + midL + airL));
        const r = Math.max(-1, Math.min(1, sub * 0.65 + midR + airR));
        waveL[i] = l;
        waveR[i] = r;
        sumLR += l * r;
        sumLL += l * l;
        sumRR += r * r;
      }
      const denom = Math.sqrt(sumLL * sumRR);
      const simCorr = denom > 0.0001 ? sumLR / denom : 0.65;
      state.smoothedCorr += (simCorr - state.smoothedCorr) * 0.15;
    }

    let bassSum = 0;
    let midSum = 0;
    let trebleSum = 0;
    for (let i = 0; i < 12; i++) bassSum += bands[i];
    for (let i = 12; i < 40; i++) midSum += bands[i];
    for (let i = 40; i < 64; i++) trebleSum += bands[i];

    const rawBass = bassSum / 12;
    const rawMid = midSum / 28;
    const rawTreble = trebleSum / 24;

    state.smoothedBass += (rawBass - state.smoothedBass) * (rawBass > state.smoothedBass ? 0.55 : 0.2);
    state.smoothedMid += (rawMid - state.smoothedMid) * (rawMid > state.smoothedMid ? 0.45 : 0.22);
    state.smoothedTreble +=
      (rawTreble - state.smoothedTreble) * (rawTreble > state.smoothedTreble ? 0.5 : 0.24);

    const bassRise = rawBass - state.prevBass;
    state.prevBass = rawBass;
    if (isPlaying && bassRise > 0.075 && rawBass > 0.28) {
      state.beatPulse = Math.min(1, state.beatPulse + Math.min(0.85, bassRise * 4.5));
    } else {
      state.beatPulse *= 0.86;
    }

    const frame: LabAudioFrame = {
      bands,
      waveformL: waveL,
      waveformR: waveR,
      bass: state.smoothedBass,
      mid: state.smoothedMid,
      treble: state.smoothedTreble,
      overall: state.smoothedBass * 0.45 + state.smoothedMid * 0.35 + state.smoothedTreble * 0.2,
      beatPulse: state.beatPulse,
      correlation: state.smoothedCorr,
      hasLiveSignal,
      timeSec,
    };
    state.cachedFrame = frame;
    return frame;
  }, []);
}
