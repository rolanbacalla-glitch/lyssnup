import { memo, useEffect, useRef, useState } from 'react';
import type { AudioSettings, ColorPalette } from '../types/media';
import { AmbientWebGLRenderer } from '../utils/ambientWebGLRenderer';
import { loadArtworkAsset } from '../utils/colorExtractor';

interface AmbientMeshBackgroundProps {
  coverUrl: string;
  palette: ColorPalette;
  theme?: AudioSettings['theme'];
  isPlaying?: boolean;
  /** Perceived average luminance (0..1) of the active cover artwork */
  luminance?: number;
  /** 'global' = fixed full-viewport shell behind the app; 'mobile-sheet' = embedded inside MobileNowPlayingView */
  variant?: 'global' | 'mobile-sheet';
  /** Suspends the render loop (e.g. when the global backdrop is fully occluded by the mobile fullscreen sheet) */
  suspended?: boolean;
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
  { orbitX: 0.16, orbitY: 0.12, speedX: 0.11, speedY: 0.08, rotSpeed: 0.03, scale: 0.94, alpha: 0.56 },
  { orbitX: 0.18, orbitY: 0.16, speedX: -0.09, speedY: 0.12, rotSpeed: -0.025, scale: 1.08, alpha: 0.48 },
  { orbitX: 0.14, orbitY: 0.18, speedX: 0.07, speedY: -0.1, rotSpeed: 0.02, scale: 0.88, alpha: 0.42 },
  { orbitX: 0.2, orbitY: 0.14, speedX: -0.06, speedY: -0.07, rotSpeed: -0.018, scale: 1.18, alpha: 0.34 },
];

const SPRITE_SIZE = 192;
const CROSSFADE_DURATION_MS = 920;
const DRIFT_FRAME_INTERVAL_MS = 1000 / 20; // Smooth 20fps ambient drift saves ~67% GPU fill-rate behind glass blur
const CROSSFADE_FRAME_INTERVAL_MS = 1000 / 60; // Full 60fps during track transitions

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function getThemeBaseColor(theme?: AudioSettings['theme']): string {
  switch (theme) {
    case 'silver-hifi':
      return '#d6d9df';
    case 'studio-waveform':
      return '#111111';
    case 'glassmorphism':
      return '#070910';
    case 'ambient-dark':
      return '#0a0a0c';
    case 'iridescent-glass':
      return '#0b0b10';
    default:
      return '#070709';
  }
}

/**
 * Bakes a soft, radially feathered blurred sprite onto an offscreen 2D canvas.
 * Works even for non-CORS tainted radio favicons (never invokes getImageData).
 */
function bakeFeatheredSprite(
  img: HTMLImageElement | null,
  pal: ColorPalette
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const off = document.createElement('canvas');
  off.width = SPRITE_SIZE;
  off.height = SPRITE_SIZE;
  const ctx = off.getContext('2d');
  if (!ctx) return null;

  if (img && img.complete && img.naturalWidth > 0) {
    const supportsFilter =
      'filter' in ctx && ((ctx.filter = 'blur(1px)'), ctx.filter === 'blur(1px)');
    ctx.filter = 'none';

    // Pre-downsample for consistent optical softening on all engines (including WebKit/iOS)
    const tiny = document.createElement('canvas');
    tiny.width = 24;
    tiny.height = 24;
    const tctx = tiny.getContext('2d');
    if (tctx) {
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(img, 0, 0, 24, 24);
    }

    ctx.save();
    if (supportsFilter) {
      ctx.filter = 'blur(22px) saturate(1.42)';
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const pad = 26;
    ctx.drawImage(
      supportsFilter ? img : tiny,
      pad,
      pad,
      SPRITE_SIZE - pad * 2,
      SPRITE_SIZE - pad * 2
    );
    ctx.restore();

    // Radial alpha feather mask eliminates rectangular box edges when rotating sprites
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createRadialGradient(
      SPRITE_SIZE * 0.5,
      SPRITE_SIZE * 0.5,
      SPRITE_SIZE * 0.14,
      SPRITE_SIZE * 0.5,
      SPRITE_SIZE * 0.5,
      SPRITE_SIZE * 0.49
    );
    mask.addColorStop(0, 'rgba(0, 0, 0, 1)');
    mask.addColorStop(0.65, 'rgba(0, 0, 0, 0.72)');
    mask.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    ctx.restore();
    return off;
  }

  const grad = ctx.createRadialGradient(
    SPRITE_SIZE * 0.5,
    SPRITE_SIZE * 0.5,
    0,
    SPRITE_SIZE * 0.5,
    SPRITE_SIZE * 0.5,
    SPRITE_SIZE * 0.48
  );
  grad.addColorStop(0, pal.primary);
  grad.addColorStop(0.5, pal.secondary);
  grad.addColorStop(0.82, pal.tertiary);
  grad.addColorStop(1, 'rgba(7, 7, 9, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  return off;
}

export const AmbientMeshBackground = memo(function AmbientMeshBackground({
  coverUrl,
  palette,
  theme = 'default',
  isPlaying = true,
  luminance = 0.32,
  variant = 'global',
  suspended = false,
}: AmbientMeshBackgroundProps) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);

  const webglRendererRef = useRef<AmbientWebGLRenderer | null>(null);
  const [activeEngine, setActiveEngine] = useState<'webgl' | '2d'>('webgl');
  const activeEngineRef = useRef<'webgl' | '2d'>('webgl');

  // 2D fallback sprite refs
  const currentSpriteRef = useRef<HTMLCanvasElement | null>(null);
  const prevSpriteRef = useRef<HTMLCanvasElement | null>(null);

  // Shared animation/lifecycle refs (avoiding React re-renders inside rAF)
  const transitionStartRef = useRef<number>(0);
  const isCrossfadingRef = useRef<boolean>(false);
  const hasInitializedArtworkRef = useRef<boolean>(false);
  const lastLoadedUrlRef = useRef<string | null>(null);
  const paletteRef = useRef<ColorPalette>(palette);
  const themeRef = useRef<AudioSettings['theme']>(theme);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const suspendedRef = useRef<boolean>(suspended);
  const prefersReducedMotionRef = useRef<boolean>(false);
  const viewportSizeRef = useRef<{ width: number; height: number }>({ width: 320, height: 180 });
  const phaseSecRef = useRef<number>(0);
  const lastTickRef = useRef<number>(0);
  const wakeRenderLoopRef = useRef<(() => void) | null>(null);

  paletteRef.current = palette;
  themeRef.current = theme;
  isPlayingRef.current = isPlaying;
  suspendedRef.current = suspended;

  const setEngineSafe = (next: 'webgl' | '2d') => {
    if (activeEngineRef.current !== next) {
      activeEngineRef.current = next;
      setActiveEngine(next);
    }
  };

  // 1. Initialize WebGL renderer & ResizeObserver + adaptive rAF render loop
  useEffect(() => {
    const shell = shellRef.current;
    const glCanvas = webglCanvasRef.current;
    const c2dCanvas = canvas2dRef.current;
    if (!shell || !glCanvas || !c2dCanvas) return;

    const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    prefersReducedMotionRef.current = mqReduced.matches;
    const handleReducedChange = (e: MediaQueryListEvent) => {
      prefersReducedMotionRef.current = e.matches;
      wakeRenderLoopRef.current?.();
    };
    mqReduced.addEventListener('change', handleReducedChange);

    // Initialize WebGL renderer (falls back cleanly to 2D canvas if unsupported)
    const renderer = AmbientWebGLRenderer.create(glCanvas);
    if (renderer) {
      webglRendererRef.current = renderer;
      renderer.transitionToPalette(paletteRef.current);
      setEngineSafe('webgl');
    } else {
      currentSpriteRef.current = bakeFeatheredSprite(null, paletteRef.current);
      setEngineSafe('2d');
    }

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      currentSpriteRef.current = bakeFeatheredSprite(null, paletteRef.current);
      setEngineSafe('2d');
      wakeRenderLoopRef.current?.();
    };
    glCanvas.addEventListener('webglcontextlost', handleContextLost);

    const updateSize = (w: number, h: number) => {
      const targetW = Math.min(340, Math.max(180, Math.round(w * 0.26)));
      const targetH = Math.min(220, Math.max(120, Math.round(h * 0.26)));
      if (
        viewportSizeRef.current.width !== targetW ||
        viewportSizeRef.current.height !== targetH
      ) {
        viewportSizeRef.current = { width: targetW, height: targetH };
        wakeRenderLoopRef.current?.();
      }
    };

    const initialRect = shell.getBoundingClientRect();
    if (initialRect.width > 0 && initialRect.height > 0) {
      updateSize(initialRect.width, initialRect.height);
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            updateSize(width, height);
          }
        }
      });
      resizeObserver.observe(shell);
    }

    const ctx2d = c2dCanvas.getContext('2d', { alpha: false });
    let animId = 0;
    let lastDrawNow = 0;

    const draw2DSpriteLayers = (
      ctx: CanvasRenderingContext2D,
      sprite: HTMLCanvasElement | null,
      w: number,
      h: number,
      t: number,
      masterAlpha: number
    ) => {
      if (!sprite || masterAlpha <= 0.01) return;
      const baseSize = Math.max(w, h) * 0.88;
      for (let idx = 0; idx < LAYERS.length; idx++) {
        const layer = LAYERS[idx];
        const cx = w * 0.5 + Math.sin(t * layer.speedX + idx * 1.7) * (w * layer.orbitX);
        const cy = h * 0.48 + Math.cos(t * layer.speedY + idx * 2.1) * (h * layer.orbitY);
        const angle = t * layer.rotSpeed + idx * 0.9;
        const size = baseSize * layer.scale;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.globalAlpha = layer.alpha * masterAlpha;
        ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
        ctx.restore();
      }
    };

    const drawFrame = (now: number, force = false) => {
      const rawMix = isCrossfadingRef.current
        ? Math.min(1, (now - transitionStartRef.current) / CROSSFADE_DURATION_MS)
        : 1;
      if (rawMix >= 1) {
        isCrossfadingRef.current = false;
      }

      const interval = isCrossfadingRef.current
        ? CROSSFADE_FRAME_INTERVAL_MS
        : DRIFT_FRAME_INTERVAL_MS;

      if (!force && lastDrawNow && now - lastDrawNow < interval) {
        return;
      }

      const dtSec = lastTickRef.current ? Math.min(0.2, (now - lastTickRef.current) / 1000) : 0;
      lastTickRef.current = now;
      lastDrawNow = now;

      if (!prefersReducedMotionRef.current && (isPlayingRef.current || isCrossfadingRef.current)) {
        phaseSecRef.current += dtSec;
      }

      const { width: targetW, height: targetH } = viewportSizeRef.current;
      const baseColor = getThemeBaseColor(themeRef.current);
      const isLightTheme = themeRef.current === 'silver-hifi';

      if (activeEngineRef.current === 'webgl' && webglRendererRef.current && !webglRendererRef.current.isContextLost()) {
        if (glCanvas.width !== targetW || glCanvas.height !== targetH) {
          glCanvas.width = targetW;
          glCanvas.height = targetH;
        }
        webglRendererRef.current.render({
          width: targetW,
          height: targetH,
          timeSec: prefersReducedMotionRef.current ? 0 : phaseSecRef.current,
          mix: rawMix,
          baseColorHex: baseColor,
          isLightTheme,
        });
      } else if (ctx2d) {
        if (c2dCanvas.width !== targetW || c2dCanvas.height !== targetH) {
          c2dCanvas.width = targetW;
          c2dCanvas.height = targetH;
        }
        ctx2d.setTransform(1, 0, 0, 1, 0, 0);
        ctx2d.globalAlpha = 1;
        ctx2d.fillStyle = baseColor;
        ctx2d.fillRect(0, 0, targetW, targetH);

        const elapsedSec = prefersReducedMotionRef.current ? 0 : phaseSecRef.current;
        const eased = smoothstep(rawMix);

        if (eased < 1 && prevSpriteRef.current) {
          draw2DSpriteLayers(ctx2d, prevSpriteRef.current, targetW, targetH, elapsedSec, 1 - eased);
        }
        draw2DSpriteLayers(ctx2d, currentSpriteRef.current, targetW, targetH, elapsedSec, eased);
      }
    };

    const shouldKeepRunning = () => {
      if (document.hidden || suspendedRef.current) return false;
      if (isCrossfadingRef.current) return true;
      if (prefersReducedMotionRef.current) return false;
      return isPlayingRef.current;
    };

    const loop = (now: number) => {
      animId = 0;
      if (document.hidden || suspendedRef.current) return;
      drawFrame(now, false);
      if (shouldKeepRunning()) {
        animId = window.requestAnimationFrame(loop);
      }
    };

    const wake = () => {
      if (document.hidden || suspendedRef.current) {
        if (animId) {
          window.cancelAnimationFrame(animId);
          animId = 0;
        }
        return;
      }
      lastTickRef.current = performance.now();
      drawFrame(lastTickRef.current, true);
      if (shouldKeepRunning() && !animId) {
        animId = window.requestAnimationFrame(loop);
      }
    };

    wakeRenderLoopRef.current = wake;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (animId) {
          window.cancelAnimationFrame(animId);
          animId = 0;
        }
      } else {
        wake();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    wake();

    return () => {
      wakeRenderLoopRef.current = null;
      if (animId) window.cancelAnimationFrame(animId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      mqReduced.removeEventListener('change', handleReducedChange);
      glCanvas.removeEventListener('webglcontextlost', handleContextLost);
      resizeObserver?.disconnect();
      webglRendererRef.current?.dispose();
      webglRendererRef.current = null;
    };
  }, []);

  // 2. Wake / pause render loop when playback state, theme, or occlusion changes
  useEffect(() => {
    wakeRenderLoopRef.current?.();
  }, [isPlaying, theme, suspended, activeEngine]);

  // 3. Load artwork once via shared decoded cache and trigger ONE clean crossfade per coverUrl
  useEffect(() => {
    const cleanUrl = (coverUrl || '').trim();
    if (hasInitializedArtworkRef.current && lastLoadedUrlRef.current === cleanUrl) {
      return;
    }

    let cancelled = false;

    const commitPaletteOnly = () => {
      const renderer = webglRendererRef.current;
      if (renderer && !renderer.isContextLost()) {
        renderer.transitionToPalette(paletteRef.current);
        setEngineSafe('webgl');
      } else {
        prevSpriteRef.current = currentSpriteRef.current;
        currentSpriteRef.current = bakeFeatheredSprite(null, paletteRef.current);
        setEngineSafe('2d');
      }
      transitionStartRef.current = performance.now();
      isCrossfadingRef.current = hasInitializedArtworkRef.current;
      hasInitializedArtworkRef.current = true;
      lastLoadedUrlRef.current = cleanUrl;
      wakeRenderLoopRef.current?.();
    };

    if (!cleanUrl) {
      commitPaletteOnly();
      return;
    }

    void loadArtworkAsset(cleanUrl).then((asset) => {
      if (cancelled) return;

      if (!asset) {
        commitPaletteOnly();
        return;
      }

      const renderer = webglRendererRef.current;
      if (asset.corsAccessible && renderer && !renderer.isContextLost()) {
        const uploaded = renderer.transitionToImage(asset.image, paletteRef.current);
        if (uploaded) {
          setEngineSafe('webgl');
          transitionStartRef.current = performance.now();
          isCrossfadingRef.current = hasInitializedArtworkRef.current;
          hasInitializedArtworkRef.current = true;
          lastLoadedUrlRef.current = cleanUrl;
          wakeRenderLoopRef.current?.();
          return;
        }
      }

      // Non-CORS artwork (e.g. external radio favicons) or non-WebGL browser:
      // seamlessly render real blurred artwork via the hardened 2D feathered sprite engine.
      prevSpriteRef.current = currentSpriteRef.current;
      currentSpriteRef.current = bakeFeatheredSprite(asset.image, paletteRef.current);
      setEngineSafe('2d');
      transitionStartRef.current = performance.now();
      isCrossfadingRef.current = hasInitializedArtworkRef.current;
      hasInitializedArtworkRef.current = true;
      lastLoadedUrlRef.current = cleanUrl;
      wakeRenderLoopRef.current?.();
    });

    return () => {
      cancelled = true;
    };
  }, [coverUrl]);

  // If coverUrl is empty (idle state), reflect palette updates smoothly
  useEffect(() => {
    if (coverUrl?.trim()) return;
    const renderer = webglRendererRef.current;
    if (renderer && !renderer.isContextLost()) {
      renderer.transitionToPalette(palette);
    } else {
      prevSpriteRef.current = currentSpriteRef.current;
      currentSpriteRef.current = bakeFeatheredSprite(null, palette);
    }
    transitionStartRef.current = performance.now();
    isCrossfadingRef.current = true;
    wakeRenderLoopRef.current?.();
  }, [coverUrl, palette]);

  // Luminance-aware adaptive contrast boost: darkens scrim gently on bright/white covers
  // so white Now Playing typography always maintains crisp WCAG AA readability.
  const isLightTheme = theme === 'silver-hifi';
  const brightCoverExtraScrim =
    !isLightTheme && luminance > 0.5
      ? Math.min(0.28, (luminance - 0.5) * 0.62)
      : 0;

  const shellClassName =
    variant === 'mobile-sheet'
      ? 'lyssn-ambient-shell pointer-events-none absolute inset-0 z-0 overflow-hidden'
      : 'lyssn-ambient-shell pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#070709]';

  return (
    <div ref={shellRef} aria-hidden="true" className={shellClassName}>
      <canvas
        ref={webglCanvasRef}
        className={`lyssn-ambient-canvas absolute inset-0 h-full w-full block transition-opacity duration-500 ${
          activeEngine === 'webgl' ? '' : 'lyssn-ambient-canvas-inactive'
        }`}
      />
      <canvas
        ref={canvas2dRef}
        className={`lyssn-ambient-canvas absolute inset-0 h-full w-full block transition-opacity duration-500 ${
          activeEngine === '2d' ? '' : 'lyssn-ambient-canvas-inactive'
        }`}
      />

      {variant === 'global' && (
        <div
          className="lyssn-ambient-vignette absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 42%, rgba(7, 7, 9, 0.28) 0%, rgba(7, 7, 9, 0.72) 56%, rgba(7, 7, 9, 0.96) 100%)',
          }}
        />
      )}

      {brightCoverExtraScrim > 0.005 && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-700"
          style={{
            backgroundColor: '#070709',
            opacity: brightCoverExtraScrim,
          }}
        />
      )}
    </div>
  );
});
