import type { TrackAudioProfile } from '../types/media';
import { hashTrackUnit, sampleAudioTimeline } from './trackVuModel';

export interface TrackSpectrumContext {
  playbackSec: number;
  timeSec: number;
  trackDuration: number;
  sensitivity: number;
  bandCount: number;
  audioProfile?: TrackAudioProfile | null;
}

export interface TrackSpectrumSnapshot {
  kickEnv: number;
  snareEnv: number;
  hatEnv: number;
  phraseGain: number;
  stereoWidth: number;
  bassLevel: number;
  midLevel: number;
  trebleLevel: number;
}

/**
 * Interpolates a 5-band measured preview spectral curve [subBass, bass, lowMid, vocalMid, highAir]
 * smoothly across normalized frequency position 0..1.
 */
function sampleSpectralTilt(
  bands: [number, number, number, number, number] | undefined,
  normPos: number
): number {
  if (!bands) return 1.0;
  // Centers roughly matched to log-frequency scale across 45 Hz..11.5 kHz
  const anchors = [0.04, 0.22, 0.45, 0.72, 0.96];
  if (normPos <= anchors[0]) return bands[0];
  if (normPos >= anchors[4]) return bands[4];
  for (let i = 0; i < 4; i++) {
    if (normPos <= anchors[i + 1]) {
      const f = (normPos - anchors[i]) / (anchors[i + 1] - anchors[i]);
      return bands[i] * (1 - f) + bands[i + 1] * f;
    }
  }
  return 1.0;
}

/**
 * Fills `outBands` (0..count-1) in-place with realistic, song-specific built-in FFT energy
 * calibrated to TrackAudioProfile (Spotify Audio Analysis timeline when present, or real
 * measured preview spectral fingerprint + genre/BPM/loudness/acoustic/speech dynamics).
 */
export function fillTrackSyncedSpectrumBands(
  ctx: TrackSpectrumContext,
  outBands: Float32Array
): TrackSpectrumSnapshot {
  const { playbackSec, trackDuration, sensitivity, bandCount, audioProfile } = ctx;
  const t = Math.max(0, playbackSec);

  const bpm = Math.max(46, Math.min(205, audioProfile?.tempo ?? 114));
  const energy = Math.max(0.05, Math.min(1, audioProfile?.energy ?? 0.64));
  const dance = Math.max(0.05, Math.min(1, audioProfile?.danceability ?? 0.6));
  const acoustic = Math.max(0, Math.min(1, audioProfile?.acousticness ?? 0.25));
  const instrumental = Math.max(0, Math.min(1, audioProfile?.instrumentalness ?? 0.15));
  const speechiness = Math.max(0, Math.min(1, audioProfile?.speechiness ?? 0.06));
  const valence = Math.max(0, Math.min(1, audioProfile?.valence ?? 0.5));
  const loudnessDb = Math.max(-34, Math.min(-2, audioProfile?.loudnessDb ?? -8.2));
  const stereoWidth = audioProfile?.spectralProfile?.stereoWidth ?? (0.55 - acoustic * 0.15);
  const measuredBands = audioProfile?.spectralProfile?.bands;

  const seedKey =
    audioProfile?.trackKey ||
    `${Math.round(bpm)}:${Math.round(loudnessDb * 10)}:${Math.round(energy * 100)}:${audioProfile?.genre ?? ''}`;
  const sA = hashTrackUnit(`${seedKey}:sa`);
  const sB = hashTrackUnit(`${seedKey}:sb`);
  const sC = hashTrackUnit(`${seedKey}:sc`);

  // Loudness baseline calibrated so gentle masters aren't hyper-inflated and hot masters breathe
  let loudnessScale = Math.min(1.18, Math.max(0.42, (loudnessDb + 25) / 17.5));
  let timelineTransient = 0;

  if (audioProfile?.timeline && audioProfile.timeline.length >= 4) {
    const pt = sampleAudioTimeline(audioProfile.timeline, t);
    if (pt) {
      const localScale = Math.min(1.24, Math.max(0.24, (pt.db + 34) / 26));
      loudnessScale = loudnessScale * 0.25 + localScale * 0.75;
      timelineTransient = Math.min(1, pt.transient / 11);
    }
  }

  const beats = t * (bpm / 60) + sA * 0.25;
  const beatIndex = Math.floor(beats);
  const beatInBar = beatIndex % 4;
  const barIndex = Math.floor(beats / 4);
  const sectionBar = (barIndex + Math.floor(sC * 4)) % 16;

  const sectionIntensity =
    sectionBar < 4
      ? 0.74
      : sectionBar < 7
        ? 0.88
        : sectionBar === 7
          ? 0.56
          : sectionBar < 14
            ? 1.05
            : 0.8;

  const introGain = trackDuration > 24 ? Math.min(1, 0.26 + (t / 6.0) * 0.74) : 1;
  const outroGain =
    trackDuration > 24 && trackDuration - t < 7.5
      ? Math.max(0.2, (trackDuration - t) / 7.5)
      : 1;
  const phraseGain = sectionIntensity * introGain * outroGain * loudnessScale;

  // Style classification
  const isSpeech = speechiness >= 0.42;
  const isLegato = !isSpeech && (acoustic >= 0.62 || (energy <= 0.34 && dance <= 0.45));

  const beatPhase = beats % 1;
  const kickAccent = beatInBar === 0 ? 1.0 : beatInBar === 2 ? 0.84 : 0.36 + dance * 0.22;
  const kickEnv = isSpeech
    ? 0.04
    : isLegato
      ? Math.exp(-beatPhase * 2.8) * (0.26 + energy * 0.32)
      : Math.exp(-beatPhase * (5.2 + (1 - acoustic) * 2.4)) *
        kickAccent *
        (0.42 + dance * 0.58) *
        (1 - acoustic * 0.45) +
        timelineTransient * 0.25;

  const snarePhase = (beats + 1) % 2;
  const snareEnv = isSpeech
    ? 0.05
    : isLegato
      ? Math.exp(-snarePhase * 4.2) * (0.22 + energy * 0.28)
      : Math.exp(-snarePhase * (7.4 + energy * 3.0)) * (0.36 + energy * 0.64) +
        timelineTransient * 0.22;

  const hatPhase = (beats * 2 + 0.5) % 1;
  const hatEnv = isSpeech
    ? 0.04
    : isLegato
      ? Math.exp(-hatPhase * 6.5) * 0.14
      : Math.exp(-hatPhase * (9.5 + energy * 3.5)) *
        (0.24 + energy * 0.72) *
        (1 - acoustic * 0.5);

  // Subtle chord-progression harmonic center shift per bar so bands dance polyphonically
  const chordStep = barIndex % 4;
  const chordShift = (chordStep === 0 ? 0 : chordStep === 1 ? 0.09 : chordStep === 2 ? -0.05 : 0.14) + (sB - 0.5) * 0.08;

  const sensGain = Math.min(1.28, Math.max(0.55, sensitivity));
  let bassAcc = 0;
  let midAcc = 0;
  let highAcc = 0;

  for (let i = 0; i < bandCount; i++) {
    const normPos = i / Math.max(1, bandCount - 1);
    const spectralTilt = sampleSpectralTilt(measuredBands, normPos);
    let rawTarget = 0.04;

    if (isSpeech) {
      // Talk / spoken word: vocal fundamental + 1st/2nd formants + crisp sibilance, no fake EDM kick
      const sentencePos = (t * (0.42 + sA * 0.15) + sB * 3) % 1;
      const breathMute = sentencePos > 0.85 ? 0.18 : 1.0;
      const syllable =
        0.52 + 0.34 * Math.sin(t * (13.5 + sB * 4)) + 0.18 * Math.cos(t * 21.5 + i * 0.22);
      const formant1 = Math.exp(-Math.pow((normPos - 0.28) / 0.11, 2));
      const formant2 = Math.exp(-Math.pow((normPos - 0.54) / 0.14, 2));
      const sibilance =
        Math.exp(-Math.pow((normPos - 0.82) / 0.1, 2)) *
        Math.max(0, Math.sin(t * 17.3 + sC * 4));
      rawTarget =
        0.04 +
        (formant1 * 0.62 * syllable + formant2 * 0.48 * syllable + sibilance * 0.32) *
          breathMute *
          phraseGain *
          spectralTilt;
    } else if (isLegato) {
      // Acoustic / Classical / Piano / Ambient: rich overtone swells, wide dynamic breath
      const warmBody = Math.exp(-Math.pow((normPos - (0.18 + chordShift * 0.4)) / 0.18, 2));
      const woodwindStrings = Math.exp(-Math.pow((normPos - (0.46 - chordShift * 0.5)) / 0.22, 2));
      const overtoneAir = Math.pow(normPos, 1.35) * Math.exp(-(normPos - 0.72) * 1.4);

      const legatoWave =
        0.48 +
        0.3 * Math.sin(t * (0.48 + sA * 0.3) + normPos * 5.2 + sB * 3) +
        0.22 * Math.cos(beats * Math.PI * 0.35 - normPos * 7.4 + sC * 4);
      const harmonicRipple =
        0.5 + 0.5 * Math.sin(normPos * (14 + sA * 6) + beats * Math.PI * 0.45 + chordStep * 1.3);

      const bodyEnergy = (kickEnv * 0.42 + legatoWave * 0.45) * warmBody;
      const midEnergy = (snareEnv * 0.24 + harmonicRipple * (0.42 + energy * 0.35)) * woodwindStrings;
      const airEnergy = (hatEnv * 0.22 + harmonicRipple * 0.32) * Math.max(0, overtoneAir);

      rawTarget = 0.045 + (bodyEnergy + midEnergy + airEnergy) * phraseGain * spectralTilt;
    } else {
      // Rhythmic Electronic / Pop / Rock / Hip-Hop / Soul
      const bassWeight = Math.exp(-normPos * 3.9);
      const lowMidPunch = Math.exp(-Math.pow((normPos - (0.2 + chordShift * 0.35)) / 0.15, 2));
      const midBell = Math.exp(-Math.pow((normPos - (0.42 + chordShift * 0.45)) / 0.24, 2));

      const basslineMelodic =
        0.45 + 0.55 * Math.sin(beats * Math.PI * (0.75 + dance * 0.5) + normPos * 11 + chordStep);
      const vocalFlow =
        (0.48 + 0.52 * Math.sin(beats * Math.PI * 0.5 + i * 0.31 + sA * 4)) *
        (0.42 + 0.58 * Math.cos(beats * Math.PI * 1.25 - i * 0.19 + sB * 3)) *
        (0.55 + (1 - instrumental) * 0.45);
      const melodicSpark =
        (0.5 + 0.5 * Math.sin(beats * Math.PI * (1.45 + valence) + i * 0.82 + sC * 5)) *
        Math.pow(normPos, 1.05);

      const bassHit =
        (kickEnv * (0.48 + energy * 0.46) * bassWeight +
          basslineMelodic * (0.18 + dance * 0.18) * lowMidPunch) *
        (0.92 + (1 - acoustic) * 0.14);
      const midSnap = (snareEnv * 0.44 + vocalFlow * (0.28 + energy * 0.28)) * midBell;
      const airSparkle =
        (hatEnv * 0.42 + melodicSpark * 0.34 * energy) * Math.pow(normPos, 1.05);

      rawTarget = 0.05 + (bassHit + midSnap + airSparkle) * phraseGain * spectralTilt;
    }

    const level = Math.min(0.95, Math.max(0.04, rawTarget * sensGain));
    outBands[i] = level;

    if (normPos < 0.25) bassAcc += level;
    else if (normPos < 0.65) midAcc += level;
    else highAcc += level;
  }

  // Fallback phase-coherent stereo metrics (also supports smooth waveforms)
  const bassCount = Math.max(1, Math.round(bandCount * 0.25));
  const midCount = Math.max(1, Math.round(bandCount * 0.4));
  const highCount = Math.max(1, bandCount - bassCount - midCount);

  return {
    kickEnv,
    snareEnv,
    hatEnv,
    phraseGain,
    stereoWidth,
    bassLevel: bassAcc / bassCount,
    midLevel: midAcc / midCount,
    trebleLevel: highAcc / highCount,
  };
}

/**
 * Populates coherent stereo L/R time-domain waves (`waveL`, `waveR`) for oscilloscopes
 * and CRT vectorscopes synchronized to the track's live spectrum snapshot.
 */
export function fillTrackSyncedStereoWaveforms(
  snapshot: TrackSpectrumSnapshot,
  timeSec: number,
  audioProfile: TrackAudioProfile | null | undefined,
  waveL: Float32Array,
  waveR: Float32Array
): number {
  const len = Math.min(waveL.length, waveR.length);
  const bassAmp = 0.22 + snapshot.kickEnv * 0.52 + snapshot.bassLevel * 0.18;
  const midAmp = 0.16 + snapshot.snareEnv * 0.3 + snapshot.midLevel * 0.25;
  const highAmp = 0.07 + snapshot.hatEnv * 0.18 + snapshot.trebleLevel * 0.15;
  const stereoSpread = (0.45 + snapshot.stereoWidth * 0.85) + Math.sin(timeSec * 0.9) * 0.22;
  const energy = audioProfile?.energy ?? 0.62;

  let sumLR = 0;
  let sumLL = 0;
  let sumRR = 0;

  for (let i = 0; i < len; i++) {
    const p = (i / len) * Math.PI * 2;
    const sub = Math.sin(p * 2 + timeSec * 5.2) * bassAmp;
    const midL =
      Math.sin(p * 5 + timeSec * (7.8 + energy * 2)) * midAmp +
      Math.cos(p * 11 - timeSec * 12.1) * highAmp;
    const midR =
      Math.sin(p * 5 + timeSec * (7.8 + energy * 2) + stereoSpread) * midAmp +
      Math.cos(p * 11 - timeSec * 12.1 - stereoSpread * 1.15) * highAmp;

    const l = Math.max(-0.96, Math.min(0.96, sub + midL));
    const r = Math.max(-0.96, Math.min(0.96, sub + midR));
    waveL[i] = l;
    waveR[i] = r;
    sumLR += l * r;
    sumLL += l * l;
    sumRR += r * r;
  }

  const denom = Math.sqrt(sumLL * sumRR);
  return denom > 0.0001 ? sumLR / denom : 0.85;
}
