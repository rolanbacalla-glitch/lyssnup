import type { Track } from '../types/media';

export interface MixcloudGenreOption {
  slug: string;
  label: string;
}

export interface MixcloudShowItem {
  id: string;
  key: string;
  url: string;
  name: string;
  artist: string;
  artistUsername: string;
  artistUrl: string;
  coverUrl: string;
  durationSeconds: number;
  playCount: number;
  listenerCount: number;
  tags: string[];
  createdTime: string;
}

export interface SoundCloudSourceItem {
  id: string;
  title: string;
  artist: string;
  authorUrl: string;
  permalinkUrl: string;
  coverUrl: string;
  description: string;
  durationSeconds: number;
  genre: string;
  isPlaylist: boolean;
}

export const MIXCLOUD_FALLBACK_GENRES: MixcloudGenreOption[] = [
  { slug: 'deep-house', label: 'Deep House' },
  { slug: 'ambient', label: 'Ambient' },
  { slug: 'jazz', label: 'Jazz' },
  { slug: 'electronic', label: 'Electronic' },
  { slug: 'techno', label: 'Techno' },
  { slug: 'soul', label: 'Soul & Funk' },
  { slug: 'chillout', label: 'Chillout' },
  { slug: 'hip-hop', label: 'Hip-Hop & Beats' },
];

export function isLikelySoundCloudUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return (
      (host === 'soundcloud.com' ||
        host === 'www.soundcloud.com' ||
        host === 'm.soundcloud.com' ||
        host === 'on.soundcloud.com') &&
      parsed.pathname.length > 1
    );
  } catch {
    return false;
  }
}

export function isLikelyMixcloudUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const segs = parsed.pathname.split('/').filter(Boolean);
    return (
      (host === 'mixcloud.com' ||
        host === 'www.mixcloud.com' ||
        host === 'm.mixcloud.com') &&
      segs.length >= 2
    );
  } catch {
    return false;
  }
}

export function mixcloudShowToTrack(show: MixcloudShowItem): Track {
  const subtitle = show.tags.length > 0 ? show.tags.slice(0, 2).join(' · ') : 'Mixcloud DJ Show';
  return {
    id: show.id,
    title: show.name,
    artist: show.artist,
    album: subtitle,
    duration: show.durationSeconds > 0 ? show.durationSeconds : 0,
    coverUrl: show.coverUrl,
    palette: {
      primary: '#5000FF',
      secondary: '#27C5FF',
      tertiary: '#12183B',
      glow: 'rgba(80, 0, 255, 0.42)',
    },
    source: 'mixcloud',
    qualityBadge: 'MIXCLOUD · STREAM',
    sampleRate: '44.1 kHz',
    bitDepth: 'AAC Stream',
    format: 'MIXCLOUD',
    lrcLyrics: '',
    mixcloudKey: show.key,
    externalUrl: show.url,
    collectionKey: show.id,
    collectionType: 'playlist',
    collectionTitle: show.name,
    collectionSubtitle: show.artist,
    collectionCoverUrl: show.coverUrl,
    collectionTrackCount: 1,
  };
}

export function soundCloudItemToTrack(item: SoundCloudSourceItem): Track {
  return {
    id: item.id,
    title: item.title,
    artist: item.artist,
    album: item.isPlaylist ? 'SoundCloud Playlist / Set' : item.genre || 'SoundCloud',
    duration: item.durationSeconds > 0 ? item.durationSeconds : 0,
    coverUrl: item.coverUrl,
    palette: {
      primary: '#FF5500',
      secondary: '#FF8800',
      tertiary: '#281105',
      glow: 'rgba(255, 85, 0, 0.42)',
    },
    source: 'soundcloud',
    qualityBadge: item.isPlaylist ? 'SOUNDCLOUD · SET' : 'SOUNDCLOUD · STREAM',
    sampleRate: '44.1 kHz',
    bitDepth: 'AAC / OPUS',
    format: 'SOUNDCLOUD',
    lrcLyrics: '',
    soundcloudUrl: item.permalinkUrl,
    externalUrl: item.permalinkUrl,
    collectionKey: item.id,
    collectionType: 'playlist',
    collectionTitle: item.title,
    collectionSubtitle: item.artist,
    collectionCoverUrl: item.coverUrl,
    collectionTrackCount: 1,
  };
}

export async function fetchMixcloudDiscover(
  genre: string,
  limit = 12,
  signal?: AbortSignal
): Promise<{ shows: MixcloudShowItem[]; genres: MixcloudGenreOption[] }> {
  const res = await fetch(
    `/api/sources/mixcloud/discover?genre=${encodeURIComponent(genre)}&limit=${limit}`,
    { signal }
  );
  const body = (await res.json()) as {
    shows?: MixcloudShowItem[];
    genres?: MixcloudGenreOption[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(body.error || 'Unable to load Mixcloud shows');
  }
  return {
    shows: Array.isArray(body.shows) ? body.shows : [],
    genres: Array.isArray(body.genres) ? body.genres : MIXCLOUD_FALLBACK_GENRES,
  };
}

export async function searchMixcloudShows(
  query: string,
  limit = 12,
  signal?: AbortSignal
): Promise<{ shows: MixcloudShowItem[]; genres: MixcloudGenreOption[] }> {
  const res = await fetch(
    `/api/sources/mixcloud/search?q=${encodeURIComponent(query)}&limit=${limit}`,
    { signal }
  );
  const body = (await res.json()) as {
    shows?: MixcloudShowItem[];
    genres?: MixcloudGenreOption[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(body.error || 'Unable to search Mixcloud');
  }
  return {
    shows: Array.isArray(body.shows) ? body.shows : [],
    genres: Array.isArray(body.genres) ? body.genres : MIXCLOUD_FALLBACK_GENRES,
  };
}

export async function resolveMixcloudUrl(
  url: string,
  signal?: AbortSignal
): Promise<MixcloudShowItem> {
  const res = await fetch(
    `/api/sources/mixcloud/resolve?url=${encodeURIComponent(url)}`,
    { signal }
  );
  const body = (await res.json()) as { show?: MixcloudShowItem; error?: string };
  if (!res.ok || !body.show) {
    throw new Error(body.error || 'Could not resolve Mixcloud show URL');
  }
  return body.show;
}

export async function fetchCuratedSoundCloud(signal?: AbortSignal): Promise<{
  items: SoundCloudSourceItem[];
  officialSearchEnabled: boolean;
}> {
  const res = await fetch('/api/sources/soundcloud/curated', { signal });
  const body = (await res.json()) as {
    items?: SoundCloudSourceItem[];
    officialSearchEnabled?: boolean;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(body.error || 'Unable to load SoundCloud curated streams');
  }
  return {
    items: Array.isArray(body.items) ? body.items : [],
    officialSearchEnabled: Boolean(body.officialSearchEnabled),
  };
}

export async function resolveSoundCloudUrl(
  url: string,
  signal?: AbortSignal
): Promise<SoundCloudSourceItem> {
  const res = await fetch(
    `/api/sources/soundcloud/resolve?url=${encodeURIComponent(url)}`,
    { signal }
  );
  const body = (await res.json()) as { item?: SoundCloudSourceItem; error?: string };
  if (!res.ok || !body.item) {
    throw new Error(body.error || 'Could not resolve SoundCloud URL');
  }
  return body.item;
}

export async function searchSoundCloudCatalog(
  query: string,
  signal?: AbortSignal
): Promise<{ configured: boolean; items: SoundCloudSourceItem[] }> {
  const res = await fetch(
    `/api/sources/soundcloud/search?q=${encodeURIComponent(query)}`,
    { signal }
  );
  const body = (await res.json()) as {
    configured?: boolean;
    items?: SoundCloudSourceItem[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(body.error || 'Unable to search SoundCloud catalog');
  }
  return {
    configured: Boolean(body.configured),
    items: Array.isArray(body.items) ? body.items : [],
  };
}
