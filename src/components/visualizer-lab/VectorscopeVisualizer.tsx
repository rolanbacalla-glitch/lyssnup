import { useEffect, useRef } from 'react';
import { hexToRgbTuple } from './colorUtils';
import type { LabVisualizerProps } from './types';

export function VectorscopeVisualizer({
  getFrame,
  isPlaying,
  palette,
  isLightSurface = false,
}: LabVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const trailCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({ getFrame, isPlaying, palette, isLightSurface });
  propsRef.current = { getFrame, isPlaying, palette, isLightSurface };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!trailCanvasRef.current) {
      trailCanvasRef.current = document.createElement('canvas');
    }
    const trailCanvas = trailCanvasRef.current;
    const trailCtx = trailCanvas.getContext('2d');
    if (!trailCtx) return;

    let animId = 0;

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        trailCanvas.width = width * dpr;
        trailCanvas.height = height * dpr;
      }

      const { getFrame: gf, palette: pal, isLightSurface: light } = propsRef.current;
      const frame = gf();
      const [pr, pg, pb] = hexToRgbTuple(pal.primary);
      const [tr, tg, tb] = hexToRgbTuple(pal.tertiary);

      // CRT phosphor persistence color (P31 emerald-cyan blended with album tint)
      const beamR = light ? Math.round(pr * 0.65) : Math.round(74 + pr * 0.55);
      const beamG = light ? Math.round(pg * 0.75 + 40) : Math.round(180 + pg * 0.25);
      const beamB = light ? Math.round(pb * 0.85 + 30) : Math.round(145 + pb * 0.42);

      // 1. Decay trail canvas slightly each frame for CRT afterglow
      trailCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      trailCtx.globalCompositeOperation = 'destination-out';
      trailCtx.fillStyle = 'rgba(0, 0, 0, 0.19)';
      trailCtx.fillRect(0, 0, width, height);

      // 2. Plot 45-degree rotated Mid/Side Goniometer trace onto trail canvas
      const compact = height < 115;
      const cx = width * 0.5;
      const cy = height * 0.5;
      const radiusX = compact ? Math.min(width * 0.42, height * 1.45) : Math.min(width * 0.36, height * 0.42);
      const radiusY = height * (compact ? 0.42 : 0.41);

      const waveL = frame.waveformL;
      const waveR = frame.waveformR;
      const count = waveL.length;

      trailCtx.globalCompositeOperation = 'lighter';
      trailCtx.lineCap = 'round';
      trailCtx.lineJoin = 'round';

      // Soft outer phosphor glow pass
      trailCtx.beginPath();
      for (let i = 0; i < count; i++) {
        const l = waveL[i];
        const r = waveR[i];
        // Rotate 45 deg: Mid = (L + R) * 0.707 (vertical), Side = (L - R) * 0.707 (horizontal)
        const side = (l - r) * 0.7071;
        const mid = (l + r) * 0.7071;
        const px = cx + side * radiusX;
        const py = cy - mid * radiusY;
        if (i === 0) trailCtx.moveTo(px, py);
        else trailCtx.lineTo(px, py);
      }
      trailCtx.strokeStyle = `rgba(${beamR}, ${beamG}, ${beamB}, ${light ? 0.22 : 0.34})`;
      trailCtx.lineWidth = compact ? 3.2 : 4.6;
      trailCtx.stroke();

      // Razor electron-beam core pass
      trailCtx.strokeStyle = light
        ? `rgba(${beamR}, ${beamG}, ${beamB}, 0.88)`
        : `rgba(${Math.min(255, beamR + 75)}, ${Math.min(255, beamG + 55)}, ${Math.min(255, beamB + 65)}, 0.92)`;
      trailCtx.lineWidth = compact ? 1.15 : 1.45;
      trailCtx.stroke();

      // Glowing scatter nodes on high-treble transients
      if (frame.treble > 0.18) {
        trailCtx.fillStyle = `rgba(${tr}, ${tg}, ${tb}, ${0.35 + frame.treble * 0.55})`;
        for (let i = 0; i < count; i += 8) {
          const side = (waveL[i] - waveR[i]) * 0.7071;
          const mid = (waveL[i] + waveR[i]) * 0.7071;
          const px = cx + side * radiusX;
          const py = cy - mid * radiusY;
          trailCtx.beginPath();
          trailCtx.arc(px, py, compact ? 1.0 : 1.4, 0, Math.PI * 2);
          trailCtx.fill();
        }
      }

      // 3. Composite background + CRT graticule + phosphor trail onto display canvas
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const bgGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(width, height) * 0.65);
      if (light) {
        bgGrad.addColorStop(0, '#eef2f6');
        bgGrad.addColorStop(1, '#d3dae3');
      } else {
        bgGrad.addColorStop(0, '#071314');
        bgGrad.addColorStop(0.65, '#04090b');
        bgGrad.addColorStop(1, '#020406');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle CRT graticule (diamond / crosshairs / +M, L, R labels)
      const gridColor = light ? 'rgba(15, 23, 42, 0.12)' : 'rgba(110, 231, 183, 0.12)';
      const labelColor = light ? 'rgba(15, 23, 42, 0.45)' : 'rgba(110, 231, 183, 0.42)';
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;

      // Crosshairs (Mid vertical / Side horizontal)
      ctx.beginPath();
      ctx.moveTo(cx, cy - radiusY * 0.95);
      ctx.lineTo(cx, cy + radiusY * 0.95);
      ctx.moveTo(cx - radiusX * 0.95, cy);
      ctx.lineTo(cx + radiusX * 0.95, cy);
      ctx.stroke();

      // Diagonal L/R axes & diamond boundary
      ctx.beginPath();
      ctx.moveTo(cx, cy - radiusY * 0.9);
      ctx.lineTo(cx + radiusX * 0.9, cy);
      ctx.lineTo(cx, cy + radiusY * 0.9);
      ctx.lineTo(cx - radiusX * 0.9, cy);
      ctx.closePath();
      ctx.stroke();

      if (!compact) {
        ctx.font = '500 9px "JetBrains Mono", monospace';
        ctx.fillStyle = labelColor;
        ctx.textAlign = 'center';
        ctx.fillText('MONO (+M)', cx, Math.max(12, cy - radiusY - 6));
        ctx.fillText('L', cx - radiusX * 0.56, Math.max(14, cy - radiusY * 0.52));
        ctx.fillText('R', cx + radiusX * 0.56, Math.max(14, cy - radiusY * 0.52));

        // Stereo Phase Correlation bar (-1 to +1) along bottom edge
        const corrW = Math.min(200, width * 0.34);
        const corrX = cx - corrW * 0.5;
        const corrY = height - 12;
        ctx.fillStyle = light ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.08)';
        ctx.fillRect(corrX, corrY, corrW, 3);
        const corrNorm = (frame.correlation + 1) * 0.5; // 0..1
        const markerX = corrX + corrNorm * corrW;
        ctx.fillStyle =
          frame.correlation < 0
            ? 'rgba(244, 63, 94, 0.9)'
            : `rgba(${beamR}, ${beamG}, ${beamB}, 0.95)`;
        ctx.fillRect(markerX - 3, corrY - 1.5, 6, 6);

        ctx.textAlign = 'right';
        ctx.fillText('-1', corrX - 6, corrY + 4);
        ctx.textAlign = 'left';
        ctx.fillText('+1 PHASE', corrX + corrW + 6, corrY + 4);
      } else if (width > 360) {
        // Compact 80px wide-strip readout: subtle L/R peak wings & compact phase correlation badge
        let peakL = 0;
        let peakR = 0;
        for (let i = 0; i < count; i += 4) {
          peakL = Math.max(peakL, Math.abs(waveL[i]));
          peakR = Math.max(peakR, Math.abs(waveR[i]));
        }
        const barW = Math.min(110, (width - radiusX * 2) * 0.32);
        const barH = 4;
        const leftBarX = 16;
        const rightBarX = width - 16 - barW;
        const barY = cy - 2;

        ctx.font = '500 8px "JetBrains Mono", monospace';
        ctx.fillStyle = labelColor;
        ctx.textAlign = 'left';
        ctx.fillText('L CH', leftBarX, barY - 6);
        ctx.textAlign = 'right';
        ctx.fillText('R CH', width - 16, barY - 6);

        ctx.fillStyle = light ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.08)';
        ctx.fillRect(leftBarX, barY, barW, barH);
        ctx.fillRect(rightBarX, barY, barW, barH);

        ctx.fillStyle = `rgba(${beamR}, ${beamG}, ${beamB}, 0.85)`;
        ctx.fillRect(leftBarX, barY, Math.min(1, peakL * 1.4) * barW, barH);
        const rLen = Math.min(1, peakR * 1.4) * barW;
        ctx.fillRect(width - 16 - rLen, barY, rLen, barH);

        ctx.textAlign = 'left';
        ctx.fillText(`PHASE ${frame.correlation >= 0 ? '+' : ''}${frame.correlation.toFixed(2)}`, leftBarX, barY + 15);
        ctx.textAlign = 'right';
        ctx.fillText('M/S XY', width - 16, barY + 15);
      }

      // Draw accumulated CRT phosphor trace
      ctx.drawImage(trailCanvas, 0, 0, width, height);

      animId = window.requestAnimationFrame(draw);
    };

    animId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(animId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-label="CRT Stereo Vectorscope audio visualizer"
      className="h-full w-full block"
    />
  );
}
