import type {
  PlaybackCollectionType,
  RecentPlaybackItem,
  Track,
} from '../types/media';

export interface ResolvedPlaybackCollection {
  key: string;
  type: PlaybackCollectionType;
  typeLabel: string;
  title: string;
  subtitle: string;
  coverUrl: string;
  trackCount?: number;
}

export interface CollectionTagInput {
  key: string;
  type: PlaybackCollectionType;
  title: string;
  subtitle?: string;
  coverUrl?: string;
  trackCount?: number;
}

const GENERIC_ALBUM_NAMES = new Set([
  'unknown',
  'unknown album',
  'single',
  'singles',
  'untitled',
  'untitled album',
  'none',
  'n/a',
  'na',
  'spotify',
  'local file',
  'local files',
  'track',
]);

function normalizeKeyPart(value: string | undefined | null): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function extractPrimaryArtistKey(artist: string | undefined | null): string {
  const clean = normalizeKeyPart(artist);
  if (!clean) return '';
  return clean
    .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bx\b|\/)\s*/i)[0]
    .trim();
}

export function isMeaningfulAlbumName(album: string | undefined | null): boolean {
  const normalized = normalizeKeyPart(album);
  if (!normalized) return false;
  return !GENERIC_ALBUM_NAMES.has(normalized);
}

export function getCollectionTypeLabel(type: PlaybackCollectionType): string {
  switch (type) {
    case 'playlist':
      return 'Playlist';
    case 'album':
      return 'Album';
    case 'artist':
      return 'Artist';
    case 'radio':
      return 'Live Radio';
    case 'upnp':
      return 'UPnP Album';
    case 'folder':
      return 'Folder';
    case 'podcast':
      return 'Podcast';
    case 'audiobook':
      return 'Audiobook';
  }
}

/**
 * Stamps parent collection metadata (playlist, album, artist mix, UPnP album, folder)
 * onto every track in a played collection without touching SpotifyAdapter's special
 * `spotifyContextUri` playback directive.
 */
export function attachCollectionToTracks(
  tracks: Track[],
  meta: CollectionTagInput
): Track[] {
  const cleanTitle = meta.title.trim();
  const cleanKey = meta.key.trim();
  if (!cleanTitle || !cleanKey) return tracks;
  const trackCount = meta.trackCount ?? tracks.length;
  const cleanSubtitle = meta.subtitle?.trim() || undefined;
  const cleanCoverUrl = meta.coverUrl?.trim() || undefined;

  return tracks.map((track) => ({
    ...track,
    collectionKey: cleanKey,
    collectionType: meta.type,
    collectionTitle: cleanTitle,
    collectionSubtitle: cleanSubtitle,
    collectionCoverUrl: cleanCoverUrl || track.collectionCoverUrl,
    collectionTrackCount: trackCount,
  }));
}

/**
 * Resolves a track (and optional stored RecentPlaybackItem metadata) into a single
 * collection identity. Returns `null` for standalone tracks that do not belong to any
 * album, playlist, artist mix, folder, UPnP album, or live radio station.
 */
export function resolveTrackCollection(
  track: Track | null | undefined,
  item?: Partial<RecentPlaybackItem>
): ResolvedPlaybackCollection | null {
  if (!track) return null;

  // 1. Live Radio Station
  if (track.isLiveRadio) {
    const stationId =
      track.radioStation?.stationuuid?.trim() ||
      normalizeKeyPart(track.radioStation?.name || track.title) ||
      track.id;
    const stationName = track.radioStation?.name?.trim() || track.title.trim() || 'Live Radio';
    const showSubtitle = track.liveShowName
      ? track.livePresenter
        ? `${track.liveShowName} · ${track.livePresenter}`
        : track.liveShowName
      : track.radioStation?.country || 'Live Radio Station';
    return {
      key: `radio:${stationId}`,
      type: 'radio',
      typeLabel: 'Live Radio',
      title: stationName,
      subtitle: showSubtitle,
      coverUrl: item?.collectionCoverUrl || track.collectionCoverUrl || track.coverUrl || '',
    };
  }

  // 2. Explicit collection metadata (Playlist, Album, Artist Mix, Saved Playlist, UPnP Album, Folder)
  const explicitKey = item?.collectionKey?.trim() || track.collectionKey?.trim();
  const explicitType = item?.collectionType || track.collectionType;
  const explicitTitle = item?.collectionTitle?.trim() || track.collectionTitle?.trim();
  if (explicitKey && explicitType && explicitTitle) {
    const fallbackSubtitle =
      explicitType === 'album' || explicitType === 'upnp'
        ? track.artist || ''
        : explicitType === 'artist'
          ? 'Popular Tracks'
          : explicitType === 'playlist'
            ? track.source === 'spotify'
              ? 'Spotify Playlist'
              : 'Saved Playlist'
            : track.artist || '';
    return {
      key: explicitKey,
      type: explicitType,
      typeLabel: getCollectionTypeLabel(explicitType),
      title: explicitTitle,
      subtitle: item?.collectionSubtitle?.trim() || track.collectionSubtitle?.trim() || fallbackSubtitle,
      coverUrl: item?.collectionCoverUrl || track.collectionCoverUrl || track.coverUrl || '',
      trackCount:
        item?.collectionTrackCount ??
        item?.collectionTracks?.length ??
        track.collectionTrackCount,
    };
  }

  // 3. Direct Spotify context stream (restricted playlists / artist radio / direct album URI)
  if (track.spotifyContextUri && track.spotifyContextTitle?.trim()) {
    const ctxType: PlaybackCollectionType = track.spotifyContextType || 'playlist';
    return {
      key: `spotify:${track.spotifyContextUri.trim()}`,
      type: ctxType,
      typeLabel: getCollectionTypeLabel(ctxType),
      title: track.spotifyContextTitle.trim(),
      subtitle:
        item?.collectionSubtitle?.trim() ||
        track.collectionSubtitle?.trim() ||
        (ctxType === 'album' ? track.artist || 'Spotify Album' : 'Spotify'),
      coverUrl: item?.collectionCoverUrl || track.collectionCoverUrl || track.coverUrl || '',
      trackCount: item?.collectionTrackCount ?? item?.collectionTracks?.length,
    };
  }

  // 4. Spotify Album (grouped stably by Spotify album ID so featured-artist collaborations collapse)
  if (track.spotifyAlbumId?.trim() && isMeaningfulAlbumName(track.album)) {
    return {
      key: `spotify-album:${track.spotifyAlbumId.trim()}`,
      type: 'album',
      typeLabel: 'Album',
      title: track.album.trim(),
      subtitle: track.artist || 'Spotify',
      coverUrl: item?.collectionCoverUrl || track.collectionCoverUrl || track.coverUrl || '',
      trackCount: item?.collectionTrackCount ?? item?.collectionTracks?.length,
    };
  }

  // 5. UPnP Album / Server Container
  if (track.upnpServerName?.trim() && isMeaningfulAlbumName(track.album)) {
    return {
      key: `upnp:${normalizeKeyPart(track.upnpServerName)}::${normalizeKeyPart(track.album)}`,
      type: 'upnp',
      typeLabel: 'UPnP Album',
      title: track.album.trim(),
      subtitle: track.artist || track.upnpServerName.trim(),
      coverUrl: item?.collectionCoverUrl || track.collectionCoverUrl || track.coverUrl || '',
      trackCount: item?.collectionTrackCount ?? item?.collectionTracks?.length,
    };
  }

  // 6. Named Album (normalizes primary artist so collaborations on the same album share one entry)
  if (isMeaningfulAlbumName(track.album)) {
    const albumKey = normalizeKeyPart(track.album);
    const artistKey = extractPrimaryArtistKey(track.artist) || track.source;
    return {
      key: `album:${albumKey}::${artistKey}`,
      type: 'album',
      typeLabel: 'Album',
      title: track.album.trim(),
      subtitle: track.artist || 'Album',
      coverUrl: item?.collectionCoverUrl || track.collectionCoverUrl || track.coverUrl || '',
      trackCount: item?.collectionTrackCount ?? item?.collectionTracks?.length,
    };
  }

  // 7. Local Folder collection
  if (track.folderName?.trim()) {
    return {
      key: `folder:${normalizeKeyPart(track.folderName)}`,
      type: 'folder',
      typeLabel: 'Folder',
      title: track.folderName.trim(),
      subtitle: track.artist || 'Local Folder',
      coverUrl: item?.collectionCoverUrl || track.collectionCoverUrl || track.coverUrl || '',
      trackCount: item?.collectionTrackCount ?? item?.collectionTracks?.length,
    };
  }

  // Standalone track with no collection — never display in "Listening to last"
  return null;
}

export function isSamePlaybackCollection(
  a: Track | null | undefined,
  b: Track | null | undefined,
  aItem?: Partial<RecentPlaybackItem>,
  bItem?: Partial<RecentPlaybackItem>
): boolean {
  const colA = resolveTrackCollection(a, aItem);
  const colB = resolveTrackCollection(b, bItem);
  if (!colA || !colB) return false;
  return colA.key === colB.key;
}

/**
 * Strips heavy runtime-only fields (lyrics, loudness timelines, quality arrays)
 * before persisting collection tracks in localStorage so quota stays tiny.
 */
export function compactTrackForRecentStorage(track: Track): Track {
  const {
    lrcLyrics: _lyrics,
    audioProfile: _audioProfile,
    availableQualities: _qualities,
    liveRecentTracks: _liveRecent,
    ...rest
  } = track;
  return {
    ...rest,
    lrcLyrics: '',
  };
}

export function extractCollectionTracksForStorage(
  activeTrack: Track,
  sourceTracks?: Track[],
  maxTracks = 50
): Track[] | undefined {
  if (activeTrack.isLiveRadio) return undefined;
  const activeCol = resolveTrackCollection(activeTrack);
  if (!activeCol || !Array.isArray(sourceTracks) || sourceTracks.length === 0) {
    return undefined;
  }
  const matching = sourceTracks.filter((candidate) => {
    if (candidate.objectUrl && candidate.objectUrl.startsWith('blob:')) return false;
    const candidateCol = resolveTrackCollection(candidate);
    return candidateCol?.key === activeCol.key;
  });
  if (matching.length === 0) return undefined;
  return matching.slice(0, maxTracks).map(compactTrackForRecentStorage);
}
