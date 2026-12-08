import { lazy, Suspense, type ReactNode, useEffect, useRef, useState } from 'react';
import { AudioWaveform, ChevronLeft, ChevronRight } from 'lucide-react';
import { liveAudioBridge } from '../services/liveAudioBridge';
import { playbackTimeStore } from '../services/playbackTimeStore';
import type {
  ColorPalette,
  TrackAudioProfile,
  VisualizerColorMode,
  VisualizerMode,
  VisualizerSurfaceMode,
} from '../types/media';
import { computeTrackSyncedVuSample } from '../utils/trackVuModel';
import { usePlayerAudioFrameGetter } from './visualizer-lab/playerAudioBridge';

const AnalogVuMeter = lazy(() =>
  import('./AnalogVuMeter').then((m) => ({ default: m.AnalogVuMeter }))
);
const CymaticParticlesVisualizer = lazy(() =>
  import('./visualizer-lab/CymaticParticlesVisualizer').then((m) => ({
    default: m.CymaticParticlesVisualizer,
  }))
);
const FerrofluidVisualizer = lazy(() =>
  import('./visualizer-lab/FerrofluidVisualizer').then((m) => ({
    default: m.FerrofluidVisualizer,
  }))
);
const RidgeTerrainVisualizer = lazy(() =>
  import('./visualizer-lab/RidgeTerrainVisualizer').then((m) => ({
    default: m.RidgeTerrainVisualizer,
  }))
);
const VectorscopeVisualizer = lazy(() =>
  import('./visualizer-lab/VectorscopeVisualizer').then((m) => ({
    default: m.VectorscopeVisualizer,
  }))
);
const VfdSpectrumVisualizer = lazy(() =>
  import('./visualizer-lab/VfdSpectrumVisualizer').then((m) => ({
    default: m.VfdSpectrumVisualizer,
  }))
);

export type { VisualizerMode };

export interface VisualizerModeMeta {
  id: VisualizerMode;
  label: string;
  category: 'studio' | 'classic';
  description: string;
  usesBarDensity?: boolean;
}

export const VISUALIZER_MODES: VisualizerModeMeta[] = [
  {
    id: 'analog-vu',
    label: 'Analog VU',
    category: 'classic',
    description: 'Calibrated mechanical needle VU meter with tungsten lamp option',
  },
  {
    id: 'linear-vu-optical',
    label: 'Optical Linear VU',
    category: 'classic',
    description: 'Dark-glass luminous amber-beam linear VU meter with live dB readout',
  },
  {
    id: 'ferrofluid',
    label: 'Liquid Ferrofluid',
    category: 'studio',
    description: 'WebGL2 raymarched magnetic fluid surface reacting to sub-bass and Fresnel rim light',
  },
  {
    id: 'ridge-terrain',
    label: '3D Ridge Terrain',
    category: 'studio',
    description: 'Scrolling perspective FFT mountain ridges with depth occlusion and crest bloom',
  },
  {
    id: 'vfd-spectrum',
    label: 'VFD Peak-Hold',
    category: 'studio',
    description: '1980s Fluoroscan 28-band smoked-glass phosphor matrix with gravity peak caps',
  },
  {
    id: 'crt-vectorscope',
    label: 'CRT Vectorscope',
    category: 'studio',
    description: 'P31 phosphor Mid/Side stereo XY goniometer with exponential trail & phase meter',
  },
  {
    id: 'cymatic-vortex',
    label: 'Cymatic Vortex',
    category: 'studio',
    description: '560-particle Chladni standing-wave nodal field with beat dispersion impulses',
  },
  {
    id: 'glass-bubbles',
    label: 'Glass Bubbles',
    category: 'classic',
    description: 'Refractive rolling spheres & rising air bubbles over chromatic ribbons',
    usesBarDensity: true,
  },
  {
    id: 'spectrum-grid',
    label: 'Spectrum Grid',
    category: 'classic',
    description: 'Segmented rainbow LED spectrum blocks with falling peak indicators',
    usesBarDensity: true,
  },
  {
    id: 'dot-wave',
    label: 'Dot Wave',
    category: 'classic',
    description: 'Multi-harmonic LED dot matrix wave across stereo frequency bands',
  },
  {
    id: 'melody-spectrum',
    label: 'Melody Spectrum',
    category: 'classic',
    description: 'Musical notation stems & flowing harmonic contour',
    usesBarDensity: true,
  },
  {
    id: 'pill-spectrum',
    label: 'Pill Spectrum',
    category: 'classic',
    description: 'Rounded studio equalizer pills with floating peak caps',
    usesBarDensity: true,
  },
  {
    id: 'harmonic-ribbon',
    label: 'Harmonic Ribbon',
    category: 'classic',
    description: 'Smoothly layered translucent spline ribbons synced to album colors',
    usesBarDensity: true,
  },
  {
    id: 'oscilloscope',
    label: 'Oscilloscope',
    category: 'classic',
    description: 'Real-time luminous waveform trace across center axis',
  },
  {
    id: 'aurora-mirrors',
    label: 'Aurora Mirrors',
    category: 'classic',
    description: 'Symmetrical mirrored vertical bars with atmospheric glow',
    usesBarDensity: true,
  },
  {
    id: 'pulse-matrix',
    label: 'Pulse Matrix',
    category: 'classic',
    description: 'Crisp high-contrast dot lattice triggered by beat energy',
    usesBarDensity: true,
  },
];

const STUDIO_MODE_SET = new Set<VisualizerMode>([
  'ferrofluid',
  'ridge-terrain',
  'vfd-spectrum',
  'crt-vectorscope',
  'cymatic-vortex',
]);

export function isStudioVisualizerMode(mode: VisualizerMode): boolean {
  return STUDIO_MODE_SET.has(mode);
}

export function isVuVisualizerMode(mode: VisualizerMode): boolean {
  return mode === 'analog-vu' || mode === 'linear-vu-optical';
}

const HARDWARE_STUDIO_PALETTE: ColorPalette = {
  primary: '#38BDF8',
  secondary: '#1E1B4B',
  tertiary: '#A78BFA',
  glow: 'rgba(56, 189, 248, 0.45)',
};

const STORAGE_KEY = 'lyssnup_visualizer_mode';

export function getInitialVisualizerMode(): VisualizerMode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    const normalized =
      saved === 'cyan-grid'
        ? 'spectrum-grid'
        : saved === 'analog-vu-lamp'
          ? 'analog-vu'
          : saved;
    const found = VISUALIZER_MODES.find((m) => m.id === normalized);
    return found ? found.id : VISUALIZER_MODES[0].id;
  } catch {
    return VISUALIZER_MODES[0].id;
  }
}

const SPECTRUM_GRID_STOPS: { pos: number; rgb: [number, number, number]; hex: string }[] = [
  { pos: 0.0, rgb: [59, 130, 246], hex: '#3B82F6' },   // Cobalt blue
  { pos: 0.18, rgb: [139, 92, 246], hex: '#8B5CF6' },  // Electric violet
  { pos: 0.36, rgb: [236, 72, 153], hex: '#EC4899' },  // Hot magenta rose
  { pos: 0.54, rgb: [239, 68, 68], hex: '#EF4444' },   // Crimson red
  { pos: 0.72, rgb: [249, 115, 22], hex: '#F97316' },  // Warm tangerine
  { pos: 0.86, rgb: [234, 179, 8], hex: '#EAB308' },   // Golden amber
  { pos: 1.0, rgb: [34, 197, 94], hex: '#22C55E' },    // Emerald green
];

function sampleSpectrumGridRgb(p: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, p));
  for (let i = 0; i < SPECTRUM_GRID_STOPS.length - 1; i++) {
    const a = SPECTRUM_GRID_STOPS[i];
    const b = SPECTRUM_GRID_STOPS[i + 1];
    if (clamped >= a.pos && clamped <= b.pos) {
      const t = (clamped - a.pos) / Math.max(0.0001, b.pos - a.pos);
      return [
        Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t),
        Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t),
        Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t),
      ];
    }
  }
  return SPECTRUM_GRID_STOPS[SPECTRUM_GRID_STOPS.length - 1].rgb;
}

const GLASS_WAVE_STOPS: { pos: number; rgb: [number, number, number]; hex: string }[] = [
  { pos: 0.0, rgb: [34, 211, 238], hex: '#22D3EE' },   // Luminous cyan
  { pos: 0.22, rgb: [16, 185, 129], hex: '#10B981' },  // Emerald mint
  { pos: 0.42, rgb: [251, 191, 36], hex: '#FBBF24' },  // Warm golden amber
  { pos: 0.62, rgb: [236, 72, 153], hex: '#EC4899' },  // Coral rose pink
  { pos: 0.82, rgb: [217, 70, 239], hex: '#D946EF' },  // Vivid magenta
  { pos: 1.0, rgb: [139, 92, 246], hex: '#8B5CF6' },   // Electric violet
];

function sampleGlassWaveRgb(p: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, p));
  for (let i = 0; i < GLASS_WAVE_STOPS.length - 1; i++) {
    const a = GLASS_WAVE_STOPS[i];
    const b = GLASS_WAVE_STOPS[i + 1];
    if (clamped >= a.pos && clamped <= b.pos) {
      const t = (clamped - a.pos) / Math.max(0.0001, b.pos - a.pos);
      return [
        Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t),
        Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t),
        Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t),
      ];
    }
  }
  return GLASS_WAVE_STOPS[GLASS_WAVE_STOPS.length - 1].rgb;
}

function drawReflectiveOrb(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  leftRgb: [number, number, number],
  rightRgb: [number, number, number],
  energy: number,
  isPlaying: boolean,
  isAirBubble: boolean,
  rollAngle = 0
): void {
  const [lr, lg, lb] = leftRgb;
  const [rr, rg, rb] = rightRgb;
  const glowBoost = isPlaying ? 0.55 + energy * 0.45 : 0.25;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  // Translucent dark-glass body (bubbles are more see-through; solid glass balls have deeper obsidian contrast)
  const bodyGrad = ctx.createRadialGradient(
    cx - r * 0.22,
    cy - r * 0.24,
    r * 0.08,
    cx,
    cy,
    r
  );
  if (isAirBubble) {
    bodyGrad.addColorStop(0, 'rgba(12, 16, 28, 0.16)');
    bodyGrad.addColorStop(0.68, 'rgba(6, 9, 18, 0.34)');
    bodyGrad.addColorStop(1, `rgba(${lr}, ${lg}, ${lb}, ${0.38 * glowBoost})`);
  } else {
    bodyGrad.addColorStop(0, 'rgba(8, 10, 18, 0.62)');
    bodyGrad.addColorStop(0.66, 'rgba(4, 6, 12, 0.84)');
    bodyGrad.addColorStop(1, `rgba(${rr}, ${rg}, ${rb}, ${0.46 * glowBoost})`);
  }
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // Chromatic wave reflection sweeping across left/bottom interior (replicates refracted neon wave inside glass)
  ctx.globalCompositeOperation = 'screen';
  const leftCaustic = ctx.createRadialGradient(
    cx - r * 0.55,
    cy + r * 0.22,
    r * 0.05,
    cx - r * 0.25,
    cy + r * 0.12,
    r * 0.95
  );
  leftCaustic.addColorStop(0, `rgba(${lr}, ${lg}, ${lb}, ${0.85 * glowBoost})`);
  leftCaustic.addColorStop(0.45, `rgba(${lr}, ${lg}, ${lb}, ${0.28 * glowBoost})`);
  leftCaustic.addColorStop(1, `rgba(${lr}, ${lg}, ${lb}, 0)`);
  ctx.fillStyle = leftCaustic;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  const rightCaustic = ctx.createRadialGradient(
    cx + r * 0.52,
    cy + r * 0.34,
    r * 0.05,
    cx + r * 0.22,
    cy + r * 0.2,
    r * 0.95
  );
  rightCaustic.addColorStop(0, `rgba(${rr}, ${rg}, ${rb}, ${0.88 * glowBoost})`);
  rightCaustic.addColorStop(0.45, `rgba(${rr}, ${rg}, ${rb}, ${0.3 * glowBoost})`);
  rightCaustic.addColorStop(1, `rgba(${rr}, ${rg}, ${rb}, 0)`);
  ctx.fillStyle = rightCaustic;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // Rotating internal glass swirl & refracted marbling when the sphere rolls across the surface
  if (!isAirBubble) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rollAngle);

    ctx.strokeStyle = `rgba(${lr}, ${lg}, ${lb}, ${0.52 * glowBoost})`;
    ctx.lineWidth = Math.max(0.9, r * 0.11);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.64, 0.2, 1.35);
    ctx.stroke();

    ctx.strokeStyle = `rgba(${rr}, ${rg}, ${rb}, ${0.56 * glowBoost})`;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.64, Math.PI + 0.2, Math.PI + 1.35);
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 255, 255, ${0.34 * glowBoost})`;
    ctx.lineWidth = Math.max(0.75, r * 0.075);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 1.8, 2.75);
    ctx.moveTo(Math.cos(4.9) * r * 0.42, Math.sin(4.9) * r * 0.42);
    ctx.arc(0, 0, r * 0.42, 4.9, 5.85);
    ctx.stroke();

    ctx.restore();
  }

  // Stationary upper reflected wave ribbon arc inside the dome
  ctx.strokeStyle = `rgba(255, 255, 255, ${0.45 * glowBoost})`;
  ctx.lineWidth = Math.max(0.8, r * 0.09);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.84, Math.PI * 1.12, Math.PI * 1.62);
  ctx.stroke();

  // Stationary lower warm refracted crescent arc
  ctx.strokeStyle = `rgba(${rr}, ${rg}, ${rb}, ${0.72 * glowBoost})`;
  ctx.lineWidth = Math.max(0.8, r * 0.11);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.82, Math.PI * 0.15, Math.PI * 0.72);
  ctx.stroke();

  // Crisp top-left studio specular highlight & tiny pinpoint spark
  const specGrad = ctx.createRadialGradient(
    cx - r * 0.38,
    cy - r * 0.42,
    0,
    cx - r * 0.36,
    cy - r * 0.38,
    r * 0.42
  );
  specGrad.addColorStop(0, `rgba(255, 255, 255, ${isAirBubble ? 0.82 : 0.92})`);
  specGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.22)');
  specGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = specGrad;
  ctx.beginPath();
  ctx.arc(cx - r * 0.36, cy - r * 0.38, r * 0.42, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Outer Fresnel iridescent rim
  ctx.save();
  const rimGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  rimGrad.addColorStop(0, `rgba(255, 255, 255, ${0.62 * glowBoost})`);
  rimGrad.addColorStop(0.35, `rgba(${lr}, ${lg}, ${lb}, ${0.78 * glowBoost})`);
  rimGrad.addColorStop(0.7, `rgba(${rr}, ${rg}, ${rb}, ${0.84 * glowBoost})`);
  rimGrad.addColorStop(1, `rgba(255, 255, 255, ${0.52 * glowBoost})`);
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = isAirBubble ? 1.0 : 1.25;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 0.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

const DOT_WAVE_STOPS: { pos: number; rgb: [number, number, number] }[] = [
  { pos: 0.0, rgb: [253, 224, 71] },   // Warm golden yellow
  { pos: 0.18, rgb: [251, 146, 60] },  // Sunset orange
  { pos: 0.34, rgb: [236, 72, 153] },  // Vivid rose magenta
  { pos: 0.5, rgb: [168, 85, 247] },   // Electric violet
  { pos: 0.68, rgb: [99, 102, 241] },  // Indigo blue
  { pos: 0.85, rgb: [56, 189, 248] },  // Sky cyan
  { pos: 1.0, rgb: [34, 211, 238] },   // Luminous cyan
];

function sampleDotWaveColor(p: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, p));
  for (let i = 0; i < DOT_WAVE_STOPS.length - 1; i++) {
    const a = DOT_WAVE_STOPS[i];
    const b = DOT_WAVE_STOPS[i + 1];
    if (clamped >= a.pos && clamped <= b.pos) {
      const t = (clamped - a.pos) / Math.max(0.0001, b.pos - a.pos);
      return [
        Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t),
        Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t),
        Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t),
      ];
    }
  }
  return DOT_WAVE_STOPS[DOT_WAVE_STOPS.length - 1].rgb;
}

const SPECTRUM_STOPS: { pos: number; rgb: [number, number, number]; hex: string }[] = [
  { pos: 0.0, rgb: [0, 194, 255], hex: '#00C2FF' },
  { pos: 0.14, rgb: [59, 130, 246], hex: '#3B82F6' },
  { pos: 0.3, rgb: [236, 72, 153], hex: '#EC4899' },
  { pos: 0.46, rgb: [139, 92, 246], hex: '#8B5CF6' },
  { pos: 0.62, rgb: [244, 63, 94], hex: '#F43F5E' },
  { pos: 0.78, rgb: [249, 115, 22], hex: '#F97316' },
  { pos: 0.9, rgb: [234, 179, 8], hex: '#EAB308' },
  { pos: 1.0, rgb: [34, 197, 94], hex: '#22C55E' },
];

function sampleSpectrumRgba(p: number, alpha: number): string {
  const clamped = Math.max(0, Math.min(1, p));
  for (let i = 0; i < SPECTRUM_STOPS.length - 1; i++) {
    const a = SPECTRUM_STOPS[i];
    const b = SPECTRUM_STOPS[i + 1];
    if (clamped >= a.pos && clamped <= b.pos) {
      const t = (clamped - a.pos) / Math.max(0.0001, b.pos - a.pos);
      const r = Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t);
      const g = Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t);
      const bl = Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t);
      return `rgba(${r}, ${g}, ${bl}, ${alpha})`;
    }
  }
  const last = SPECTRUM_STOPS[SPECTRUM_STOPS.length - 1];
  return `rgba(${last.rgb[0]}, ${last.rgb[1]}, ${last.rgb[2]}, ${alpha})`;
}

type MelodyNoteKind = 'beamed' | 'eighth' | 'quarter' | 'half';

interface MelodyNoteSpec {
  pBase: number;
  kind: MelodyNoteKind;
  stemUp: boolean;
  offsetY: number;
  phase: number;
  scale: number;
}

const MELODY_NOTE_SPECS: MelodyNoteSpec[] = [
  { pBase: 0.06, kind: 'eighth', stemUp: true, offsetY: -5, phase: 0.4, scale: 0.85 },
  { pBase: 0.16, kind: 'half', stemUp: true, offsetY: 6, phase: 1.1, scale: 0.82 },
  { pBase: 0.27, kind: 'beamed', stemUp: false, offsetY: -8, phase: 2.0, scale: 0.96 },
  { pBase: 0.37, kind: 'quarter', stemUp: true, offsetY: 7, phase: 2.8, scale: 0.88 },
  { pBase: 0.48, kind: 'beamed', stemUp: true, offsetY: -6, phase: 3.6, scale: 0.92 },
  { pBase: 0.58, kind: 'eighth', stemUp: false, offsetY: -9, phase: 4.3, scale: 0.9 },
  { pBase: 0.69, kind: 'beamed', stemUp: true, offsetY: 5, phase: 5.1, scale: 0.94 },
  { pBase: 0.79, kind: 'quarter', stemUp: false, offsetY: -7, phase: 5.8, scale: 0.86 },
  { pBase: 0.88, kind: 'half', stemUp: true, offsetY: 4, phase: 6.4, scale: 0.85 },
  { pBase: 0.94, kind: 'eighth', stemUp: true, offsetY: -4, phase: 7.2, scale: 0.82 },
];

function drawMusicalNoteHead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  hollow: boolean,
  fillColor: string,
  highlightAlpha: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.38);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  if (hollow) {
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = fillColor;
    ctx.stroke();
  } else {
    ctx.fillStyle = fillColor;
    ctx.fill();
    if (highlightAlpha > 0.05) {
      ctx.beginPath();
      ctx.ellipse(-rx * 0.2, -ry * 0.2, rx * 0.48, ry * 0.42, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${highlightAlpha})`;
      ctx.fill();
    }
  }
  ctx.restore();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(255, 255, 255, ${alpha})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

const OPTICAL_REF_LINEAR = Math.pow(10, -18 / 20); // -18 dBFS = 0 VU studio calibration

const OPTICAL_VU_KNOTS: { vu: number; norm: number }[] = [
  { vu: -38, norm: -0.025 },
  { vu: -20, norm: 0.0 },
  { vu: -15, norm: 0.109 },
  { vu: -10, norm: 0.218 },
  { vu: -7, norm: 0.318 },
  { vu: -5, norm: 0.415 },
  { vu: -3, norm: 0.512 },
  { vu: -2, norm: 0.561 },
  { vu: -1, norm: 0.61 },
  { vu: 0, norm: 0.708 },
  { vu: 1, norm: 0.805 },
  { vu: 2, norm: 0.902 },
  { vu: 3, norm: 1.0 },
  { vu: 4, norm: 1.032 },
];

function vuToOpticalNorm(vu: number): number {
  if (!Number.isFinite(vu) || vu <= OPTICAL_VU_KNOTS[0].vu) {
    return 0;
  }
  const last = OPTICAL_VU_KNOTS[OPTICAL_VU_KNOTS.length - 1];
  if (vu >= last.vu) return last.norm;
  for (let i = 0; i < OPTICAL_VU_KNOTS.length - 1; i++) {
    const a = OPTICAL_VU_KNOTS[i];
    const b = OPTICAL_VU_KNOTS[i + 1];
    if (vu >= a.vu && vu <= b.vu) {
      const t = (vu - a.vu) / (b.vu - a.vu);
      return Math.max(0, a.norm + (b.norm - a.norm) * t);
    }
  }
  return 0;
}

function opticalNormToVu(norm: number): number {
  if (norm <= 0) return -38;
  const last = OPTICAL_VU_KNOTS[OPTICAL_VU_KNOTS.length - 1];
  if (norm >= last.norm) return last.vu;
  for (let i = 1; i < OPTICAL_VU_KNOTS.length - 1; i++) {
    const a = OPTICAL_VU_KNOTS[i];
    const b = OPTICAL_VU_KNOTS[i + 1];
    if (norm >= a.norm && norm <= b.norm) {
      const t = (norm - a.norm) / Math.max(1e-5, b.norm - a.norm);
      return a.vu + (b.vu - a.vu) * t;
    }
  }
  return -38;
}

function voltageRatioToOpticalNorm(ratio: number): number {
  if (ratio <= 0.0125) return 0; // <= -38 VU rests at -20 left stop
  return vuToOpticalNorm(20 * Math.log10(ratio));
}

function formatOpticalDbLabel(db: number): string {
  if (!Number.isFinite(db) || db <= -36.5) return '-∞ dB';
  const clamped = Math.max(-36.5, Math.min(9.9, db));
  const prefix = clamped > 0.04 ? '+' : '';
  return `${prefix}${clamped.toFixed(1)} dB`;
}

interface OpticalBallisticState {
  /** Asymmetric RC attack/release rectifier envelope in normalized meter coordinates */
  envelopeNorm: number;
  /** Physical needle position in normalized scale coordinates [0 .. 1.032] */
  needleNorm: number;
  /** Physical needle velocity (normalized scale units / sec) */
  needleVel: number;
  /** Lagged luminous amber ribbon trail */
  trailNorm: number;
  /** Decaying afterglow wake left behind fast downward drops */
  peakWakeNorm: number;
  /** Steadily filtered dB readout matching physical needle deflection */
  displayDb: number;
  lastTimeMs: number;
}

function drawOpticalLinearVu(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: OpticalBallisticState
) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  const cx = width * 0.5;
  const normPos = Math.max(0, Math.min(1.032, state.needleNorm));
  const trailNorm = Math.max(0, Math.min(1.032, state.trailNorm));
  const wakeNorm = Math.max(0, Math.min(1.032, state.peakWakeNorm));

  // 1. Deep Obsidian Optical Glass Backplane
  const bgGrad = ctx.createRadialGradient(
    cx,
    height * 0.5,
    width * 0.05,
    cx,
    height * 0.5,
    width * 0.68
  );
  bgGrad.addColorStop(0, '#141518');
  bgGrad.addColorStop(0.62, '#101114');
  bgGrad.addColorStop(1, '#0A0B0D');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Scale geometry calibrated to the dark optical reference (h-20 compact bay)
  const trackLeft = Math.max(24, width * 0.058);
  const trackRight = width * 0.816;
  const trackW = Math.max(60, trackRight - trackLeft);
  const tickCenterY = height * 0.455;
  const labelY = height * 0.72;
  const beamX = trackLeft + normPos * trackW;
  const beamTop = Math.max(8, height * 0.145);
  const beamBot = Math.min(height - 8, height * 0.855);

  // Hot color temperature blend when signal enters the 0 .. +3 VU red zone
  const zeroNorm = vuToOpticalNorm(0);
  const redMix = Math.max(0, Math.min(1, (normPos - zeroNorm) / Math.max(0.01, 1 - zeroNorm)));
  const rGlow = Math.round(234 + redMix * 14);
  const gGlow = Math.round(142 - redMix * 74);
  const bGlow = Math.round(62 - redMix * 16);

  // 2. Luminous Warm Amber Optical Ribbon Behind Scale (stretched by ballistic velocity)
  const signalStrength = Math.max(0.18, Math.min(1, 0.25 + normPos * 0.85));
  const velStretch = Math.min(0.14, Math.abs(state.needleVel) * 0.032);
  const dynamicRibbonSpan = Math.min(
    beamX - trackLeft + 18,
    trackW * (0.24 + Math.min(0.18, Math.abs(normPos - trailNorm) * 0.9 + velStretch + normPos * 0.08))
  );

  if (dynamicRibbonSpan > 2) {
    ctx.save();
    const ribbonTop = Math.max(6, height * 0.12);
    const ribbonH = height - ribbonTop * 2;
    const ribbonLeft = Math.max(4, beamX - dynamicRibbonSpan);

    const hGrad = ctx.createLinearGradient(ribbonLeft, 0, beamX + 2, 0);
    hGrad.addColorStop(0, `rgba(${rGlow}, ${gGlow}, ${bGlow}, 0)`);
    hGrad.addColorStop(0.28, `rgba(${rGlow}, ${gGlow}, ${bGlow}, ${0.09 * signalStrength})`);
    hGrad.addColorStop(0.68, `rgba(${rGlow}, ${gGlow}, ${bGlow}, ${0.28 * signalStrength})`);
    hGrad.addColorStop(0.92, `rgba(${rGlow}, ${gGlow}, ${bGlow}, ${0.50 * signalStrength})`);
    hGrad.addColorStop(
      1,
      `rgba(255, ${Math.round(188 - redMix * 76)}, ${Math.round(108 - redMix * 32)}, ${0.68 * signalStrength})`
    );

    ctx.fillStyle = hGrad;
    ctx.fillRect(ribbonLeft, ribbonTop, beamX - ribbonLeft + 2, ribbonH);

    const vFadeTop = ctx.createLinearGradient(0, ribbonTop, 0, ribbonTop + ribbonH * 0.24);
    vFadeTop.addColorStop(0, 'rgba(13, 14, 17, 0.92)');
    vFadeTop.addColorStop(1, 'rgba(13, 14, 17, 0)');
    ctx.fillStyle = vFadeTop;
    ctx.fillRect(ribbonLeft, ribbonTop, beamX - ribbonLeft + 4, ribbonH * 0.24);

    const vFadeBot = ctx.createLinearGradient(0, ribbonTop + ribbonH * 0.76, 0, ribbonTop + ribbonH);
    vFadeBot.addColorStop(0, 'rgba(13, 14, 17, 0)');
    vFadeBot.addColorStop(1, 'rgba(13, 14, 17, 0.92)');
    ctx.fillStyle = vFadeBot;
    ctx.fillRect(ribbonLeft, ribbonTop + ribbonH * 0.76, beamX - ribbonLeft + 4, ribbonH * 0.24);
    ctx.restore();
  }

  // Subtle decaying phosphor wake to the right of the beam after a fast downward fallback
  if (wakeNorm > normPos + 0.01) {
    const wakeX = trackLeft + Math.min(1.02, wakeNorm) * trackW;
    const wakeGrad = ctx.createLinearGradient(beamX, 0, wakeX, 0);
    wakeGrad.addColorStop(0, `rgba(${rGlow}, ${gGlow}, ${bGlow}, 0.26)`);
    wakeGrad.addColorStop(0.6, `rgba(${rGlow}, ${gGlow}, ${bGlow}, 0.09)`);
    wakeGrad.addColorStop(1, `rgba(${rGlow}, ${gGlow}, ${bGlow}, 0)`);
    ctx.fillStyle = wakeGrad;
    ctx.fillRect(beamX, beamTop + 3, wakeX - beamX, beamBot - beamTop - 6);
  }

  // 3. Floating Precision Ruler Scale
  const majorHalfH = Math.min(10.5, height * 0.135);
  const medHalfH = Math.min(7.5, height * 0.095);
  const minorHalfH = Math.min(4.2, height * 0.055);

  const drawOpticalTick = (x: number, halfH: number, color: string, lw: number) => {
    const px = Math.round(x) + 0.5;
    ctx.beginPath();
    ctx.moveTo(px, tickCenterY - halfH);
    ctx.lineTo(px, tickCenterY + halfH);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.lineCap = 'butt';
    ctx.stroke();
  };

  const opticalSegments: { fromVu: number; toVu: number; steps: number; medStep?: number; isRed: boolean }[] = [
    { fromVu: -20, toVu: -10, steps: 10, medStep: 5, isRed: false },
    { fromVu: -10, toVu: -7, steps: 5, isRed: false },
    { fromVu: -7, toVu: -5, steps: 5, isRed: false },
    { fromVu: -5, toVu: -3, steps: 5, isRed: false },
    { fromVu: -3, toVu: -1, steps: 4, medStep: 2, isRed: false },
    { fromVu: -1, toVu: 0, steps: 5, isRed: false },
    { fromVu: 0, toVu: 1, steps: 4, isRed: true },
    { fromVu: 1, toVu: 2, steps: 4, isRed: true },
    { fromVu: 2, toVu: 3, steps: 4, isRed: true },
  ];

  for (const seg of opticalSegments) {
    const xA = trackLeft + vuToOpticalNorm(seg.fromVu) * trackW;
    const xB = trackLeft + vuToOpticalNorm(seg.toVu) * trackW;
    for (let s = 1; s < seg.steps; s++) {
      const tx = xA + ((xB - xA) * s) / seg.steps;
      const isMed = seg.medStep === s;
      const distToBeam = beamX - tx;
      const inGlow = distToBeam >= -6 && distToBeam < dynamicRibbonSpan * 0.85;
      const glowLift = inGlow ? 0.22 : 0;
      const color = seg.isRed
        ? `rgba(196, 66, 62, ${Math.min(0.95, (isMed ? 0.78 : 0.54) + glowLift)})`
        : `rgba(224, 226, 232, ${Math.min(0.95, (isMed ? 0.72 : 0.42) + glowLift)})`;
      drawOpticalTick(tx, isMed ? medHalfH : minorHalfH, color, isMed ? 1.05 : 0.85);
    }
  }

  const opticalMajorTicks: { vu: number; label: string; isRed: boolean }[] = [
    { vu: -20, label: '-20', isRed: false },
    { vu: -10, label: '-10', isRed: false },
    { vu: -7, label: '-7', isRed: false },
    { vu: -5, label: '-5', isRed: false },
    { vu: -3, label: '-3', isRed: false },
    { vu: -1, label: '-1', isRed: false },
    { vu: 0, label: '0', isRed: false },
    { vu: 1, label: '+1', isRed: true },
    { vu: 2, label: '+2', isRed: true },
    { vu: 3, label: '+3', isRed: true },
  ];

  const isNarrow = width < 380;
  const labelFontSize = Math.max(9.5, Math.min(11.5, width * 0.0185));
  ctx.font = `500 ${labelFontSize}px "DM Sans", "Plus Jakarta Sans", -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const tick of opticalMajorTicks) {
    const tx = trackLeft + vuToOpticalNorm(tick.vu) * trackW;
    const isNearBeam = Math.abs(tx - beamX) < 18;
    const tickColor = tick.isRed
      ? isNearBeam
        ? '#E6524C'
        : '#B53835'
      : isNearBeam
        ? '#F8FAFC'
        : '#D2D4D9';

    drawOpticalTick(tx, majorHalfH, tickColor, 1.35);

    if (isNarrow && (tick.vu === -7 || tick.vu === -1)) {
      continue;
    }

    ctx.fillStyle = tick.isRed ? '#B53835' : isNearBeam ? '#F4F5F7' : '#C5C7CC';
    ctx.fillText(tick.label, tx, labelY);
  }

  const xPlusThree = trackLeft + trackW;
  const vuLabelX = Math.min(width * 0.858, xPlusThree + Math.max(12, width * 0.022));
  ctx.font = `500 ${Math.max(8.5, labelFontSize - 1.5)}px "DM Sans", "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#8A8C92';
  ctx.fillText('VU', vuLabelX, tickCenterY + 1);

  // Live Digital dB Readout synchronized with ballistic beam deflection
  const dbFontSize = Math.max(11, Math.min(15.5, width * 0.025));
  ctx.font = `500 ${dbFontSize}px "JetBrains Mono", "DM Sans", monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = state.displayDb > 0.05 ? '#E35752' : '#B9BCC2';
  ctx.fillText(formatOpticalDbLabel(state.displayDb), width - Math.max(14, width * 0.03), height * 0.5);

  // 4. Incandescent White-Hot Vertical Optical Beam + Layered Warm Amber Halo
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  const outerHalo = ctx.createRadialGradient(
    beamX,
    height * 0.5,
    1,
    beamX,
    height * 0.5,
    Math.max(26, height * 0.52)
  );
  outerHalo.addColorStop(
    0,
    `rgba(255, ${Math.round(196 - redMix * 75)}, ${Math.round(115 - redMix * 38)}, 0.42)`
  );
  outerHalo.addColorStop(0.35, `rgba(${rGlow}, ${gGlow}, ${bGlow}, 0.22)`);
  outerHalo.addColorStop(1, `rgba(${rGlow}, ${gGlow}, ${bGlow}, 0)`);
  ctx.fillStyle = outerHalo;
  ctx.fillRect(beamX - 48, 0, 96, height);

  ctx.shadowColor = `rgba(${rGlow}, ${gGlow}, ${bGlow}, 0.95)`;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.moveTo(beamX, beamTop);
  ctx.lineTo(beamX, beamBot);
  ctx.strokeStyle = `rgba(255, ${Math.round(212 - redMix * 65)}, ${Math.round(145 - redMix * 45)}, 0.9)`;
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.shadowColor = `rgba(255, ${Math.round(235 - redMix * 45)}, ${Math.round(196 - redMix * 50)}, 0.95)`;
  ctx.shadowBlur = 5;
  ctx.beginPath();
  ctx.moveTo(beamX, beamTop);
  ctx.lineTo(beamX, beamBot);
  ctx.strokeStyle = '#FFFDF9';
  ctx.lineWidth = 2.35;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  const lipGlowTop = ctx.createRadialGradient(beamX, 1, 0.5, beamX, 2, 22);
  lipGlowTop.addColorStop(
    0,
    `rgba(255, ${Math.round(200 - redMix * 70)}, ${Math.round(122 - redMix * 40)}, 0.34)`
  );
  lipGlowTop.addColorStop(1, 'rgba(255, 180, 90, 0)');
  ctx.fillStyle = lipGlowTop;
  ctx.fillRect(beamX - 24, 0, 48, 8);

  const lipGlowBot = ctx.createRadialGradient(beamX, height - 1, 0.5, beamX, height - 2, 22);
  lipGlowBot.addColorStop(
    0,
    `rgba(255, ${Math.round(200 - redMix * 70)}, ${Math.round(122 - redMix * 40)}, 0.30)`
  );
  lipGlowBot.addColorStop(1, 'rgba(255, 180, 90, 0)');
  ctx.fillStyle = lipGlowBot;
  ctx.fillRect(beamX - 24, height - 8, 48, 8);

  // 5. Recessed Dark Frame Depth Vignette & Subtle Smoked Glass Finish
  const topBezel = ctx.createLinearGradient(0, 0, 0, 10);
  topBezel.addColorStop(0, 'rgba(0, 0, 0, 0.68)');
  topBezel.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topBezel;
  ctx.fillRect(0, 0, width, 10);

  const botBezel = ctx.createLinearGradient(0, height - 9, 0, height);
  botBezel.addColorStop(0, 'rgba(0, 0, 0, 0)');
  botBezel.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
  ctx.fillStyle = botBezel;
  ctx.fillRect(0, height - 9, width, 9);

  const leftBezel = ctx.createLinearGradient(0, 0, 12, 0);
  leftBezel.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  leftBezel.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = leftBezel;
  ctx.fillRect(0, 0, 12, height);

  const rightBezel = ctx.createLinearGradient(width - 12, 0, width, 0);
  rightBezel.addColorStop(0, 'rgba(0, 0, 0, 0)');
  rightBezel.addColorStop(1, 'rgba(0, 0, 0, 0.58)');
  ctx.fillStyle = rightBezel;
  ctx.fillRect(width - 12, 0, 12, height);

  const glassSheen = ctx.createLinearGradient(0, 0, 0, height * 0.32);
  glassSheen.addColorStop(0, 'rgba(255, 255, 255, 0.045)');
  glassSheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glassSheen;
  ctx.fillRect(0, 0, width, height * 0.32);

  ctx.restore();
}

interface FrequencyVisualizerProps {
  analyser: AnalyserNode | null;
  isPlaying: boolean;
  useOrganicFallback: boolean;
  palette: ColorPalette;
  mode?: VisualizerMode;
  surfaceMode?: VisualizerSurfaceMode;
  colorMode?: VisualizerColorMode;
  isLightSurface?: boolean;
  renderPart?: 'all' | 'canvas-only' | 'controls-only';
  barCount?: number;
  sensitivity?: number;
  trackTime?: number;
  trackDuration?: number;
  trackKey?: string;
  audioProfile?: TrackAudioProfile | null;
  canSyncLiveAudio?: boolean;
  isLiveAudioSynced?: boolean;
  onToggleLiveAudioSync?: () => void;
  onModeChange?: (mode: VisualizerMode) => void;
}

export function FrequencyVisualizer({
  analyser,
  isPlaying,
  useOrganicFallback,
  palette,
  mode,
  surfaceMode = 'strip-compact',
  colorMode = 'album',
  isLightSurface: _isLightSurface = false,
  renderPart = 'all',
  barCount = 44,
  sensitivity = 1,
  trackTime = 0,
  trackDuration = 0,
  trackKey,
  audioProfile,
  canSyncLiveAudio = false,
  isLiveAudioSynced = false,
  onToggleLiveAudioSync,
  onModeChange,
}: FrequencyVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const opticalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const opticalBallisticsRef = useRef<OpticalBallisticState>({
    envelopeNorm: 0,
    needleNorm: 0,
    needleVel: 0,
    trailNorm: 0,
    peakWakeNorm: 0,
    displayDb: -38,
    lastTimeMs: 0,
  });
  const smoothedBarsRef = useRef<Float32Array>(new Float32Array(64));
  const peakCapsRef = useRef<Float32Array>(new Float32Array(64));
  const rollingPeakRef = useRef<number>(0.42);
  const rollingWaveAmpRef = useRef<number>(0.18);
  const effectiveMaxFreqRef = useRef<number>(11500);
  const glassPhysicsRef = useRef<{
    lastNow: number;
    balls: {
      p: number;
      dir: number;
      vel: number;
      baseSpeed: number;
      angle: number;
      rMobile: number;
      rDesktop: number;
    }[];
    bubbles: {
      pBase: number;
      yFrac: number;
      dir: number;
      velY: number;
      baseSpeedY: number;
      yMin: number;
      yMax: number;
      rMobile: number;
      rDesktop: number;
      phaseX: number;
    }[];
  }>({
    lastNow: 0,
    balls: [
      { p: 0.16, dir: 1, vel: 0.036, baseSpeed: 0.036, angle: 0, rMobile: 12.5, rDesktop: 15 },
      { p: 0.5, dir: -1, vel: -0.052, baseSpeed: 0.052, angle: 1.4, rMobile: 6.5, rDesktop: 7.5 },
      { p: 0.83, dir: -1, vel: -0.043, baseSpeed: 0.043, angle: 2.8, rMobile: 11, rDesktop: 13.5 },
    ],
    bubbles: [
      {
        pBase: 0.12,
        yFrac: 0.13,
        dir: 1,
        velY: 0.088,
        baseSpeedY: 0.088,
        yMin: 0.08,
        yMax: 0.34,
        rMobile: 5.2,
        rDesktop: 6,
        phaseX: 0.7,
      },
      {
        pBase: 0.51,
        yFrac: 0.24,
        dir: -1,
        velY: -0.068,
        baseSpeedY: 0.068,
        yMin: 0.16,
        yMax: 0.37,
        rMobile: 10.5,
        rDesktop: 12.5,
        phaseX: 2.6,
      },
      {
        pBase: 0.85,
        yFrac: 0.18,
        dir: 1,
        velY: 0.078,
        baseSpeedY: 0.078,
        yMin: 0.12,
        yMax: 0.35,
        rMobile: 8,
        rDesktop: 9.5,
        phaseX: 4.5,
      },
    ],
  });
  const clockAnchorRef = useRef<{ baseTime: number; basePerf: number }>({
    baseTime: trackTime || playbackTimeStore.getSnapshot(),
    basePerf: typeof performance !== 'undefined' ? performance.now() : 0,
  });

  useEffect(() => {
    clockAnchorRef.current = {
      baseTime: trackTime || playbackTimeStore.getSnapshot(),
      basePerf: performance.now(),
    };
  }, [trackTime, isPlaying]);

  useEffect(() => {
    return playbackTimeStore.subscribe(() => {
      clockAnchorRef.current = {
        baseTime: playbackTimeStore.getSnapshot(),
        basePerf: performance.now(),
      };
    });
  }, []);

  const [localModeIndex, setLocalModeIndex] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      const normalized =
        saved === 'cyan-grid'
          ? 'spectrum-grid'
          : saved === 'analog-vu-lamp'
            ? 'analog-vu'
            : saved;
      const found = VISUALIZER_MODES.findIndex((m) => m.id === normalized);
      return found >= 0 ? found : 0;
    } catch {
      return 0;
    }
  });

  const isVuDisabled = surfaceMode === 'deck-frame';
  const isLinearVuAllowed = surfaceMode === 'strip-compact';
  const availableModes = VISUALIZER_MODES.filter((m) => {
    if (isVuDisabled && isVuVisualizerMode(m.id)) return false;
    if (!isLinearVuAllowed && m.id === 'linear-vu-optical') return false;
    return true;
  });
  const controlledIndex = mode ? VISUALIZER_MODES.findIndex((m) => m.id === mode) : -1;
  const modeIndex = controlledIndex >= 0 ? controlledIndex : localModeIndex;
  const rawMode = VISUALIZER_MODES[modeIndex] ?? VISUALIZER_MODES[0];
  const activeMode =
    isVuDisabled && isVuVisualizerMode(rawMode.id)
      ? (availableModes[0] ?? VISUALIZER_MODES[2])
      : !isLinearVuAllowed && rawMode.id === 'linear-vu-optical'
        ? (availableModes.find((m) => m.id === 'analog-vu') ?? availableModes[0] ?? VISUALIZER_MODES[0])
        : rawMode;
  const isStudioMode = isStudioVisualizerMode(activeMode.id);
  const effectivePalette = colorMode === 'hardware' ? HARDWARE_STUDIO_PALETTE : palette;
  const effectiveHeightMode =
    surfaceMode === 'deck-frame'
      ? 'showcase'
      : surfaceMode === 'strip-compact'
        ? 'compact'
        : 'cinema';

  const getPlayerAudioFrame = usePlayerAudioFrameGetter({
    analyser,
    isPlaying,
    useOrganicFallback,
    sensitivity,
    trackTime,
    trackDuration,
    audioProfile,
  });

  const selectModeByIndex = (idx: number) => {
    const nextMode = VISUALIZER_MODES[idx] ?? VISUALIZER_MODES[0];
    setLocalModeIndex(idx);
    try {
      window.localStorage.setItem(STORAGE_KEY, nextMode.id);
    } catch {
      // Ignore storage errors
    }
    onModeChange?.(nextMode.id);
  };

  const stepMode = (delta: number) => {
    const curAvailableIdx = Math.max(
      0,
      availableModes.findIndex((m) => m.id === activeMode.id)
    );
    const nextAvailable =
      availableModes[
        (curAvailableIdx + delta + availableModes.length) % availableModes.length
      ] ?? availableModes[0];
    const nextIdx = VISUALIZER_MODES.findIndex((m) => m.id === nextAvailable.id);
    if (nextIdx >= 0) {
      selectModeByIndex(nextIdx);
    }
  };

  // Ballistic Damping Simulation Loop for Optical Linear VU (attack/release envelope + 2nd-order D'Arsonval inertia & bounce)
  useEffect(() => {
    if (
      activeMode.id !== 'linear-vu-optical' ||
      !isLinearVuAllowed ||
      isVuDisabled ||
      renderPart === 'controls-only'
    ) {
      return;
    }
    const canvas = opticalCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const timeBuf = new Float32Array(analyser ? Math.max(1024, analyser.fftSize) : 2048);

    const drawOpticalFrame = (now: number) => {
      const state = opticalBallisticsRef.current;
      const dt =
        state.lastTimeMs > 0
          ? Math.min(0.05, Math.max(1 / 144, (now - state.lastTimeMs) * 0.001))
          : 1 / 60;
      state.lastTimeMs = now;

      const sensScale = Math.max(0.4, Math.min(2.2, sensitivity));
      let rawRatio = 0;
      let gotLiveSignal = false;

      if (isPlaying && !useOrganicFallback && analyser && analyser.context?.state !== 'closed') {
        analyser.getFloatTimeDomainData(timeBuf);
        let sumSq = 0;
        let peak = 0;
        for (let i = 0; i < timeBuf.length; i++) {
          const s = timeBuf[i];
          sumSq += s * s;
          const a = Math.abs(s);
          if (a > peak) peak = a;
        }
        if (peak > 1e-5) {
          gotLiveSignal = true;
          const rms = Math.sqrt(sumSq / timeBuf.length) * sensScale;
          rawRatio = rms / OPTICAL_REF_LINEAR;
        }
      }

      if (!gotLiveSignal && isPlaying && !useOrganicFallback) {
        const bridgeFrame = liveAudioBridge.getLatestFrame();
        if (bridgeFrame) {
          const monoRms = Math.sqrt(
            0.5 * (bridgeFrame.rmsL * bridgeFrame.rmsL + bridgeFrame.rmsR * bridgeFrame.rmsR)
          );
          if (monoRms > 1e-5) {
            gotLiveSignal = true;
            rawRatio = (monoRms * sensScale) / OPTICAL_REF_LINEAR;
          }
        }
      }

      if (!gotLiveSignal && isPlaying && useOrganicFallback) {
        const playbackSec = Math.max(
          0,
          clockAnchorRef.current.baseTime + (now - clockAnchorRef.current.basePerf) * 0.001
        );
        const sample = computeTrackSyncedVuSample({
          playbackSec,
          trackDuration,
          audioProfile,
        });
        const monoRms = Math.sqrt(0.5 * (sample.rmsL * sample.rmsL + sample.rmsR * sample.rmsR));
        const simRms = monoRms * sensScale;
        rawRatio = simRms / OPTICAL_REF_LINEAR;
      }

      // Soft-knee limiting above +1.8 VU so hot masters stay expressive across 0..+3 VU
      const kneeStart = 1.23;
      const limitedRatio =
        rawRatio <= kneeStart
          ? rawRatio
          : kneeStart + (rawRatio - kneeStart) / (1 + (rawRatio - kneeStart) * 2.5);
      const targetNorm = voltageRatioToOpticalNorm(limitedRatio);

      // Stage 1: Asymmetric attack / release envelope detector in normalized scale coordinates
      // Fast attack (55 ms) catches drum transients; smooth release (190 ms) simulates rectifier capacitor decay
      const envTau = targetNorm > state.envelopeNorm ? 0.055 : 0.19;
      const envAlpha = 1 - Math.exp(-dt / envTau);
      state.envelopeNorm += (targetNorm - state.envelopeNorm) * envAlpha;

      // Stage 2: 2nd-order D'Arsonval spring-mass-damper needle ballistics (inertia + authentic overshoot/bounce)
      // Underdamped on attack (zeta = 0.65, omega_n = 15.8) -> crisp throw with ~6.8% overshoot & natural settle
      // Heavier eddy-current damping on release (zeta = 0.80, omega_n = 11.4) -> weighted analog return
      const isRising = state.envelopeNorm > state.needleNorm;
      const omegaN = isRising ? 15.8 : 11.4;
      const zeta = isRising ? 0.65 : 0.8;
      const maxNormPeg = 1.032;
      const subSteps = 4;
      const subDt = dt / subSteps;

      for (let s = 0; s < subSteps; s++) {
        const accel =
          omegaN * omegaN * (state.envelopeNorm - state.needleNorm) -
          2 * zeta * omegaN * state.needleVel;
        state.needleVel += accel * subDt;
        state.needleNorm += state.needleVel * subDt;

        // Elastic mechanical stop rebound at -20 resting pin (0) and +3 overload stop (1.032)
        if (state.needleNorm < 0) {
          state.needleNorm = 0;
          if (state.needleVel < 0) state.needleVel *= -0.22;
        } else if (state.needleNorm > maxNormPeg) {
          state.needleNorm = maxNormPeg;
          if (state.needleVel > 0) state.needleVel *= -0.16;
        }
      }

      // Stage 3: Optical phosphor trail, decaying peak wake & steady needle-locked dB display
      const trailAlpha = 1 - Math.exp(-dt / 0.14);
      state.trailNorm += (state.needleNorm - state.trailNorm) * trailAlpha;

      if (state.needleNorm >= state.peakWakeNorm) {
        state.peakWakeNorm = state.needleNorm;
      } else {
        const wakeAlpha = 1 - Math.exp(-dt / 0.16);
        state.peakWakeNorm += (state.needleNorm - state.peakWakeNorm) * wakeAlpha;
      }

      const needleDb = opticalNormToVu(state.needleNorm);
      const dbAlpha = 1 - Math.exp(-dt / 0.085);
      state.displayDb += (needleDb - state.displayDb) * dbAlpha;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawOpticalLinearVu(ctx, width, height, state);

      animId = window.requestAnimationFrame(drawOpticalFrame);
    };

    animId = window.requestAnimationFrame(drawOpticalFrame);
    return () => window.cancelAnimationFrame(animId);
  }, [activeMode.id, isVuDisabled, renderPart, analyser, isPlaying, useOrganicFallback, sensitivity, trackDuration, audioProfile]);

  useEffect(() => {
    if (isVuVisualizerMode(activeMode.id) || isStudioMode || renderPart === 'controls-only') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const bufferLength = analyser ? analyser.frequencyBinCount : 128;
    const freqArray = new Uint8Array(bufferLength);
    const waveArray = new Uint8Array(bufferLength);
    const sampleRate = analyser?.context?.sampleRate || 48000;
    const nyquist = sampleRate / 2;
    const rawBands = new Float32Array(64);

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
      ctx.clearRect(0, 0, width, height);

      // Consistent recessed smoked-glass display backdrop across all classic visualizers
      const stageBg = ctx.createLinearGradient(0, 0, 0, height);
      stageBg.addColorStop(0, '#0B0D12');
      stageBg.addColorStop(0.5, '#0D1017');
      stageBg.addColorStop(1, '#07080B');
      ctx.fillStyle = stageBg;
      ctx.fillRect(0, 0, width, height);

      const ambientGlow = ctx.createRadialGradient(
        width * 0.5,
        height * 0.54,
        4,
        width * 0.5,
        height * 0.54,
        Math.max(width * 0.55, height * 0.95)
      );
      ambientGlow.addColorStop(0, hexToRgba(effectivePalette.primary, isPlaying ? 0.13 : 0.055));
      ambientGlow.addColorStop(0.55, hexToRgba(effectivePalette.tertiary, isPlaying ? 0.055 : 0.02));
      ambientGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = ambientGlow;
      ctx.fillRect(0, 0, width, height);

      let hasSignal = false;
      const bridgeFrame =
        isPlaying && !useOrganicFallback && !analyser ? liveAudioBridge.getLatestFrame() : null;
      const analyserLive = Boolean(
        (analyser && analyser.context?.state !== 'closed') || bridgeFrame
      );
      const effectiveNyquist = bridgeFrame
        ? (bridgeFrame.sampleRate || 48000) / 2
        : nyquist;

      if (analyser && analyser.context?.state !== 'closed' && isPlaying && !useOrganicFallback) {
        analyser.getByteFrequencyData(freqArray);
        analyser.getByteTimeDomainData(waveArray);
        let peakByte = 0;
        let peakWave = 0;
        for (let i = 0; i < bufferLength; i += 2) {
          if (freqArray[i] > peakByte) peakByte = freqArray[i];
          const wDev = Math.abs(waveArray[i] - 128);
          if (wDev > peakWave) peakWave = wDev;
          if (peakByte > 8 || peakWave > 2) {
            hasSignal = true;
            break;
          }
        }
      } else if (bridgeFrame && bridgeFrame.freq.length > 0) {
        const copyLen = Math.min(bufferLength, bridgeFrame.freq.length);
        let peakByte = 0;
        let peakWave = 0;
        for (let i = 0; i < copyLen; i++) {
          const fv = bridgeFrame.freq[i] ?? 0;
          const wv = bridgeFrame.wave[i] ?? 128;
          freqArray[i] = fv;
          waveArray[i] = wv;
          if (fv > peakByte) peakByte = fv;
          const wDev = Math.abs(wv - 128);
          if (wDev > peakWave) peakWave = wDev;
        }
        hasSignal = peakByte > 8 || peakWave > 2;
      }

      // Responsive density: prevent overcrowded hairline bars on narrow phones
      const maxAdaptiveCount = Math.max(20, Math.floor(width / 9));
      const count = Math.min(barCount, 64, maxAdaptiveCount);
      const t = now * 0.001;
      const playbackSec = isPlaying
        ? Math.max(0, clockAnchorRef.current.baseTime + (now - clockAnchorRef.current.basePerf) * 0.001)
        : Math.max(0, clockAnchorRef.current.baseTime);
      const bars = smoothedBarsRef.current;
      const peaks = peakCapsRef.current;

      // Adapt upper frequency ceiling smoothly to active audio bandwidth (1.8 kHz - 11.5 kHz)
      // Full-spectrum tracks/radio stay at ~11.5 kHz; narrowband voices/synths never leave half the EQ empty
      const minFreq = 45;
      const absoluteMaxFreq = Math.min(11500, effectiveNyquist * 0.85);
      if (isPlaying && hasSignal && (analyser || bridgeFrame)) {
        const maxScanBin = Math.min(
          bufferLength - 1,
          Math.floor((absoluteMaxFreq / effectiveNyquist) * bufferLength)
        );
        let highestActiveBin = Math.floor((1800 / effectiveNyquist) * bufferLength);
        for (let b = maxScanBin; b > highestActiveBin; b--) {
          if (freqArray[b] >= 26) {
            highestActiveBin = b;
            break;
          }
        }
        const detectedMaxFreq = Math.min(
          absoluteMaxFreq,
          Math.max(1800, (highestActiveBin / bufferLength) * effectiveNyquist * 1.02)
        );
        const rate = detectedMaxFreq > effectiveMaxFreqRef.current ? 0.14 : 0.05;
        effectiveMaxFreqRef.current += (detectedMaxFreq - effectiveMaxFreqRef.current) * rate;
      } else {
        effectiveMaxFreqRef.current += (absoluteMaxFreq - effectiveMaxFreqRef.current) * 0.05;
      }
      const maxFreq = Math.max(1800, Math.min(absoluteMaxFreq, effectiveMaxFreqRef.current));

      let framePeak = 0.12;
      let frameMin = 1;

      if (isPlaying && hasSignal && (analyser || bridgeFrame)) {
        for (let i = 0; i < count; i++) {
          const fLow = minFreq * Math.pow(maxFreq / minFreq, i / count);
          const fHigh = minFreq * Math.pow(maxFreq / minFreq, (i + 1) / count);
          const bLowF = (fLow / effectiveNyquist) * bufferLength;
          const bHighF = (fHigh / effectiveNyquist) * bufferLength;

          let sampleVal = 0;
          if (bHighF - bLowF <= 1.25) {
            // Smooth linear interpolation between adjacent bins so sub-bass bars never clone each other
            const midBin = Math.min(bufferLength - 1.001, Math.max(1, (bLowF + bHighF) * 0.5));
            const i0 = Math.floor(midBin);
            const i1 = Math.min(bufferLength - 1, i0 + 1);
            const frac = midBin - i0;
            sampleVal = (freqArray[i0] * (1 - frac) + freqArray[i1] * frac) / 255;
          } else {
            const binStart = Math.max(1, Math.floor(bLowF));
            const binEnd = Math.min(bufferLength - 1, Math.ceil(bHighF));
            let maxBin = 0;
            let sumBin = 0;
            const span = binEnd - binStart + 1;
            for (let b = binStart; b <= binEnd; b++) {
              const v = freqArray[b];
              if (v > maxBin) maxBin = v;
              sumBin += v;
            }
            sampleVal = (maxBin * 0.65 + (sumBin / span) * 0.35) / 255;
          }

          // Perceptual pink-noise tilt: tames booming sub-bass and lifts vocal, mid & air shimmer
          const pos = i / Math.max(1, count - 1);
          const tilt = 0.55 + Math.pow(pos, 0.8) * 1.9;
          const tilted = Math.min(1, sampleVal * tilt);
          rawBands[i] = tilted;
          if (tilted > framePeak) framePeak = tilted;
          if (tilted < frameMin) frameMin = tilted;
        }
      }

      // Adaptive rolling peak envelope with slight headroom so hot radio and synth bass retain dynamic contour
      const targetPeak = framePeak * 1.06;
      rollingPeakRef.current = Math.max(
        0.26,
        targetPeak > rollingPeakRef.current
          ? rollingPeakRef.current * 0.62 + targetPeak * 0.38
          : rollingPeakRef.current * 0.992
      );
      const dynamicCeiling = rollingPeakRef.current;
      const noiseFloor = Math.min(0.025, frameMin * 0.4);

      const bpm = Math.max(48, Math.min(195, audioProfile?.tempo ?? 114));
      const energy = audioProfile?.energy ?? 0.64;
      const dance = audioProfile?.danceability ?? 0.6;
      const acoustic = audioProfile?.acousticness ?? 0.25;
      const instrumental = audioProfile?.instrumentalness ?? 0.15;
      const valence = audioProfile?.valence ?? 0.5;
      const loudnessDb = audioProfile?.loudnessDb ?? -7.5;
      const loudnessScale = Math.min(1.16, Math.max(0.45, (loudnessDb + 23) / 16.5));

      const beats = playbackSec * (bpm / 60);
      const beatInBar = Math.floor(beats) % 4;
      const barIndex = Math.floor(beats / 4);
      const sectionBar = barIndex % 16;
      // Realistic verse / pre-chorus / chorus / breakdown phrase contour locked to song position
      const sectionIntensity =
        sectionBar < 4
          ? 0.72
          : sectionBar < 7
            ? 0.86
            : sectionBar === 7
              ? 0.54 // brief pre-chorus breath
              : sectionBar < 14
                ? 1.04 // chorus peak
                : 0.78;
      const introGain = trackDuration > 24 ? Math.min(1, 0.28 + (playbackSec / 6.5) * 0.72) : 1;
      const outroGain =
        trackDuration > 24 && trackDuration - playbackSec < 8
          ? Math.max(0.25, (trackDuration - playbackSec) / 8)
          : 1;
      const phraseGain = sectionIntensity * introGain * outroGain * loudnessScale;

      const beatPhase = beats % 1;
      const kickAccent = beatInBar === 0 ? 1.0 : beatInBar === 2 ? 0.86 : 0.42;
      const kickEnv =
        Math.exp(-beatPhase * (5.2 + (1 - acoustic) * 2.4)) *
        kickAccent *
        (0.45 + dance * 0.55) *
        (1 - acoustic * 0.48);

      const snarePhase = (beats + 1) % 2; // hits on beats 2 and 4
      const snareEnv =
        Math.exp(-snarePhase * (7.5 + energy * 3.0)) * (0.38 + energy * 0.62);

      const hatPhase = (beats * 2 + 0.5) % 1;
      const hatEnv =
        Math.exp(-hatPhase * (9.5 + energy * 3.5)) *
        (0.28 + energy * 0.72) *
        (1 - acoustic * 0.42);

      let bassSum = 0;
      let midSum = 0;
      let highSum = 0;

      for (let i = 0; i < count; i++) {
        let targetLevel = 0.04;

        if (isPlaying) {
          if (analyserLive && !useOrganicFallback) {
            if (hasSignal && (analyser || bridgeFrame)) {
              const denom = Math.max(0.2, dynamicCeiling - noiseFloor);
              const normalized = Math.max(0, ((rawBands[i] - noiseFloor) / denom) * sensitivity);
              // Smooth soft-knee curve keeps quiet harmonics lively without flat-topping bass peaks
              const softKnee = normalized / (1 + 0.14 * normalized);
              const contrasted = Math.pow(softKnee, 0.78) * 0.94;
              targetLevel = Math.min(0.95, Math.max(0.05, contrasted));
            } else {
              // Real audio is connected and currently silent (intro/gap/lead-in): rest cleanly with the audio
              targetLevel = 0.04;
            }
          } else {
            // Track-synced multi-band transient model for DRM (Spotify without Live Tab Sync) or No-CORS streams
            const normPos = i / Math.max(1, count - 1);
            const bassWeight = Math.exp(-normPos * 4.2);
            const midBell = Math.exp(-Math.pow((normPos - 0.36) / 0.27, 2));
            const vocalFlow =
              (0.48 + 0.52 * Math.sin(beats * Math.PI * 0.5 + i * 0.34)) *
              (0.4 + 0.6 * Math.cos(beats * Math.PI * 1.25 - i * 0.21)) *
              (0.55 + (1 - instrumental) * 0.45);
            const melodicSpark =
              (0.5 + 0.5 * Math.sin(beats * Math.PI * (1.5 + valence) + i * 0.87)) *
              Math.pow(normPos, 1.1);

            const bassHit = kickEnv * (0.48 + energy * 0.48) * bassWeight;
            const midSnap = (snareEnv * 0.46 + vocalFlow * (0.28 + energy * 0.26)) * midBell;
            const airSparkle = (hatEnv * 0.44 + melodicSpark * 0.34 * energy) * Math.pow(normPos, 1.05);

            const combined = 0.05 + (bassHit + midSnap + airSparkle) * phraseGain;
            targetLevel = Math.min(0.95, Math.max(0.05, combined * Math.min(1.25, sensitivity)));
          }
        }

        const prev = bars[i] ?? 0.04;
        const alpha = targetLevel > prev ? 0.85 : 0.36;
        const next = prev + (targetLevel - prev) * alpha;
        bars[i] = next;

        if (next > (peaks[i] ?? 0)) {
          peaks[i] = next;
        } else {
          peaks[i] = Math.max(0.05, (peaks[i] ?? 0) - 0.009);
        }

        if (i < count * 0.25) bassSum += next;
        else if (i < count * 0.65) midSum += next;
        else highSum += next;
      }

      const bassEnergy = bassSum / Math.max(1, Math.floor(count * 0.25));
      const midEnergy = midSum / Math.max(1, Math.floor(count * 0.4));
      const highEnergy = highSum / Math.max(1, Math.ceil(count * 0.35));

      const isTall = height >= 130;
      const gradient = ctx.createLinearGradient(0, 0, width, 0);
      gradient.addColorStop(0, palette.tertiary);
      gradient.addColorStop(0.5, '#ffffff');
      gradient.addColorStop(1, palette.primary);

      if (activeMode.id === 'dot-wave') {
        const midY = height * 0.5;
        const motionPhase =
          analyserLive && !useOrganicFallback ? t * 2.35 : beats * 1.45;
        const colCount = Math.min(148, Math.max(76, Math.floor(width / 4)));
        const maxSwing = height * 0.44;
        const dotStepPx = 3.0;

        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        for (let c = 0; c < colCount; c++) {
          const p = c / Math.max(1, colCount - 1);
          const x = p * width;

          const bandPos = p * (count - 1);
          const b0 = Math.floor(bandPos);
          const b1 = Math.min(count - 1, b0 + 1);
          const frac = bandPos - b0;
          const bandVal = bars[b0] * (1 - frac) + bars[b1] * frac;
          const peakVal = peaks[b0] * (1 - frac) + peaks[b1] * frac;
          const localDrive = bandVal * 0.8 + peakVal * 0.2;

          // Smooth taper at far left & far right edges resolving into a crisp dotted line
          const leftFade = Math.min(1, p / 0.1);
          const rightFade = Math.min(1, (1 - p) / 0.1);
          const edgeMask = Math.pow(leftFade * rightFade, 0.72);
          const centerSwell = 0.52 + 0.62 * Math.sin(p * Math.PI);

          let liveWave = 0;
          if (isPlaying && hasSignal && analyser) {
            const wIdx = Math.floor(p * Math.min(360, bufferLength - 1));
            liveWave = ((waveArray[wIdx] - 128) / 128) * (0.38 + localDrive * 0.42);
          }

          const activeAmp = isPlaying
            ? (0.16 + localDrive * 0.84) * edgeMask * centerSwell
            : 0.04 * edgeMask;

          // Primary twisted interference ribbon (front & back crests weaving in 3D space)
          const carrier1A =
            Math.sin(p * Math.PI * 7.2 - motionPhase) * 0.72 +
            Math.cos(p * Math.PI * 3.1 + motionPhase * 0.55) * 0.28 +
            liveWave;
          const carrier1B =
            Math.sin(p * Math.PI * 7.2 - motionPhase + 1.45 + bassEnergy * 0.65) * 0.58 -
            Math.sin(p * Math.PI * 2.8 - motionPhase * 0.4) * 0.22;

          // Secondary harmonic wave curtain intersecting around the upper/lower crests
          const carrier2A =
            Math.sin(p * Math.PI * 5.4 + motionPhase * 0.78 + 0.7) * 0.64 +
            liveWave * 0.6;
          const carrier2B =
            Math.sin(p * Math.PI * 5.4 + motionPhase * 0.78 + 2.25) * 0.52;

          const [r, g, b] = sampleDotWaveColor(p);
          const pairs: [number, number, number][] = [
            [
              midY + Math.max(-1.02, Math.min(1.02, carrier1A)) * activeAmp * maxSwing,
              midY + Math.max(-1.02, Math.min(1.02, carrier1B)) * activeAmp * maxSwing,
              1.0,
            ],
            [
              midY + Math.max(-1.02, Math.min(1.02, carrier2A)) * activeAmp * maxSwing * (0.76 + midEnergy * 0.24),
              midY + Math.max(-1.02, Math.min(1.02, carrier2B)) * activeAmp * maxSwing * (0.76 + highEnergy * 0.24),
              0.68,
            ],
          ];

          if (isTall) {
            const carrier3A =
              Math.sin(p * Math.PI * 9.6 - motionPhase * 1.15 + 1.1) * 0.48 +
              liveWave * 0.45;
            const carrier3B =
              Math.cos(p * Math.PI * 8.4 + motionPhase * 0.92) * 0.42;
            pairs.push([
              midY + Math.max(-1.02, Math.min(1.02, carrier3A)) * activeAmp * maxSwing * (0.62 + highEnergy * 0.34),
              midY + Math.max(-1.02, Math.min(1.02, carrier3B)) * activeAmp * maxSwing * (0.58 + bassEnergy * 0.32),
              0.45,
            ]);

            // Subtle dotted horizontal reference rails for the taller VU-matched field
            if (c % 2 === 0) {
              const railAlpha = isPlaying ? 0.14 : 0.08;
              ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${railAlpha})`;
              const railOffset = height * 0.28;
              ctx.beginPath();
              ctx.arc(x, midY - railOffset, 0.85, 0, Math.PI * 2);
              ctx.arc(x, midY + railOffset, 0.85, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Base horizontal dotted axis visible at edge tails and subtle spine
          if (edgeMask < 0.92 || !isPlaying) {
            const spineAlpha = isPlaying ? 0.55 * (1 - edgeMask * 0.65) : 0.42;
            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${spineAlpha})`;
            ctx.beginPath();
            ctx.arc(x, midY, width < 420 ? 1.1 : 1.25, 0, Math.PI * 2);
            ctx.fill();
          }

          for (let layerIdx = 0; layerIdx < pairs.length; layerIdx++) {
            const [yStart, yEnd, layerWeight] = pairs[layerIdx];
            const span = Math.abs(yEnd - yStart);
            const steps = Math.max(1, Math.round(span / dotStepPx));

            for (let s = 0; s <= steps; s++) {
              const tDot = steps === 0 ? 0.5 : s / steps;
              const y = yStart + (yEnd - yStart) * tDot;
              // Dots right on the outer crest ridges glow brighter & crisp; interior curtain dots soften subtly
              const edgeBoost = Math.pow(Math.abs(tDot * 2 - 1), 1.65);
              const baseAlpha = isPlaying
                ? (0.16 + localDrive * 0.34 + edgeBoost * (0.48 + localDrive * 0.3)) * layerWeight
                : 0.2 * layerWeight;
              const dotRadius =
                (width < 420 ? 0.8 : 0.92) + edgeBoost * (isPlaying ? 0.45 + localDrive * 0.25 : 0.18);

              ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${Math.min(0.98, baseAlpha)})`;
              ctx.beginPath();
              ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        ctx.restore();
      } else if (activeMode.id === 'melody-spectrum') {
        const midY = height * 0.5;
        const motionPhase =
          analyserLive && !useOrganicFallback ? t * 2.1 : beats * 1.35;

        const spectrumGrad = ctx.createLinearGradient(0, 0, width, 0);
        for (const stop of SPECTRUM_STOPS) {
          spectrumGrad.addColorStop(stop.pos, stop.hex);
        }

        // Layer 1: Symmetrical fine vertical spectral light needles
        const needleCount = Math.min(132, Math.max(68, Math.floor(width / 4.2)));
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.lineWidth = 0.9;

        for (let n = 0; n < needleCount; n++) {
          const p = n / Math.max(1, needleCount - 1);
          const x = p * width;
          const bandPos = p * (count - 1);
          const b0 = Math.floor(bandPos);
          const b1 = Math.min(count - 1, b0 + 1);
          const frac = bandPos - b0;
          const bandVal = bars[b0] * (1 - frac) + bars[b1] * frac;
          const peakVal = peaks[b0] * (1 - frac) + peaks[b1] * frac;

          // Multi-peak acoustic envelope mirroring crisp needle tufts across low, vocal, and air bands
          const fineShimmer =
            0.68 +
            0.32 *
              Math.abs(
                Math.sin(p * 43 + motionPhase * 0.85) *
                  Math.cos(p * 19 - motionPhase * 0.4)
              );
          const combinedEnergy = bandVal * 0.78 + peakVal * 0.22;
          const needleAmp = isPlaying
            ? Math.max(0.08, Math.min(1, combinedEnergy * fineShimmer * 1.08))
            : 0.08 + 0.06 * Math.abs(Math.sin(p * 27 + t * 0.5));
          const halfH = needleAmp * (height * 0.47);
          const topY = midY - halfH;
          const botY = midY + halfH;

          const vGrad = ctx.createLinearGradient(x, topY, x, botY);
          const coreAlpha = isPlaying ? 0.34 + combinedEnergy * 0.62 : 0.16;
          vGrad.addColorStop(0, sampleSpectrumRgba(p, 0));
          vGrad.addColorStop(0.28, sampleSpectrumRgba(p, coreAlpha * 0.55));
          vGrad.addColorStop(0.5, sampleSpectrumRgba(p, Math.min(0.95, coreAlpha)));
          vGrad.addColorStop(0.72, sampleSpectrumRgba(p, coreAlpha * 0.55));
          vGrad.addColorStop(1, sampleSpectrumRgba(p, 0));

          ctx.strokeStyle = vGrad;
          ctx.beginPath();
          ctx.moveTo(x, topY);
          ctx.lineTo(x, botY);
          ctx.stroke();
        }

        // Helper for undulating staff spine Y across horizontal coordinate p in [0, 1]
        const computeStaffY = (p: number, strandOffsetNorm: number): number => {
          const bandPos = Math.min(count - 1.001, Math.max(0, p * (count - 1)));
          const b0 = Math.floor(bandPos);
          const b1 = Math.min(count - 1, b0 + 1);
          const bandVal = bars[b0] * (1 - (bandPos - b0)) + bars[b1] * (bandPos - b0);

          let waveOffset = 0;
          if (isPlaying && hasSignal && analyser) {
            const wIdx = Math.floor(p * Math.min(360, bufferLength - 1));
            waveOffset = ((waveArray[wIdx] - 128) / 128) * (0.28 + bandVal * 0.32);
          }

          const primaryWave =
            Math.sin(p * Math.PI * 3.6 - motionPhase + strandOffsetNorm * 0.38) *
            (0.22 + bandVal * 0.46 + bassEnergy * 0.16);
          const secondaryWave =
            Math.cos(p * Math.PI * 6.2 + motionPhase * 0.72 - strandOffsetNorm * 0.24) *
            (0.08 + midEnergy * 0.24);
          const edgeEnvelope = 0.42 + 0.58 * Math.sin(p * Math.PI);
          const displacement = (primaryWave + secondaryWave + waveOffset) * edgeEnvelope;
          const activeGain = isPlaying ? 1 : 0.22;

          return midY + displacement * (height * 0.34) * activeGain;
        };

        // Layer 2: Soft glowing bokeh orbs drifting behind the musical staff
        const orbCount = isTall ? 16 : 9;
        for (let o = 0; o < orbCount; o++) {
          const op = (o + 0.5) / orbCount;
          const ox = op * width;
          const oy =
            computeStaffY(op, 0) +
            Math.sin(motionPhase * 0.7 + o * 1.9) * (height * 0.14);
          const orbRadius = (isPlaying ? 4 + highEnergy * 5.5 : 3) * (width < 420 ? 0.85 : 1);
          const orbGrad = ctx.createRadialGradient(ox, oy, 0, ox, oy, orbRadius);
          const orbAlpha = isPlaying ? 0.24 + midEnergy * 0.28 : 0.08;
          orbGrad.addColorStop(0, `rgba(255, 255, 255, ${orbAlpha})`);
          orbGrad.addColorStop(0.45, sampleSpectrumRgba(op, orbAlpha * 0.75));
          orbGrad.addColorStop(1, sampleSpectrumRgba(op, 0));
          ctx.fillStyle = orbGrad;
          ctx.beginPath();
          ctx.arc(ox, oy, orbRadius, 0, Math.PI * 2);
          ctx.fill();
        }

        if (isTall) {
          // Subtle upper & lower treble-sparkle halo row filling the taller stage
          const sparkleCount = 24;
          for (let sp = 0; sp < sparkleCount; sp++) {
            const spP = ((sp + 0.4) / sparkleCount + motionPhase * 0.012) % 1;
            const spX = spP * width;
            const bandIdx = Math.min(count - 1, Math.floor(spP * (count - 1)));
            const spDrive = bars[bandIdx] ?? 0;
            const dir = sp % 2 === 0 ? -1 : 1;
            const spY =
              midY +
              dir * (height * 0.34 + Math.sin(motionPhase * 1.6 + sp * 2.1) * 5);
            const spAlpha = isPlaying ? 0.22 + spDrive * 0.45 : 0.08;
            ctx.fillStyle = sampleSpectrumRgba(spP, spAlpha);
            ctx.beginPath();
            ctx.arc(spX, spY, 1.3 + spDrive * 0.9, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Layer 3: Multi-strand flowing musical staff wave ribbon (10 parallel curves)
        const strandCount = 10;
        const staffSteps = Math.min(96, Math.max(52, Math.floor(width / 6)));
        const strandSpacing = 1.35 + (isPlaying ? bassEnergy * 0.45 : 0);

        ctx.strokeStyle = spectrumGrad;
        for (let s = 0; s < strandCount; s++) {
          const normS = (s - (strandCount - 1) * 0.5) / ((strandCount - 1) * 0.5);
          const centerBias = 1 - Math.abs(normS) * 0.55;
          ctx.lineWidth = s === 0 || s === strandCount - 1 ? 0.9 : 0.7;
          ctx.globalAlpha = isPlaying
            ? (0.28 + midEnergy * 0.45) * centerBias + 0.14
            : 0.16 * centerBias;

          ctx.beginPath();
          for (let step = 0; step <= staffSteps; step++) {
            const p = step / staffSteps;
            const x = p * width;
            const pinch = 0.72 + 0.42 * Math.sin(p * Math.PI * 2.5 + motionPhase * 0.5 + normS * 0.35);
            const y = computeStaffY(p, normS) + normS * strandSpacing * 4.2 * pinch;
            if (step === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }

        // Layer 4: Audio-reactive floating musical notes riding the wave
        ctx.globalCompositeOperation = 'source-over';
        const noteScaleBase = width < 420 ? 0.74 : 0.85;

        for (let idx = 0; idx < MELODY_NOTE_SPECS.length; idx++) {
          const spec = MELODY_NOTE_SPECS[idx];
          const p = Math.max(
            0.03,
            Math.min(0.97, spec.pBase + Math.sin(motionPhase * 0.28 + spec.phase) * 0.012)
          );
          const x = p * width;

          const bandPos = Math.min(count - 1.001, Math.max(0, p * (count - 1)));
          const b0 = Math.floor(bandPos);
          const b1 = Math.min(count - 1, b0 + 1);
          const localEnergy = bars[b0] * (1 - (bandPos - b0)) + bars[b1] * (bandPos - b0);

          const spineY = computeStaffY(p, 0);
          const bounceY = isPlaying
            ? -localEnergy * (height * 0.14) + Math.sin(motionPhase * 1.15 + spec.phase) * 2.2
            : 0;
          const noteY = Math.max(
            10,
            Math.min(height - 10, spineY + spec.offsetY * (height / 80) + bounceY)
          );

          const noteAlpha = isPlaying ? Math.min(1, 0.56 + localEnergy * 0.44) : 0.28;
          const highlightAlpha = isPlaying ? Math.min(0.9, localEnergy * 0.92) : 0.1;
          const color = sampleSpectrumRgba(p, noteAlpha);
          const sc = spec.scale * noteScaleBase;
          const rx = 3.0 * sc;
          const ry = 2.1 * sc;
          const stemDir = spec.stemUp ? -1 : 1;
          const stemH = 12.5 * sc;

          if (spec.kind === 'beamed') {
            const dx = 8.4 * sc;
            const dy = (spec.stemUp ? -2.2 : 2.2) * sc;
            const x1 = x - dx * 0.5;
            const y1 = noteY;
            const x2 = x + dx * 0.5;
            const y2 = Math.max(12, Math.min(height - 12, noteY + dy));

            drawMusicalNoteHead(ctx, x1, y1, rx, ry, false, color, highlightAlpha);
            drawMusicalNoteHead(ctx, x2, y2, rx, ry, false, color, highlightAlpha);

            const stemX1 = spec.stemUp ? x1 + rx * 0.85 : x1 - rx * 0.85;
            const stemX2 = spec.stemUp ? x2 + rx * 0.85 : x2 - rx * 0.85;
            const tipY1 = Math.max(4, Math.min(height - 4, y1 + stemDir * stemH));
            const tipY2 = Math.max(4, Math.min(height - 4, y2 + stemDir * stemH));

            ctx.strokeStyle = color;
            ctx.lineWidth = 1.25 * sc;
            ctx.beginPath();
            ctx.moveTo(stemX1, y1);
            ctx.lineTo(stemX1, tipY1);
            ctx.moveTo(stemX2, y2);
            ctx.lineTo(stemX2, tipY2);
            ctx.stroke();

            // Double connecting beam
            ctx.lineWidth = 2.1 * sc;
            ctx.beginPath();
            ctx.moveTo(stemX1, tipY1);
            ctx.lineTo(stemX2, tipY2);
            ctx.stroke();

            ctx.lineWidth = 1.4 * sc;
            ctx.beginPath();
            ctx.moveTo(stemX1, tipY1 - stemDir * 3.1 * sc);
            ctx.lineTo(stemX2, tipY2 - stemDir * 3.1 * sc);
            ctx.stroke();
          } else {
            const isHollow = spec.kind === 'half';
            drawMusicalNoteHead(ctx, x, noteY, rx, ry, isHollow, color, highlightAlpha);

            const stemX = spec.stemUp ? x + rx * 0.85 : x - rx * 0.85;
            const tipY = Math.max(4, Math.min(height - 4, noteY + stemDir * stemH));
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.25 * sc;
            ctx.beginPath();
            ctx.moveTo(stemX, noteY);
            ctx.lineTo(stemX, tipY);
            ctx.stroke();

            if (spec.kind === 'eighth') {
              ctx.beginPath();
              ctx.moveTo(stemX, tipY);
              ctx.quadraticCurveTo(
                stemX + 5.8 * sc,
                tipY - stemDir * 4.2 * sc,
                stemX + 4.2 * sc,
                tipY - stemDir * 8.6 * sc
              );
              ctx.stroke();
            }
          }
        }

        ctx.restore();
      } else if (activeMode.id === 'pill-spectrum') {
        const padX = width < 400 ? 6 : 10;
        const innerWidth = Math.max(20, width - padX * 2);
        const gap = width < 400 ? 3 : 3.5;
        const barWidth = Math.max(2.5, (innerWidth - gap * (count - 1)) / count);
        const usableHeight = isTall ? height * 0.68 : height - 14;
        const midY = height * 0.5;

        if (isTall) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, midY);
          ctx.lineTo(width, midY);
          ctx.moveTo(0, midY - height * 0.36);
          ctx.lineTo(width, midY - height * 0.36);
          ctx.moveTo(0, midY + height * 0.36);
          ctx.lineTo(width, midY + height * 0.36);
          ctx.stroke();
        }

        for (let i = 0; i < count; i++) {
          const val = bars[i];
          const barHeight = Math.max(4, val * usableHeight);
          const x = padX + i * (barWidth + gap);
          const y = (height - barHeight) * 0.5;

          ctx.fillStyle = gradient;
          ctx.globalAlpha = isPlaying ? 0.42 + val * 0.58 : 0.2;
          ctx.beginPath();
          drawRoundedRect(ctx, x, y, barWidth, barHeight, barWidth / 2);
          ctx.fill();

          if (isPlaying && peaks[i] > val + 0.04) {
            const peakH = Math.max(4, peaks[i] * usableHeight);
            const peakTopY = Math.max(2, (height - peakH) * 0.5 - 3);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
            ctx.globalAlpha = 0.75;
            ctx.beginPath();
            drawRoundedRect(ctx, x, peakTopY, barWidth, 2, 1);
            ctx.fill();

            if (isTall) {
              const peakBotY = Math.min(height - 4, (height + peakH) * 0.5 + 1);
              ctx.beginPath();
              drawRoundedRect(ctx, x, peakBotY, barWidth, 2, 1);
              ctx.fill();

              // Outer harmonic peak dots
              const dotR = Math.min(1.6, barWidth * 0.25);
              ctx.globalAlpha = 0.45;
              ctx.beginPath();
              ctx.arc(x + barWidth * 0.5, Math.max(2, peakTopY - 5), dotR, 0, Math.PI * 2);
              ctx.arc(x + barWidth * 0.5, Math.min(height - 2, peakBotY + 7), dotR, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      } else if (activeMode.id === 'harmonic-ribbon') {
        const midY = height * 0.5;
        let maxRibbonWave = 0.04;
        if (hasSignal && analyser) {
          for (let i = 0; i < Math.min(bufferLength, 768); i += 2) {
            const abs = Math.abs(waveArray[i] - 128) / 128;
            if (abs > maxRibbonWave) maxRibbonWave = abs;
          }
          rollingWaveAmpRef.current = Math.max(
            0.045,
            maxRibbonWave > rollingWaveAmpRef.current
              ? rollingWaveAmpRef.current * 0.55 + maxRibbonWave * 0.45
              : rollingWaveAmpRef.current * 0.96
          );
        }
        const waveGain = 0.72 / Math.max(0.045, rollingWaveAmpRef.current);

        const layers = [
          {
            color: palette.tertiary,
            amp: (isPlaying ? 0.26 + bassEnergy * 0.74 : 0.09) * (height * 0.45),
            bandOffset: 0,
            waveShift: 0,
            freqCycles: 3.2,
            speed: 2.4,
            alpha: isPlaying ? 0.65 + bassEnergy * 0.3 : 0.2,
          },
          {
            color: palette.primary,
            amp: (isPlaying ? 0.24 + midEnergy * 0.76 : 0.07) * (height * 0.42),
            bandOffset: 0.18,
            waveShift: 140,
            freqCycles: 4.5,
            speed: -3.1,
            alpha: isPlaying ? 0.68 + midEnergy * 0.3 : 0.22,
          },
          {
            color: '#ffffff',
            amp: (isPlaying ? 0.22 + highEnergy * 0.78 : 0.05) * (height * 0.38),
            bandOffset: 0.36,
            waveShift: 280,
            freqCycles: 5.8,
            speed: 3.9,
            alpha: isPlaying ? 0.72 + highEnergy * 0.28 : 0.24,
          },
        ];

        if (isTall) {
          layers.push(
            {
              color: palette.secondary,
              amp: (isPlaying ? 0.2 + bassEnergy * 0.65 : 0.06) * (height * 0.34),
              bandOffset: 0.54,
              waveShift: 95,
              freqCycles: 7.4,
              speed: -4.4,
              alpha: isPlaying ? 0.48 + bassEnergy * 0.26 : 0.14,
            },
            {
              color: palette.tertiary,
              amp: (isPlaying ? 0.18 + highEnergy * 0.68 : 0.05) * (height * 0.3),
              bandOffset: 0.72,
              waveShift: 210,
              freqCycles: 9.1,
              speed: 5.1,
              alpha: isPlaying ? 0.42 + highEnergy * 0.28 : 0.12,
            }
          );
        }

        ctx.save();
        if (isTall) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, midY - height * 0.26);
          ctx.lineTo(width, midY - height * 0.26);
          ctx.moveTo(0, midY + height * 0.26);
          ctx.lineTo(width, midY + height * 0.26);
          ctx.stroke();
        }
        ctx.globalCompositeOperation = 'screen';

        layers.forEach((layer, layerIdx) => {
          ctx.beginPath();
          const steps = 84;
          for (let s = 0; s <= steps; s++) {
            const p = s / steps;
            const x = p * width;
            const envelope = Math.sin(p * Math.PI);
            const bandPos = Math.min(
              count - 1.001,
              Math.max(0, ((p + layer.bandOffset) % 1) * (count - 1))
            );
            const b0 = Math.floor(bandPos);
            const b1 = Math.min(count - 1, b0 + 1);
            const bandEnergy = bars[b0] * (1 - (bandPos - b0)) + bars[b1] * (bandPos - b0);

            const carrier = Math.sin(
              p * Math.PI * layer.freqCycles +
                (analyserLive && !useOrganicFallback ? t * layer.speed : beats * (layerIdx % 2 === 0 ? 1.8 : -2.2)) +
                layerIdx * 1.4
            );
            let wavePush = carrier * (analyserLive && !useOrganicFallback ? bandEnergy * 0.45 : 0.28 + bandEnergy * 0.72);
            if (isPlaying && hasSignal && analyser) {
              const wIdx = (Math.floor(p * Math.min(480, bufferLength - 1)) + layer.waveShift) % bufferLength;
              const liveSample = Math.max(
                -1,
                Math.min(1, ((waveArray[wIdx] - 128) / 128) * waveGain * 0.8)
              );
              wavePush = carrier * (0.22 + bandEnergy * 0.42) + liveSample * 0.62;
            }

            const y = midY + wavePush * layer.amp * envelope;

            if (s === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }

          ctx.strokeStyle = layer.color;
          ctx.globalAlpha = Math.min(1, layer.alpha);
          ctx.lineWidth = 2.2;
          ctx.shadowBlur = isPlaying ? 12 : 0;
          ctx.shadowColor = layer.color;
          ctx.stroke();

          ctx.lineTo(width, midY);
          ctx.lineTo(0, midY);
          ctx.closePath();
          const fillGrad = ctx.createLinearGradient(0, 0, 0, height);
          fillGrad.addColorStop(0, hexToRgba(layer.color, isPlaying ? 0.22 : 0.05));
          fillGrad.addColorStop(0.5, hexToRgba(layer.color, isPlaying ? 0.03 : 0.01));
          fillGrad.addColorStop(1, hexToRgba(layer.color, isPlaying ? 0.22 : 0.05));
          ctx.fillStyle = fillGrad;
          ctx.shadowBlur = 0;
          ctx.fill();
        });

        ctx.restore();
      } else if (activeMode.id === 'oscilloscope') {
        const midY = height * 0.5;

        if (isTall) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let hDiv = 1; hDiv < 4; hDiv++) {
            const gy = (hDiv / 4) * height;
            ctx.moveTo(0, gy);
            ctx.lineTo(width, gy);
          }
          for (let vDiv = 1; vDiv < 8; vDiv++) {
            const gx = (vDiv / 8) * width;
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, height);
          }
          ctx.stroke();
        }

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(width, midY);
        ctx.stroke();

        ctx.beginPath();
        const points = 200;
        const windowSamples = Math.min(bufferLength - 2, Math.max(320, Math.round(sampleRate * 0.016)));
        let zeroOffset = 0;
        let maxWaveAbs = 0.04;

        if (hasSignal && analyser) {
          for (let z = 1; z < Math.min(256, bufferLength - windowSamples); z++) {
            if (waveArray[z - 1] < 128 && waveArray[z] >= 128) {
              zeroOffset = z;
              break;
            }
          }
          for (let i = zeroOffset; i < Math.min(bufferLength, zeroOffset + windowSamples); i += 2) {
            const abs = Math.abs(waveArray[i] - 128) / 128;
            if (abs > maxWaveAbs) maxWaveAbs = abs;
          }
          rollingWaveAmpRef.current = Math.max(
            0.04,
            maxWaveAbs > rollingWaveAmpRef.current
              ? rollingWaveAmpRef.current * 0.5 + maxWaveAbs * 0.5
              : rollingWaveAmpRef.current * 0.96
          );
        }

        const autoGain = 0.8 / Math.max(0.04, rollingWaveAmpRef.current);
        const tracePts: { x: number; y: number }[] = [];

        for (let i = 0; i <= points; i++) {
          const p = i / points;
          const x = p * width;
          let normalized = 0;

          if (isPlaying) {
            if (analyserLive && !useOrganicFallback) {
              if (hasSignal && analyser) {
                const span = Math.max(1, Math.min(bufferLength - zeroOffset - 2, windowSamples));
                const exactIdx = zeroOffset + p * span;
                const i0 = Math.floor(exactIdx);
                const i1 = Math.min(bufferLength - 1, i0 + 1);
                const frac = exactIdx - i0;
                const interp = waveArray[i0] * (1 - frac) + waveArray[i1] * frac;
                normalized = ((interp - 128) / 128) * autoGain * Math.min(1.4, sensitivity);
              }
            } else {
              const envelope = Math.sin(p * Math.PI);
              normalized =
                (Math.sin(p * 20 + beats * Math.PI * 2.2) * (0.14 + bassEnergy * 0.64) +
                  Math.sin(p * 42 - beats * Math.PI * 3.5) * (0.1 + midEnergy * 0.42) +
                  Math.cos(p * 74 + beats * Math.PI * 5.0) * (highEnergy * 0.24)) *
                envelope;
            }
          } else {
            normalized = Math.sin(p * Math.PI * 4 + t * 1.2) * 0.025;
          }

          const clamped = Math.max(-0.92, Math.min(0.92, normalized));
          const y = midY + clamped * (height * 0.45);
          tracePts.push({ x, y });
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        ctx.strokeStyle = gradient;
        ctx.globalAlpha = isPlaying ? 0.96 : 0.35;
        ctx.lineWidth = 2.0;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.shadowBlur = isPlaying ? 14 : 0;
        ctx.shadowColor = palette.primary;
        ctx.stroke();
        ctx.shadowBlur = 0;

        if (isTall && tracePts.length > 2) {
          ctx.beginPath();
          const phaseShift = 6;
          for (let i = 0; i < tracePts.length; i++) {
            const shifted = tracePts[(i + phaseShift) % tracePts.length];
            const echoY = midY + (shifted.y - midY) * 0.62;
            if (i === 0) ctx.moveTo(tracePts[i].x, echoY);
            else ctx.lineTo(tracePts[i].x, echoY);
          }
          ctx.strokeStyle = palette.tertiary;
          ctx.globalAlpha = isPlaying ? 0.35 : 0.14;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      } else if (activeMode.id === 'aurora-mirrors') {
        const midY = height * 0.5;
        const pts: { x: number; topY: number; botY: number }[] = [];

        for (let i = 0; i < count; i++) {
          const p = i / Math.max(1, count - 1);
          const x = p * width;
          const amp = bars[i] * (height * 0.46);
          pts.push({
            x,
            topY: midY - Math.max(2, amp),
            botY: midY + Math.max(2, amp),
          });
        }

        const auroraGrad = ctx.createLinearGradient(0, 0, 0, height);
        auroraGrad.addColorStop(0, hexToRgba(palette.tertiary, isPlaying ? 0.8 : 0.22));
        auroraGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.25)');
        auroraGrad.addColorStop(1, hexToRgba(palette.primary, isPlaying ? 0.8 : 0.22));

        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].topY);
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const cx = (prev.x + curr.x) * 0.5;
          ctx.quadraticCurveTo(prev.x, prev.topY, cx, (prev.topY + curr.topY) * 0.5);
        }
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].topY);

        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].botY);
        for (let i = pts.length - 2; i >= 0; i--) {
          const prev = pts[i + 1];
          const curr = pts[i];
          const cx = (prev.x + curr.x) * 0.5;
          ctx.quadraticCurveTo(prev.x, prev.botY, cx, (prev.botY + curr.botY) * 0.5);
        }
        ctx.lineTo(pts[0].x, pts[0].botY);
        ctx.closePath();

        ctx.fillStyle = auroraGrad;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].topY);
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const cx = (prev.x + curr.x) * 0.5;
          ctx.quadraticCurveTo(prev.x, prev.topY, cx, (prev.topY + curr.topY) * 0.5);
        }
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].topY);

        ctx.moveTo(pts[0].x, pts[0].botY);
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const cx = (prev.x + curr.x) * 0.5;
          ctx.quadraticCurveTo(prev.x, prev.botY, cx, (prev.botY + curr.botY) * 0.5);
        }
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].botY);

        ctx.strokeStyle = gradient;
        ctx.globalAlpha = isPlaying ? 0.94 : 0.3;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        if (isTall) {
          // Inner high-frequency mirrored aurora silhouette
          const innerPts = pts.map((pt, idx) => {
            const p = idx / Math.max(1, pts.length - 1);
            const hf = Math.abs(Math.sin(p * 18 + t * 1.4)) * 0.22 + 0.42;
            const innerAmp = (midY - pt.topY) * hf;
            return {
              x: pt.x,
              topY: midY - Math.max(2, innerAmp),
              botY: midY + Math.max(2, innerAmp),
            };
          });

          ctx.beginPath();
          ctx.moveTo(innerPts[0].x, innerPts[0].topY);
          for (let i = 1; i < innerPts.length; i++) {
            const prev = innerPts[i - 1];
            const curr = innerPts[i];
            ctx.quadraticCurveTo(prev.x, prev.topY, (prev.x + curr.x) * 0.5, (prev.topY + curr.topY) * 0.5);
          }
          ctx.lineTo(innerPts[innerPts.length - 1].x, innerPts[innerPts.length - 1].topY);
          ctx.lineTo(innerPts[innerPts.length - 1].x, innerPts[innerPts.length - 1].botY);
          for (let i = innerPts.length - 2; i >= 0; i--) {
            const prev = innerPts[i + 1];
            const curr = innerPts[i];
            ctx.quadraticCurveTo(prev.x, prev.botY, (prev.x + curr.x) * 0.5, (prev.botY + curr.botY) * 0.5);
          }
          ctx.closePath();
          ctx.fillStyle = hexToRgba(palette.secondary, isPlaying ? 0.28 : 0.08);
          ctx.globalAlpha = 1;
          ctx.fill();

          // 24 subtle drifting ambient starlight dust motes
          for (let m = 0; m < 24; m++) {
            const mp = ((m + 0.5) / 24 + t * 0.014) % 1;
            const mx = mp * width;
            const zone = m % 2 === 0 ? 0.14 : 0.86;
            const my = height * zone + Math.sin(t * 1.2 + m * 1.9) * (height * 0.08);
            ctx.fillStyle = '#ffffff';
            ctx.globalAlpha = isPlaying ? 0.18 + highEnergy * 0.35 : 0.08;
            ctx.beginPath();
            ctx.arc(mx, my, 1.0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (activeMode.id === 'pulse-matrix') {
        const padX = width < 400 ? 6 : 10;
        const padY = isTall ? 8 : 6;
        const innerWidth = Math.max(20, width - padX * 2);
        const innerHeight = Math.max(16, height - padY * 2);
        const columns = Math.min(30, Math.max(16, Math.floor(innerWidth / 15)), count);
        const colGap = width < 400 ? 3.5 : 4.5;
        const colWidth = Math.max(5, (innerWidth - colGap * (columns - 1)) / columns);
        const rows = Math.max(8, Math.round(innerHeight / 11));
        const rowGap = 2.5;
        const cellHeight = (innerHeight - rowGap * (rows - 1)) / rows;

        for (let c = 0; c < columns; c++) {
          const mappedIdx = Math.floor((c / columns) * count);
          const level = bars[mappedIdx];
          const peakRow = Math.min(rows - 1, Math.floor(peaks[mappedIdx] * rows));
          const activeRows = isPlaying ? Math.max(1, Math.round(level * rows)) : 0;
          const x = padX + c * (colWidth + colGap);

          for (let r = 0; r < rows; r++) {
            const y = height - padY - (r + 1) * cellHeight - r * rowGap;
            const isLit = r < activeRows;
            const isPeak = isPlaying && r === peakRow && peakRow >= activeRows;

            if (isLit) {
              ctx.fillStyle = gradient;
              ctx.globalAlpha = 0.42 + (r / rows) * 0.58;
            } else if (isPeak) {
              ctx.fillStyle = '#ffffff';
              ctx.globalAlpha = 0.92;
            } else {
              ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
              ctx.globalAlpha = 1;
            }

            ctx.beginPath();
            drawRoundedRect(ctx, x, y, colWidth, cellHeight, 2);
            ctx.fill();
          }
        }
      } else if (activeMode.id === 'spectrum-grid') {
        const padX = width < 400 ? 6 : 10;
        const padBottom = isTall ? 8 : 5;
        const innerWidth = Math.max(20, width - padX * 2);
        const columns = Math.min(34, Math.max(18, Math.floor(innerWidth / 17)), count);
        const colGap = width < 400 ? 2.5 : 3;
        const colWidth = Math.max(4, (innerWidth - colGap * (columns - 1)) / columns);
        const topPad = isTall ? 10 : 7;
        const usableH = Math.max(16, height - topPad - padBottom);
        const rows = Math.max(12, Math.round(usableH / 6.5));
        const rowGap = 1.4;
        const cellHeight = (usableH - rowGap * (rows - 1)) / rows;

        if (isTall) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (const frac of [0.25, 0.5, 0.75]) {
            const ry = topPad + usableH * frac;
            ctx.moveTo(padX, ry);
            ctx.lineTo(width - padX, ry);
          }
          ctx.stroke();
        }

        // Segmented full-spectrum bars with faint unlit grid matrix & upward peak flares
        for (let c = 0; c < columns; c++) {
          const p = c / Math.max(1, columns - 1);
          const bandPos = p * (count - 1);
          const b0 = Math.floor(bandPos);
          const b1 = Math.min(count - 1, b0 + 1);
          const frac = bandPos - b0;
          const level = bars[b0] * (1 - frac) + bars[b1] * frac;
          const peakLevel = peaks[b0] * (1 - frac) + peaks[b1] * frac;

          const activeRows = isPlaying ? Math.max(1, Math.round(level * rows)) : 1;
          const peakRow = isPlaying ? Math.min(rows - 1, Math.round(peakLevel * rows)) : 0;
          const x = padX + c * (colWidth + colGap);
          const [r, g, b] = sampleSpectrumGridRgb(p);

          // Faint upward spectrum light ray shooting from peak columns
          if (isPlaying && activeRows >= 5) {
            const topRowIdx = Math.max(activeRows - 1, peakRow);
            const rayStartY = height - padBottom - (topRowIdx + 1) * cellHeight - topRowIdx * rowGap;
            const rayLen = Math.min(rayStartY, 10 + level * 14);
            if (rayLen > 2) {
              const rayGrad = ctx.createLinearGradient(x, rayStartY, x, rayStartY - rayLen);
              rayGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${0.34 + level * 0.28})`);
              rayGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
              ctx.strokeStyle = rayGrad;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(x + colWidth * 0.5, rayStartY);
              ctx.lineTo(x + colWidth * 0.5, rayStartY - rayLen);
              ctx.stroke();
            }
          }

          const crownR = Math.min(255, r + 95);
          const crownG = Math.min(255, g + 95);
          const crownB = Math.min(255, b + 95);

          for (let row = 0; row < rows; row++) {
            const y = height - padBottom - (row + 1) * cellHeight - row * rowGap;
            const isLit = row < activeRows;
            const isCrown = isPlaying && row === activeRows - 1;
            const isPeakCap = isPlaying && row === peakRow && peakRow >= activeRows;

            if (isCrown) {
              ctx.fillStyle = `rgb(${crownR}, ${crownG}, ${crownB})`;
              ctx.globalAlpha = 0.96;
              ctx.fillRect(x, y, colWidth, cellHeight);
            } else if (isLit) {
              ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
              ctx.globalAlpha = isPlaying ? 0.62 + (row / rows) * 0.35 : 0.26;
              ctx.fillRect(x, y, colWidth, cellHeight);
            } else if (isPeakCap) {
              ctx.fillStyle = `rgb(${crownR}, ${crownG}, ${crownB})`;
              ctx.globalAlpha = 0.84;
              ctx.fillRect(x, y, colWidth, cellHeight);
            } else {
              ctx.fillStyle = 'rgba(255, 255, 255, 0.032)';
              ctx.globalAlpha = 1;
              ctx.fillRect(x, y, colWidth, cellHeight);
            }
          }
        }
      } else if (activeMode.id === 'glass-bubbles') {
        const floorY = height * 0.79;
        const waveMidY = height * 0.45;
        const motionPhase =
          analyserLive && !useOrganicFallback ? t * 1.45 : beats * 0.95;
        const waveSteps = 72;

        const waveGrad = ctx.createLinearGradient(0, 0, width, 0);
        for (const stop of GLASS_WAVE_STOPS) {
          waveGrad.addColorStop(stop.pos, stop.hex);
        }

        const sampleWaveY = (p: number, layerIdx: number): number => {
          const bandPos = Math.min(count - 1.001, Math.max(0, p * (count - 1)));
          const b0 = Math.floor(bandPos);
          const b1 = Math.min(count - 1, b0 + 1);
          const bandVal = bars[b0] * (1 - (bandPos - b0)) + bars[b1] * (bandPos - b0);

          let liveWave = 0;
          if (isPlaying && hasSignal && analyser) {
            const wIdx = Math.floor(p * Math.min(360, bufferLength - 1));
            liveWave = ((waveArray[wIdx] - 128) / 128) * (0.22 + bandVal * 0.25);
          }

          const phaseShift = layerIdx * 0.65;
          const swirl =
            Math.sin(p * Math.PI * 3.1 - motionPhase + phaseShift) *
              (0.28 + bandVal * 0.46 + bassEnergy * 0.14) +
            Math.cos(p * Math.PI * 5.2 + motionPhase * 0.65 - phaseShift * 0.5) *
              (0.12 + midEnergy * 0.24) +
            liveWave;
          const activeScale = isPlaying ? 1 : 0.25;
          const rawY = waveMidY + swirl * (height * 0.33) * activeScale;
          return Math.max(6, Math.min(floorY - 2, rawY));
        };

        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        // 1. Flowing translucent silk aurora ribbon (3 overlapping luminous bands + 4th upper layer when tall)
        const ribbonLayers = [
          { thickness: 9, alpha: 0.22 },
          { thickness: 5, alpha: 0.34 },
          { thickness: 1.5, alpha: 0.85 },
        ];
        if (isTall) {
          ribbonLayers.push({ thickness: 3, alpha: 0.28 });
        }

        const crestXs: number[] = [];
        const crestYs: number[] = [];
        for (let step = 0; step <= waveSteps; step++) {
          const p = step / waveSteps;
          crestXs.push(p * width);
          crestYs.push(sampleWaveY(p, 1));
        }

        for (let lIdx = 0; lIdx < ribbonLayers.length; lIdx++) {
          const cfg = ribbonLayers[lIdx];
          ctx.beginPath();
          for (let step = 0; step <= waveSteps; step++) {
            const p = step / waveSteps;
            const x = p * width;
            const y = sampleWaveY(p, lIdx * 0.7);
            if (step === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = waveGrad;
          ctx.lineWidth = cfg.thickness;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.globalAlpha = isPlaying
            ? Math.min(1, cfg.alpha * (0.68 + midEnergy * 0.45))
            : cfg.alpha * 0.35;
          ctx.stroke();

          // Soft reflected ribbon shimmering on the glossy surface below floorY
          if (lIdx < 2) {
            ctx.beginPath();
            for (let step = 0; step <= waveSteps; step++) {
              const p = step / waveSteps;
              const x = p * width;
              const wy = sampleWaveY(p, lIdx * 0.7);
              const refY = Math.min(
                height - 1,
                floorY + (floorY - wy) * 0.28
              );
              if (step === 0) ctx.moveTo(x, refY);
              else ctx.lineTo(x, refY);
            }
            ctx.lineWidth = cfg.thickness * 1.15;
            ctx.globalAlpha = isPlaying
              ? 0.14 + bassEnergy * 0.14
              : 0.05;
            ctx.stroke();
          }
        }

        // Subtle starry micro-sparks drifting inside the luminous ribbon
        const sparkCount = isTall ? 30 : 16;
        for (let sp = 0; sp < sparkCount; sp++) {
          const spP = ((sp + 0.35) / sparkCount + motionPhase * 0.015) % 1;
          const spX = spP * width;
          const idxNear = Math.min(waveSteps, Math.round(spP * waveSteps));
          const spY =
            crestYs[idxNear] + Math.sin(motionPhase * 1.8 + sp * 2.3) * 4.5;
          if (spY < floorY - 2) {
            const [sr, sg, sb] = sampleGlassWaveRgb(spP);
            const twinkle = 0.4 + 0.6 * Math.abs(Math.sin(motionPhase * 2.2 + sp * 1.7));
            ctx.fillStyle = `rgba(255, 255, 255, ${
              isPlaying ? twinkle * (0.45 + highEnergy * 0.5) : 0.15
            })`;
            ctx.globalAlpha = 1;
            ctx.beginPath();
            ctx.arc(spX, spY, 0.95, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = `rgba(${sr}, ${sg}, ${sb}, ${
              isPlaying ? 0.35 * twinkle : 0.1
            })`;
            ctx.beginPath();
            ctx.arc(spX, spY, 2.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Subtle horizon specular hairline across glossy floor
        const floorLineGrad = ctx.createLinearGradient(0, floorY, width, floorY);
        floorLineGrad.addColorStop(0, 'rgba(34, 211, 238, 0.08)');
        floorLineGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.18)');
        floorLineGrad.addColorStop(1, 'rgba(139, 92, 246, 0.08)');
        ctx.strokeStyle = floorLineGrad;
        ctx.lineWidth = 0.75;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.moveTo(0, floorY);
        ctx.lineTo(width, floorY);
        ctx.stroke();

        // 2. Rolling glass spheres on the glossy floor with distinct speeds & mutual avoidance
        const phys = glassPhysicsRef.current;
        const dt =
          phys.lastNow > 0
            ? Math.min(0.05, Math.max(0.001, (now - phys.lastNow) * 0.001))
            : 0.016;
        phys.lastNow = now;

        const isMobileWidth = width < 420;
        const ballRadii = phys.balls.map((ball, idx) => {
          const bandIdx = Math.min(
            count - 1,
            Math.max(0, Math.floor(ball.p * (count - 1)))
          );
          const localDrive = bars[bandIdx] ?? 0;
          const baseR = isMobileWidth ? ball.rMobile : ball.rDesktop;
          return (
            baseR *
            (isPlaying ? 1 + localDrive * 0.07 : 1) +
            (idx === 1 ? 0 : 0)
          );
        });

        // Advance rolling positions & reverse cleanly before hitting outer walls or an adjacent ball
        const wallBufferPx = isMobileWidth ? 8 : 14;
        const neighborBufferPx = isMobileWidth ? 18 : 28;
        const paceScale = isPlaying
          ? 0.78 + (bassEnergy * 0.22 + midEnergy * 0.18)
          : 0.32;

        for (let i = 0; i < phys.balls.length; i++) {
          const b = phys.balls[i];
          const rPx = ballRadii[i];
          const minEdgeP = (rPx + wallBufferPx) / width;
          const maxEdgeP = 1 - (rPx + wallBufferPx) / width;

          if (b.p <= minEdgeP + 0.012 && b.dir < 0) {
            b.dir = 1;
          } else if (b.p >= maxEdgeP - 0.012 && b.dir > 0) {
            b.dir = -1;
          }

          if (i > 0) {
            const leftNeighbor = phys.balls[i - 1];
            const safeDistP =
              (rPx + ballRadii[i - 1] + neighborBufferPx) / width;
            if (b.p - leftNeighbor.p <= safeDistP) {
              if (b.dir < 0) b.dir = 1;
              if (leftNeighbor.dir > 0) leftNeighbor.dir = -1;
            }
          }

          if (i < phys.balls.length - 1) {
            const rightNeighbor = phys.balls[i + 1];
            const safeDistP =
              (rPx + ballRadii[i + 1] + neighborBufferPx) / width;
            if (rightNeighbor.p - b.p <= safeDistP) {
              if (b.dir > 0) b.dir = -1;
              if (rightNeighbor.dir < 0) rightNeighbor.dir = 1;
            }
          }
        }

        for (let i = 0; i < phys.balls.length; i++) {
          const b = phys.balls[i];
          const rPx = ballRadii[i];
          const bandIdx = Math.min(
            count - 1,
            Math.max(0, Math.floor(b.p * (count - 1)))
          );
          const localDrive = bars[bandIdx] ?? 0;
          const targetVel =
            b.dir * b.baseSpeed * paceScale * (1 + localDrive * 0.18);
          const smoothRate = Math.min(1, dt * 6.5);
          b.vel += (targetVel - b.vel) * smoothRate;

          const dp = b.vel * dt;
          b.p += dp;

          // Strictly clamp inside valid non-overlapping interval so spheres never touch
          const minBoundP =
            i === 0
              ? (rPx + wallBufferPx) / width
              : phys.balls[i - 1].p +
                (rPx + ballRadii[i - 1] + neighborBufferPx * 0.78) / width;
          const maxBoundP =
            i === phys.balls.length - 1
              ? 1 - (rPx + wallBufferPx) / width
              : phys.balls[i + 1].p -
                (rPx + ballRadii[i + 1] + neighborBufferPx * 0.78) / width;

          if (b.p < minBoundP) {
            b.p = minBoundP;
            b.dir = 1;
            b.vel = Math.abs(b.vel) * 0.65;
          } else if (b.p > maxBoundP) {
            b.p = maxBoundP;
            b.dir = -1;
            b.vel = -Math.abs(b.vel) * 0.65;
          }

          const dxPx = dp * width;
          b.angle += dxPx / Math.max(4, rPx);

          const cx = b.p * width;
          const cy = floorY - rPx + 0.5;

          const leftRgb = sampleGlassWaveRgb(b.p - 0.08);
          const rightRgb = sampleGlassWaveRgb(b.p + 0.08);
          const [lr, lg, lb] = leftRgb;
          const [rr, rg, rb] = rightRgb;

          // Glossy floor caustic glow pool tracking directly beneath each rolling glass sphere
          const poolAlpha = isPlaying ? 0.34 + localDrive * 0.36 : 0.14;
          const poolGrad = ctx.createRadialGradient(
            cx,
            floorY + 3,
            1,
            cx,
            floorY + 5,
            rPx * 1.45
          );
          poolGrad.addColorStop(0, `rgba(${lr}, ${lg}, ${lb}, ${poolAlpha})`);
          poolGrad.addColorStop(
            0.55,
            `rgba(${rr}, ${rg}, ${rb}, ${poolAlpha * 0.6})`
          );
          poolGrad.addColorStop(1, `rgba(${rr}, ${rg}, ${rb}, 0)`);
          ctx.fillStyle = poolGrad;
          ctx.beginPath();
          ctx.ellipse(
            cx,
            floorY + 5,
            rPx * 1.35,
            Math.max(4, height - floorY - 3),
            0,
            0,
            Math.PI * 2
          );
          ctx.fill();

          ctx.globalCompositeOperation = 'source-over';
          drawReflectiveOrb(
            ctx,
            cx,
            cy,
            rPx,
            leftRgb,
            rightRgb,
            localDrive,
            isPlaying,
            false,
            b.angle
          );
          ctx.globalCompositeOperation = 'screen';
        }

        // 3. Floating translucent air bubbles moving up and down high in the upper sky, avoiding surface glass balls
        ctx.globalCompositeOperation = 'source-over';
        const bubblePaceScale = isPlaying
          ? 0.82 + (midEnergy * 0.25 + highEnergy * 0.25)
          : 0.35;
        const ballClearanceGapPx = isMobileWidth ? 11 : 14;

        for (let i = 0; i < phys.bubbles.length; i++) {
          const bub = phys.bubbles[i];
          const bandIdx = Math.min(
            count - 1,
            Math.max(0, Math.floor(bub.pBase * (count - 1)))
          );
          const localDrive = bars[bandIdx] ?? 0;
          const baseR = isMobileWidth ? bub.rMobile : bub.rDesktop;
          const rPx = baseR * (isPlaying ? 1 + localDrive * 0.08 : 1);

          const driftX =
            Math.sin(t * (0.65 + i * 0.24) + bub.phaseX) *
            (isPlaying ? 2.6 : 1.0);
          const cx = Math.max(
            rPx + 2,
            Math.min(width - rPx - 2, bub.pBase * width + driftX)
          );

          // Ensure bubble can float right up near the top ceiling and stays well above any rolling glass ball below it
          const topCeilingFrac = (rPx + 1.2) / height;
          const effectiveYMin = Math.max(topCeilingFrac, bub.yMin);
          let effectiveYMax = bub.yMax;

          for (let j = 0; j < phys.balls.length; j++) {
            const ballX = phys.balls[j].p * width;
            const ballR = ballRadii[j];
            const ballY = floorY - ballR + 0.5;
            const dx = Math.abs(cx - ballX);
            const minSafeDist = rPx + ballR + ballClearanceGapPx;
            if (dx < minSafeDist) {
              const verticalSpan = Math.sqrt(
                Math.max(0, minSafeDist * minSafeDist - dx * dx)
              );
              const maxAllowedCy = ballY - verticalSpan;
              effectiveYMax = Math.min(effectiveYMax, maxAllowedCy / height);
            }
          }
          effectiveYMax = Math.max(effectiveYMin + 0.06, effectiveYMax);

          // Reverse vertical direction smoothly at top & bottom float limits (or when a glass ball rolls underneath)
          if (bub.yFrac <= effectiveYMin + 0.012 && bub.dir < 0) {
            bub.dir = 1;
          } else if (bub.yFrac >= effectiveYMax - 0.012 && bub.dir > 0) {
            bub.dir = -1;
          }

          const targetVelY =
            bub.dir *
            bub.baseSpeedY *
            bubblePaceScale *
            (1 + localDrive * 0.22);
          bub.velY += (targetVelY - bub.velY) * Math.min(1, dt * 5.5);
          bub.yFrac = Math.max(
            effectiveYMin,
            Math.min(effectiveYMax, bub.yFrac + bub.velY * dt)
          );

          const cy = bub.yFrac * height;

          const normP = cx / width;
          const leftRgb = sampleGlassWaveRgb(normP - 0.1);
          const rightRgb = sampleGlassWaveRgb(normP + 0.1);
          drawReflectiveOrb(
            ctx,
            cx,
            cy,
            rPx,
            leftRgb,
            rightRgb,
            localDrive,
            isPlaying,
            true,
            0
          );
        }

        if (isTall) {
          // 6 extra small floating mid-air glass micro-orbs gently bobbing above the ribbon
          for (let m = 0; m < 6; m++) {
            const mp = ((m + 0.5) / 6 + motionPhase * 0.018) % 1;
            const mx = mp * width;
            const my =
              height * (0.14 + (m % 3) * 0.08) +
              Math.sin(motionPhase * 1.4 + m * 2.1) * 5;
            const bandIdx = Math.min(count - 1, Math.floor(mp * (count - 1)));
            const localDrive = bars[bandIdx] ?? 0;
            const leftRgb = sampleGlassWaveRgb(mp - 0.08);
            const rightRgb = sampleGlassWaveRgb(mp + 0.08);
            drawReflectiveOrb(
              ctx,
              mx,
              my,
              3.2 + (m % 2) * 1.1,
              leftRgb,
              rightRgb,
              localDrive,
              isPlaying,
              true,
              0
            );
          }
        }

        ctx.restore();
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      // Consistent smoked-glass edge vignette & top optical glass sheen matching Optical Linear VU
      const leftEdge = ctx.createLinearGradient(0, 0, 12, 0);
      leftEdge.addColorStop(0, 'rgba(0, 0, 0, 0.5)');
      leftEdge.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = leftEdge;
      ctx.fillRect(0, 0, 12, height);

      const rightEdge = ctx.createLinearGradient(width - 12, 0, width, 0);
      rightEdge.addColorStop(0, 'rgba(0, 0, 0, 0)');
      rightEdge.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
      ctx.fillStyle = rightEdge;
      ctx.fillRect(width - 12, 0, 12, height);

      const topSheen = ctx.createLinearGradient(0, 0, 0, height * 0.32);
      topSheen.addColorStop(0, 'rgba(255, 255, 255, 0.042)');
      topSheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = topSheen;
      ctx.fillRect(0, 0, width, height * 0.32);

      animId = window.requestAnimationFrame(draw);
    };

    animId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(animId);
  }, [
    analyser,
    isPlaying,
    useOrganicFallback,
    palette,
    colorMode,
    barCount,
    sensitivity,
    activeMode.id,
    isStudioMode,
    renderPart,
    audioProfile,
    trackDuration,
  ]);

  const renderCanvasContent = () => {
    const isCompactStrip = surfaceMode === 'strip-compact' && renderPart !== 'canvas-only';
    const stripHeightClass =
      renderPart === 'canvas-only'
        ? 'h-full w-full'
        : surfaceMode === 'strip-cinema'
          ? 'h-[200px] w-full'
          : surfaceMode === 'strip-compact'
            ? 'h-20 w-full'
            : 'h-[156px] sm:h-[168px] lg:h-[178px] w-full';

    // Shared recessed hardware display bezel ensuring every visualizer sits in an identical dark-glass box
    const wrapInDisplayBox = (content: ReactNode, ariaLabel: string) => {
      if (renderPart === 'canvas-only') {
        return <div className="relative h-full w-full overflow-hidden bg-[#0A0B0F]">{content}</div>;
      }

      if (isCompactStrip) {
        return (
          <div
            className="lyssn-vu-strip relative h-20 w-full rounded-[8px] bg-gradient-to-b from-[#23252A] via-[#15161A] to-[#0D0E11] p-[3px] border border-white/12 shadow-[0_10px_28px_rgba(0,0,0,0.68),inset_0_1px_0_rgba(255,255,255,0.09)] select-none"
            role="region"
            aria-label={ariaLabel}
          >
            <div className="relative h-full w-full overflow-hidden rounded-[5px] border border-black/85 bg-[#0A0B0F] shadow-[inset_0_1px_5px_rgba(0,0,0,0.92)]">
              {content}
            </div>
          </div>
        );
      }

      return (
        <div
          className={`lyssn-vu-strip relative ${stripHeightClass} rounded-xl bg-gradient-to-b from-[#202228] via-[#131419] to-[#0B0C0F] p-1.5 border border-white/12 shadow-[0_14px_34px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.08)] select-none`}
          role="region"
          aria-label={ariaLabel}
        >
          <div className="relative h-full w-full overflow-hidden rounded-[8px] border border-black/85 bg-[#0A0B0F] shadow-[inset_0_2px_8px_rgba(0,0,0,0.92)]">
            {content}
          </div>
        </div>
      );
    };

    if (activeMode.id === 'linear-vu-optical' && isLinearVuAllowed && !isVuDisabled) {
      return wrapInDisplayBox(
        <canvas
          ref={opticalCanvasRef}
          aria-label="Optical luminous linear VU meter"
          className="h-full w-full block"
        />,
        'Optical luminous linear VU meter'
      );
    }

    if (activeMode.id === 'analog-vu' && surfaceMode === 'strip-compact') {
      return (
        <div className="h-20 w-full">
          <Suspense fallback={null}>
            <AnalogVuMeter
              analyser={analyser}
              isPlaying={isPlaying}
              useOrganicFallback={useOrganicFallback}
              sensitivity={sensitivity}
              trackTime={trackTime}
              trackDuration={trackDuration}
              trackKey={trackKey}
              audioProfile={audioProfile}
              compact
            />
          </Suspense>
        </div>
      );
    }

    if (activeMode.id === 'analog-vu' && !isVuDisabled) {
      return (
        <div className={`hidden md:block ${stripHeightClass}`}>
          <Suspense fallback={null}>
            <AnalogVuMeter
              analyser={analyser}
              isPlaying={isPlaying}
              useOrganicFallback={useOrganicFallback}
              sensitivity={sensitivity}
              trackTime={trackTime}
              trackDuration={trackDuration}
              trackKey={trackKey}
              audioProfile={audioProfile}
            />
          </Suspense>
        </div>
      );
    }

    if (isStudioMode) {
      const studioProps = {
        getFrame: getPlayerAudioFrame,
        isPlaying,
        palette: effectivePalette,
        // Keep dark smoked-glass recessed interior across all themes for visual consistency with VU & VFD boxes
        isLightSurface: false,
        heightMode: effectiveHeightMode,
      } as const;

      return wrapInDisplayBox(
        <div className="h-full w-full">
          <Suspense fallback={null}>
            {activeMode.id === 'ferrofluid' && <FerrofluidVisualizer {...studioProps} />}
            {activeMode.id === 'ridge-terrain' && <RidgeTerrainVisualizer {...studioProps} />}
            {activeMode.id === 'vfd-spectrum' && <VfdSpectrumVisualizer {...studioProps} />}
            {activeMode.id === 'crt-vectorscope' && <VectorscopeVisualizer {...studioProps} />}
            {activeMode.id === 'cymatic-vortex' && <CymaticParticlesVisualizer {...studioProps} />}
          </Suspense>
        </div>,
        `${activeMode.label} audio visualizer`
      );
    }

    return wrapInDisplayBox(
      <canvas
        ref={canvasRef}
        aria-label={`${activeMode.label} audio visualizer`}
        className="h-full w-full block"
      />,
      `${activeMode.label} audio visualizer`
    );
  };

  if (renderPart === 'canvas-only') {
    return renderCanvasContent();
  }

  return (
    <div className="w-full pt-1 space-y-2.5">
      {renderPart !== 'controls-only' && renderCanvasContent()}

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 text-xs text-[#9CA3AF]">
          <button
            type="button"
            onClick={() => stepMode(-1)}
            aria-label="Previous visualizer effect"
            title="Previous visualizer effect"
            className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-white/85 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <span className="min-w-[132px] text-center font-medium text-white/90 select-none whitespace-nowrap">
            {activeMode.label}
          </span>

          <button
            type="button"
            onClick={() => stepMode(1)}
            aria-label="Next visualizer effect"
            title="Next visualizer effect"
            className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-white/85 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          {(canSyncLiveAudio || isLiveAudioSynced) && onToggleLiveAudioSync && (
            <button
              type="button"
              onClick={onToggleLiveAudioSync}
              aria-pressed={isLiveAudioSynced}
              title={
                isLiveAudioSynced
                  ? isVuVisualizerMode(activeMode.id)
                    ? 'Real-time stereo tab audio VU connected — click to stop'
                    : 'Real-time tab audio FFT connected — click to stop'
                  : isVuVisualizerMode(activeMode.id)
                    ? 'Spotify DRM blocks direct audio access — click to capture this browser tab audio for true real-time stereo VU metering'
                    : 'Spotify DRM blocks direct frequency access — click to capture this browser tab audio for true real-time FFT EQ'
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                isLiveAudioSynced
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/30'
                  : 'bg-white/[0.06] border-white/15 text-white/80 hover:bg-white/15 hover:text-white'
              }`}
            >
              <AudioWaveform className="h-3 w-3" />
              <span>
                {isVuVisualizerMode(activeMode.id)
                  ? isLiveAudioSynced
                    ? 'Live VU On'
                    : 'Sync Live VU'
                  : isLiveAudioSynced
                    ? 'Live FFT On'
                    : 'Sync Live FFT'}
              </span>
            </button>
          )}

          <div className="flex items-center gap-1" role="tablist" aria-label="Visualizer styles">
            {availableModes.map((m) => {
              const idx = VISUALIZER_MODES.findIndex((vm) => vm.id === m.id);
              const isSelected = m.id === activeMode.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-label={`Select ${m.label}`}
                  title={m.label}
                  onClick={() => selectModeByIndex(idx)}
                  className="flex h-7 items-center px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-full"
                >
                  <span
                    className={`block h-1.5 rounded-full transition-all ${
                      isSelected ? 'w-4 bg-white/90' : 'w-1.5 bg-white/25 hover:bg-white/45'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
