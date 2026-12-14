/**
 * Shared Precision Studio VU Scale & D'Arsonval Ballistics Engine
 *
 * Single source of truth used by both Optical Linear VU (`FrequencyVisualizer`)
 * and Dual-Stereo / Compact Analogue VU (`AnalogVuMeter`) so every VU mode
 * delivers identical perceptual dB calibration, transient tracking, and
 * moving-coil inertia.
 */

export type VuRefCalibration = -20 | -18 | -14;

export const VU_REF_CALIBRATION_OPTIONS: readonly VuRefCalibration[] = [-20, -18, -14];
export const VU_DEFAULT_REF_DBFS: VuRefCalibration = -18;
export const VU_REF_LINEAR_MINUS18 = Math.pow(10, VU_DEFAULT_REF_DBFS / 20);

export const VU_FLOOR_DB = -38;
export const VU_MAX_NORM_PEG = 1.032; // Mechanical stop slightly above +3 VU (+4 VU)
export const VU_SOFT_KNEE_START = 1.23; // ~+1.8 VU soft-knee onset
export const VU_SOFT_KNEE_SLOPE = 2.5;

/**
 * Perceptually spaced studio VU scale knots matching classic non-linear
 * pole-piece studio VU meters and Optical Linear VU:
 *  - -20 VU rests cleanly at 0.000 (left pin)
 *  - -20 .. -3 VU receives 51.2% of full meter travel for expressive quiet/mid dynamics
 *  -   0 VU sits at the classic 70.8% studio sweet spot
 *  -  +3 VU reaches 1.000 (full red overload scale)
 */
export const VU_SCALE_KNOTS: ReadonlyArray<{ vu: number; norm: number }> = [
  { vu: -38, norm: -0.025 },
  { vu: -20, norm: 0.0 },
  { vu: -15, norm: 0.109 },
  { vu: -10, norm: 0.218 },
  { vu: -7, norm: 0.318 },
  { vu: -5, norm: 0.415 },
  { vu: -3, norm: 0.512 },
  { vu: -2, norm: 0.561 },
  { vu: -1, norm: 0.61 },
  { vu: 0, norm: 0.708 },
  { vu: 1, norm: 0.805 },
  { vu: 2, norm: 0.902 },
  { vu: 3, norm: 1.0 },
  { vu: 4, norm: 1.032 },
];

export interface VuBallisticsState {
  /** Stage 1: Asymmetric RC attack/release rectifier envelope in normalized scale coordinates [0 .. 1.032] */
  envelopeNorm: number;
  /** Stage 2: 2nd-order D'Arsonval needle position in normalized scale coordinates [0 .. 1.032] */
  needleNorm: number;
  /** Stage 2: Needle velocity in normalized scale units / second */
  needleVel: number;
  /** Lagged luminous phosphor ribbon trail [0 .. 1.032] (used by Optical Linear VU) */
  trailNorm: number;
  /** Decaying peak wake [0 .. 1.032] (used by Optical Linear VU) */
  peakWakeNorm: number;
  /** Stage 3: Needle-locked smoothed dB display (85 ms time constant) */
  displayDb: number;
  /** Peak VU recorded since last reset (or VU_FLOOR_DB when reset/idle) */
  maxVu: number;
  /** Overload (OL / PEAK) jewel glow intensity [0 .. 1] */
  olGlow: number;
}

export function createInitialVuBallisticsState(): VuBallisticsState {
  return {
    envelopeNorm: 0,
    needleNorm: 0,
    needleVel: 0,
    trailNorm: 0,
    peakWakeNorm: 0,
    displayDb: VU_FLOOR_DB,
    maxVu: VU_FLOOR_DB,
    olGlow: 0,
  };
}

/**
 * Maps a VU value (dB relative to 0 VU) to normalized meter travel [0 .. 1.032].
 */
export function vuToMeterNorm(vu: number): number {
  if (!Number.isFinite(vu) || vu <= VU_SCALE_KNOTS[0].vu) {
    return 0;
  }
  const last = VU_SCALE_KNOTS[VU_SCALE_KNOTS.length - 1];
  if (vu >= last.vu) return last.norm;
  for (let i = 0; i < VU_SCALE_KNOTS.length - 1; i++) {
    const a = VU_SCALE_KNOTS[i];
    const b = VU_SCALE_KNOTS[i + 1];
    if (vu >= a.vu && vu <= b.vu) {
      const t = (vu - a.vu) / (b.vu - a.vu);
      return Math.max(0, a.norm + (b.norm - a.norm) * t);
    }
  }
  return 0;
}

/**
 * Inverse mapping: normalized meter travel [0 .. 1.032] -> VU value (dB).
 */
export function meterNormToVu(norm: number): number {
  if (!Number.isFinite(norm) || norm <= 0.0005) return VU_FLOOR_DB;
  const last = VU_SCALE_KNOTS[VU_SCALE_KNOTS.length - 1];
  if (norm >= last.norm) return last.vu;
  for (let i = 1; i < VU_SCALE_KNOTS.length - 1; i++) {
    const a = VU_SCALE_KNOTS[i];
    const b = VU_SCALE_KNOTS[i + 1];
    if (norm >= a.norm && norm <= b.norm) {
      const t = (norm - a.norm) / Math.max(1e-5, b.norm - a.norm);
      return a.vu + (b.vu - a.vu) * t;
    }
  }
  return VU_FLOOR_DB;
}

/**
 * Soft-knee compression above +1.8 VU (voltage ratio 1.23) so heavily mastered
 * tracks remain expressive and readable between 0 VU and +3 VU without pinning early.
 */
export function applyVuSoftKnee(rawRatio: number): number {
  if (!Number.isFinite(rawRatio) || rawRatio <= 0) return 0;
  if (rawRatio <= VU_SOFT_KNEE_START) return rawRatio;
  const excess = rawRatio - VU_SOFT_KNEE_START;
  return VU_SOFT_KNEE_START + excess / (1 + excess * VU_SOFT_KNEE_SLOPE);
}

/**
 * Maps a linear voltage ratio relative to 0 VU (1.0 = 0 VU) into normalized meter scale [0 .. 1.032].
 */
export function voltageRatioToMeterNorm(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0.0125) return 0; // <= -38 VU rests at -20 left stop
  return vuToMeterNorm(20 * Math.log10(ratio));
}

/**
 * Maps percentage modulation (0 .. 100%) to the exact normalized scale coordinate
 * aligned with its physical VU level (100% = 0 VU, 80% = -1.94 VU, 60% = -4.44 VU,
 * 40% = -7.96 VU, 20% = -13.98 VU, 0% = resting pin).
 */
export function pctModulationToMeterNorm(pct: number): number {
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  return vuToMeterNorm(20 * Math.log10(pct / 100));
}

/**
 * Measures RMS amplitude and absolute peak amplitude from a float PCM time-domain buffer.
 */
export function measurePcmRmsAndPeak(buffer: Float32Array): { rms: number; peak: number } {
  const len = buffer.length;
  if (len === 0) return { rms: 0, peak: 0 };
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const s = buffer[i];
    sumSq += s * s;
    const a = Math.abs(s);
    if (a > peak) peak = a;
  }
  return {
    rms: Math.sqrt(sumSq / len),
    peak,
  };
}

/**
 * Advances one VU channel by `dt` seconds using the shared 3-stage perceptual
 * scale-space ballistics engine:
 *  - Stage 1: Asymmetric RC envelope (55 ms attack / 190 ms release) in scale-normalized space
 *  - Stage 2: 2nd-order D'Arsonval spring-mass-damper ODE (4 sub-steps, ~6.8% attack overshoot)
 *  - Stage 3: Optical trail, decaying peak wake, 85 ms needle-locked dB readout, MAX peak & OL LED
 */
export function stepVuBallistics(
  state: VuBallisticsState,
  rawVoltageRatio: number,
  dt: number,
  samplePeakDbfs = -144
): void {
  const safeDt = Math.min(0.05, Math.max(1 / 240, Number.isFinite(dt) ? dt : 1 / 60));
  const limitedRatio = applyVuSoftKnee(rawVoltageRatio);
  const targetNorm = voltageRatioToMeterNorm(limitedRatio);

  // Stage 1: Asymmetric attack / release envelope detector in perceptual normalized scale coordinates
  const envTau = targetNorm > state.envelopeNorm ? 0.055 : 0.19;
  const envAlpha = 1 - Math.exp(-safeDt / envTau);
  state.envelopeNorm += (targetNorm - state.envelopeNorm) * envAlpha;

  // Stage 2: 2nd-order D'Arsonval moving-coil spring-mass-damper ODE
  const isRising = state.envelopeNorm > state.needleNorm;
  const omegaN = isRising ? 15.8 : 11.4;
  const zeta = isRising ? 0.65 : 0.8;
  const subSteps = 4;
  const subDt = safeDt / subSteps;

  for (let s = 0; s < subSteps; s++) {
    const accel =
      omegaN * omegaN * (state.envelopeNorm - state.needleNorm) -
      2 * zeta * omegaN * state.needleVel;
    state.needleVel += accel * subDt;
    state.needleNorm += state.needleVel * subDt;

    // Elastic mechanical stop rebound at -20 resting pin (0) and +3 overload peg (1.032)
    if (state.needleNorm < 0) {
      state.needleNorm = 0;
      if (state.needleVel < 0) state.needleVel *= -0.22;
    } else if (state.needleNorm > VU_MAX_NORM_PEG) {
      state.needleNorm = VU_MAX_NORM_PEG;
      if (state.needleVel > 0) state.needleVel *= -0.16;
    }
  }

  // Static friction settle at the -20 resting pin when input is silent
  if (
    targetNorm === 0 &&
    state.envelopeNorm < 0.001 &&
    state.needleNorm < 0.001 &&
    Math.abs(state.needleVel) < 0.01
  ) {
    state.envelopeNorm = 0;
    state.needleNorm = 0;
    state.needleVel = 0;
  }

  // Stage 3: Optical phosphor trail, decaying peak wake & steady needle-locked dB readout
  const trailAlpha = 1 - Math.exp(-safeDt / 0.14);
  state.trailNorm += (state.needleNorm - state.trailNorm) * trailAlpha;

  if (state.needleNorm >= state.peakWakeNorm) {
    state.peakWakeNorm = state.needleNorm;
  } else {
    const wakeAlpha = 1 - Math.exp(-safeDt / 0.16);
    state.peakWakeNorm += (state.needleNorm - state.peakWakeNorm) * wakeAlpha;
  }

  const needleVuDb = meterNormToVu(state.needleNorm);
  const dbAlpha = 1 - Math.exp(-safeDt / 0.085);
  state.displayDb += (needleVuDb - state.displayDb) * dbAlpha;

  // Track peak hold only when meter has lifted cleanly off the -20 VU resting pin
  if (state.needleNorm > 0.002 && needleVuDb > state.maxVu) {
    state.maxVu = needleVuDb;
  }

  // Overload (OL / PEAK) LED: lights on hot digital peak >= -0.5 dBFS or sustained needle > +2.6 VU
  const isOverload = samplePeakDbfs >= -0.5 || needleVuDb > 2.6;
  if (isOverload) {
    state.olGlow = 1;
  } else {
    state.olGlow = Math.max(0, state.olGlow - safeDt / 0.52);
  }
}

/**
 * Formats a VU dB readout for compact dual-channel numeric LCD displays (e.g. "-∞", "-4.2", "+1.3").
 */
export function formatCompactVuReadout(db: number): string {
  if (!Number.isFinite(db) || db <= -36.5) return '-∞';
  const clamped = Math.max(-36.5, Math.min(24.0, db));
  const prefix = clamped > 0.04 ? '+' : '';
  return `${prefix}${clamped.toFixed(1)}`;
}

/**
 * Formats a VU dB readout with unit suffix for Optical Linear VU (e.g. "-∞ dB", "-4.2 dB", "+1.3 dB").
 */
export function formatOpticalVuReadout(db: number): string {
  if (!Number.isFinite(db) || db <= -36.5) return '-∞ dB';
  const clamped = Math.max(-36.5, Math.min(9.9, db));
  const prefix = clamped > 0.04 ? '+' : '';
  return `${prefix}${clamped.toFixed(1)} dB`;
}
