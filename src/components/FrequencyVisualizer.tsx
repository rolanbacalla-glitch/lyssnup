import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ColorPalette } from '../types/media';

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

interface FrequencyVisualizerProps {
  analyser: AnalyserNode | null;
  isPlaying: boolean;
  useOrganicFallback: boolean;
  palette: ColorPalette;
  barCount?: number;
  sensitivity?: number;
}

export function FrequencyVisualizer({
  analyser,
  isPlaying,
  useOrganicFallback,
  palette,
  barCount = 44,
  sensitivity = 1,
}: FrequencyVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothedBarsRef = useRef<Float32Array>(new Float32Array(64));
  const peakCapsRef = useRef<Float32Array>(new Float32Array(64));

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

    const draw = (now: number) => {
      const dpr = window.devicePixelRatio || 1;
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
      if (analyser && isPlaying && !useOrganicFallback) {
        analyser.getByteFrequencyData(freqArray);
        analyser.getByteTimeDomainData(waveArray);
        for (let i = 0; i < bufferLength; i++) {
          if (freqArray[i] > 1 || Math.abs(waveArray[i] - 128) > 1) {
            hasSignal = true;
            break;
          }
        }
      }

      const count = Math.min(barCount, 64);
      const t = now * 0.001;
      const bars = smoothedBarsRef.current;
      const peaks = peakCapsRef.current;

      let bassSum = 0;
      let midSum = 0;
      let highSum = 0;

      // Logarithmic musical band limits (38 Hz sub-bass -> 13.5 kHz air)
      const minFreq = 38;
      const maxFreq = Math.min(13500, nyquist * 0.85);

      for (let i = 0; i < count; i++) {
        let targetLevel = 0.04;

        if (isPlaying) {
          if (hasSignal && analyser) {
            const fLow = minFreq * Math.pow(maxFreq / minFreq, i / count);
            const fHigh = minFreq * Math.pow(maxFreq / minFreq, (i + 1) / count);
            const binLow = Math.max(
              1,
              Math.min(bufferLength - 1, Math.floor((fLow / nyquist) * bufferLength))
            );
            const binHigh = Math.max(
              binLow,
              Math.min(bufferLength - 1, Math.ceil((fHigh / nyquist) * bufferLength))
            );

            let peakBin = 0;
            let avgBin = 0;
            const span = binHigh - binLow + 1;
            for (let b = binLow; b <= binHigh; b++) {
              const v = freqArray[b];
              if (v > peakBin) peakBin = v;
              avgBin += v;
            }
            avgBin /= span;

            // Blend peak & mean for snappy transients without jitter
            const rawNormalized = (peakBin * 0.65 + avgBin * 0.35) / 255;
            // Subtle Fletcher-Munson upper-mid/treble tilt so vocals & hi-hats read cleanly
            const tiltBoost = 0.78 + (i / count) * 0.52;
            const gated = rawNormalized < 0.03 ? rawNormalized * 0.4 : rawNormalized;
            targetLevel = Math.min(1, Math.max(0.05, gated * tiltBoost * sensitivity));
          } else {
            // Subtle breathing floor when audio samples are unavailable or paused/silent
            const centerBias = 1 - Math.abs((i / (count - 1)) * 2 - 1) * 0.45;
            const waveA = Math.sin(t * 2.8 + i * 0.4) * 0.14 + 0.22;
            const waveB = Math.cos(t * 5.2 - i * 0.25) * 0.08;
            targetLevel = Math.min(
              0.7,
              Math.max(0.06, (waveA + waveB) * centerBias * sensitivity)
            );
          }
        }

        const prev = bars[i] ?? 0.04;
        // Fast attack so kicks & snares snap to the music, smooth musical decay
        const alpha = targetLevel > prev ? 0.62 : 0.22;
        const next = prev + (targetLevel - prev) * alpha;
        bars[i] = next;

        if (next > (peaks[i] ?? 0)) {
          peaks[i] = next;
        } else {
          peaks[i] = Math.max(0.04, (peaks[i] ?? 0) - 0.011);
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
        const gap = 3.5;
        const barWidth = Math.max(2.5, (width - gap * (count - 1)) / count);

        for (let i = 0; i < count; i++) {
          const val = bars[i];
          const barHeight = Math.max(4, val * (height - 6));
          const x = i * (barWidth + gap);
          const y = (height - barHeight) * 0.5;

          ctx.fillStyle = gradient;
          ctx.globalAlpha = isPlaying ? 0.38 + val * 0.62 : 0.2;
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, barHeight, barWidth / 2);
          ctx.fill();
        }
      } else if (activeMode.id === 'harmonic-ribbon') {
        const midY = height * 0.5;
        const layers = [
          {
            color: palette.tertiary,
            amp: (isPlaying ? 0.18 + bassEnergy * 0.85 : 0.1) * (height * 0.44),
            freq: 2.1,
            speed: 2.4,
            phase: 0,
            alpha: isPlaying ? 0.55 + bassEnergy * 0.3 : 0.2,
          },
          {
            color: palette.primary,
            amp: (isPlaying ? 0.16 + midEnergy * 0.88 : 0.08) * (height * 0.4),
            freq: 3.4,
            speed: -3.2,
            phase: 1.7,
            alpha: isPlaying ? 0.58 + midEnergy * 0.32 : 0.22,
          },
          {
            color: '#ffffff',
            amp: (isPlaying ? 0.14 + highEnergy * 0.88 : 0.06) * (height * 0.36),
            freq: 5.1,
            speed: 4.3,
            phase: 3.2,
            alpha: isPlaying ? 0.65 + highEnergy * 0.35 : 0.25,
          },
        ];

        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        layers.forEach((layer) => {
          ctx.beginPath();
          const steps = 84;
          for (let s = 0; s <= steps; s++) {
            const p = s / steps;
            const x = p * width;
            const envelope = Math.sin(p * Math.PI);
            const barSample = bars[Math.min(count - 1, Math.floor(p * (count - 1)))];
            const harmonic =
              Math.sin(p * Math.PI * layer.freq + t * layer.speed + layer.phase) * 0.65 +
              Math.cos(p * Math.PI * (layer.freq * 1.8) - t * (layer.speed * 0.8)) * 0.35;
            const y = midY + harmonic * layer.amp * envelope * (0.35 + barSample * 0.9);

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
          fillGrad.addColorStop(0, hexToRgba(layer.color, isPlaying ? 0.18 : 0.05));
          fillGrad.addColorStop(0.5, hexToRgba(layer.color, isPlaying ? 0.04 : 0.01));
          fillGrad.addColorStop(1, hexToRgba(layer.color, isPlaying ? 0.18 : 0.05));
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
        const points = 160;
        // Find a rising zero-crossing near the start of waveArray so waveform stabilizes like a pro scope
        let zeroOffset = 0;
        if (hasSignal && analyser) {
          for (let z = 1; z < Math.min(256, bufferLength - points); z++) {
            if (waveArray[z - 1] < 128 && waveArray[z] >= 128) {
              zeroOffset = z;
              break;
            }
          }
        }

        for (let i = 0; i <= points; i++) {
          const p = i / points;
          const x = p * width;
          let normalized = 0;

          if (isPlaying) {
            if (hasSignal && analyser) {
              const span = Math.min(bufferLength - zeroOffset - 1, 512);
              const waveIdx = zeroOffset + Math.floor(p * span);
              normalized = ((waveArray[waveIdx] - 128) / 128) * sensitivity * 1.75;
            } else {
              const envelope = Math.sin(p * Math.PI);
              const carrier =
                Math.sin(p * 24 + t * 8.2) * (0.25 + bassEnergy * 0.55) +
                Math.sin(p * 48 - t * 12.6) * (0.15 + midEnergy * 0.35);
              normalized = carrier * envelope * 0.65;
            }
          } else {
            normalized = Math.sin(p * Math.PI * 4 + t * 1.2) * 0.03;
          }

          const clamped = Math.max(-0.92, Math.min(0.92, normalized));
          const y = midY + clamped * (height * 0.45);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        ctx.strokeStyle = gradient;
        ctx.globalAlpha = isPlaying ? 0.95 : 0.35;
        ctx.lineWidth = 2.1;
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
          const p = i / (count - 1);
          const x = p * width;
          const amp = bars[i] * (height * 0.47);
          pts.push({
            x,
            topY: midY - Math.max(2, amp),
            botY: midY + Math.max(2, amp),
          });
        }

        const auroraGrad = ctx.createLinearGradient(0, 0, 0, height);
        auroraGrad.addColorStop(0, hexToRgba(palette.tertiary, isPlaying ? 0.78 : 0.22));
        auroraGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.28)');
        auroraGrad.addColorStop(1, hexToRgba(palette.primary, isPlaying ? 0.78 : 0.22));

        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].topY);
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const cx = (prev.x + curr.x) * 0.5;
          ctx.quadraticCurveTo(prev.x, prev.topY, cx, (prev.topY + curr.topY) * 0.5);
        }
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].topY);

        for (let i = pts.length - 1; i >= 0; i--) {
          if (i === pts.length - 1) {
            ctx.lineTo(pts[i].x, pts[i].botY);
          } else {
            const prev = pts[i + 1];
            const curr = pts[i];
            const cx = (prev.x + curr.x) * 0.5;
            ctx.quadraticCurveTo(prev.x, prev.botY, cx, (prev.botY + curr.botY) * 0.5);
          }
        }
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
        ctx.strokeStyle = gradient;
        ctx.globalAlpha = isPlaying ? 0.92 : 0.3;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else if (activeMode.id === 'pulse-matrix') {
        const columns = Math.min(28, count);
        const colGap = 4;
        const colWidth = Math.max(4, (width - colGap * (columns - 1)) / columns);
        const rows = 7;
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
              ctx.globalAlpha = 0.45 + (r / rows) * 0.55;
            } else if (isPeak) {
              ctx.fillStyle = '#ffffff';
              ctx.globalAlpha = 0.88;
            } else {
              ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
              ctx.globalAlpha = 1;
            }

            ctx.beginPath();
            ctx.roundRect(x, y, colWidth, cellHeight, 2);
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
  ]);

  return (
    <div className="w-full pt-2 space-y-2.5">
      <canvas
        ref={canvasRef}
        aria-label={`${activeMode.label} audio visualizer`}
        className="h-16 w-full block"
      />

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-[11px] text-[#9CA3AF]">
          <button
            type="button"
            onClick={() => stepMode(-1)}
            aria-label="Previous visualizer effect"
            title="Previous visualizer effect"
            className="flex h-6 w-6 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-white/80 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <span className="min-w-[116px] text-center font-medium text-white/85 select-none">
            {activeMode.label}
          </span>

          <button
            type="button"
            onClick={() => stepMode(1)}
            aria-label="Next visualizer effect"
            title="Next visualizer effect"
            className="flex h-6 w-6 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-white/80 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5" aria-hidden="true">
          {VISUALIZER_MODES.map((m, idx) => (
            <button
              key={m.id}
              type="button"
              tabIndex={-1}
              onClick={() => {
                setModeIndex(idx);
                try {
                  window.localStorage.setItem(STORAGE_KEY, m.id);
                } catch {
                  // Ignore
                }
              }}
              className={`h-1.5 rounded-full transition-all ${
                idx === modeIndex ? 'w-4 bg-white/85' : 'w-1.5 bg-white/20 hover:bg-white/40'
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
