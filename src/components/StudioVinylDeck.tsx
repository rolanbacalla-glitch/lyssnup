import { memo, useEffect, useId, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { usePlaybackTime } from '../services/playbackTimeStore';
import type { RadioStation, Track, VinylDeckFinish } from '../types/media';
import { VinylPictureDiscArtwork } from './VinylPictureDiscArtwork';

export interface StudioVinylDeckProps {
  track: Track;
  station?: RadioStation;
  isPlaying: boolean;
  duration: number;
  externalTime?: number;
  deckFinish?: VinylDeckFinish;
  isLightSurface?: boolean;
  tonearmMovementEnabled?: boolean;
}

// Exact 1:1 master geometry measured directly from the Studio Reference plinth (1110 x 847)
const MASTER_W = 1110;
const MASTER_H = 847;

// Platter & vinyl center (measured directly from the CNC-milled satin aluminum platter lip)
const SPINDLE_X = 433;
const SPINDLE_Y = 423;
const VINYL_SIZE = 696;
const LABEL_DIAMETER_PCT = 33.6; // Authentic 33.6% 12" LP center label
const SPINDLE_SIZE_PCT = (52 / VINYL_SIZE) * 100;

// Exact tonearm placement & gimbal pivot screw in master 1110x847 space
// Raw tonearm.webp: 279 x 1180, pivot screw at (94, 244), stylus tip at (64, 1171)
const ARM_SCALE = 0.535;
const PIVOT_X = 944.1;
const PIVOT_Y = 172.5;
const ARM_W = 279 * ARM_SCALE;
const ARM_H = 1180 * ARM_SCALE;
const ARM_X0 = PIVOT_X - 94 * ARM_SCALE;
const ARM_Y0 = PIVOT_Y - 244 * ARM_SCALE;
const ARM_ORIGIN_X_PCT = (94 / 279) * 100;
const ARM_ORIGIN_Y_PCT = (244 / 1180) * 100;

// Stylus tip offset relative to pivot at 0 deg (straight downward rest pose)
const STYLUS_DX0 = (64 - 94) * ARM_SCALE;
const STYLUS_DY0 = (1171 - 244) * ARM_SCALE;

const PIVOT_TO_SPINDLE = Math.hypot(SPINDLE_X - PIVOT_X, SPINDLE_Y - PIVOT_Y);
const EFFECTIVE_ARM_LEN = Math.hypot(STYLUS_DX0, STYLUS_DY0);
const BASE_ANGLE_DIFF_RAD =
  Math.atan2(SPINDLE_Y - PIVOT_Y, SPINDLE_X - PIVOT_X) -
  Math.atan2(STYLUS_DY0, STYLUS_DX0);

// Outer lead-in groove (just inside r=348 vinyl edge) -> inner run-out groove (clears r=117 center label)
const OUTER_GROOVE_R = 326;
const INNER_GROOVE_R = 148;
// Parked cleanly in the open aluminum channel between the platter rim and the 33/45 speed switch
const REST_ARM_DEG = 6.8;

function computeStudioArmDeg(progressRatio: number): number {
  const clamped = Math.min(1, Math.max(0, progressRatio));
  const targetRadius = OUTER_GROOVE_R - clamped * (OUTER_GROOVE_R - INNER_GROOVE_R);
  const cosAlpha = Math.max(
    -1,
    Math.min(
      1,
      (PIVOT_TO_SPINDLE * PIVOT_TO_SPINDLE +
        EFFECTIVE_ARM_LEN * EFFECTIVE_ARM_LEN -
        targetRadius * targetRadius) /
        (2 * PIVOT_TO_SPINDLE * EFFECTIVE_ARM_LEN)
    )
  );
  // Rotate clockwise (positive deg) as the stylus sweeps inward across the vinyl
  const angleRad = BASE_ANGLE_DIFF_RAD - Math.acos(cosAlpha);
  return (angleRad * 180) / Math.PI;
}

interface ArmChoreography {
  cycleId: number;
  phase: 'lifting' | 'sweeping' | 'lowering';
  holdDeg: number;
  targetDeg: number;
  liftDurationMs: number;
  sweepDurationMs: number;
  dropDurationMs: number;
}

const LEAD_IN_DEG = computeStudioArmDeg(0);
const STATIC_PLAY_DEG = computeStudioArmDeg(0.24);
const LIFT_MS = 200;
const DROP_MS = 220;
const SEEK_LIFT_MS = 150;
const SEEK_DROP_MS = 180;

const StudioTonearmLayer = memo(function StudioTonearmLayer({
  trackKey,
  isPlaying,
  isLiveRadio,
  duration,
  fallbackDuration,
  tonearmMovementEnabled,
  externalTime,
  isSilver,
}: {
  trackKey: string;
  isPlaying: boolean;
  isLiveRadio: boolean;
  duration: number;
  fallbackDuration: number;
  tonearmMovementEnabled: boolean;
  externalTime?: number;
  isSilver: boolean;
}) {
  const storeTime = usePlaybackTime();
  const currentTime = typeof externalTime === 'number' ? externalTime : storeTime;
  const effectiveDuration = duration > 0 ? duration : fallbackDuration;

  const isOnVinyl = isPlaying || (!isLiveRadio && currentTime > 0.25);

  const rawTargetDeg = !tonearmMovementEnabled
    ? STATIC_PLAY_DEG
    : !isOnVinyl
      ? REST_ARM_DEG
      : isLiveRadio
        ? STATIC_PLAY_DEG
        : effectiveDuration > 0
          ? computeStudioArmDeg(currentTime / effectiveDuration)
          : LEAD_IN_DEG;

  const [choreography, setChoreography] = useState<ArmChoreography | null>(null);
  const prevMotionRef = useRef<{
    trackKey: string;
    deg: number;
    isPlaying: boolean;
    isOnVinyl: boolean;
    time: number;
  } | null>(null);
  const timersRef = useRef<number[]>([]);
  const cycleIdRef = useRef(0);

  const clearTimers = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  };

  useEffect(() => () => clearTimers(), []);

  const prevMotion = prevMotionRef.current;
  const isTrackSwitch =
    tonearmMovementEnabled &&
    Boolean(prevMotion) &&
    prevMotion!.trackKey !== trackKey &&
    prevMotion!.isOnVinyl &&
    isOnVinyl &&
    Math.abs(rawTargetDeg - prevMotion!.deg) > 1.2;

  const isLoopRestart =
    tonearmMovementEnabled &&
    Boolean(prevMotion) &&
    prevMotion!.trackKey === trackKey &&
    !isLiveRadio &&
    prevMotion!.isOnVinyl &&
    isOnVinyl &&
    prevMotion!.time > 3 &&
    currentTime < 2 &&
    prevMotion!.deg - rawTargetDeg > 2;

  const isPlayingSeekJump =
    tonearmMovementEnabled &&
    Boolean(prevMotion) &&
    prevMotion!.trackKey === trackKey &&
    !isLiveRadio &&
    prevMotion!.isPlaying &&
    isPlaying &&
    prevMotion!.isOnVinyl &&
    isOnVinyl &&
    Math.abs(currentTime - prevMotion!.time) > 2.2 &&
    Math.abs(rawTargetDeg - prevMotion!.deg) > 1.2;

  const isPausedSeekJump =
    tonearmMovementEnabled &&
    Boolean(prevMotion) &&
    prevMotion!.trackKey === trackKey &&
    !isLiveRadio &&
    !isPlaying &&
    prevMotion!.isOnVinyl &&
    isOnVinyl &&
    Math.abs(currentTime - prevMotion!.time) > 2.2 &&
    Math.abs(rawTargetDeg - prevMotion!.deg) > 1.2;

  const isStartFromRest =
    tonearmMovementEnabled &&
    Boolean(prevMotion) &&
    !prevMotion!.isOnVinyl &&
    isOnVinyl;

  const isParkToRest =
    tonearmMovementEnabled &&
    Boolean(prevMotion) &&
    prevMotion!.isOnVinyl &&
    !isOnVinyl;

  const shouldRunChoreography =
    isTrackSwitch ||
    isLoopRestart ||
    isPlayingSeekJump ||
    isPausedSeekJump ||
    isStartFromRest ||
    isParkToRest;

  useEffect(() => {
    if (!tonearmMovementEnabled) {
      clearTimers();
      setChoreography(null);
      return;
    }

    if (!shouldRunChoreography || !prevMotion) {
      return;
    }

    clearTimers();
    const cycleId = ++cycleIdRef.current;
    const holdDeg = prevMotion.deg;
    const deltaDeg = Math.abs(rawTargetDeg - holdDeg);

    const isSeek = isPlayingSeekJump || isPausedSeekJump;
    const liftDurationMs = isSeek ? SEEK_LIFT_MS : LIFT_MS;
    const dropDurationMs = isSeek ? SEEK_DROP_MS : DROP_MS;
    const sweepDurationMs = isSeek
      ? Math.round(Math.min(540, Math.max(240, deltaDeg * 20)))
      : Math.round(Math.min(920, Math.max(460, deltaDeg * 24)));

    setChoreography({
      cycleId,
      phase: 'lifting',
      holdDeg,
      targetDeg: rawTargetDeg,
      liftDurationMs,
      sweepDurationMs,
      dropDurationMs,
    });

    const tSweep = window.setTimeout(() => {
      setChoreography((curr) =>
        curr && curr.cycleId === cycleId ? { ...curr, phase: 'sweeping' } : curr
      );
    }, liftDurationMs);

    const tDrop = window.setTimeout(() => {
      setChoreography((curr) =>
        curr && curr.cycleId === cycleId ? { ...curr, phase: 'lowering' } : curr
      );
    }, liftDurationMs + sweepDurationMs);

    const tDone = window.setTimeout(() => {
      setChoreography((curr) => (curr && curr.cycleId === cycleId ? null : curr));
    }, liftDurationMs + sweepDurationMs + dropDurationMs + 40);

    timersRef.current = [tSweep, tDrop, tDone];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    tonearmMovementEnabled,
    shouldRunChoreography,
    trackKey,
    isPlaying,
    isOnVinyl,
    Math.round(rawTargetDeg * 10),
  ]);

  const effectiveCueLifted =
    choreography !== null
      ? choreography.phase === 'lifting' || choreography.phase === 'sweeping'
      : shouldRunChoreography || (!isPlaying && isOnVinyl && tonearmMovementEnabled);

  const effectiveDeg =
    choreography !== null
      ? choreography.phase === 'lifting'
        ? choreography.holdDeg
        : choreography.targetDeg
      : shouldRunChoreography && prevMotion
        ? prevMotion.deg
        : rawTargetDeg;

  const transformTransition = (() => {
    if (!tonearmMovementEnabled) return 'none';
    if (choreography) {
      if (choreography.phase === 'lifting') {
        return `transform ${choreography.liftDurationMs}ms cubic-bezier(0.33, 1, 0.68, 1), filter ${choreography.liftDurationMs}ms ease`;
      }
      if (choreography.phase === 'sweeping') {
        return `transform ${choreography.sweepDurationMs}ms cubic-bezier(0.45, 0, 0.2, 1), filter 160ms ease`;
      }
      return `transform ${choreography.dropDurationMs}ms cubic-bezier(0.22, 1, 0.36, 1), filter ${choreography.dropDurationMs}ms ease`;
    }
    return 'transform 420ms linear, filter 220ms ease';
  })();

  useEffect(() => {
    prevMotionRef.current = {
      trackKey,
      deg: effectiveDeg,
      isPlaying,
      isOnVinyl,
      time: currentTime,
    };
  }, [currentTime, effectiveDeg, isOnVinyl, isPlaying, trackKey]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-30 will-change-transform"
      style={{
        left: `${(ARM_X0 / MASTER_W) * 100}%`,
        top: `${(ARM_Y0 / MASTER_H) * 100}%`,
        width: `${(ARM_W / MASTER_W) * 100}%`,
        height: `${(ARM_H / MASTER_H) * 100}%`,
        transformOrigin: `${ARM_ORIGIN_X_PCT}% ${ARM_ORIGIN_Y_PCT}%`,
        transform: `rotate(${effectiveDeg}deg) scale(${effectiveCueLifted ? 1.018 : 1})`,
        filter: effectiveCueLifted
          ? isSilver
            ? 'drop-shadow(5px 12px 10px rgba(10, 14, 22, 0.36)) drop-shadow(10px 18px 16px rgba(10, 14, 22, 0.22))'
            : 'drop-shadow(5px 12px 10px rgba(0, 0, 0, 0.48)) drop-shadow(10px 18px 16px rgba(0, 0, 0, 0.28))'
          : isSilver
            ? 'drop-shadow(2px 4px 3px rgba(10, 14, 22, 0.52)) drop-shadow(5px 9px 8px rgba(10, 14, 22, 0.32))'
            : 'drop-shadow(2px 4px 3px rgba(0, 0, 0, 0.68)) drop-shadow(5px 9px 8px rgba(0, 0, 0, 0.44))',
        transition: transformTransition,
      }}
    >
      <img
        src="/assets/deck1/tonearm.webp"
        alt=""
        draggable={false}
        className="h-full w-full select-none object-fill"
      />
    </div>
  );
});

export const StudioVinylDeck = memo(function StudioVinylDeck({
  track,
  station,
  isPlaying,
  duration,
  externalTime,
  deckFinish = 'black',
  tonearmMovementEnabled = true,
}: StudioVinylDeckProps) {
  const rawId = useId();
  const idPrefix = `verlune-studio-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const isSilver = deckFinish === 'silver';
  const platterLeftPct = `${(SPINDLE_X / MASTER_W) * 100}%`;
  const platterTopPct = `${(SPINDLE_Y / MASTER_H) * 100}%`;
  const vinylWidthPct = `${(VINYL_SIZE / MASTER_W) * 100}%`;

  return (
    <motion.div
      key="vinyl-deck-studio"
      initial={{ opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.985 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      style={{ WebkitTextSizeAdjust: 'none', textSizeAdjust: 'none' }}
      className={`lyssn-vinyl-deck absolute inset-0 h-full w-full overflow-hidden rounded-[5px] ${
        isSilver ? 'bg-[#666C76]' : 'bg-[#16171A]'
      }`}
    >
      {/* Layer 1: Exact 1:1 Studio-Lit Bead-Blasted Anodized Aluminum Plinth, Satin Platter Lip & CNC Controls */}
      <img
        src={isSilver ? '/assets/deck1/plinth-base-silver.webp' : '/assets/deck1/plinth-base.webp'}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="pointer-events-none absolute inset-0 z-0 h-full w-full select-none object-fill"
      />

      {/* Layer 2: Full-Vinyl Picture-Disc Artwork with Visible Micro-Grooves + Real 3D Chrome Spindle */}
      <div
        className="pointer-events-none absolute z-10 aspect-square -translate-x-1/2 -translate-y-1/2"
        style={{
          left: platterLeftPct,
          top: platterTopPct,
          width: vinylWidthPct,
        }}
      >
        <VinylPictureDiscArtwork
          track={track}
          station={station ?? null}
          isPlaying={isPlaying}
          labelRingDiameterPct={LABEL_DIAMETER_PCT}
          outerBevelInset="0%"
        />

        {/* Stationary Exact Photographic 3D Machined Chrome Spindle Pin */}
        <img
          src="/assets/deck2/spindle.webp"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="pointer-events-none absolute left-1/2 top-1/2 z-20 aspect-square -translate-x-1/2 -translate-y-1/2 select-none object-contain"
          style={{ width: `${SPINDLE_SIZE_PCT}%` }}
        />
      </div>

      {/* Layer 2B: Subtle Physical Optical Status LED & Factory Pad-Printed VERLUNE Silkscreen */}
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${MASTER_W} ${MASTER_H}`}
        className="pointer-events-none absolute inset-0 z-20 h-full w-full"
      >
        <defs>
          <radialGradient id={`${idPrefix}-ledHalo`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(52, 211, 153, 0.72)" />
            <stop offset="48%" stopColor="rgba(16, 185, 129, 0.24)" />
            <stop offset="100%" stopColor="rgba(16, 185, 129, 0)" />
          </radialGradient>

          <radialGradient id={`${idPrefix}-speedRimGlow`} cx="50%" cy="50%" r="50%">
            <stop offset="72%" stopColor="rgba(255, 255, 255, 0)" />
            <stop offset="92%" stopColor="rgba(226, 232, 240, 0.28)" />
            <stop offset="100%" stopColor="rgba(255, 255, 255, 0)" />
          </radialGradient>
        </defs>

        {/* Subtle Machined Speed Button Recessed Optical Indicator Dot (33 RPM Active) */}
        <g
          style={{
            opacity: isPlaying ? 1 : 0,
            transition: 'opacity 280ms ease',
          }}
        >
          <circle cx="969" cy="555" r="35" fill={`url(#${idPrefix}-speedRimGlow)`} />
          <circle cx="969" cy="505" r="14" fill={`url(#${idPrefix}-ledHalo)`} />
          <circle cx="969" cy="505" r="3.4" fill="#34D399" />
          <circle cx="969" cy="505" r="1.5" fill="#D1FAE5" />
        </g>

        {/* Unlit Recessed Micro-LED Lens When Paused */}
        <circle
          cx="969"
          cy="505"
          r="3.4"
          fill="#15171B"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="0.9"
          style={{
            opacity: isPlaying ? 0 : 0.85,
            transition: 'opacity 260ms ease',
          }}
        />

        {/* Factory Pad-Printed VERLUNE Branding — Clean Unobstructed Lower-Left Anodized Plateau */}
        <g>
          <text
            x="40"
            y="792"
            textAnchor="start"
            fill={isSilver ? 'rgba(244, 247, 252, 0.86)' : 'rgba(232, 236, 242, 0.66)'}
            fontSize="18"
            fontWeight="700"
            letterSpacing="6.5"
            fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
          >
            VERLUNE
          </text>
          <text
            x="41"
            y="809"
            textAnchor="start"
            fill={isSilver ? 'rgba(236, 241, 248, 0.56)' : 'rgba(220, 226, 236, 0.34)'}
            fontSize="8"
            fontWeight="600"
            letterSpacing="3.2"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            STUDIO REFERENCE
          </text>
        </g>
      </svg>

      {/* Layer 3: Exact Pivoting Photographic Straight Chrome Tonearm, Knurled Counterweight & Crimson MC Cartridge */}
      <StudioTonearmLayer
        trackKey={`${track.id}:${track.spotifyUri ?? ''}`}
        isPlaying={isPlaying}
        isLiveRadio={Boolean(track.isLiveRadio)}
        duration={duration}
        fallbackDuration={track.duration}
        tonearmMovementEnabled={tonearmMovementEnabled}
        externalTime={externalTime}
        isSilver={isSilver}
      />
    </motion.div>
  );
});
