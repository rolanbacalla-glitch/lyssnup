import type {
  AudioSettings,
  ThemePresetId,
  VinylDeckFinish,
  VinylDeckModel,
  VisualizerColorMode,
  VisualizerMode,
  VisualizerSurfaceMode,
} from '../types/media';

export interface ShareableDeckPreset {
  id: string;
  name: string;
  subtitle: string;
  swatches: [string, string, string];
  settings: {
    theme: ThemePresetId;
    deckModel: VinylDeckModel;
    deckFinish: VinylDeckFinish;
    visualizerMode: VisualizerMode;
    visualizerSurface: VisualizerSurfaceMode;
    visualizerColorMode: VisualizerColorMode;
  };
}

export const CURATED_DECK_PRESETS: ShareableDeckPreset[] = [
  {
    id: 'tokyo-listening-bar',
    name: 'Tokyo Listening Bar',
    subtitle: 'Ambient Dark obsidian with Direct-Drive Dark Grey plinth & warm Analog VU needles',
    swatches: ['#0A0A0C', '#18181C', '#F59E0B'],
    settings: {
      theme: 'ambient-dark',
      deckModel: 'direct-drive',
      deckFinish: 'black',
      visualizerMode: 'analog-vu',
      visualizerSurface: 'strip-compact',
      visualizerColorMode: 'hardware',
    },
  },
  {
    id: 'brushed-silver-reference',
    name: 'Brushed Silver Reference',
    subtitle: 'Anodised Silver Hi-Fi chassis paired with Direct-Drive Silver deck & VFD Spectrum',
    swatches: ['#D6D9DF', '#9CA3AF', '#111827'],
    settings: {
      theme: 'silver-hifi',
      deckModel: 'direct-drive',
      deckFinish: 'silver',
      visualizerMode: 'vfd-spectrum',
      visualizerSurface: 'deck-frame',
      visualizerColorMode: 'hardware',
    },
  },
  {
    id: 'midnight-analog-studio',
    name: 'Midnight Analog Studio',
    subtitle: 'Velvet Spatial obsidian, Studio Dark Grey deck & album-reactive Optical Linear VU',
    swatches: ['#070709', '#16161B', '#38BDF8'],
    settings: {
      theme: 'default',
      deckModel: 'studio',
      deckFinish: 'black',
      visualizerMode: 'linear-vu-optical',
      visualizerSurface: 'strip-compact',
      visualizerColorMode: 'album',
    },
  },
  {
    id: 'liquid-glass-lounge',
    name: 'Liquid Glass Lounge',
    subtitle: 'Refractive dark glass panes, Silver Direct-Drive platter & Liquid Ferrofluid stage',
    swatches: ['#070910', '#60A5FA', '#E0F2FE'],
    settings: {
      theme: 'glassmorphism',
      deckModel: 'direct-drive',
      deckFinish: 'silver',
      visualizerMode: 'ferrofluid',
      visualizerSurface: 'strip-compact',
      visualizerColorMode: 'album',
    },
  },
  {
    id: 'broadcast-charcoal',
    name: 'Broadcast Charcoal Console',
    subtitle: 'Matte studio charcoal with high-contrast CRT Vectorscope & Direct-Drive Dark Grey deck',
    swatches: ['#111111', '#27272A', '#FF5500'],
    settings: {
      theme: 'studio-waveform',
      deckModel: 'direct-drive',
      deckFinish: 'black',
      visualizerMode: 'crt-vectorscope',
      visualizerSurface: 'strip-compact',
      visualizerColorMode: 'hardware',
    },
  },
  {
    id: 'iridescent-prism',
    name: 'Iridescent Prism Deck',
    subtitle: 'Smoked frosted prism surfaces, Studio Silver deck & 3D Ridge Terrain',
    swatches: ['#0E0E10', '#A78BFA', '#22D3EE'],
    settings: {
      theme: 'iridescent-glass',
      deckModel: 'studio',
      deckFinish: 'silver',
      visualizerMode: 'ridge-terrain',
      visualizerSurface: 'strip-compact',
      visualizerColorMode: 'album',
    },
  },
];

const VALID_THEMES = new Set<ThemePresetId>([
  'default',
  'glassmorphism',
  'ambient-dark',
  'iridescent-glass',
  'silver-hifi',
  'studio-waveform',
]);

const VALID_DECK_MODELS = new Set<VinylDeckModel>(['studio', 'direct-drive']);
const VALID_DECK_FINISHES = new Set<VinylDeckFinish>(['black', 'silver']);
const VALID_VISUALIZER_MODES = new Set<VisualizerMode>([
  'analog-vu',
  'linear-vu-optical',
  'ferrofluid',
  'ridge-terrain',
  'vfd-spectrum',
  'crt-vectorscope',
  'cymatic-vortex',
  'glass-bubbles',
  'spectrum-grid',
  'dot-wave',
  'melody-spectrum',
  'pill-spectrum',
  'harmonic-ribbon',
  'oscilloscope',
  'aurora-mirrors',
  'pulse-matrix',
]);
const VALID_SURFACES = new Set<VisualizerSurfaceMode>([
  'strip-compact',
  'strip-standard',
  'strip-cinema',
  'deck-frame',
]);
const VALID_COLOR_MODES = new Set<VisualizerColorMode>(['album', 'hardware']);

function sanitizePresetLabel(raw: string | null): string {
  if (!raw) return 'Shared Studio Preset';
  const cleaned = raw.replace(/[^a-zA-Z0-9\s\-&/]/g, '').trim().slice(0, 48);
  return cleaned || 'Shared Studio Preset';
}

export function buildShareablePresetUrl(
  preset: Pick<ShareableDeckPreset, 'id' | 'name' | 'settings'>,
  originBase?: string
): string {
  const base =
    originBase ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://verlune.app');
  const url = new URL(base);
  const builtIn = CURATED_DECK_PRESETS.find((p) => p.id === preset.id);
  if (builtIn) {
    url.searchParams.set('preset', builtIn.id);
    return url.toString();
  }
  url.searchParams.set('theme', preset.settings.theme);
  url.searchParams.set('deck', preset.settings.deckModel);
  url.searchParams.set('finish', preset.settings.deckFinish);
  url.searchParams.set('viz', preset.settings.visualizerMode);
  url.searchParams.set('surface', preset.settings.visualizerSurface);
  url.searchParams.set('vcolor', preset.settings.visualizerColorMode);
  if (preset.name.trim()) {
    url.searchParams.set('presetName', sanitizePresetLabel(preset.name));
  }
  return url.toString();
}

export function buildShareableCurrentSetupUrl(
  settings: AudioSettings,
  originBase?: string
): string {
  const currentSettings = {
    theme: settings.theme ?? 'default',
    deckModel: settings.deckModel ?? 'direct-drive',
    deckFinish: settings.deckFinish ?? 'black',
    visualizerMode: settings.visualizerMode ?? 'analog-vu',
    visualizerSurface: (settings.visualizerSurface === 'deck-frame'
      ? 'deck-frame'
      : 'strip-compact') as VisualizerSurfaceMode,
    visualizerColorMode: settings.visualizerColorMode ?? 'album',
  };

  // Match a named preset if exact, otherwise emit explicit validated params
  const exactMatch = CURATED_DECK_PRESETS.find(
    (p) =>
      p.settings.theme === currentSettings.theme &&
      p.settings.deckModel === currentSettings.deckModel &&
      p.settings.deckFinish === currentSettings.deckFinish &&
      p.settings.visualizerMode === currentSettings.visualizerMode &&
      p.settings.visualizerSurface === currentSettings.visualizerSurface &&
      p.settings.visualizerColorMode === currentSettings.visualizerColorMode
  );

  if (exactMatch) {
    return buildShareablePresetUrl(exactMatch, originBase);
  }

  return buildShareablePresetUrl(
    {
      id: 'custom',
      name: 'Custom Verlune Rig',
      settings: currentSettings,
    },
    originBase
  );
}

export interface ParsedUrlPreset {
  name: string;
  patch: Partial<AudioSettings>;
}

/**
 * Parses and strictly whitelists shareable theme/deck preset parameters from a URL query string.
 */
export function parsePresetFromUrl(search: string): ParsedUrlPreset | null {
  if (!search || !search.includes('=')) return null;
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  const namedId = params.get('preset')?.trim().toLowerCase();
  if (namedId) {
    const found = CURATED_DECK_PRESETS.find((p) => p.id === namedId);
    if (found) {
      return {
        name: found.name,
        patch: { ...found.settings },
      };
    }
  }

  const patch: Partial<AudioSettings> = {};
  const theme = params.get('theme') as ThemePresetId | null;
  if (theme && VALID_THEMES.has(theme)) patch.theme = theme;

  const deck = params.get('deck') as VinylDeckModel | null;
  if (deck && VALID_DECK_MODELS.has(deck)) patch.deckModel = deck;

  const finish = params.get('finish') as VinylDeckFinish | null;
  if (finish && VALID_DECK_FINISHES.has(finish)) patch.deckFinish = finish;

  const viz = params.get('viz') as VisualizerMode | null;
  if (viz && VALID_VISUALIZER_MODES.has(viz)) patch.visualizerMode = viz;

  const surface = params.get('surface') as VisualizerSurfaceMode | null;
  if (surface && VALID_SURFACES.has(surface)) {
    patch.visualizerSurface = surface === 'deck-frame' ? 'deck-frame' : 'strip-compact';
  }

  const vcolor = params.get('vcolor') as VisualizerColorMode | null;
  if (vcolor && VALID_COLOR_MODES.has(vcolor)) patch.visualizerColorMode = vcolor;

  if (Object.keys(patch).length === 0) return null;

  return {
    name: sanitizePresetLabel(params.get('presetName')),
    patch,
  };
}
