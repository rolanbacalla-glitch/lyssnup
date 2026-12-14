import React, { useEffect, useId, useRef, useState } from 'react';
import { RotateCcw, Sliders } from 'lucide-react';
import {
  EQUALIZER_PRESETS,
  EqualizerPresetId,
} from '../audio/EqualizerChain';

const CUSTOM_EQ_STORAGE_KEY = 'verlune_eq_custom_bands';
const EQ_ENABLED_STORAGE_KEY = 'verlune_eq_enabled';
const EQ_PRESET_STORAGE_KEY = 'verlune_eq_preset';
const EQ_PREAMP_STORAGE_KEY = 'verlune_eq_preamp_db';

const TOTAL_DOTS = 29;
const START_ANGLE = -135;
const END_ANGLE = 135;
const SWEEP_ANGLE = END_ANGLE - START_ANGLE;
const MIN_DB = -12;
const MAX_DB = 12;
const DB_STEP = 0.5;

interface KnobThemeStyles {
  accent: string;
  accentCore: string;
  accentGlow: string;
  isLight: boolean;
  knobBg: string;
}

function getKnobThemeStyles(theme: string): KnobThemeStyles {
  switch (theme) {
    case 'ambient-dark':
      return {
        accent: '#2CE2CE',
        accentCore: '#A7F3D0',
        accentGlow: 'rgba(44, 226, 206, 0.55)',
        isLight: false,
        knobBg: 'linear-gradient(180deg, #252830 0%, #1b1d23 55%, #13151a 100%)',
      };
    case 'iridescent-glass':
      return {
        accent: '#A78BFA',
        accentCore: '#DDD6FE',
        accentGlow: 'rgba(167, 139, 250, 0.58)',
        isLight: false,
        knobBg:
          'radial-gradient(120% 90% at 28% 12%, rgba(255, 255, 255, 0.24) 0%, rgba(221, 214, 254, 0.05) 42%, transparent 72%), linear-gradient(155deg, rgba(44, 38, 68, 0.56) 0%, rgba(20, 21, 34, 0.68) 54%, rgba(14, 16, 26, 0.80) 100%)',
      };
    case 'glassmorphism':
      return {
        accent: '#60A5FA',
        accentCore: '#E0F2FE',
        accentGlow: 'rgba(96, 165, 250, 0.6)',
        isLight: false,
        knobBg:
          'radial-gradient(120% 90% at 28% 12%, rgba(255, 255, 255, 0.26) 0%, rgba(255, 255, 255, 0.04) 42%, transparent 72%), linear-gradient(155deg, rgba(48, 60, 88, 0.62) 0%, rgba(22, 29, 46, 0.72) 54%, rgba(12, 16, 28, 0.84) 100%)',
      };
    case 'studio-waveform':
      return {
        accent: '#FF5500',
        accentCore: '#FED7AA',
        accentGlow: 'rgba(255, 85, 0, 0.58)',
        isLight: false,
        knobBg: 'linear-gradient(180deg, #28282c 0%, #1e1e22 55%, #161619 100%)',
      };
    case 'silver-hifi':
      return {
        accent: '#2563EB',
        accentCore: '#93C5FD',
        accentGlow: 'rgba(37, 99, 235, 0.45)',
        isLight: true,
        knobBg: 'linear-gradient(180deg, #f3f4f6 0%, #d1d5db 55%, #b8bec7 100%)',
      };
    default:
      return {
        accent: '#ffffff',
        accentCore: '#ffffff',
        accentGlow: 'rgba(255, 255, 255, 0.5)',
        isLight: false,
        knobBg: 'linear-gradient(180deg, #2b2b2f 0%, #222226 55%, #1b1b1e 100%)',
      };
  }
}

function useDocumentTheme(): string {
  const [theme, setTheme] = useState<string>(() => {
    if (typeof document === 'undefined') return 'default';
    return document.documentElement.getAttribute('data-theme') || 'default';
  });

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const root = document.documentElement;
    const sync = () => setTheme(root.getAttribute('data-theme') || 'default');
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  return theme;
}

function clampAndSnapDb(rawDb: number): number {
  const clamped = Math.max(MIN_DB, Math.min(MAX_DB, rawDb));
  const snapped = Math.round(clamped / DB_STEP) * DB_STEP;
  return Object.is(snapped, -0) ? 0 : snapped;
}

function formatDb(valueDb: number): string {
  if (Math.abs(valueDb) < 0.05) return '0.0 dB';
  return `${valueDb > 0 ? `+${valueDb.toFixed(1)}` : valueDb.toFixed(1)} dB`;
}

interface ToneKnobProps {
  label: string;
  freqLabel: string;
  valueDb: number;
  onChange: (db: number) => void;
  disabled?: boolean;
  themeStyles: KnobThemeStyles;
}

const ToneKnob: React.FC<ToneKnobProps> = ({
  label,
  freqLabel,
  valueDb,
  onChange,
  disabled = false,
  themeStyles,
}) => {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const glowFilterId = `verlune-tone-glow-${safeId}`;
  const haloGradientId = `verlune-tone-halo-${safeId}`;

  const [isDragging, setIsDragging] = useState(false);
  const [draftDb, setDraftDb] = useState<number | null>(null);
  const dragStartRef = useRef<{ lastAngle: number; currentNorm: number } | null>(null);

  const effectiveDb = draftDb !== null ? draftDb : valueDb;
  const norm = Math.max(0, Math.min(1, (effectiveDb - MIN_DB) / (MAX_DB - MIN_DB)));
  const knobRotation = START_ANGLE + norm * SWEEP_ANGLE;
  const isUnlitState = disabled || norm <= 0.001;

  const getPointerAngle = (clientX: number, clientY: number, el: HTMLDivElement) => {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientX - cx, -(clientY - cy)) * 180) / Math.PI;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDraftDb(effectiveDb);
    dragStartRef.current = {
      lastAngle: getPointerAngle(e.clientX, e.clientY, e.currentTarget),
      currentNorm: norm,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !isDragging || !dragStartRef.current) return;
    const angle = getPointerAngle(e.clientX, e.clientY, e.currentTarget);
    let deltaAngle = angle - dragStartRef.current.lastAngle;
    if (deltaAngle > 180) deltaAngle -= 360;
    if (deltaAngle < -180) deltaAngle += 360;

    const nextNorm = Math.max(
      0,
      Math.min(1, dragStartRef.current.currentNorm + deltaAngle / SWEEP_ANGLE)
    );
    dragStartRef.current.lastAngle = angle;
    dragStartRef.current.currentNorm = nextNorm;

    const snappedDb = clampAndSnapDb(MIN_DB + nextNorm * (MAX_DB - MIN_DB));
    setDraftDb(snappedDb);
    if (snappedDb !== valueDb) {
      onChange(snappedDb);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
    if (draftDb !== null && draftDb !== valueDb) {
      onChange(draftDb);
    }
    setDraftDb(null);
    dragStartRef.current = null;
  };

  const handleDoubleClick = () => {
    if (disabled) return;
    setDraftDb(null);
    onChange(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(clampAndSnapDb(effectiveDb + DB_STEP));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(clampAndSnapDb(effectiveDb - DB_STEP));
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      onChange(clampAndSnapDb(effectiveDb + 2));
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      onChange(clampAndSnapDb(effectiveDb - 2));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(MIN_DB);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(MAX_DB);
    } else if (e.key === '0' || e.key === 'Backspace') {
      e.preventDefault();
      onChange(0);
    }
  };

  return (
    <div
      className={`flex flex-col items-center gap-2 select-none transition-opacity duration-200 ${
        disabled ? 'opacity-45 pointer-events-none' : ''
      }`}
    >
      <div className="flex flex-col items-center text-center leading-tight">
        <span className="text-xs font-semibold tracking-wide text-white">{label}</span>
        <span className="font-mono-tabular text-[10px] text-[#9CA3AF]">{freqLabel}</span>
      </div>

      {/* Rotary Knob + LED Arc (matched to VolumeKnobPopover) */}
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={`${label} tone control (${freqLabel})`}
        aria-valuemin={MIN_DB}
        aria-valuemax={MAX_DB}
        aria-valuenow={effectiveDb}
        aria-valuetext={formatDb(effectiveDb)}
        aria-disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onKeyDown={handleKeyDown}
        title="Drag dial or double-click to reset to 0.0 dB"
        className="relative flex h-[min(24vw,108px)] w-[min(24vw,108px)] sm:h-32 sm:w-32 md:h-36 md:w-36 items-center justify-center rounded-full touch-none cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        {/* LED Dots Arc */}
        <svg
          viewBox="0 0 200 200"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          <defs>
            <filter
              id={glowFilterId}
              filterUnits="userSpaceOnUse"
              x="-40"
              y="-40"
              width="280"
              height="280"
            >
              <feGaussianBlur stdDeviation="2.4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <radialGradient id={haloGradientId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={themeStyles.accent} stopOpacity="0.62" />
              <stop offset="45%" stopColor={themeStyles.accent} stopOpacity="0.22" />
              <stop offset="100%" stopColor={themeStyles.accent} stopOpacity="0" />
            </radialGradient>
          </defs>

          {Array.from({ length: TOTAL_DOTS }).map((_, idx) => {
            const dotFraction = idx / (TOTAL_DOTS - 1);
            const angleDeg = START_ANGLE + dotFraction * SWEEP_ANGLE;
            const angleRad = ((angleDeg - 90) * Math.PI) / 180;
            const radius = 88;
            const cx = 100 + radius * Math.cos(angleRad);
            const cy = 100 + radius * Math.sin(angleRad);
            const isLit = !isUnlitState && angleDeg <= knobRotation + 0.5;

            if (!isLit) {
              return (
                <g key={idx}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={2.1}
                    fill={
                      themeStyles.isLight
                        ? 'rgba(15, 23, 42, 0.16)'
                        : 'rgba(0, 0, 0, 0.55)'
                    }
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={1.6}
                    fill={themeStyles.isLight ? 'rgba(30, 41, 59, 0.36)' : '#1a1b20'}
                    stroke={
                      themeStyles.isLight
                        ? 'rgba(255, 255, 255, 0.5)'
                        : 'rgba(255, 255, 255, 0.16)'
                    }
                    strokeWidth={0.45}
                  />
                  <circle
                    cx={cx - 0.45}
                    cy={cy - 0.45}
                    r={0.5}
                    fill={
                      themeStyles.isLight
                        ? 'rgba(255, 255, 255, 0.7)'
                        : 'rgba(255, 255, 255, 0.28)'
                    }
                  />
                </g>
              );
            }

            return (
              <g key={idx}>
                <circle cx={cx} cy={cy} r={8.8} fill={`url(#${haloGradientId})`} />
                <circle
                  cx={cx}
                  cy={cy}
                  r={2.35}
                  filter={`url(#${glowFilterId})`}
                  fill={themeStyles.accent}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={1.15}
                  fill="#FFFFFF"
                  opacity={themeStyles.isLight ? 0.9 : 0.96}
                />
              </g>
            );
          })}
        </svg>

        {/* Matte Rotary Knob Cap (fixed lighting + rotating indicator marker) */}
        <div
          className="relative flex h-[72%] w-[72%] items-center justify-center rounded-full"
          style={{
            background: themeStyles.knobBg,
            boxShadow: themeStyles.isLight
              ? '0 12px 24px rgba(0, 0, 0, 0.22), inset 0 1.5px 1px rgba(255, 255, 255, 0.8), inset 0 -1px 1px rgba(0, 0, 0, 0.15)'
              : '0 16px 30px rgba(0, 0, 0, 0.8), 0 6px 12px rgba(0, 0, 0, 0.55), inset 0 1.5px 1px rgba(255, 255, 255, 0.24), inset 0 -1px 1px rgba(147, 197, 253, 0.14)',
          }}
        >
          <div
            className="pointer-events-none absolute inset-0 flex justify-center"
            style={{
              transform: `rotate(${knobRotation}deg)`,
              transition: isDragging
                ? 'none'
                : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <span
              className="mt-2 sm:mt-2.5 h-2.5 sm:h-3 w-1 sm:w-1.5 rounded-full transition-[background-color,box-shadow] duration-200"
              style={{
                backgroundColor: isUnlitState
                  ? themeStyles.isLight
                    ? 'rgba(15, 23, 42, 0.28)'
                    : 'rgba(255, 255, 255, 0.22)'
                  : themeStyles.accent,
                boxShadow: isUnlitState ? 'none' : `0 0 9px ${themeStyles.accentGlow}`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Clean Tabular Readout (double-click knob or tap readout to zero) */}
      <button
        type="button"
        onClick={() => !disabled && onChange(0)}
        disabled={disabled || Math.abs(effectiveDb) < 0.05}
        title={Math.abs(effectiveDb) >= 0.05 ? `Reset ${label} to 0.0 dB` : `${label} at 0.0 dB`}
        className="font-mono-tabular text-xs font-semibold text-white disabled:text-[#9CA3AF] disabled:cursor-default hover:opacity-80 transition-opacity"
      >
        {formatDb(effectiveDb)}
      </button>
    </div>
  );
};

export const EqualizerPanel: React.FC = () => {
  const theme = useDocumentTheme();
  const themeStyles = getKnobThemeStyles(theme);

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

  const [preampDb, setPreampDb] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(EQ_PREAMP_STORAGE_KEY);
      if (raw !== null) {
        const parsed = Number.parseFloat(raw);
        if (Number.isFinite(parsed)) {
          return clampAndSnapDb(parsed);
        }
      }
    } catch {
      // Ignore storage errors
    }
    return 0;
  });

  const [bands, setBands] = useState<[number, number, number, number, number]>(() => {
    try {
      const savedPreset = localStorage.getItem(EQ_PRESET_STORAGE_KEY);
      if (savedPreset && savedPreset !== 'custom') {
        const presetMatch = EQUALIZER_PRESETS.find((p) => p.id === savedPreset);
        if (presetMatch) {
          return [...presetMatch.gains] as [number, number, number, number, number];
        }
      }
      const raw = localStorage.getItem(CUSTOM_EQ_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length === 5) {
          return parsed.map((v) =>
            typeof v === 'number' && Number.isFinite(v) ? clampAndSnapDb(v) : 0
          ) as [number, number, number, number, number];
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

  const handlePreampChange = (db: number) => {
    const next = clampAndSnapDb(db);
    setPreampDb(next);
    try {
      localStorage.setItem(EQ_PREAMP_STORAGE_KEY, String(next));
    } catch {
      // Ignore
    }
  };

  const selectPreset = (id: EqualizerPresetId) => {
    setPresetId(id);
    const preset = EQUALIZER_PRESETS.find((p) => p.id === id);
    if (preset) {
      const nextBands = [...preset.gains] as [number, number, number, number, number];
      setBands(nextBands);
      try {
        localStorage.setItem(CUSTOM_EQ_STORAGE_KEY, JSON.stringify(nextBands));
      } catch {
        // Ignore
      }
    }
    try {
      localStorage.setItem(EQ_PRESET_STORAGE_KEY, id);
    } catch {
      // Ignore
    }
  };

  const updateToneBand = (index: number, db: number) => {
    const next = [...bands] as [number, number, number, number, number];
    next[index] = clampAndSnapDb(db);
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
    handlePreampChange(0);
    selectPreset('flat');
  };

  const activePresetMeta = EQUALIZER_PRESETS.find((p) => p.id === presetId);

  return (
    <section
      aria-labelledby="equaliser-tone-heading"
      className="tvos-glass rounded-3xl p-5 sm:p-6 md:col-span-2 space-y-6"
    >
      {/* Unified Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Sliders className="h-5 w-5 text-white shrink-0" />
          <div className="min-w-0">
            <h2
              id="equaliser-tone-heading"
              className="font-display text-lg font-semibold text-white"
            >
              Equaliser &amp; Tone Controls
            </h2>
            <p className="text-xs text-[#9CA3AF]">
              {enabled
                ? activePresetMeta
                  ? `${activePresetMeta.label} curve · ${activePresetMeta.description}`
                  : 'Custom Bass, Mid & Treble response active'
                : 'Bypassed — switch on to engage preamp gain and tone shaping'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            disabled={!enabled}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/12 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            role="switch"
            aria-label="Toggle equaliser and tone controls"
            aria-checked={enabled}
            onClick={toggleEnabled}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
              enabled ? 'bg-white' : 'bg-white/15'
            }`}
          >
            <span
              className={`block h-5 w-5 rounded-full transition-transform ${
                enabled
                  ? 'translate-x-6 bg-[#070709]'
                  : 'translate-x-1 bg-white'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Main Split Layout: Equaliser (Preamp & Presets) + Tone Controls (3 Rotary LED Knobs) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start border-t border-white/10 pt-5">
        {/* Left Zone: Preamp + EQ Presets */}
        <div
          className={`lg:col-span-5 space-y-5 transition-opacity duration-200 ${
            !enabled ? 'opacity-45 pointer-events-none' : ''
          }`}
        >
          {/* Preamp Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-white font-medium">Preamp Gain</span>
              <button
                type="button"
                onClick={() => handlePreampChange(0)}
                disabled={Math.abs(preampDb) < 0.05}
                title="Click to reset preamp to 0.0 dB"
                className="font-mono-tabular text-xs font-semibold text-white disabled:text-[#9CA3AF] disabled:cursor-default hover:opacity-80 transition-opacity"
              >
                {formatDb(preampDb)}
              </button>
            </div>
            <input
              type="range"
              min={MIN_DB}
              max={MAX_DB}
              step={DB_STEP}
              value={preampDb}
              onChange={(e) => handlePreampChange(Number.parseFloat(e.target.value))}
              onDoubleClick={() => handlePreampChange(0)}
              aria-label="Preamp gain"
              className="w-full accent-white"
            />
            <div className="flex justify-between font-mono-tabular text-[10px] text-[#9CA3AF]">
              <span>-12 dB</span>
              <span>0 dB</span>
              <span>+12 dB</span>
            </div>
          </div>

          {/* Preset Curves */}
          <div className="space-y-2.5 border-t border-white/10 pt-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-sm font-medium text-white">Curve Presets</span>
              {presetId === 'custom' && (
                <span className="font-mono-tabular text-[11px] text-[#9CA3AF]">
                  Custom tone active
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {EQUALIZER_PRESETS.map((preset) => {
                const selected = presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => selectPreset(preset.id)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      selected
                        ? 'border-white bg-white text-[#070709] font-semibold'
                        : 'border-white/12 bg-white/[0.05] text-[#D1D5DB] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Zone: 3-Band Tone Controls */}
        <div className="lg:col-span-7 border-t border-white/10 pt-5 lg:border-t-0 lg:pt-0 lg:border-l lg:border-white/10 lg:pl-6 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">Tone Controls</h3>
            <span className="hidden sm:inline text-xs text-[#9CA3AF]">
              Drag dials or double-click to reset · Bass, Mid &amp; Treble
            </span>
            <span className="sm:hidden text-xs text-[#9CA3AF]">
              Tap dB value to reset
            </span>
          </div>

          {/* Mobile Phones (<640px): Tactile Horizontal Sliders */}
          <div
            className={`sm:hidden space-y-4 pt-1 transition-opacity duration-200 ${
              !enabled ? 'opacity-45 pointer-events-none' : ''
            }`}
          >
            {[
              { label: 'Bass', freq: '60 Hz', index: 0, value: bands[0] },
              { label: 'Mid', freq: '910 Hz', index: 2, value: bands[2] },
              { label: 'Treble', freq: '14 kHz', index: 4, value: bands[4] },
            ].map((band) => (
              <div key={band.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-baseline gap-2">
                    <span className="font-semibold text-white">{band.label}</span>
                    <span className="font-mono-tabular text-[10px] text-[#9CA3AF]">
                      {band.freq}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateToneBand(band.index, 0)}
                    disabled={Math.abs(band.value) < 0.05}
                    className="font-mono-tabular text-xs font-semibold text-white disabled:text-[#9CA3AF] min-h-[28px] px-1"
                  >
                    {formatDb(band.value)}
                  </button>
                </div>
                <input
                  type="range"
                  min={MIN_DB}
                  max={MAX_DB}
                  step={DB_STEP}
                  value={band.value}
                  onChange={(e) =>
                    updateToneBand(band.index, Number.parseFloat(e.target.value))
                  }
                  aria-label={`${band.label} tone control (${band.freq})`}
                  className="w-full h-7 accent-white cursor-pointer"
                />
              </div>
            ))}
          </div>

          {/* Tablet & Desktop (>=640px): Rotary LED Tone Dials */}
          <div className="hidden sm:grid grid-cols-3 gap-5 pt-1 justify-items-center">
            <ToneKnob
              label="Bass"
              freqLabel="60 Hz"
              valueDb={bands[0]}
              onChange={(db) => updateToneBand(0, db)}
              disabled={!enabled}
              themeStyles={themeStyles}
            />
            <ToneKnob
              label="Mid"
              freqLabel="910 Hz"
              valueDb={bands[2]}
              onChange={(db) => updateToneBand(2, db)}
              disabled={!enabled}
              themeStyles={themeStyles}
            />
            <ToneKnob
              label="Treble"
              freqLabel="14 kHz"
              valueDb={bands[4]}
              onChange={(db) => updateToneBand(4, db)}
              disabled={!enabled}
              themeStyles={themeStyles}
            />
          </div>
        </div>
      </div>
    </section>
  );
};
