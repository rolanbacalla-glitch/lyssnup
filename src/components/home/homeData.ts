import { IDLE_EMPTY_TRACK_ID } from '../../data/demoLibrary';
import type { SpokenResumeEntry } from '../../services/spokenWordService';
import type { RecentPlaybackItem, Track, UPnPServer } from '../../types/media';
import {
  isMeaningfulAlbumName,
  resolveTrackCollection,
  type ResolvedPlaybackCollection,
} from '../../utils/playbackCollection';

export type ContinueListeningKind = 'album' | 'radio' | 'podcast' | 'audiobook' | 'mix' | 'playlist';

export interface ContinueListeningEntry {
  key: string;
  kind: ContinueListeningKind;
  kindLabel: string;
  title: string;
  subtitle: string;
  coverUrl: string;
  playedAt: string;
  progressSeconds: number;
  durationSeconds: number;
  progressPercent: number;
  timeLeftLabel?: string;
  isLive?: boolean;
  recentItem?: RecentPlaybackItem;
  track: Track;
  collection?: ResolvedPlaybackCollection;
}

export interface RecentlyAddedAlbum {
  key: string;
  title: string;
  artist: string;
  coverUrl: string;
  sourceLabel: string;
  qualityBadge?: string;
  trackCount: number;
  tracks: Track[];
}

export interface MixResumeInfo {
  progressSeconds: number;
  durationSeconds: number;
  percent: number;
  remainingLabel: string;
}

export function formatLongDuration(seconds: number | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }
  if (mins > 0) {
    return `${mins}m`;
  }
  return `${secs}s`;
}

export function formatTimeRemaining(
  progressSeconds: number,
  durationSeconds: number
): string | undefined {
  if (
    !Number.isFinite(progressSeconds) ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0 ||
    progressSeconds <= 0
  ) {
    return undefined;
  }
  const remaining = Math.max(0, Math.floor(durationSeconds - progressSeconds));
  if (remaining <= 0) return undefined;
  if (remaining < 60) return `${remaining}s left`;
  const hrs = Math.floor(remaining / 3600);
  const mins = Math.ceil((remaining % 3600) / 60);
  if (hrs > 0) {
    return mins > 0 && mins < 60 ? `${hrs}h ${mins}m left` : `${hrs + (mins >= 60 ? 1 : 0)}h left`;
  }
  return `${mins}m left`;
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function classifyRecentItem(
  track: Track,
  collection: ResolvedPlaybackCollection | null
): { kind: ContinueListeningKind; kindLabel: string } {
  if (track.isLiveRadio || track.source === 'radio' || collection?.type === 'radio') {
    return { kind: 'radio', kindLabel: 'Live Radio' };
  }
  if (track.source === 'audiobook' || collection?.type === 'audiobook') {
    return { kind: 'audiobook', kindLabel: 'Audiobook' };
  }
  if (track.source === 'podcast' || collection?.type === 'podcast') {
    return { kind: 'podcast', kindLabel: 'Podcast' };
  }
  if (track.source === 'mixcloud' || track.source === 'soundcloud') {
    return { kind: 'mix', kindLabel: track.source === 'mixcloud' ? 'Mixcloud' : 'SoundCloud' };
  }
  if (collection?.type === 'album' || collection?.type === 'upnp' || collection?.type === 'folder') {
    return { kind: 'album', kindLabel: collection.type === 'upnp' ? 'Network album' : 'Album' };
  }
  return { kind: 'playlist', kindLabel: collection?.typeLabel || 'Playlist' };
}

/**
 * Builds the "Continue listening" row mixing last album, last radio station,
 * half-finished podcast episode, current audiobook, and recent mixes.
 * Ensures the top slots surface one of each available listening type before
 * filling the rest in recency order.
 */
export function buildContinueListeningItems(
  recentItems: RecentPlaybackItem[],
  spokenResumeMap: Record<string, SpokenResumeEntry> = {},
  catalogTracks: Track[] = [],
  maxItems = 12
): ContinueListeningEntry[] {
  const seenKeys = new Set<string>();
  const rawEntries: ContinueListeningEntry[] = [];

  for (const item of recentItems) {
    if (!item?.track || item.track.id === IDLE_EMPTY_TRACK_ID) continue;
    const track = item.track;
    const collection = resolveTrackCollection(track, item);
    const key = collection?.key || `track:${track.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const { kind, kindLabel } = classifyRecentItem(track, collection);
    const resumeEntry = spokenResumeMap[track.id];
    const progressSeconds = Math.max(item.progressSeconds || 0, resumeEntry?.currentTime || 0);
    const durationSeconds = track.duration || resumeEntry?.duration || 0;
    const isLive = kind === 'radio';
    const progressPercent =
      !isLive && durationSeconds > 0 && progressSeconds > 0
        ? Math.min(100, Math.round((progressSeconds / durationSeconds) * 100))
        : 0;

    const title =
      kind === 'podcast' || kind === 'audiobook'
        ? track.title
        : collection?.title || track.title;
    const subtitle =
      kind === 'radio'
        ? track.liveShowName || track.radioStation?.tags?.[0] || 'Live Radio'
        : kind === 'podcast'
          ? track.podcastShowTitle || track.artist || 'Podcast'
          : kind === 'audiobook'
            ? track.artist || 'Audiobook'
            : collection?.subtitle || track.artist || kindLabel;

    rawEntries.push({
      key,
      kind,
      kindLabel,
      title,
      subtitle,
      coverUrl: collection?.coverUrl || track.coverUrl || '',
      playedAt: item.playedAt,
      progressSeconds,
      durationSeconds,
      progressPercent,
      timeLeftLabel: isLive ? undefined : formatTimeRemaining(progressSeconds, durationSeconds),
      isLive,
      recentItem: item,
      track,
      collection: collection || undefined,
    });
  }

  // Also check half-finished spoken word items from spokenResumeMap that exist in catalogTracks
  const catalogById = new Map<string, Track>();
  for (const t of catalogTracks) {
    catalogById.set(t.id, t);
  }

  for (const resume of Object.values(spokenResumeMap)) {
    if (resume.completed || resume.currentTime <= 5) continue;
    const track = catalogById.get(resume.trackId);
    if (!track) continue;
    const collection = resolveTrackCollection(track);
    const key = collection?.key || `track:${track.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const { kind, kindLabel } = classifyRecentItem(track, collection);
    const durationSeconds = track.duration || resume.duration || 0;
    const progressPercent =
      durationSeconds > 0 ? Math.min(100, Math.round((resume.currentTime / durationSeconds) * 100)) : 0;

    rawEntries.push({
      key,
      kind,
      kindLabel,
      title: track.title,
      subtitle: track.podcastShowTitle || track.artist || kindLabel,
      coverUrl: track.coverUrl || '',
      playedAt: resume.updatedAt,
      progressSeconds: resume.currentTime,
      durationSeconds,
      progressPercent,
      timeLeftLabel: formatTimeRemaining(resume.currentTime, durationSeconds),
      isLive: false,
      track,
      collection: collection || undefined,
    });
  }

  // Sort all candidates newest-first
  rawEntries.sort(
    (a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime()
  );

  // Surface a balanced mix at the front: one of each priority type (album, radio, podcast, audiobook)
  const priorityKinds: ContinueListeningKind[] = ['album', 'radio', 'podcast', 'audiobook'];
  const featured: ContinueListeningEntry[] = [];
  const usedKeys = new Set<string>();

  for (const targetKind of priorityKinds) {
    const match = rawEntries.find((entry) => entry.kind === targetKind && !usedKeys.has(entry.key));
    if (match) {
      featured.push(match);
      usedKeys.add(match.key);
    }
  }

  // Re-sort featured by recency so the very latest thing played is still first
  featured.sort((a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime());

  const remainder = rawEntries.filter((entry) => !usedKeys.has(entry.key));
  return [...featured, ...remainder].slice(0, maxItems);
}

/**
 * Extracts recently added albums from catalogTracks + UPnP servers.
 */
export function buildRecentlyAddedAlbums(
  catalogTracks: Track[],
  upnpServers: UPnPServer[] = [],
  maxAlbums = 10
): RecentlyAddedAlbum[] {
  const albumMap = new Map<string, RecentlyAddedAlbum>();

  const ingestTrack = (track: Track, fallbackServerName?: string) => {
    if (
      !track ||
      track.id === IDLE_EMPTY_TRACK_ID ||
      track.isLiveRadio ||
      track.source === 'podcast' ||
      track.source === 'audiobook' ||
      track.source === 'mixcloud' ||
      track.source === 'soundcloud'
    ) {
      return;
    }
    if (!isMeaningfulAlbumName(track.album)) return;

    const serverName = track.upnpServerName || fallbackServerName;
    const sourceLabel =
      track.source === 'upnp' || serverName
        ? serverName || 'Network server'
        : track.source === 'spotify'
          ? 'Spotify'
          : track.source === 'youtube-music'
            ? 'YouTube'
            : 'This device';

    const key = `${sourceLabel.toLowerCase()}::${track.album.trim().toLowerCase()}::${(track.artist || '').trim().toLowerCase()}`;
    const existing = albumMap.get(key);
    if (existing) {
      existing.tracks.push(track);
      existing.trackCount = existing.tracks.length;
      if (!existing.coverUrl && track.coverUrl) existing.coverUrl = track.coverUrl;
    } else {
      albumMap.set(key, {
        key,
        title: track.album.trim(),
        artist: track.artist || 'Unknown Artist',
        coverUrl: track.coverUrl || '',
        sourceLabel,
        qualityBadge: track.qualityBadge || track.format,
        trackCount: 1,
        tracks: [track],
      });
    }
  };

  // Traverse in reverse so newly appended tracks appear first
  for (let i = catalogTracks.length - 1; i >= 0; i -= 1) {
    ingestTrack(catalogTracks[i]);
  }
  for (const server of upnpServers) {
    for (const container of server.containers || []) {
      for (const track of container.tracks || []) {
        ingestTrack(track, server.name);
      }
    }
  }

  return Array.from(albumMap.values()).slice(0, maxAlbums);
}

/**
 * Looks up resume progress for a Mixcloud show or SoundCloud item from recentItems.
 */
export function findMixResumeProgress(
  itemId: string,
  urlOrKey: string | undefined,
  durationSeconds: number,
  recentItems: RecentPlaybackItem[] = []
): MixResumeInfo | null {
  for (const recent of recentItems) {
    const t = recent.track;
    if (!t) continue;
    const matches =
      t.id === itemId ||
      recent.collectionKey === itemId ||
      (urlOrKey && (t.mixcloudKey === urlOrKey || t.soundcloudUrl === urlOrKey || t.externalUrl === urlOrKey));
    if (!matches) continue;

    const progress = recent.progressSeconds || 0;
    const duration = durationSeconds > 0 ? durationSeconds : t.duration || 0;
    if (progress <= 5 || duration <= 0) return null;

    const percent = Math.min(100, Math.round((progress / duration) * 100));
    const remainingLabel = formatTimeRemaining(progress, duration);
    if (!remainingLabel) return null;

    return {
      progressSeconds: progress,
      durationSeconds: duration,
      percent,
      remainingLabel,
    };
  }
  return null;
}
