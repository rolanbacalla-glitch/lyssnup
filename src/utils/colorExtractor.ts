import type { ColorPalette } from '../types/media';

interface RGB {
  r: number;
  g: number;
  b: number;
  saturation: number;
  luminance: number;
}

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

/**
 * Extracts 3-4 dominant chromatic accents from album artwork using offscreen Canvas sampling.
 */
export async function extractPaletteFromImage(
  imageUrl: string,
  fallback: ColorPalette
): Promise<ColorPalette> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 48;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(fallback);
          return;
        }

        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        const buckets = new Map<string, RGB & { count: number }>();

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 128) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          const sat = max === 0 ? 0 : (max - min) / max;

          // Skip near-black obsidian pixels and blown-out pure white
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

        const ranked = [...buckets.values()].sort(
          (a, b) => b.count * (0.5 + b.saturation * 2.2) - a.count * (0.5 + a.saturation * 2.2)
        );

        if (ranked.length === 0) {
          resolve(fallback);
          return;
        }

        const c1 = boostForDarkMesh(ranked[0].r, ranked[0].g, ranked[0].b);
        const c2Source = ranked[Math.min(1, ranked.length - 1)];
        const c2 = boostForDarkMesh(c2Source.r, c2Source.g, c2Source.b);
        const c3Source = ranked[Math.min(2, ranked.length - 1)];
        const c3 = boostForDarkMesh(c3Source.r, c3Source.g, c3Source.b);

        resolve({
          primary: rgbToHex(c1.r, c1.g, c1.b),
          secondary: rgbToHex(c2.r, c2.g, c2.b),
          tertiary: rgbToHex(c3.r, c3.g, c3.b),
          glow: `rgba(${Math.round(c1.r)}, ${Math.round(c1.g)}, ${Math.round(c1.b)}, 0.45)`,
        });
      } catch {
        resolve(fallback);
      }
    };

    img.onerror = () => resolve(fallback);
    img.src = imageUrl;
  });
}
