import { describe, expect, it } from 'vitest';
import {
  VU_FLOOR_DB,
  VU_MAX_NORM_PEG,
  VU_REF_LINEAR_MINUS18,
  VU_SCALE_KNOTS,
  applyVuSoftKnee,
  createInitialVuBallisticsState,
  formatCompactVuReadout,
  formatOpticalVuReadout,
  measurePcmRmsAndPeak,
  meterNormToVu,
  pctModulationToMeterNorm,
  stepVuBallistics,
  voltageRatioToMeterNorm,
  vuToMeterNorm,
} from '../../src/utils/vuBallistics';

describe('Shared Studio VU Scale & D’Arsonval Ballistics Engine', () => {
  it('maps calibrated VU knots accurately and round-trips cleanly across -20 .. +3 VU', () => {
    expect(vuToMeterNorm(-20)).toBe(0);
    expect(vuToMeterNorm(-10)).toBeCloseTo(0.218, 3);
    expect(vuToMeterNorm(-3)).toBeCloseTo(0.512, 3);
    expect(vuToMeterNorm(0)).toBeCloseTo(0.708, 3);
    expect(vuToMeterNorm(3)).toBeCloseTo(1.0, 3);

    expect(meterNormToVu(0)).toBe(VU_FLOOR_DB);
    for (const knot of VU_SCALE_KNOTS) {
      if (knot.vu > -20 && knot.vu <= 3) {
        expect(meterNormToVu(vuToMeterNorm(knot.vu))).toBeCloseTo(knot.vu, 2);
      }
    }
  });

  it('aligns secondary percentage modulation scale mathematically with the VU dB scale', () => {
    expect(pctModulationToMeterNorm(0)).toBe(0);
    expect(pctModulationToMeterNorm(100)).toBeCloseTo(vuToMeterNorm(0), 5);
    expect(pctModulationToMeterNorm(80)).toBeCloseTo(vuToMeterNorm(20 * Math.log10(0.8)), 5);
    expect(pctModulationToMeterNorm(50)).toBeCloseTo(vuToMeterNorm(20 * Math.log10(0.5)), 5);
    expect(pctModulationToMeterNorm(20)).toBeCloseTo(vuToMeterNorm(20 * Math.log10(0.2)), 5);
  });

  it('measures exact RMS and peak amplitude from PCM float buffers', () => {
    const len = 2048;
    const buf = new Float32Array(len);
    const amp = VU_REF_LINEAR_MINUS18 * Math.SQRT2; // -18 dBFS RMS sine wave = 0 VU
    for (let i = 0; i < len; i++) {
      buf[i] = amp * Math.sin((2 * Math.PI * 16 * i) / len);
    }
    const { rms, peak } = measurePcmRmsAndPeak(buf);
    expect(rms).toBeCloseTo(VU_REF_LINEAR_MINUS18, 4);
    expect(peak).toBeCloseTo(amp, 4);
    expect(voltageRatioToMeterNorm(rms / VU_REF_LINEAR_MINUS18)).toBeCloseTo(0.708, 3);
  });

  it('settles a 0 VU (-18 dBFS RMS) tone accurately to 0.0 VU with realistic attack overshoot', () => {
    const state = createInitialVuBallisticsState();
    const dt = 1 / 60;
    let peakNeedleNorm = 0;

    for (let f = 0; f < 180; f++) {
      stepVuBallistics(state, 1.0, dt, -15);
      if (state.needleNorm > peakNeedleNorm) {
        peakNeedleNorm = state.needleNorm;
      }
    }

    // Should exhibit authentic D'Arsonval overshoot above steady-state 0.708 without pegging
    expect(peakNeedleNorm).toBeGreaterThan(0.72);
    expect(peakNeedleNorm).toBeLessThan(0.82);

    // Steady state settles tightly on 0 VU (0.708)
    expect(state.needleNorm).toBeCloseTo(0.708, 2);
    expect(state.displayDb).toBeCloseTo(0.0, 1);
    expect(formatCompactVuReadout(state.displayDb)).toBe('0.0');
    expect(formatOpticalVuReadout(state.displayDb)).toBe('0.0 dB');
    expect(state.olGlow).toBe(0);
  });

  it('delivers expressive perceptual deflection on quiet-to-mid passages (-15 VU -> -5 VU)', () => {
    const state = createInitialVuBallisticsState();
    const dt = 1 / 60;
    const minus15Ratio = Math.pow(10, -15 / 20);
    const minus5Ratio = Math.pow(10, -5 / 20);

    // Settle at -15 VU
    for (let f = 0; f < 120; f++) {
      stepVuBallistics(state, minus15Ratio, dt, -30);
    }
    const lowNorm = state.needleNorm;
    expect(lowNorm).toBeCloseTo(0.109, 2);

    // Step up 10 dB to -5 VU and measure 180 ms transient response
    let peakStepNorm = 0;
    for (let f = 0; f < 90; f++) {
      stepVuBallistics(state, minus5Ratio, dt, -20);
      if (state.needleNorm > peakStepNorm) peakStepNorm = state.needleNorm;
    }

    // Over 30% of full scale travel for a -15 -> -5 VU musical phrase, with genuine spring overshoot
    expect(state.needleNorm - lowNorm).toBeGreaterThan(0.29);
    expect(peakStepNorm).toBeGreaterThan(state.needleNorm + 0.005);
  });

  it('applies soft-knee limiting above +1.8 VU and illuminates OL LED on digital peaks', () => {
    expect(applyVuSoftKnee(1.0)).toBe(1.0);
    expect(applyVuSoftKnee(1.23)).toBe(1.23);
    const hotLimited = applyVuSoftKnee(Math.pow(10, 4 / 20)); // +4 VU input (~1.585)
    expect(hotLimited).toBeGreaterThan(1.23);
    expect(hotLimited).toBeLessThan(1.5);

    const state = createInitialVuBallisticsState();
    // Digital clip peak >= -0.5 dBFS lights OL immediately
    stepVuBallistics(state, 1.0, 1 / 60, -0.2);
    expect(state.olGlow).toBe(1);

    // Decays smoothly over ~520 ms once peak clears
    for (let f = 0; f < 40; f++) {
      stepVuBallistics(state, 0.5, 1 / 60, -12);
    }
    expect(state.olGlow).toBe(0);
  });

  it('shifts 0 VU accurately when switching studio calibration (-20 / -18 / -14 dBFS)', () => {
    const signalRms = Math.pow(10, -18 / 20); // Constant -18 dBFS signal
    const refMinus20 = Math.pow(10, -20 / 20);
    const refMinus18 = Math.pow(10, -18 / 20);
    const refMinus14 = Math.pow(10, -14 / 20);

    const vuAt20 = meterNormToVu(voltageRatioToMeterNorm(signalRms / refMinus20));
    const vuAt18 = meterNormToVu(voltageRatioToMeterNorm(signalRms / refMinus18));
    const vuAt14 = meterNormToVu(voltageRatioToMeterNorm(signalRms / refMinus14));

    expect(vuAt20).toBeCloseTo(2.0, 1);
    expect(vuAt18).toBeCloseTo(0.0, 1);
    expect(vuAt14).toBeCloseTo(-4.0, 1);
  });

  it('returns cleanly to the resting stop (-∞) on silence without NaN or bounds overflow', () => {
    const state = createInitialVuBallisticsState();
    const dt = 1 / 60;

    // Drive hot first
    for (let f = 0; f < 60; f++) {
      stepVuBallistics(state, 2.5, dt, -0.1);
      expect(Number.isFinite(state.needleNorm)).toBe(true);
      expect(state.needleNorm).toBeLessThanOrEqual(VU_MAX_NORM_PEG);
      expect(state.needleNorm).toBeGreaterThanOrEqual(0);
    }
    expect(state.maxVu).toBeGreaterThan(2.0);

    // Silence return
    for (let f = 0; f < 180; f++) {
      stepVuBallistics(state, 0, dt, -144);
    }
    expect(state.needleNorm).toBeCloseTo(0, 3);
    expect(state.displayDb).toBeLessThan(-36.5);
    expect(formatCompactVuReadout(state.displayDb)).toBe('-∞');
    expect(formatOpticalVuReadout(state.displayDb)).toBe('-∞ dB');

    // Reset max peak check
    state.maxVu = VU_FLOOR_DB;
    expect(formatCompactVuReadout(state.maxVu)).toBe('-∞');
  });
});
