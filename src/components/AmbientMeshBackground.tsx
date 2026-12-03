import { useEffect, useRef } from 'react';
import type { ColorPalette } from '../types/media';

interface AmbientMeshBackgroundProps {
  coverUrl: string;
  palette: ColorPalette;
}

interface LayerSpec {
  orbitX: number;
  orbitY: number;
  speedX: number;
  speedY: number;
  rotSpeed: number;
  scale: number;
  alpha: number;
}

const LAYERS: LayerSpec[] = [
  { orbitX: 0.16, orbitY: 0.12, speedX: 0.11, speedY: 0.08, rotSpeed: 0.03, scale: 0.92, alpha: 0.48 },
  { orbitX: 0.18, orbitY: 0.16, speedX: -0.09, speedY: 0.12, rotSpeed: -0.025, scale: 1.05, alpha: 0.42 },
  { orbitX: 0.14, orbitY: 0.18, speedX: 0.07, speedY: -0.1, rotSpeed: 0.02, scale: 0.85, alpha: 0.38 },
  { orbitX: 0.2, orbitY: 0.14, speedX: -0.06, speedY: -0.07, rotSpeed: -0.018, scale: 1.15, alpha: 0.32 },
];

export function AmbientMeshBackground({ coverUrl, palette }: AmbientMeshBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const currentImgRef = useRef<HTMLImageElement | null>(null);
  const prevImgRef = useRef<HTMLImageElement | null>(null);
  const currentPaletteRef = useRef<ColorPalette>(palette);
  const prevPaletteRef = useRef<ColorPalette>(palette);
  const transitionStartRef = useRef<number>(0);

  useEffect(() => {
    prevPaletteRef.current = currentPaletteRef.current;
    currentPaletteRef.current = palette;
    prevImgRef.current = currentImgRef.current;
    transitionStartRef.current = performance.now();

    if (!coverUrl) {
      currentImgRef.current = null;
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) {
        currentImgRef.current = img;
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        currentImgRef.current = null;
      }
    };
    img.src = coverUrl;

    return () => {
      cancelled = true;
    };
  }, [coverUrl, palette]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    // iOS/WebKit ignores ctx.filter, which left the artwork sharp. Detect it and fall back to a tiny, upscaled copy (inherently blurred).
    const supportsCanvasFilter = 'filter' in ctx && (ctx.filter = 'blur(1px)', ctx.filter === 'blur(1px)');
    ctx.filter = 'none';
    const softCache = new WeakMap<HTMLImageElement, HTMLCanvasElement>();
    const getSoftSource = (img: HTMLImageElement): HTMLCanvasElement => {
      let soft = softCache.get(img);
      if (!soft) {
        soft = document.createElement('canvas');
        soft.width = 16;
        soft.height = 16;
        const sctx = soft.getContext('2d');
        if (sctx) {
          sctx.imageSmoothingQuality = 'high';
          sctx.drawImage(img, 0, 0, 16, 16);
        }
        softCache.set(img, soft);
      }
      return soft;
    };
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const drawArtworkOrOrbs = (
      img: HTMLImageElement | null,
      pal: ColorPalette,
      w: number,
      h: number,
      t: number,
      masterAlpha: number
    ) => {
      if (masterAlpha <= 0.01) return;
      const baseSize = Math.max(w, h) * 0.72;

      ctx.save();
      if (supportsCanvasFilter) ctx.filter = 'blur(88px) saturate(1.45)';
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      LAYERS.forEach((layer, idx) => {
        const cx = w * 0.5 + Math.sin(t * layer.speedX + idx * 1.7) * (w * layer.orbitX);
        const cy = h * 0.48 + Math.cos(t * layer.speedY + idx * 2.1) * (h * layer.orbitY);
        const angle = t * layer.rotSpeed + idx * 0.9;
        const size = baseSize * layer.scale;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.globalAlpha = layer.alpha * masterAlpha;

        if (img && img.complete && img.naturalWidth > 0) {
          const source = supportsCanvasFilter ? img : getSoftSource(img);
          ctx.drawImage(source, -size / 2, -size / 2, size, size);
        } else {
          const colors = [pal.primary, pal.secondary, pal.tertiary, pal.primary];
          const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.55);
          grad.addColorStop(0, colors[idx % colors.length]);
          grad.addColorStop(1, 'rgba(7, 7, 9, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, size * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      });

      ctx.restore();
    };

    const render = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));

      // Render at lower internal resolution for crisp 60fps blur performance
      const targetW = Math.max(320, Math.floor(width * 0.5 * dpr));
      const targetH = Math.max(240, Math.floor(height * 0.5 * dpr));

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#070709';
      ctx.fillRect(0, 0, targetW, targetH);

      const elapsedSec = prefersReducedMotion ? 0 : now / 1000;
      const crossfadeProgress = Math.min(1, (now - transitionStartRef.current) / 1200);

      if (crossfadeProgress < 1) {
        drawArtworkOrOrbs(
          prevImgRef.current,
          prevPaletteRef.current,
          targetW,
          targetH,
          elapsedSec,
          1 - crossfadeProgress
        );
      }
      drawArtworkOrOrbs(
        currentImgRef.current,
        currentPaletteRef.current,
        targetW,
        targetH,
        elapsedSec,
        crossfadeProgress
      );

      animId = window.requestAnimationFrame(render);
    };

    animId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(animId);
  }, []);

  return (
    <div
      aria-hidden="true"
      className="lyssn-ambient-shell pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#070709]"
    >
      <canvas ref={canvasRef} className="lyssn-ambient-canvas h-full w-full block" />

      {/* Darkened radial vignette so white typography remains razor-sharp */}
      <div
        className="lyssn-ambient-vignette absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(7, 7, 9, 0.28) 0%, rgba(7, 7, 9, 0.72) 56%, rgba(7, 7, 9, 0.96) 100%)',
        }}
      />
    </div>
  );
}
