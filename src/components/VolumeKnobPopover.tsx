import React, { useEffect, useRef, useState, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Volume1, Volume2, VolumeX } from 'lucide-react';

interface VolumeKnobPopoverProps {
  volume: number;
  muted: boolean;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  /** Optional alignment for the popout panel */
  align?: 'left' | 'right' | 'center';
  /** Optional extra class for the trigger button */
  buttonClassName?: string;
}

const TOTAL_DOTS = 29;
const START_ANGLE = -135; // degrees (0 = top/12 o'clock)
const END_ANGLE = 135;
const SWEEP_ANGLE = END_ANGLE - START_ANGLE; // 270 deg

function volumeToDb(vol: number, muted: boolean): string {
  if (muted || vol <= 0.001) return '-∞ dB';
  const db = 20 * Math.log10(vol);
  if (db > -0.05) return '0.0 dB';
  return `${db.toFixed(1)} dB`;
}

export const VolumeKnobPopover: React.FC<VolumeKnobPopoverProps> = ({
  volume,
  muted,
  onVolumeChange,
  onToggleMute,
  align = 'right',
  buttonClassName = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ y: number; startVol: number } | null>(null);

  const effectiveVolume = muted ? 0 : Math.max(0, Math.min(1, volume));
  const litDots = Math.round(effectiveVolume * TOTAL_DOTS);
  const knobRotation = START_ANGLE + effectiveVolume * SWEEP_ANGLE;

  // Close on outside click or Escape
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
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

  const handleKnobPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartRef.current = { y: e.clientY, startVol: effectiveVolume };
    // Also allow clicking directly on the arc/knob to jump if near the outer ring
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dist = Math.hypot(e.clientX - cx, e.clientY - cy);
    if (dist > rect.width * 0.34) {
      updateVolumeFromPointer(e.clientX, e.clientY);
    }
  };

  const handleKnobPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dist = Math.hypot(e.clientX - cx, e.clientY - cy);

    if (dist > rect.width * 0.28) {
      updateVolumeFromPointer(e.clientX, e.clientY);
    } else {
      // Smooth vertical drag when finger is on the centre of the knob
      const deltaY = dragStartRef.current.y - e.clientY;
      const nextVol = Math.max(0, Math.min(1, dragStartRef.current.startVol + deltaY / 140));
      onVolumeChange(Math.round(nextVol * 100) / 100);
    }
  };

  const handleKnobPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      setIsDragging(false);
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

  const VolumeIcon =
    muted || effectiveVolume === 0
      ? VolumeX
      : effectiveVolume < 0.45
        ? Volume1
        : Volume2;

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <motion.button
        type="button"
        animate={{ scale: isOpen ? 1.08 : 1 }}
        whileHover={{ scale: isOpen ? 1.1 : 1.04 }}
        whileTap={{ scale: 0.92 }}
        transition={{ type: 'spring', stiffness: 420, damping: 24 }}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label="Volume control"
        aria-expanded={isOpen}
        className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
          isOpen
            ? 'bg-white text-[#070709] shadow-[0_4px_14px_rgba(255,255,255,0.28)]'
            : 'text-[#D1D5DB] hover:bg-white/10 hover:text-white'
        } ${buttonClassName}`}
      >
        <VolumeIcon className="h-4 w-4" />
      </motion.button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            className={`absolute bottom-full mb-3 ${alignClass} z-50 w-64 rounded-3xl p-5 tvos-glass-elevated select-none`}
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
              className="relative mx-auto flex h-48 w-48 items-center justify-center touch-none cursor-grab active:cursor-grabbing"
            >
              {/* LED Dots Arc */}
              <svg
                viewBox="0 0 200 200"
                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
              >
                <defs>
                  <filter id="lyssn-led-glow" x="-60%" y="-60%" width="220%" height="220%">
                    <feGaussianBlur stdDeviation="2.6" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>
                {Array.from({ length: TOTAL_DOTS }).map((_, idx) => {
                  const angleDeg = START_ANGLE + (idx / (TOTAL_DOTS - 1)) * SWEEP_ANGLE;
                  const angleRad = ((angleDeg - 90) * Math.PI) / 180;
                  const radius = 82;
                  const cx = 100 + radius * Math.cos(angleRad);
                  const cy = 100 + radius * Math.sin(angleRad);
                  const isLit = idx < litDots;

                  return (
                    <circle
                      key={idx}
                      cx={cx}
                      cy={cy}
                      r={isLit ? 2.6 : 1.7}
                      filter={isLit ? 'url(#lyssn-led-glow)' : undefined}
                      className={
                        isLit
                          ? 'fill-white transition-all duration-75'
                          : 'fill-white/15 transition-all duration-75'
                      }
                    />
                  );
                })}
              </svg>

              {/* Matte Rotary Knob */}
              <div
                className="relative flex h-32 w-32 items-center justify-center rounded-full shadow-[0_18px_36px_rgba(0,0,0,0.75),inset_0_1px_1px_rgba(255,255,255,0.16)] border border-white/10"
                style={{
                  background:
                    'radial-gradient(circle at 50% 25%, rgba(255,255,255,0.08) 0%, rgba(24,24,28,0.96) 55%, rgba(12,12,15,1) 100%)',
                  transform: `rotate(${knobRotation}deg)`,
                }}
              >
                {/* Subtle indicator dot on the knob */}
                <span className="absolute top-3.5 h-2 w-2 rounded-full bg-white/80 shadow-[0_0_8px_rgba(255,255,255,0.75)]" />
              </div>
            </div>

            {/* Label + dB Readout + Mute */}
            <div className="mt-1 flex flex-col items-center gap-1.5 text-center">
              <span className="text-[11px] font-semibold tracking-[0.28em] text-[#9CA3AF] uppercase">
                Volume
              </span>
              <span className="font-mono-tabular text-sm font-medium text-white">
                {volumeToDb(effectiveVolume, muted)}
              </span>
              <button
                type="button"
                onClick={onToggleMute}
                className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-medium text-[#D1D5DB] hover:bg-white/10 hover:text-white transition-colors"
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
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
