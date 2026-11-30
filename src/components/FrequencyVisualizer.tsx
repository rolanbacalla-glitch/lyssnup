import { useEffect, useRef, useState } from 'react';
import { AudioWaveform, ChevronLeft, ChevronRight } from 'lucide-react';
import type { ColorPalette, TrackAudioProfile } from '../types/media';

export type VisualizerMode =
  | 'pill-spectrum'
  | 'harmonic-ribbon'
  | 'oscilloscope'
  | 'aurora-mirrors'
  | 'pulse-matrix';

const VISUALIZER_MODES: { id: VisualizerMode; label: string }[] = [
  { id: 'pill-spectrum', label: 'Pill Spectrum' },
  { id: 'harmonic-ribbon', label: 'Harmonic Ribbon' },
  { id: 'oscilloscope', label: 'Oscilloscope' },
  { id: 'aurora-mirrors', label: 'Aurora Mirrors' },
  { id: 'pulse-matrix', label: 'Pulse Matrix' },
];

const STORAGE_KEY = 'lyssnup_visualizer_mode';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(255, 255, 255, ${alpha})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

interface FrequencyVisualizerProps {
  analyser: AnalyserNode | null;
  isPlaying: boolean;
  useOrganicFallback: boolean;
  palette: ColorPalette;
  barCount?: number;
  sensitivity?: number;
  trackTime?: number;
  trackDuration?: number;
  audioProfile?: TrackAudioProfile | null;
  canSyncLiveAudio?: boolean;
  isLiveAudioSynced?: boolean;
  onToggleLiveAudioSync?: () => void;
}

export function FrequencyVisualizer({
  analyser,
  isPlaying,
  useOrganicFallback,
  palette,
  barCount = 44,
  sensitivity = 1,
  trackTime = 0,
  trackDuration = 0,
  audioProfile,
  canSyncLiveAudio = false,
  isLiveAudioSynced = false,
  onToggleLiveAudioSync,
}: FrequencyVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothedBarsRef = useRef<Float32Array>(new Float32Array(64));
  const peakCapsRef = useRef<Float32Array>(new Float32Array(64));
  const rollingPeakRef = useRef<number>(0.42);
  const rollingWaveAmpRef = useRef<number>(0.18);
  const effectiveMaxFreqRef = useRef<number>(11500);
  const clockAnchorRef = useRef<{ baseTime: number; basePerf: number }>({
    baseTime: trackTime,
    basePerf: typeof performance !== 'undefined' ? performance.now() : 0,
  });

  useEffect(() => {
    clockAnchorRef.current = {
      baseTime: trackTime,
      basePerf: performance.now(),
    };
  }, [trackTime, isPlaying]);

  const [modeIndex, setModeIndex] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      const found = VISUALIZER_MODES.findIndex((m) => m.id === saved);
      return found >= 0 ? found : 0;
    } catch {
      return 0;
    }
  });

  const activeMode = VISUALIZER_MODES[modeIndex] ?? VISUALIZER_MODES[0];

  const stepMode = (delta: number) => {
    setModeIndex((prev) => {
      const next = (prev + delta + VISUALIZER_MODES.length) % VISUALIZER_MODES.length;
      try {
        window.localStorage.setItem(STORAGE_KEY, VISUALIZER_MODES[next].id);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const bufferLength = analyser ? analyser.frequencyBinCount : 128;
    const freqArray = new Uint8Array(bufferLength);
    const waveArray = new Uint8Array(bufferLength);
    const sampleRate = analyser?.context?.sampleRate || 48000;
    const nyquist = sampleRate / 2;
    const rawBands = new Float32Array(64);

    const draw = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      let hasSignal = false;
      const analyserLive = Boolean(analyser && analyser.context?.state !== 'closed');
      if (analyserLive && analyser && isPlaying && !useOrganicFallback) {
        analyser.getByteFrequencyData(freqArray);
        analyser.getByteTimeDomainData(waveArray);
        let peakByte = 0;
        let peakWave = 0;
        for (let i = 0; i < bufferLength; i += 2) {
          if (freqArray[i] > peakByte) peakByte = freqArray[i];
          const wDev = Math.abs(waveArray[i] - 128);
          if (wDev > peakWave) peakWave = wDev;
          if (peakByte > 8 || peakWave > 2) {
            hasSignal = true;
            break;
          }
        }
      }

      // Responsive density: prevent overcrowded hairline bars on narrow phones
      const maxAdaptiveCount = Math.max(20, Math.floor(width / 9));
      const count = Math.min(barCount, 64, maxAdaptiveCount);
      const t = now * 0.001;
      const playbackSec = isPlaying
        ? Math.max(0, clockAnchorRef.current.baseTime + (now - clockAnchorRef.current.basePerf) * 0.001)
        : Math.max(0, clockAnchorRef.current.baseTime);
      const bars = smoothedBarsRef.current;
      const peaks = peakCapsRef.current;

      // Adapt upper frequency ceiling smoothly to active audio bandwidth (1.8 kHz - 11.5 kHz)
      // Full-spectrum tracks/radio stay at ~11.5 kHz; narrowband voices/synths never leave half the EQ empty
      const minFreq = 45;
      const absoluteMaxFreq = Math.min(11500, nyquist * 0.85);
      if (isPlaying && hasSignal && analyser) {
        const maxScanBin = Math.min(
          bufferLength - 1,
          Math.floor((absoluteMaxFreq / nyquist) * bufferLength)
        );
        let highestActiveBin = Math.floor((1800 / nyquist) * bufferLength);
        for (let b = maxScanBin; b > highestActiveBin; b--) {
          if (freqArray[b] >= 26) {
            highestActiveBin = b;
            break;
          }
        }
        const detectedMaxFreq = Math.min(
          absoluteMaxFreq,
          Math.max(1800, (highestActiveBin / bufferLength) * nyquist * 1.02)
        );
        const rate = detectedMaxFreq > effectiveMaxFreqRef.current ? 0.14 : 0.05;
        effectiveMaxFreqRef.current += (detectedMaxFreq - effectiveMaxFreqRef.current) * rate;
      } else {
        effectiveMaxFreqRef.current += (absoluteMaxFreq - effectiveMaxFreqRef.current) * 0.05;
      }
      const maxFreq = Math.max(1800, Math.min(absoluteMaxFreq, effectiveMaxFreqRef.current));

      let framePeak = 0.12;
      let frameMin = 1;

      if (isPlaying && hasSignal && analyser) {
        for (let i = 0; i < count; i++) {
          const fLow = minFreq * Math.pow(maxFreq / minFreq, i / count);
          const fHigh = minFreq * Math.pow(maxFreq / minFreq, (i + 1) / count);
          const bLowF = (fLow / nyquist) * bufferLength;
          const bHighF = (fHigh / nyquist) * bufferLength;

          let sampleVal = 0;
          if (bHighF - bLowF <= 1.25) {
            // Smooth linear interpolation between adjacent bins so sub-bass bars never clone each other
            const midBin = Math.min(bufferLength - 1.001, Math.max(1, (bLowF + bHighF) * 0.5));
            const i0 = Math.floor(midBin);
            const i1 = Math.min(bufferLength - 1, i0 + 1);
            const frac = midBin - i0;
            sampleVal = (freqArray[i0] * (1 - frac) + freqArray[i1] * frac) / 255;
          } else {
            const binStart = Math.max(1, Math.floor(bLowF));
            const binEnd = Math.min(bufferLength - 1, Math.ceil(bHighF));
            let maxBin = 0;
            let sumBin = 0;
            const span = binEnd - binStart + 1;
            for (let b = binStart; b <= binEnd; b++) {
              const v = freqArray[b];
              if (v > maxBin) maxBin = v;
              sumBin += v;
            }
            sampleVal = (maxBin * 0.65 + (sumBin / span) * 0.35) / 255;
          }

          // Perceptual pink-noise tilt: tames booming sub-bass and lifts vocal, mid & air shimmer
          const pos = i / Math.max(1, count - 1);
          const tilt = 0.55 + Math.pow(pos, 0.8) * 1.9;
          const tilted = Math.min(1, sampleVal * tilt);
          rawBands[i] = tilted;
          if (tilted > framePeak) framePeak = tilted;
          if (tilted < frameMin) frameMin = tilted;
        }
      }

      // Adaptive rolling peak envelope with slight headroom so hot radio and synth bass retain dynamic contour
      const targetPeak = framePeak * 1.06;
      rollingPeakRef.current = Math.max(
        0.26,
        targetPeak > rollingPeakRef.current
          ? rollingPeakRef.current * 0.62 + targetPeak * 0.38
          : rollingPeakRef.current * 0.992
      );
      const dynamicCeiling = rollingPeakRef.current;
      const noiseFloor = Math.min(0.025, frameMin * 0.4);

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
      // Realistic verse / pre-chorus / chorus / breakdown phrase contour locked to song position
      const sectionIntensity =
        sectionBar < 4
          ? 0.72
          : sectionBar < 7
            ? 0.86
            : sectionBar === 7
              ? 0.54 // brief pre-chorus breath
              : sectionBar < 14
                ? 1.04 // chorus peak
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

      const snarePhase = (beats + 1) % 2; // hits on beats 2 and 4
      const snareEnv =
        Math.exp(-snarePhase * (7.5 + energy * 3.0)) * (0.38 + energy * 0.62);

      const hatPhase = (beats * 2 + 0.5) % 1;
      const hatEnv =
        Math.exp(-hatPhase * (9.5 + energy * 3.5)) *
        (0.28 + energy * 0.72) *
        (1 - acoustic * 0.42);

      let bassSum = 0;
      let midSum = 0;
      let highSum = 0;

      for (let i = 0; i < count; i++) {
        let targetLevel = 0.04;

        if (isPlaying) {
          if (analyserLive && !useOrganicFallback) {
            if (hasSignal && analyser) {
              const denom = Math.max(0.2, dynamicCeiling - noiseFloor);
              const normalized = Math.max(0, ((rawBands[i] - noiseFloor) / denom) * sensitivity);
              // Smooth soft-knee curve keeps quiet harmonics lively without flat-topping bass peaks
              const softKnee = normalized / (1 + 0.14 * normalized);
              const contrasted = Math.pow(softKnee, 0.78) * 0.94;
              targetLevel = Math.min(0.95, Math.max(0.05, contrasted));
            } else {
              // Real audio is connected and currently silent (intro/gap/lead-in): rest cleanly with the audio
              targetLevel = 0.04;
            }
          } else {
            // Track-synced multi-band transient model for DRM (Spotify without Live Tab Sync) or No-CORS streams
            const normPos = i / Math.max(1, count - 1);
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
            targetLevel = Math.min(0.95, Math.max(0.05, combined * Math.min(1.25, sensitivity)));
          }
        }

        const prev = bars[i] ?? 0.04;
        const alpha = targetLevel > prev ? 0.85 : 0.36;
        const next = prev + (targetLevel - prev) * alpha;
        bars[i] = next;

        if (next > (peaks[i] ?? 0)) {
          peaks[i] = next;
        } else {
          peaks[i] = Math.max(0.05, (peaks[i] ?? 0) - 0.009);
        }

        if (i < count * 0.25) bassSum += next;
        else if (i < count * 0.65) midSum += next;
        else highSum += next;
      }

      const bassEnergy = bassSum / Math.max(1, Math.floor(count * 0.25));
      const midEnergy = midSum / Math.max(1, Math.floor(count * 0.4));
      const highEnergy = highSum / Math.max(1, Math.ceil(count * 0.35));

      const gradient = ctx.createLinearGradient(0, 0, width, 0);
      gradient.addColorStop(0, palette.tertiary);
      gradient.addColorStop(0.5, '#ffffff');
      gradient.addColorStop(1, palette.primary);

      if (activeMode.id === 'pill-spectrum') {
        const gap = width < 400 ? 3 : 3.5;
        const barWidth = Math.max(2.5, (width - gap * (count - 1)) / count);
        const usableHeight = height - 10;

        for (let i = 0; i < count; i++) {
          const val = bars[i];
          const barHeight = Math.max(4, val * usableHeight);
          const x = i * (barWidth + gap);
          const y = (height - barHeight) * 0.5;

          ctx.fillStyle = gradient;
          ctx.globalAlpha = isPlaying ? 0.42 + val * 0.58 : 0.2;
          ctx.beginPath();
          drawRoundedRect(ctx, x, y, barWidth, barHeight, barWidth / 2);
          ctx.fill();

          if (isPlaying && peaks[i] > val + 0.04) {
            const peakH = Math.max(4, peaks[i] * usableHeight);
            const peakTopY = Math.max(1, (height - peakH) * 0.5 - 2);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
            ctx.globalAlpha = 0.75;
            ctx.beginPath();
            drawRoundedRect(ctx, x, peakTopY, barWidth, 2, 1);
            ctx.fill();
          }
        }
      } else if (activeMode.id === 'harmonic-ribbon') {
        const midY = height * 0.5;
        let maxRibbonWave = 0.04;
        if (hasSignal && analyser) {
          for (let i = 0; i < Math.min(bufferLength, 768); i += 2) {
            const abs = Math.abs(waveArray[i] - 128) / 128;
            if (abs > maxRibbonWave) maxRibbonWave = abs;
          }
          rollingWaveAmpRef.current = Math.max(
            0.045,
            maxRibbonWave > rollingWaveAmpRef.current
              ? rollingWaveAmpRef.current * 0.55 + maxRibbonWave * 0.45
              : rollingWaveAmpRef.current * 0.96
          );
        }
        const waveGain = 0.72 / Math.max(0.045, rollingWaveAmpRef.current);

        const layers = [
          {
            color: palette.tertiary,
            amp: (isPlaying ? 0.26 + bassEnergy * 0.74 : 0.09) * (height * 0.45),
            bandOffset: 0,
            waveShift: 0,
            freqCycles: 3.2,
            speed: 2.4,
            alpha: isPlaying ? 0.65 + bassEnergy * 0.3 : 0.2,
          },
          {
            color: palette.primary,
            amp: (isPlaying ? 0.24 + midEnergy * 0.76 : 0.07) * (height * 0.42),
            bandOffset: 0.18,
            waveShift: 140,
            freqCycles: 4.5,
            speed: -3.1,
            alpha: isPlaying ? 0.68 + midEnergy * 0.3 : 0.22,
          },
          {
            color: '#ffffff',
            amp: (isPlaying ? 0.22 + highEnergy * 0.78 : 0.05) * (height * 0.38),
            bandOffset: 0.36,
            waveShift: 280,
            freqCycles: 5.8,
            speed: 3.9,
            alpha: isPlaying ? 0.72 + highEnergy * 0.28 : 0.24,
          },
        ];

        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        layers.forEach((layer, layerIdx) => {
          ctx.beginPath();
          const steps = 84;
          for (let s = 0; s <= steps; s++) {
            const p = s / steps;
            const x = p * width;
            const envelope = Math.sin(p * Math.PI);
            const bandPos = Math.min(
              count - 1.001,
              Math.max(0, ((p + layer.bandOffset) % 1) * (count - 1))
            );
            const b0 = Math.floor(bandPos);
            const b1 = Math.min(count - 1, b0 + 1);
            const bandEnergy = bars[b0] * (1 - (bandPos - b0)) + bars[b1] * (bandPos - b0);

            const carrier = Math.sin(
              p * Math.PI * layer.freqCycles +
                (analyserLive && !useOrganicFallback ? t * layer.speed : beats * (layerIdx % 2 === 0 ? 1.8 : -2.2)) +
                layerIdx * 1.4
            );
            let wavePush = carrier * (analyserLive && !useOrganicFallback ? bandEnergy * 0.45 : 0.28 + bandEnergy * 0.72);
            if (isPlaying && hasSignal && analyser) {
              const wIdx = (Math.floor(p * Math.min(480, bufferLength - 1)) + layer.waveShift) % bufferLength;
              const liveSample = Math.max(
                -1,
                Math.min(1, ((waveArray[wIdx] - 128) / 128) * waveGain * 0.8)
              );
              wavePush = carrier * (0.22 + bandEnergy * 0.42) + liveSample * 0.62;
            }

            const y = midY + wavePush * layer.amp * envelope;

            if (s === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }

          ctx.strokeStyle = layer.color;
          ctx.globalAlpha = Math.min(1, layer.alpha);
          ctx.lineWidth = 2.2;
          ctx.shadowBlur = isPlaying ? 12 : 0;
          ctx.shadowColor = layer.color;
          ctx.stroke();

          ctx.lineTo(width, midY);
          ctx.lineTo(0, midY);
          ctx.closePath();
          const fillGrad = ctx.createLinearGradient(0, 0, 0, height);
          fillGrad.addColorStop(0, hexToRgba(layer.color, isPlaying ? 0.22 : 0.05));
          fillGrad.addColorStop(0.5, hexToRgba(layer.color, isPlaying ? 0.03 : 0.01));
          fillGrad.addColorStop(1, hexToRgba(layer.color, isPlaying ? 0.22 : 0.05));
          ctx.fillStyle = fillGrad;
          ctx.shadowBlur = 0;
          ctx.fill();
        });

        ctx.restore();
      } else if (activeMode.id === 'oscilloscope') {
        const midY = height * 0.5;

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(width, midY);
        ctx.stroke();

        ctx.beginPath();
        const points = 200;
        const windowSamples = Math.min(bufferLength - 2, Math.max(320, Math.round(sampleRate * 0.016)));
        let zeroOffset = 0;
        let maxWaveAbs = 0.04;

        if (hasSignal && analyser) {
          for (let z = 1; z < Math.min(256, bufferLength - windowSamples); z++) {
            if (waveArray[z - 1] < 128 && waveArray[z] >= 128) {
              zeroOffset = z;
              break;
            }
          }
          for (let i = zeroOffset; i < Math.min(bufferLength, zeroOffset + windowSamples); i += 2) {
            const abs = Math.abs(waveArray[i] - 128) / 128;
            if (abs > maxWaveAbs) maxWaveAbs = abs;
          }
          rollingWaveAmpRef.current = Math.max(
            0.04,
            maxWaveAbs > rollingWaveAmpRef.current
              ? rollingWaveAmpRef.current * 0.5 + maxWaveAbs * 0.5
              : rollingWaveAmpRef.current * 0.96
          );
        }

        const autoGain = 0.8 / Math.max(0.04, rollingWaveAmpRef.current);

        for (let i = 0; i <= points; i++) {
          const p = i / points;
          const x = p * width;
          let normalized = 0;

          if (isPlaying) {
            if (analyserLive && !useOrganicFallback) {
              if (hasSignal && analyser) {
                const span = Math.max(1, Math.min(bufferLength - zeroOffset - 2, windowSamples));
                const exactIdx = zeroOffset + p * span;
                const i0 = Math.floor(exactIdx);
                const i1 = Math.min(bufferLength - 1, i0 + 1);
                const frac = exactIdx - i0;
                const interp = waveArray[i0] * (1 - frac) + waveArray[i1] * frac;
                normalized = ((interp - 128) / 128) * autoGain * Math.min(1.4, sensitivity);
              }
            } else {
              const envelope = Math.sin(p * Math.PI);
              normalized =
                (Math.sin(p * 20 + beats * Math.PI * 2.2) * (0.14 + bassEnergy * 0.64) +
                  Math.sin(p * 42 - beats * Math.PI * 3.5) * (0.1 + midEnergy * 0.42) +
                  Math.cos(p * 74 + beats * Math.PI * 5.0) * (highEnergy * 0.24)) *
                envelope;
            }
          } else {
            normalized = Math.sin(p * Math.PI * 4 + t * 1.2) * 0.025;
          }

          const clamped = Math.max(-0.92, Math.min(0.92, normalized));
          const y = midY + clamped * (height * 0.45);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        ctx.strokeStyle = gradient;
        ctx.globalAlpha = isPlaying ? 0.96 : 0.35;
        ctx.lineWidth = 2.2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.shadowBlur = isPlaying ? 14 : 0;
        ctx.shadowColor = palette.primary;
        ctx.stroke();
        ctx.shadowBlur = 0;
      } else if (activeMode.id === 'aurora-mirrors') {
        const midY = height * 0.5;
        const pts: { x: number; topY: number; botY: number }[] = [];

        for (let i = 0; i < count; i++) {
          const p = i / Math.max(1, count - 1);
          const x = p * width;
          const amp = bars[i] * (height * 0.46);
          pts.push({
            x,
            topY: midY - Math.max(2, amp),
            botY: midY + Math.max(2, amp),
          });
        }

        const auroraGrad = ctx.createLinearGradient(0, 0, 0, height);
        auroraGrad.addColorStop(0, hexToRgba(palette.tertiary, isPlaying ? 0.8 : 0.22));
        auroraGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.25)');
        auroraGrad.addColorStop(1, hexToRgba(palette.primary, isPlaying ? 0.8 : 0.22));

        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].topY);
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const cx = (prev.x + curr.x) * 0.5;
          ctx.quadraticCurveTo(prev.x, prev.topY, cx, (prev.topY + curr.topY) * 0.5);
        }
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].topY);

        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].botY);
        for (let i = pts.length - 2; i >= 0; i--) {
          const prev = pts[i + 1];
          const curr = pts[i];
          const cx = (prev.x + curr.x) * 0.5;
          ctx.quadraticCurveTo(prev.x, prev.botY, cx, (prev.botY + curr.botY) * 0.5);
        }
        ctx.lineTo(pts[0].x, pts[0].botY);
        ctx.closePath();

        ctx.fillStyle = auroraGrad;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].topY);
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const cx = (prev.x + curr.x) * 0.5;
          ctx.quadraticCurveTo(prev.x, prev.topY, cx, (prev.topY + curr.topY) * 0.5);
        }
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].topY);

        ctx.moveTo(pts[0].x, pts[0].botY);
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const cx = (prev.x + curr.x) * 0.5;
          ctx.quadraticCurveTo(prev.x, prev.botY, cx, (prev.botY + curr.botY) * 0.5);
        }
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].botY);

        ctx.strokeStyle = gradient;
        ctx.globalAlpha = isPlaying ? 0.94 : 0.3;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else if (activeMode.id === 'pulse-matrix') {
        const columns = Math.min(30, Math.max(16, Math.floor(width / 15)), count);
        const colGap = width < 400 ? 3.5 : 4.5;
        const colWidth = Math.max(5, (width - colGap * (columns - 1)) / columns);
        const rows = 8;
        const rowGap = 2.5;
        const cellHeight = (height - rowGap * (rows - 1)) / rows;

        for (let c = 0; c < columns; c++) {
          const mappedIdx = Math.floor((c / columns) * count);
          const level = bars[mappedIdx];
          const peakRow = Math.min(rows - 1, Math.floor(peaks[mappedIdx] * rows));
          const activeRows = isPlaying ? Math.max(1, Math.round(level * rows)) : 0;
          const x = c * (colWidth + colGap);

          for (let r = 0; r < rows; r++) {
            const y = height - (r + 1) * cellHeight - r * rowGap;
            const isLit = r < activeRows;
            const isPeak = isPlaying && r === peakRow && peakRow >= activeRows;

            if (isLit) {
              ctx.fillStyle = gradient;
              ctx.globalAlpha = 0.42 + (r / rows) * 0.58;
            } else if (isPeak) {
              ctx.fillStyle = '#ffffff';
              ctx.globalAlpha = 0.92;
            } else {
              ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
              ctx.globalAlpha = 1;
            }

            ctx.beginPath();
            drawRoundedRect(ctx, x, y, colWidth, cellHeight, 2);
            ctx.fill();
          }
        }
      }

      ctx.globalAlpha = 1;
      animId = window.requestAnimationFrame(draw);
    };

    animId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(animId);
  }, [
    analyser,
    isPlaying,
    useOrganicFallback,
    palette,
    barCount,
    sensitivity,
    activeMode.id,
    audioProfile,
    trackDuration,
  ]);

  return (
    <div className="w-full pt-1 space-y-2.5">
      <canvas
        ref={canvasRef}
        aria-label={`${activeMode.label} audio visualizer`}
        className="h-20 w-full block"
      />

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 text-xs text-[#9CA3AF]">
          <button
            type="button"
            onClick={() => stepMode(-1)}
            aria-label="Previous visualizer effect"
            title="Previous visualizer effect"
            className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-white/85 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <span className="min-w-[116px] text-center font-medium text-white/90 select-none">
            {activeMode.label}
          </span>

          <button
            type="button"
            onClick={() => stepMode(1)}
            aria-label="Next visualizer effect"
            title="Next visualizer effect"
            className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-white/85 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          {(canSyncLiveAudio || isLiveAudioSynced) && onToggleLiveAudioSync && (
            <button
              type="button"
              onClick={onToggleLiveAudioSync}
              aria-pressed={isLiveAudioSynced}
              title={
                isLiveAudioSynced
                  ? 'Real-time tab audio FFT connected — click to stop'
                  : 'Spotify DRM blocks direct frequency access — click to capture this browser tab audio for true real-time FFT EQ'
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                isLiveAudioSynced
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/30'
                  : 'bg-white/[0.06] border-white/15 text-white/80 hover:bg-white/15 hover:text-white'
              }`}
            >
              <AudioWaveform className="h-3 w-3" />
              <span>{isLiveAudioSynced ? 'Live FFT On' : 'Sync Live FFT'}</span>
            </button>
          )}

          <div className="flex items-center gap-1" role="tablist" aria-label="Visualizer styles">
            {VISUALIZER_MODES.map((m, idx) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={idx === modeIndex}
                aria-label={`Select ${m.label}`}
                onClick={() => {
                  setModeIndex(idx);
                  try {
                    window.localStorage.setItem(STORAGE_KEY, m.id);
                  } catch {
                    // Ignore
                  }
                }}
                className="flex h-7 items-center px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-full"
              >
                <span
                  className={`block h-1.5 rounded-full transition-all ${
                    idx === modeIndex ? 'w-4 bg-white/90' : 'w-1.5 bg-white/25 hover:bg-white/45'
                  }`}
                />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
