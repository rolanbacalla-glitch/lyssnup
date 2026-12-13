import express from 'express';
import { assertSafeExternalStreamUrl } from './networkSafety.ts';
import { getValidSoundCloudUserAccessToken } from './externalAuth.ts';

export interface NormalizedMixcloudShow {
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

export interface NormalizedSoundCloudItem {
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
  embedHtml?: string;
}

export interface NormalizedYouTubeItem {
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

const SOUNDCLOUD_ALLOWED_HOSTS = new Set([
  'soundcloud.com',
  'www.soundcloud.com',
  'm.soundcloud.com',
  'on.soundcloud.com',
]);

const MIXCLOUD_ALLOWED_HOSTS = new Set([
  'mixcloud.com',
  'www.mixcloud.com',
  'm.mixcloud.com',
]);

export const YOUTUBE_ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
]);
export const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
export const YOUTUBE_PLAYLIST_ID_RE = /^[a-zA-Z0-9_-]{2,64}$/;

export function parseIsoDurationSeconds(iso: unknown): number {
  if (typeof iso !== 'string') return 0;
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso.trim());
  if (!m) return 0;
  const h = m[1] ? Number.parseInt(m[1], 10) : 0;
  const min = m[2] ? Number.parseInt(m[2], 10) : 0;
  const s = m[3] ? Number.parseInt(m[3], 10) : 0;
  return h * 3600 + min * 60 + s;
}

export function splitArtistAndTrackTitle(
  rawTitle: string,
  fallbackChannel: string
): { artist: string; title: string } {
  const cleaned = rawTitle
    .replace(/\s*[\[(](?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|hd|4k)[\])]/gi, '')
    .trim();
  const sepMatch = /^([^–—-]{2,60})\s+[-–—]\s+(.{2,140})$/.exec(cleaned);
  if (sepMatch) {
    return {
      artist: sepMatch[1].trim(),
      title: sepMatch[2].trim(),
    };
  }
  const cleanChannel = fallbackChannel
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .trim();
  return {
    artist: cleanChannel || 'YouTube Music',
    title: cleaned || rawTitle || 'YouTube Track',
  };
}

export function parseYouTubeUrlInput(
  rawInput: string
): { videoId?: string; playlistId?: string; canonicalUrl: string } {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error('Please paste a valid YouTube or YouTube Music URL.');
  }
  if (YOUTUBE_VIDEO_ID_RE.test(trimmed)) {
    return {
      videoId: trimmed,
      canonicalUrl: `https://www.youtube.com/watch?v=${trimmed}`,
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      'Invalid URL format. Paste a music.youtube.com, youtube.com, or youtu.be link.'
    );
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS YouTube URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URLs are not permitted.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_ALLOWED_HOSTS.has(host)) {
    throw new Error('URL must belong to music.youtube.com, youtube.com, or youtu.be.');
  }

  let videoId: string | undefined;
  let playlistId: string | undefined;

  const listParam = parsed.searchParams.get('list')?.trim() || '';
  if (listParam && YOUTUBE_PLAYLIST_ID_RE.test(listParam)) {
    playlistId = listParam;
  }

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
    if (YOUTUBE_VIDEO_ID_RE.test(seg)) videoId = seg;
  } else {
    const vParam = parsed.searchParams.get('v')?.trim() || '';
    if (YOUTUBE_VIDEO_ID_RE.test(vParam)) {
      videoId = vParam;
    } else {
      const pathMatch = /^\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]{11})/.exec(
        parsed.pathname
      );
      if (pathMatch && YOUTUBE_VIDEO_ID_RE.test(pathMatch[1])) {
        videoId = pathMatch[1];
      }
    }
  }

  if (!videoId && !playlistId) {
    throw new Error(
      'Could not find a valid YouTube video or playlist ID in that link.'
    );
  }

  return {
    videoId,
    playlistId,
    canonicalUrl: videoId
      ? `https://www.youtube.com/watch?v=${videoId}`
      : `https://www.youtube.com/playlist?list=${playlistId}`,
  };
}

export const MIXCLOUD_DISCOVER_GENRES: Array<{ slug: string; label: string }> = [
  { slug: 'deep-house', label: 'Deep House' },
  { slug: 'ambient', label: 'Ambient' },
  { slug: 'jazz', label: 'Jazz' },
  { slug: 'electronic', label: 'Electronic' },
  { slug: 'techno', label: 'Techno' },
  { slug: 'soul', label: 'Soul & Funk' },
  { slug: 'chillout', label: 'Chillout' },
  { slug: 'hip-hop', label: 'Hip-Hop & Beats' },
];

const CURATED_SOUNDCLOUD_SEEDS: Array<{
  url: string;
  fallbackTitle: string;
  fallbackArtist: string;
  genre: string;
  isPlaylist: boolean;
}> = [
  {
    url: 'https://soundcloud.com/forss/flickermood',
    fallbackTitle: 'Flickermood',
    fallbackArtist: 'Forss',
    genre: 'Electronic',
    isPlaylist: false,
  },
  {
    url: 'https://soundcloud.com/forss/sets/soulhack',
    fallbackTitle: 'Soulhack (Full Album Set)',
    fallbackArtist: 'Forss',
    genre: 'Electronic · Set',
    isPlaylist: true,
  },
  {
    url: 'https://soundcloud.com/jonhopkins/emerald-rush',
    fallbackTitle: 'Emerald Rush',
    fallbackArtist: 'Jon Hopkins',
    genre: 'Ambient Electronic',
    isPlaylist: false,
  },
  {
    url: 'https://soundcloud.com/tycho/tycho-awake',
    fallbackTitle: 'Awake',
    fallbackArtist: 'Tycho',
    genre: 'Ambient Synth',
    isPlaylist: false,
  },
  {
    url: 'https://soundcloud.com/bonobo/cirrus',
    fallbackTitle: 'Cirrus',
    fallbackArtist: 'Bonobo',
    genre: 'Downtempo',
    isPlaylist: false,
  },
  {
    url: 'https://soundcloud.com/nts-latest',
    fallbackTitle: 'NTS Radio Archive & Mixes',
    fallbackArtist: 'NTS Radio',
    genre: 'Curated Mixes',
    isPlaylist: true,
  },
];

interface CachedEntry<T> {
  value: T;
  expiresAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const CURATED_CACHE_TTL_MS = 30 * 60 * 1000;
const mixcloudCache = new Map<string, CachedEntry<NormalizedMixcloudShow[]>>();
let curatedSoundCloudCache: CachedEntry<NormalizedSoundCloudItem[]> | null = null;
let soundCloudTokenCache: { accessToken: string; expiresAt: number } | null = null;

function setBoundedCache<T>(map: Map<string, CachedEntry<T>>, key: string, value: T, ttlMs: number): void {
  if (map.size >= 64) {
    const oldestKey = map.keys().next().value;
    if (oldestKey) map.delete(oldestKey);
  }
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function sanitizeHttpsMediaUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export function normalizeSoundCloudUrlSync(rawUrl: string): URL {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) {
    throw new Error('Please provide a valid SoundCloud URL.');
  }
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format. Paste a full https://soundcloud.com/... link.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS SoundCloud URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URLs are not permitted.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!SOUNDCLOUD_ALLOWED_HOSTS.has(hostname)) {
    throw new Error('URL must point to soundcloud.com (or m./on.soundcloud.com).');
  }
  if (!parsed.pathname || parsed.pathname === '/') {
    throw new Error('Paste a specific SoundCloud track, playlist/set, or artist URL.');
  }
  parsed.protocol = 'https:';
  return parsed;
}

export async function validateSafeSoundCloudUrl(rawUrl: string): Promise<URL> {
  const parsed = normalizeSoundCloudUrlSync(rawUrl);
  await assertSafeExternalStreamUrl(parsed.toString());
  return parsed;
}

export function normalizeMixcloudUrlSync(rawUrl: string): URL {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) {
    throw new Error('Please provide a valid Mixcloud URL.');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format. Paste a full https://www.mixcloud.com/... link.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS Mixcloud URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URLs are not permitted.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!MIXCLOUD_ALLOWED_HOSTS.has(hostname)) {
    throw new Error('URL must point to mixcloud.com.');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const segments = cleanPath.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new Error('Paste a full Mixcloud show URL (e.g. https://www.mixcloud.com/artist/show-name/).');
  }
  parsed.protocol = 'https:';
  return parsed;
}

function pickBestMixcloudPicture(pictures: Record<string, unknown> | undefined): string {
  if (!pictures || typeof pictures !== 'object') return '';
  const preferredKeys = ['extra_large', '640wx640h', 'large', '320wx320h', 'medium'];
  for (const key of preferredKeys) {
    const safe = sanitizeHttpsMediaUrl(pictures[key]);
    if (safe) return safe;
  }
  return '';
}

export function normalizeMixcloudCloudcast(raw: unknown): NormalizedMixcloudShow | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const key = typeof item.key === 'string' ? item.key.trim() : '';
  const name = typeof item.name === 'string' ? item.name.trim() : '';
  if (!key || !key.startsWith('/') || !name) return null;

  const url =
    sanitizeHttpsMediaUrl(item.url) || `https://www.mixcloud.com${key}`;
  const user =
    item.user && typeof item.user === 'object'
      ? (item.user as Record<string, unknown>)
      : {};
  const artist =
    (typeof user.name === 'string' && user.name.trim()) ||
    (typeof user.username === 'string' && user.username.trim()) ||
    'Mixcloud DJ';
  const artistUsername =
    typeof user.username === 'string' ? user.username.trim() : '';
  const artistUrl = sanitizeHttpsMediaUrl(user.url);
  const coverUrl =
    pickBestMixcloudPicture(item.pictures as Record<string, unknown> | undefined) ||
    pickBestMixcloudPicture(user.pictures as Record<string, unknown> | undefined);

  const durationSeconds =
    typeof item.audio_length === 'number' && Number.isFinite(item.audio_length)
      ? Math.max(0, Math.round(item.audio_length))
      : 0;
  const playCount =
    typeof item.play_count === 'number' && Number.isFinite(item.play_count)
      ? Math.max(0, Math.round(item.play_count))
      : 0;
  const listenerCount =
    typeof item.listener_count === 'number' && Number.isFinite(item.listener_count)
      ? Math.max(0, Math.round(item.listener_count))
      : 0;

  const rawTags = Array.isArray(item.tags) ? item.tags : [];
  const tags: string[] = [];
  for (const tag of rawTags) {
    if (tag && typeof tag === 'object') {
      const tagName = (tag as Record<string, unknown>).name;
      if (typeof tagName === 'string' && tagName.trim()) {
        tags.push(tagName.trim());
      }
    }
    if (tags.length >= 4) break;
  }

  return {
    id: `mixcloud:${key}`,
    key,
    url,
    name,
    artist,
    artistUsername,
    artistUrl,
    coverUrl,
    durationSeconds,
    playCount,
    listenerCount,
    tags,
    createdTime: typeof item.created_time === 'string' ? item.created_time : '',
  };
}

function cleanOEmbedTitle(rawTitle: unknown, authorName: string): string {
  const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
  if (!title) return 'SoundCloud Stream';
  if (authorName) {
    const suffix = ` by ${authorName}`;
    if (title.toLowerCase().endsWith(suffix.toLowerCase()) && title.length > suffix.length + 1) {
      return title.slice(0, title.length - suffix.length).trim();
    }
  }
  return title;
}

export function upgradeSoundCloudArtwork(rawUrl: string): string {
  const safe = sanitizeHttpsMediaUrl(rawUrl);
  if (!safe) return '';
  // SoundCloud thumbnails frequently use -t500x500 or -large; leave valid URLs intact
  return safe.replace('-large.', '-t500x500.');
}

async function fetchJsonWithTimeout(url: string, init?: RequestInit, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'User-Agent': 'Verlune/1.0 (Spatial Web Media Player)',
        Accept: 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function resolveSoundCloudViaOEmbed(
  targetUrl: string,
  genreHint = 'SoundCloud'
): Promise<NormalizedSoundCloudItem> {
  const oembedUrl = `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(targetUrl)}`;
  const res = await fetchJsonWithTimeout(oembedUrl);
  if (res.status === 404) {
    throw new Error('SoundCloud track or playlist was not found (404).');
  }
  if (res.status === 403 || res.status === 401) {
    throw new Error('This SoundCloud item does not allow embedded playback.');
  }
  if (!res.ok) {
    throw new Error(`SoundCloud oEmbed returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  const artist =
    (typeof data.author_name === 'string' && data.author_name.trim()) || 'SoundCloud Creator';
  const title = cleanOEmbedTitle(data.title, artist);
  const parsedTarget = new URL(targetUrl);
  const cleanPath = parsedTarget.pathname.replace(/\/+$/, '');
  const segments = cleanPath.split('/').filter(Boolean);
  const isPlaylist = cleanPath.includes('/sets/') || segments.length <= 1;

  return {
    id: `soundcloud:${parsedTarget.hostname}${cleanPath}`,
    title,
    artist,
    authorUrl: sanitizeHttpsMediaUrl(data.author_url),
    permalinkUrl: targetUrl,
    coverUrl: upgradeSoundCloudArtwork(typeof data.thumbnail_url === 'string' ? data.thumbnail_url : ''),
    description:
      typeof data.description === 'string' ? data.description.slice(0, 260).trim() : '',
    durationSeconds: 0,
    genre: genreHint,
    isPlaylist,
  };
}

function hasOfficialSoundCloudCreds(): boolean {
  return Boolean(
    process.env.SOUNDCLOUD_CLIENT_ID?.trim() &&
      process.env.SOUNDCLOUD_CLIENT_SECRET?.trim()
  );
}

async function getOfficialSoundCloudToken(): Promise<string> {
  if (soundCloudTokenCache && soundCloudTokenCache.expiresAt > Date.now() + 30_000) {
    return soundCloudTokenCache.accessToken;
  }
  const clientId = process.env.SOUNDCLOUD_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.SOUNDCLOUD_CLIENT_SECRET?.trim() || '';
  if (!clientId || !clientSecret) {
    throw new Error('SoundCloud developer credentials not configured');
  }
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetchJsonWithTimeout('https://secure.soundcloud.com/oauth/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'client_credentials' }).toString(),
  });
  if (!res.ok) {
    throw new Error(`SoundCloud token request returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('SoundCloud token missing access_token');
  }
  const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
  soundCloudTokenCache = {
    accessToken: data.access_token,
    expiresAt: Date.now() + Math.max(60, expiresInSec) * 1000,
  };
  return data.access_token;
}

export function createSourcesRouter(): express.Router {
  const router = express.Router();

  // Mixcloud Public Search
  router.get('/sources/mixcloud/search', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const query = rawQuery.slice(0, 120);
    if (!query) {
      res.status(400).json({ error: 'Search query `q` is required.' });
      return;
    }
    const rawLimit = Number.parseInt(String(req.query.limit ?? '18'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(30, Math.max(1, rawLimit)) : 18;
    const rawOffset = Number.parseInt(String(req.query.offset ?? '0'), 10);
    const offset = Number.isFinite(rawOffset) ? Math.min(200, Math.max(0, rawOffset)) : 0;

    const cacheKey = `search:${query.toLowerCase()}:${limit}:${offset}`;
    const cached = mixcloudCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.status(200).json({ shows: cached.value, genres: MIXCLOUD_DISCOVER_GENRES });
      return;
    }

    try {
      const apiUrl = `https://api.mixcloud.com/search/?q=${encodeURIComponent(query)}&type=cloudcast&limit=${limit}&offset=${offset}`;
      const upstream = await fetchJsonWithTimeout(apiUrl);
      if (!upstream.ok) {
        res.status(502).json({ error: `Mixcloud search returned HTTP ${upstream.status}` });
        return;
      }
      const payload = (await upstream.json()) as { data?: unknown[] };
      const shows = (Array.isArray(payload.data) ? payload.data : [])
        .map(normalizeMixcloudCloudcast)
        .filter((s): s is NormalizedMixcloudShow => s !== null);
      setBoundedCache(mixcloudCache, cacheKey, shows, CACHE_TTL_MS);
      res.status(200).json({ shows, genres: MIXCLOUD_DISCOVER_GENRES });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to search Mixcloud shows.',
      });
    }
  });

  // Mixcloud Discover Popular by Curated Genre Slug
  router.get('/sources/mixcloud/discover', async (req, res) => {
    const rawGenre =
      typeof req.query.genre === 'string' ? req.query.genre.trim().toLowerCase() : 'deep-house';
    if (!/^[a-z0-9-]{1,40}$/.test(rawGenre)) {
      res.status(400).json({ error: 'Invalid genre slug.' });
      return;
    }
    const rawLimit = Number.parseInt(String(req.query.limit ?? '18'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(30, Math.max(1, rawLimit)) : 18;

    const cacheKey = `discover:${rawGenre}:${limit}`;
    const cached = mixcloudCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.status(200).json({ genre: rawGenre, shows: cached.value, genres: MIXCLOUD_DISCOVER_GENRES });
      return;
    }

    try {
      const apiUrl = `https://api.mixcloud.com/discover/${encodeURIComponent(rawGenre)}/popular/?limit=${limit}`;
      const upstream = await fetchJsonWithTimeout(apiUrl);
      if (!upstream.ok) {
        res.status(upstream.status === 404 ? 404 : 502).json({
          error: `Mixcloud discover returned HTTP ${upstream.status}`,
        });
        return;
      }
      const payload = (await upstream.json()) as { data?: unknown[] };
      const shows = (Array.isArray(payload.data) ? payload.data : [])
        .map(normalizeMixcloudCloudcast)
        .filter((s): s is NormalizedMixcloudShow => s !== null);
      setBoundedCache(mixcloudCache, cacheKey, shows, CACHE_TTL_MS);
      res.status(200).json({ genre: rawGenre, shows, genres: MIXCLOUD_DISCOVER_GENRES });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to load Mixcloud shows.',
      });
    }
  });

  // Mixcloud Direct Show URL Resolver
  router.get('/sources/mixcloud/resolve', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    let parsed: URL;
    try {
      parsed = normalizeMixcloudUrlSync(rawUrl);
      await assertSafeExternalStreamUrl(parsed.toString());
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid Mixcloud URL' });
      return;
    }

    const segments = parsed.pathname.split('/').filter(Boolean).slice(0, 2);
    const cloudcastPath = `/${segments.map((s) => encodeURIComponent(s)).join('/')}/`;
    try {
      const upstream = await fetchJsonWithTimeout(`https://api.mixcloud.com${cloudcastPath}`);
      if (upstream.status === 404) {
        res.status(404).json({ error: 'Mixcloud show not found.' });
        return;
      }
      if (!upstream.ok) {
        res.status(502).json({ error: `Mixcloud API returned HTTP ${upstream.status}` });
        return;
      }
      const payload = (await upstream.json()) as unknown;
      const show = normalizeMixcloudCloudcast(payload);
      if (!show) {
        res.status(404).json({ error: 'URL did not resolve to a playable Mixcloud show.' });
        return;
      }
      res.status(200).json({ show });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to resolve Mixcloud URL.',
      });
    }
  });

  // SoundCloud Curated Picks (hydrated via zero-key oEmbed)
  router.get('/sources/soundcloud/curated', async (_req, res) => {
    const officialSearchEnabled = hasOfficialSoundCloudCreds();
    if (curatedSoundCloudCache && curatedSoundCloudCache.expiresAt > Date.now()) {
      res.status(200).json({
        items: curatedSoundCloudCache.value,
        officialSearchEnabled,
      });
      return;
    }

    const settled = await Promise.allSettled(
      CURATED_SOUNDCLOUD_SEEDS.map((seed) =>
        resolveSoundCloudViaOEmbed(seed.url, seed.genre)
      )
    );

    const items: NormalizedSoundCloudItem[] = CURATED_SOUNDCLOUD_SEEDS.map((seed, idx) => {
      const resItem = settled[idx];
      if (resItem.status === 'fulfilled') {
        return {
          ...resItem.value,
          genre: seed.genre,
          isPlaylist: seed.isPlaylist,
        };
      }
      const parsed = new URL(seed.url);
      return {
        id: `soundcloud:${parsed.hostname}${parsed.pathname}`,
        title: seed.fallbackTitle,
        artist: seed.fallbackArtist,
        authorUrl: '',
        permalinkUrl: seed.url,
        coverUrl: '',
        description: '',
        durationSeconds: 0,
        genre: seed.genre,
        isPlaylist: seed.isPlaylist,
      };
    });

    curatedSoundCloudCache = {
      value: items,
      expiresAt: Date.now() + CURATED_CACHE_TTL_MS,
    };

    res.status(200).json({ items, officialSearchEnabled });
  });

  // SoundCloud Zero-Key URL / Set Resolver via official oEmbed
  router.get('/sources/soundcloud/resolve', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    let parsed: URL;
    try {
      parsed = await validateSafeSoundCloudUrl(rawUrl);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid SoundCloud URL.',
      });
      return;
    }

    try {
      const item = await resolveSoundCloudViaOEmbed(parsed.toString(), 'SoundCloud');
      res.status(200).json({ item });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to resolve SoundCloud URL.';
      const status = msg.includes('404') ? 404 : msg.includes('embedded') ? 403 : 502;
      res.status(status).json({ error: msg });
    }
  });

  // Official SoundCloud API Search (active via signed-in user OAuth session or server client credentials)
  router.get('/sources/soundcloud/search', async (req, res) => {
    const userToken = await getValidSoundCloudUserAccessToken(req);
    if (!userToken && !hasOfficialSoundCloudCreds()) {
      res.status(200).json({
        configured: false,
        items: [],
      });
      return;
    }

    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const query = rawQuery.slice(0, 120);
    if (!query) {
      res.status(400).json({ error: 'Search query `q` is required.' });
      return;
    }

    try {
      const token = userToken || (await getOfficialSoundCloudToken());
      const apiUrl = `https://api.soundcloud.com/tracks?q=${encodeURIComponent(query)}&access=playable&limit=18`;
      const upstream = await fetchJsonWithTimeout(apiUrl, {
        headers: {
          Authorization: `OAuth ${token}`,
        },
      });
      if (!upstream.ok) {
        res.status(502).json({ error: `SoundCloud API returned HTTP ${upstream.status}` });
        return;
      }
      const rawTracks = (await upstream.json()) as unknown[];
      const items: NormalizedSoundCloudItem[] = (Array.isArray(rawTracks) ? rawTracks : [])
        .map((entry): NormalizedSoundCloudItem | null => {
          if (!entry || typeof entry !== 'object') return null;
          const t = entry as Record<string, unknown>;
          const permalink = sanitizeHttpsMediaUrl(t.permalink_url);
          const title = typeof t.title === 'string' ? t.title.trim() : '';
          if (!permalink || !title) return null;
          const user =
            t.user && typeof t.user === 'object'
              ? (t.user as Record<string, unknown>)
              : {};
          const artist =
            (typeof user.username === 'string' && user.username.trim()) ||
            'SoundCloud Artist';
          const artworkRaw =
            typeof t.artwork_url === 'string' && t.artwork_url
              ? t.artwork_url
              : typeof user.avatar_url === 'string'
                ? user.avatar_url
                : '';
          const durationMs =
            typeof t.duration === 'number' && Number.isFinite(t.duration) ? t.duration : 0;
          return {
            id: `soundcloud:${String(t.id ?? permalink)}`,
            title,
            artist,
            authorUrl: sanitizeHttpsMediaUrl(user.permalink_url),
            permalinkUrl: permalink,
            coverUrl: upgradeSoundCloudArtwork(artworkRaw),
            description:
              typeof t.description === 'string' ? t.description.slice(0, 260).trim() : '',
            durationSeconds: Math.round(durationMs / 1000),
            genre: typeof t.genre === 'string' && t.genre.trim() ? t.genre.trim() : 'SoundCloud',
            isPlaylist: false,
          };
        })
        .filter((x): x is NormalizedSoundCloudItem => x !== null);

      res.status(200).json({ configured: true, items });
    } catch (err) {
      res.status(502).json({
        configured: true,
        error: err instanceof Error ? err.message : 'Unable to search SoundCloud catalog.',
        items: [],
      });
    }
  });

  // =========================================================================
  // YouTube Music & Official Music Videos Routes
  // =========================================================================

  const YOUTUBE_CURATED_FEEDS: Array<{
    id: string;
    label: string;
    playlistId: string;
    isMusicVideo: boolean;
  }> = [
    {
      id: 'npr-tiny-desk',
      label: 'NPR Tiny Desk Sessions',
      playlistId: 'UULF4eYXhJI4-7wSWc8UNRwD4A',
      isMusicVideo: true,
    },
    {
      id: 'kexp-live',
      label: 'KEXP Live Studio Sessions',
      playlistId: 'UULF3I2GFN_F8WudD_2jUZbojA',
      isMusicVideo: true,
    },
  ];
  const youtubeSearchCache = new Map<
    string,
    CachedEntry<{ items: NormalizedYouTubeItem[]; configured: boolean }>
  >();
  const musicVideoLookupCache = new Map<string, CachedEntry<MusicVideoLookupResult>>();
  const youtubeCuratedCache = new Map<string, CachedEntry<NormalizedYouTubeItem[]>>();

  const getYouTubeApiKey = (): string => (process.env.YOUTUBE_API_KEY || '').trim();

  const decodeXmlText = (raw: string): string =>
    raw
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .trim();

  const fetchYouTubeOEmbed = async (videoId: string): Promise<NormalizedYouTubeItem | null> => {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;
    const res = await fetchJsonWithTimeout(oembedUrl);
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    const rawTitle = typeof data.title === 'string' ? data.title.trim() : '';
    const author =
      (typeof data.author_name === 'string' && data.author_name.trim()) || 'YouTube Music';
    const { artist, title } = splitArtistAndTrackTitle(rawTitle, author);
    const thumb =
      sanitizeHttpsMediaUrl(data.thumbnail_url) ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    return {
      id: `youtube:${videoId}`,
      videoId,
      title,
      artist,
      channelTitle: author,
      channelUrl: sanitizeHttpsMediaUrl(data.author_url),
      url: watchUrl,
      coverUrl: thumb,
      durationSeconds: 0,
      isMusicVideo: /music video|official video|live|session/i.test(rawTitle),
    };
  };

  const fetchYouTubePlaylistAtomFeed = async (
    playlistId: string,
    isMusicVideoHint = true
  ): Promise<NormalizedYouTubeItem[]> => {
    const feedUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(
      playlistId
    )}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let xml = '';
    try {
      const res = await fetch(feedUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Verlune/1.0 (Spatial Web Media Player)',
          Accept: 'application/atom+xml, application/xml, text/xml',
        },
      });
      if (!res.ok) return [];
      xml = await res.text();
    } finally {
      clearTimeout(timer);
    }

    const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
    const items: NormalizedYouTubeItem[] = [];
    for (const entry of entries.slice(0, 20)) {
      const vidMatch = /<yt:videoId>([a-zA-Z0-9_-]{11})<\/yt:videoId>/.exec(entry);
      if (!vidMatch) continue;
      const videoId = vidMatch[1];
      const titleMatch = /<title>([\s\S]*?)<\/title>/.exec(entry);
      const authorMatch = /<author>[\s\S]*?<name>([\s\S]*?)<\/name>/.exec(entry);
      const pubMatch = /<published>([\s\S]*?)<\/published>/.exec(entry);
      const rawTitle = titleMatch ? decodeXmlText(titleMatch[1]) : 'YouTube Music';
      const channelTitle = authorMatch ? decodeXmlText(authorMatch[1]) : 'YouTube';
      const { artist, title } = splitArtistAndTrackTitle(rawTitle, channelTitle);
      items.push({
        id: `youtube:${videoId}`,
        videoId,
        playlistId,
        title,
        artist,
        channelTitle,
        channelUrl: `https://www.youtube.com/watch?v=${videoId}`,
        url: `https://www.youtube.com/watch?v=${videoId}&list=${encodeURIComponent(playlistId)}`,
        coverUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        durationSeconds: 0,
        isMusicVideo: isMusicVideoHint,
        publishedAt: pubMatch ? decodeXmlText(pubMatch[1]) : undefined,
      });
    }
    return items;
  };

  const searchMusicBrainzYouTubeVideoId = async (
    artist: string,
    title: string
  ): Promise<string | undefined> => {
    if (!artist || !title) return undefined;
    const cleanArtist = artist.replace(/["()]/g, ' ').trim();
    const cleanTitle = title.replace(/["()]/g, ' ').trim();
    const q = `recording:"${cleanTitle}" AND artist:"${cleanArtist}"`;
    const searchUrl = `https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(
      q
    )}&limit=3&fmt=json`;
    const res = await fetchJsonWithTimeout(searchUrl);
    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      recordings?: Array<{ id?: string; score?: number }>;
    };
    const topRec = (data.recordings || []).find(
      (r) => typeof r.id === 'string' && (typeof r.score !== 'number' || r.score >= 70)
    );
    if (!topRec?.id) return undefined;

    const relUrl = `https://musicbrainz.org/ws/2/recording/${encodeURIComponent(
      topRec.id
    )}?inc=url-rels&fmt=json`;
    const relRes = await fetchJsonWithTimeout(relUrl);
    if (!relRes.ok) return undefined;
    const relData = (await relRes.json()) as {
      relations?: Array<{ url?: { resource?: string } }>;
    };
    for (const rel of relData.relations || []) {
      const resource = rel.url?.resource;
      if (!resource) continue;
      try {
        const parsed = parseYouTubeUrlInput(resource);
        if (parsed.videoId) return parsed.videoId;
      } catch {
        // Ignore non-YouTube relations
      }
    }
    return undefined;
  };

  const searchItunesMusicVideos = async (
    query: string,
    limit = 10
  ): Promise<
    Array<{
      trackName?: string;
      artistName?: string;
      previewUrl?: string;
      artworkUrl100?: string;
      trackViewUrl?: string;
      trackTimeMillis?: number;
    }>
  > => {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
      query
    )}&entity=musicVideo&country=US&limit=${Math.min(20, Math.max(1, limit))}`;
    const res = await fetchJsonWithTimeout(url);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        trackName?: string;
        artistName?: string;
        previewUrl?: string;
        artworkUrl100?: string;
        trackViewUrl?: string;
        trackTimeMillis?: number;
      }>;
    };
    return Array.isArray(data.results) ? data.results : [];
  };

  // Curated Live Music Sessions & Official Video Feeds (Zero-Key YouTube Atom Feeds)
  router.get('/sources/youtube/curated', async (req, res) => {
    const feedId =
      typeof req.query.feed === 'string' && req.query.feed.trim()
        ? req.query.feed.trim()
        : YOUTUBE_CURATED_FEEDS[0].id;
    const feed =
      YOUTUBE_CURATED_FEEDS.find((f) => f.id === feedId) ?? YOUTUBE_CURATED_FEEDS[0];
    const youtubeApiKeyConfigured = Boolean(getYouTubeApiKey());

    const cached = youtubeCuratedCache.get(feed.id);
    if (cached && cached.expiresAt > Date.now()) {
      res.status(200).json({
        feedId: feed.id,
        feeds: YOUTUBE_CURATED_FEEDS.map(({ id, label }) => ({ id, label })),
        items: cached.value,
        youtubeApiKeyConfigured,
      });
      return;
    }

    try {
      const items = await fetchYouTubePlaylistAtomFeed(feed.playlistId, feed.isMusicVideo);
      if (items.length > 0) {
        setBoundedCache(youtubeCuratedCache, feed.id, items, CURATED_CACHE_TTL_MS);
      }
      res.status(200).json({
        feedId: feed.id,
        feeds: YOUTUBE_CURATED_FEEDS.map(({ id, label }) => ({ id, label })),
        items,
        youtubeApiKeyConfigured,
      });
    } catch (err) {
      res.status(502).json({
        feedId: feed.id,
        feeds: YOUTUBE_CURATED_FEEDS.map(({ id, label }) => ({ id, label })),
        items: [],
        youtubeApiKeyConfigured,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to load curated YouTube music video feed.',
      });
    }
  });

  // Zero-Key YouTube Music / YouTube Video & Playlist Resolver
  router.get('/sources/youtube/resolve', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    let parsedTarget: { videoId?: string; playlistId?: string; canonicalUrl: string };
    try {
      parsedTarget = parseYouTubeUrlInput(rawUrl);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid YouTube URL.',
      });
      return;
    }

    const apiKey = getYouTubeApiKey();
    try {
      const resolvedItems: NormalizedYouTubeItem[] = [];

      // 1. If playlistId is present, resolve playlist entries (API v3 when configured, Atom RSS zero-key otherwise)
      if (parsedTarget.playlistId) {
        if (apiKey) {
          const plUrl = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=25&playlistId=${encodeURIComponent(
            parsedTarget.playlistId
          )}&key=${encodeURIComponent(apiKey)}`;
          const plRes = await fetchJsonWithTimeout(plUrl);
          if (plRes.ok) {
            const plJson = (await plRes.json()) as {
              items?: Array<{
                snippet?: {
                  title?: string;
                  videoOwnerChannelTitle?: string;
                  channelTitle?: string;
                  publishedAt?: string;
                  thumbnails?: {
                    high?: { url?: string };
                    medium?: { url?: string };
                    default?: { url?: string };
                  };
                };
                contentDetails?: { videoId?: string };
              }>;
            };
            const ids = (plJson.items || [])
              .map((entry) => entry.contentDetails?.videoId)
              .filter((id): id is string => Boolean(id && YOUTUBE_VIDEO_ID_RE.test(id)));
            const durationMap = new Map<string, number>();
            if (ids.length > 0) {
              const vUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,status&id=${encodeURIComponent(
                ids.join(',')
              )}&key=${encodeURIComponent(apiKey)}`;
              const vRes = await fetchJsonWithTimeout(vUrl);
              if (vRes.ok) {
                const vJson = (await vRes.json()) as {
                  items?: Array<{
                    id?: string;
                    contentDetails?: { duration?: string };
                    status?: { embeddable?: boolean };
                  }>;
                };
                for (const v of vJson.items || []) {
                  if (v.id && v.status?.embeddable !== false) {
                    durationMap.set(v.id, parseIsoDurationSeconds(v.contentDetails?.duration));
                  }
                }
              }
            }
            for (const entry of plJson.items || []) {
              const vid = entry.contentDetails?.videoId;
              if (!vid || !YOUTUBE_VIDEO_ID_RE.test(vid)) continue;
              const rawTitle = entry.snippet?.title?.trim() || 'YouTube Track';
              if (rawTitle === 'Private video' || rawTitle === 'Deleted video') continue;
              const channelTitle =
                entry.snippet?.videoOwnerChannelTitle ||
                entry.snippet?.channelTitle ||
                'YouTube Music';
              const { artist, title } = splitArtistAndTrackTitle(rawTitle, channelTitle);
              const thumb =
                sanitizeHttpsMediaUrl(entry.snippet?.thumbnails?.high?.url) ||
                sanitizeHttpsMediaUrl(entry.snippet?.thumbnails?.medium?.url) ||
                `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
              resolvedItems.push({
                id: `youtube:${vid}`,
                videoId: vid,
                playlistId: parsedTarget.playlistId,
                title,
                artist,
                channelTitle,
                channelUrl: `https://www.youtube.com/watch?v=${vid}`,
                url: `https://www.youtube.com/watch?v=${vid}&list=${encodeURIComponent(
                  parsedTarget.playlistId
                )}`,
                coverUrl: thumb,
                durationSeconds: durationMap.get(vid) ?? 0,
                isMusicVideo: /music video|official video|live|session/i.test(rawTitle),
                publishedAt: entry.snippet?.publishedAt,
              });
            }
          }
        }
        if (resolvedItems.length === 0) {
          const feedItems = await fetchYouTubePlaylistAtomFeed(parsedTarget.playlistId, true);
          resolvedItems.push(...feedItems);
        }
      }

      // 2. If a specific videoId was supplied and wasn't already at index 0
      if (
        parsedTarget.videoId &&
        !resolvedItems.some((item) => item.videoId === parsedTarget.videoId)
      ) {
        let singleItem: NormalizedYouTubeItem | null = null;
        if (apiKey) {
          const vUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,status&id=${encodeURIComponent(
            parsedTarget.videoId
          )}&key=${encodeURIComponent(apiKey)}`;
          const vRes = await fetchJsonWithTimeout(vUrl);
          if (vRes.ok) {
            const vJson = (await vRes.json()) as {
              items?: Array<{
                id?: string;
                snippet?: {
                  title?: string;
                  channelTitle?: string;
                  publishedAt?: string;
                  thumbnails?: {
                    maxres?: { url?: string };
                    high?: { url?: string };
                  };
                };
                contentDetails?: { duration?: string };
                status?: { embeddable?: boolean };
              }>;
            };
            const first = vJson.items?.[0];
            if (first?.id) {
              const rawTitle = first.snippet?.title?.trim() || 'YouTube Track';
              const channelTitle = first.snippet?.channelTitle || 'YouTube Music';
              const { artist, title } = splitArtistAndTrackTitle(rawTitle, channelTitle);
              singleItem = {
                id: `youtube:${first.id}`,
                videoId: first.id,
                playlistId: parsedTarget.playlistId,
                title,
                artist,
                channelTitle,
                channelUrl: `https://www.youtube.com/watch?v=${first.id}`,
                url: `https://www.youtube.com/watch?v=${first.id}`,
                coverUrl:
                  sanitizeHttpsMediaUrl(first.snippet?.thumbnails?.maxres?.url) ||
                  sanitizeHttpsMediaUrl(first.snippet?.thumbnails?.high?.url) ||
                  `https://i.ytimg.com/vi/${first.id}/hqdefault.jpg`,
                durationSeconds: parseIsoDurationSeconds(first.contentDetails?.duration),
                isMusicVideo: /music video|official video|live|session/i.test(rawTitle),
                publishedAt: first.snippet?.publishedAt,
              };
            }
          }
        }
        if (!singleItem) {
          singleItem = await fetchYouTubeOEmbed(parsedTarget.videoId);
        }
        if (singleItem) {
          resolvedItems.unshift(singleItem);
        }
      }

      if (resolvedItems.length === 0) {
        res.status(404).json({
          error: 'No playable YouTube videos or playlist tracks found for that URL.',
        });
        return;
      }

      res.status(200).json({
        items: resolvedItems,
        isPlaylist: Boolean(parsedTarget.playlistId && resolvedItems.length > 1),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to resolve YouTube URL.',
      });
    }
  });

  // Search YouTube Music & Official Music Videos (YouTube Data API v3 when key configured, zero-key iTunes Music Video fallback otherwise)
  router.get('/sources/youtube/search', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const query = rawQuery.slice(0, 120);
    if (!query) {
      res.status(400).json({ error: 'Search query `q` is required.' });
      return;
    }
    const mode = req.query.mode === 'video' ? 'video' : 'music';
    const apiKey = getYouTubeApiKey();

    if (!apiKey) {
      try {
        const itunesVideos = await searchItunesMusicVideos(query, 12);
        const videoItems: MusicVideoLookupResult[] = itunesVideos
          .filter((v) => v.trackName && v.previewUrl)
          .map((v) => ({
            found: true,
            title: v.trackName || query,
            artist: v.artistName || 'Official Music Video',
            videoUrl: sanitizeHttpsMediaUrl(v.previewUrl),
            coverUrl: sanitizeHttpsMediaUrl(v.artworkUrl100)?.replace(
              /100x100bb/i,
              '600x600bb'
            ),
            externalUrl: sanitizeHttpsMediaUrl(v.trackViewUrl),
            sourceLabel: 'Official Music Video Preview (iTunes)',
            durationSeconds: v.trackTimeMillis
              ? Math.round(v.trackTimeMillis / 1000)
              : undefined,
          }));
        res.status(200).json({
          configured: false,
          items: [],
          videoItems,
        });
      } catch {
        res.status(200).json({
          configured: false,
          items: [],
          videoItems: [],
        });
      }
      return;
    }

    const cacheKey = `${mode}:${query.toLowerCase()}`;
    const cached = youtubeSearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.status(200).json({ ...cached.value, videoItems: [] });
      return;
    }

    try {
      const effectiveQ =
        mode === 'video' && !/\b(music\s+video|official\s+video)\b/i.test(query)
          ? `${query} official music video`
          : query;
      const searchUrl = `https://www.googleapis.com/youtube/v3/search?${new URLSearchParams({
        part: 'snippet',
        type: 'video',
        videoCategoryId: '10',
        videoEmbeddable: 'true',
        maxResults: '15',
        q: effectiveQ,
        key: apiKey,
      }).toString()}`;
      const sRes = await fetchJsonWithTimeout(searchUrl);
      if (!sRes.ok) {
        const errJson = (await sRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        res.status(sRes.status).json({
          configured: true,
          error: errJson.error?.message || `YouTube search failed (${sRes.status})`,
          items: [],
          videoItems: [],
        });
        return;
      }
      const sJson = (await sRes.json()) as {
        items?: Array<{
          id?: { videoId?: string };
          snippet?: {
            title?: string;
            channelTitle?: string;
            publishedAt?: string;
            thumbnails?: {
              high?: { url?: string };
              medium?: { url?: string };
            };
          };
        }>;
      };
      const videoIds = (sJson.items || [])
        .map((i) => i.id?.videoId)
        .filter((id): id is string => Boolean(id && YOUTUBE_VIDEO_ID_RE.test(id)));

      const durationMap = new Map<string, number>();
      if (videoIds.length > 0) {
        const vUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${encodeURIComponent(
          videoIds.join(',')
        )}&key=${encodeURIComponent(apiKey)}`;
        const vRes = await fetchJsonWithTimeout(vUrl);
        if (vRes.ok) {
          const vJson = (await vRes.json()) as {
            items?: Array<{ id?: string; contentDetails?: { duration?: string } }>;
          };
          for (const v of vJson.items || []) {
            if (v.id) {
              durationMap.set(v.id, parseIsoDurationSeconds(v.contentDetails?.duration));
            }
          }
        }
      }

      const items: NormalizedYouTubeItem[] = (sJson.items || [])
        .map((entry): NormalizedYouTubeItem | null => {
          const vid = entry.id?.videoId;
          if (!vid || !YOUTUBE_VIDEO_ID_RE.test(vid)) return null;
          const rawTitle = decodeXmlText(entry.snippet?.title || 'YouTube Music');
          const channelTitle = decodeXmlText(entry.snippet?.channelTitle || 'YouTube Music');
          const { artist, title } = splitArtistAndTrackTitle(rawTitle, channelTitle);
          return {
            id: `youtube:${vid}`,
            videoId: vid,
            title,
            artist,
            channelTitle,
            channelUrl: `https://www.youtube.com/watch?v=${vid}`,
            url: `https://www.youtube.com/watch?v=${vid}`,
            coverUrl:
              sanitizeHttpsMediaUrl(entry.snippet?.thumbnails?.high?.url) ||
              sanitizeHttpsMediaUrl(entry.snippet?.thumbnails?.medium?.url) ||
              `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            durationSeconds: durationMap.get(vid) ?? 0,
            isMusicVideo: mode === 'video' || /music video|official video/i.test(rawTitle),
            publishedAt: entry.snippet?.publishedAt,
          };
        })
        .filter((x): x is NormalizedYouTubeItem => x !== null);

      setBoundedCache(
        youtubeSearchCache,
        cacheKey,
        { items, configured: true },
        15 * 60 * 1000
      );
      res.status(200).json({ configured: true, items, videoItems: [] });
    } catch (err) {
      res.status(502).json({
        configured: true,
        error: err instanceof Error ? err.message : 'Unable to search YouTube Music catalog.',
        items: [],
        videoItems: [],
      });
    }
  });

  // Free Multi-Source Official Music Video Lookup (MusicBrainz + iTunes Music Videos + optional YouTube Data API v3)
  router.get('/sources/music-videos/lookup', async (req, res) => {
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 100) : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';
    if (!title) {
      res.status(400).json({ error: 'Track `title` is required.' });
      return;
    }

    const cacheKey = `${artist.toLowerCase()}::${title.toLowerCase()}`;
    const cached = musicVideoLookupCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.status(200).json(cached.value);
      return;
    }

    const cleanArtist = artist.split(/[,·&]/)[0].trim();
    const cleanTitle = title.replace(/\s*[\[(](?:feat\.?|ft\.?|remaster(?:ed)?|explicit|radio\s*edit).*?[\])]/gi, '').trim();

    try {
      const [mbVideoId, itunesHits] = await Promise.all([
        searchMusicBrainzYouTubeVideoId(cleanArtist, cleanTitle).catch(() => undefined),
        searchItunesMusicVideos(`${cleanArtist} ${cleanTitle}`.trim(), 3).catch(() => []),
      ]);

      let ytVideoId = mbVideoId;
      let ytExternalUrl = ytVideoId ? `https://www.youtube.com/watch?v=${ytVideoId}` : undefined;

      const apiKey = getYouTubeApiKey();
      if (!ytVideoId && apiKey) {
        const ytSearchUrl = `https://www.googleapis.com/youtube/v3/search?${new URLSearchParams({
          part: 'snippet',
          type: 'video',
          videoCategoryId: '10',
          videoEmbeddable: 'true',
          maxResults: '1',
          q: `${cleanArtist} ${cleanTitle} official music video`.trim(),
          key: apiKey,
        }).toString()}`;
        const ytRes = await fetchJsonWithTimeout(ytSearchUrl).catch(() => null);
        if (ytRes && ytRes.ok) {
          const ytData = (await ytRes.json().catch(() => ({}))) as {
            items?: Array<{ id?: { videoId?: string } }>;
          };
          const foundId = ytData.items?.[0]?.id?.videoId;
          if (foundId && YOUTUBE_VIDEO_ID_RE.test(foundId)) {
            ytVideoId = foundId;
            ytExternalUrl = `https://www.youtube.com/watch?v=${foundId}`;
          }
        }
      }

      const bestItunes =
        itunesHits.find(
          (item) =>
            item.previewUrl &&
            (!cleanArtist ||
              (item.artistName || '').toLowerCase().includes(cleanArtist.toLowerCase()))
        ) ?? itunesHits.find((item) => Boolean(item.previewUrl));

      const result: MusicVideoLookupResult = ytVideoId
        ? {
            found: true,
            title: cleanTitle || title,
            artist: artist || cleanArtist,
            youtubeVideoId: ytVideoId,
            videoUrl: sanitizeHttpsMediaUrl(bestItunes?.previewUrl) || undefined,
            coverUrl:
              sanitizeHttpsMediaUrl(bestItunes?.artworkUrl100)?.replace(/100x100bb/i, '600x600bb') ||
              `https://i.ytimg.com/vi/${ytVideoId}/hqdefault.jpg`,
            externalUrl: ytExternalUrl,
            sourceLabel: mbVideoId
              ? 'Official Music Video (MusicBrainz + YouTube)'
              : 'Official Music Video (YouTube)',
          }
        : bestItunes?.previewUrl
          ? {
              found: true,
              title: bestItunes.trackName || cleanTitle || title,
              artist: bestItunes.artistName || artist,
              videoUrl: sanitizeHttpsMediaUrl(bestItunes.previewUrl),
              coverUrl: sanitizeHttpsMediaUrl(bestItunes.artworkUrl100)?.replace(
                /100x100bb/i,
                '600x600bb'
              ),
              externalUrl: sanitizeHttpsMediaUrl(bestItunes.trackViewUrl),
              sourceLabel: 'Official Music Video Preview (iTunes)',
              durationSeconds: bestItunes.trackTimeMillis
                ? Math.round(bestItunes.trackTimeMillis / 1000)
                : undefined,
            }
          : {
              found: false,
              title: cleanTitle || title,
              artist: artist || cleanArtist,
              sourceLabel: 'No music video found',
            };

      setBoundedCache(musicVideoLookupCache, cacheKey, result, 30 * 60 * 1000);
      res.status(200).json(result);
    } catch {
      res.status(200).json({
        found: false,
        title: cleanTitle || title,
        artist: artist || cleanArtist,
        sourceLabel: 'Music video lookup unavailable',
      } satisfies MusicVideoLookupResult);
    }
  });

  return router;
}

