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
  dynamicRangeDb?: number;
  genre?: string;
  previewUrl?: string;
  source: 'reccobeats' | 'deezer' | 'itunes';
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

function inferGenreDefaults(genreRaw: string) {
  const g = genreRaw.toLowerCase();
  if (/classical|opera|chamber|orchestra|piano|instrumental|new age|ambient|sleep/.test(g)) {
    return { tempo: 72, energy: 0.24, danceability: 0.22, acousticness: 0.88, instrumentalness: 0.85, speechiness: 0.04, valence: 0.38, dynamicRangeDb: 14 };
  }
  if (/jazz|blues|bossa|lounge|soul/.test(g)) {
    return { tempo: 92, energy: 0.38, danceability: 0.48, acousticness: 0.68, instrumentalness: 0.42, speechiness: 0.06, valence: 0.48, dynamicRangeDb: 11.5 };
  }
  if (/folk|singer|songwriter|acoustic|country/.test(g)) {
    return { tempo: 96, energy: 0.44, danceability: 0.48, acousticness: 0.72, instrumentalness: 0.12, speechiness: 0.05, valence: 0.5, dynamicRangeDb: 10 };
  }
  if (/spoken|podcast|audiobook|comedy|talk|news/.test(g)) {
    return { tempo: 96, energy: 0.32, danceability: 0.2, acousticness: 0.7, instrumentalness: 0.02, speechiness: 0.82, valence: 0.45, dynamicRangeDb: 11 };
  }
  if (/metal|hard rock|punk|grunge/.test(g)) {
    return { tempo: 134, energy: 0.88, danceability: 0.52, acousticness: 0.06, instrumentalness: 0.2, speechiness: 0.08, valence: 0.42, dynamicRangeDb: 6 };
  }
  if (/electronic|dance|house|techno|trance|edm|dubstep|drum & bass/.test(g)) {
    return { tempo: 126, energy: 0.82, danceability: 0.78, acousticness: 0.08, instrumentalness: 0.38, speechiness: 0.06, valence: 0.6, dynamicRangeDb: 6.5 };
  }
  if (/hip-hop|rap|r&b/.test(g)) {
    return { tempo: 98, energy: 0.68, danceability: 0.78, acousticness: 0.16, instrumentalness: 0.08, speechiness: 0.24, valence: 0.54, dynamicRangeDb: 7 };
  }
  if (/rock|alternative|indie/.test(g)) {
    return { tempo: 120, energy: 0.74, danceability: 0.56, acousticness: 0.18, instrumentalness: 0.18, speechiness: 0.06, valence: 0.52, dynamicRangeDb: 7.5 };
  }
  return { tempo: 112, energy: 0.66, danceability: 0.66, acousticness: 0.22, instrumentalness: 0.12, speechiness: 0.06, valence: 0.55, dynamicRangeDb: 7.5 };
}

function sanitizePreviewUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return undefined;
    const host = parsed.hostname.toLowerCase();
    if (host === 'audio-ssl.itunes.apple.com' || host === 'dzcdn.net' || host.endsWith('.dzcdn.net')) {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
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
    let rbPayload: TrackFeaturesPayload | null = null;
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
          rbPayload = {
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
        }
      }
    }

    if (artist || title) {
      const dzQuery = [artist ? `artist:"${artist}"` : '', title ? `track:"${title}"` : '']
        .filter(Boolean)
        .join(' ');
      const itunesTerm = [artist, title].filter(Boolean).join(' ');

      const [searchRes, itunesRes] = await Promise.all([
        rbPayload
          ? Promise.resolve(null)
          : fetch(`https://api.deezer.com/search?q=${encodeURIComponent(dzQuery)}&limit=1`, {
              signal: controller.signal,
              headers: { Accept: 'application/json' },
            }).catch(() => null),
        fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(itunesTerm)}&entity=song&limit=1`,
          {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          }
        ).catch(() => null),
      ]);

      let genre = '';
      let itunesPreviewUrl: string | undefined;
      if (itunesRes?.ok) {
        const itunesJson = (await itunesRes.json().catch(() => null)) as {
          results?: Array<{ primaryGenreName?: string; previewUrl?: string }>;
        } | null;
        genre = itunesJson?.results?.[0]?.primaryGenreName || '';
        itunesPreviewUrl = sanitizePreviewUrl(itunesJson?.results?.[0]?.previewUrl);
      }

      if (rbPayload) {
        return Response.json({
          ...rbPayload,
          genre: genre || undefined,
          previewUrl: itunesPreviewUrl,
        });
      }

      const genreDefaults = inferGenreDefaults(genre);
      let dzBpm = 0;
      let dzGain: number | null = null;
      let dzPreviewUrl: string | undefined;

      if (searchRes?.ok) {
        const searchJson = (await searchRes.json().catch(() => null)) as {
          data?: Array<{ id?: number; preview?: string }>;
        } | null;
        const hit = searchJson?.data?.[0];
        dzPreviewUrl = sanitizePreviewUrl(hit?.preview);
        const trackId = hit?.id;
        if (trackId) {
          const trackRes = await fetch(`https://api.deezer.com/track/${trackId}`, {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          }).catch(() => null);

          if (trackRes?.ok) {
            const dz = (await trackRes.json().catch(() => null)) as {
              bpm?: number;
              gain?: number;
              preview?: string;
            } | null;
            if (dz) {
              if (typeof dz.bpm === 'number' && Number.isFinite(dz.bpm) && dz.bpm > 30) {
                dzBpm = Math.max(45, Math.min(210, dz.bpm));
              }
              if (typeof dz.gain === 'number' && Number.isFinite(dz.gain)) {
                dzGain = Math.max(-32, Math.min(-2, dz.gain));
              }
              dzPreviewUrl = dzPreviewUrl || sanitizePreviewUrl(dz.preview);
            }
          }
        }
      }

      if (dzBpm > 0 || dzGain !== null || genre || itunesPreviewUrl || dzPreviewUrl) {
        const tempo = dzBpm > 0 ? dzBpm : genreDefaults.tempo;
        const loudnessDb =
          dzGain !== null
            ? dzGain
            : Math.max(-24, Math.min(-5, -18 + genreDefaults.energy * 12));
        const loudnessEnergy = clamp01((loudnessDb + 25) / 17, genreDefaults.energy);
        const energy = clamp01(genreDefaults.energy * 0.55 + loudnessEnergy * 0.45, genreDefaults.energy);
        const acousticness = clamp01(
          genre
            ? genreDefaults.acousticness * 0.7 + (1 - loudnessEnergy) * 0.3
            : 1 - loudnessEnergy * 0.82,
          genreDefaults.acousticness
        );

        const payload: TrackFeaturesPayload = {
          tempo,
          energy,
          danceability: genreDefaults.danceability,
          acousticness,
          instrumentalness: genreDefaults.instrumentalness,
          speechiness: genreDefaults.speechiness,
          valence: genreDefaults.valence,
          loudnessDb,
          dynamicRangeDb: genreDefaults.dynamicRangeDb,
          genre: genre || undefined,
          previewUrl: dzPreviewUrl || itunesPreviewUrl,
          source: dzGain !== null || dzBpm > 0 ? 'deezer' : 'itunes',
        };
        return Response.json(payload);
      }
    }

    if (rbPayload) {
      return Response.json(rbPayload);
    }

    return Response.json({ error: 'Track audio features unavailable' }, { status: 404 });
  } catch {
    return Response.json({ error: 'Track audio feature lookup failed' }, { status: 502 });
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', onAbort);
  }
}
