import { memo, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { usePlaybackTime } from '../services/playbackTimeStore';
import type { RadioStation, Track, VinylDeckFinish } from '../types/media';
import { VinylPictureDiscArtwork } from './VinylPictureDiscArtwork';

interface DirectDriveVinylDeckProps {
  track: Track;
  station?: RadioStation;
  isPlaying: boolean;
  duration: number;
  externalTime?: number;
  deckFinish: VinylDeckFinish;
  tonearmMovementEnabled: boolean;
}

// Exact 1:1 master geometry measured directly from the reference turntable plinth (1689 x 1325)
const MASTER_W = 1689;
const MASTER_H = 1325;

// Platter & vinyl center (exact circle center of outer & inner machined silver lips)
const SPINDLE_X = 681.5;
const SPINDLE_Y = 661.5;
const RING_SIZE = 1264;
const VINYL_SIZE = 1130;
const LABEL_DIAMETER_PCT = (380 / VINYL_SIZE) * 100; // Authentic 33.6% 12" LP center label
const SPINDLE_SIZE_PCT = (84 / VINYL_SIZE) * 100;

// Exact tonearm asset crop box & gimbal pivot screw in master 1689x1325 space
const ARM_X0 = 960;
const ARM_Y0 = 50;
const ARM_W = 680;
const ARM_H = 1060;
const PIVOT_X = 1450;
const PIVOT_Y = 285;
const ARM_ORIGIN_X_PCT = ((PIVOT_X - ARM_X0) / ARM_W) * 100;
const ARM_ORIGIN_Y_PCT = ((PIVOT_Y - ARM_Y0) / ARM_H) * 100;

// Stylus diamond tip coordinate at 0 deg (exact original photo position on outer lead-in groove)
const STYLUS_X0 = 1000;
const STYLUS_Y0 = 1054;

const PIVOT_TO_SPINDLE = Math.hypot(SPINDLE_X - PIVOT_X, SPINDLE_Y - PIVOT_Y);
const EFFECTIVE_ARM_LEN = Math.hypot(STYLUS_X0 - PIVOT_X, STYLUS_Y0 - PIVOT_Y);
const BASE_ANGLE_DIFF_RAD =
  Math.atan2(SPINDLE_Y - PIVOT_Y, SPINDLE_X - PIVOT_X) -
  Math.atan2(STYLUS_Y0 - PIVOT_Y, STYLUS_X0 - PIVOT_X);

const OUTER_GROOVE_R = Math.hypot(STYLUS_X0 - SPINDLE_X, STYLUS_Y0 - SPINDLE_Y); // ~505.5 (exact 0 deg!)
const INNER_GROOVE_R = 226; // Inner run-out groove just outside the center label (r=190)
const REST_ARM_DEG = -10.8; // Parked cleanly on the tonearm rest outside the strobe rim

function computeDirectDriveArmDeg(progressRatio: number): number {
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

// Verify exact 0 deg calibration at progress = 0 (subtract any tiny numerical offset so 0% = exact photo pose)
const LEAD_IN_OFFSET_DEG = computeDirectDriveArmDeg(0);
function computeCalibratedArmDeg(progressRatio: number): number {
  return computeDirectDriveArmDeg(progressRatio) - LEAD_IN_OFFSET_DEG;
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

const LEAD_IN_DEG = 0; // Exact 1:1 original photograph position
const STATIC_PLAY_DEG = computeCalibratedArmDeg(0.14);
const LIFT_MS = 200;
const DROP_MS = 220;
const SEEK_LIFT_MS = 150;
const SEEK_DROP_MS = 180;

const DirectDriveTonearmLayer = memo(function DirectDriveTonearmLayer({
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
    ? LEAD_IN_DEG
    : !isOnVinyl
      ? REST_ARM_DEG
      : isLiveRadio
        ? STATIC_PLAY_DEG
        : effectiveDuration > 0
          ? computeCalibratedArmDeg(currentTime / effectiveDuration)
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
      : Math.round(Math.min(920, Math.max(460, deltaDeg * 26)));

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
      : shouldRunChoreography;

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
        src="/assets/deck2/tonearm.webp"
        alt=""
        draggable={false}
        className="h-full w-full select-none object-fill"
      />
    </div>
  );
});

export const DirectDriveVinylDeck = memo(function DirectDriveVinylDeck({
  track,
  station,
  isPlaying,
  duration,
  externalTime,
  deckFinish,
  tonearmMovementEnabled,
}: DirectDriveVinylDeckProps) {
  const isSilver = deckFinish === 'silver';
  const platterLeftPct = `${(SPINDLE_X / MASTER_W) * 100}%`;
  const platterTopPct = `${(SPINDLE_Y / MASTER_H) * 100}%`;
  const ringWidthPct = `${(RING_SIZE / MASTER_W) * 100}%`;
  const vinylWidthPct = `${(VINYL_SIZE / MASTER_W) * 100}%`;

  return (
    <motion.div
      key="vinyl-deck-direct-drive"
      initial={{ opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.985 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      style={{ WebkitTextSizeAdjust: 'none', textSizeAdjust: 'none' }}
      className={`lyssn-vinyl-deck absolute inset-0 h-full w-full overflow-hidden rounded-[5px] ${
        isSilver ? 'bg-[#666C76]' : 'bg-[#16171A]'
      }`}
    >
      {/* Layer 1: Exact 1:1 Studio-Lit Bead-Blasted Aluminum Plinth & Hardware Controls */}
      <img
        src={isSilver ? '/assets/deck2/plinth-base-silver.webp' : '/assets/deck2/plinth-base.webp'}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="pointer-events-none absolute inset-0 z-0 h-full w-full select-none object-fill"
      />

      {/* Layer 2: Rotating 360-Degree Real Photographic 4-Row Machined Strobe Dots & Double Silver Lips */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute z-10 aspect-square -translate-x-1/2 -translate-y-1/2"
        style={{
          left: platterLeftPct,
          top: platterTopPct,
          width: ringWidthPct,
        }}
      >
        <img
          src="/assets/deck2/strobe-ring.webp"
          alt=""
          draggable={false}
          className="lyssnup-disc-spin h-full w-full select-none object-contain"
          style={{
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        />
      </div>

      {/* Layer 2B: Physically Accurate Metallic Strobe & Target Light Reflections (Blends Directly onto Silver Strobe Dots via color-dodge, Preserving Deep Black Recesses) */}
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${MASTER_W} ${MASTER_H}`}
        className="pointer-events-none absolute inset-0 z-20 h-full w-full mix-blend-color-dodge"
        style={{
          opacity: isPlaying ? 1 : 0,
          transition: 'opacity 300ms ease',
        }}
      >
        <defs>
          {/* Warm Neon-Amber Strobe Reflection (Ignites Raised Chrome Dots at 7:45 Without Fogging Black Paint) */}
          <radialGradient id="dd2AmberMetalDodge" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(255, 168, 88, 0.96)" />
            <stop offset="34%" stopColor="rgba(232, 118, 42, 0.72)" />
            <stop offset="68%" stopColor="rgba(165, 68, 18, 0.24)" />
            <stop offset="100%" stopColor="rgba(120, 40, 10, 0)" />
          </radialGradient>

          {/* Warm Tungsten Target Light Reflection (Ignites Raised Chrome Dots at 5:00 Without Fogging Black Paint) */}
          <radialGradient id="dd2TungstenMetalDodge" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(255, 224, 162, 0.94)" />
            <stop offset="36%" stopColor="rgba(222, 174, 104, 0.68)" />
            <stop offset="70%" stopColor="rgba(154, 112, 56, 0.22)" />
            <stop offset="100%" stopColor="rgba(110, 76, 32, 0)" />
          </radialGradient>

          {/* Un-Transformed Annulus Mask Locked Strictly to the Sloped Machined Strobe Ring (r = 564..624.5) */}
          <mask
            id="dd2StrobeMetalMask"
            maskUnits="userSpaceOnUse"
            x="0"
            y="0"
            width={MASTER_W}
            height={MASTER_H}
          >
            <rect width={MASTER_W} height={MASTER_H} fill="black" />
            <circle cx={SPINDLE_X} cy={SPINDLE_Y} r="624.5" fill="white" />
            <circle cx={SPINDLE_X} cy={SPINDLE_Y} r="566.5" fill="black" />
          </mask>
        </defs>

        {/* Un-transformed masked group prevents SVG mask rotation clipping */}
        <g mask="url(#dd2StrobeMetalMask)">
          {/* 7:45 Strobe Illuminator Metallic Reflection Across Machined Dots & Chrome Bevel Lips */}
          <circle cx="182" cy="1004" r="136" fill="url(#dd2AmberMetalDodge)" />
          {/* 5:00 Pop-Up Stylus Target Light Metallic Reflection Across Machined Dots & Chrome Bevel Lips */}
          <circle cx="962" cy="1192" r="142" fill="url(#dd2TungstenMetalDodge)" />
        </g>
      </svg>

      {/* Layer 2C: Subtle Warm Specular Rim Catchlights Along Machined Chrome Lips (Screen Blend, Strictly Confined to Bevel Edges) */}
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${MASTER_W} ${MASTER_H}`}
        className="pointer-events-none absolute inset-0 z-20 h-full w-full mix-blend-screen"
        style={{
          opacity: isPlaying ? 1 : 0,
          transition: 'opacity 300ms ease',
        }}
      >
        <defs>
          <radialGradient id="dd2StrobePilotHalo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(255, 152, 68, 0.68)" />
            <stop offset="48%" stopColor="rgba(240, 102, 28, 0.24)" />
            <stop offset="100%" stopColor="rgba(220, 80, 18, 0)" />
          </radialGradient>

          <radialGradient id="dd2TargetBulbHalo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(255, 240, 204, 0.88)" />
            <stop offset="42%" stopColor="rgba(255, 206, 134, 0.36)" />
            <stop offset="100%" stopColor="rgba(255, 180, 96, 0)" />
          </radialGradient>

          <radialGradient id="dd2AmberLipSheen" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(255, 210, 156, 0.68)" />
            <stop offset="55%" stopColor="rgba(255, 148, 72, 0.26)" />
            <stop offset="100%" stopColor="rgba(255, 120, 48, 0)" />
          </radialGradient>

          <radialGradient id="dd2TungstenLipSheen" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(255, 240, 206, 0.72)" />
            <stop offset="55%" stopColor="rgba(255, 208, 140, 0.26)" />
            <stop offset="100%" stopColor="rgba(255, 188, 108, 0)" />
          </radialGradient>

          <radialGradient id="dd2RedLedHalo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(255, 68, 58, 0.78)" />
            <stop offset="48%" stopColor="rgba(239, 68, 68, 0.26)" />
            <stop offset="100%" stopColor="rgba(239, 68, 68, 0)" />
          </radialGradient>

          <radialGradient id="dd2GreenLedHalo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(74, 222, 128, 0.8)" />
            <stop offset="48%" stopColor="rgba(34, 197, 94, 0.28)" />
            <stop offset="100%" stopColor="rgba(34, 197, 94, 0)" />
          </radialGradient>

          {/* Narrow Dual-Bevel Mask: ONLY the Outer (r=618..625) & Inner (r=564..570) Chrome Lips */}
          <mask
            id="dd2ChromeLipsMask"
            maskUnits="userSpaceOnUse"
            x="0"
            y="0"
            width={MASTER_W}
            height={MASTER_H}
          >
            <rect width={MASTER_W} height={MASTER_H} fill="black" />
            <circle cx={SPINDLE_X} cy={SPINDLE_Y} r="624.5" fill="white" />
            <circle cx={SPINDLE_X} cy={SPINDLE_Y} r="617.5" fill="black" />
            <circle cx={SPINDLE_X} cy={SPINDLE_Y} r="572" fill="white" />
            <circle cx={SPINDLE_X} cy={SPINDLE_Y} r="566.5" fill="black" />
          </mask>
        </defs>

        {/* Crisp Glints Strictly Along the Chamfered Outer & Inner Machined Chrome Lips */}
        <g mask="url(#dd2ChromeLipsMask)">
          <circle cx="176" cy="1010" r="118" fill="url(#dd2AmberLipSheen)" />
          <circle cx="964" cy="1202" r="126" fill="url(#dd2TungstenLipSheen)" />
        </g>

        {/* Local Soft Bloom Around Strobe Tower Pilot Slit */}
        <circle cx="144" cy="1036" r="36" fill="url(#dd2StrobePilotHalo)" />

        {/* Local Soft Bloom Around Pop-Up Target Bulb Lens Rim */}
        <circle cx="983" cy="1237" r="20" fill="url(#dd2TargetBulbHalo)" />

        {/* Local Soft Halos Around 33 RPM Red LED & Quartz Lock 0% Green LED */}
        <ellipse cx="277" cy="1271" rx="22" ry="13" fill="url(#dd2RedLedHalo)" />
        <ellipse cx="1499.5" cy="930" rx="24" ry="15" fill="url(#dd2GreenLedHalo)" />
      </svg>

      {/* Layer 2D: Stationary Platter Shade, Direct Hardware Light Elements & Factory VERLUNE Silkscreen */}
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${MASTER_W} ${MASTER_H}`}
        className="pointer-events-none absolute inset-0 z-20 h-full w-full"
      >
        <defs>
          <linearGradient id="dd2PlatterShade" x1="12%" y1="8%" x2="88%" y2="92%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.14)" />
            <stop offset="42%" stopColor="rgba(255,255,255,0)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0.34)" />
          </linearGradient>

          <mask
            id="dd2StrobeShadeMask"
            maskUnits="userSpaceOnUse"
            x="0"
            y="0"
            width={MASTER_W}
            height={MASTER_H}
          >
            <rect width={MASTER_W} height={MASTER_H} fill="black" />
            <circle cx={SPINDLE_X} cy={SPINDLE_Y} r="624.5" fill="white" />
            <circle cx={SPINDLE_X} cy={SPINDLE_Y} r="564" fill="black" />
          </mask>
        </defs>

        {/* Stationary directional overhead lighting across spinning strobe dots */}
        <circle
          cx={SPINDLE_X}
          cy={SPINDLE_Y}
          r="626"
          fill="url(#dd2PlatterShade)"
          mask="url(#dd2StrobeShadeMask)"
        />

        {/* 1. Bottom-Left Strobe Illuminator Slit: Smoked Dark When OFF, Warm Glowing Amber Slit When ON */}
        <path
          d="M 131 1004 A 55 55 0 0 1 143 1068"
          fill="none"
          stroke="#191B1F"
          strokeWidth="12.5"
          strokeLinecap="round"
          style={{
            opacity: isPlaying ? 0 : 0.92,
            transition: 'opacity 260ms ease',
          }}
        />
        <g
          style={{
            opacity: isPlaying ? 1 : 0,
            transition: 'opacity 280ms ease',
          }}
        >
          <path
            d="M 131 1005 A 55 55 0 0 1 143 1067"
            fill="none"
            stroke="#F59042"
            strokeWidth="8"
            strokeLinecap="round"
            opacity="0.92"
          />
          <path
            d="M 133 1010 A 55 55 0 0 1 144 1062"
            fill="none"
            stroke="#FFE5C2"
            strokeWidth="2.8"
            strokeLinecap="round"
            opacity="0.9"
          />
        </g>

        {/* 2. Bottom-Left 33 RPM Speed Selector Indicator LED (Ruby Red When ON, Unlit When OFF) */}
        <g
          style={{
            opacity: isPlaying ? 1 : 0,
            transition: 'opacity 260ms ease',
          }}
        >
          <rect x="269" y="1268" width="16" height="6" rx="1.6" fill="#EF4444" />
          <rect x="270.5" y="1269.4" width="13" height="3.2" rx="1" fill="#FCA5A5" opacity="0.92" />
        </g>

        {/* 3. Bottom-Center Pop-Up Stylus Target Bulb Filament Core */}
        <circle
          cx="983.5"
          cy="1237.5"
          r="3.6"
          fill="#FFF6E0"
          style={{
            opacity: isPlaying ? 0.92 : 0,
            transition: 'opacity 280ms ease',
          }}
        />

        {/* 4. Bottom-Right Quartz Lock 0% Pitch Detent Indicator LED (Emerald Green When ON, Unlit When OFF) */}
        <g
          style={{
            opacity: isPlaying ? 1 : 0,
            transition: 'opacity 260ms ease',
          }}
        >
          <rect x="1490" y="926" width="19" height="8" rx="1.6" fill="#22C55E" />
          <rect x="1492" y="927.8" width="15" height="4.4" rx="1" fill="#BBF7D0" opacity="0.92" />
        </g>

        {/* Factory Pad-Printed VERLUNE Branding — Lower-Right Unobstructed Anodized Plateau */}
        <g>
          <text
            x="1244"
            y="1248"
            textAnchor="middle"
            fill={isSilver ? 'rgba(244, 247, 252, 0.88)' : 'rgba(232, 236, 242, 0.68)'}
            fontSize="27"
            fontWeight="700"
            letterSpacing="10"
            fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
          >
            VERLUNE
          </text>
          <text
            x="1244"
            y="1272"
            textAnchor="middle"
            fill={isSilver ? 'rgba(236, 241, 248, 0.58)' : 'rgba(220, 226, 236, 0.34)'}
            fontSize="11.5"
            fontWeight="600"
            letterSpacing="4.8"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            DIRECT DRIVE
          </text>
        </g>
      </svg>

      {/* Layer 3: Full-Vinyl Picture-Disc Artwork with Visible Micro-Grooves + 3D Chrome Spindle */}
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

      {/* Layer 4: Exact Pivoting Photographic S-Shaped Tonearm, Counterweight, Gimbal & Perforated DJ Headshell */}
      <DirectDriveTonearmLayer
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
