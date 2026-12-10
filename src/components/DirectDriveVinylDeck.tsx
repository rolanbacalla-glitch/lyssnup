import { memo, useEffect, useRef, useState } from 'react';
import { Disc3 } from 'lucide-react';
import { motion } from 'framer-motion';
import { usePlaybackTime } from '../services/playbackTimeStore';
import type { RadioStation, Track, VinylDeckFinish } from '../types/media';
import { generateStationBrandArtwork } from '../utils/stationArtwork';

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
}: {
  trackKey: string;
  isPlaying: boolean;
  isLiveRadio: boolean;
  duration: number;
  fallbackDuration: number;
  tonearmMovementEnabled: boolean;
  externalTime?: number;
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
          ? 'drop-shadow(-6px 13px 10px rgba(0, 0, 0, 0.56))'
          : 'drop-shadow(-3px 6px 5px rgba(0, 0, 0, 0.72))',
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
      className="lyssn-vinyl-deck absolute inset-0 h-full w-full overflow-hidden rounded-[4px] bg-[#16171A]"
    >
      {/* Layer 1: Exact 1:1 Studio-Lit Bead-Blasted Aluminum Plinth & Hardware Controls */}
      <img
        src="/assets/deck2/plinth-base.webp"
        alt=""
        aria-hidden="true"
        draggable={false}
        className="pointer-events-none absolute inset-0 z-0 h-full w-full select-none object-fill"
        style={
          isSilver
            ? { filter: 'brightness(1.78) contrast(0.86) saturate(0.75)' }
            : undefined
        }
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

      {/* Layer 2B: Stationary Studio Lighting, Warm 7:45 Amber Strobe Glow, 5:00 Target Beam & Factory VERLUNE Silkscreen */}
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${MASTER_W} ${MASTER_H}`}
        className="pointer-events-none absolute inset-0 z-20 h-full w-full"
      >
        <defs>
          <radialGradient id="dd2AmberStrobe" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(255, 168, 86, 0.72)" />
            <stop offset="48%" stopColor="rgba(255, 134, 52, 0.28)" />
            <stop offset="100%" stopColor="rgba(255, 120, 40, 0)" />
          </radialGradient>

          <radialGradient id="dd2TargetTungsten" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(255, 224, 178, 0.68)" />
            <stop offset="50%" stopColor="rgba(255, 192, 120, 0.24)" />
            <stop offset="100%" stopColor="rgba(255, 176, 98, 0)" />
          </radialGradient>

          <linearGradient id="dd2PlatterShade" x1="12%" y1="8%" x2="88%" y2="92%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.14)" />
            <stop offset="42%" stopColor="rgba(255,255,255,0)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0.34)" />
          </linearGradient>

          {/* Clip stationary rim shade strictly to the strobe ring annulus */}
          <mask id="dd2StrobeMask">
            <rect width={MASTER_W} height={MASTER_H} fill="black" />
            <circle cx={SPINDLE_X} cy={SPINDLE_Y} r="627" fill="white" />
            <circle cx={SPINDLE_X} cy={SPINDLE_Y} r="561" fill="black" />
          </mask>
        </defs>

        {/* Stationary directional overhead lighting across spinning strobe dots */}
        <circle
          cx={SPINDLE_X}
          cy={SPINDLE_Y}
          r="628"
          fill="url(#dd2PlatterShade)"
          mask="url(#dd2StrobeMask)"
        />

        {/* Warm Amber Strobe Illuminator Reflection on 7:45 Platter Rim */}
        <ellipse
          cx="188"
          cy="975"
          rx="118"
          ry="92"
          transform="rotate(-32 188 975)"
          fill="url(#dd2AmberStrobe)"
          mask="url(#dd2StrobeMask)"
          opacity={isPlaying ? 0.95 : 0.35}
        />

        {/* Warm Tungsten Stylus Target Light Beam on 5:00 Platter Rim */}
        <ellipse
          cx="962"
          cy="1192"
          rx="116"
          ry="74"
          transform="rotate(-24 962 1192)"
          fill="url(#dd2TargetTungsten)"
          mask="url(#dd2StrobeMask)"
          opacity={isPlaying ? 0.92 : 0.3}
        />

        {/* Factory Pad-Printed VERLUNE Branding — Lower-Right Unobstructed Anodized Plateau */}
        <g>
          <text
            x="1244"
            y="1248"
            textAnchor="middle"
            fill={isSilver ? 'rgba(15, 23, 42, 0.72)' : 'rgba(232, 236, 242, 0.68)'}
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
            fill={isSilver ? 'rgba(15, 23, 42, 0.45)' : 'rgba(220, 226, 236, 0.34)'}
            fontSize="11.5"
            fontWeight="600"
            letterSpacing="4.8"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            DIRECT DRIVE
          </text>
        </g>
      </svg>

      {/* Layer 3: Real Photographic Vinyl LP + Spinning Center Album Artwork Label + 3D Chrome Spindle */}
      <div
        className="pointer-events-none absolute z-10 aspect-square -translate-x-1/2 -translate-y-1/2"
        style={{
          left: platterLeftPct,
          top: platterTopPct,
          width: vinylWidthPct,
        }}
      >
        {/* Stationary Photographic Black LP Grooves (Preserves Authentic Overhead Bow-Tie Specular Sheen) */}
        <img
          src="/assets/deck2/vinyl-disc.webp"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="h-full w-full select-none rounded-full object-contain"
        />

        {/* Subtle Rotating Micro-Groove Texture Overlay so Vinyl Motion Reads Organically */}
        <div
          aria-hidden="true"
          className="lyssnup-disc-spin pointer-events-none absolute inset-[1.2%] rounded-full opacity-[0.14]"
          style={{
            background:
              'conic-gradient(from 0deg, transparent 0deg, rgba(255,255,255,0.22) 18deg, transparent 48deg, transparent 180deg, rgba(255,255,255,0.18) 198deg, transparent 228deg)',
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        />

        {/* Spinning Pressed Center Album Artwork Label */}
        <div
          className="lyssnup-disc-spin absolute left-1/2 top-1/2 aspect-square -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-full border border-white/15 bg-[#2B2B2D] shadow-[0_0_20px_rgba(0,0,0,0.85)]"
          style={{
            width: `${LABEL_DIAMETER_PCT}%`,
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        >
          {track.coverUrl ? (
            <img
              src={track.coverUrl}
              alt={`${track.title} vinyl center label`}
              referrerPolicy="no-referrer"
              onError={(e) => {
                if (
                  !track.isLiveRadio ||
                  e.currentTarget.dataset.fallbackFor === track.coverUrl
                ) {
                  return;
                }
                e.currentTarget.dataset.fallbackFor = track.coverUrl;
                e.currentTarget.src = generateStationBrandArtwork(
                  station?.name || track.title,
                  station?.countrycode || track.countryCode,
                  station?.tags
                );
              }}
              className="h-full w-full object-cover"
            />
          ) : (
            <div
              className="flex h-full w-full items-center justify-center"
              style={{
                background: `linear-gradient(135deg, ${track.palette?.primary ?? '#3f3f46'}, ${track.palette?.secondary ?? '#18181b'})`,
              }}
            >
              <Disc3 className="h-[34%] w-[34%] text-white/35" />
            </div>
          )}
          {/* Authentic Pressed Label Step Rings & Subtle Matte Paper Lighting */}
          <div className="pointer-events-none absolute inset-[11%] rounded-full border border-white/15" />
          <div className="pointer-events-none absolute inset-[36%] rounded-full border border-black/25" />
          <div className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-black/45" />
        </div>

        {/* Stationary Subtle Overhead Satin Glare Across Center Label */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            width: `${LABEL_DIAMETER_PCT}%`,
            background:
              'linear-gradient(135deg, rgba(255,255,255,0.14) 0%, transparent 44%, rgba(0,0,0,0.22) 100%)',
          }}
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
      />
    </motion.div>
  );
});
