import type {
  RadioStation,
  SpotifyArtistSummary,
  SpotifyEpisodeSummary,
  SpotifySavedAlbum,
  Track,
  UPnPServer,
} from '../types/media';
import type {
  MixcloudShowItem,
  SoundCloudSourceItem,
  YouTubeSourceItem,
} from './externalSourcesService';
import type { AudiobookSummary, PodcastShowSummary } from './spokenWordService';

export type UnifiedSearchCategory =
  | 'albums'
  | 'artists'
  | 'tracks'
  | 'stations'
  | 'episodes'
  | 'books'
  | 'mixes';

export type UnifiedSearchSource =
  | 'local'
  | 'upnp'
  | 'radio'
  | 'podcast'
  | 'audiobook'
  | 'spotify'
  | 'youtube-music'
  | 'soundcloud'
  | 'mixcloud';

export interface UnifiedSearchItem {
  id: string;
  category: UnifiedSearchCategory;
  source: UnifiedSearchSource;
  sourceLabel: string;
  title: string;
  subtitle: string;
  meta?: string;
  coverUrl?: string;
  durationSeconds?: number;
  isLive?: boolean;
  qualityBadge?: string;
  score: number;
  track?: Track;
  tracks?: Track[];
  station?: RadioStation;
  spotifyAlbum?: SpotifySavedAlbum;
  spotifyArtist?: SpotifyArtistSummary;
  spotifyEpisode?: SpotifyEpisodeSummary;
  podcastShow?: PodcastShowSummary;
  audiobook?: AudiobookSummary;
  mixcloudShow?: MixcloudShowItem;
  soundCloudItem?: SoundCloudSourceItem;
  youtubeItem?: YouTubeSourceItem;
}

export interface UnifiedSearchGroup {
  category: UnifiedSearchCategory;
  label: string;
  items: UnifiedSearchItem[];
}

export interface UnifiedSearchSourceStatus {
  source: UnifiedSearchSource;
  label: string;
  state: 'ok' | 'disconnected' | 'error';
  message?: string;
}

export interface SourceBadgeMeta {
  label: string;
  accentClass: string;
}

export const UNIFIED_CATEGORY_ORDER: readonly UnifiedSearchCategory[] = [
  'albums',
  'artists',
  'tracks',
  'stations',
  'episodes',
  'books',
  'mixes',
] as const;

export const UNIFIED_CATEGORY_LABELS: Record<UnifiedSearchCategory, string> = {
  albums: 'Albums',
  artists: 'Artists',
  tracks: 'Tracks',
  stations: 'Stations',
  episodes: 'Episodes',
  books: 'Books',
  mixes: 'Mixes',
};

const SOURCE_PRIORITY: Record<UnifiedSearchSource, number> = {
  local: 10,
  upnp: 9,
  radio: 8,
  spotify: 7,
  podcast: 6,
  audiobook: 6,
  mixcloud: 5,
  soundcloud: 5,
  'youtube-music': 4,
};

export function normalizeSearchText(value: string | undefined | null): string {
  if (!value) return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function scoreSearchMatch(
  rawQuery: string,
  fields: { title: string; subtitle?: string; extra?: string }
): number {
  const query = normalizeSearchText(rawQuery);
  if (!query) return 0;

  const title = normalizeSearchText(fields.title);
  const subtitle = normalizeSearchText(fields.subtitle);
  const extra = normalizeSearchText(fields.extra);
  const combined = `${title} ${subtitle} ${extra}`.trim();

  if (!combined) return 0;

  // Direct title matches rank highest
  if (title === query) return 100;
  if (title.startsWith(query)) return 90;
  if (new RegExp(`(?:^|\\s|-|\\()${escapeRegex(query)}`).test(title)) return 82;
  if (title.includes(query)) return 74;

  // Subtitle (artist / creator / show / publisher) matches
  if (subtitle === query) return 72;
  if (subtitle.startsWith(query)) return 66;
  if (subtitle.includes(query)) return 58;

  // Extra metadata (album, tags, genre, server name)
  if (extra.includes(query)) return 46;

  // Multi-token partial matching
  const tokens = query.split(' ').filter((t) => t.length >= 2);
  if (tokens.length > 1) {
    let matchedCount = 0;
    let titleHits = 0;
    for (const token of tokens) {
      if (combined.includes(token)) {
        matchedCount += 1;
        if (title.includes(token)) titleHits += 1;
      }
    }
    if (matchedCount === tokens.length) {
      return 52 + Math.min(20, titleHits * 7);
    }
    if (matchedCount > 0 && matchedCount / tokens.length >= 0.6) {
      return Math.round(30 + (matchedCount / tokens.length) * 18);
    }
  }

  return 0;
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function getSourceBadgeMeta(
  source: UnifiedSearchSource,
  customLabel?: string
): SourceBadgeMeta {
  switch (source) {
    case 'local':
      return {
        label: customLabel || 'This device',
        accentClass: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200',
      };
    case 'upnp':
      return {
        label: customLabel || 'Network server',
        accentClass: 'border-sky-400/30 bg-sky-500/15 text-sky-200',
      };
    case 'radio':
      return {
        label: customLabel || 'Live Radio',
        accentClass: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
      };
    case 'podcast':
      return {
        label: customLabel || 'Podcast',
        accentClass: 'border-violet-400/30 bg-violet-500/15 text-violet-200',
      };
    case 'audiobook':
      return {
        label: customLabel || 'Audiobook',
        accentClass: 'border-amber-400/30 bg-amber-500/15 text-amber-200',
      };
    case 'spotify':
      return {
        label: customLabel || 'Spotify',
        accentClass: 'border-green-400/30 bg-green-500/15 text-green-200',
      };
    case 'youtube-music':
      return {
        label: customLabel || 'YouTube',
        accentClass: 'border-red-400/30 bg-red-500/15 text-red-200',
      };
    case 'soundcloud':
      return {
        label: customLabel || 'SoundCloud',
        accentClass: 'border-orange-400/30 bg-orange-500/15 text-orange-200',
      };
    case 'mixcloud':
      return {
        label: customLabel || 'Mixcloud',
        accentClass: 'border-indigo-400/30 bg-indigo-500/15 text-indigo-200',
      };
  }
}

function resolveTrackSource(track: Track): {
  source: UnifiedSearchSource;
  sourceLabel: string;
} {
  if (track.source === 'upnp' || track.upnpServerName) {
    return {
      source: 'upnp',
      sourceLabel: track.upnpServerName?.trim() || 'Network server',
    };
  }
  if (track.source === 'spotify') {
    return { source: 'spotify', sourceLabel: 'Spotify' };
  }
  if (track.source === 'podcast') {
    return { source: 'podcast', sourceLabel: 'Podcast' };
  }
  if (track.source === 'audiobook') {
    return { source: 'audiobook', sourceLabel: 'Audiobook' };
  }
  if (track.source === 'mixcloud') {
    return { source: 'mixcloud', sourceLabel: 'Mixcloud' };
  }
  if (track.source === 'soundcloud') {
    return { source: 'soundcloud', sourceLabel: 'SoundCloud' };
  }
  if (track.source === 'youtube-music') {
    return { source: 'youtube-music', sourceLabel: 'YouTube' };
  }
  if (track.isLiveRadio || track.source === 'radio') {
    return { source: 'radio', sourceLabel: 'Live Radio' };
  }
  return { source: 'local', sourceLabel: 'This device' };
}

/**
 * Synchronously searches local tracks and UPnP server containers,
 * producing typed items for Albums, Artists, Tracks, Episodes, Books, and Mixes.
 */
export function searchLocalCatalog(
  rawQuery: string,
  catalogTracks: Track[],
  upnpServers: UPnPServer[] = []
): UnifiedSearchItem[] {
  const query = normalizeSearchText(rawQuery);
  if (!query) return [];

  // Combine catalog tracks with UPnP server container tracks (deduped by track id)
  const seenTrackIds = new Set<string>();
  const allTracks: Track[] = [];

  for (const track of catalogTracks) {
    if (!track || seenTrackIds.has(track.id)) continue;
    seenTrackIds.add(track.id);
    allTracks.push(track);
  }

  for (const server of upnpServers) {
    for (const container of server.containers || []) {
      for (const track of container.tracks || []) {
        if (!track || seenTrackIds.has(track.id)) continue;
        seenTrackIds.add(track.id);
        allTracks.push(
          track.upnpServerName ? track : { ...track, source: 'upnp', upnpServerName: server.name }
        );
      }
    }
  }

  const results: UnifiedSearchItem[] = [];
  const albumMap = new Map<
    string,
    {
      title: string;
      artist: string;
      coverUrl: string;
      source: UnifiedSearchSource;
      sourceLabel: string;
      qualityBadge?: string;
      tracks: Track[];
    }
  >();
  const artistMap = new Map<
    string,
    {
      name: string;
      coverUrl: string;
      source: UnifiedSearchSource;
      sourceLabel: string;
      tracks: Track[];
    }
  >();

  for (const track of allTracks) {
    if (track.isLiveRadio) continue;
    const { source, sourceLabel } = resolveTrackSource(track);

    // Track / episode / book / mix item
    const trackScore = scoreSearchMatch(query, {
      title: track.title,
      subtitle: track.artist,
      extra: `${track.album} ${track.podcastShowTitle || ''} ${track.upnpServerName || ''} ${track.format || ''}`,
    });

    if (trackScore > 0) {
      let category: UnifiedSearchCategory = 'tracks';
      if (track.source === 'podcast') category = 'episodes';
      else if (track.source === 'audiobook') category = 'books';
      else if (track.source === 'mixcloud' || track.source === 'soundcloud') category = 'mixes';

      results.push({
        id: `${category}:${source}:${track.id}`,
        category,
        source,
        sourceLabel,
        title: track.title,
        subtitle: track.artist || track.podcastShowTitle || sourceLabel,
        meta: track.album || track.format,
        coverUrl: track.coverUrl,
        durationSeconds: track.duration > 0 ? track.duration : undefined,
        qualityBadge: track.qualityBadge || track.format,
        score: trackScore,
        track,
      });
    }

    // Group into Albums (music tracks only)
    if (
      track.album &&
      track.album.trim().length > 0 &&
      track.source !== 'podcast' &&
      track.source !== 'audiobook' &&
      track.source !== 'mixcloud'
    ) {
      const albumKey = `${source}::${normalizeSearchText(track.album)}::${normalizeSearchText(track.artist)}`;
      const existing = albumMap.get(albumKey);
      if (existing) {
        existing.tracks.push(track);
        if (!existing.coverUrl && track.coverUrl) existing.coverUrl = track.coverUrl;
      } else {
        albumMap.set(albumKey, {
          title: track.album.trim(),
          artist: track.artist || 'Unknown Artist',
          coverUrl: track.coverUrl || '',
          source,
          sourceLabel,
          qualityBadge: track.qualityBadge || track.format,
          tracks: [track],
        });
      }
    }

    // Group into Artists
    if (
      track.artist &&
      track.artist.trim().length > 0 &&
      track.source !== 'podcast' &&
      track.source !== 'audiobook'
    ) {
      const artistKey = `${source}::${normalizeSearchText(track.artist)}`;
      const existing = artistMap.get(artistKey);
      if (existing) {
        existing.tracks.push(track);
        if (!existing.coverUrl && track.coverUrl) existing.coverUrl = track.coverUrl;
      } else {
        artistMap.set(artistKey, {
          name: track.artist.trim(),
          coverUrl: track.coverUrl || '',
          source,
          sourceLabel,
          tracks: [track],
        });
      }
    }
  }

  for (const [albumKey, album] of albumMap.entries()) {
    const score = scoreSearchMatch(query, {
      title: album.title,
      subtitle: album.artist,
      extra: `${album.sourceLabel} ${album.qualityBadge || ''}`,
    });
    if (score > 0) {
      results.push({
        id: `album:${albumKey}`,
        category: 'albums',
        source: album.source,
        sourceLabel: album.sourceLabel,
        title: album.title,
        subtitle: album.artist,
        meta: `${album.tracks.length} ${album.tracks.length === 1 ? 'track' : 'tracks'}`,
        coverUrl: album.coverUrl,
        qualityBadge: album.qualityBadge,
        score: score + 2, // slight boost for album-level results
        tracks: album.tracks,
        track: album.tracks[0],
      });
    }
  }

  for (const [artistKey, artist] of artistMap.entries()) {
    const score = scoreSearchMatch(query, {
      title: artist.name,
      extra: artist.sourceLabel,
    });
    if (score > 0) {
      results.push({
        id: `artist:${artistKey}`,
        category: 'artists',
        source: artist.source,
        sourceLabel: artist.sourceLabel,
        title: artist.name,
        subtitle: `${artist.tracks.length} ${artist.tracks.length === 1 ? 'track' : 'tracks'} in collection`,
        coverUrl: artist.coverUrl,
        score: score + 1,
        tracks: artist.tracks,
        track: artist.tracks[0],
      });
    }
  }

  return results;
}

/**
 * Merges, deduplicates, ranks, and groups search items strictly BY TYPE
 * (Albums, Artists, Tracks, Stations, Episodes, Books, Mixes) — never by provider.
 */
export function mergeAndGroupSearchResults(
  rawQuery: string,
  items: UnifiedSearchItem[],
  maxPerGroup = 12
): UnifiedSearchGroup[] {
  const query = normalizeSearchText(rawQuery);
  const deduped = new Map<string, UnifiedSearchItem>();

  for (const item of items) {
    if (!item.title?.trim()) continue;
    const computedScore =
      item.score > 0
        ? item.score
        : scoreSearchMatch(query, {
            title: item.title,
            subtitle: item.subtitle,
            extra: `${item.meta || ''} ${item.sourceLabel}`,
          });

    // Keep items returned by remote APIs even if fuzzy score is low, with a baseline score
    const finalScore = computedScore > 0 ? computedScore : query ? 25 : 0;
    if (finalScore <= 0) continue;

    const dedupeKey = `${item.category}::${item.source}::${normalizeSearchText(item.title)}::${normalizeSearchText(item.subtitle)}`;
    const existing = deduped.get(dedupeKey);
    if (!existing || finalScore > existing.score) {
      deduped.set(dedupeKey, { ...item, score: finalScore });
    }
  }

  const buckets: Record<UnifiedSearchCategory, UnifiedSearchItem[]> = {
    albums: [],
    artists: [],
    tracks: [],
    stations: [],
    episodes: [],
    books: [],
    mixes: [],
  };

  for (const item of deduped.values()) {
    buckets[item.category].push(item);
  }

  const groups: UnifiedSearchGroup[] = [];

  for (const category of UNIFIED_CATEGORY_ORDER) {
    const list = buckets[category];
    if (list.length === 0) continue;

    list.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const prioDiff = (SOURCE_PRIORITY[b.source] || 0) - (SOURCE_PRIORITY[a.source] || 0);
      if (prioDiff !== 0) return prioDiff;
      return a.title.localeCompare(b.title);
    });

    groups.push({
      category,
      label: UNIFIED_CATEGORY_LABELS[category],
      items: list.slice(0, maxPerGroup),
    });
  }

  return groups;
}
