import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { usePlaybackTime } from '../services/playbackTimeStore';
import { formatTime } from '../utils/lrcParser';

type GestureMode = 'idle' | 'pending-touch' | 'scrubbing' | 'scroll-aborted';

interface GestureState {
  mode: GestureMode;
  pointerId: number | null;
  pointerType: string;
  startX: number;
  startY: number;
  startAtMs: number;
  startScrollY: number;
  latestTime: number | null;
}

const INITIAL_GESTURE: GestureState = {
  mode: 'idle',
  pointerId: null,
  pointerType: '',
  startX: 0,
  startY: 0,
  startAtMs: 0,
  startScrollY: 0,
  latestTime: null,
};

interface TrackProgressScrubberProps {
  duration: number;
  fallbackDuration: number;
  externalTime?: number;
  onSeek: (seconds: number) => void;
  variant?: 'hero' | 'dock';
}

export const TrackProgressScrubber = memo(function TrackProgressScrubber({
  duration,
  fallbackDuration,
  externalTime,
  onSeek,
  variant = 'hero',
}: TrackProgressScrubberProps) {
  const storeTime = usePlaybackTime();
  const [dragValue, setDragValue] = useState<number | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isTouchArmed, setIsTouchArmed] = useState(false);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<GestureState>({ ...INITIAL_GESTURE });
  const lastScrollAtRef = useRef(0);
  const armedTimerRef = useRef<number | null>(null);
  const isTouchArmedRef = useRef(false);

  const liveTime = externalTime ?? storeTime;
  const safeDuration = Math.max(1, duration || fallbackDuration);
  const currentTime = Math.min(safeDuration, Math.max(0, dragValue ?? liveTime));
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));
  const remaining = Math.max(0, safeDuration - currentTime);

  const disarmTouch = useCallback(() => {
    if (armedTimerRef.current !== null) {
      window.clearTimeout(armedTimerRef.current);
      armedTimerRef.current = null;
    }
    isTouchArmedRef.current = false;
    setIsTouchArmed(false);
  }, []);

  const armTouchTemporarily = useCallback(() => {
    if (armedTimerRef.current !== null) {
      window.clearTimeout(armedTimerRef.current);
    }
    isTouchArmedRef.current = true;
    setIsTouchArmed(true);
    armedTimerRef.current = window.setTimeout(() => {
      armedTimerRef.current = null;
      isTouchArmedRef.current = false;
      setIsTouchArmed(false);
    }, 1800);
  }, []);

  useEffect(() => {
    const markScroll = () => {
      lastScrollAtRef.current = performance.now();
      // Abort any pending touch gesture immediately if the page/container started scrolling
      if (gestureRef.current.mode === 'pending-touch') {
        gestureRef.current.mode = 'scroll-aborted';
      }
      if (isTouchArmedRef.current) {
        disarmTouch();
      }
    };
    window.addEventListener('scroll', markScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', markScroll, { capture: true });
      if (armedTimerRef.current !== null) {
        window.clearTimeout(armedTimerRef.current);
      }
    };
  }, [disarmTouch]);

  const getMaxScrollOffset = useCallback(() => {
    let total = window.scrollY || 0;
    let node: HTMLElement | null = trackRef.current?.parentElement ?? null;
    while (node) {
      total += node.scrollTop;
      node = node.parentElement;
    }
    return total;
  }, []);

  const computeTimeAtClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return currentTime;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return currentTime;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return Math.round(ratio * safeDuration * 10) / 10;
    },
    [currentTime, safeDuration]
  );

  const resetGesture = useCallback(() => {
    gestureRef.current = { ...INITIAL_GESTURE };
    setIsScrubbing(false);
    setDragValue(null);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const now = performance.now();
    const isTouch = e.pointerType === 'touch';

    if (!isTouch) {
      // Desktop mouse / trackpad / pen: instant click-to-seek and smooth drag
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
      const nextTime = computeTimeAtClientX(e.clientX);
      gestureRef.current = {
        mode: 'scrubbing',
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startX: e.clientX,
        startY: e.clientY,
        startAtMs: now,
        startScrollY: getMaxScrollOffset(),
        latestTime: nextTime,
      };
      setIsScrubbing(true);
      setDragValue(nextTime);
      return;
    }

    // Mobile touch: stay passive on pointerdown (no jump, no capture yet) so vertical scrolling
    // passes cleanly via CSS `touch-action: pan-y` without hijacking the page gesture.
    gestureRef.current = {
      mode: 'pending-touch',
      pointerId: e.pointerId,
      pointerType: 'touch',
      startX: e.clientX,
      startY: e.clientY,
      startAtMs: now,
      startScrollY: getMaxScrollOffset(),
      latestTime: null,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;
    if (g.mode === 'idle' || g.mode === 'scroll-aborted') return;

    if (g.mode === 'scrubbing') {
      if (e.cancelable) {
        e.preventDefault();
      }
      const nextTime = computeTimeAtClientX(e.clientX);
      g.latestTime = nextTime;
      setDragValue(nextTime);
      return;
    }

    // Disambiguate touch intent once finger moves past micro-slop
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    const scrollDelta = Math.abs(getMaxScrollOffset() - g.startScrollY);

    if (scrollDelta > 2 || (Math.abs(dy) >= 6 && Math.abs(dy) >= Math.abs(dx) * 0.85)) {
      g.mode = 'scroll-aborted';
      disarmTouch();
      return;
    }

    // Require clear horizontal intent (|dx| >= 10px and clearly horizontal) to enter scrub mode
    if (Math.abs(dx) >= 10 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      g.mode = 'scrubbing';
      disarmTouch();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic touch pointers
      }
      const nextTime = computeTimeAtClientX(e.clientX);
      g.latestTime = nextTime;
      setIsScrubbing(true);
      setDragValue(nextTime);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    if (g.mode === 'scrubbing') {
      const finalTime = g.latestTime ?? computeTimeAtClientX(e.clientX);
      resetGesture();
      onSeek(finalTime);
      return;
    }

    if (g.mode === 'pending-touch') {
      const now = performance.now();
      const dx = Math.abs(e.clientX - g.startX);
      const dy = Math.abs(e.clientY - g.startY);
      const scrollDelta = Math.abs(getMaxScrollOffset() - g.startScrollY);
      const recentlyScrolled = now - lastScrollAtRef.current < 400;
      const isCleanStationaryTap =
        dx < 6 && dy < 6 && scrollDelta <= 1 && !recentlyScrolled && now - g.startAtMs < 350;

      if (isCleanStationaryTap) {
        if (isTouchArmedRef.current) {
          // Second intentional stationary tap while armed jumps to the tapped timestamp
          const targetTime = computeTimeAtClientX(e.clientX);
          disarmTouch();
          resetGesture();
          onSeek(targetTime);
          return;
        }
        // First stationary tap highlights/arms the thumb without accidentally seeking mid-scroll
        armTouchTemporarily();
      }
    }

    resetGesture();
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    // Critical: NEVER commit a seek on pointercancel (browser fires pointercancel when vertical scroll takes over)
    resetGesture();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let nextTime: number | null = null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      nextTime = Math.max(0, currentTime - 5);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      nextTime = Math.min(safeDuration, currentTime + 5);
    } else if (e.key === 'PageDown') {
      nextTime = Math.max(0, currentTime - 15);
    } else if (e.key === 'PageUp') {
      nextTime = Math.min(safeDuration, currentTime + 15);
    } else if (e.key === 'Home') {
      nextTime = 0;
    } else if (e.key === 'End') {
      nextTime = safeDuration;
    }
    if (nextTime !== null) {
      e.preventDefault();
      onSeek(nextTime);
    }
  };

  const tooltipLeftPct = Math.min(91, Math.max(9, progressPct));

  const sliderBar = (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label="Seek track position"
      aria-valuemin={0}
      aria-valuemax={Math.round(safeDuration)}
      aria-valuenow={Math.round(currentTime)}
      aria-valuetext={`${formatTime(currentTime)} of ${formatTime(safeDuration)}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onKeyDown={handleKeyDown}
      className={`relative flex items-center select-none touch-pan-y cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 group ${
        variant === 'dock' ? 'flex-1 h-7 sm:h-5' : 'w-full h-11 sm:h-6'
      }`}
    >
      {isScrubbing && (
        <div
          aria-hidden="true"
          style={{ left: `${tooltipLeftPct}%` }}
          className="verlune-glass-tooltip pointer-events-none absolute -top-8 sm:-top-7 -translate-x-1/2 rounded-lg border px-2.5 py-1 sm:px-2 sm:py-0.5 font-mono-tabular text-xs sm:text-[11px] font-semibold text-white shadow-lg whitespace-nowrap z-20"
        >
          {formatTime(currentTime)}
        </div>
      )}

      <div
        className={`verlune-scrub-track w-full rounded-full bg-white/15 overflow-hidden transition-all duration-150 ${
          isScrubbing ? 'h-2.5' : isTouchArmed ? 'h-2' : 'h-1.5 group-hover:h-2'
        }`}
      >
        <div
          className="verlune-scrub-fill h-full rounded-full bg-white transition-[width] duration-75"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <span
        aria-hidden="true"
        style={{ left: `${progressPct}%` }}
        className={`verlune-scrub-thumb pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform duration-150 ${
          isScrubbing
            ? 'h-4 w-4 scale-125'
            : isTouchArmed
              ? 'h-4 w-4 scale-115 ring-4 ring-white/25'
              : 'h-3.5 w-3.5 sm:group-hover:scale-125'
        }`}
      />
    </div>
  );

  if (variant === 'dock') {
    return (
      <div className="hidden @min-[520px]/dock:flex items-center gap-3">
        <span
          className={`font-mono-tabular text-[11px] w-10 text-right shrink-0 transition-colors ${
            isScrubbing ? 'text-white font-semibold' : 'text-[#9CA3AF]'
          }`}
        >
          {formatTime(currentTime)}
        </span>
        {sliderBar}
        <span className="font-mono-tabular text-[11px] text-[#9CA3AF] w-11">
          -{formatTime(remaining)}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      {sliderBar}
      <div className="flex items-center justify-between font-mono-tabular text-[11px]">
        <span className={`transition-colors ${isScrubbing ? 'text-white font-semibold' : 'text-[#9CA3AF]'}`}>
          {formatTime(currentTime)}
        </span>
        <span className="text-[#9CA3AF]">-{formatTime(remaining)}</span>
      </div>
    </div>
  );
});
