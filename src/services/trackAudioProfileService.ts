import type { Track, TrackAudioProfile } from '../types/media';
import { spotifyService } from './spotifyService';

const profileCache = new Map<string, TrackAudioProfile>();
const inflightRequests = new Map<string, Promise<TrackAudioProfile>>();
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

export async function fetchTrackAudioProfile(track: Track): Promise<TrackAudioProfile> {
  const { spotifyId, artist, title, cacheKey } = resolveEffectiveIdentity(track);
  const cached = profileCache.get(cacheKey);
  if (cached) return cached;

  const existing = inflightRequests.get(cacheKey);
  if (existing) return existing;

  const promise = (async (): Promise<TrackAudioProfile> => {
    let baseProfile: TrackAudioProfile | null = null;

    try {
      // 1. Direct CORS-enabled ReccoBeats lookup by Spotify track ID
      if (spotifyId) {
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
          // Fall through to /api/track-features
        } finally {
          window.clearTimeout(timer);
        }
      }

      // 2. Fallback to /api/track-features (Deezer real gain + BPM fused with iTunes genre dynamics)
      if (!baseProfile && (spotifyId || artist || title)) {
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
          return merged;
        } else {
          // Avoid repeating restricted Spotify Audio Analysis calls on every song
          spotifyAnalysisRestricted = true;
        }
      }
    } catch {
      // Fall back cleanly
    }

    const resolved = baseProfile ?? buildHeuristicAudioProfile(track);
    profileCache.set(cacheKey, resolved);
    return resolved;
  })();

  inflightRequests.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inflightRequests.delete(cacheKey);
  }
}
