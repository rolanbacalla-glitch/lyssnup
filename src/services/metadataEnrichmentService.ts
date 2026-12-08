import { hasSubstantiveLyrics, parseLRC } from '../utils/lrcParser';

export const MIN_ACCEPTABLE_ARTWORK_PX = 500;
export const TARGET_HD_ARTWORK_PX = 1000;

export interface BbcLiveSegment {
  artist: string;
  title: string;
  imageUrl?: string;
}

export interface EnrichedMetadata {
  coverUrl?: string;
  coverResolution?: string;
  coverSource?: string;
  wasUpgradedFromLowRes?: boolean;
  lrcLyrics?: string;
}

export interface ArtworkResolutionResult {
  coverUrl: string;
  width: number;
  height: number;
  resolutionLabel: string;
  meetsCriteria: boolean;
  wasUpgraded: boolean;
  source: string;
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

const highResArtworkCache = new Map<
  string,
  { coverUrl: string; resolution: string; width: number; height: number; source: string } | null
>();

function cleanSearchToken(input: string): string {
  return (input || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\((?:[^)]*(?:remaster|deluxe|edition|flac|mp3|disc|cd\s*\d+|limited|anniversary|bonus|version)[^)]*)\)/gi,
      ' '
    )
    .replace(/\b(?:cd|disc|disk)\s*\d+\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function probeImageResolution(
  url: string
): Promise<{ width: number; height: number; meetsCriteria: boolean }> {
  if (!url || typeof Image === 'undefined') {
    return Promise.resolve({ width: 0, height: 0, meetsCriteria: false });
  }

  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;

    const finish = (width: number, height: number) => {
      if (settled) return;
      settled = true;
      resolve({
        width,
        height,
        meetsCriteria:
          width >= MIN_ACCEPTABLE_ARTWORK_PX && height >= MIN_ACCEPTABLE_ARTWORK_PX,
      });
    };

    const timer = window.setTimeout(() => finish(0, 0), 4000);

    img.onload = () => {
      window.clearTimeout(timer);
      finish(img.naturalWidth || img.width || 0, img.naturalHeight || img.height || 0);
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(0, 0);
    };

    img.src = url;
  });
}

export interface LiveRadioMetadataPayload {
  kind: 'track' | 'show' | 'station';
  title?: string;
  artist?: string;
  showName?: string;
  presenter?: string;
  rawStreamTitle?: string;
  icyName?: string;
  icyGenre?: string;
  icyBitrate?: number;
  icyDescription?: string;
  source: 'icy-stream' | 'icy-probe' | 'hls-daterange' | 'hls-id3' | 'bbc-rms';
  updatedAt: string;
}

export function formatRadioMetadataSourceLabel(source?: string): string {
  switch (source) {
    case 'icy-stream':
    case 'icy-probe':
      return 'ICY Stream';
    case 'hls-daterange':
      return 'HLS Schedule';
    case 'hls-id3':
      return 'HLS ID3';
    case 'bbc-rms':
      return 'BBC Live Feed';
    default:
      return source || 'Radio Stream';
  }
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
      ? item.image_url.replace('{recipe}', '1024x1024')
      : undefined;

    return { artist, title, imageUrl };
  } catch {
    return null;
  }
}

export async function fetchLiveRadioMetadata(options: {
  streamUrl?: string;
  stationName?: string;
  bbcServiceId?: string;
  forceProbe?: boolean;
}): Promise<LiveRadioMetadataPayload | null> {
  const { streamUrl, stationName, bbcServiceId, forceProbe } = options;
  if (!streamUrl && !bbcServiceId) return null;

  try {
    const params = new URLSearchParams();
    if (streamUrl) params.set('url', streamUrl);
    if (stationName) params.set('name', stationName);
    if (bbcServiceId) params.set('bbcServiceId', bbcServiceId);
    if (forceProbe) params.set('force', '1');

    const res = await fetch(`/api/radio-metadata?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      return (await res.json()) as LiveRadioMetadataPayload;
    }
  } catch {
    // Fall back to direct BBC RMS lookup if server endpoint unreachable
  }

  if (bbcServiceId) {
    const bbc = await fetchBbcLatestSegment(bbcServiceId);
    if (bbc) {
      return {
        kind: 'track',
        artist: bbc.artist,
        title: bbc.title,
        rawStreamTitle: `${bbc.artist} - ${bbc.title}`,
        source: 'bbc-rms',
        updatedAt: new Date().toISOString(),
      };
    }
  }

  return null;
}

export function subscribeToLiveRadioMetadata(
  options: {
    streamUrl?: string;
    stationName?: string;
    bbcServiceId?: string;
  },
  onUpdate: (payload: LiveRadioMetadataPayload) => void
): () => void {
  const { streamUrl, stationName, bbcServiceId } = options;
  if (typeof EventSource === 'undefined' || (!streamUrl && !bbcServiceId)) {
    return () => {};
  }

  const params = new URLSearchParams();
  if (streamUrl) params.set('url', streamUrl);
  if (stationName) params.set('name', stationName);
  if (bbcServiceId) params.set('bbcServiceId', bbcServiceId);

  const es = new EventSource(`/api/radio-metadata/stream?${params.toString()}`);
  es.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data) as LiveRadioMetadataPayload;
      if (payload && payload.kind) {
        onUpdate(payload);
      }
    } catch {
      // Ignore malformed SSE payload
    }
  };

  return () => {
    es.close();
  };
}

interface MusicBrainzResponse {
  'release-groups'?: Array<{
    id?: string;
  }>;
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
  instrumental?: boolean;
}

export async function lookupHighResArtworkFromDatabases(
  artist: string,
  album?: string,
  title?: string
): Promise<{
  coverUrl: string;
  resolution: string;
  width: number;
  height: number;
  source: string;
} | null> {
  const cleanArtist = cleanSearchToken(artist);
  const cleanAlbum = cleanSearchToken(album || '');
  const cleanTitle = cleanSearchToken(title || '');

  if (!cleanArtist && !cleanAlbum && !cleanTitle) return null;

  const cacheKey = `${cleanArtist.toLowerCase()}::${(cleanAlbum || cleanTitle).toLowerCase()}`;
  if (highResArtworkCache.has(cacheKey)) {
    return highResArtworkCache.get(cacheKey) ?? null;
  }

  // 1. Query our multi-database backend endpoint (/api/highres-artwork -> iTunes 1000x1000, Deezer 1000x1000, CAA 1200x1200)
  try {
    const params = new URLSearchParams();
    if (cleanArtist) params.set('artist', cleanArtist);
    if (cleanAlbum) params.set('album', cleanAlbum);
    if (cleanTitle) params.set('title', cleanTitle);

    const apiRes = await fetch(`/api/highres-artwork?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (apiRes.ok) {
      const data = (await apiRes.json()) as {
        coverUrl?: string;
        resolution?: string;
        width?: number;
        height?: number;
        source?: string;
      };
      if (data.coverUrl) {
        const entry = {
          coverUrl: data.coverUrl,
          resolution: data.resolution || '1000x1000',
          width: data.width || 1000,
          height: data.height || 1000,
          source: data.source || 'High-Res Cover Database',
        };
        highResArtworkCache.set(cacheKey, entry);
        return entry;
      }
    }
  } catch {
    // Fall through to direct client-side high-res lookups
  }

  // 2. Direct client fallback: iTunes Album Search (1000x1000bb)
  if (cleanArtist || cleanAlbum) {
    try {
      const term = [cleanArtist, cleanAlbum].filter(Boolean).join(' ');
      const itRes = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(
          term
        )}&entity=album&limit=3`
      );
      if (itRes.ok) {
        const itJson = (await itRes.json()) as ITunesResponse;
        const rawArt = itJson.results?.find((r) => r.artworkUrl100)?.artworkUrl100;
        if (rawArt) {
          const entry = {
            coverUrl: rawArt.replace(/100x100bb/i, '1000x1000bb'),
            resolution: '1000x1000',
            width: 1000,
            height: 1000,
            source: 'Apple Music / iTunes High-Res Catalog',
          };
          highResArtworkCache.set(cacheKey, entry);
          return entry;
        }
      }
    } catch {
      // Continue to song search
    }
  }

  // 3. Direct client fallback: iTunes Song Search (1000x1000bb)
  if (cleanArtist || cleanTitle) {
    try {
      const term = [cleanArtist, cleanTitle || cleanAlbum].filter(Boolean).join(' ');
      const itRes = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(
          term
        )}&entity=song&limit=2`
      );
      if (itRes.ok) {
        const itJson = (await itRes.json()) as ITunesResponse;
        const rawArt = itJson.results?.[0]?.artworkUrl100;
        if (rawArt) {
          const entry = {
            coverUrl: rawArt.replace(/100x100bb/i, '1000x1000bb'),
            resolution: '1000x1000',
            width: 1000,
            height: 1000,
            source: 'Apple Music / iTunes High-Res Catalog',
          };
          highResArtworkCache.set(cacheKey, entry);
          return entry;
        }
      }
    } catch {
      // Continue to MusicBrainz Cover Art Archive
    }
  }

  // 4. Direct client fallback: MusicBrainz + Cover Art Archive (1200x1200)
  if (cleanArtist && (cleanAlbum || cleanTitle)) {
    try {
      const query = cleanAlbum
        ? `artist:"${cleanArtist}" AND releasegroup:"${cleanAlbum}"`
        : `artist:"${cleanArtist}" AND recording:"${cleanTitle}"`;
      const endpoint = cleanAlbum ? 'release-group' : 'recording';
      const mbRes = await fetch(
        `https://musicbrainz.org/ws/2/${endpoint}/?query=${encodeURIComponent(query)}&fmt=json&limit=1`,
        { headers: { Accept: 'application/json' } }
      );
      if (mbRes.ok) {
        const mbJson = (await mbRes.json()) as MusicBrainzResponse;
        const rgId = mbJson['release-groups']?.[0]?.id;
        const relId = mbJson.recordings?.[0]?.releases?.[0]?.id;
        const caaUrl = rgId
          ? `https://coverartarchive.org/release-group/${encodeURIComponent(rgId)}/front-1200`
          : relId
            ? `https://coverartarchive.org/release/${encodeURIComponent(relId)}/front-1200`
            : undefined;
        if (caaUrl) {
          const entry = {
            coverUrl: caaUrl,
            resolution: '1200x1200',
            width: 1200,
            height: 1200,
            source: 'MusicBrainz Cover Art Archive',
          };
          highResArtworkCache.set(cacheKey, entry);
          return entry;
        }
      }
    } catch {
      // Ignore
    }
  }

  highResArtworkCache.set(cacheKey, null);
  return null;
}

export async function lookupCoverArtwork(
  artist: string,
  title: string,
  album?: string
): Promise<string | undefined> {
  const found = await lookupHighResArtworkFromDatabases(artist, album, title);
  return found?.coverUrl;
}

export async function ensureAcceptableAlbumArtwork(options: {
  artist: string;
  album: string;
  title?: string;
  candidateCoverUrl?: string;
  fallbackCoverUrl: string;
}): Promise<ArtworkResolutionResult> {
  const { artist, album, title, candidateCoverUrl, fallbackCoverUrl } = options;

  let localWidth = 0;
  let localHeight = 0;
  const hasDistinctCandidate =
    Boolean(candidateCoverUrl) && candidateCoverUrl !== fallbackCoverUrl;

  if (hasDistinctCandidate && candidateCoverUrl) {
    const probed = await probeImageResolution(candidateCoverUrl);
    localWidth = probed.width;
    localHeight = probed.height;

    if (probed.meetsCriteria) {
      return {
        coverUrl: candidateCoverUrl,
        width: localWidth,
        height: localHeight,
        resolutionLabel: `${localWidth}×${localHeight}`,
        meetsCriteria: true,
        wasUpgraded: false,
        source: 'Verified Local Hi-Res Cover',
      };
    }
  }

  // Candidate cover is missing or failed the minimum 500x500px resolution criteria -> fetch 1000x1000+ HD cover
  const remoteHd = await lookupHighResArtworkFromDatabases(artist, album, title);
  if (remoteHd) {
    return {
      coverUrl: remoteHd.coverUrl,
      width: remoteHd.width,
      height: remoteHd.height,
      resolutionLabel: remoteHd.resolution.replace('x', '×'),
      meetsCriteria: true,
      wasUpgraded: true,
      source: remoteHd.source,
    };
  }

  if (hasDistinctCandidate && candidateCoverUrl && localWidth > 0) {
    return {
      coverUrl: candidateCoverUrl,
      width: localWidth,
      height: localHeight,
      resolutionLabel: `${localWidth}×${localHeight}`,
      meetsCriteria: false,
      wasUpgraded: false,
      source: 'Local Folder Cover',
    };
  }

  return {
    coverUrl: fallbackCoverUrl,
    width: 1000,
    height: 1000,
    resolutionLabel: '1000×1000',
    meetsCriteria: true,
    wasUpgraded: false,
    source: 'Verlune Studio Artwork',
  };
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
    if (json.instrumental) return undefined;
    if (json.syncedLyrics && json.syncedLyrics.trim()) {
      const parsed = parseLRC(json.syncedLyrics);
      if (hasSubstantiveLyrics(parsed)) {
        return json.syncedLyrics;
      }
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export async function enrichTrackMetadata(
  artist: string,
  title: string,
  needsArtwork: boolean,
  album?: string
): Promise<EnrichedMetadata> {
  const [artworkRes, lrcLyrics] = await Promise.all([
    needsArtwork
      ? lookupHighResArtworkFromDatabases(artist, album, title)
      : Promise.resolve(null),
    lookupSyncedLyrics(artist, title),
  ]);

  return {
    coverUrl: artworkRes?.coverUrl,
    coverResolution: artworkRes?.resolution?.replace('x', '×'),
    coverSource: artworkRes?.source,
    wasUpgradedFromLowRes: Boolean(artworkRes?.coverUrl),
    lrcLyrics,
  };
}
