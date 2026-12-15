import type { RadioStation, Track } from '../types/media';
import {
  CALIBRATED_FALLBACK_PALETTES,
  getStationBrandPalette,
  type StationBrandPalette,
} from '../data/stationPalettes';
import stationArtworkManifestRaw from '../data/station-artwork-manifest.json';

export interface StationManifestItem {
  slug: string;
  stationuuid: string;
  name: string;
  shortTitle: string;
  country: string;
  countryCode: string;
  dialBadge: string;
  subtitle: string;
  artworkUrl: string;
  localPath: string;
  resolution: string;
  aspectRatio: string;
  pipelineMethod: string;
  tags: string[];
  palette: StationBrandPalette;
}

export interface StationArtworkManifest {
  version: string;
  generatedAt: string;
  author: string;
  resolution: string;
  stationCount: number;
  stations: StationManifestItem[];
}

export const STATION_ARTWORK_MANIFEST = stationArtworkManifestRaw as StationArtworkManifest;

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

export function isSynthesizedStationArtworkUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.startsWith('/assets/stations/') ||
    trimmed.includes('/assets/stations/')
  );
}

const KNOWN_OFFICIAL_STATION_LOGOS: Record<string, { favicon: string; homepage: string }> = {
  'uk-bbc-6music': {
    favicon: 'https://sounds.files.bbci.co.uk/3.7.0/networks/bbc_6music/colour_default.svg',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_6music',
  },
  'uk-nts-1': {
    favicon: 'https://www.nts.live/apple-touch-icon.png',
    homepage: 'https://www.nts.live',
  },
  'uk-capital-fm': {
    favicon: 'https://www.capitalfm.com/assets_v4r/capital/img/favicon-196x196.png',
    homepage: 'https://www.capitalfm.com',
  },
  'uk-jazz-london': {
    favicon: 'https://www.jazzlondonradio.com/images/favicon.ico',
    homepage: 'https://www.jazzlondonradio.com/',
  },
  'uk-classic-fm': {
    favicon: 'https://www.classicfm.com/assets_v4r/classic/img/favicon-196x196.png',
    homepage: 'https://www.classicfm.com',
  },
  'uk-bbc-radio1': {
    favicon: 'https://sounds.files.bbci.co.uk/3.7.0/networks/bbc_radio_one/colour_default.svg',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_radio_one',
  },
  'uk-bbc-radio2': {
    favicon: 'https://sounds.files.bbci.co.uk/3.7.0/networks/bbc_radio_two/colour_default.svg',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_radio_two',
  },
  'uk-bbc-1xtra': {
    favicon: 'https://sounds.files.bbci.co.uk/3.7.0/networks/bbc_1xtra/colour_default.svg',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_1xtra',
  },
  'kexp-90-3': {
    favicon: 'https://www.kexp.org/static/assets/img/KEXP_ios_safari_152px.png',
    homepage: 'https://www.kexp.org',
  },
  'uk-rinse-fm': {
    favicon: 'https://www.rinse.fm/apple-touch-icon.png',
    homepage: 'https://www.rinse.fm',
  },
  'uk-worldwide-fm': {
    favicon: 'https://worldwidefm.net/apple-touch-icon.png',
    homepage: 'https://worldwidefm.net',
  },
  'fr-fip-paris': {
    favicon: 'https://www.radiofrance.fr/fip/apple-touch-icon.png',
    homepage: 'https://www.radiofrance.fr/fip',
  },
};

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

const STATION_PALETTES: Array<{ bg1: string; bg2: string; accent: string }> =
  CALIBRATED_FALLBACK_PALETTES;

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
 * Searches the high-resolution station artwork manifest for a matching broadcaster.
 * Supports exact slug/UUID matching and fuzzy pattern matching across broadcaster names.
 */
export function getStationManifestItem(
  query: string | { name?: string; stationuuid?: string; tags?: string[] }
): StationManifestItem | undefined {
  const qName = typeof query === 'string' ? query : query.name || '';
  const qUuid = typeof query === 'string' ? '' : query.stationuuid || '';
  const cleanName = qName.trim().toLowerCase();
  const cleanUuid = qUuid.trim().toLowerCase();

  return STATION_ARTWORK_MANIFEST.stations.find((st) => {
    if (cleanUuid && st.stationuuid.toLowerCase() === cleanUuid) return true;
    if (cleanUuid && st.slug.toLowerCase() === cleanUuid) return true;
    if (cleanName && st.name.toLowerCase() === cleanName) return true;
    if (cleanName && st.slug.toLowerCase() === cleanName) return true;
    if (cleanName && st.shortTitle.toLowerCase() === cleanName) return true;

    // Robust pattern matching across prominent broadcasters
    if (cleanName.includes('6music') || cleanName.includes('6 music')) return st.slug === 'bbc-6music';
    if (cleanName.includes('nts') && (cleanName.includes('1') || cleanName.includes('one') || cleanName.includes('radio'))) return st.slug === 'nts-1';
    if (cleanName.includes('kexp')) return st.slug === 'kexp';
    if (cleanName.includes('capital') && (cleanName.includes('fm') || cleanName.includes('uk') || cleanName.includes('london'))) return st.slug === 'capital-fm';
    if (cleanName.includes('classic') && (cleanName.includes('fm') || cleanName.includes('uk'))) return st.slug === 'classic-fm';
    if (cleanName.includes('jazz london') || cleanName.includes('jazzlondon')) return st.slug === 'jazz-london';
    if (cleanName.includes('1xtra') || cleanName.includes('1 xtra')) return st.slug === 'bbc-1xtra';
    if (cleanName.includes('radio 1') || cleanName.includes('radio1') || cleanName.includes('bbc 1')) return st.slug === 'bbc-radio1';
    if (cleanName.includes('radio 2') || cleanName.includes('radio2') || cleanName.includes('bbc 2')) return st.slug === 'bbc-radio2';
    if (cleanName.includes('rinse')) return st.slug === 'rinse-fm';
    if (cleanName.includes('worldwide')) return st.slug === 'worldwide-fm';
    if (cleanName.includes('fip')) return st.slug === 'fip';

    return false;
  });
}

export interface StationProgressiveArtworkBundle {
  highResUrl: string;
  lowResUrl: string;
  fallbackSvg: string;
  isHighResSynthesized: boolean;
  manifestItem?: StationManifestItem;
  palette?: StationBrandPalette;
}

/**
 * Resolves a complete progressive artwork bundle for radio stations:
 * 1. High-resolution master 1024x1024 synthesised emblem (/assets/stations/<slug>.png)
 * 2. Low-resolution proxy or original favicon for instant blur-up
 * 3. Studio-grade deterministic SVG fallback if unresolvable
 */
export function resolveStationProgressiveArtwork(params: {
  name: string;
  stationuuid?: string | null;
  favicon?: string | null;
  homepage?: string | null;
  countrycode?: string | null;
  tags?: string[];
}): StationProgressiveArtworkBundle {
  const manifestItem = getStationManifestItem({
    name: params.name,
    stationuuid: params.stationuuid || undefined,
    tags: params.tags,
  });

  const fallbackSvg = generateStationBrandArtwork(
    params.name,
    params.countrycode || undefined,
    params.tags
  );

  const rawFavicon = (params.favicon || '').trim();
  const rawHomepage = (params.homepage || '').trim();
  const knownOfficial =
    (params.stationuuid ? KNOWN_OFFICIAL_STATION_LOGOS[params.stationuuid] : undefined) ||
    (manifestItem?.stationuuid ? KNOWN_OFFICIAL_STATION_LOGOS[manifestItem.stationuuid] : undefined);
  const effectiveRawFavicon = isSynthesizedStationArtworkUrl(rawFavicon)
    ? knownOfficial?.favicon || ''
    : rawFavicon || knownOfficial?.favicon || '';
  const effectiveRawHomepage = rawHomepage || knownOfficial?.homepage || '';
  const cleanFavicon =
    isValidHttpUrl(effectiveRawFavicon) &&
    !isDemoAlbumArtworkUrl(effectiveRawFavicon) &&
    !isSynthesizedStationArtworkUrl(effectiveRawFavicon) &&
    !isPlaceholderAvatarUrl(effectiveRawFavicon)
      ? effectiveRawFavicon
      : '';
  const cleanHomepage = isValidHttpUrl(effectiveRawHomepage) ? effectiveRawHomepage : '';

  let proxiedLogoUrl = '';
  if (cleanFavicon || cleanHomepage || params.name.trim()) {
    const qs = new URLSearchParams();
    if (cleanFavicon) qs.set('favicon', cleanFavicon);
    if (cleanHomepage) qs.set('homepage', cleanHomepage);
    if (params.name.trim()) qs.set('name', params.name.trim().slice(0, 120));
    if (params.countrycode && params.countrycode.trim() && params.countrycode !== 'ALL') {
      qs.set('cc', params.countrycode.trim().toUpperCase().slice(0, 4));
    }
    proxiedLogoUrl = `/api/station-logo?${qs.toString()}`;
  }

  return {
    highResUrl: proxiedLogoUrl || cleanFavicon || fallbackSvg,
    lowResUrl: proxiedLogoUrl || cleanFavicon || fallbackSvg,
    fallbackSvg,
    isHighResSynthesized: false,
    manifestItem,
    palette: manifestItem?.palette ?? getStationBrandPalette(params.stationuuid || params.name),
  };
}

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

  const verified = getStationBrandPalette(cleanName);
  const h = hashStationKey(cleanName.toLowerCase());
  const palette = verified || STATION_PALETTES[h % STATION_PALETTES.length];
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
 * CORS-clean ambient colour extraction.
 */
export function resolveStationArtworkUrl(params: {
  favicon?: string | null;
  homepage?: string | null;
  name: string;
  countrycode?: string | null;
  tags?: string[];
  stationuuid?: string | null;
  preferHighRes?: boolean;
}): string {
  const rawFavicon = (params.favicon || '').trim();
  const rawHomepage = (params.homepage || '').trim();
  const manifestItem = getStationManifestItem({
    name: params.name,
    stationuuid: params.stationuuid || undefined,
    tags: params.tags,
  });
  const knownOfficial =
    (params.stationuuid ? KNOWN_OFFICIAL_STATION_LOGOS[params.stationuuid] : undefined) ||
    (manifestItem?.stationuuid ? KNOWN_OFFICIAL_STATION_LOGOS[manifestItem.stationuuid] : undefined);

  if (rawFavicon.startsWith('/api/station-logo?')) {
    return rawFavicon;
  }

  const effectiveRawFavicon = isSynthesizedStationArtworkUrl(rawFavicon)
    ? knownOfficial?.favicon || ''
    : rawFavicon || knownOfficial?.favicon || '';
  const effectiveRawHomepage = rawHomepage || knownOfficial?.homepage || '';

  const cleanFavicon =
    isValidHttpUrl(effectiveRawFavicon) &&
    !isDemoAlbumArtworkUrl(effectiveRawFavicon) &&
    !isSynthesizedStationArtworkUrl(effectiveRawFavicon) &&
    !isPlaceholderAvatarUrl(effectiveRawFavicon)
      ? effectiveRawFavicon
      : '';
  const cleanHomepage = isValidHttpUrl(effectiveRawHomepage) ? effectiveRawHomepage : '';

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
 * Upgrades persisted RadioStation records (e.g. saved favourites) that still carry
 * legacy demo album art paths, synthesized vinyl placeholders, or unproxied `http://` favicon URLs.
 */
export function normalizePersistedRadioStation(station: RadioStation): RadioStation {
  if (!station) return station;
  const fav = (station.favicon || '').trim();
  const needsUpgrade =
    !fav ||
    isDemoAlbumArtworkUrl(fav) ||
    isSynthesizedStationArtworkUrl(fav) ||
    isPlaceholderAvatarUrl(fav) ||
    fav.startsWith('http://') ||
    /\.ico(?:$|\?)/i.test(fav);

  if (!needsUpgrade) return station;

  const knownOfficial = KNOWN_OFFICIAL_STATION_LOGOS[station.stationuuid];
  const fallbackFavicon =
    isDemoAlbumArtworkUrl(fav) || isSynthesizedStationArtworkUrl(fav)
      ? knownOfficial?.favicon || ''
      : fav || knownOfficial?.favicon || '';

  return {
    ...station,
    favicon: resolveStationArtworkUrl({
      favicon: fallbackFavicon,
      homepage: station.homepage || knownOfficial?.homepage,
      name: station.name,
      countrycode: station.countrycode,
      tags: station.tags,
      stationuuid: station.stationuuid,
    }),
  };
}

/**
 * Upgrades persisted live-radio Track records (e.g. "Listening to last" / saved queue)
 * that previously stored unrelated demo album covers, synthesized vinyl placeholders, or blocked HTTP favicons.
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
    isSynthesizedStationArtworkUrl(cover) ||
    isPlaceholderAvatarUrl(cover) ||
    cover.startsWith('http://') ||
    /\.ico(?:$|\?)/i.test(cover);

  if (!coverNeedsUpgrade && normalizedStation === track.radioStation) {
    return track;
  }

  const inferredStationUuid =
    normalizedStation?.stationuuid ||
    (track.id.startsWith('radio-') ? track.id.slice('radio-'.length) : undefined);
  const knownOfficial = inferredStationUuid
    ? KNOWN_OFFICIAL_STATION_LOGOS[inferredStationUuid]
    : undefined;

  const upgradedCover = coverNeedsUpgrade
    ? normalizedStation?.favicon ||
      resolveStationArtworkUrl({
        favicon:
          isDemoAlbumArtworkUrl(cover) || isSynthesizedStationArtworkUrl(cover)
            ? knownOfficial?.favicon || ''
            : cover || knownOfficial?.favicon || '',
        homepage: normalizedStation?.homepage || knownOfficial?.homepage,
        name: normalizedStation?.name || track.title,
        countrycode: normalizedStation?.countrycode || track.countryCode,
        tags: normalizedStation?.tags,
        stationuuid: inferredStationUuid,
      })
    : cover;

  return {
    ...track,
    coverUrl: upgradedCover,
    ...(normalizedStation ? { radioStation: normalizedStation } : {}),
  };
}
