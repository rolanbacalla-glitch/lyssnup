import type { TrackAudioProfile, TrackLoudnessPoint } from '../types/media';

export interface TrackVuSample {
  /** Pre-gain RMS amplitude (linear, 0..~1) for Left channel */
  rmsL: number;
  /** Pre-gain RMS amplitude (linear, 0..~1) for Right channel */
  rmsR: number;
  /** Pre-gain Peak amplitude (linear, 0..~1) for Left channel */
  peakL: number;
  /** Pre-gain Peak amplitude (linear, 0..~1) for Right channel */
  peakR: number;
}

export function hashTrackUnit(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function dbToLinear(db: number): number {
  if (!Number.isFinite(db) || db <= -72) return 0;
  return Math.pow(10, Math.min(0, db) / 20);
}

/**
 * Binary-search interpolation over a sorted TrackLoudnessPoint timeline.
 */
export function sampleAudioTimeline(
  timeline: TrackLoudnessPoint[],
  playbackSec: number
): { db: number; peakDb: number; transient: number } | null {
  const len = timeline.length;
  if (len === 0) return null;

  if (playbackSec <= timeline[0].t) {
    return {
      db: timeline[0].db,
      peakDb: timeline[0].peakDb,
      transient: Math.max(0, timeline[0].peakDb - timeline[0].db),
    };
  }
  if (playbackSec >= timeline[len - 1].t) {
    const last = timeline[len - 1];
    return {
      db: last.db,
      peakDb: last.peakDb,
      transient: Math.max(0, last.peakDb - last.db),
    };
  }

  let lo = 0;
  let hi = len - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (timeline[mid].t <= playbackSec) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = timeline[lo];
  const b = timeline[hi];
  const span = Math.max(0.02, b.t - a.t);
  const frac = Math.max(0, Math.min(1, (playbackSec - a.t) / span));

  const attackShape = Math.exp(-frac * 3.8);
  const baseDb = a.db + (b.db - a.db) * frac;
  const peakDb =
    a.peakDb * (0.45 + 0.55 * attackShape) + b.peakDb * (1 - (0.45 + 0.55 * attackShape));
  const db = baseDb + (a.peakDb - a.db) * attackShape * 0.42;

  return {
    db,
    peakDb: Math.max(db, peakDb),
    transient: Math.max(0, peakDb - baseDb),
  };
}

/**
 * Computes realistic, track-matched L/R RMS & Peak levels for streaming playback
 * whenever DRM or No-CORS prevents direct Web Audio PCM access.
 *
 * Priority:
 * 1. Exact time-aligned Spotify Audio Analysis timeline (`audioProfile.timeline`) when available.
 * 2. Track-calibrated musical envelope using real BPM, integrated loudnessDb, measured preview
 *    spectral profile & stereo width, energy, acousticness, danceability, speechiness, genre, and duration.
 */
export function computeTrackSyncedVuSample(params: {
  playbackSec: number;
  trackDuration?: number;
  audioProfile?: TrackAudioProfile | null;
}): TrackVuSample {
  const { playbackSec, trackDuration = 0, audioProfile } = params;
  const t = Math.max(0, playbackSec);

  const stereoWidthScale = Math.max(
    0.28,
    Math.min(1.45, (audioProfile?.spectralProfile?.stereoWidth ?? 0.52) / 0.52)
  );

  // 1. Exact Spotify Audio Analysis timeline (segment-level loudness locked to playbackSec)
  if (audioProfile?.timeline && audioProfile.timeline.length >= 4) {
    const pt = sampleAudioTimeline(audioProfile.timeline, t);
    if (pt) {
      const rmsMono = dbToLinear(pt.db);
      const peakMono = dbToLinear(pt.peakDb);
      const pan =
        (0.085 * Math.sin(t * 2.35 + 0.4) + 0.045 * Math.cos(t * 5.1)) * stereoWidthScale;
      const rmsL = rmsMono * (1 + pan);
      const rmsR = rmsMono * (1 - pan);
      const peakL = peakMono * (1 + pan * 0.8);
      const peakR = peakMono * (1 - pan * 0.8);
      return { rmsL, rmsR, peakL, peakR };
    }
  }

  // 2. Track-profile-driven musical dynamics model
  const bpm = Math.max(46, Math.min(205, audioProfile?.tempo ?? 112));
  const energy = Math.max(0.05, Math.min(1, audioProfile?.energy ?? 0.62));
  const dance = Math.max(0.05, Math.min(1, audioProfile?.danceability ?? 0.58));
  const acoustic = Math.max(0, Math.min(1, audioProfile?.acousticness ?? 0.25));
  const instrumental = Math.max(0, Math.min(1, audioProfile?.instrumentalness ?? 0.15));
  const speechiness = Math.max(0, Math.min(1, audioProfile?.speechiness ?? 0.06));
  const valence = Math.max(0, Math.min(1, audioProfile?.valence ?? 0.5));
  const loudnessDb = Math.max(-34, Math.min(-2, audioProfile?.loudnessDb ?? -10.5));
  const dynamicRangeDb = Math.max(
    3,
    Math.min(18, audioProfile?.dynamicRangeDb ?? (5 + acoustic * 7 + (1 - energy) * 4))
  );

  const subWeight = audioProfile?.spectralProfile?.bands?.[0] ?? 1.0;
  const bassWeight = audioProfile?.spectralProfile?.bands?.[1] ?? 1.0;
  const lowEndPresence = Math.max(0.65, Math.min(1.45, subWeight * 0.55 + bassWeight * 0.45));

  const seedKey =
    audioProfile?.trackKey ||
    `${Math.round(bpm)}:${Math.round(loudnessDb * 10)}:${Math.round(energy * 100)}:${audioProfile?.genre ?? ''}`;
  const sA = hashTrackUnit(`${seedKey}:a`);
  const sB = hashTrackUnit(`${seedKey}:b`);
  const sC = hashTrackUnit(`${seedKey}:c`);

  const baseRmsDbfs = Math.max(-32, Math.min(-8.5, loudnessDb - 3.2));

  let boundaryEnv = 1;
  if (trackDuration > 25) {
    const introLen = 2.5 + acoustic * 4.5;
    const outroLen = 4.5 + acoustic * 4.0;
    if (t < introLen) {
      const p = t / introLen;
      boundaryEnv *= 0.22 + 0.78 * (p * p * (3 - 2 * p));
    }
    const remaining = trackDuration - t;
    if (remaining < outroLen) {
      const p = Math.max(0, remaining / outroLen);
      boundaryEnv *= 0.14 + 0.86 * (p * p * (3 - 2 * p));
    }
  }

  const beatPhase = (t * bpm) / 60 + sA * 0.25;
  const beatIndex = Math.floor(beatPhase);
  const beatFrac = beatPhase - beatIndex;
  const beatInBar = beatIndex % 4;
  const barIdx = Math.floor(beatPhase / 4);

  // Speech / podcast / talk radio cadence
  if (speechiness >= 0.42) {
    const sentencePos = (t * (0.42 + sA * 0.15) + sB * 3) % 1;
    const isBreathPause = sentencePos > 0.84;
    const syllable =
      0.5 +
      0.3 * Math.sin(t * (14 + sB * 4)) +
      0.2 * Math.cos(t * (22 + sC * 5) + 1.1);
    const levelLin = isBreathPause
      ? dbToLinear(baseRmsDbfs - 18)
      : dbToLinear(baseRmsDbfs + (syllable - 0.5) * 9) * boundaryEnv;
    const pan = 0.03 * Math.sin(t * 1.4) * stereoWidthScale;
    return {
      rmsL: levelLin * (1 + pan),
      rmsR: levelLin * (1 - pan),
      peakL: levelLin * 2.1,
      peakR: levelLin * 2.1,
    };
  }

  // Acoustic / classical / ambient / ballad phrasing
  const isLegatoStyle = acoustic >= 0.62 || (energy <= 0.34 && dance <= 0.45);
  if (isLegatoStyle) {
    const phraseWave =
      0.5 +
      0.28 * Math.sin(t * (0.28 + sA * 0.18) + sB * Math.PI * 2) +
      0.16 * Math.cos(t * (0.72 + sB * 0.24) + sC * 4) +
      0.11 * Math.sin(beatPhase * Math.PI * 0.5);
    const noteAttack =
      Math.exp(-beatFrac * (2.6 + (1 - acoustic) * 2.4)) * (0.14 + (1 - acoustic) * 0.22);
    const microExpress =
      0.08 * Math.sin(t * (2.1 + valence * 1.4) + sA * 5) +
      0.05 * Math.cos(t * (3.7 + sC * 1.8));
    const offsetDb =
      (phraseWave - 0.52) * dynamicRangeDb * 0.95 + (noteAttack + microExpress) * 7.5;
    const rmsMono = dbToLinear(baseRmsDbfs + offsetDb) * boundaryEnv;
    const crestFactor = 2.0 + acoustic * 0.9;
    const pan = 0.11 * Math.sin(t * (1.35 + sB * 0.6) + sA * 3) * stereoWidthScale;
    return {
      rmsL: rmsMono * (1 + pan),
      rmsR: rmsMono * (1 - pan),
      peakL: rmsMono * crestFactor * (1 + pan * 0.8),
      peakR: rmsMono * crestFactor * (1 - pan * 0.8),
    };
  }

  // Rhythmic / Pop / Rock / Electronic / Hip-Hop / Jazz-Groove model
  const formBar = (barIdx + Math.floor(sC * 4)) % 24;
  let sectionDb = 0;
  if (formBar < 4) {
    sectionDb = -3.2 + energy * 1.2;
  } else if (formBar < 8) {
    sectionDb = -1.4 + energy * 0.8;
  } else if (formBar === 8) {
    sectionDb = -4.2;
  } else if (formBar < 17) {
    sectionDb = 1.6 + energy * 0.9;
  } else if (formBar < 20) {
    sectionDb = -2.2;
  } else {
    sectionDb = 0.8 + energy * 0.6;
  }

  const percussiveDrive = Math.max(0.15, (1 - acoustic * 0.72) * (0.4 + dance * 0.6));
  const kickAccent = beatInBar === 0 ? 1.0 : beatInBar === 2 ? 0.78 : 0.25 + dance * 0.2;
  const kickPulse =
    Math.exp(-beatFrac * (5.4 + energy * 2.2)) *
    kickAccent *
    percussiveDrive *
    (0.35 + energy * 0.5) *
    lowEndPresence;

  const snareBeat = beatInBar === 1 || beatInBar === 3 ? 1.0 : 0.12;
  const snarePulse =
    Math.exp(-beatFrac * (7.2 + energy * 2.6)) * snareBeat * percussiveDrive * (0.28 + energy * 0.45);

  const offbeatFrac = (beatPhase * 2 + 0.5) % 1;
  const hihatShimmer = Math.exp(-offbeatFrac * 10.5) * percussiveDrive * energy * 0.18;

  const melodicVocalSwell =
    0.58 +
    0.19 * Math.sin(t * (0.95 + sA * 0.55) + sB * 4) +
    0.13 * Math.cos(beatPhase * Math.PI * 0.5 + sC * 3) +
    0.08 * Math.sin(beatPhase * Math.PI * (1.25 + valence * 0.5)) * (1 - instrumental * 0.4);

  const envelopeMod = Math.max(
    0.18,
    melodicVocalSwell * (0.62 + energy * 0.24) + kickPulse * 0.62 + snarePulse * 0.48 + hihatShimmer
  );

  const modDb = Math.max(-14, Math.min(5.5, 20 * Math.log10(envelopeMod)));
  const rmsMono = dbToLinear(baseRmsDbfs + sectionDb + modDb) * boundaryEnv;

  const stereoSpread = (0.06 + (1 - acoustic * 0.3) * 0.08) * stereoWidthScale;
  const pan =
    stereoSpread * Math.sin(t * (2.1 + sA * 1.1) + sB * 3) +
    stereoSpread * 0.55 * Math.cos(beatPhase * Math.PI * 0.75 + sC * 5);

  const rmsL = rmsMono * (1 + pan);
  const rmsR = rmsMono * (1 - pan);
  const transientCrest = 1.85 + (kickPulse + snarePulse) * 0.75 + (dynamicRangeDb / 18) * 0.45;
  const peakL = rmsL * transientCrest;
  const peakR = rmsR * transientCrest;

  return { rmsL, rmsR, peakL, peakR };
}
