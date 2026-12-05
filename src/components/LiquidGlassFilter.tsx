import { useEffect, useState } from 'react';

interface LiquidGlassFilterProps {
  enabled: boolean;
}

let cachedLensMapDataUrl: string | null = null;

/**
 * Generates an optically smooth rounded-bevel R/G displacement map.
 * Center remains neutral (R=128, G=128) so interior text/controls stay razor sharp,
 * while the outer ~14% perimeter bends light smoothly like sculpted curved glass.
 */
function getSmoothLensMapDataUrl(): string {
  if (cachedLensMapDataUrl) return cachedLensMapDataUrl;
  if (typeof document === 'undefined') return '';

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const bevelBand = 0.16; // Outer 16% rim curves inward optically

  for (let y = 0; y < size; y++) {
    const ny = (y + 0.5) / size; // 0..1
    const dyEdge = Math.min(ny, 1 - ny);
    const signY = ny < 0.5 ? -1 : 1;

    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size; // 0..1
      const dxEdge = Math.min(nx, 1 - nx);
      const signX = nx < 0.5 ? -1 : 1;

      // Smoothstep falloff from edge inward -> 0 displacement inside core
      let rx = 0;
      if (dxEdge < bevelBand) {
        const t = 1 - dxEdge / bevelBand; // 0 at inner start, 1 at outer rim
        // Smooth convex lens derivative curve (peaks near rim, eases cleanly)
        const s = t * t * (3 - 2 * t);
        rx = signX * s * 0.92;
      }

      let ry = 0;
      if (dyEdge < bevelBand) {
        const t = 1 - dyEdge / bevelBand;
        const s = t * t * (3 - 2 * t);
        ry = signY * s * 0.92;
      }

      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(128 + rx * 127)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + ry * 127)));
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  try {
    cachedLensMapDataUrl = canvas.toDataURL('image/png');
  } catch {
    cachedLensMapDataUrl = '';
  }
  return cachedLensMapDataUrl;
}

function detectBackdropUrlSupport(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  // Chromium desktop & Android support SVG filter chaining in backdrop-filter.
  // WebKit/iOS (including CriOS/FxiOS/EdgiOS) and Firefox ignore or fail url() backdrop filters.
  const isWebKitOrIOS =
    (/Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR/.test(ua)) ||
    /CriOS|FxiOS|EdgiOS|iPhone|iPad|iPod/.test(ua);
  const isFirefox = /Firefox|FxiOS/.test(ua);
  if (isWebKitOrIOS || isFirefox) return false;

  const isChromium = /Chrome|Chromium|Edg|OPR/.test(ua);
  if (!isChromium) return false;

  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
    return (
      CSS.supports('backdrop-filter', 'url(#verlune-liquid-lens-capsule) blur(8px)') ||
      CSS.supports('backdrop-filter', 'blur(8px)')
    );
  }
  return true;
}

export function LiquidGlassFilter({ enabled }: LiquidGlassFilterProps) {
  const [lensMapUrl, setLensMapUrl] = useState<string>('');
  const [supportsRefraction, setSupportsRefraction] = useState<boolean>(false);

  useEffect(() => {
    if (!enabled) {
      document.documentElement.classList.remove('verlune-liquid-refraction');
      return;
    }

    const reducedTransparencyQuery = window.matchMedia('(prefers-reduced-transparency: reduce)');
    const syncRefractionClass = () => {
      const supported = detectBackdropUrlSupport() && !reducedTransparencyQuery.matches;
      setSupportsRefraction(supported);
      if (supported) {
        setLensMapUrl(getSmoothLensMapDataUrl());
        document.documentElement.classList.add('verlune-liquid-refraction');
      } else {
        document.documentElement.classList.remove('verlune-liquid-refraction');
      }
    };

    syncRefractionClass();
    reducedTransparencyQuery.addEventListener?.('change', syncRefractionClass);

    return () => {
      reducedTransparencyQuery.removeEventListener?.('change', syncRefractionClass);
      document.documentElement.classList.remove('verlune-liquid-refraction');
    };
  }, [enabled]);

  // Subtle Apple-inspired pointer-reactive specular highlight coordinates
  useEffect(() => {
    if (!enabled) return;

    const root = document.documentElement;
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const coarsePointerQuery = window.matchMedia('(pointer: coarse)');

    if (reducedMotionQuery.matches || coarsePointerQuery.matches) {
      root.style.setProperty('--lg-spot-x', '22%');
      root.style.setProperty('--lg-spot-y', '0%');
      return;
    }

    let rafId = 0;
    let nextX = 24;
    let nextY = 8;

    const handlePointerMove = (e: PointerEvent) => {
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      // Map pointer smoothly into upper specular light band so highlights remain refined
      nextX = Math.round(14 + (e.clientX / vw) * 72);
      nextY = Math.round(-6 + (e.clientY / vh) * 34);
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        root.style.setProperty('--lg-spot-x', `${nextX}%`);
        root.style.setProperty('--lg-spot-y', `${nextY}%`);
      });
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      if (rafId) window.cancelAnimationFrame(rafId);
      root.style.removeProperty('--lg-spot-x');
      root.style.removeProperty('--lg-spot-y');
    };
  }, [enabled]);

  if (!enabled || !supportsRefraction || !lensMapUrl) {
    return null;
  }

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      className="pointer-events-none fixed left-0 top-0 h-0 w-0 overflow-hidden opacity-0"
    >
      <defs>
        <filter
          id="verlune-liquid-lens-capsule"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={lensMapUrl}
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="lensMap"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            scale="13"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>

        <filter
          id="verlune-liquid-lens-chrome"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={lensMapUrl}
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="lensMap"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            scale="7"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}
