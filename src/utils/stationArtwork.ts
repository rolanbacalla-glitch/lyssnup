import type { RadioStation, Track } from '../types/media';

const DEMO_ALBUM_ART_MARKERS = [
  'album_obsidian_tide',
  'album_solar_drift',
  'album_velvet_echo',
  'album_emerald_static',
  'album_quartz_nocturne',
  'album_cobalt_horizon',
];

const PLACEHOLDER_AVATAR_HOSTS = ['ui-avatars.com'];

export function isDemoAlbumArtworkUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase();
  return DEMO_ALBUM_ART_MARKERS.some((marker) => lower.includes(marker));
}

export function isPlaceholderAvatarUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return PLACEHOLDER_AVATAR_HOSTS.some(
      (blocked) => host === blocked || host.endsWith(`.${blocked}`)
    );
  } catch {
    return false;
  }
}

export function isValidHttpUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return /^https?:\/\/[^\s]+$/i.test(trimmed);
}

const STATION_PALETTES: Array<{ bg1: string; bg2: string; accent: string }> = [
  { bg1: '#9f1239', bg2: '#1f0b18', accent: '#fb7185' }, // Broadcast Crimson
  { bg1: '#1d4ed8', bg2: '#0b1533', accent: '#60a5fa' }, // Cobalt FM
  { bg1: '#0f766e', bg2: '#071f24', accent: '#2dd4bf' }, // Emerald Studio
  { bg1: '#b45309', bg2: '#231307', accent: '#fbbf24' }, // Warm Amber Tube
  { bg1: '#6d28d9', bg2: '#170c2e', accent: '#a78bfa' }, // Ultraviolet Wave
  { bg1: '#0369a1', bg2: '#081b29', accent: '#38bdf8' }, // Deep Ocean Radio
  { bg1: '#be185d', bg2: '#240a1a', accent: '#f472b6' }, // Magenta Pulse
  { bg1: '#374151', bg2: '#0f1219', accent: '#d1d5db' }, // Graphite Broadcast
];

function hashStationKey(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function escapeSvgText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractStationMonogram(name: string): string {
  const cleaned = name
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[^a-zA-Z0-9\s&+-]/g, ' ')
    .trim();
  if (!cleaned) return 'FM';

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0].slice(0, 3).toUpperCase();
  }

  const significant = words.filter(
    (w) => !['the', 'of', 'and', 'in', 'on', 'at', 'by', 'for'].includes(w.toLowerCase())
  );
  const source = significant.length > 0 ? significant : words;

  // Preserve short iconic acronyms like BBC, NTS, LBC, KEXP, NPR
  if (source[0].length <= 4 && source[0] === source[0].toUpperCase() && /[A-Z]/.test(source[0])) {
    if (source.length >= 2 && /^\d+[a-z]?$/i.test(source[1])) {
      return `${source[0].slice(0, 2)}${source[1].slice(0, 2)}`.toUpperCase();
    }
    return source[0].slice(0, 3).toUpperCase();
  }

  return source
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

const brandSvgCache = new Map<string, string>();

/**
 * Generates a deterministic, studio-grade SVG radio station emblem data URI
 * so stations without an official logo never display unrelated demo album covers.
 */
export function generateStationBrandArtwork(
  name: string,
  countryCode?: string,
  tags?: string[]
): string {
  const cleanName = (name || 'Live Radio').trim() || 'Live Radio';
  const cc = (countryCode || '').trim().toUpperCase().slice(0, 4);
  const primaryTag = (tags?.[0] || '').trim().toUpperCase().slice(0, 14);
  const cacheKey = `${cleanName}|${cc}|${primaryTag}`;
  const cached = brandSvgCache.get(cacheKey);
  if (cached) return cached;

  const h = hashStationKey(cleanName.toLowerCase());
  const palette = STATION_PALETTES[h % STATION_PALETTES.length];
  const monogram = extractStationMonogram(cleanName);
  const shortTitle =
    cleanName.length > 18 ? `${cleanName.slice(0, 17).trim()}…` : cleanName;
  const badgeText = primaryTag || (cc && cc !== 'ALL' ? `${cc} RADIO` : 'LIVE FM');
  const monogramSize = monogram.length <= 2 ? 112 : monogram.length === 3 ? 92 : 76;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320" width="320" height="320">
  <defs>
    <radialGradient id="g" cx="28%" cy="22%" r="88%">
      <stop offset="0%" stop-color="${palette.bg1}"/>
      <stop offset="100%" stop-color="${palette.bg2}"/>
    </radialGradient>
    <linearGradient id="rim" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${palette.accent}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0.06"/>
    </linearGradient>
  </defs>
  <rect width="320" height="320" fill="url(#g)"/>
  <circle cx="160" cy="144" r="118" fill="none" stroke="url(#rim)" stroke-width="1.5" stroke-dasharray="4 6"/>
  <circle cx="160" cy="144" r="92" fill="none" stroke="${palette.accent}" stroke-opacity="0.18" stroke-width="1.2"/>
  <circle cx="160" cy="144" r="66" fill="#000000" fill-opacity="0.22"/>
  <text x="160" y="166" text-anchor="middle" fill="#ffffff" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="${monogramSize}" font-weight="800" letter-spacing="-2">${escapeSvgText(monogram)}</text>
  <rect x="86" y="218" width="148" height="24" rx="12" fill="#000000" fill-opacity="0.34" stroke="${palette.accent}" stroke-opacity="0.45" stroke-width="1"/>
  <text x="160" y="234" text-anchor="middle" fill="${palette.accent}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11" font-weight="700" letter-spacing="1.6">${escapeSvgText(badgeText)}</text>
  <text x="160" y="276" text-anchor="middle" fill="#ffffff" fill-opacity="0.88" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="18" font-weight="600">${escapeSvgText(shortTitle)}</text>
</svg>`;

  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  if (brandSvgCache.size > 300) {
    const firstKey = brandSvgCache.keys().next().value;
    if (firstKey) brandSvgCache.delete(firstKey);
  }
  brandSvgCache.set(cacheKey, uri);
  return uri;
}

/**
 * Builds a same-origin `/api/station-logo` URL that safely proxies HTTP/HTTPS
 * broadcaster favicons, upgrades dead or low-res `.ico` icons via the station's
 * official homepage (`apple-touch-icon`, `og:image`, SVG icons), and enables
 * CORS-clean ambient color extraction.
 */
export function resolveStationArtworkUrl(params: {
  favicon?: string | null;
  homepage?: string | null;
  name: string;
  countrycode?: string | null;
  tags?: string[];
}): string {
  const rawFavicon = (params.favicon || '').trim();
  const rawHomepage = (params.homepage || '').trim();

  if (rawFavicon.startsWith('/api/station-logo?')) {
    return rawFavicon;
  }

  const cleanFavicon =
    isValidHttpUrl(rawFavicon) &&
    !isDemoAlbumArtworkUrl(rawFavicon) &&
    !isPlaceholderAvatarUrl(rawFavicon)
      ? rawFavicon
      : '';
  const cleanHomepage = isValidHttpUrl(rawHomepage) ? rawHomepage : '';

  if (cleanFavicon || cleanHomepage || params.name.trim()) {
    const qs = new URLSearchParams();
    if (cleanFavicon) qs.set('favicon', cleanFavicon);
    if (cleanHomepage) qs.set('homepage', cleanHomepage);
    if (params.name.trim()) qs.set('name', params.name.trim().slice(0, 120));
    if (params.countrycode && params.countrycode.trim() && params.countrycode !== 'ALL') {
      qs.set('cc', params.countrycode.trim().toUpperCase().slice(0, 4));
    }
    return `/api/station-logo?${qs.toString()}`;
  }

  return generateStationBrandArtwork(
    params.name,
    params.countrycode || undefined,
    params.tags
  );
}

/**
 * Upgrades persisted RadioStation records (e.g. saved favorites) that still carry
 * legacy demo album art paths or unproxied `http://` favicon URLs.
 */
export function normalizePersistedRadioStation(station: RadioStation): RadioStation {
  if (!station) return station;
  const fav = (station.favicon || '').trim();
  const needsUpgrade =
    !fav ||
    isDemoAlbumArtworkUrl(fav) ||
    isPlaceholderAvatarUrl(fav) ||
    fav.startsWith('http://') ||
    /\.ico(?:$|\?)/i.test(fav);

  if (!needsUpgrade) return station;

  return {
    ...station,
    favicon: resolveStationArtworkUrl({
      favicon: isDemoAlbumArtworkUrl(fav) ? '' : fav,
      homepage: station.homepage,
      name: station.name,
      countrycode: station.countrycode,
      tags: station.tags,
    }),
  };
}

/**
 * Upgrades persisted live-radio Track records (e.g. "Listening to last" / saved queue)
 * that previously stored unrelated demo album covers or blocked HTTP favicons.
 */
export function normalizePersistedRadioTrack(track: Track): Track {
  if (!track || !track.isLiveRadio) return track;

  const normalizedStation = track.radioStation
    ? normalizePersistedRadioStation(track.radioStation)
    : undefined;

  const cover = (track.coverUrl || '').trim();
  const coverNeedsUpgrade =
    !cover ||
    isDemoAlbumArtworkUrl(cover) ||
    isPlaceholderAvatarUrl(cover) ||
    cover.startsWith('http://') ||
    /\.ico(?:$|\?)/i.test(cover);

  const hasStaleLyrics = Boolean(track.lrcLyrics);

  if (!coverNeedsUpgrade && normalizedStation === track.radioStation && !hasStaleLyrics) {
    return track;
  }

  const upgradedCover = coverNeedsUpgrade
    ? normalizedStation?.favicon ||
      resolveStationArtworkUrl({
        favicon: isDemoAlbumArtworkUrl(cover) ? '' : cover,
        homepage: normalizedStation?.homepage,
        name: normalizedStation?.name || track.title,
        countrycode: normalizedStation?.countrycode || track.countryCode,
        tags: normalizedStation?.tags,
      })
    : cover;

  return {
    ...track,
    coverUrl: upgradedCover,
    lrcLyrics: '',
    ...(normalizedStation ? { radioStation: normalizedStation } : {}),
  };
}
