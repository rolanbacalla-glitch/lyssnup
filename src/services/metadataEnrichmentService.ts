export interface BbcLiveSegment {
  artist: string;
  title: string;
  imageUrl?: string;
}

export interface EnrichedMetadata {
  coverUrl?: string;
  lrcLyrics?: string;
}

interface BbcApiResponse {
  data?: Array<{
    titles?: {
      primary?: string;
      secondary?: string;
    };
    image_url?: string;
  }>;
}

export async function fetchBbcLatestSegment(
  serviceId: string
): Promise<BbcLiveSegment | null> {
  try {
    const res = await fetch(
      `https://rms.api.bbc.co.uk/v2/services/${encodeURIComponent(serviceId)}/segments/latest`,
      { headers: { Accept: 'application/json' } }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as BbcApiResponse;
    const item = json.data?.[0];
    if (!item?.titles?.primary) return null;

    const artist = item.titles.primary.trim();
    const title = (item.titles.secondary || 'On Air').trim();
    const imageUrl = item.image_url
      ? item.image_url.replace('{recipe}', '512x512')
      : undefined;

    return { artist, title, imageUrl };
  } catch {
    return null;
  }
}

interface MusicBrainzResponse {
  recordings?: Array<{
    releases?: Array<{
      id?: string;
    }>;
  }>;
}

interface ITunesResponse {
  results?: Array<{
    artworkUrl100?: string;
  }>;
}

interface LrcLibResponse {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

export async function lookupCoverArtwork(
  artist: string,
  title: string
): Promise<string | undefined> {
  if (!artist || !title) return undefined;

  // 1. Try MusicBrainz + Cover Art Archive
  try {
    const query = `artist:"${artist}" AND recording:"${title}"`;
    const mbRes = await fetch(
      `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(query)}&fmt=json`,
      { headers: { Accept: 'application/json' } }
    );
    if (mbRes.ok) {
      const mbJson = (await mbRes.json()) as MusicBrainzResponse;
      const mbid = mbJson.recordings?.[0]?.releases?.[0]?.id;
      if (mbid) {
        const caaUrl = `https://coverartarchive.org/release/${encodeURIComponent(mbid)}/front-500`;
        const caaCheck = await fetch(caaUrl, { method: 'HEAD' });
        if (caaCheck.ok) {
          return caaUrl;
        }
      }
    }
  } catch {
    // Fall through to UK iTunes Search API
  }

  // 2. Fallback to UK iTunes Search API
  try {
    const term = `${artist} ${title}`;
    const itRes = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        term
      )}&country=GB&entity=song&limit=1`
    );
    if (itRes.ok) {
      const itJson = (await itRes.json()) as ITunesResponse;
      const rawArt = itJson.results?.[0]?.artworkUrl100;
      if (rawArt) {
        return rawArt.replace('100x100bb', '600x600bb');
      }
    }
  } catch {
    // No artwork found
  }

  return undefined;
}

export async function lookupSyncedLyrics(
  artist: string,
  title: string
): Promise<string | undefined> {
  if (!artist || !title) return undefined;
  try {
    const res = await fetch(
      `https://lrclib.net/api/get?artist_name=${encodeURIComponent(
        artist
      )}&track_name=${encodeURIComponent(title)}`,
      { headers: { Accept: 'application/json' } }
    );
    if (!res.ok) return undefined;
    const json = (await res.json()) as LrcLibResponse;
    if (json.syncedLyrics && json.syncedLyrics.trim()) {
      return json.syncedLyrics;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export async function enrichTrackMetadata(
  artist: string,
  title: string,
  needsArtwork: boolean
): Promise<EnrichedMetadata> {
  const [coverUrl, lrcLyrics] = await Promise.all([
    needsArtwork ? lookupCoverArtwork(artist, title) : Promise.resolve(undefined),
    lookupSyncedLyrics(artist, title),
  ]);

  return { coverUrl, lrcLyrics };
}
