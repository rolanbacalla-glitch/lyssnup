import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Minus, Plus, Volume, Volume1, Volume2, VolumeX } from 'lucide-react';

interface VolumeKnobPopoverProps {
  volume: number;
  muted: boolean;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  /** Optional alignment for the popout panel */
  align?: 'left' | 'right' | 'center';
  /** Optional extra class for the trigger button */
  buttonClassName?: string;
  /** Visual variant: 'pill' (visible button chrome), 'plain' (bare dock icon), or 'ghost-pill' (invisible hero pill specs revealing tap gesture) */
  variant?: 'pill' | 'plain' | 'ghost-pill';
}

const TOTAL_DOTS = 29;
const START_ANGLE = -135; // degrees (0 = top/12 o'clock)
const END_ANGLE = 135;
const SWEEP_ANGLE = END_ANGLE - START_ANGLE; // 270 deg

// Hearing-safety & EN 50332 / WHO aligned volume zones:
// 0-70%: Safe (Theme CTA) | 71-85%: Caution (Amber Warning) | 86-100%: High Risk (Red Unsafe)
const SAFE_VOLUME_MAX = 0.7;
const WARNING_VOLUME_MAX = 0.85;

type VolumeSafetyZone = 'safe' | 'warning' | 'unsafe';

function getVolumeZone(level: number): VolumeSafetyZone {
  if (level > WARNING_VOLUME_MAX + 0.001) return 'unsafe';
  if (level > SAFE_VOLUME_MAX + 0.001) return 'warning';
  return 'safe';
}

function getZoneLighting(
  zone: VolumeSafetyZone,
  themeStyles: {
    accent: string;
    accentCore: string;
    accentGlow: string;
    isLight: boolean;
  }
): {
  color: string;
  core: string;
  glow: string;
  haloId: string;
} {
  if (zone === 'unsafe') {
    return {
      color: themeStyles.isLight ? '#DC2626' : '#EF4444',
      core: '#FEE2E2',
      glow: themeStyles.isLight ? 'rgba(220, 38, 38, 0.52)' : 'rgba(239, 68, 68, 0.68)',
      haloId: 'lyssn-led-halo-unsafe',
    };
  }
  if (zone === 'warning') {
    return {
      color: themeStyles.isLight ? '#D97706' : '#F59E0B',
      core: '#FEF3C7',
      glow: themeStyles.isLight ? 'rgba(217, 119, 6, 0.5)' : 'rgba(245, 158, 11, 0.64)',
      haloId: 'lyssn-led-halo-warning',
    };
  }
  return {
    color: themeStyles.accent,
    core: themeStyles.accentCore,
    glow: themeStyles.accentGlow,
    haloId: 'lyssn-led-halo-safe',
  };
}

function getThemeStyles(): {
  accent: string;
  accentCore: string;
  accentGlow: string;
  isLight: boolean;
  popoutBg: string;
  knobBg: string;
} {
  if (typeof document === 'undefined') {
    return {
      accent: '#ffffff',
      accentCore: '#ffffff',
      accentGlow: 'rgba(255, 255, 255, 0.5)',
      isLight: false,
      popoutBg: 'verlune-volume-glass bg-[#1d1d20] border-white/10 text-white',
      knobBg: 'linear-gradient(180deg, #2b2b2f 0%, #222226 55%, #1b1b1e 100%)',
    };
  }
  const theme = document.documentElement.getAttribute('data-theme') || 'default';
  switch (theme) {
    case 'ambient-dark':
      return {
        accent: '#2CE2CE',
        accentCore: '#A7F3D0',
        accentGlow: 'rgba(44, 226, 206, 0.55)',
        isLight: false,
        popoutBg: 'verlune-volume-glass bg-[#12141a] border-[#2CE2CE]/20 text-white',
        knobBg: 'linear-gradient(180deg, #252830 0%, #1b1d23 55%, #13151a 100%)',
      };
    case 'iridescent-glass':
      return {
        accent: '#A78BFA',
        accentCore: '#DDD6FE',
        accentGlow: 'rgba(167, 139, 250, 0.58)',
        isLight: false,
        popoutBg: 'verlune-volume-glass border-white/15 text-white',
        knobBg:
          'radial-gradient(120% 90% at 28% 12%, rgba(255, 255, 255, 0.24) 0%, rgba(221, 214, 254, 0.05) 42%, transparent 72%), linear-gradient(155deg, rgba(44, 38, 68, 0.56) 0%, rgba(20, 21, 34, 0.68) 54%, rgba(14, 16, 26, 0.80) 100%)',
      };
    case 'glassmorphism':
      return {
        accent: '#60A5FA',
        accentCore: '#E0F2FE',
        accentGlow: 'rgba(96, 165, 250, 0.6)',
        isLight: false,
        popoutBg: 'verlune-volume-glass border-white/15 text-white',
        knobBg:
          'radial-gradient(120% 90% at 28% 12%, rgba(255, 255, 255, 0.26) 0%, rgba(255, 255, 255, 0.04) 42%, transparent 72%), linear-gradient(155deg, rgba(48, 60, 88, 0.62) 0%, rgba(22, 29, 46, 0.72) 54%, rgba(12, 16, 28, 0.84) 100%)',
      };
    case 'studio-waveform':
      return {
        accent: '#FF5500',
        accentCore: '#FED7AA',
        accentGlow: 'rgba(255, 85, 0, 0.58)',
        isLight: false,
        popoutBg: 'verlune-volume-glass bg-[#18181c] border-white/12 text-[#eaeaea]',
        knobBg: 'linear-gradient(180deg, #28282c 0%, #1e1e22 55%, #161619 100%)',
      };
    case 'silver-hifi':
      return {
        accent: '#2563EB',
        accentCore: '#93C5FD',
        accentGlow: 'rgba(37, 99, 235, 0.45)',
        isLight: true,
        popoutBg: 'verlune-volume-glass bg-[#e4e7ec] border-black/15 text-[#111827]',
        knobBg: 'linear-gradient(180deg, #f3f4f6 0%, #d1d5db 55%, #b8bec7 100%)',
      };
    default:
      return {
        accent: '#ffffff',
        accentCore: '#ffffff',
        accentGlow: 'rgba(255, 255, 255, 0.5)',
        isLight: false,
        popoutBg: 'verlune-volume-glass bg-[#1d1d20] border-white/10 text-white',
        knobBg: 'linear-gradient(180deg, #2b2b2f 0%, #222226 55%, #1b1b1e 100%)',
      };
  }
}

function formatVolumeLevel(vol: number, muted: boolean): string {
  if (muted || vol <= 0.001) return '0';
  return `${Math.max(1, Math.round(vol * 100))}`;
}

export const VolumeKnobPopover: React.FC<VolumeKnobPopoverProps> = ({
  volume,
  muted,
  onVolumeChange,
  onToggleMute,
  align = 'right',
  buttonClassName = '',
  variant = 'pill',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [draftVolume, setDraftVolume] = useState<number | null>(null);
  const [volumePulse, setVolumePulse] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{
    top: number;
    left: number;
    placement: 'top' | 'bottom';
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ lastAngle: number; currentVol: number; startVol: number } | null>(null);
  const commitTimerRef = useRef<number | null>(null);
  const prevSyncedRef = useRef<{ volume: number; muted: boolean }>({ volume, muted });

  useEffect(() => {
    const prev = prevSyncedRef.current;
    if (Math.abs(prev.volume - volume) > 0.004 || prev.muted !== muted) {
      prevSyncedRef.current = { volume, muted };
      if (!isDragging) {
        setVolumePulse(true);
        const timer = window.setTimeout(() => setVolumePulse(false), 260);
        return () => window.clearTimeout(timer);
      }
    }
    return undefined;
  }, [volume, muted, isDragging]);

  const effectiveVolume = muted
    ? 0
    : Math.max(0, Math.min(1, draftVolume !== null ? draftVolume : volume));
  const knobRotation = START_ANGLE + effectiveVolume * SWEEP_ANGLE;

  const scheduleVolumeCommit = useCallback(
    (nextVol: number, immediate = false) => {
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
        commitTimerRef.current = null;
      }
      if (immediate) {
        onVolumeChange(nextVol);
        return;
      }
      commitTimerRef.current = window.setTimeout(() => {
        commitTimerRef.current = null;
        onVolumeChange(nextVol);
      }, 200);
    },
    [onVolumeChange]
  );

  useEffect(() => {
    return () => {
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
      }
    };
  }, []);

  // Position fixed portal popover above the trigger button
  useEffect(() => {
    if (!isOpen) return;
    const updatePosition = () => {
      if (!buttonRef.current) return;
      const rect = buttonRef.current.getBoundingClientRect();
      const popWidth = 256; // w-64
      const popHeight = 336;
      const margin = 12;
      let left =
        align === 'left'
          ? rect.left
          : align === 'right'
            ? rect.right - popWidth
            : rect.left + rect.width / 2 - popWidth / 2;
      left = Math.max(margin, Math.min(window.innerWidth - popWidth - margin, left));

      const openBelow = rect.top - popHeight - margin < 0;
      const top = openBelow ? rect.bottom + margin : rect.top - margin;
      setPopoverPos({ top, left, placement: openBelow ? 'bottom' : 'top' });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, align]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const updateVolumeFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      if (!knobRef.current) return;
      const rect = knobRef.current.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      // Angle in degrees where 0 is top (12 o'clock), -135 is bottom-left, +135 is bottom-right
      let angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
      if (angle < START_ANGLE) angle = START_ANGLE;
      if (angle > END_ANGLE) angle = END_ANGLE;
      const nextVol = (angle - START_ANGLE) / SWEEP_ANGLE;
      onVolumeChange(Math.round(nextVol * 100) / 100);
    },
    [onVolumeChange]
  );

  const getPointerAngle = (clientX: number, clientY: number, el: HTMLDivElement) => {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientX - cx, -(clientY - cy)) * 180) / Math.PI;
  };

  const handleKnobPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDraftVolume(effectiveVolume);
    dragStartRef.current = {
      lastAngle: getPointerAngle(e.clientX, e.clientY, e.currentTarget),
      currentVol: effectiveVolume,
      startVol: effectiveVolume,
    };
  };

  const handleKnobPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const angle = getPointerAngle(e.clientX, e.clientY, e.currentTarget);
    let deltaAngle = angle - dragStartRef.current.lastAngle;
    if (deltaAngle > 180) deltaAngle -= 360;
    if (deltaAngle < -180) deltaAngle += 360;

    const nextVol = Math.max(
      0,
      Math.min(1, dragStartRef.current.currentVol + deltaAngle / SWEEP_ANGLE)
    );
    dragStartRef.current.lastAngle = angle;
    dragStartRef.current.currentVol = nextVol;
    setDraftVolume(nextVol);
    scheduleVolumeCommit(nextVol, false);
  };

  const handleKnobPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      setIsDragging(false);
      if (
        draftVolume !== null &&
        dragStartRef.current &&
        Math.abs(draftVolume - dragStartRef.current.startVol) > 0.001
      ) {
        scheduleVolumeCommit(draftVolume, true);
      }
      setDraftVolume(null);
      dragStartRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.03 : -0.03;
    const nextVol = Math.max(0, Math.min(1, effectiveVolume + step));
    onVolumeChange(Math.round(nextVol * 100) / 100);
  };

  const alignClass =
    align === 'left'
      ? 'left-0'
      : align === 'center'
        ? 'left-1/2 -translate-x-1/2'
        : 'right-0';

  const stepVolume = useCallback(
    (delta: number) => {
      const nextVol = Math.max(0, Math.min(1, Math.round((effectiveVolume + delta) * 100) / 100));
      setDraftVolume(null);
      scheduleVolumeCommit(nextVol, true);
    },
    [effectiveVolume, scheduleVolumeCommit]
  );

  const isMutedOrZero = muted || effectiveVolume <= 0.001;
  const themeStyles = getThemeStyles();
  const activeZone: VolumeSafetyZone = isMutedOrZero ? 'safe' : getVolumeZone(effectiveVolume);
  const activeLighting = getZoneLighting(activeZone, themeStyles);
  const VolumeIcon = isMutedOrZero
    ? VolumeX
    : effectiveVolume < 0.3
      ? Volume
      : effectiveVolume < 0.7
        ? Volume1
        : Volume2;
  const volumeLabel = isMutedOrZero ? 'Muted' : `${Math.round(effectiveVolume * 100)}%`;

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <motion.button
        ref={buttonRef}
        type="button"
        animate={{ scale: volumePulse ? 1.1 : isOpen ? 1.05 : 1 }}
        whileHover={{ scale: isOpen ? 1.07 : 1.03 }}
        whileTap={{ scale: 0.94 }}
        transition={{ type: 'spring', stiffness: 420, damping: 24 }}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={`Volume control (${volumeLabel})`}
        aria-expanded={isOpen}
        aria-pressed={!isMutedOrZero}
        data-tap-feedback={variant === 'plain' || variant === 'ghost-pill' ? 'true' : undefined}
        className={
          variant === 'plain'
            ? `verlune-dock-plain-icon inline-flex h-9 items-center gap-1.5 px-1.5 font-mono-tabular text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-lg ${
                isOpen
                  ? 'verlune-dock-plain-icon-active text-white'
                  : isMutedOrZero
                    ? 'text-[#9CA3AF] hover:text-white'
                    : 'text-[#E5E7EB] hover:text-white'
              } ${buttonClassName}`
            : variant === 'ghost-pill'
              ? `verlune-hero-ghost-pill inline-flex h-9 items-center gap-1.5 rounded-full border px-3 font-mono-tabular text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                  isOpen
                    ? 'verlune-hero-ghost-pill-active text-white'
                    : isMutedOrZero
                      ? 'text-[#9CA3AF] hover:text-white'
                      : 'text-[#E5E7EB] hover:text-white'
                } ${buttonClassName}`
              : `inline-flex h-9 items-center gap-1.5 rounded-full px-3 font-mono-tabular text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                  isOpen
                    ? 'bg-white text-[#070709] shadow-[0_4px_14px_rgba(255,255,255,0.28)]'
                    : isMutedOrZero
                      ? 'bg-white/5 text-[#9CA3AF] border border-white/10 hover:bg-white/10 hover:text-white'
                      : 'bg-white/10 text-[#E5E7EB] border border-white/12 hover:bg-white/15 hover:text-white'
                } ${buttonClassName}`
        }
      >
        <VolumeIcon className="h-4 w-4 shrink-0 transition-transform duration-150" />
        <span>{volumeLabel}</span>
      </motion.button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={() => setIsOpen(false)}
                className="verlune-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-md p-3 sm:p-4"
              >
                <motion.div
                  ref={popoverRef}
                  role="dialog"
                  aria-modal="true"
                  aria-label="Volume control"
                  initial={{ opacity: 0, scale: 0.92, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.94, y: 8 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                  onClick={(e) => e.stopPropagation()}
                  className={`w-full sm:w-[380px] rounded-[28px] sm:rounded-[32px] p-4 sm:p-7 overflow-hidden border shadow-[0_28px_72px_-12px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.08)] select-none ${themeStyles.popoutBg}`}
                >
            {/* Rotary Knob + LED Arc */}
            <div
              ref={knobRef}
              onPointerDown={handleKnobPointerDown}
              onPointerMove={handleKnobPointerMove}
              onPointerUp={handleKnobPointerUp}
              onPointerCancel={handleKnobPointerUp}
              onWheel={handleWheel}
              role="slider"
              aria-label="Volume"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(effectiveVolume * 100)}
              tabIndex={0}
              className="relative mx-auto flex h-[min(82vw,310px)] w-[min(82vw,310px)] sm:h-80 sm:w-80 items-center justify-center touch-none cursor-grab active:cursor-grabbing"
            >
              {/* LED Dots Arc */}
              <svg
                viewBox="0 0 200 200"
                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
              >
                <defs>
                  <filter
                    id="lyssn-led-glow"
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
                  <radialGradient id="lyssn-led-halo-safe" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor={themeStyles.accent} stopOpacity="0.6" />
                    <stop offset="45%" stopColor={themeStyles.accent} stopOpacity="0.22" />
                    <stop offset="100%" stopColor={themeStyles.accent} stopOpacity="0" />
                  </radialGradient>
                  <radialGradient id="lyssn-led-halo-warning" cx="50%" cy="50%" r="50%">
                    <stop
                      offset="0%"
                      stopColor={themeStyles.isLight ? '#D97706' : '#F59E0B'}
                      stopOpacity="0.62"
                    />
                    <stop
                      offset="45%"
                      stopColor={themeStyles.isLight ? '#D97706' : '#F59E0B'}
                      stopOpacity="0.24"
                    />
                    <stop
                      offset="100%"
                      stopColor={themeStyles.isLight ? '#D97706' : '#F59E0B'}
                      stopOpacity="0"
                    />
                  </radialGradient>
                  <radialGradient id="lyssn-led-halo-unsafe" cx="50%" cy="50%" r="50%">
                    <stop
                      offset="0%"
                      stopColor={themeStyles.isLight ? '#DC2626' : '#EF4444'}
                      stopOpacity="0.66"
                    />
                    <stop
                      offset="45%"
                      stopColor={themeStyles.isLight ? '#DC2626' : '#EF4444'}
                      stopOpacity="0.26"
                    />
                    <stop
                      offset="100%"
                      stopColor={themeStyles.isLight ? '#DC2626' : '#EF4444'}
                      stopOpacity="0"
                    />
                  </radialGradient>
                </defs>
                {Array.from({ length: TOTAL_DOTS }).map((_, idx) => {
                  const dotFraction = idx / (TOTAL_DOTS - 1);
                  const angleDeg = START_ANGLE + dotFraction * SWEEP_ANGLE;
                  const angleRad = ((angleDeg - 90) * Math.PI) / 180;
                  const radius = 88;
                  const cx = 100 + radius * Math.cos(angleRad);
                  const cy = 100 + radius * Math.sin(angleRad);
                  const isLit = !isMutedOrZero && angleDeg <= knobRotation + 0.5;

                  if (!isLit) {
                    return (
                      <g key={idx}>
                        {/* Recessed LED bezel/socket */}
                        <circle
                          cx={cx}
                          cy={cy}
                          r={2.05}
                          fill={themeStyles.isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(0, 0, 0, 0.55)'}
                        />
                        {/* Physical unlit LED bead */}
                        <circle
                          cx={cx}
                          cy={cy}
                          r={1.55}
                          fill={themeStyles.isLight ? 'rgba(30, 41, 59, 0.38)' : '#1a1b20'}
                          stroke={themeStyles.isLight ? 'rgba(255, 255, 255, 0.5)' : 'rgba(255, 255, 255, 0.16)'}
                          strokeWidth={0.45}
                        />
                        {/* Subtle top-left specular highlight so unlit LEDs read as 3D objects */}
                        <circle
                          cx={cx - 0.45}
                          cy={cy - 0.45}
                          r={0.48}
                          fill={themeStyles.isLight ? 'rgba(255, 255, 255, 0.7)' : 'rgba(255, 255, 255, 0.28)'}
                        />
                      </g>
                    );
                  }

                  const dotZone = getVolumeZone(dotFraction);
                  const dotLight = getZoneLighting(dotZone, themeStyles);

                  return (
                    <g key={idx}>
                      <circle cx={cx} cy={cy} r={8.5} fill={`url(#${dotLight.haloId})`} />
                      <circle
                        cx={cx}
                        cy={cy}
                        r={2.3}
                        filter="url(#lyssn-led-glow)"
                        fill={dotLight.color}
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

              {/* Matte Rotary Knob (stationary lighting/shadow + rotating indicator marker) */}
              <div
                className="relative flex h-[72%] w-[72%] items-center justify-center rounded-full"
                style={{
                  background: themeStyles.knobBg,
                  boxShadow: themeStyles.isLight
                    ? '0 18px 36px rgba(0, 0, 0, 0.25), inset 0 1.5px 1px rgba(255, 255, 255, 0.8), inset 0 -1px 1px rgba(0, 0, 0, 0.15)'
                    : '0 24px 44px rgba(0, 0, 0, 0.82), 0 8px 16px rgba(0, 0, 0, 0.55), inset 0 1.5px 1px rgba(255, 255, 255, 0.24), inset 0 -1px 1px rgba(147, 197, 253, 0.14)',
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
                    className="mt-4 h-4 w-1.5 rounded-full transition-[background-color,box-shadow] duration-200"
                    style={{
                      backgroundColor: isMutedOrZero
                        ? themeStyles.isLight
                          ? 'rgba(15, 23, 42, 0.28)'
                          : 'rgba(255, 255, 255, 0.22)'
                        : activeLighting.color,
                      boxShadow: isMutedOrZero ? 'none' : `0 0 9px ${activeLighting.glow}`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Label + Volume Readout + Mute */}
            <div className="mt-1 flex flex-col items-center gap-1.5 text-center">
              <span className="text-[11px] font-semibold tracking-[0.28em] text-[#9CA3AF] uppercase">
                Volume
              </span>
              <span
                className={`font-mono-tabular text-base font-semibold transition-colors duration-200 ${
                  activeZone === 'unsafe'
                    ? themeStyles.isLight
                      ? 'text-[#DC2626]'
                      : 'text-[#F87171]'
                    : activeZone === 'warning'
                      ? themeStyles.isLight
                        ? 'text-[#D97706]'
                        : 'text-[#FBBF24]'
                      : themeStyles.isLight
                        ? 'text-[#111827]'
                        : 'text-white'
                }`}
              >
                {formatVolumeLevel(effectiveVolume, muted)}
              </span>
              <div className="mt-2 flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => stepVolume(-0.05)}
                  disabled={effectiveVolume <= 0}
                  aria-label="Decrease volume"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-[#D1D5DB] hover:bg-white/15 hover:text-white active:scale-95 disabled:opacity-35 disabled:pointer-events-none transition-all"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 text-[11px] font-medium text-[#D1D5DB] hover:bg-white/15 hover:text-white active:scale-95 transition-all"
                >
                  {muted || effectiveVolume === 0 ? (
                    <>
                      <VolumeX className="h-3.5 w-3.5" />
                      <span>Unmute</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>Mute</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => stepVolume(0.05)}
                  disabled={effectiveVolume >= 1}
                  aria-label="Increase volume"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-[#D1D5DB] hover:bg-white/15 hover:text-white active:scale-95 disabled:opacity-35 disabled:pointer-events-none transition-all"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
