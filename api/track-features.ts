export const config = {
  runtime: 'edge',
};

const SPOTIFY_ID_RE = /^[a-zA-Z0-9]{1,64}$/;

interface TrackFeaturesPayload {
  tempo: number;
  energy: number;
  danceability: number;
  acousticness: number;
  instrumentalness: number;
  speechiness: number;
  valence: number;
  loudnessDb: number;
  source: 'reccobeats' | 'deezer';
}

function clamp01(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(1, val));
}

function cleanQueryText(input: string): string {
  return input
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?:[^)]*(?:remaster|deluxe|edition|feat|ft\.|version|live|mono|stereo)[^)]*)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export default async function handler(request: Request): Promise<Response> {
  const reqUrl = new URL(request.url);
  const spotifyId = (reqUrl.searchParams.get('spotifyId') || '').trim();
  const artist = cleanQueryText(reqUrl.searchParams.get('artist') || '');
  const title = cleanQueryText(reqUrl.searchParams.get('title') || '');

  if (!spotifyId && !artist && !title) {
    return Response.json({ error: 'Missing spotifyId, artist, or title' }, { status: 400 });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  const onAbort = () => controller.abort();
  request.signal.addEventListener('abort', onAbort, { once: true });

  try {
    if (spotifyId && SPOTIFY_ID_RE.test(spotifyId)) {
      const rbRes = await fetch(
        `https://api.reccobeats.com/v1/audio-features?ids=${encodeURIComponent(spotifyId)}`,
        {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        }
      ).catch(() => null);

      if (rbRes?.ok) {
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
          const payload: TrackFeaturesPayload = {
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
          return Response.json(payload);
        }
      }
    }

    if (artist || title) {
      const queryParts: string[] = [];
      if (artist) queryParts.push(`artist:"${artist}"`);
      if (title) queryParts.push(`track:"${title}"`);
      const q = queryParts.join(' ');
      const searchRes = await fetch(
        `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=1`,
        {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        }
      ).catch(() => null);

      if (searchRes?.ok) {
        const searchJson = (await searchRes.json().catch(() => null)) as {
          data?: Array<{ id?: number }>;
        } | null;
        const trackId = searchJson?.data?.[0]?.id;
        if (trackId) {
          const trackRes = await fetch(`https://api.deezer.com/track/${trackId}`, {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          }).catch(() => null);

          if (trackRes?.ok) {
            const dz = (await trackRes.json().catch(() => null)) as {
              bpm?: number;
              gain?: number;
            } | null;
            if (dz && (typeof dz.bpm === 'number' || typeof dz.gain === 'number')) {
              const tempo =
                typeof dz.bpm === 'number' && dz.bpm > 30
                  ? Math.max(45, Math.min(210, dz.bpm))
                  : 112;
              const loudnessDb =
                typeof dz.gain === 'number' && Number.isFinite(dz.gain)
                  ? Math.max(-24, Math.min(0, dz.gain))
                  : -7.5;
              const energy = clamp01((loudnessDb + 18) / 14 + (tempo - 85) / 180, 0.65);
              const payload: TrackFeaturesPayload = {
                tempo,
                energy,
                danceability: clamp01(0.45 + (tempo >= 95 && tempo <= 135 ? 0.28 : 0.12), 0.6),
                acousticness: clamp01(1 - energy * 0.85, 0.25),
                instrumentalness: 0.15,
                speechiness: 0.06,
                valence: 0.5,
                loudnessDb,
                source: 'deezer',
              };
              return Response.json(payload);
            }
          }
        }
      }
    }

    return Response.json({ error: 'Track audio features unavailable' }, { status: 404 });
  } catch {
    return Response.json({ error: 'Track audio feature lookup failed' }, { status: 502 });
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', onAbort);
  }
}
