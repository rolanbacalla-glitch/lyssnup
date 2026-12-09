import { useEffect, useRef } from 'react';
import { hexToRgbTuple } from './colorUtils';
import type { LabVisualizerProps } from './types';

const SLICE_COUNT = 38;
const POINTS_PER_SLICE = 56;

export function RidgeTerrainVisualizer({
  getFrame,
  isPlaying,
  palette,
  isLightSurface = false,
}: LabVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({ getFrame, isPlaying, palette, isLightSurface });
  propsRef.current = { getFrame, isPlaying, palette, isLightSurface };

  const historyRef = useRef<Float32Array[]>(
    Array.from({ length: SLICE_COUNT }, () => new Float32Array(POINTS_PER_SLICE))
  );
  const lastPushRef = useRef<number>(0);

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

      const { getFrame: gf, palette: pal, isLightSurface: light } = propsRef.current;
      const frame = gf();
      const [pr, pg, pb] = hexToRgbTuple(pal.primary);
      const [tr, tg, tb] = hexToRgbTuple(pal.tertiary);

      // Sky-to-ground gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      if (light) {
        bgGrad.addColorStop(0, '#cfd5de');
        bgGrad.addColorStop(0.45, '#dde2ea');
        bgGrad.addColorStop(1, '#c8cfd9');
      } else {
        bgGrad.addColorStop(0, '#06070a');
        bgGrad.addColorStop(0.38, `rgba(${Math.round(pr * 0.12)}, ${Math.round(pg * 0.12)}, ${Math.round(pb * 0.18)}, 1)`);
        bgGrad.addColorStop(1, '#050608');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Push new FFT slice at ~30 Hz so mountain ridges travel smoothly toward camera
      const history = historyRef.current;
      if (now - lastPushRef.current >= 28) {
        lastPushRef.current = now;
        const recycled = history.pop()!;
        for (let x = 0; x < POINTS_PER_SLICE; x++) {
          const norm = x / (POINTS_PER_SLICE - 1);
          // Symmetrical center-weighted bass + wings treble OR left-to-right spectrum
          // Center bass canyon / outer peaks creates iconic spatial landscape
          const distFromCenter = Math.abs(norm - 0.5) * 2;
          const bandIdx = Math.min(63, Math.floor(distFromCenter * 52));
          const val = frame.bands[bandIdx] ?? 0;
          // Smooth window taper at left/right frame boundaries
          const edgeTaper = Math.sin(norm * Math.PI);
          recycled[x] = val * (0.35 + 0.65 * Math.pow(edgeTaper, 0.55));
        }
        history.unshift(recycled);
      }

      const compact = height < 115;
      const horizonY = compact ? height * 0.14 : height * 0.24;
      const frontY = compact ? height * 0.94 : height * 0.92;
      const maxPeakHeight = height * (compact ? 0.56 + frame.bass * 0.16 : 0.44 + frame.bass * 0.12);

      // Subtle horizon glow behind distant ridge
      const sunGlow = ctx.createRadialGradient(
        width * 0.5,
        horizonY + height * 0.04,
        4,
        width * 0.5,
        horizonY + height * 0.04,
        width * 0.36
      );
      sunGlow.addColorStop(0, `rgba(${tr}, ${tg}, ${tb}, ${0.18 + frame.beatPulse * 0.28})`);
      sunGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sunGlow;
      ctx.fillRect(0, 0, width, horizonY + height * 0.25);

      // Draw back-to-front so front ridges cleanly occlude distant ones (use fewer slices at 80px height for crisp separation)
      const sliceStep = compact ? 2 : 1;
      for (let zIdx = SLICE_COUNT - 1; zIdx >= 0; zIdx -= sliceStep) {
        const depthNorm = zIdx / (SLICE_COUNT - 1); // 0 = front, 1 = far horizon
        const persp = Math.pow(1 - depthNorm, 1.38);
        const yBase = horizonY + (frontY - horizonY) * persp;
        const sliceWidth = width * (compact ? 0.68 + 0.32 * persp : 0.56 + 0.5 * persp);
        const leftX = (width - sliceWidth) * 0.5;
        const slice = history[zIdx];

        ctx.beginPath();
        ctx.moveTo(leftX, yBase);
        for (let i = 0; i < POINTS_PER_SLICE; i++) {
          const px = leftX + (i / (POINTS_PER_SLICE - 1)) * sliceWidth;
          const amp = slice[i] * maxPeakHeight * (0.38 + 0.62 * persp);
          const py = yBase - amp;
          ctx.lineTo(px, py);
        }
        ctx.lineTo(leftX + sliceWidth, yBase);
        ctx.lineTo(leftX + sliceWidth, height);
        ctx.lineTo(leftX, height);
        ctx.closePath();

        // Solid occlusion fill (atmospheric depth fade)
        ctx.fillStyle = light
          ? `rgba(${Math.round(212 - persp * 24)}, ${Math.round(218 - persp * 22)}, ${Math.round(227 - persp * 18)}, 0.94)`
          : `rgba(${Math.round(6 + (1 - persp) * 8)}, ${Math.round(7 + (1 - persp) * 9)}, ${Math.round(12 + (1 - persp) * 14)}, 0.96)`;
        ctx.fill();

        // Glowing ridge crest stroke
        ctx.beginPath();
        for (let i = 0; i < POINTS_PER_SLICE; i++) {
          const px = leftX + (i / (POINTS_PER_SLICE - 1)) * sliceWidth;
          const amp = slice[i] * maxPeakHeight * (0.38 + 0.62 * persp);
          const py = yBase - amp;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }

        const alpha = (0.14 + 0.86 * persp) * (0.7 + frame.beatPulse * 0.3);
        const crestGrad = ctx.createLinearGradient(leftX, 0, leftX + sliceWidth, 0);
        crestGrad.addColorStop(0, `rgba(${tr}, ${tg}, ${tb}, ${alpha * 0.6})`);
        crestGrad.addColorStop(0.5, `rgba(${pr}, ${pg}, ${pb}, ${alpha})`);
        crestGrad.addColorStop(1, `rgba(${tr}, ${tg}, ${tb}, ${alpha * 0.6})`);

        ctx.strokeStyle = crestGrad;
        ctx.lineWidth = zIdx === 0 ? 2.1 : 0.75 + persp * 1.1;
        ctx.stroke();
      }

      animId = window.requestAnimationFrame(draw);
    };

    animId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(animId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-label="3D Isometric Ridge Terrain audio visualizer"
      className="h-full w-full block"
    />
  );
}
