import type { Track, TrackAudioProfile } from '../types/media';

const profileCache = new Map<string, TrackAudioProfile>();
const inflightRequests = new Map<string, Promise<TrackAudioProfile>>();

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

export function buildHeuristicAudioProfile(track: Track): TrackAudioProfile {
  const s1 = hashSeed(`${track.title}:${track.artist}`);
  const s2 = hashSeed(`${track.album}:${track.duration}`);
  const tempo = Math.round(74 + s1 * 76); // 74 - 150 BPM varied per track
  const energy = 0.42 + s2 * 0.44;
  return {
    tempo,
    energy,
    danceability: 0.4 + ((s1 + s2) * 0.25),
    acousticness: Math.max(0.05, 0.72 - energy * 0.65),
    instrumentalness: 0.12,
    speechiness: 0.06,
    valence: 0.35 + s2 * 0.45,
    loudnessDb: -11 + energy * 6,
    source: 'heuristic',
  };
}

export async function fetchTrackAudioProfile(track: Track): Promise<TrackAudioProfile> {
  const cacheKey = track.spotifyId || `${track.artist}::${track.title}`;
  const cached = profileCache.get(cacheKey);
  if (cached) return cached;

  const existing = inflightRequests.get(cacheKey);
  if (existing) return existing;

  const promise = (async (): Promise<TrackAudioProfile> => {
    try {
      // 1. Direct CORS-enabled ReccoBeats lookup by Spotify track ID (zero latency)
      if (track.spotifyId) {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 4500);
        try {
          const rbRes = await fetch(
            `https://api.reccobeats.com/v1/audio-features?ids=${encodeURIComponent(track.spotifyId)}`,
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
              const resolved: TrackAudioProfile = {
                tempo: Math.max(45, Math.min(210, item.tempo)),
                energy: clamp01(item.energy, 0.68),
                danceability: clamp01(item.danceability, 0.6),
                acousticness: clamp01(item.acousticness, 0.2),
                instrumentalness: clamp01(item.instrumentalness, 0.1),
                speechiness: clamp01(item.speechiness, 0.06),
                valence: clamp01(item.valence, 0.5),
                loudnessDb:
                  typeof item.loudness === 'number' && Number.isFinite(item.loudness)
                    ? Math.max(-35, Math.min(0, item.loudness))
                    : -7,
                source: 'reccobeats',
              };
              profileCache.set(cacheKey, resolved);
              return resolved;
            }
          }
        } catch {
          // Fall through to /api/track-features
        } finally {
          window.clearTimeout(timer);
        }
      }

      // 2. Fallback to /api/track-features (Deezer BPM + Gain on Express / Vercel Edge)
      const params = new URLSearchParams();
      if (track.spotifyId) params.set('spotifyId', track.spotifyId);
      if (track.artist) params.set('artist', track.artist);
      if (track.title) params.set('title', track.title);

      const apiRes = await fetch(`/api/track-features?${params.toString()}`, {
        headers: { Accept: 'application/json' },
      }).catch(() => null);

      const ct = (apiRes?.headers.get('content-type') || '').toLowerCase();
      if (apiRes?.ok && ct.includes('application/json')) {
        const data = (await apiRes.json().catch(() => null)) as Partial<TrackAudioProfile> | null;
        if (data && typeof data.tempo === 'number' && data.tempo > 20) {
          const resolved: TrackAudioProfile = {
            tempo: Math.max(45, Math.min(210, data.tempo)),
            energy: clamp01(data.energy, 0.65),
            danceability: clamp01(data.danceability, 0.6),
            acousticness: clamp01(data.acousticness, 0.25),
            instrumentalness: clamp01(data.instrumentalness, 0.15),
            speechiness: clamp01(data.speechiness, 0.06),
            valence: clamp01(data.valence, 0.5),
            loudnessDb:
              typeof data.loudnessDb === 'number' && Number.isFinite(data.loudnessDb)
                ? data.loudnessDb
                : -7.5,
            source: data.source === 'reccobeats' || data.source === 'deezer' ? data.source : 'deezer',
          };
          profileCache.set(cacheKey, resolved);
          return resolved;
        }
      }
    } catch {
      // Fall back to deterministic per-track heuristic
    }

    const fallback = buildHeuristicAudioProfile(track);
    profileCache.set(cacheKey, fallback);
    return fallback;
  })();

  inflightRequests.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inflightRequests.delete(cacheKey);
  }
}
