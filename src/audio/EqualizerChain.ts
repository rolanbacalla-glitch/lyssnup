export type EqPresetId =
  | 'flat'
  | 'warm-vinyl'
  | 'bass-boost'
  | 'vocal-podcast'
  | 'late-night';

export type EqualizerPresetId = EqPresetId;
export { EQ_PRESETS as EQUALIZER_PRESETS };

export interface EqBandConfig {
  frequency: number;
  type: BiquadFilterType;
  q?: number;
}

export interface EqPresetDefinition {
  id: EqPresetId;
  label: string;
  description: string;
  /** Gain in dB for [60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz] */
  gains: readonly [number, number, number, number, number];
}

const STORAGE_KEY = 'verlune_eq_preset';
const DEFAULT_PRESET: EqPresetId = 'flat';

const EQ_BANDS: readonly EqBandConfig[] = [
  { frequency: 60, type: 'lowshelf' },
  { frequency: 230, type: 'peaking', q: 1.0 },
  { frequency: 910, type: 'peaking', q: 1.0 },
  { frequency: 3600, type: 'peaking', q: 1.0 },
  { frequency: 14000, type: 'highshelf' },
] as const;

export const EQ_PRESETS: readonly EqPresetDefinition[] = [
  {
    id: 'flat',
    label: 'Flat',
    description: 'Neutral reference response with no colouration.',
    gains: [0, 0, 0, 0, 0],
  },
  {
    id: 'warm-vinyl',
    label: 'Warm Vinyl',
    description: 'Gentle low-end warmth with softened upper-treble.',
    gains: [2.5, 1.5, 0.5, -1.0, -2.5],
  },
  {
    id: 'bass-boost',
    label: 'Bass Boost',
    description: 'Deep sub-bass and punchy low-mid emphasis.',
    gains: [5.5, 3.0, 0, 0.5, 1.0],
  },
  {
    id: 'vocal-podcast',
    label: 'Vocal & Podcast',
    description: 'Clearer speech presence with reduced low-end rumble.',
    gains: [-3.0, -1.0, 2.0, 3.5, 1.0],
  },
  {
    id: 'late-night',
    label: 'Late Night',
    description: 'Balanced, gentle listening profile for lower volumes.',
    gains: [-2.0, 1.0, 1.5, 1.0, -1.5],
  },
] as const;

const PRESET_MAP = new Map<EqPresetId, EqPresetDefinition>(
  EQ_PRESETS.map((preset) => [preset.id, preset]),
);

function readPersistedPreset(): EqPresetId {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_PRESET;
    }
    const stored = window.localStorage.getItem(STORAGE_KEY) as EqPresetId | null;
    if (stored && PRESET_MAP.has(stored)) {
      return stored;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return DEFAULT_PRESET;
}

function writePersistedPreset(preset: EqPresetId): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, preset);
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

/**
 * 5-band Web Audio BiquadFilterNode equaliser chain with preset persistence.
 */
export class EqualizerChain {
  public readonly input: AudioNode;
  public readonly output: AudioNode;

  private readonly context: AudioContext;
  private readonly filters: BiquadFilterNode[];
  private currentPreset: EqPresetId;

  constructor(context: AudioContext, initialPreset?: EqPresetId) {
    this.context = context;
    this.filters = EQ_BANDS.map((band) => {
      const filter = context.createBiquadFilter();
      filter.type = band.type;
      filter.frequency.value = band.frequency;
      if (band.q !== undefined) {
        filter.Q.value = band.q;
      }
      filter.gain.value = 0;
      return filter;
    });

    for (let i = 0; i < this.filters.length - 1; i += 1) {
      this.filters[i].connect(this.filters[i + 1]);
    }

    this.input = this.filters[0];
    this.output = this.filters[this.filters.length - 1];

    const resolvedPreset =
      initialPreset && PRESET_MAP.has(initialPreset)
        ? initialPreset
        : readPersistedPreset();

    this.currentPreset = resolvedPreset;
    this.applyGains(resolvedPreset, false);
  }

  public getPreset(): EqPresetId {
    return this.currentPreset;
  }

  public getPresets(): EqPresetDefinition[] {
    return EQ_PRESETS.map((preset) => ({
      ...preset,
      gains: [...preset.gains] as [number, number, number, number, number],
    }));
  }

  public setPreset(preset: EqPresetId): void {
    const resolved = PRESET_MAP.has(preset) ? preset : DEFAULT_PRESET;
    this.currentPreset = resolved;
    this.applyGains(resolved, true);
    writePersistedPreset(resolved);
  }

  public dispose(): void {
    for (const filter of this.filters) {
      filter.disconnect();
    }
  }

  private applyGains(presetId: EqPresetId, smooth: boolean): void {
    const preset = PRESET_MAP.get(presetId) ?? PRESET_MAP.get(DEFAULT_PRESET)!;
    const now = this.context.currentTime;

    this.filters.forEach((filter, index) => {
      const targetGain = preset.gains[index] ?? 0;
      if (smooth) {
        filter.gain.setTargetAtTime(targetGain, now, 0.015);
      } else {
        filter.gain.value = targetGain;
      }
    });
  }
}
