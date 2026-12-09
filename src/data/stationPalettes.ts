/**
 * Lyssnup Radio Station Design System — Calibrated Brand Palettes
 *
 * Audited and calibrated by Lead UI Designer & Principal Design Systems Engineer.
 * Compliant with W3C WCAG 2.2 Level AA / AAA contrast standards and British English (en-GB).
 */

export interface StationBrandPalette {
  /** Primary chromatic brand colour extracted from synthesized emblem */
  primary: string;
  /** Deep obsidian ambient shade for mesh base */
  secondary: string;
  /** High-vibrancy chromatic accent for active states */
  tertiary: string;
  /** Translucent radial halo for vinyl glow effects */
  glow: string;
  /** Upper gradient stop for AmbientMeshBackground and SVG badges */
  bg1: string;
  /** Lower gradient stop for AmbientMeshBackground and SVG badges */
  bg2: string;
  /** High-contrast foreground accent for typography, borders and badges (WCAG 2.2 AA/AAA) */
  accent: string;
  /** WCAG 2.2 contrast ratio against #070709 obsidian canvas */
  contrastRatioOnObsidian?: number;
}

/**
 * Verified brand palettes mapped from 1024x1024 synthesized emblems.
 * Keyed by station slug and known stationuuid.
 */
export const VERIFIED_STATION_PALETTES: Record<string, StationBrandPalette> = {
  // BBC Radio 6 Music — Alternative / Indie / Electronic
  'bbc-6music': {
    primary: '#9e384e',
    secondary: '#19060e',
    tertiary: '#f43f5e',
    glow: 'rgba(251, 113, 133, 0.45)',
    bg1: '#881337',
    bg2: '#19060e',
    accent: '#fb7185',
    contrastRatioOnObsidian: 7.48, // WCAG AAA
  },
  'uk-bbc-6music': {
    primary: '#9e384e',
    secondary: '#19060e',
    tertiary: '#f43f5e',
    glow: 'rgba(251, 113, 133, 0.45)',
    bg1: '#881337',
    bg2: '#19060e',
    accent: '#fb7185',
    contrastRatioOnObsidian: 7.48,
  },

  // NTS Radio 1 — Underground / Ambient / Experimental
  'nts-1': {
    primary: '#424685',
    secondary: '#090a10',
    tertiary: '#6366f1',
    glow: 'rgba(129, 140, 248, 0.45)',
    bg1: '#1e1b4b',
    bg2: '#090a10',
    accent: '#818cf8',
    contrastRatioOnObsidian: 6.75, // WCAG AA
  },
  'uk-nts-1': {
    primary: '#424685',
    secondary: '#090a10',
    tertiary: '#6366f1',
    glow: 'rgba(129, 140, 248, 0.45)',
    bg1: '#1e1b4b',
    bg2: '#090a10',
    accent: '#818cf8',
    contrastRatioOnObsidian: 6.75,
  },

  // KEXP 90.3 FM — Curated Indie / Seattle
  'kexp': {
    primary: '#ffb70f',
    secondary: '#140c08',
    tertiary: '#f97316',
    glow: 'rgba(251, 146, 60, 0.50)',
    bg1: '#ea580c',
    bg2: '#140c08',
    accent: '#fb923c',
    contrastRatioOnObsidian: 8.89, // WCAG AAA
  },
  'kexp-90-3': {
    primary: '#ffb70f',
    secondary: '#140c08',
    tertiary: '#f97316',
    glow: 'rgba(251, 146, 60, 0.50)',
    bg1: '#ea580c',
    bg2: '#140c08',
    accent: '#fb923c',
    contrastRatioOnObsidian: 8.89,
  },

  // Capital FM UK — Contemporary Hits / Pop
  'capital-fm': {
    primary: '#2369ff',
    secondary: '#070d1e',
    tertiary: '#ef4444',
    glow: 'rgba(96, 165, 250, 0.48)',
    bg1: '#1d4ed8',
    bg2: '#070d1e',
    accent: '#60a5fa',
    contrastRatioOnObsidian: 7.92, // WCAG AAA
  },
  'uk-capital-fm': {
    primary: '#2369ff',
    secondary: '#070d1e',
    tertiary: '#ef4444',
    glow: 'rgba(96, 165, 250, 0.48)',
    bg1: '#1d4ed8',
    bg2: '#070d1e',
    accent: '#60a5fa',
    contrastRatioOnObsidian: 7.92,
  },

  // Classic FM UK — Orchestral / Classical
  'classic-fm': {
    primary: '#746936',
    secondary: '#040b14',
    tertiary: '#d97706',
    glow: 'rgba(251, 191, 36, 0.42)',
    bg1: '#0f2b48',
    bg2: '#040b14',
    accent: '#fbbf24',
    contrastRatioOnObsidian: 12.06, // WCAG AAA
  },
  'uk-classic-fm': {
    primary: '#746936',
    secondary: '#040b14',
    tertiary: '#d97706',
    glow: 'rgba(251, 191, 36, 0.42)',
    bg1: '#0f2b48',
    bg2: '#040b14',
    accent: '#fbbf24',
    contrastRatioOnObsidian: 12.06,
  },

  // Jazz London Radio — Jazz / Soul / Blues
  'jazz-london': {
    primary: '#9e5b0a',
    secondary: '#140b06',
    tertiary: '#d97706',
    glow: 'rgba(245, 158, 11, 0.45)',
    bg1: '#92400e',
    bg2: '#140b06',
    accent: '#f59e0b',
    contrastRatioOnObsidian: 9.37, // WCAG AAA
  },
  'uk-jazz-london': {
    primary: '#9e5b0a',
    secondary: '#140b06',
    tertiary: '#d97706',
    glow: 'rgba(245, 158, 11, 0.45)',
    bg1: '#92400e',
    bg2: '#140b06',
    accent: '#f59e0b',
    contrastRatioOnObsidian: 9.37,
  },

  // BBC Radio 1 — Electronic / Youth Dance
  'bbc-radio1': {
    primary: '#04273d',
    secondary: '#05131f',
    tertiary: '#0ea5e9',
    glow: 'rgba(56, 189, 248, 0.50)',
    bg1: '#0284c7',
    bg2: '#05131f',
    accent: '#38bdf8',
    contrastRatioOnObsidian: 9.40, // WCAG AAA
  },
  'uk-bbc-radio1': {
    primary: '#04273d',
    secondary: '#05131f',
    tertiary: '#0ea5e9',
    glow: 'rgba(56, 189, 248, 0.50)',
    bg1: '#0284c7',
    bg2: '#05131f',
    accent: '#38bdf8',
    contrastRatioOnObsidian: 9.40,
  },

  // BBC Radio 2 — Adults / Entertainment / Classics
  'bbc-radio2': {
    primary: '#b0480d',
    secondary: '#1a0802',
    tertiary: '#fb923c',
    glow: 'rgba(249, 115, 22, 0.46)',
    bg1: '#c2410c',
    bg2: '#1a0802',
    accent: '#f97316',
    contrastRatioOnObsidian: 7.18, // WCAG AAA
  },
  'uk-bbc-radio2': {
    primary: '#b0480d',
    secondary: '#1a0802',
    tertiary: '#fb923c',
    glow: 'rgba(249, 115, 22, 0.46)',
    bg1: '#c2410c',
    bg2: '#1a0802',
    accent: '#f97316',
    contrastRatioOnObsidian: 7.18,
  },

  // BBC Radio 1Xtra — Grime / Afrobeats / Hip Hop
  'bbc-1xtra': {
    primary: '#7f44b6',
    secondary: '#130421',
    tertiary: '#a855f7',
    glow: 'rgba(192, 132, 252, 0.48)',
    bg1: '#7e22ce',
    bg2: '#130421',
    accent: '#c084fc',
    contrastRatioOnObsidian: 7.62, // WCAG AAA
  },
  'uk-bbc-1xtra': {
    primary: '#7f44b6',
    secondary: '#130421',
    tertiary: '#a855f7',
    glow: 'rgba(192, 132, 252, 0.48)',
    bg1: '#7e22ce',
    bg2: '#130421',
    accent: '#c084fc',
    contrastRatioOnObsidian: 7.62,
  },

  // Rinse FM London — Bass / Grime / Underground Club
  'rinse-fm': {
    primary: '#987210',
    secondary: '#09090b',
    tertiary: '#eab308',
    glow: 'rgba(250, 204, 21, 0.48)',
    bg1: '#854d0e',
    bg2: '#09090b',
    accent: '#facc15',
    contrastRatioOnObsidian: 13.14, // WCAG AAA
  },
  'uk-rinse-fm': {
    primary: '#987210',
    secondary: '#09090b',
    tertiary: '#eab308',
    glow: 'rgba(250, 204, 21, 0.48)',
    bg1: '#854d0e',
    bg2: '#09090b',
    accent: '#facc15',
    contrastRatioOnObsidian: 13.14,
  },

  // Worldwide FM — Global / Rare Groove / Ambient
  'worldwide-fm': {
    primary: '#19867a',
    secondary: '#041614',
    tertiary: '#14b8a6',
    glow: 'rgba(45, 212, 191, 0.48)',
    bg1: '#0f766e',
    bg2: '#041614',
    accent: '#2dd4bf',
    contrastRatioOnObsidian: 10.81, // WCAG AAA
  },
  'uk-worldwide-fm': {
    primary: '#19867a',
    secondary: '#041614',
    tertiary: '#14b8a6',
    glow: 'rgba(45, 212, 191, 0.48)',
    bg1: '#0f766e',
    bg2: '#041614',
    accent: '#2dd4bf',
    contrastRatioOnObsidian: 10.81,
  },

  // FIP Radio Paris — Eclectic / Chanson / Jazz / World
  'fip': {
    primary: '#ab3a70',
    secondary: '#150410',
    tertiary: '#ec4899',
    glow: 'rgba(244, 114, 182, 0.48)',
    bg1: '#be185d',
    bg2: '#150410',
    accent: '#f472b6',
    contrastRatioOnObsidian: 7.60, // WCAG AAA
  },
  'fr-fip-paris': {
    primary: '#ab3a70',
    secondary: '#150410',
    tertiary: '#ec4899',
    glow: 'rgba(244, 114, 182, 0.48)',
    bg1: '#be185d',
    bg2: '#150410',
    accent: '#f472b6',
    contrastRatioOnObsidian: 7.60,
  },
};

/**
 * Calibrated fallback array of 12 studio-grade broadcast palettes.
 * Replaces legacy unharmonised 8-palette array with WCAG-audited chromatic trios.
 */
export const CALIBRATED_FALLBACK_PALETTES: Array<{
  bg1: string;
  bg2: string;
  accent: string;
  name: string;
}> = [
  { bg1: '#881337', bg2: '#19060e', accent: '#fb7185', name: 'Broadcast Crimson' },
  { bg1: '#1e1b4b', bg2: '#090a10', accent: '#818cf8', name: 'Midnight Indigo' },
  { bg1: '#ea580c', bg2: '#140c08', accent: '#fb923c', name: 'Electric Amber' },
  { bg1: '#1d4ed8', bg2: '#070d1e', accent: '#60a5fa', name: 'Cobalt Broadcast' },
  { bg1: '#0f2b48', bg2: '#040b14', accent: '#fbbf24', name: 'Orchestral Gold' },
  { bg1: '#92400e', bg2: '#140b06', accent: '#f59e0b', name: 'Warm Amber Brass' },
  { bg1: '#0284c7', bg2: '#05131f', accent: '#38bdf8', name: 'Cyan Wave' },
  { bg1: '#c2410c', bg2: '#1a0802', accent: '#f97316', name: 'Heritage Vermilion' },
  { bg1: '#7e22ce', bg2: '#130421', accent: '#c084fc', name: 'Ultraviolet Pulse' },
  { bg1: '#854d0e', bg2: '#09090b', accent: '#facc15', name: 'Pirate Radio Gold' },
  { bg1: '#0f766e', bg2: '#041614', accent: '#2dd4bf', name: 'Teal Frequency' },
  { bg1: '#be185d', bg2: '#150410', accent: '#f472b6', name: 'Parisian Velvet' },
];

/**
 * Resolves verified brand palette for a given station by slug, UUID or loose name matching.
 */
export function getStationBrandPalette(identifier?: string | null): StationBrandPalette | undefined {
  if (!identifier) return undefined;
  const cleanId = identifier.trim().toLowerCase();

  // 1. Direct key match (slug or stationuuid)
  if (VERIFIED_STATION_PALETTES[cleanId]) {
    return VERIFIED_STATION_PALETTES[cleanId];
  }

  // 2. Pattern lookup for common names
  if (cleanId.includes('6music') || cleanId.includes('6 music')) return VERIFIED_STATION_PALETTES['bbc-6music'];
  if (cleanId.includes('nts')) return VERIFIED_STATION_PALETTES['nts-1'];
  if (cleanId.includes('kexp')) return VERIFIED_STATION_PALETTES['kexp'];
  if (cleanId.includes('capital')) return VERIFIED_STATION_PALETTES['capital-fm'];
  if (cleanId.includes('classic')) return VERIFIED_STATION_PALETTES['classic-fm'];
  if (cleanId.includes('jazz london') || cleanId.includes('jazzlondon')) return VERIFIED_STATION_PALETTES['jazz-london'];
  if (cleanId.includes('radio 1xtra') || cleanId.includes('1xtra')) return VERIFIED_STATION_PALETTES['bbc-1xtra'];
  if (cleanId.includes('radio 1') || cleanId.includes('radio1')) return VERIFIED_STATION_PALETTES['bbc-radio1'];
  if (cleanId.includes('radio 2') || cleanId.includes('radio2')) return VERIFIED_STATION_PALETTES['bbc-radio2'];
  if (cleanId.includes('rinse')) return VERIFIED_STATION_PALETTES['rinse-fm'];
  if (cleanId.includes('worldwide')) return VERIFIED_STATION_PALETTES['worldwide-fm'];
  if (cleanId.includes('fip')) return VERIFIED_STATION_PALETTES['fip'];

  return undefined;
}
