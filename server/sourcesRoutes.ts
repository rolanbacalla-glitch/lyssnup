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

  return router;
}
