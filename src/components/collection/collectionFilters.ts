import type { AudioSourceType, Track, UPnPServer } from '../../types/media';
import { groupTracksIntoAlbums, type AlbumGroup } from '../../utils/albumGrouping';
import {
  extractCodecLabel,
  extractEffectiveBitrateKbps,
  extractValidBitDepth,
  extractValidSampleRate,
} from '../../utils/audioSpecFormatter';
import type { StreamingBrandId } from '../StreamingBrandLogo';

export type CollectionTab = 'albums' | 'artists' | 'playlists' | 'mixes' | 'spotify' | 'youtube';

/**
 * Top-level location filter values, plus `server:<id>` for filtering to a
 * specific network server by its id.
 */
export type CollectionLocationFilter =
  | 'all'
  | 'local'
  | 'upnp'
  | 'streaming'
  | `server:${string}`;

export type CollectionQualityFilter = 'all' | 'hi-res' | 'lossless' | 'lossy';
export type AudioQualityTier = 'hi-res' | 'lossless' | 'lossy';
export type CollectionSortOrder = 'recently-added' | 'a-z' | 'artist';

export interface CollectionFilterState {
  location: CollectionLocationFilter;
  quality: CollectionQualityFilter;
  downloadedOnly: boolean;
  sort: CollectionSortOrder;
  query: string;
}

export interface AlbumSourceBadge {
  label: string;
  brand?: StreamingBrandId;
  isStreaming: boolean;
  isNetwork?: boolean;
}

export interface ArtistGroup {
  key: string;
  name: string;
  coverUrl: string;
  albums: AlbumGroup[];
  trackCount: number;
  highestQualityTier: AudioQualityTier;
  primaryFormat: string;
  sources: AudioSourceType[];
}

export const STREAMING_AUDIO_SOURCES: readonly AudioSourceType[] = [
  'spotify',
  'mixcloud',
  'soundcloud',
  'youtube-music',
  'apple-music',
  'deezer',
  'amazon-music',
] as const;

const LOSSLESS_CODECS = new Set([
  'FLAC',
  'ALAC',
  'WAV',
  'AIFF',
  'AIF',
  'PCM',
  'DSD',
  'DSF',
  'DFF',
  'APE',
  'WV',
  'WAVPACK',
]);

const STREAMING_SOURCE_LABELS: Partial<
  Record<AudioSourceType, { label: string; brand?: StreamingBrandId }>
> = {
  spotify: { label: 'Spotify', brand: 'spotify' },
  'youtube-music': { label: 'YouTube Music' },
  'apple-music': { label: 'Apple Music', brand: 'apple-music' },
  deezer: { label: 'Deezer', brand: 'deezer' },
  'amazon-music': { label: 'Amazon Music', brand: 'amazon-music' },
  soundcloud: { label: 'SoundCloud' },
  mixcloud: { label: 'Mixcloud' },
};

/**
 * Parses numeric bit depth from strings such as `"24-bit"`, `"16 bit"`, `"24"`.
 */
export function parseBitDepthNumber(bitDepth?: string | null): number | null {
  const valid = extractValidBitDepth(bitDepth);
  if (!valid) return null;
  const match = valid.match(/(\d{1,2})/);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Parses numeric sample rate in kHz from strings such as `"96 kHz"`, `"44.1 kHz"`, `"48000 Hz"`.
 */
export function parseSampleRateKHz(sampleRate?: string | null): number | null {
  const valid = extractValidSampleRate(sampleRate);
  if (!valid) return null;
  const khzMatch = valid.match(/(\d+(?:\.\d+)?)\s*k?hz/i);
  if (khzMatch) {
    const num = Number(khzMatch[1]);
    if (!Number.isFinite(num) || num <= 0) return null;
    // Handle raw Hz values like 44100 Hz or 96000 Hz
    if (num >= 1000 && !/khz/i.test(valid)) {
      return Math.round((num / 1000) * 10) / 10;
    }
    return num;
  }
  const plainMatch = valid.match(/^(\d+(?:\.\d+)?)$/);
  if (plainMatch) {
    const num = Number(plainMatch[1]);
    if (!Number.isFinite(num) || num <= 0) return null;
    return num >= 1000 ? Math.round((num / 1000) * 10) / 10 : num;
  }
  return null;
}

/**
 * Classifies a track (or album spec summary) into `'hi-res' | 'lossless' | 'lossy'`.
 *
 * - `hi-res`: lossless audio with bit depth >= 24-bit OR sample rate > 48 kHz (or DSD).
 * - `lossless`: lossless codec / `isLossless` flag at standard CD/DAT resolution (e.g. 16/44.1, 16/48).
 * - `lossy`: compressed lossy codecs (MP3, AAC, OGG, Opus, etc.).
 */
export function classifyAudioQuality(
  spec: Pick<Track, 'format' | 'bitDepth' | 'sampleRate' | 'isLossless' | 'bitrateMode'>
): AudioQualityTier {
  const codec = extractCodecLabel({ format: spec.format }) ?? spec.format?.trim().toUpperCase() ?? '';
  const isDsd = codec === 'DSD' || codec === 'DSF' || codec === 'DFF';
  const isLossless =
    Boolean(spec.isLossless) ||
    spec.bitrateMode === 'LOSSLESS' ||
    spec.bitrateMode === 'PCM' ||
    LOSSLESS_CODECS.has(codec);

  if (!isLossless) {
    return 'lossy';
  }

  if (isDsd) {
    return 'hi-res';
  }

  const bitDepth = parseBitDepthNumber(spec.bitDepth);
  const sampleRateKHz = parseSampleRateKHz(spec.sampleRate);

  if ((bitDepth !== null && bitDepth >= 24) || (sampleRateKHz !== null && sampleRateKHz > 48)) {
    return 'hi-res';
  }

  return 'lossless';
}

export function classifyAlbumQuality(album: AlbumGroup): AudioQualityTier {
  // Use the highest quality tier present across the album's tracks
  let best: AudioQualityTier = classifyAudioQuality({
    format: album.primaryFormat,
    bitDepth: album.bitDepth,
    sampleRate: album.sampleRate,
    isLossless: album.isLossless,
  });

  if (best === 'hi-res') return best;

  for (const track of album.tracks) {
    const tier = classifyAudioQuality(track);
    if (tier === 'hi-res') return 'hi-res';
    if (tier === 'lossless') best = 'lossless';
  }
  return best;
}

/**
 * Matches a quality tier against the selected filter.
 * Note: selecting `'lossless'` includes both CD-quality lossless and Hi-Res lossless.
 */
export function matchesQualityFilter(
  tier: AudioQualityTier,
  filter: CollectionQualityFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'hi-res') return tier === 'hi-res';
  if (filter === 'lossless') return tier === 'lossless' || tier === 'hi-res';
  return tier === 'lossy';
}

/**
 * Formats a concise hi-fi quality badge for album cards, e.g. `"24/96 FLAC"`,
 * `"16/44.1 FLAC"`, or `"320k MP3"`.
 */
export function formatAlbumQualityBadge(album: AlbumGroup): string {
  const firstTrack = album.tracks[0];
  const codec =
    extractCodecLabel({ format: album.primaryFormat, radioStation: firstTrack?.radioStation }) ??
    album.primaryFormat?.trim().toUpperCase() ??
    '';

  const tier = classifyAlbumQuality(album);
  const bitDepth = parseBitDepthNumber(album.bitDepth);
  const sampleRateKHz = parseSampleRateKHz(album.sampleRate);

  if (tier === 'hi-res' || tier === 'lossless') {
    if (bitDepth && sampleRateKHz) {
      const rateStr = Number.isInteger(sampleRateKHz)
        ? String(sampleRateKHz)
        : String(sampleRateKHz);
      return codec ? `${bitDepth}/${rateStr} ${codec}` : `${bitDepth}/${rateStr}`;
    }
    if (sampleRateKHz) {
      return codec ? `${sampleRateKHz}k ${codec}` : `${sampleRateKHz} kHz`;
    }
    return codec || 'Lossless';
  }

  const bitrate =
    album.avgBitrateKbps > 0
      ? album.avgBitrateKbps
      : firstTrack
        ? extractEffectiveBitrateKbps(firstTrack)
        : undefined;

  if (bitrate && codec) {
    return `${bitrate}k ${codec}`;
  }
  if (codec) {
    return codec;
  }
  if (bitrate) {
    return `${bitrate} kbps`;
  }
  return 'Audio';
}

/**
 * Returns a small source badge for streaming or network-server albums.
 * Returns `null` for purely local device albums so cards stay uncluttered.
 */
export function getAlbumSourceBadge(album: AlbumGroup): AlbumSourceBadge | null {
  for (const src of album.sources) {
    const streamingMeta = STREAMING_SOURCE_LABELS[src];
    if (streamingMeta) {
      return {
        label: streamingMeta.label,
        brand: streamingMeta.brand,
        isStreaming: true,
      };
    }
  }

  if (album.sources.includes('upnp')) {
    const serverName = album.tracks.find((t) => t.upnpServerName)?.upnpServerName?.trim();
    return {
      label: serverName || 'Network server',
      isStreaming: false,
      isNetwork: true,
    };
  }

  return null;
}

export function isStreamingTrack(track: Pick<Track, 'source'>): boolean {
  return STREAMING_AUDIO_SOURCES.includes(track.source);
}

/**
 * Merges `catalogTracks` with tracks discovered on `upnpServers` (deduplicated by id)
 * so filtering by a specific network server or "All locations" sees network items too.
 */
export function mergeCollectionTracks(tracks: Track[], upnpServers: UPnPServer[]): Track[] {
  const seen = new Set<string>();
  const merged: Track[] = [];

  for (const track of tracks) {
    if (track.isLiveRadio) continue;
    if (seen.has(track.id)) continue;
    seen.add(track.id);
    merged.push(track);
  }

  for (const server of upnpServers) {
    // Avoid duplicating the virtual local-drive mirror when local tracks are already in catalogTracks
    if (server.id === 'upnp-local-drive') continue;
    for (const container of server.containers) {
      for (const track of container.tracks) {
        if (track.isLiveRadio) continue;
        if (seen.has(track.id)) continue;
        seen.add(track.id);
        merged.push(
          track.upnpServerName
            ? track
            : {
                ...track,
                upnpServerName: server.name,
              }
        );
      }
    }
  }

  return merged;
}

/**
 * Checks whether a track matches the active Location filter.
 */
export function matchesLocationFilter(
  track: Track,
  location: CollectionLocationFilter,
  upnpServers: UPnPServer[],
  pinnedIds: Set<string>
): boolean {
  if (location === 'all') return true;
  if (location === 'local') {
    return track.source === 'local' || Boolean(track.objectUrl) || pinnedIds.has(track.id);
  }
  if (location === 'upnp') {
    return track.source === 'upnp';
  }
  if (location === 'streaming') {
    return isStreamingTrack(track);
  }
  if (location.startsWith('server:')) {
    const serverId = location.slice('server:'.length);
    const server = upnpServers.find((s) => s.id === serverId);
    if (!server) return false;
    if (track.upnpServerName && track.upnpServerName.toLowerCase() === server.name.toLowerCase()) {
      return true;
    }
    return server.containers.some((c) => c.tracks.some((t) => t.id === track.id));
  }
  return true;
}

/**
 * Filters a list of tracks by location, quality, downloaded (offline) status, and search query.
 */
export function filterCollectionTracks(
  tracks: Track[],
  state: Pick<CollectionFilterState, 'location' | 'quality' | 'downloadedOnly' | 'query'>,
  options: {
    upnpServers?: UPnPServer[];
    pinnedIds?: Set<string>;
  } = {}
): Track[] {
  const upnpServers = options.upnpServers ?? [];
  const pinnedIds = options.pinnedIds ?? new Set<string>();
  const q = state.query.trim().toLowerCase();

  return tracks.filter((track) => {
    if (track.isLiveRadio) return false;

    if (!matchesLocationFilter(track, state.location, upnpServers, pinnedIds)) {
      return false;
    }

    if (state.downloadedOnly) {
      const isDownloaded = pinnedIds.has(track.id) || track.source === 'local' || Boolean(track.objectUrl);
      if (!isDownloaded) return false;
    }

    if (state.quality !== 'all') {
      const tier = classifyAudioQuality(track);
      if (!matchesQualityFilter(tier, state.quality)) return false;
    }

    if (q) {
      const matchesQuery =
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q) ||
        track.album.toLowerCase().includes(q) ||
        (track.format && track.format.toLowerCase().includes(q)) ||
        (track.folderName && track.folderName.toLowerCase().includes(q)) ||
        (track.upnpServerName && track.upnpServerName.toLowerCase().includes(q));
      if (!matchesQuery) return false;
    }

    return true;
  });
}

/**
 * Computes a recency score for an album based on track metadata timestamps or
 * original array insertion order (higher index = more recently added).
 */
function getAlbumRecencyScore(album: AlbumGroup, trackIndexMap: Map<string, number>): number {
  let latestTimestamp = -1;
  let latestIndex = -1;

  for (const track of album.tracks) {
    if (track.publishedAt) {
      const parsed = Date.parse(track.publishedAt);
      if (Number.isFinite(parsed) && parsed > latestTimestamp) {
        latestTimestamp = parsed;
      }
    }
    const idx = trackIndexMap.get(track.id);
    if (idx !== undefined && idx > latestIndex) {
      latestIndex = idx;
    }
  }

  return latestTimestamp > 0 ? latestTimestamp : latestIndex;
}

/**
 * Strips leading articles ("The ", "A ", "An ") for natural A–Z sorting.
 */
export function normalizeSortKey(label: string): string {
  return label
    .trim()
    .replace(/^(?:the|a|an)\s+/i, '')
    .toLowerCase();
}

/**
 * Returns the A–Z scrubber bucket letter (`'A'`–`'Z'` or `'#'`) for a title/name.
 */
export function getAlphabetBucket(label: string): string {
  const normalized = normalizeSortKey(label);
  const firstChar = normalized.charAt(0).toUpperCase();
  if (firstChar >= 'A' && firstChar <= 'Z') {
    return firstChar;
  }
  return '#';
}

/**
 * Sorts albums by Recently added (default), A–Z (album title), or Artist A–Z.
 */
export function sortCollectionAlbums(
  albums: AlbumGroup[],
  sort: CollectionSortOrder,
  sourceTrackOrder: Track[] = []
): AlbumGroup[] {
  const copy = [...albums];

  if (sort === 'a-z') {
    return copy.sort((a, b) =>
      normalizeSortKey(a.album).localeCompare(normalizeSortKey(b.album), 'en-GB', {
        numeric: true,
      })
    );
  }

  if (sort === 'artist') {
    return copy.sort((a, b) => {
      const artistCmp = normalizeSortKey(a.artist).localeCompare(
        normalizeSortKey(b.artist),
        'en-GB',
        { numeric: true }
      );
      if (artistCmp !== 0) return artistCmp;
      return normalizeSortKey(a.album).localeCompare(normalizeSortKey(b.album), 'en-GB', {
        numeric: true,
      });
    });
  }

  // Default: 'recently-added' (most recently added first)
  const trackIndexMap = new Map<string, number>();
  sourceTrackOrder.forEach((t, idx) => {
    trackIndexMap.set(t.id, idx);
  });

  return copy.sort((a, b) => {
    const scoreB = getAlbumRecencyScore(b, trackIndexMap);
    const scoreA = getAlbumRecencyScore(a, trackIndexMap);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return normalizeSortKey(a.album).localeCompare(normalizeSortKey(b.album), 'en-GB', {
      numeric: true,
    });
  });
}

/**
 * Groups albums into artist cards sorted A–Z (or by recency if requested).
 */
export function groupAlbumsByArtist(
  albums: AlbumGroup[],
  sort: CollectionSortOrder = 'a-z'
): ArtistGroup[] {
  const map = new Map<string, AlbumGroup[]>();

  for (const album of albums) {
    const artistName = (album.artist || 'Unknown Artist').trim();
    const key = artistName.toLowerCase();
    const list = map.get(key) ?? [];
    list.push(album);
    map.set(key, list);
  }

  const artists: ArtistGroup[] = [];
  for (const [key, artistAlbums] of map.entries()) {
    const first = artistAlbums[0];
    if (!first) continue;

    let highestQualityTier: AudioQualityTier = 'lossy';
    let trackCount = 0;
    const sourceSet = new Set<AudioSourceType>();

    for (const alb of artistAlbums) {
      trackCount += alb.tracks.length;
      const tier = classifyAlbumQuality(alb);
      if (tier === 'hi-res') {
        highestQualityTier = 'hi-res';
      } else if (tier === 'lossless' && highestQualityTier === 'lossy') {
        highestQualityTier = 'lossless';
      }
      for (const s of alb.sources) sourceSet.add(s);
    }

    artists.push({
      key,
      name: first.artist || 'Unknown Artist',
      coverUrl: first.coverUrl,
      albums: artistAlbums,
      trackCount,
      highestQualityTier,
      primaryFormat: first.primaryFormat,
      sources: Array.from(sourceSet),
    });
  }

  if (sort === 'recently-added') {
    return artists;
  }

  return artists.sort((a, b) =>
    normalizeSortKey(a.name).localeCompare(normalizeSortKey(b.name), 'en-GB', {
      numeric: true,
    })
  );
}

/**
 * Convenience pipeline: merges, filters, groups into albums, and sorts them.
 */
export function selectCollectionAlbums(
  tracks: Track[],
  state: CollectionFilterState,
  options: {
    upnpServers?: UPnPServer[];
    pinnedIds?: Set<string>;
  } = {}
): { filteredTracks: Track[]; albums: AlbumGroup[]; artists: ArtistGroup[] } {
  const upnpServers = options.upnpServers ?? [];
  const merged = mergeCollectionTracks(tracks, upnpServers);
  const filteredTracks = filterCollectionTracks(merged, state, options);
  const rawAlbums = groupTracksIntoAlbums(filteredTracks);
  const albums = sortCollectionAlbums(rawAlbums, state.sort, merged);
  const artists = groupAlbumsByArtist(albums, state.sort === 'recently-added' ? 'recently-added' : 'a-z');

  return { filteredTracks, albums, artists };
}

/**
 * Counts how many non-default filters are active (used for the mobile filter badge).
 */
export function countActiveCollectionFilters(
  state: Pick<CollectionFilterState, 'location' | 'quality' | 'downloadedOnly'>
): number {
  let count = 0;
  if (state.location !== 'all') count += 1;
  if (state.quality !== 'all') count += 1;
  if (state.downloadedOnly) count += 1;
  return count;
}
