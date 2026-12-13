import { CURATED_RADIO_PACKS, type CuratedRadioPack } from '../../data/curatedRadioPacks';
import {
  COUNTRY_OPTIONS,
  getCountryName,
  RADIO_GENRES,
} from '../../services/localeService';
import type { RadioCodecFilter, RadioSortBy } from '../../services/radioBrowserService';
import type { RadioStation, Track } from '../../types/media';

export interface RadioFilterCriteria {
  query: string;
  tag: string;
  minBitrate: number;
  codec: RadioCodecFilter;
  sortBy: RadioSortBy;
  language?: string;
  savedOnly?: boolean;
}

export interface RadioLanguageOption {
  id: string;
  label: string;
  countryCodes: string[];
  tagKeywords: string[];
}

export interface RadioGenreShelfItem {
  id: string;
  label: string;
  stationCount: number;
  active: boolean;
  accentFrom: string;
  accentTo: string;
}

export interface RadioCountryShelfItem {
  code: string;
  name: string;
  languageLabel: string;
  stationCount: number;
  active: boolean;
}

export type RadioShelfKey =
  | 'favourites'
  | 'near-you'
  | 'curated-packs'
  | 'genres'
  | 'countries';

export interface RadioShelfOrderEntry {
  id: RadioShelfKey;
  title: string;
  subtitle: string;
  itemCount: number;
}

export const RADIO_LANGUAGE_OPTIONS: RadioLanguageOption[] = [
  { id: 'ALL', label: 'All languages', countryCodes: [], tagKeywords: [] },
  {
    id: 'en',
    label: 'English',
    countryCodes: ['GB', 'US', 'IE', 'CA', 'AU', 'NZ', 'ZA', 'SG', 'PH'],
    tagKeywords: ['english', 'bbc', 'uk', 'london', 'npr'],
  },
  {
    id: 'fr',
    label: 'French',
    countryCodes: ['FR', 'BE', 'CH', 'CA'],
    tagKeywords: ['french', 'francais', 'français', 'paris', 'fip'],
  },
  {
    id: 'de',
    label: 'German',
    countryCodes: ['DE', 'AT', 'CH'],
    tagKeywords: ['german', 'deutsch', 'berlin'],
  },
  {
    id: 'es',
    label: 'Spanish',
    countryCodes: ['ES', 'MX', 'AR'],
    tagKeywords: ['spanish', 'espanol', 'español', 'latin'],
  },
  {
    id: 'ja',
    label: 'Japanese',
    countryCodes: ['JP'],
    tagKeywords: ['japanese', 'japan', 'tokyo', 'j-pop', 'jpop'],
  },
  {
    id: 'sv',
    label: 'Swedish',
    countryCodes: ['SE'],
    tagKeywords: ['swedish', 'svenska', 'stockholm'],
  },
  {
    id: 'nl',
    label: 'Dutch',
    countryCodes: ['NL', 'BE'],
    tagKeywords: ['dutch', 'nederlands', 'amsterdam'],
  },
  {
    id: 'it',
    label: 'Italian',
    countryCodes: ['IT', 'CH'],
    tagKeywords: ['italian', 'italiano', 'roma', 'milano'],
  },
  {
    id: 'pt',
    label: 'Portuguese',
    countryCodes: ['PT', 'BR'],
    tagKeywords: ['portuguese', 'portugues', 'português', 'brasil', 'brazil'],
  },
  {
    id: 'ko',
    label: 'Korean',
    countryCodes: ['KR'],
    tagKeywords: ['korean', 'k-pop', 'kpop', 'seoul'],
  },
];

const COUNTRY_LANGUAGE_LABELS: Record<string, string> = {
  ALL: 'All languages',
  GB: 'English',
  US: 'English',
  IE: 'English',
  CA: 'English · French',
  AU: 'English',
  NZ: 'English',
  ZA: 'English',
  SG: 'English',
  PH: 'English · Filipino',
  IN: 'English · Hindi',
  FR: 'French',
  DE: 'German',
  AT: 'German',
  CH: 'German · French',
  ES: 'Spanish',
  MX: 'Spanish',
  AR: 'Spanish',
  IT: 'Italian',
  JP: 'Japanese',
  KR: 'Korean',
  SE: 'Swedish',
  NO: 'Norwegian',
  DK: 'Danish',
  FI: 'Finnish',
  NL: 'Dutch',
  BE: 'Dutch · French',
  PL: 'Polish',
  PT: 'Portuguese',
  BR: 'Portuguese',
};

const FEATURED_COUNTRY_ORDER = [
  'GB',
  'US',
  'FR',
  'DE',
  'JP',
  'SE',
  'NL',
  'IE',
  'CA',
  'AU',
  'ES',
  'IT',
  'BR',
  'KR',
  'ALL',
];

const GENRE_ACCENTS: Record<string, [string, string]> = {
  electronic: ['#4F46E5', '#1E1B4B'],
  alternative: ['#BE123C', '#27121C'],
  jazz: ['#B45309', '#1C1917'],
  classical: ['#1D4ED8', '#0F172A'],
  ambient: ['#0F766E', '#0B1726'],
  pop: ['#DB2777', '#2E1065'],
  soul: ['#9A3412', '#18181B'],
  '80s': ['#7E22CE', '#1E1B4B'],
  rock: ['#991B1B', '#18181B'],
  'lo-fi': ['#0E7490', '#0F172A'],
  chillout: ['#047857', '#0B1726'],
  news: ['#334155', '#09090B'],
  talk: ['#475569', '#09090B'],
};

const FALLBACK_GENRE_ACCENTS: Array<[string, string]> = [
  ['#3730A3', '#111827'],
  ['#9F1239', '#18181B'],
  ['#115E59', '#0F172A'],
  ['#92400E', '#1C1917'],
  ['#1E40AF', '#0F172A'],
];

function dedupeStations(stations: RadioStation[]): RadioStation[] {
  const seen = new Set<string>();
  const result: RadioStation[] = [];
  for (const station of stations) {
    if (!station?.stationuuid || seen.has(station.stationuuid)) continue;
    seen.add(station.stationuuid);
    result.push(station);
  }
  return result;
}

export function formatTitleCase(value: string): string {
  return value
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function matchesLanguageFilter(
  station: RadioStation,
  languageId?: string
): boolean {
  const clean = (languageId || 'ALL').trim().toLowerCase();
  if (!clean || clean === 'all') return true;
  const option = RADIO_LANGUAGE_OPTIONS.find((opt) => opt.id.toLowerCase() === clean);
  if (!option) return true;

  const cc = (station.countrycode || '').trim().toUpperCase();
  if (cc && option.countryCodes.includes(cc)) {
    return true;
  }

  const haystack = [
    station.name,
    station.country,
    ...(station.tags || []),
  ]
    .join(' ')
    .toLowerCase();

  return option.tagKeywords.some((kw) => haystack.includes(kw));
}

export function filterRadioStations(
  stations: RadioStation[],
  criteria: RadioFilterCriteria,
  options?: {
    favoriteIds?: Set<string>;
    isSearchActive?: boolean;
  }
): RadioStation[] {
  const tag = (criteria.tag || '').trim().toLowerCase();
  const codec = (criteria.codec || 'ALL').toUpperCase();
  const minBitrate = Number.isFinite(criteria.minBitrate) ? criteria.minBitrate : 0;
  const savedOnly = Boolean(criteria.savedOnly);
  const favoriteIds = options?.favoriteIds;
  const isSearchActive = Boolean(options?.isSearchActive);

  return dedupeStations(stations).filter((station) => {
    if (savedOnly && favoriteIds && !favoriteIds.has(station.stationuuid)) {
      return false;
    }
    if (minBitrate > 0 && (station.bitrate || 0) < minBitrate) {
      return false;
    }
    if (codec !== 'ALL' && !(station.codec || '').toUpperCase().includes(codec)) {
      return false;
    }
    if (!matchesLanguageFilter(station, criteria.language)) {
      return false;
    }
    if (!isSearchActive && tag && tag !== 'all') {
      const hasTag =
        station.tags.some((t) => t.toLowerCase().includes(tag)) ||
        station.name.toLowerCase().includes(tag);
      if (!hasTag) return false;
    }
    return true;
  });
}

export function buildFavouritesShelf(
  favoriteStations: RadioStation[],
  criteria?: Partial<RadioFilterCriteria>
): RadioStation[] {
  const unique = dedupeStations(favoriteStations);
  if (!criteria) return unique;

  const hasActiveCriteria =
    (criteria.minBitrate ?? 0) > 0 ||
    (criteria.codec && criteria.codec !== 'ALL') ||
    (criteria.language && criteria.language !== 'ALL') ||
    (criteria.tag && criteria.tag.toLowerCase() !== 'all') ||
    Boolean(criteria.query?.trim());

  if (!hasActiveCriteria) return unique;

  const query = (criteria.query || '').trim().toLowerCase();
  return filterRadioStations(unique, {
    query: criteria.query || '',
    tag: criteria.tag || 'All',
    minBitrate: criteria.minBitrate || 0,
    codec: criteria.codec || 'ALL',
    sortBy: criteria.sortBy || 'clickcount',
    language: criteria.language || 'ALL',
    savedOnly: false,
  }).filter((station) => {
    if (!query) return true;
    return (
      station.name.toLowerCase().includes(query) ||
      station.country.toLowerCase().includes(query) ||
      station.tags.some((t) => t.toLowerCase().includes(query))
    );
  });
}

export function buildNearYouShelf(
  stations: RadioStation[],
  countryCode: string
): RadioStation[] {
  const unique = dedupeStations(stations);
  const targetCode = (countryCode || 'ALL').trim().toUpperCase();
  if (targetCode === 'ALL') {
    return unique;
  }

  const highlighted: RadioStation[] = [];
  const localMatches: RadioStation[] = [];
  const other: RadioStation[] = [];

  for (const station of unique) {
    const cc = (station.countrycode || '').trim().toUpperCase();
    if (targetCode === 'GB' && station.isHighlightedUK) {
      highlighted.push(station);
    } else if (cc === targetCode) {
      localMatches.push(station);
    } else {
      other.push(station);
    }
  }

  return [...highlighted, ...localMatches, ...other];
}

export function buildGenreShelfItems(
  stations: RadioStation[],
  activeTag: string
): RadioGenreShelfItem[] {
  const baseGenres = RADIO_GENRES.filter((g) => g.toLowerCase() !== 'all');
  const lowerSet = new Set(baseGenres.map((g) => g.toLowerCase()));
  const counts = new Map<string, number>();

  for (const station of stations) {
    const seenForStation = new Set<string>();
    for (const rawTag of station.tags || []) {
      const clean = rawTag.trim().toLowerCase();
      if (!clean || clean.length < 2 || clean.length > 22 || seenForStation.has(clean)) {
        continue;
      }
      seenForStation.add(clean);
      counts.set(clean, (counts.get(clean) ?? 0) + 1);
    }
  }

  const dynamicGenres = Array.from(counts.entries())
    .filter(([tag]) => !lowerSet.has(tag))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([tag]) => formatTitleCase(tag));

  const combined: string[] = [...baseGenres, ...dynamicGenres];
  const cleanActive = (activeTag || 'All').trim().toLowerCase();
  if (
    cleanActive &&
    cleanActive !== 'all' &&
    !combined.some((g) => g.toLowerCase() === cleanActive)
  ) {
    combined.unshift(formatTitleCase(activeTag));
  }

  return combined.map((label, idx) => {
    const id = label.toLowerCase();
    const matchedCount = stations.reduce((acc, st) => {
      const hit =
        st.tags.some((t) => t.toLowerCase().includes(id)) ||
        st.name.toLowerCase().includes(id);
      return acc + (hit ? 1 : 0);
    }, 0);
    const [accentFrom, accentTo] =
      GENRE_ACCENTS[id] ?? FALLBACK_GENRE_ACCENTS[idx % FALLBACK_GENRE_ACCENTS.length];
    return {
      id,
      label,
      stationCount: matchedCount,
      active: id === cleanActive,
      accentFrom,
      accentTo,
    };
  });
}

export function buildCountryShelfItems(
  stations: RadioStation[],
  activeCountryCode: string
): RadioCountryShelfItem[] {
  const activeUpper = (activeCountryCode || 'GB').trim().toUpperCase();
  const counts = new Map<string, number>();
  for (const st of stations) {
    const cc = (st.countrycode || '').trim().toUpperCase();
    if (!cc) continue;
    counts.set(cc, (counts.get(cc) ?? 0) + 1);
  }

  const orderedCodes: string[] = [];
  const pushUnique = (code: string) => {
    const upper = code.trim().toUpperCase();
    if (!upper || orderedCodes.includes(upper)) return;
    orderedCodes.push(upper);
  };

  pushUnique(activeUpper);
  for (const code of FEATURED_COUNTRY_ORDER) {
    pushUnique(code);
  }
  for (const opt of COUNTRY_OPTIONS) {
    pushUnique(opt.code);
  }

  return orderedCodes.map((code) => ({
    code,
    name: getCountryName(code),
    languageLabel: COUNTRY_LANGUAGE_LABELS[code] ?? 'Local',
    stationCount: code === 'ALL' ? stations.length : counts.get(code) ?? 0,
    active: code === activeUpper,
  }));
}

export function buildRadioShelfOrder(params: {
  favouritesCount: number;
  nearYouCount: number;
  countryCode: string;
  curatedPacksCount?: number;
  genresCount: number;
  countriesCount: number;
}): RadioShelfOrderEntry[] {
  const shelves: RadioShelfOrderEntry[] = [];

  if (params.favouritesCount > 0) {
    shelves.push({
      id: 'favourites',
      title: 'Favourites',
      subtitle: 'Your saved live stations, ready in one tap',
      itemCount: params.favouritesCount,
    });
  }

  const countryName = getCountryName(params.countryCode);
  shelves.push({
    id: 'near-you',
    title: 'Near you',
    subtitle:
      params.countryCode === 'ALL'
        ? 'Popular live streams worldwide'
        : `Live broadcasts in ${countryName}`,
    itemCount: params.nearYouCount,
  });

  shelves.push({
    id: 'curated-packs',
    title: 'Curated packs',
    subtitle: 'Hand-picked radio moods, bitrates, and regions',
    itemCount: params.curatedPacksCount ?? CURATED_RADIO_PACKS.length,
  });

  shelves.push({
    id: 'genres',
    title: 'Genres',
    subtitle: 'Jump straight into a style sideways',
    itemCount: params.genresCount,
  });

  shelves.push({
    id: 'countries',
    title: 'Countries',
    subtitle: 'Explore broadcasters by country and language',
    itemCount: params.countriesCount,
  });

  return shelves;
}

export function formatStationBitrateCodec(station: Pick<RadioStation, 'bitrate' | 'codec'>): string {
  const codec = (station.codec || '').trim().toUpperCase();
  const bitrate = Number.isFinite(station.bitrate) && station.bitrate > 0
    ? Math.round(station.bitrate)
    : 0;

  if (bitrate > 0 && codec) {
    return `${bitrate} kbps · ${codec}`;
  }
  if (bitrate > 0) {
    return `${bitrate} kbps`;
  }
  if (codec) {
    return codec;
  }
  return 'Live stream';
}

export function getStationPrimaryGenre(station: Pick<RadioStation, 'tags'>): string {
  const firstValid = (station.tags || []).find((t) => t && t.trim().length > 0);
  if (!firstValid) return 'Live radio';
  return formatTitleCase(firstValid);
}

export function getStationNowPlayingText(
  station: RadioStation & { nowPlaying?: string; liveTrackTitle?: string; liveTrackArtist?: string; liveShowName?: string },
  currentTrack?: Track | null
): string | null {
  const isActiveStation =
    Boolean(currentTrack) &&
    (currentTrack?.id === `radio-${station.stationuuid}` ||
      currentTrack?.radioStation?.stationuuid === station.stationuuid);

  if (isActiveStation && currentTrack) {
    const title = (currentTrack.liveTrackTitle || '').trim();
    const artist = (currentTrack.liveTrackArtist || '').trim();
    const show = (currentTrack.liveShowName || '').trim();
    if (title && artist) return `${artist} — ${title}`;
    if (title) return title;
    if (show) return show;
  }

  const inlineNowPlaying = (station.nowPlaying || '').trim();
  if (inlineNowPlaying) return inlineNowPlaying;

  const inlineTitle = (station.liveTrackTitle || '').trim();
  const inlineArtist = (station.liveTrackArtist || '').trim();
  if (inlineTitle && inlineArtist) return `${inlineArtist} — ${inlineTitle}`;
  if (inlineTitle) return inlineTitle;

  const inlineShow = (station.liveShowName || '').trim();
  if (inlineShow) return inlineShow;

  return null;
}

export function matchActiveCuratedPack(params: {
  countryCode: string;
  tag: string;
  minBitrate: number;
  codec: RadioCodecFilter;
  isSearchActive: boolean;
  savedOnly: boolean;
  language?: string;
}): CuratedRadioPack | null {
  if (
    params.isSearchActive ||
    params.savedOnly ||
    params.codec !== 'ALL' ||
    (params.language && params.language !== 'ALL')
  ) {
    return null;
  }
  return (
    CURATED_RADIO_PACKS.find(
      (pack) =>
        params.countryCode === pack.countryCode &&
        params.tag.toLowerCase() === pack.tag.toLowerCase() &&
        params.minBitrate === pack.minBitrate
    ) ?? null
  );
}

export function buildCarModeFavourites(
  favoriteStations: RadioStation[],
  maxItems = 6
): RadioStation[] {
  return dedupeStations(favoriteStations).slice(0, Math.max(0, maxItems));
}
