import { useEffect, useRef } from 'react';
import type { ColorPalette } from '../types/media';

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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const bufferLength = analyser ? analyser.frequencyBinCount : 64;
    const dataArray = new Uint8Array(bufferLength);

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
        analyser.getByteFrequencyData(dataArray);
        for (let i = 0; i < Math.min(24, bufferLength); i++) {
          if (dataArray[i] > 2) {
            hasSignal = true;
            break;
          }
        }
      }

      const count = Math.min(barCount, 64);
      const gap = 3.5;
      const barWidth = Math.max(2.5, (width - gap * (count - 1)) / count);
      const t = now * 0.001;

      const gradient = ctx.createLinearGradient(0, 0, width, 0);
      gradient.addColorStop(0, palette.tertiary);
      gradient.addColorStop(0.5, '#ffffff');
      gradient.addColorStop(1, palette.primary);

      for (let i = 0; i < count; i++) {
        let targetLevel = 0.07;

        if (isPlaying) {
          if (hasSignal && analyser) {
            const binIndex = Math.min(
              bufferLength - 1,
              Math.floor((i / count) * (bufferLength * 0.72))
            );
            targetLevel = Math.min(
              1,
              Math.max(0.08, (dataArray[binIndex] / 255) * sensitivity)
            );
          } else {
            // Smooth organic rhythmic wave fallback for CORS-restricted live radio streams
            const centerBias = 1 - Math.abs((i / (count - 1)) * 2 - 1) * 0.42;
            const waveA = Math.sin(t * 4.2 + i * 0.45) * 0.28 + 0.34;
            const waveB = Math.cos(t * 7.6 - i * 0.28) * 0.16;
            const pulse = Math.pow((Math.sin(t * 2.1) + 1) * 0.5, 2) * 0.25;
            targetLevel = Math.min(
              1,
              Math.max(0.1, (waveA + waveB + pulse) * centerBias * sensitivity)
            );
          }
        }

        const prev = smoothedBarsRef.current[i] ?? 0.07;
        // Smooth lerp decay
        const alpha = targetLevel > prev ? 0.32 : 0.14;
        const next = prev + (targetLevel - prev) * alpha;
        smoothedBarsRef.current[i] = next;

        const barHeight = Math.max(4, next * (height - 4));
        const x = i * (barWidth + gap);
        const y = (height - barHeight) * 0.5;

        ctx.fillStyle = gradient;
        ctx.globalAlpha = isPlaying ? 0.38 + next * 0.62 : 0.22;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, barWidth / 2);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      animId = window.requestAnimationFrame(draw);
    };

    animId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(animId);
  }, [analyser, isPlaying, useOrganicFallback, palette, barCount, sensitivity]);

  return (
    <div className="w-full pt-3">
      <canvas
        ref={canvasRef}
        aria-label="Real-time pill-bar audio frequency visualizer"
        className="h-12 w-full block"
      />
    </div>
  );
}
