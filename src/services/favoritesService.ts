import type {
  RadioStation,
  Track,
  UPnPServer,
} from '../types/media';

export const VERLUNE_FAVORITE_TRACKS_STORAGE_KEY = 'verlune_favorite_tracks_v1';

export interface FavoriteTrackEntry {
  key: string;
  track: Track;
  favoritedAt: string;
}

export type FavoritePlayabilityStatus =
  | 'playable'
  | 'needs-folder-reconnect'
  | 'needs-spotify-auth'
  | 'needs-abs-auth';

function getSafeStorage(explicit?: Storage): Storage | null {
  if (explicit) return explicit;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function buildLocalFingerprint(track: Track): string {
  if (track.relativePath && track.relativePath.trim()) {
    return `path:${track.relativePath.trim().toLowerCase()}`;
  }
  const title = (track.title || '').trim().toLowerCase();
  const artist = (track.artist || '').trim().toLowerCase();
  const album = (track.album || '').trim().toLowerCase();
  const dur = Number.isFinite(track.duration) ? Math.round(track.duration) : 0;
  return `fp:${title}::${artist}::${album}::${dur}`;
}

export function isLocalFileTrack(track: Track): boolean {
  if (track.source === 'local') return true;
  if (track.source === 'audiobook' && track.audiobookProvider === 'local') return true;
  if (
    track.source === 'audiobook' &&
    !track.streamUrl &&
    !track.audiobookshelfItemId &&
    track.audiobookProvider !== 'librivox' &&
    track.audiobookProvider !== 'archive'
  ) {
    return true;
  }
  if (track.objectUrl && !track.streamUrl && track.source !== 'upnp') {
    return true;
  }
  return false;
}

export function getFavoriteTrackKey(track: Track): string {
  if (track.isLiveRadio || track.source === 'radio') {
    const uuid =
      track.radioStation?.stationuuid ||
      (track.id.startsWith('radio-') ? track.id.slice('radio-'.length) : track.id);
    return `radio:${uuid.trim()}`;
  }

  switch (track.source) {
    case 'spotify': {
      const spotifyRef = track.spotifyUri || track.spotifyId || track.id;
      return `spotify:${spotifyRef.trim()}`;
    }
    case 'mixcloud': {
      const mixRef = track.mixcloudKey || track.externalUrl || track.id;
      return `mixcloud:${mixRef.trim().toLowerCase()}`;
    }
    case 'soundcloud': {
      const scRef = track.soundcloudUrl || track.externalUrl || track.id;
      return `soundcloud:${scRef.trim().toLowerCase()}`;
    }
    case 'youtube-music': {
      const ytRef = track.youtubeVideoId || track.externalUrl || track.id;
      return `youtube:${ytRef.trim()}`;
    }
    case 'podcast': {
      const podRef = track.streamUrl || track.id;
      return `podcast:${podRef.trim()}`;
    }
    case 'audiobook': {
      if (track.audiobookProvider === 'audiobookshelf' || track.audiobookshelfItemId) {
        const absId = track.audiobookshelfItemId || track.collectionKey || track.id;
        return `audiobook:abs:${absId.trim()}`;
      }
      if (isLocalFileTrack(track)) {
        return `local:${buildLocalFingerprint(track)}`;
      }
      const bookRef = track.streamUrl || `${track.collectionKey || ''}:${track.id}`;
      return `audiobook:${bookRef.trim()}`;
    }
    case 'upnp': {
      const upnpRef = track.streamUrl || track.id;
      return `upnp:${upnpRef.trim()}`;
    }
    case 'local':
    default: {
      return `local:${buildLocalFingerprint(track)}`;
    }
  }
}

export function sanitizeTrackForFavoriteStorage(track: Track): Track {
  const cleanCoverUrl =
    track.coverUrl && !track.coverUrl.startsWith('blob:') ? track.coverUrl : '';
  const cleanCollectionCoverUrl =
    track.collectionCoverUrl && !track.collectionCoverUrl.startsWith('blob:')
      ? track.collectionCoverUrl
      : undefined;

  const {
    objectUrl: _omitObjectUrl,
    collectionCoverUrl: _omitCollectionCoverUrl,
    audioProfile,
    ...rest
  } = track;

  const compactAudioProfile = audioProfile
    ? (() => {
        const { timeline: _omitTimeline, ...profileRest } = audioProfile;
        return profileRest;
      })()
    : undefined;

  return {
    ...rest,
    coverUrl: cleanCoverUrl,
    ...(cleanCollectionCoverUrl ? { collectionCoverUrl: cleanCollectionCoverUrl } : {}),
    ...(compactAudioProfile ? { audioProfile: compactAudioProfile } : {}),
  };
}

export function loadFavoriteTracks(explicitStorage?: Storage): FavoriteTrackEntry[] {
  const storage = getSafeStorage(explicitStorage);
  if (!storage) return [];
  try {
    const raw = storage.getItem(VERLUNE_FAVORITE_TRACKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const entries: FavoriteTrackEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || !item.track) continue;
      const track = item.track as Track;
      if (track.isLiveRadio || track.source === 'radio') continue;
      const cleanTrack = sanitizeTrackForFavoriteStorage(track);
      const key = typeof item.key === 'string' && item.key.trim()
        ? item.key.trim()
        : getFavoriteTrackKey(cleanTrack);
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({
        key,
        track: cleanTrack,
        favoritedAt:
          typeof item.favoritedAt === 'string' && item.favoritedAt
            ? item.favoritedAt
            : new Date().toISOString(),
      });
    }
    return entries;
  } catch {
    return [];
  }
}

export function saveFavoriteTracks(
  entries: FavoriteTrackEntry[],
  explicitStorage?: Storage
): void {
  const storage = getSafeStorage(explicitStorage);
  if (!storage) return;
  try {
    const sanitized = entries
      .filter((e) => e && e.track && !e.track.isLiveRadio && e.track.source !== 'radio')
      .map((e) => ({
        key: e.key,
        favoritedAt: e.favoritedAt,
        track: sanitizeTrackForFavoriteStorage(e.track),
      }));
    storage.setItem(VERLUNE_FAVORITE_TRACKS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

export function isRadioTrackFavorited(
  track: Track,
  favoriteStations: RadioStation[]
): boolean {
  const targetUuid =
    track.radioStation?.stationuuid ||
    (track.id.startsWith('radio-') ? track.id.slice('radio-'.length) : track.id);
  const targetUrl = (
    track.radioStation?.urlResolved ||
    track.radioStation?.url ||
    track.streamUrl ||
    ''
  )
    .trim()
    .toLowerCase();

  return favoriteStations.some((station) => {
    if (targetUuid && station.stationuuid === targetUuid) return true;
    const stationUrl = (station.urlResolved || station.url || '').trim().toLowerCase();
    return Boolean(targetUrl && stationUrl && stationUrl === targetUrl);
  });
}

export function isTrackFavorited(
  track: Track | null | undefined,
  favoriteTracks: FavoriteTrackEntry[],
  favoriteStations: RadioStation[] = []
): boolean {
  if (!track || !track.id || track.id === 'verlune-idle-empty') return false;
  if (track.isLiveRadio || track.source === 'radio') {
    return isRadioTrackFavorited(track, favoriteStations);
  }
  const key = getFavoriteTrackKey(track);
  return favoriteTracks.some((entry) => entry.key === key);
}

export function toggleFavoriteTrackInList(
  entries: FavoriteTrackEntry[],
  track: Track
): { entries: FavoriteTrackEntry[]; added: boolean; key: string } {
  const key = getFavoriteTrackKey(track);
  const exists = entries.some((entry) => entry.key === key);
  if (exists) {
    return {
      entries: entries.filter((entry) => entry.key !== key),
      added: false,
      key,
    };
  }
  const nextEntry: FavoriteTrackEntry = {
    key,
    track: sanitizeTrackForFavoriteStorage(track),
    favoritedAt: new Date().toISOString(),
  };
  return {
    entries: [nextEntry, ...entries],
    added: true,
    key,
  };
}

export function relinkFavoriteTrack(
  entry: FavoriteTrackEntry,
  catalogTracks: Track[],
  upnpServers: UPnPServer[] = [],
  fallbackCoverUrl = ''
): Track {
  const upnpTracks = upnpServers.flatMap((srv) =>
    srv.containers.flatMap((container) => container.tracks)
  );
  const pool = [...catalogTracks, ...upnpTracks];

  const byId = pool.find((t) => t.id === entry.track.id);
  const byKey = byId ?? pool.find((t) => getFavoriteTrackKey(t) === entry.key);
  const byPath =
    byKey ??
    (entry.track.relativePath
      ? pool.find(
          (t) =>
            t.relativePath &&
            t.relativePath.trim().toLowerCase() ===
              entry.track.relativePath!.trim().toLowerCase()
        )
      : undefined);

  const matched =
    byPath ??
    pool.find(
      (t) =>
        t.source === entry.track.source &&
        t.title.trim().toLowerCase() === entry.track.title.trim().toLowerCase() &&
        t.artist.trim().toLowerCase() === entry.track.artist.trim().toLowerCase() &&
        Math.abs((t.duration || 0) - (entry.track.duration || 0)) <= 2
    );

  if (matched) {
    return {
      ...entry.track,
      ...matched,
      coverUrl: matched.coverUrl || entry.track.coverUrl || fallbackCoverUrl,
    };
  }

  return {
    ...entry.track,
    coverUrl: entry.track.coverUrl || fallbackCoverUrl,
  };
}

export function getFavoritePlayability(
  resolvedTrack: Track,
  pinnedTrackIds: Set<string>,
  options: {
    spotifyConnected: boolean;
    absConnected: boolean;
  }
): FavoritePlayabilityStatus {
  if (resolvedTrack.source === 'spotify') {
    return options.spotifyConnected ? 'playable' : 'needs-spotify-auth';
  }
  if (
    resolvedTrack.audiobookProvider === 'audiobookshelf' ||
    Boolean(resolvedTrack.audiobookshelfItemId)
  ) {
    return options.absConnected ? 'playable' : 'needs-abs-auth';
  }
  if (isLocalFileTrack(resolvedTrack)) {
    if (
      resolvedTrack.objectUrl ||
      resolvedTrack.streamUrl ||
      pinnedTrackIds.has(resolvedTrack.id)
    ) {
      return 'playable';
    }
    return 'needs-folder-reconnect';
  }
  return 'playable';
}

export function getFavoriteSourceLabel(track: Track): string {
  if (track.isLiveRadio || track.source === 'radio') return 'Radio';
  switch (track.source) {
    case 'spotify':
      return 'Spotify';
    case 'mixcloud':
      return 'Mixcloud';
    case 'soundcloud':
      return 'SoundCloud';
    case 'youtube-music':
      return 'YouTube Music';
    case 'podcast':
      return 'Podcast';
    case 'audiobook':
      return track.audiobookProvider === 'audiobookshelf' || track.audiobookshelfItemId
        ? 'Audiobookshelf'
        : isLocalFileTrack(track)
          ? 'Local Book'
          : 'Audiobook';
    case 'upnp':
      return 'UPnP';
    case 'local':
      return 'Local File';
    default:
      return track.source;
  }
}
