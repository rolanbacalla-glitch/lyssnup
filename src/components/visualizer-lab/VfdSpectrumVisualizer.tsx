import { useEffect, useRef } from 'react';
import { hexToRgbTuple } from './colorUtils';
import type { LabVisualizerProps } from './types';

const BANDS_COUNT = 28;
const FREQ_MARKERS = [
  { norm: 0.04, label: '40Hz' },
  { norm: 0.22, label: '125Hz' },
  { norm: 0.44, label: '500Hz' },
  { norm: 0.66, label: '2kHz' },
  { norm: 0.86, label: '8kHz' },
  { norm: 0.97, label: '16k' },
];

export function VfdSpectrumVisualizer({
  getFrame,
  isPlaying,
  palette,
  isLightSurface = false,
}: LabVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({ getFrame, isPlaying, palette, isLightSurface });
  propsRef.current = { getFrame, isPlaying, palette, isLightSurface };

  const levelsRef = useRef<Float32Array>(new Float32Array(BANDS_COUNT));
  const peakCapsRef = useRef<Float32Array>(new Float32Array(BANDS_COUNT));
  const peakHoldTimersRef = useRef<Float32Array>(new Float32Array(BANDS_COUNT));
  const peakVelocitiesRef = useRef<Float32Array>(new Float32Array(BANDS_COUNT));
  const lastNowRef = useRef<number>(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;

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

      const dt =
        lastNowRef.current > 0
          ? Math.min(0.05, Math.max(0.004, (now - lastNowRef.current) * 0.001))
          : 0.016;
      lastNowRef.current = now;

      const { getFrame: gf, palette: pal, isLightSurface: light } = propsRef.current;
      const frame = gf();
      const [pr, pg, pb] = hexToRgbTuple(pal.primary);

      // Authentic smoked-acrylic Fluoroscan chassis housing
      const chassisGrad = ctx.createLinearGradient(0, 0, 0, height);
      chassisGrad.addColorStop(0, '#070b0f');
      chassisGrad.addColorStop(0.5, '#091016');
      chassisGrad.addColorStop(1, '#04070a');
      ctx.fillStyle = chassisGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle hardware bezel border when displayed inside Silver Hi-Fi surface
      if (light) {
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, width - 2, height - 2);
      }

      const compact = height < 115;
      const padLeft = compact ? 10 : 34;
      const padRight = compact ? 10 : 16;
      const padTop = compact ? 8 : 14;
      const padBottom = compact ? 14 : 24;
      const plotW = Math.max(40, width - padLeft - padRight);
      const plotH = Math.max(24, height - padTop - padBottom);

      const segments = compact ? 12 : height > 260 ? 24 : 18;
      const segGapY = compact ? 1.5 : 2.2;
      const segH = Math.max(2, (plotH - segGapY * (segments - 1)) / segments);
      const colStep = plotW / BANDS_COUNT;
      const colW = Math.max(4, colStep * 0.72);
      const colOffset = (colStep - colW) * 0.5;

      // dB graticule lines behind phosphor grid
      if (!compact) {
        ctx.font = '500 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        const dbMarks = [
          { norm: 0.92, label: '+3' },
          { norm: 0.75, label: '0dB' },
          { norm: 0.45, label: '-12' },
          { norm: 0.15, label: '-30' },
        ];
        for (const m of dbMarks) {
          const y = padTop + plotH * (1 - m.norm);
          ctx.strokeStyle = 'rgba(103, 232, 249, 0.08)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(padLeft, y);
          ctx.lineTo(padLeft + plotW, y);
          ctx.stroke();

          ctx.fillStyle = m.norm >= 0.75 ? 'rgba(248, 113, 113, 0.7)' : 'rgba(103, 232, 249, 0.45)';
          ctx.fillText(m.label, padLeft - 5, y);
        }
      }

      const levels = levelsRef.current;
      const peaks = peakCapsRef.current;
      const holdTimers = peakHoldTimersRef.current;
      const peakVels = peakVelocitiesRef.current;

      for (let i = 0; i < BANDS_COUNT; i++) {
        // Map 28 display bands smoothly from the 64-band log spectrum
        const srcPos = (i / (BANDS_COUNT - 1)) * 63;
        const i0 = Math.floor(srcPos);
        const i1 = Math.min(63, i0 + 1);
        const frac = srcPos - i0;
        const target = frame.bands[i0] * (1 - frac) + frame.bands[i1] * frac;

        const attack = target > levels[i] ? 0.55 : 0.24;
        levels[i] += (target - levels[i]) * attack;

        // Ballistic peak-hold physics (linger then gravity accelerate)
        if (levels[i] >= peaks[i]) {
          peaks[i] = levels[i];
          holdTimers[i] = 0.42; // 420ms peak hold
          peakVels[i] = 0;
        } else if (holdTimers[i] > 0) {
          holdTimers[i] -= dt;
        } else {
          peakVels[i] += dt * 1.45;
          peaks[i] = Math.max(levels[i], peaks[i] - peakVels[i] * dt);
        }

        const x = padLeft + i * colStep + colOffset;
        const litCount = Math.round(levels[i] * segments);
        const peakSeg = Math.min(segments - 1, Math.max(0, Math.floor(peaks[i] * segments)));

        for (let s = 0; s < segments; s++) {
          const y = padTop + plotH - (s + 1) * segH - s * segGapY;
          const levelRatio = (s + 1) / segments;
          const isPeakCap = peaks[i] > 0.04 && s === peakSeg;
          const isLit = s < litCount || isPeakCap;

          // Classic Fluoroscan palette: Ice cyan -> bright amber -> crimson peak (>0dB)
          let fillRgb: [number, number, number] = [56, 224, 248];
          if (levelRatio > 0.84) {
            fillRgb = [251, 82, 98]; // Red overload zone
          } else if (levelRatio > 0.68) {
            fillRgb = [251, 191, 36]; // Amber transition
          } else if (light) {
            fillRgb = [34, 211, 238];
          } else {
            // Subtle hint of album palette mixed into VFD cyan phosphor
            fillRgb = [
              Math.round(48 + pr * 0.16),
              Math.round(218 + pg * 0.12),
              Math.round(244 + pb * 0.06),
            ];
          }

          if (isLit) {
            const [r, g, b] = fillRgb;
            // Outer phosphor bloom halo
            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${isPeakCap ? 0.32 : 0.18})`;
            ctx.fillRect(x - 1, y - 0.8, colW + 2, segH + 1.6);

            // Crisp glowing phosphor segment core
            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${isPeakCap ? 1 : 0.92})`;
            ctx.fillRect(x, y, colW, segH);

            // Hot filament center highlight
            ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
            ctx.fillRect(x + 1, y + segH * 0.25, Math.max(1, colW - 2), Math.max(0.8, segH * 0.3));
          } else {
            // Recessed unlit VFD phosphor grid cell
            ctx.fillStyle = 'rgba(120, 175, 195, 0.075)';
            ctx.fillRect(x, y, colW, segH);
          }
        }
      }

      // Frequency scale markings along bottom etched glass
      ctx.font = compact ? '500 8px "JetBrains Mono", monospace' : '500 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(148, 226, 245, 0.5)';
      for (const fm of FREQ_MARKERS) {
        const fx = padLeft + fm.norm * plotW;
        ctx.fillText(fm.label, fx, height - 2);
      }

      // Smoked glass diagonal reflection sheen
      const glassSheen = ctx.createLinearGradient(0, 0, width * 0.55, height * 0.75);
      glassSheen.addColorStop(0, 'rgba(255, 255, 255, 0.065)');
      glassSheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.015)');
      glassSheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glassSheen;
      ctx.fillRect(0, 0, width, height);

      animId = window.requestAnimationFrame(draw);
    };

    animId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(animId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Smoked-Glass VFD Peak-Hold Spectrum audio visualizer"
      className="h-full w-full block"
    />
  );
}
