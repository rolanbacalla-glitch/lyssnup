export function hexToRgbTuple(hex: string, fallback: [number, number, number] = [56, 189, 248]): [number, number, number] {
  if (!hex) return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = Number.parseInt(clean[0] + clean[0], 16);
    const g = Number.parseInt(clean[1] + clean[1], 16);
    const b = Number.parseInt(clean[2] + clean[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  } else if (clean.length >= 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return fallback;
}

export function hexToUnitVec3(hex: string, fallback: [number, number, number] = [0.22, 0.74, 0.97]): [number, number, number] {
  const [r, g, b] = hexToRgbTuple(hex, [
    Math.round(fallback[0] * 255),
    Math.round(fallback[1] * 255),
    Math.round(fallback[2] * 255),
  ]);
  return [r / 255, g / 255, b / 255];
}
