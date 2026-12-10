import { memo, useEffect, useRef, useState } from 'react';
import type { AudioSettings, ColorPalette } from '../types/media';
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
  /** Kept for caller compatibility; static backdrop uses zero idle GPU/CPU when occluded */
  suspended?: boolean;
}

const MAX_BACKDROP_SIDE = 320;
const MIN_BACKDROP_SIDE = 160;
const BLOOM_SIZE = 160;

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

function computeBackdropSize(containerW: number, containerH: number): { width: number; height: number } {
  if (containerW <= 0 || containerH <= 0) {
    return { width: 320, height: 200 };
  }
  const aspect = containerW / containerH;
  if (aspect >= 1) {
    const width = MAX_BACKDROP_SIDE;
    const height = Math.max(MIN_BACKDROP_SIDE, Math.min(MAX_BACKDROP_SIDE, Math.round(width / aspect)));
    return { width, height };
  }
  const height = MAX_BACKDROP_SIDE;
  const width = Math.max(MIN_BACKDROP_SIDE, Math.min(MAX_BACKDROP_SIDE, Math.round(height * aspect)));
  return { width, height };
}

function supportsCanvasFilter(ctx: CanvasRenderingContext2D): boolean {
  if (!('filter' in ctx)) return false;
  ctx.filter = 'blur(1px)';
  const supported = ctx.filter === 'blur(1px)';
  ctx.filter = 'none';
  return supported;
}

/**
 * Builds an offscreen radially feathered blurred bloom sprite from the source artwork.
 * Works safely even for non-CORS tainted radio favicons (never calls getImageData).
 */
function buildFeatheredBloom(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  useFilter: boolean
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const off = document.createElement('canvas');
  off.width = BLOOM_SIZE;
  off.height = BLOOM_SIZE;
  const ctx = off.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (useFilter) {
    ctx.filter = 'blur(18px) saturate(1.38)';
  }
  const pad = 18;
  ctx.drawImage(source, 0, 0, srcW, srcH, pad, pad, BLOOM_SIZE - pad * 2, BLOOM_SIZE - pad * 2);
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createRadialGradient(
    BLOOM_SIZE * 0.5,
    BLOOM_SIZE * 0.5,
    BLOOM_SIZE * 0.12,
    BLOOM_SIZE * 0.5,
    BLOOM_SIZE * 0.5,
    BLOOM_SIZE * 0.49
  );
  mask.addColorStop(0, 'rgba(0, 0, 0, 1)');
  mask.addColorStop(0.62, 'rgba(0, 0, 0, 0.72)');
  mask.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, BLOOM_SIZE, BLOOM_SIZE);
  ctx.restore();

  return off;
}

/**
 * Paints a single, static, richly blurred artwork backdrop onto a canvas.
 * Runs ONCE per track/theme change — zero continuous animation frames, so
 * glassmorphism backdrop-filter surfaces stay cached at full 60/120fps during navigation.
 */
function paintStaticBlurredBackdrop(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement | null,
  palette: ColorPalette,
  theme: AudioSettings['theme'],
  width: number,
  height: number
): void {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;

  const baseColor = getThemeBaseColor(theme);
  const isLightTheme = theme === 'silver-hifi';

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, width, height);

  if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const useFilter = supportsCanvasFilter(ctx);

    // Optical pre-downsample gives ultra-creamy blur on every engine (including Safari/WebKit)
    const midSize = 64;
    const midCanvas = document.createElement('canvas');
    midCanvas.width = midSize;
    midCanvas.height = midSize;
    const midCtx = midCanvas.getContext('2d');
    if (midCtx) {
      midCtx.imageSmoothingEnabled = true;
      midCtx.imageSmoothingQuality = 'high';
      midCtx.drawImage(img, 0, 0, midSize, midSize);
    }

    let blurSource: CanvasImageSource = midCanvas;
    let blurSourceSize = midSize;

    if (!useFilter) {
      // Fallback multi-step optical softening for engines without ctx.filter
      const softSize = 24;
      const softCanvas = document.createElement('canvas');
      softCanvas.width = softSize;
      softCanvas.height = softSize;
      const softCtx = softCanvas.getContext('2d');
      if (softCtx) {
        softCtx.imageSmoothingEnabled = true;
        softCtx.imageSmoothingQuality = 'high';
        softCtx.drawImage(midCanvas, 0, 0, softSize, softSize);
        blurSource = softCanvas;
        blurSourceSize = softSize;
      }
    }

    // 1. Oversized full-bleed blurred base (eliminates dark edge clamping)
    const overscan = 1.28;
    const coverDim = Math.max(width, height) * overscan;
    const drawX = (width - coverDim) * 0.5;
    const drawY = (height - coverDim) * 0.46;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (useFilter) {
      ctx.filter = 'blur(26px) saturate(1.36)';
    }
    ctx.globalAlpha = 0.96;
    ctx.drawImage(blurSource, 0, 0, blurSourceSize, blurSourceSize, drawX, drawY, coverDim, coverDim);
    ctx.restore();

    // 2. Subtle offset radial blooms for organic, borderless tonal depth
    const bloom = buildFeatheredBloom(blurSource, blurSourceSize, blurSourceSize, useFilter);
    if (bloom) {
      const bloomDiam = Math.max(width, height) * 0.95;

      ctx.save();
      ctx.globalCompositeOperation = isLightTheme ? 'source-over' : 'screen';
      ctx.globalAlpha = isLightTheme ? 0.22 : 0.24;
      ctx.translate(width * 0.24, height * 0.26);
      ctx.rotate(-0.22);
      ctx.drawImage(bloom, -bloomDiam * 0.5, -bloomDiam * 0.5, bloomDiam, bloomDiam);
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = isLightTheme ? 'source-over' : 'screen';
      ctx.globalAlpha = isLightTheme ? 0.18 : 0.20;
      ctx.translate(width * 0.78, height * 0.74);
      ctx.rotate(0.28);
      ctx.drawImage(bloom, -bloomDiam * 0.52, -bloomDiam * 0.52, bloomDiam * 1.04, bloomDiam * 1.04);
      ctx.restore();
    }

    if (isLightTheme) {
      ctx.save();
      ctx.fillStyle = 'rgba(232, 236, 242, 0.22)';
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
    return;
  }

  // Idle / fallback: smooth static 3-orb radial color mesh from the active palette
  const orbs = [
    { x: width * 0.28, y: height * 0.30, r: Math.max(width, height) * 0.72, color: palette.primary, alpha: 0.78 },
    { x: width * 0.76, y: height * 0.42, r: Math.max(width, height) * 0.68, color: palette.secondary, alpha: 0.68 },
    { x: width * 0.48, y: height * 0.82, r: Math.max(width, height) * 0.64, color: palette.tertiary, alpha: 0.62 },
  ];

  for (const orb of orbs) {
    ctx.save();
    ctx.globalAlpha = orb.alpha;
    const grad = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.r);
    grad.addColorStop(0, orb.color);
    grad.addColorStop(0.58, orb.color);
    grad.addColorStop(1, 'rgba(7, 7, 9, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

export const AmbientMeshBackground = memo(function AmbientMeshBackground({
  coverUrl,
  palette,
  theme = 'default',
  luminance = 0.32,
  variant = 'global',
}: AmbientMeshBackgroundProps) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const layer0Ref = useRef<HTMLCanvasElement | null>(null);
  const layer1Ref = useRef<HTMLCanvasElement | null>(null);

  const [activeLayer, setActiveLayer] = useState<0 | 1>(0);
  const activeLayerRef = useRef<0 | 1>(0);
  const hasPaintedRef = useRef<boolean>(false);
  const lastLoadedUrlRef = useRef<string | null>(null);
  const lastImageRef = useRef<HTMLImageElement | null>(null);
  const paletteRef = useRef<ColorPalette>(palette);
  const themeRef = useRef<AudioSettings['theme']>(theme);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 320, height: 200 });

  paletteRef.current = palette;
  themeRef.current = theme;

  const commitStaticBackdrop = (img: HTMLImageElement | null, crossfade: boolean) => {
    const c0 = layer0Ref.current;
    const c1 = layer1Ref.current;
    if (!c0 || !c1) return;

    const { width, height } = sizeRef.current;
    lastImageRef.current = img;

    if (!crossfade || !hasPaintedRef.current) {
      const target = activeLayerRef.current === 0 ? c0 : c1;
      paintStaticBlurredBackdrop(target, img, paletteRef.current, themeRef.current, width, height);
      hasPaintedRef.current = true;
      return;
    }

    const nextLayer: 0 | 1 = activeLayerRef.current === 0 ? 1 : 0;
    const target = nextLayer === 0 ? c0 : c1;
    paintStaticBlurredBackdrop(target, img, paletteRef.current, themeRef.current, width, height);
    activeLayerRef.current = nextLayer;
    setActiveLayer(nextLayer);
  };

  // 1. Track shell aspect bucket (only repaints on meaningful orientation/size changes)
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;

    const measure = () => {
      const rect = shell.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const next = computeBackdropSize(rect.width, rect.height);
      if (
        Math.abs(next.width - sizeRef.current.width) >= 16 ||
        Math.abs(next.height - sizeRef.current.height) >= 16
      ) {
        sizeRef.current = next;
        return true;
      }
      return false;
    };

    measure();
    if (!hasPaintedRef.current) {
      commitStaticBackdrop(lastImageRef.current, false);
    }

    let timer: number | null = null;
    let resizeObserver: ResizeObserver | null = null;

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (timer !== null) window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          timer = null;
          if (measure()) {
            commitStaticBackdrop(lastImageRef.current, false);
          }
        }, 180);
      });
      resizeObserver.observe(shell);
    }

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      resizeObserver?.disconnect();
    };
  }, []);

  // 2. Repaint active canvas immediately when theme changes (no crossfade flicker)
  useEffect(() => {
    if (!hasPaintedRef.current) return;
    commitStaticBackdrop(lastImageRef.current, false);
  }, [theme]);

  // 3. Load artwork once via shared decoded cache and trigger ONE smooth CSS opacity crossfade per coverUrl
  useEffect(() => {
    const cleanUrl = (coverUrl || '').trim();
    if (hasPaintedRef.current && lastLoadedUrlRef.current === cleanUrl) {
      return;
    }

    let cancelled = false;

    if (!cleanUrl) {
      const shouldCrossfade = hasPaintedRef.current && lastLoadedUrlRef.current !== null;
      lastLoadedUrlRef.current = cleanUrl;
      commitStaticBackdrop(null, shouldCrossfade);
      return;
    }

    void loadArtworkAsset(cleanUrl).then((asset) => {
      if (cancelled) return;
      const shouldCrossfade = hasPaintedRef.current && lastLoadedUrlRef.current !== null;
      lastLoadedUrlRef.current = cleanUrl;
      commitStaticBackdrop(asset ? asset.image : null, shouldCrossfade);
    });

    return () => {
      cancelled = true;
    };
  }, [coverUrl]);

  // 4. Reflect palette updates cleanly when no artwork URL is active
  useEffect(() => {
    if (coverUrl?.trim()) return;
    commitStaticBackdrop(null, hasPaintedRef.current);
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
      <div className="lyssn-ambient-canvas absolute inset-0 h-full w-full">
        <canvas
          ref={layer0Ref}
          className={`absolute inset-0 block h-full w-full transition-opacity duration-700 ease-out motion-reduce:transition-none ${
            activeLayer === 0 ? 'opacity-100' : 'opacity-0'
          }`}
        />
        <canvas
          ref={layer1Ref}
          className={`absolute inset-0 block h-full w-full transition-opacity duration-700 ease-out motion-reduce:transition-none ${
            activeLayer === 1 ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>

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
