import type { ColorPalette } from '../../types/media';

export type LabVisualizerId =
  | 'ferrofluid'
  | 'ridge-terrain'
  | 'vfd-spectrum'
  | 'crt-vectorscope'
  | 'cymatic-vortex';

export type LabViewportHeight = 'compact' | 'cinema' | 'showcase';

export type LabPresetTrackId = 'synthwave' | 'ambient' | 'breakbeat' | 'local-file';

export interface LabPalettePreset {
  id: string;
  name: string;
  palette: ColorPalette;
  isLightSurface?: boolean;
}

export interface LabAudioFrame {
  bands: Float32Array; // 64 logarithmic bands normalized 0..1
  waveformL: Float32Array; // 256 samples [-1..1]
  waveformR: Float32Array; // 256 samples [-1..1]
  bass: number; // 0..1
  mid: number; // 0..1
  treble: number; // 0..1
  overall: number; // 0..1
  beatPulse: number; // 0..1 transient impulse
  correlation: number; // -1..1 stereo phase correlation
  hasLiveSignal: boolean;
  timeSec: number;
}

export interface LabVisualizerProps {
  getFrame: () => LabAudioFrame;
  isPlaying: boolean;
  palette: ColorPalette;
  isLightSurface?: boolean;
  heightMode: LabViewportHeight;
}

export interface LabVisualizerMeta {
  id: LabVisualizerId;
  indexLabel: string;
  title: string;
  subtitle: string;
  marketInspiration: string;
  techStack: string;
  evaluationChecklist: string[];
}

export const LAB_VISUALIZERS: LabVisualizerMeta[] = [
  {
    id: 'ferrofluid',
    indexLabel: '01',
    title: 'Liquid Ferrofluid Horizon',
    subtitle: 'WebGL2 raymarched magnetic fluid with Fresnel specular reflections',
    marketInspiration: 'Apple Spatial Glass & Shadertoy Ferrofluid Shaders',
    techStack: 'WebGL2 GLSL Fragment Shader + 2D Fallback',
    evaluationChecklist: [
      'Sub-bass lifts smooth magnetic spikes across the dark mercury surface',
      'Mids warp fluid wave harmonics and surface tension viscosity',
      'Treble illuminates iridescent Fresnel rim reflections tinted to album art',
    ],
  },
  {
    id: 'ridge-terrain',
    indexLabel: '02',
    title: '3D Isometric Ridge Terrain',
    subtitle: 'Perspective scrolling FFT topography with horizon fog & shockwaves',
    marketInspiration: 'Waveforge, Three.js Terrain & Unknown Pleasures Aesthetics',
    techStack: '3D Perspective Projection Canvas (44-Slice Rolling Buffer)',
    evaluationChecklist: [
      'Each FFT slice marches smoothly backward into 3D perspective depth',
      'Opaque depth-sorted ridges cleanly occlude distant waves behind front peaks',
      'Beat transients ignite glowing crest lines and depth bloom',
    ],
  },
  {
    id: 'vfd-spectrum',
    indexLabel: '03',
    title: 'Smoked-Glass VFD Peak-Hold',
    subtitle: '1980s Fluoroscan phosphor segment bars with gravity peak caps',
    marketInspiration: 'Pioneer Fluoroscan, Eversolo DMP-A8 & WiiM Ultra Screens',
    techStack: 'High-DPI Multi-Layer Phosphor Grid + Ballistic Peak Caps',
    evaluationChecklist: [
      'True logarithmic 28-band spacing from 32 Hz sub-bass up to 16 kHz air',
      'Recessed unlit segment lattice behind smoked acrylic glass etching',
      'Crisp peak-hold caps linger briefly at maxima before accelerating downward',
    ],
  },
  {
    id: 'crt-vectorscope',
    indexLabel: '04',
    title: 'CRT Stereo Vectorscope',
    subtitle: 'P31 phosphor XY goniometer & harmonic Lissajous web',
    marketInspiration: 'RME DigiCheck, iZotope Ozone & Laser Oscilloscope Art',
    techStack: '45° Mid/Side Stereo XY Plotter + Exponential Phosphor Decay',
    evaluationChecklist: [
      'Live stereo audio plots true Mid (vertical) vs Side width (horizontal)',
      'Persistence trail builds organic CRT phosphor bloom without muddying',
      'Includes real-time phase correlation gauge (-1 out-of-phase to +1 mono)',
    ],
  },
  {
    id: 'cymatic-vortex',
    indexLabel: '05',
    title: 'Cymatic Resonance Vortex',
    subtitle: 'Chladni standing-wave particle physics & orbital scatter',
    marketInspiration: 'Synesthesia, Butterchurn & Chladni Acoustic Plates',
    techStack: '620-Particle Acoustic Field Solver + Additive Glow',
    evaluationChecklist: [
      'Harmonic mids pull luminous particles into Chladni standing-wave nodes',
      'Sub-bass kick transients trigger outward radial dispersion impulses',
      'Treble frequencies modulate particle micro-sparkle and trail energy',
    ],
  },
];

export const LAB_PALETTE_PRESETS: LabPalettePreset[] = [
  {
    id: 'cobalt',
    name: 'Cobalt Horizon',
    palette: {
      primary: '#38BDF8',
      secondary: '#1E1B4B',
      tertiary: '#A78BFA',
      glow: 'rgba(56, 189, 248, 0.45)',
    },
  },
  {
    id: 'emerald',
    name: 'Spotify Emerald',
    palette: {
      primary: '#1DB954',
      secondary: '#062C18',
      tertiary: '#34D399',
      glow: 'rgba(29, 185, 84, 0.44)',
    },
  },
  {
    id: 'amber',
    name: 'Tungsten Vinyl',
    palette: {
      primary: '#F59E0B',
      secondary: '#451A03',
      tertiary: '#FDE68A',
      glow: 'rgba(245, 158, 11, 0.44)',
    },
  },
  {
    id: 'crimson',
    name: 'Crimson Velvet',
    palette: {
      primary: '#F43F5E',
      secondary: '#4C0519',
      tertiary: '#FB923C',
      glow: 'rgba(244, 63, 94, 0.44)',
    },
  },
  {
    id: 'silver',
    name: 'Brushed Silver Hi-Fi',
    isLightSurface: true,
    palette: {
      primary: '#0F172A',
      secondary: '#CBD5E1',
      tertiary: '#0284C7',
      glow: 'rgba(14, 165, 233, 0.3)',
    },
  },
];
