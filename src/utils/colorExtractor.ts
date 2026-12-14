import type { ColorPalette } from '../types/media';

interface RGB {
  r: number;
  g: number;
  b: number;
  saturation: number;
  luminance: number;
}

export interface LoadedArtworkAsset {
  url: string;
  image: HTMLImageElement;
  corsAccessible: boolean;
}

export interface ArtworkVisualAnalysis {
  palette: ColorPalette;
  /** Perceived average luminance (0 = pure black, 1 = pure white) */
  luminance: number;
  corsAccessible: boolean;
}

const ARTWORK_CACHE_LIMIT = 12;
const artworkAssetCache = new Map<string, LoadedArtworkAsset>();
const inFlightArtworkLoads = new Map<string, Promise<LoadedArtworkAsset | null>>();
const visualAnalysisCache = new Map<string, ArtworkVisualAnalysis>();

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

function boostForDarkMesh(r: number, g: number, b: number): { r: number; g: number; b: number } {
  const max = Math.max(r, g, b);
  if (max < 45) {
    const scale = 75 / Math.max(1, max);
    return { r: r * scale, g: g * scale, b: b * scale };
  }
  return { r, g, b };
}

function colorDistanceSq(a: RGB, b: RGB): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return dr * dr + dg * dg + db * db;
}

function isSameOriginOrInline(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('/')) {
    return true;
  }
  try {
    if (typeof window !== 'undefined') {
      const parsed = new URL(url, window.location.href);
      return parsed.origin === window.location.origin;
    }
  } catch {
    return false;
  }
  return false;
}

function loadSingleImage(url: string, useAnonymousCors: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    if (useAnonymousCors) {
      img.crossOrigin = 'anonymous';
    }

    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    img.onload = () => {
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        finish(null);
        return;
      }
      if (typeof img.decode === 'function') {
        img
          .decode()
          .then(() => finish(img))
          .catch(() => finish(img));
      } else {
        finish(img);
      }
    };
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function setCachedAsset(url: string, asset: LoadedArtworkAsset): void {
  if (artworkAssetCache.has(url)) {
    artworkAssetCache.delete(url);
  }
  artworkAssetCache.set(url, asset);
  while (artworkAssetCache.size > ARTWORK_CACHE_LIMIT) {
    const oldestKey = artworkAssetCache.keys().next().value;
    if (oldestKey === undefined) break;
    artworkAssetCache.delete(oldestKey);
    visualAnalysisCache.delete(oldestKey);
  }
}

/**
 * Shared single-flight artwork loader with LRU cache and automatic non-CORS retry.
 * Tries `crossOrigin = "anonymous"` first so WebGL and palette extraction can sample pixels;
 * if the remote server lacks CORS headers (common for third-party radio favicons), retries
 * without `crossOrigin` so 2D canvas fallback can still display the real blurred artwork.
 */
export async function loadArtworkAsset(url: string): Promise<LoadedArtworkAsset | null> {
  const cleanUrl = url?.trim();
  if (!cleanUrl || typeof Image === 'undefined') return null;

  const cached = artworkAssetCache.get(cleanUrl);
  if (cached) {
    // Refresh LRU recency
    artworkAssetCache.delete(cleanUrl);
    artworkAssetCache.set(cleanUrl, cached);
    return cached;
  }

  const pending = inFlightArtworkLoads.get(cleanUrl);
  if (pending) return pending;

  const task = (async (): Promise<LoadedArtworkAsset | null> => {
    const inlineOrLocal = isSameOriginOrInline(cleanUrl);
    const corsImg = await loadSingleImage(cleanUrl, !inlineOrLocal);
    if (corsImg) {
      const asset: LoadedArtworkAsset = {
        url: cleanUrl,
        image: corsImg,
        corsAccessible: true,
      };
      setCachedAsset(cleanUrl, asset);
      return asset;
    }

    // Retry without crossOrigin for external URLs that reject CORS preflight/headers
    if (!inlineOrLocal) {
      const taintedImg = await loadSingleImage(cleanUrl, false);
      if (taintedImg) {
        const asset: LoadedArtworkAsset = {
          url: cleanUrl,
          image: taintedImg,
          corsAccessible: false,
        };
        setCachedAsset(cleanUrl, asset);
        return asset;
      }
    }

    return null;
  })();

  inFlightArtworkLoads.set(cleanUrl, task);
  try {
    return await task;
  } finally {
    if (inFlightArtworkLoads.get(cleanUrl) === task) {
      inFlightArtworkLoads.delete(cleanUrl);
    }
  }
}

/**
 * Extracts 3 distinct chromatic accents and overall perceived luminance from album artwork
 * using the shared decoded artwork cache.
 */
export async function extractArtworkVisuals(
  imageUrl: string,
  fallback: ColorPalette
): Promise<ArtworkVisualAnalysis> {
  const cleanUrl = imageUrl?.trim();
  if (!cleanUrl) {
    return { palette: fallback, luminance: 0.3, corsAccessible: false };
  }

  const cached = visualAnalysisCache.get(cleanUrl);
  if (cached) {
    return cached;
  }

  const asset = await loadArtworkAsset(cleanUrl);
  if (!asset || !asset.corsAccessible) {
    return {
      palette: fallback,
      luminance: 0.32,
      corsAccessible: Boolean(asset?.corsAccessible),
    };
  }

  try {
    const canvas = document.createElement('canvas');
    const size = 48;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return { palette: fallback, luminance: 0.32, corsAccessible: true };
    }

    ctx.drawImage(asset.image, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    const buckets = new Map<string, RGB & { count: number }>();
    let totalLum = 0;
    let totalOpaque = 0;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < 128) continue;

      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      totalLum += lum;
      totalOpaque += 1;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;

      // Skip near-black obsidian pixels and blown-out pure white for chromatic buckets
      if (lum < 0.08 || lum > 0.92) continue;

      const qr = Math.floor(r / 32) * 32;
      const qg = Math.floor(g / 32) * 32;
      const qb = Math.floor(b / 32) * 32;
      const key = `${qr},${qg},${qb}`;

      const existing = buckets.get(key);
      if (existing) {
        existing.r = (existing.r * existing.count + r) / (existing.count + 1);
        existing.g = (existing.g * existing.count + g) / (existing.count + 1);
        existing.b = (existing.b * existing.count + b) / (existing.count + 1);
        existing.count += 1;
      } else {
        buckets.set(key, { r, g, b, saturation: sat, luminance: lum, count: 1 });
      }
    }

    const avgLuminance = totalOpaque > 0 ? totalLum / totalOpaque : 0.32;
    const ranked = [...buckets.values()].sort(
      (a, b) => b.count * (0.5 + b.saturation * 2.2) - a.count * (0.5 + a.saturation * 2.2)
    );

    if (ranked.length === 0) {
      const res: ArtworkVisualAnalysis = {
        palette: fallback,
        luminance: avgLuminance,
        corsAccessible: true,
      };
      visualAnalysisCache.set(cleanUrl, res);
      return res;
    }

    // Pick 3 chromatically distinct accents so the ambient mesh has rich depth
    const primaryRaw = ranked[0];
    const secondaryRaw =
      ranked.find((c, idx) => idx > 0 && colorDistanceSq(c, primaryRaw) > 2600) ??
      ranked[Math.min(1, ranked.length - 1)];
    const tertiaryRaw =
      ranked.find(
        (c, idx) =>
          idx > 0 &&
          c !== secondaryRaw &&
          colorDistanceSq(c, primaryRaw) > 2200 &&
          colorDistanceSq(c, secondaryRaw) > 2200
      ) ?? ranked[Math.min(2, ranked.length - 1)];

    const c1 = boostForDarkMesh(primaryRaw.r, primaryRaw.g, primaryRaw.b);
    const c2 = boostForDarkMesh(secondaryRaw.r, secondaryRaw.g, secondaryRaw.b);
    const c3 = boostForDarkMesh(tertiaryRaw.r, tertiaryRaw.g, tertiaryRaw.b);

    const analysis: ArtworkVisualAnalysis = {
      palette: {
        primary: rgbToHex(c1.r, c1.g, c1.b),
        secondary: rgbToHex(c2.r, c2.g, c2.b),
        tertiary: rgbToHex(c3.r, c3.g, c3.b),
        glow: `rgba(${Math.round(c1.r)}, ${Math.round(c1.g)}, ${Math.round(c1.b)}, 0.45)`,
      },
      luminance: avgLuminance,
      corsAccessible: true,
    };
    visualAnalysisCache.set(cleanUrl, analysis);
    return analysis;
  } catch {
    return { palette: fallback, luminance: 0.32, corsAccessible: false };
  }
}

/**
 * Extracts 3-4 dominant chromatic accents from album artwork using offscreen Canvas sampling.
 */
export async function extractPaletteFromImage(
  imageUrl: string,
  fallback: ColorPalette
): Promise<ColorPalette> {
  const analysis = await extractArtworkVisuals(imageUrl, fallback);
  return analysis.palette;
}
