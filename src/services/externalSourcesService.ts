import type { Track } from '../types/media';

/**
 * SoundCloud OAuth app registration now requires a paid Artist Pro subscription.
 * Keep the SoundCloud source disabled across UI surfaces until re-enabled.
 */
export const SOUNDCLOUD_SOURCE_ENABLED = false;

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

export interface YouTubeSourceItem {
  id: string;
  videoId: string;
  playlistId?: string;
  title: string;
  artist: string;
  channelTitle: string;
  channelUrl: string;
  url: string;
  coverUrl: string;
  durationSeconds: number;
  isMusicVideo: boolean;
  publishedAt?: string;
}

export interface YouTubeCuratedFeedMeta {
  id: string;
  label: string;
}

export interface MusicVideoLookupResult {
  found: boolean;
  title: string;
  artist: string;
  youtubeVideoId?: string;
  videoUrl?: string;
  coverUrl?: string;
  externalUrl?: string;
  sourceLabel: string;
  durationSeconds?: number;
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

const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

export function isLikelyYouTubeUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (YOUTUBE_VIDEO_ID_RE.test(trimmed)) return true;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      host !== 'youtube.com' &&
      host !== 'www.youtube.com' &&
      host !== 'm.youtube.com' &&
      host !== 'music.youtube.com' &&
      host !== 'youtu.be' &&
      host !== 'www.youtu.be'
    ) {
      return false;
    }
    if (host === 'youtu.be' || host === 'www.youtu.be') {
      return parsed.pathname.split('/').filter(Boolean).length >= 1;
    }
    return (
      Boolean(parsed.searchParams.get('v')) ||
      Boolean(parsed.searchParams.get('list')) ||
      /^\/(?:embed|shorts|live|v)\/[a-zA-Z0-9_-]{11}/.test(parsed.pathname)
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

export function youtubeItemToTrack(item: YouTubeSourceItem): Track {
  return {
    id: item.id,
    title: item.title,
    artist: item.artist,
    album: item.isMusicVideo
      ? `${item.channelTitle} · Music Video`
      : item.channelTitle || 'YouTube Music',
    duration: item.durationSeconds > 0 ? item.durationSeconds : 0,
    coverUrl: item.coverUrl || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
    palette: {
      primary: '#FF0033',
      secondary: '#FF4E45',
      tertiary: '#26060D',
      glow: 'rgba(255, 0, 51, 0.42)',
    },
    source: 'youtube-music',
    qualityBadge: item.isMusicVideo ? 'YOUTUBE · VIDEO' : 'YOUTUBE MUSIC',
    sampleRate: '48 kHz',
    bitDepth: 'Opus / AAC',
    format: 'YOUTUBE',
    lrcLyrics: '',
    hasVideo: true,
    musicVideoSource: 'youtube',
    youtubeVideoId: item.videoId,
    youtubePlaylistId: item.playlistId,
    externalUrl: item.url,
    collectionKey: item.playlistId ? `youtube:list:${item.playlistId}` : item.id,
    collectionType: 'playlist',
    collectionTitle: item.title,
    collectionSubtitle: item.artist,
    collectionCoverUrl: item.coverUrl || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
    collectionTrackCount: 1,
  };
}

export interface MixcloudPublicProfile {
  username: string;
  name: string;
  url: string;
  avatarUrl: string;
  favoriteCount: number;
  followingCount: number;
  cloudcastCount: number;
}

const MIXCLOUD_PUBLIC_USERNAME_KEY = 'lyssnup_mixcloud_public_username';

export function getSavedMixcloudUsername(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(MIXCLOUD_PUBLIC_USERNAME_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveMixcloudUsername(username: string): string {
  const cleaned = username
    .trim()
    .replace(/^https?:\/\/(?:www\.|m\.)?mixcloud\.com\//i, '')
    .replace(/^@/, '')
    .split('/')[0]
    .trim();
  if (typeof window !== 'undefined') {
    try {
      if (cleaned) {
        window.localStorage.setItem(MIXCLOUD_PUBLIC_USERNAME_KEY, cleaned);
      } else {
        window.localStorage.removeItem(MIXCLOUD_PUBLIC_USERNAME_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
  return cleaned;
}

interface RawMixcloudCloudcast {
  key?: string;
  url?: string;
  name?: string;
  audio_length?: number;
  play_count?: number;
  listener_count?: number;
  created_time?: string;
  tags?: Array<{ name?: string }>;
  pictures?: Record<string, string>;
  user?: {
    name?: string;
    username?: string;
    url?: string;
  };
  cloudcasts?: RawMixcloudCloudcast[];
}

function mapRawMixcloudCloudcast(raw: RawMixcloudCloudcast): MixcloudShowItem | null {
  const key = raw.key || '';
  const url = raw.url || (key ? `https://www.mixcloud.com${key}` : '');
  const name = raw.name || '';
  if (!key || !name) return null;
  const pics = raw.pictures || {};
  const coverUrl =
    pics['640wx640h'] ||
    pics.extra_large ||
    pics.large ||
    pics['320wx320h'] ||
    pics.medium ||
    '';
  const tags = Array.isArray(raw.tags)
    ? raw.tags.map((t) => t?.name || '').filter(Boolean)
    : [];
  return {
    id: `mixcloud:${key}`,
    key,
    url,
    name,
    artist: raw.user?.name || raw.user?.username || 'Mixcloud',
    artistUsername: raw.user?.username || '',
    artistUrl: raw.user?.url || '',
    coverUrl,
    durationSeconds: typeof raw.audio_length === 'number' ? raw.audio_length : 0,
    playCount: typeof raw.play_count === 'number' ? raw.play_count : 0,
    listenerCount: typeof raw.listener_count === 'number' ? raw.listener_count : 0,
    tags,
    createdTime: raw.created_time || '',
  };
}

export async function fetchMixcloudPublicProfile(
  username: string,
  signal?: AbortSignal
): Promise<MixcloudPublicProfile> {
  const cleaned = username
    .trim()
    .replace(/^https?:\/\/(?:www\.|m\.)?mixcloud\.com\//i, '')
    .replace(/^@/, '')
    .split('/')[0]
    .trim();
  if (!cleaned) {
    throw new Error('Enter a Mixcloud username to connect.');
  }
  const res = await fetch(`https://api.mixcloud.com/${encodeURIComponent(cleaned)}/`, {
    signal,
  });
  if (!res.ok) {
    throw new Error(
      res.status === 404
        ? `Mixcloud user "${cleaned}" was not found.`
        : 'Unable to load Mixcloud profile.'
    );
  }
  const data = (await res.json()) as {
    username?: string;
    name?: string;
    url?: string;
    pictures?: Record<string, string>;
    favorite_count?: number;
    following_count?: number;
    cloudcast_count?: number;
  };
  const pics = data.pictures || {};
  return {
    username: data.username || cleaned,
    name: data.name || data.username || cleaned,
    url: data.url || `https://www.mixcloud.com/${cleaned}/`,
    avatarUrl: pics['320wx320h'] || pics.large || pics.medium || '',
    favoriteCount: typeof data.favorite_count === 'number' ? data.favorite_count : 0,
    followingCount: typeof data.following_count === 'number' ? data.following_count : 0,
    cloudcastCount: typeof data.cloudcast_count === 'number' ? data.cloudcast_count : 0,
  };
}

export async function fetchMixcloudPublicCollection(
  username: string,
  collection: 'favorites' | 'listens' | 'feed' | 'cloudcasts',
  limit = 16,
  signal?: AbortSignal
): Promise<MixcloudShowItem[]> {
  const cleaned = username.trim();
  if (!cleaned) return [];
  const res = await fetch(
    `https://api.mixcloud.com/${encodeURIComponent(cleaned)}/${collection}/?limit=${limit}`,
    { signal }
  );
  if (!res.ok) {
    throw new Error(`Unable to load Mixcloud ${collection} for ${cleaned}.`);
  }
  const body = (await res.json()) as { data?: RawMixcloudCloudcast[] };
  const items = Array.isArray(body.data) ? body.data : [];
  const flattened: RawMixcloudCloudcast[] = [];
  for (const entry of items) {
    if (Array.isArray(entry.cloudcasts) && entry.cloudcasts.length > 0) {
      flattened.push(...entry.cloudcasts);
    } else {
      flattened.push(entry);
    }
  }
  const seen = new Set<string>();
  const mapped: MixcloudShowItem[] = [];
  for (const raw of flattened) {
    const show = mapRawMixcloudCloudcast(raw);
    if (show && !seen.has(show.id)) {
      seen.add(show.id);
      mapped.push(show);
    }
  }
  return mapped;
}

export async function fetchMixcloudDiscover(
  genre: string,
  limit = 12,
  signal?: AbortSignal
): Promise<{ shows: MixcloudShowItem[]; genres: MixcloudGenreOption[] }> {
  try {
    const res = await fetch(
      `/api/sources/mixcloud/discover?genre=${encodeURIComponent(genre)}&limit=${limit}`,
      { signal }
    );
    const body = (await res.json()) as {
      shows?: MixcloudShowItem[];
      genres?: MixcloudGenreOption[];
      error?: string;
    };
    if (res.ok && Array.isArray(body.shows) && body.shows.length > 0) {
      return {
        shows: body.shows,
        genres: Array.isArray(body.genres) ? body.genres : MIXCLOUD_FALLBACK_GENRES,
      };
    }
  } catch {
    // Fall back to direct free Mixcloud public API below
  }

  const directUrl = genre
    ? `https://api.mixcloud.com/discover/${encodeURIComponent(genre)}/?limit=${limit}`
    : `https://api.mixcloud.com/popular/?limit=${limit}`;
  const directRes = await fetch(directUrl, { signal });
  if (!directRes.ok) {
    throw new Error('Unable to load Mixcloud shows');
  }
  const directBody = (await directRes.json()) as { data?: RawMixcloudCloudcast[] };
  const shows = (Array.isArray(directBody.data) ? directBody.data : [])
    .map(mapRawMixcloudCloudcast)
    .filter((item): item is MixcloudShowItem => item !== null);
  return {
    shows,
    genres: MIXCLOUD_FALLBACK_GENRES,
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
    {
      signal,
      credentials: 'include',
      headers: buildExternalSessionHeaders('soundcloud'),
    }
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

export async function fetchCuratedYouTube(
  feedId = 'npr-tiny-desk',
  signal?: AbortSignal
): Promise<{
  feedId: string;
  feeds: YouTubeCuratedFeedMeta[];
  items: YouTubeSourceItem[];
  youtubeApiKeyConfigured: boolean;
}> {
  const res = await fetch(
    `/api/sources/youtube/curated?feed=${encodeURIComponent(feedId)}`,
    { signal }
  );
  const body = (await res.json()) as {
    feedId?: string;
    feeds?: YouTubeCuratedFeedMeta[];
    items?: YouTubeSourceItem[];
    youtubeApiKeyConfigured?: boolean;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(body.error || 'Unable to load curated YouTube music videos');
  }
  return {
    feedId: body.feedId || feedId,
    feeds: Array.isArray(body.feeds) ? body.feeds : [],
    items: Array.isArray(body.items) ? body.items : [],
    youtubeApiKeyConfigured: Boolean(body.youtubeApiKeyConfigured),
  };
}

export async function resolveYouTubeUrl(
  url: string,
  signal?: AbortSignal
): Promise<{ items: YouTubeSourceItem[]; isPlaylist: boolean }> {
  const res = await fetch(
    `/api/sources/youtube/resolve?url=${encodeURIComponent(url)}`,
    { signal }
  );
  const body = (await res.json()) as {
    items?: YouTubeSourceItem[];
    isPlaylist?: boolean;
    error?: string;
  };
  if (!res.ok || !Array.isArray(body.items) || body.items.length === 0) {
    throw new Error(body.error || 'Could not resolve YouTube or YouTube Music URL');
  }
  return {
    items: body.items,
    isPlaylist: Boolean(body.isPlaylist),
  };
}

export async function searchYouTubeMusic(
  query: string,
  mode: 'music' | 'video' = 'music',
  signal?: AbortSignal
): Promise<{
  configured: boolean;
  items: YouTubeSourceItem[];
  videoItems: MusicVideoLookupResult[];
}> {
  const res = await fetch(
    `/api/sources/youtube/search?q=${encodeURIComponent(query)}&mode=${encodeURIComponent(mode)}`,
    { signal }
  );
  const body = (await res.json()) as {
    configured?: boolean;
    items?: YouTubeSourceItem[];
    videoItems?: MusicVideoLookupResult[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(body.error || 'Unable to search YouTube Music');
  }
  return {
    configured: Boolean(body.configured),
    items: Array.isArray(body.items) ? body.items : [],
    videoItems: Array.isArray(body.videoItems) ? body.videoItems : [],
  };
}

export async function lookupOfficialMusicVideo(
  artist: string,
  title: string,
  signal?: AbortSignal
): Promise<MusicVideoLookupResult> {
  const res = await fetch(
    `/api/sources/music-videos/lookup?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}`,
    { signal }
  );
  const body = (await res.json()) as MusicVideoLookupResult;
  if (!res.ok) {
    return {
      found: false,
      title,
      artist,
      sourceLabel: 'Music video lookup unavailable',
    };
  }
  return body;
}

export type ExternalAuthProvider = 'mixcloud' | 'soundcloud';

export type MixcloudLibrarySection =
  | 'feed'
  | 'favorites'
  | 'listen-later'
  | 'cloudcasts';

export type SoundCloudLibrarySection = 'likes' | 'playlists' | 'tracks';

export interface ExternalAuthUser {
  id: string;
  username: string;
  displayName: string;
  profileUrl: string;
  avatarUrl: string;
}

export interface ExternalProviderAuthState {
  configured: boolean;
  redirectUri: string;
  developerPortalUrl: string;
  connected: boolean;
  user: ExternalAuthUser | null;
}

export interface ExternalAuthStatusBundle {
  mixcloud: ExternalProviderAuthState;
  soundcloud: ExternalProviderAuthState;
}

// Held strictly in JS memory (never localStorage/sessionStorage)
const inMemoryExternalSessionTokens: Record<ExternalAuthProvider, string | null> = {
  mixcloud: null,
  soundcloud: null,
};

function buildExternalSessionHeaders(provider: ExternalAuthProvider): Record<string, string> {
  const token = inMemoryExternalSessionTokens[provider];
  if (!token) return {};
  return provider === 'mixcloud'
    ? { 'X-Mixcloud-Session': token }
    : { 'X-SoundCloud-Session': token };
}

export class ExternalOAuthSetupRequiredError extends Error {
  readonly provider: ExternalAuthProvider;
  readonly redirectUri: string;

  constructor(provider: ExternalAuthProvider, message: string, redirectUri: string) {
    super(message);
    this.name = 'ExternalOAuthSetupRequiredError';
    this.provider = provider;
    this.redirectUri = redirectUri;
  }
}

export class ExternalAuthExpiredError extends Error {
  readonly provider: ExternalAuthProvider;

  constructor(provider: ExternalAuthProvider, message: string) {
    super(message);
    this.name = 'ExternalAuthExpiredError';
    this.provider = provider;
  }
}

export async function fetchExternalAuthStatus(
  signal?: AbortSignal
): Promise<ExternalAuthStatusBundle> {
  const res = await fetch('/api/sources/auth/status', {
    signal,
    credentials: 'include',
    headers: {
      ...buildExternalSessionHeaders('mixcloud'),
      ...buildExternalSessionHeaders('soundcloud'),
    },
  });
  const body = (await res.json()) as {
    mixcloud?: ExternalProviderAuthState & { sessionToken?: string | null };
    soundcloud?: ExternalProviderAuthState & { sessionToken?: string | null };
    error?: string;
  };
  if (!res.ok || !body.mixcloud || !body.soundcloud) {
    throw new Error(body.error || 'Unable to load account connection status');
  }
  if (body.mixcloud.connected && body.mixcloud.sessionToken) {
    inMemoryExternalSessionTokens.mixcloud = body.mixcloud.sessionToken;
  } else if (!body.mixcloud.connected) {
    inMemoryExternalSessionTokens.mixcloud = null;
  }
  if (body.soundcloud.connected && body.soundcloud.sessionToken) {
    inMemoryExternalSessionTokens.soundcloud = body.soundcloud.sessionToken;
  } else if (!body.soundcloud.connected) {
    inMemoryExternalSessionTokens.soundcloud = null;
  }

  return {
    mixcloud: {
      configured: body.mixcloud.configured,
      redirectUri: body.mixcloud.redirectUri,
      developerPortalUrl: body.mixcloud.developerPortalUrl,
      connected: body.mixcloud.connected,
      user: body.mixcloud.user,
    },
    soundcloud: {
      configured: body.soundcloud.configured,
      redirectUri: body.soundcloud.redirectUri,
      developerPortalUrl: body.soundcloud.developerPortalUrl,
      connected: body.soundcloud.connected,
      user: body.soundcloud.user,
    },
  };
}

export async function signInWithExternalProvider(
  provider: ExternalAuthProvider
): Promise<ExternalAuthUser> {
  const urlRes = await fetch(`/api/sources/auth/${provider}/url`, {
    credentials: 'include',
  });
  const urlData = (await urlRes.json()) as {
    url?: string;
    pollToken?: string;
    redirectUri?: string;
    notConfigured?: boolean;
    error?: string;
  };

  if (!urlRes.ok || !urlData.url) {
    if (urlData.notConfigured) {
      throw new ExternalOAuthSetupRequiredError(
        provider,
        urlData.error || `${provider} OAuth is not configured on the server yet.`,
        urlData.redirectUri || `${window.location.origin}/api/sources/auth/${provider}/callback`
      );
    }
    throw new Error(urlData.error || `Unable to start ${provider} sign-in.`);
  }

  const popup = window.open(
    urlData.url,
    `verlune_${provider}_oauth`,
    'width=600,height=720,menubar=no,toolbar=no,status=no'
  );
  if (!popup) {
    throw new Error(
      'Pop-up window was blocked. Please allow pop-ups for this site and click Sign In again.'
    );
  }

  const pollToken = urlData.pollToken || '';

  return new Promise<ExternalAuthUser>((resolve, reject) => {
    let settled = false;
    let pollTimer: number | null = null;
    let closeCheckTimer: number | null = null;
    let timeoutTimer: number | null = null;
    let bc: BroadcastChannel | null = null;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (closeCheckTimer !== null) window.clearInterval(closeCheckTimer);
      if (timeoutTimer !== null) window.clearTimeout(timeoutTimer);
      if (bc) {
        try {
          bc.close();
        } catch {
          // ignore
        }
        bc = null;
      }
    };

    const finishSuccess = (user: ExternalAuthUser, sessionToken?: string | null) => {
      if (settled) return;
      settled = true;
      if (sessionToken) {
        inMemoryExternalSessionTokens[provider] = sessionToken;
      }
      cleanup();
      resolve(user);
    };

    const finishError = (msg: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(msg));
    };

    const handlePayload = (data: unknown) => {
      if (!data || typeof data !== 'object') return;
      const payload = data as {
        type?: string;
        provider?: string;
        sessionToken?: string;
        user?: ExternalAuthUser;
        error?: string;
      };
      if (payload.provider !== provider) return;
      if (payload.type === 'VERLUNE_EXTERNAL_OAUTH_SUCCESS' && payload.user) {
        finishSuccess(payload.user, payload.sessionToken ?? null);
      } else if (payload.type === 'VERLUNE_EXTERNAL_OAUTH_ERROR') {
        finishError(payload.error || 'Authentication failed.');
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source && popup && event.source !== popup) return;
      handlePayload(event.data);
    };

    window.addEventListener('message', onMessage);

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('verlune_external_oauth');
        bc.onmessage = (event) => handlePayload(event.data);
      } catch {
        // ignore unsupported BroadcastChannel
      }
    }

    const checkStatusOnce = async () => {
      if (settled || !pollToken) return false;
      try {
        const statusRes = await fetch(
          `/api/sources/auth/${provider}/auth-status?pollToken=${encodeURIComponent(pollToken)}`,
          { credentials: 'include' }
        );
        if (!statusRes.ok) return false;
        const body = (await statusRes.json()) as {
          status?: string;
          sessionToken?: string;
          user?: ExternalAuthUser;
          error?: string;
        };
        if (body.status === 'success' && body.user) {
          finishSuccess(body.user, body.sessionToken ?? null);
          return true;
        }
        if (body.status === 'error') {
          finishError(body.error || 'Authentication failed.');
          return true;
        }
      } catch {
        // transient polling error
      }
      return false;
    };

    pollTimer = window.setInterval(() => {
      void checkStatusOnce();
    }, 1000);

    closeCheckTimer = window.setInterval(() => {
      if (settled) return;
      let isClosed = false;
      try {
        isClosed = popup.closed;
      } catch {
        isClosed = false;
      }
      if (isClosed) {
        void checkStatusOnce().then((resolved) => {
          if (resolved || settled) return;
          void fetchExternalAuthStatus()
            .then((bundle) => {
              const state = bundle[provider];
              if (state.connected && state.user) {
                finishSuccess(state.user);
              } else {
                finishError('Sign-in popup was closed before completing authorization.');
              }
            })
            .catch(() => {
              finishError('Sign-in popup was closed before completing authorization.');
            });
        });
      }
    }, 400);

    timeoutTimer = window.setTimeout(() => {
      finishError('Sign-in timed out. Please try again.');
    }, 180_000);
  });
}

export async function signOutExternalProvider(provider: ExternalAuthProvider): Promise<void> {
  const headers = buildExternalSessionHeaders(provider);
  inMemoryExternalSessionTokens[provider] = null;
  const res = await fetch(`/api/sources/auth/${provider}/logout`, {
    method: 'POST',
    credentials: 'include',
    headers,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Unable to sign out of ${provider}`);
  }
}

export async function fetchMixcloudUserLibrary(
  section: MixcloudLibrarySection,
  signal?: AbortSignal
): Promise<MixcloudShowItem[]> {
  const res = await fetch(
    `/api/sources/auth/mixcloud/library?section=${encodeURIComponent(section)}`,
    {
      signal,
      credentials: 'include',
      headers: buildExternalSessionHeaders('mixcloud'),
    }
  );
  const body = (await res.json()) as { shows?: MixcloudShowItem[]; error?: string };
  if (res.status === 401) {
    inMemoryExternalSessionTokens.mixcloud = null;
    throw new ExternalAuthExpiredError(
      'mixcloud',
      body.error || 'Mixcloud session expired. Please sign in again.'
    );
  }
  if (!res.ok) {
    throw new Error(body.error || 'Unable to load Mixcloud account library');
  }
  return Array.isArray(body.shows) ? body.shows : [];
}

export async function fetchSoundCloudUserLibrary(
  section: SoundCloudLibrarySection,
  signal?: AbortSignal
): Promise<SoundCloudSourceItem[]> {
  const res = await fetch(
    `/api/sources/auth/soundcloud/library?section=${encodeURIComponent(section)}`,
    {
      signal,
      credentials: 'include',
      headers: buildExternalSessionHeaders('soundcloud'),
    }
  );
  const body = (await res.json()) as { items?: SoundCloudSourceItem[]; error?: string };
  if (res.status === 401) {
    inMemoryExternalSessionTokens.soundcloud = null;
    throw new ExternalAuthExpiredError(
      'soundcloud',
      body.error || 'SoundCloud session expired. Please sign in again.'
    );
  }
  if (!res.ok) {
    throw new Error(body.error || 'Unable to load SoundCloud account library');
  }
  return Array.isArray(body.items) ? body.items : [];
}

