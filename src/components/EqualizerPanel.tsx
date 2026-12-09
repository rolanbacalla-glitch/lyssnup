import React, { useState } from 'react';
import { RotateCcw, Sliders } from 'lucide-react';
import {
  EQUALIZER_PRESETS,
  EqualizerPresetId,
} from '../audio/EqualizerChain';

const CUSTOM_EQ_STORAGE_KEY = 'verlune_eq_custom_bands';
const EQ_ENABLED_STORAGE_KEY = 'verlune_eq_enabled';
const EQ_PRESET_STORAGE_KEY = 'verlune_eq_preset';

interface ToneKnobProps {
  label: string;
  valueDb: number;
  onChange: (db: number) => void;
  disabled?: boolean;
}

const ToneKnob: React.FC<ToneKnobProps> = ({ label, valueDb, onChange, disabled }) => {
  const minDb = -12;
  const maxDb = 12;
  const norm = (valueDb - minDb) / (maxDb - minDb); // 0..1
  const sweep = 270;
  const startAngle = -135;
  const angle = startAngle + norm * sweep;
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const arcLength = (sweep / 360) * circumference;
  const dashOffset = arcLength * (1 - norm);

  return (
    <div className={`flex flex-col items-center gap-2 ${disabled ? 'opacity-45 pointer-events-none' : ''}`}>
      <span className="text-[11px] font-medium text-white/70">{label}</span>
      <div className="relative flex h-16 w-16 items-center justify-center">
        <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90">
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth="3.5"
            strokeDasharray={`${arcLength} ${circumference}`}
            strokeLinecap="round"
            transform="rotate(-45 32 32)"
          />
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.85)"
            strokeWidth="3.5"
            strokeDasharray={`${arcLength} ${circumference}`}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            transform="rotate(-45 32 32)"
          />
        </svg>
        <input
          type="range"
          min={minDb}
          max={maxDb}
          step={0.5}
          value={valueDb}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          aria-label={`${label} tone control`}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          style={{ transform: `rotate(${angle}deg)` }}
        />
      </div>
      <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono-tabular text-[11px] text-white/85">
        {valueDb >= 0 ? `+${valueDb.toFixed(1)}` : valueDb.toFixed(1)} dB
      </span>
    </div>
  );
};

export const EqualizerPanel: React.FC = () => {
  const [enabled, setEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(EQ_ENABLED_STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  });

  const [presetId, setPresetId] = useState<EqualizerPresetId | 'custom'>(() => {
    try {
      const saved = localStorage.getItem(EQ_PRESET_STORAGE_KEY);
      if (saved === 'custom') return 'custom';
      if (saved && EQUALIZER_PRESETS.some((p) => p.id === saved)) {
        return saved as EqualizerPresetId;
      }
    } catch {
      // Ignore storage errors
    }
    return 'flat';
  });

  const [preampDb, setPreampDb] = useState<number>(0);

  const [bands, setBands] = useState<[number, number, number, number, number]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_EQ_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length === 5) {
          return parsed as [number, number, number, number, number];
        }
      }
    } catch {
      // Ignore storage errors
    }
    return [0, 0, 0, 0, 0];
  });

  const toggleEnabled = () => {
    const next = !enabled;
    setEnabled(next);
    try {
      localStorage.setItem(EQ_ENABLED_STORAGE_KEY, String(next));
    } catch {
      // Ignore
    }
  };

  const selectPreset = (id: EqualizerPresetId) => {
    setPresetId(id);
    const preset = EQUALIZER_PRESETS.find((p) => p.id === id);
    if (preset) {
      setBands([...preset.gainsDb] as [number, number, number, number, number]);
    }
    try {
      localStorage.setItem(EQ_PRESET_STORAGE_KEY, id);
    } catch {
      // Ignore
    }
  };

  const updateToneBand = (index: number, db: number) => {
    const next = [...bands] as [number, number, number, number, number];
    next[index] = db;
    setBands(next);
    setPresetId('custom');
    try {
      localStorage.setItem(EQ_PRESET_STORAGE_KEY, 'custom');
      localStorage.setItem(CUSTOM_EQ_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  };

  const handleReset = () => {
    setPreampDb(0);
    selectPreset('flat');
  };

  return (
    <div className="space-y-4">
      {/* Equaliser Header & Enable Toggle */}
      <div className="rounded-2xl border border-white/10 bg-black/25 p-4 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/80">
              <Sliders className="h-4 w-4" />
            </div>
            <div>
              <h4 className="text-sm font-medium text-white">Equaliser</h4>
              <p className="text-xs text-white/55">{enabled ? 'Active' : 'Disabled'}</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            onClick={toggleEnabled}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              enabled ? 'bg-emerald-500/80' : 'bg-white/15'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Preamp Slider */}
        <div className={`space-y-1.5 ${!enabled ? 'opacity-45 pointer-events-none' : ''}`}>
          <div className="flex items-center justify-between text-xs">
            <span className="text-white/75">Preamp</span>
            <span className="font-mono-tabular text-white/90">
              {preampDb >= 0 ? `+${preampDb.toFixed(1)}` : preampDb.toFixed(1)} dB
            </span>
          </div>
          <input
            type="range"
            min={-12}
            max={12}
            step={0.5}
            value={preampDb}
            onChange={(e) => setPreampDb(parseFloat(e.target.value))}
            aria-label="Preamp gain"
            className="w-full accent-white/90"
          />
          <div className="flex justify-between font-mono-tabular text-[10px] text-white/45">
            <span>-12 dB</span>
            <span>0 dB</span>
            <span>+12 dB</span>
          </div>
        </div>

        {/* Presets + Reset */}
        <div className={`flex flex-wrap items-center justify-between gap-2 pt-1 ${!enabled ? 'opacity-45 pointer-events-none' : ''}`}>
          <div className="flex flex-wrap gap-1.5">
            {EQUALIZER_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectPreset(preset.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  presetId === preset.id
                    ? 'bg-white text-black'
                    : 'border border-white/10 bg-white/5 text-white/75 hover:bg-white/10'
                }`}
              >
                {preset.label}
              </button>
            ))}
            {presetId === 'custom' && (
              <span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-black">
                Custom
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-white/80 hover:bg-white/10"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        </div>
      </div>

      {/* Tone Controls (Bass, Mid & Treble) */}
      <div className="rounded-2xl border border-white/10 bg-black/25 p-4 space-y-4">
        <div>
          <h4 className="text-sm font-medium text-white">Tone Controls</h4>
          <p className="text-xs text-white/55">Bass, Mid &amp; Treble</p>
        </div>
        <div className="grid grid-cols-3 gap-3 pt-1">
          <ToneKnob
            label="Bass"
            valueDb={bands[0]}
            onChange={(db) => updateToneBand(0, db)}
            disabled={!enabled}
          />
          <ToneKnob
            label="Mid"
            valueDb={bands[2]}
            onChange={(db) => updateToneBand(2, db)}
            disabled={!enabled}
          />
          <ToneKnob
            label="Treble"
            valueDb={bands[4]}
            onChange={(db) => updateToneBand(4, db)}
            disabled={!enabled}
          />
        </div>
      </div>
    </div>
  );
};
