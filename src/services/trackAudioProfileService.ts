import type { Track, TrackAudioProfile, TrackSpectralProfile } from '../types/media';
import { spotifyService } from './spotifyService';

const profileCache = new Map<string, TrackAudioProfile>();
const inflightRequests = new Map<string, Promise<TrackAudioProfile>>();
const spectralInflight = new Set<string>();
let spotifyAnalysisRestricted = false;

function clamp01(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(1, val));
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function resolveSpotifyId(track: Track): string {
  if (track.spotifyId && /^[a-zA-Z0-9]{1,64}$/.test(track.spotifyId)) {
    return track.spotifyId;
  }
  if (track.spotifyUri && track.spotifyUri.startsWith('spotify:track:')) {
    const id = track.spotifyUri.split(':')[2] || '';
    if (/^[a-zA-Z0-9]{1,64}$/.test(id)) return id;
  }
  return '';
}

function resolveEffectiveIdentity(track: Track): {
  spotifyId: string;
  artist: string;
  title: string;
  cacheKey: string;
} {
  const spotifyId = resolveSpotifyId(track);
  const title = (track.isLiveRadio ? track.liveTrackTitle || track.title : track.title) || '';
  const artist = (track.isLiveRadio ? track.liveTrackArtist || track.artist : track.artist) || '';
  const cacheKey = spotifyId
    ? `sp:${spotifyId}`
    : `${artist.toLowerCase().trim()}::${title.toLowerCase().trim()}`;
  return { spotifyId, artist, title, cacheKey };
}

export function getTrackAudioProfileKey(track: Track): string {
  return resolveEffectiveIdentity(track).cacheKey;
}

export function buildHeuristicAudioProfile(track: Track): TrackAudioProfile {
  const { artist, title, cacheKey } = resolveEffectiveIdentity(track);
  const s1 = hashSeed(`${title}:${artist}`);
  const s2 = hashSeed(`${track.album}:${track.duration}`);
  const tags = (track.radioStation?.tags || []).join(' ').toLowerCase();
  const isAcousticTag = /classical|jazz|piano|ambient|chill|acoustic|lounge|baroque/.test(tags);
  const isTalkTag = /news|talk|sport|bbc radio 4|spoken/.test(tags);

  if (isTalkTag) {
    return {
      tempo: 96,
      energy: 0.34,
      danceability: 0.2,
      acousticness: 0.72,
      instrumentalness: 0.04,
      speechiness: 0.82,
      valence: 0.45,
      loudnessDb: -15.5,
      dynamicRangeDb: 11,
      genre: 'Spoken Word',
      trackKey: cacheKey,
      source: 'heuristic',
    };
  }

  if (isAcousticTag) {
    return {
      tempo: Math.round(68 + s1 * 34),
      energy: 0.25 + s2 * 0.22,
      danceability: 0.26 + s1 * 0.2,
      acousticness: 0.76 + s2 * 0.18,
      instrumentalness: 0.6,
      speechiness: 0.05,
      valence: 0.36 + s2 * 0.3,
      loudnessDb: -18.5 + s2 * 4.5,
      dynamicRangeDb: 13,
      genre: /jazz/.test(tags) ? 'Jazz' : 'Classical',
      trackKey: cacheKey,
      source: 'heuristic',
    };
  }

  const tempo = Math.round(78 + s1 * 68);
  const energy = 0.42 + s2 * 0.42;
  return {
    tempo,
    energy,
    danceability: 0.42 + (s1 + s2) * 0.24,
    acousticness: Math.max(0.06, 0.7 - energy * 0.62),
    instrumentalness: 0.14,
    speechiness: 0.06,
    valence: 0.35 + s2 * 0.45,
    loudnessDb: -13.5 + energy * 6,
    dynamicRangeDb: 8.5,
    trackKey: cacheKey,
    source: 'heuristic',
  };
}

/**
 * Computes magnitude at a target frequency over a short Hann-windowed slice using Goertzel.
 */
function goertzelEnergy(
  samples: Float32Array,
  startIdx: number,
  windowLen: number,
  sampleRate: number,
  targetHz: number
): number {
  const k = Math.max(1, Math.round((windowLen * targetHz) / sampleRate));
  const omega = (2 * Math.PI * k) / windowLen;
  const coeff = 2 * Math.cos(omega);
  let q0 = 0;
  let q1 = 0;
  let q2 = 0;
  const invLenMinus1 = 1 / Math.max(1, windowLen - 1);

  for (let n = 0; n < windowLen; n++) {
    const win = 0.5 * (1 - Math.cos(2 * Math.PI * n * invLenMinus1));
    const x = samples[startIdx + n] * win;
    q0 = coeff * q1 - q2 + x;
    q2 = q1;
    q1 = q0;
  }
  const magSq = Math.max(0, q1 * q1 + q2 * q2 - q1 * q2 * coeff);
  return Math.sqrt(magSq) / (windowLen * 0.25);
}

/**
 * Decodes an official 30s audio preview silently in OfflineAudioContext (zero user prompt,
 * zero audio output) and extracts real 5-band spectral weighting, stereo width, and crest factor.
 */
async function analyzePreviewSpectralFingerprint(
  previewUrl: string
): Promise<{ spectralProfile: TrackSpectralProfile; measuredRmsDb?: number } | null> {
  if (typeof window === 'undefined') return null;
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  if (!OfflineCtx) return null;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(`/api/track-preview?url=${encodeURIComponent(previewUrl)}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    if (!arrayBuf || arrayBuf.byteLength < 4096) return null;

    const decodeCtx = new OfflineCtx(1, 1, 44100);
    const decoded = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
    const sr = decoded.sampleRate || 44100;
    const totalSamples = decoded.length;
    if (totalSamples < 4096) return null;

    const chL = decoded.getChannelData(0);
    const chR = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : chL;

    // Sample 18 evenly distributed 1024-sample windows across the central body of the preview
    const winLen = 1024;
    const sliceCount = 18;
    const margin = Math.floor(totalSamples * 0.08);
    const usable = Math.max(winLen, totalSamples - margin * 2 - winLen);

    const monoSlice = new Float32Array(winLen);
    const freqs = [58, 130, 420, 1650, 6400];
    const bandTotals = [0, 0, 0, 0, 0];

    let sumSqAll = 0;
    let sampleCountAll = 0;
    let peakAll = 0;
    let sideSqSum = 0;
    let midSqSum = 0;
    const sliceRmsDb: number[] = [];

    for (let s = 0; s < sliceCount; s++) {
      const start = Math.min(
        totalSamples - winLen,
        margin + Math.floor((usable * s) / Math.max(1, sliceCount - 1))
      );
      let sliceSq = 0;
      for (let n = 0; n < winLen; n++) {
        const l = chL[start + n];
        const r = chR[start + n];
        const m = 0.5 * (l + r);
        const side = 0.5 * (l - r);
        monoSlice[n] = m;
        const sq = 0.5 * (l * l + r * r);
        sliceSq += sq;
        sumSqAll += sq;
        midSqSum += m * m;
        sideSqSum += side * side;
        const ap = Math.max(Math.abs(l), Math.abs(r));
        if (ap > peakAll) peakAll = ap;
      }
      sampleCountAll += winLen;
      const rms = Math.sqrt(sliceSq / winLen);
      if (rms > 1e-5) {
        sliceRmsDb.push(20 * Math.log10(rms));
      }

      for (let b = 0; b < freqs.length; b++) {
        bandTotals[b] += goertzelEnergy(monoSlice, 0, winLen, sr, freqs[b]);
      }
    }

    // Perceptual pink-spectrum compensation so natural -3dB/oct slope reads around 1.0 balanced
    const compensations = [0.72, 0.85, 1.05, 1.45, 2.25];
    const compensated = bandTotals.map((val, idx) => Math.max(1e-5, (val / sliceCount) * compensations[idx]));
    const meanBand = compensated.reduce((acc, v) => acc + v, 0) / compensated.length;
    const normalized = compensated.map((v) =>
      Math.max(0.38, Math.min(1.85, v / Math.max(1e-5, meanBand)))
    ) as [number, number, number, number, number];

    const overallRms = Math.sqrt(sumSqAll / Math.max(1, sampleCountAll));
    const measuredRmsDb =
      overallRms > 1e-5 ? Math.max(-34, Math.min(-4, 20 * Math.log10(overallRms))) : undefined;
    const peakDb = peakAll > 1e-5 ? 20 * Math.log10(peakAll) : -3;
    const crestDb =
      measuredRmsDb !== undefined
        ? Math.max(4, Math.min(20, peakDb - measuredRmsDb))
        : undefined;

    // Estimate stereo width from side-to-mid ratio
    const sideRatio = Math.sqrt(sideSqSum / Math.max(1e-7, midSqSum));
    const stereoWidth = Math.max(0.12, Math.min(1, sideRatio * 1.65));

    return {
      spectralProfile: {
        bands: normalized,
        stereoWidth,
        crestDb,
      },
      measuredRmsDb,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchTrackAudioProfile(
  track: Track,
  onEnriched?: (enrichedProfile: TrackAudioProfile) => void
): Promise<TrackAudioProfile> {
  const { spotifyId, artist, title, cacheKey } = resolveEffectiveIdentity(track);
  const cached = profileCache.get(cacheKey);
  if (cached) {
    if (
      cached.previewUrl &&
      !cached.spectralProfile &&
      !spectralInflight.has(cacheKey) &&
      onEnriched
    ) {
      spectralInflight.add(cacheKey);
      void analyzePreviewSpectralFingerprint(cached.previewUrl)
        .then((result) => {
          if (!result) return;
          const upgraded: TrackAudioProfile = {
            ...cached,
            spectralProfile: result.spectralProfile,
            dynamicRangeDb: result.spectralProfile.crestDb ?? cached.dynamicRangeDb,
            source: cached.source === 'spotify-analysis' ? 'spotify-analysis' : 'preview-analyzed',
          };
          profileCache.set(cacheKey, upgraded);
          onEnriched(upgraded);
        })
        .finally(() => {
          spectralInflight.delete(cacheKey);
        });
    }
    return cached;
  }

  const existing = inflightRequests.get(cacheKey);
  if (existing) return existing;

  const promise = (async (): Promise<TrackAudioProfile> => {
    let baseProfile: TrackAudioProfile | null = null;

    try {
      // 1. Try unified /api/track-features first when we have track metadata (gets ReccoBeats + iTunes genre + previewUrl in one call)
      if (spotifyId || artist || title) {
        const params = new URLSearchParams();
        if (spotifyId) params.set('spotifyId', spotifyId);
        if (artist) params.set('artist', artist);
        if (title) params.set('title', title);

        const apiRes = await fetch(`/api/track-features?${params.toString()}`, {
          headers: { Accept: 'application/json' },
        }).catch(() => null);

        const ct = (apiRes?.headers.get('content-type') || '').toLowerCase();
        if (apiRes?.ok && ct.includes('application/json')) {
          const data = (await apiRes.json().catch(() => null)) as Partial<TrackAudioProfile> | null;
          if (data && typeof data.tempo === 'number' && data.tempo > 20) {
            baseProfile = {
              tempo: Math.max(45, Math.min(210, data.tempo)),
              energy: clamp01(data.energy, 0.62),
              danceability: clamp01(data.danceability, 0.58),
              acousticness: clamp01(data.acousticness, 0.25),
              instrumentalness: clamp01(data.instrumentalness, 0.15),
              speechiness: clamp01(data.speechiness, 0.06),
              valence: clamp01(data.valence, 0.5),
              loudnessDb:
                typeof data.loudnessDb === 'number' && Number.isFinite(data.loudnessDb)
                  ? data.loudnessDb
                  : -10.5,
              dynamicRangeDb:
                typeof data.dynamicRangeDb === 'number' && Number.isFinite(data.dynamicRangeDb)
                  ? data.dynamicRangeDb
                  : undefined,
              genre: typeof data.genre === 'string' ? data.genre : undefined,
              previewUrl: typeof data.previewUrl === 'string' ? data.previewUrl : undefined,
              trackKey: cacheKey,
              source:
                data.source === 'reccobeats' ||
                data.source === 'deezer' ||
                data.source === 'itunes'
                  ? data.source
                  : 'deezer',
            };
          }
        }
      }

      // 2. Fallback direct ReccoBeats CORS call if /api/track-features missed
      if (!baseProfile && spotifyId) {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 3800);
        try {
          const rbRes = await fetch(
            `https://api.reccobeats.com/v1/audio-features?ids=${encodeURIComponent(spotifyId)}`,
            {
              signal: controller.signal,
              headers: { Accept: 'application/json' },
            }
          );
          if (rbRes.ok) {
            const rbJson = (await rbRes.json().catch(() => null)) as {
              content?: Array<{
                tempo?: number;
                energy?: number;
                danceability?: number;
                acousticness?: number;
                instrumentalness?: number;
                speechiness?: number;
                valence?: number;
                loudness?: number;
              }>;
            } | null;
            const item = rbJson?.content?.[0];
            if (item && typeof item.tempo === 'number' && item.tempo > 20) {
              baseProfile = {
                tempo: Math.max(45, Math.min(210, item.tempo)),
                energy: clamp01(item.energy, 0.65),
                danceability: clamp01(item.danceability, 0.6),
                acousticness: clamp01(item.acousticness, 0.22),
                instrumentalness: clamp01(item.instrumentalness, 0.12),
                speechiness: clamp01(item.speechiness, 0.06),
                valence: clamp01(item.valence, 0.5),
                loudnessDb:
                  typeof item.loudness === 'number' && Number.isFinite(item.loudness)
                    ? Math.max(-35, Math.min(-2, item.loudness))
                    : -9,
                trackKey: cacheKey,
                source: 'reccobeats',
              };
            }
          }
        } catch {
          // Fall through cleanly
        } finally {
          window.clearTimeout(timer);
        }
      }

      // 3. Optional exact segment loudness timeline from Spotify Audio Analysis (if account/app allows)
      if (spotifyId && track.source === 'spotify' && !spotifyAnalysisRestricted) {
        const analysis = await spotifyService.getTrackAudioAnalysis(spotifyId);
        if (analysis && analysis.timeline.length >= 4) {
          const merged: TrackAudioProfile = {
            ...(baseProfile ?? buildHeuristicAudioProfile(track)),
            tempo:
              typeof analysis.tempo === 'number' && analysis.tempo > 25
                ? Math.max(45, Math.min(210, analysis.tempo))
                : (baseProfile?.tempo ?? 112),
            loudnessDb:
              typeof analysis.loudnessDb === 'number' && Number.isFinite(analysis.loudnessDb)
                ? Math.max(-35, Math.min(-2, analysis.loudnessDb))
                : (baseProfile?.loudnessDb ?? -10),
            timeline: analysis.timeline,
            trackKey: cacheKey,
            source: 'spotify-analysis',
          };
          profileCache.set(cacheKey, merged);
          if (merged.previewUrl && onEnriched && !spectralInflight.has(cacheKey)) {
            spectralInflight.add(cacheKey);
            void analyzePreviewSpectralFingerprint(merged.previewUrl)
              .then((res) => {
                if (!res) return;
                const upgraded = {
                  ...merged,
                  spectralProfile: res.spectralProfile,
                };
                profileCache.set(cacheKey, upgraded);
                onEnriched(upgraded);
              })
              .finally(() => {
                spectralInflight.delete(cacheKey);
              });
          }
          return merged;
        } else {
          spotifyAnalysisRestricted = true;
        }
      }
    } catch {
      // Fall back cleanly
    }

    const resolved = baseProfile ?? buildHeuristicAudioProfile(track);
    profileCache.set(cacheKey, resolved);

    // 4. Asynchronous built-in preview sonic fingerprinting (real bass/mid/treble balance, stereo width & crest factor)
    if (resolved.previewUrl && !resolved.spectralProfile && !spectralInflight.has(cacheKey)) {
      spectralInflight.add(cacheKey);
      void analyzePreviewSpectralFingerprint(resolved.previewUrl)
        .then((result) => {
          if (!result) return;
          const currentCached = profileCache.get(cacheKey) ?? resolved;
          const upgraded: TrackAudioProfile = {
            ...currentCached,
            spectralProfile: result.spectralProfile,
            dynamicRangeDb: result.spectralProfile.crestDb ?? currentCached.dynamicRangeDb,
            source:
              currentCached.source === 'spotify-analysis'
                ? 'spotify-analysis'
                : 'preview-analyzed',
          };
          profileCache.set(cacheKey, upgraded);
          onEnriched?.(upgraded);
        })
        .finally(() => {
          spectralInflight.delete(cacheKey);
        });
    }

    return resolved;
  })();

  inflightRequests.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inflightRequests.delete(cacheKey);
  }
}
