import {
  searchRadioStations,
  type RadioStationWithQualities,
} from './radioBrowserService';
import type { RadioStation, Track } from '../types/media';

export interface ContextualArtistInfo {
  summary: string;
  wikipediaUrl?: string;
  releaseAlbum?: string;
  releaseYear?: string;
  genre?: string;
}

const GENERIC_TAGS = new Set([
  'uk',
  'us',
  'national',
  'public radio',
  'variety',
  'radio',
  'music',
  'live',
  'hits',
  'top 40',
  'fm',
]);

export function pickPrimaryRadioTag(station?: RadioStation): string {
  if (!station || !station.tags.length) return '';
  const specific = station.tags.find((t) => {
    const clean = t.trim().toLowerCase();
    return clean.length >= 2 && !GENERIC_TAGS.has(clean);
  });
  return specific ?? station.tags[0];
}

export async function fetchSimilarRadioStations(
  station: RadioStation,
  limit = 6
): Promise<{ stations: RadioStationWithQualities[]; primaryTag: string }> {
  const primaryTag = pickPrimaryRadioTag(station);

  const byTag = await searchRadioStations({
    countryCode: station.countrycode || 'GB',
    tag: primaryTag || undefined,
    sortBy: 'clickcount',
    limit: 24,
    offset: 0,
  });

  let filtered = byTag.stations.filter(
    (s) =>
      s.stationuuid !== station.stationuuid &&
      s.name.toLowerCase() !== station.name.toLowerCase()
  );

  // If regional tag results are sparse, widen to global stations in the same genre
  if (filtered.length < 3 && primaryTag) {
    const globalByTag = await searchRadioStations({
      countryCode: 'ALL',
      tag: primaryTag,
      sortBy: 'clickcount',
      limit: 24,
      offset: 0,
    });
    const seen = new Set(filtered.map((s) => s.name.toLowerCase()));
    seen.add(station.name.toLowerCase());
    for (const candidate of globalByTag.stations) {
      if (!seen.has(candidate.name.toLowerCase())) {
        filtered.push(candidate);
        seen.add(candidate.name.toLowerCase());
      }
    }
  }

  return {
    stations: filtered.slice(0, limit),
    primaryTag,
  };
}

export async function fetchArtistAndTrackContext(
  track: Track
): Promise<ContextualArtistInfo | null> {
  const rawArtist = track.liveTrackArtist || track.artist;
  const rawTitle = track.liveTrackTitle || track.title;
  const cleanArtist = rawArtist.split('·')[0].trim();

  if (!cleanArtist || cleanArtist === 'Local Audio File') {
    return null;
  }

  const result: ContextualArtistInfo = {
    summary: '',
  };

  // 1. iTunes Search API for release year, album, and primary genre
  try {
    const term = encodeURIComponent(`${cleanArtist} ${rawTitle}`.trim());
    const itunesRes = await fetch(
      `https://itunes.apple.com/search?term=${term}&country=GB&entity=song&limit=1`
    );
    if (itunesRes.ok) {
      const data = (await itunesRes.json()) as {
        results?: Array<{
          collectionName?: string;
          primaryGenreName?: string;
          releaseDate?: string;
        }>;
      };
      const hit = data.results?.[0];
      if (hit) {
        if (hit.collectionName) result.releaseAlbum = hit.collectionName;
        if (hit.primaryGenreName) result.genre = hit.primaryGenreName;
        if (hit.releaseDate) {
          const yr = hit.releaseDate.slice(0, 4);
          if (/^\d{4}$/.test(yr)) result.releaseYear = yr;
        }
      }
    }
  } catch {
    // Non-fatal
  }

  // 2. Wikipedia REST v1 summary for artist / band background
  try {
    const slug = encodeURIComponent(cleanArtist.replace(/\s+/g, '_'));
    const wikiRes = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`,
      { headers: { Accept: 'application/json' } }
    );
    if (wikiRes.ok) {
      const wiki = (await wikiRes.json()) as {
        type?: string;
        extract?: string;
        content_urls?: { desktop?: { page?: string } };
      };
      if (wiki.type !== 'disambiguation' && wiki.extract) {
        result.summary = wiki.extract;
        result.wikipediaUrl = wiki.content_urls?.desktop?.page;
      }
    }
  } catch {
    // Non-fatal
  }

  if (!result.summary && !result.releaseAlbum && !result.genre) {
    return null;
  }

  return result;
}
