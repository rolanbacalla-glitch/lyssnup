import obsidianTideCover from '../assets/images/album_obsidian_tide_1795936403854.jpg';
import solarDriftCover from '../assets/images/album_solar_drift_1795936404957.jpg';
import velvetEchoCover from '../assets/images/album_velvet_echo_1795936402823.jpg';
import emeraldStaticCover from '../assets/images/album_emerald_static_1795936405736.jpg';
import quartzNocturneCover from '../assets/images/album_quartz_nocturne_1795936406231.jpg';
import cobaltHorizonCover from '../assets/images/album_cobalt_horizon_1795936405558.jpg';

import type {
  QualityOption,
  RadioStation,
  StreamingQualityTier,
  Track,
} from '../types/media';

interface RawRadioBrowserStation {
  stationuuid: string;
  name: string;
  url: string;
  url_resolved: string;
  homepage: string;
  favicon: string;
  countrycode: string;
  country: string;
  tags: string;
  codec: string;
  bitrate: number;
  votes: number;
}

export interface RadioStationWithQualities extends RadioStation {
  availableQualities?: QualityOption[];
}

export type RadioSortBy =
  | 'clickcount'
  | 'clicktimestamp'
  | 'votes'
  | 'bitrate'
  | 'name';

export type RadioCodecFilter = 'ALL' | 'MP3' | 'AAC' | 'FLAC' | 'OGG';

export interface RadioSearchParams {
  countryCode: string;
  query?: string;
  tag?: string;
  minBitrate?: number;
  codec?: RadioCodecFilter;
  sortBy?: RadioSortBy;
  offset?: number;
  limit?: number;
}

export interface RadioSearchResult {
  stations: RadioStationWithQualities[];
  hasMore: boolean;
  nextOffset: number;
}

const UK_FEATURED_STATIONS: RadioStationWithQualities[] = [
  {
    stationuuid: 'uk-bbc-6music',
    name: 'BBC Radio 6 Music',
    url: 'https://stream.live.vc.bbcmedia.co.uk/bbc_6music',
    urlResolved: 'https://stream.live.vc.bbcmedia.co.uk/bbc_6music',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_6music',
    favicon: obsidianTideCover,
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['alternative', 'electronic', 'indie'],
    codec: 'MP3',
    bitrate: 320,
    votes: 9800,
    bbcServiceId: 'bbc_6music',
    isHighlightedUK: true,
    availableQualities: [
      {
        id: 'best',
        label: 'HD Broadcast (Best)',
        badge: 'LIVE RADIO · GB · 320KBPS',
        sampleRate: '320 kbps MP3',
        bitDepth: 'Live Stream',
        format: 'MP3',
        bitrateKbps: 320,
        streamUrl: 'https://stream.live.vc.bbcmedia.co.uk/bbc_6music',
      },
      {
        id: 'high',
        label: 'Standard FM',
        badge: 'LIVE RADIO · GB · 128KBPS',
        sampleRate: '128 kbps MP3',
        bitDepth: 'Live Stream',
        format: 'MP3',
        bitrateKbps: 128,
        streamUrl: 'https://stream.live.vc.bbcmedia.co.uk/bbc_6music',
      },
    ],
  },
  {
    stationuuid: 'uk-nts-1',
    name: 'NTS Radio 1',
    url: 'https://stream-relay-geo.ntslive.net/stream',
    urlResolved: 'https://stream-relay-geo.ntslive.net/stream',
    homepage: 'https://www.nts.live',
    favicon: emeraldStaticCover,
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['electronic', 'ambient', 'experimental'],
    codec: 'MP3',
    bitrate: 192,
    votes: 9400,
    isHighlightedUK: true,
    availableQualities: [
      {
        id: 'best',
        label: 'High Bitrate (Best)',
        badge: 'LIVE RADIO · GB · 192KBPS',
        sampleRate: '192 kbps MP3',
        bitDepth: 'Live Stream',
        format: 'MP3',
        bitrateKbps: 192,
        streamUrl: 'https://stream-relay-geo.ntslive.net/stream',
      },
      {
        id: 'standard',
        label: 'Data Saver',
        badge: 'LIVE RADIO · GB · 96KBPS',
        sampleRate: '96 kbps MP3',
        bitDepth: 'Live Stream',
        format: 'MP3',
        bitrateKbps: 96,
        streamUrl: 'https://stream-relay-geo.ntslive.net/stream',
      },
    ],
  },
  {
    stationuuid: 'uk-capital-fm',
    name: 'Capital FM UK',
    url: 'https://media-ice.musicradio.com/CapitalUKMP3',
    urlResolved: 'https://media-ice.musicradio.com/CapitalUKMP3',
    homepage: 'https://www.capitalfm.com',
    favicon: velvetEchoCover,
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['pop', 'hits', 'dance'],
    codec: 'MP3',
    bitrate: 128,
    votes: 8600,
    isHighlightedUK: true,
    availableQualities: [
      {
        id: 'best',
        label: 'MP3 High (Best)',
        badge: 'LIVE RADIO · GB · 128KBPS',
        sampleRate: '128 kbps MP3',
        bitDepth: 'Live Stream',
        format: 'MP3',
        bitrateKbps: 128,
        streamUrl: 'https://media-ice.musicradio.com/CapitalUKMP3',
      },
      {
        id: 'standard',
        label: 'AAC Low Bandwidth',
        badge: 'LIVE RADIO · GB · 48KBPS',
        sampleRate: '48 kbps AAC',
        bitDepth: 'Live Stream',
        format: 'AAC',
        bitrateKbps: 48,
        streamUrl: 'https://media-ice.musicradio.com/CapitalUK',
      },
    ],
  },
  {
    stationuuid: 'uk-jazz-fm',
    name: 'Jazz FM UK',
    url: 'https://edge-bauerall-01-gos2.sharp-stream.com/jazz.mp3',
    urlResolved: 'https://edge-bauerall-01-gos2.sharp-stream.com/jazz.mp3',
    homepage: 'https://planetradio.co.uk/jazz-fm',
    favicon: solarDriftCover,
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['jazz', 'soul', 'blues'],
    codec: 'MP3',
    bitrate: 128,
    votes: 7900,
    isHighlightedUK: true,
  },
  {
    stationuuid: 'uk-classic-fm',
    name: 'Classic FM UK',
    url: 'https://media-ice.musicradio.com/ClassicFMMP3',
    urlResolved: 'https://media-ice.musicradio.com/ClassicFMMP3',
    homepage: 'https://www.classicfm.com',
    favicon: quartzNocturneCover,
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['classical', 'orchestral', 'ambient'],
    codec: 'MP3',
    bitrate: 128,
    votes: 8200,
    isHighlightedUK: true,
    availableQualities: [
      {
        id: 'best',
        label: 'MP3 High (Best)',
        badge: 'LIVE RADIO · GB · 128KBPS',
        sampleRate: '128 kbps MP3',
        bitDepth: 'Live Stream',
        format: 'MP3',
        bitrateKbps: 128,
        streamUrl: 'https://media-ice.musicradio.com/ClassicFMMP3',
      },
      {
        id: 'standard',
        label: 'AAC Compact',
        badge: 'LIVE RADIO · GB · 48KBPS',
        sampleRate: '48 kbps AAC',
        bitDepth: 'Live Stream',
        format: 'AAC',
        bitrateKbps: 48,
        streamUrl: 'https://media-ice.musicradio.com/ClassicFM',
      },
    ],
  },
  {
    stationuuid: 'uk-bbc-radio1',
    name: 'BBC Radio 1',
    url: 'https://stream.live.vc.bbcmedia.co.uk/bbc_radio_one',
    urlResolved: 'https://stream.live.vc.bbcmedia.co.uk/bbc_radio_one',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_radio_one',
    favicon: cobaltHorizonCover,
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['pop', 'electronic', 'dance'],
    codec: 'MP3',
    bitrate: 128,
    votes: 9100,
    bbcServiceId: 'bbc_radio_one',
    isHighlightedUK: true,
  },
  {
    stationuuid: 'uk-bbc-radio2',
    name: 'BBC Radio 2',
    url: 'https://stream.live.vc.bbcmedia.co.uk/bbc_radio_two',
    urlResolved: 'https://stream.live.vc.bbcmedia.co.uk/bbc_radio_two',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_radio_two',
    favicon: solarDriftCover,
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['pop', 'soul', 'alternative'],
    codec: 'MP3',
    bitrate: 128,
    votes: 8800,
    bbcServiceId: 'bbc_radio_two',
    isHighlightedUK: true,
  },
  {
    stationuuid: 'uk-bbc-1xtra',
    name: 'BBC Radio 1Xtra',
    url: 'https://stream.live.vc.bbcmedia.co.uk/bbc_1xtra',
    urlResolved: 'https://stream.live.vc.bbcmedia.co.uk/bbc_1xtra',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_1xtra',
    favicon: velvetEchoCover,
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['electronic', 'soul', 'hip-hop'],
    codec: 'MP3',
    bitrate: 128,
    votes: 7600,
    bbcServiceId: 'bbc_1xtra',
    isHighlightedUK: true,
  },
];

function inferBbcServiceId(name: string, url: string): string | undefined {
  const haystack = `${name} ${url}`.toLowerCase();
  if (haystack.includes('6 music') || haystack.includes('bbc_6music')) return 'bbc_6music';
  if (haystack.includes('1xtra') || haystack.includes('bbc_1xtra')) return 'bbc_1xtra';
  if (haystack.includes('radio 1') || haystack.includes('bbc_radio_one')) return 'bbc_radio_one';
  if (haystack.includes('radio 2') || haystack.includes('bbc_radio_two')) return 'bbc_radio_two';
  if (haystack.includes('radio 3') || haystack.includes('bbc_radio_three')) return 'bbc_radio_three';
  return undefined;
}

const FALLBACK_COVERS = [
  obsidianTideCover,
  emeraldStaticCover,
  solarDriftCover,
  velvetEchoCover,
  quartzNocturneCover,
  cobaltHorizonCover,
];

export function getStationFallbackCover(index: number): string {
  return FALLBACK_COVERS[index % FALLBACK_COVERS.length];
}

function groupRawStations(
  rawList: RawRadioBrowserStation[],
  fallbackCountryCode: string
): RadioStationWithQualities[] {
  const grouped = new Map<string, RadioStationWithQualities[]>();

  rawList.forEach((raw, idx) => {
    const streamUrl = raw.url_resolved || raw.url || '';
    if (!streamUrl.startsWith('https://')) return;

    const cleanName = raw.name.trim();
    if (!cleanName) return;

    const key = cleanName.toLowerCase();
    const cc = (raw.countrycode || fallbackCountryCode || 'GB').toUpperCase();
    const bbcServiceId = inferBbcServiceId(cleanName, streamUrl);
    const isHighlightedUK =
      cc === 'GB' &&
      /bbc radio 6|nts radio|capital fm|jazz fm|classic fm|bbc radio 1|bbc radio 2/i.test(
        cleanName
      );

    const locationNoise = new Set([
      cc.toLowerCase(),
      (raw.country || '').trim().toLowerCase(),
      'uk',
      'gb',
      'united kingdom',
      'great britain',
      'england',
      'scotland',
      'wales',
      'northern ireland',
      'london',
      'usa',
      'us',
      'united states',
    ]);

    const entry: RadioStationWithQualities = {
      stationuuid: raw.stationuuid,
      name: cleanName,
      url: raw.url,
      urlResolved: streamUrl,
      homepage: raw.homepage || '',
      favicon:
        raw.favicon && raw.favicon.startsWith('https://')
          ? raw.favicon
          : getStationFallbackCover(idx),
      countrycode: cc === 'ALL' ? 'INTL' : cc,
      country: raw.country || (cc === 'ALL' ? 'International' : cc),
      tags: raw.tags
        ? raw.tags
            .split(',')
            .map((t) => t.trim().toLowerCase())
            .filter((t) => Boolean(t) && !locationNoise.has(t))
        : [],
      codec: (raw.codec || 'MP3').toUpperCase(),
      bitrate: raw.bitrate || 128,
      votes: raw.votes || 0,
      bbcServiceId,
      isHighlightedUK,
    };

    const bucket = grouped.get(key) ?? [];
    bucket.push(entry);
    grouped.set(key, bucket);
  });

  const mapped: RadioStationWithQualities[] = [];
  for (const variants of grouped.values()) {
    const sorted = [...variants].sort((a, b) => b.bitrate - a.bitrate);
    const best = sorted[0];

    if (sorted.length > 1) {
      const tiers: StreamingQualityTier[] = ['best', 'high', 'standard'];
      const seenBitrates = new Set<number>();
      const options: QualityOption[] = [];

      sorted.forEach((v) => {
        if (seenBitrates.has(v.bitrate) || options.length >= 3) return;
        seenBitrates.add(v.bitrate);
        const tier = tiers[options.length];
        options.push({
          id: tier,
          label:
            options.length === 0
              ? `${v.bitrate} kbps ${v.codec} (Best)`
              : `${v.bitrate} kbps ${v.codec}`,
          badge: `LIVE RADIO · ${v.countrycode} · ${v.bitrate}KBPS`,
          sampleRate: `${v.bitrate} kbps ${v.codec}`,
          bitDepth: 'Live Stream',
          format: v.codec,
          bitrateKbps: v.bitrate,
          streamUrl: v.urlResolved,
        });
      });

      if (options.length > 1) {
        best.availableQualities = options;
      }
    }

    mapped.push(best);
  }

  return mapped;
}

function matchesLocalFilters(
  st: RadioStationWithQualities,
  params: RadioSearchParams
): boolean {
  const q = (params.query ?? '').trim().toLowerCase();
  const tag = (params.tag ?? '').trim().toLowerCase();
  const minBitrate = params.minBitrate ?? 0;
  const codec = params.codec ?? 'ALL';

  if (q) {
    const hay = `${st.name} ${st.tags.join(' ')} ${st.country}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }

  if (tag && tag !== 'all') {
    const matchesTag =
      st.tags.some((t) => t.includes(tag)) || st.name.toLowerCase().includes(tag);
    if (!matchesTag) return false;
  }

  if (minBitrate > 0 && st.bitrate < minBitrate) return false;
  if (codec !== 'ALL' && !st.codec.toUpperCase().includes(codec)) return false;

  return true;
}

export async function searchRadioStations(
  params: RadioSearchParams
): Promise<RadioSearchResult> {
  const upper = params.countryCode.toUpperCase();
  const limit = params.limit ?? 24;
  const offset = params.offset ?? 0;
  const sortBy: RadioSortBy = params.sortBy ?? 'clickcount';
  const reverse = sortBy === 'name' ? 'false' : 'true';

  const searchUrl = new URL('https://de1.api.radio-browser.info/json/stations/search');
  searchUrl.searchParams.set('limit', String(Math.max(limit, 32)));
  searchUrl.searchParams.set('offset', String(offset));
  searchUrl.searchParams.set('order', sortBy);
  searchUrl.searchParams.set('reverse', reverse);
  searchUrl.searchParams.set('hidebroken', 'true');
  searchUrl.searchParams.set('is_https', 'true');

  if (upper !== 'ALL') {
    searchUrl.searchParams.set('countrycode', upper);
  }
  if (params.query?.trim()) {
    searchUrl.searchParams.set('name', params.query.trim());
  }
  if (params.tag && params.tag.toLowerCase() !== 'all') {
    searchUrl.searchParams.set('tag', params.tag.trim().toLowerCase());
  }
  if (params.minBitrate && params.minBitrate > 0) {
    searchUrl.searchParams.set('bitrateMin', String(params.minBitrate));
  }
  if (params.codec && params.codec !== 'ALL') {
    searchUrl.searchParams.set('codec', params.codec);
  }

  try {
    const res = await fetch(searchUrl.toString(), {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Radio Browser HTTP ${res.status}`);
    }
    const rawList = (await res.json()) as RawRadioBrowserStation[];
    const mapped = groupRawStations(rawList, upper);
    const hasMore = rawList.length >= Math.max(limit, 32);

    if (upper === 'GB' && offset === 0) {
      const matchingHighlights = UK_FEATURED_STATIONS.filter((st) =>
        matchesLocalFilters(st, params)
      );
      const combined: RadioStationWithQualities[] = [...matchingHighlights];
      const existingLower = new Set(combined.map((s) => s.name.toLowerCase()));
      for (const st of mapped) {
        if (!existingLower.has(st.name.toLowerCase())) {
          combined.push(st);
          existingLower.add(st.name.toLowerCase());
        }
      }
      return {
        stations: combined,
        hasMore: hasMore || rawList.length >= 24,
        nextOffset: offset + rawList.length,
      };
    }

    return {
      stations: mapped,
      hasMore,
      nextOffset: offset + rawList.length,
    };
  } catch {
    const fallback =
      upper === 'GB' || upper === 'ALL'
        ? UK_FEATURED_STATIONS.filter((st) => matchesLocalFilters(st, params))
        : [];
    return {
      stations: offset === 0 ? fallback : [],
      hasMore: false,
      nextOffset: offset,
    };
  }
}

export async function fetchStationsByCountry(
  countryCode: string
): Promise<RadioStationWithQualities[]> {
  const result = await searchRadioStations({ countryCode, limit: 24, offset: 0 });
  return result.stations;
}

export async function fetchRandomRadioStation(
  countryCode: string,
  tag?: string
): Promise<RadioStationWithQualities | null> {
  const upper = countryCode.toUpperCase();
  const url = new URL('https://de1.api.radio-browser.info/json/stations/search');
  url.searchParams.set('limit', '20');
  url.searchParams.set('order', 'random');
  url.searchParams.set('hidebroken', 'true');
  url.searchParams.set('is_https', 'true');
  url.searchParams.set('bitrateMin', '96');
  if (upper !== 'ALL') {
    url.searchParams.set('countrycode', upper);
  }
  if (tag && tag.toLowerCase() !== 'all') {
    url.searchParams.set('tag', tag.trim().toLowerCase());
  }

  try {
    const res = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rawList = (await res.json()) as RawRadioBrowserStation[];
    const mapped = groupRawStations(rawList, upper);
    if (mapped.length > 0) {
      return mapped[Math.floor(Math.random() * mapped.length)];
    }
  } catch {
    // Fallback below
  }

  return UK_FEATURED_STATIONS[Math.floor(Math.random() * UK_FEATURED_STATIONS.length)];
}

export function stationToTrack(
  station: RadioStationWithQualities,
  preferredTier: StreamingQualityTier = 'best'
): Track {
  const qualities = station.availableQualities;
  const sortedQualities = qualities
    ? [...qualities].sort((a, b) => b.bitrateKbps - a.bitrateKbps)
    : undefined;

  const chosen =
    sortedQualities && sortedQualities.length > 0
      ? preferredTier === 'best'
        ? sortedQualities[0]
        : sortedQualities.find((q) => q.id === preferredTier) ?? sortedQualities[0]
      : undefined;

  const codec = chosen?.format || station.codec || 'STREAM';
  const bitrateNum = chosen?.bitrateKbps || station.bitrate;
  const bitrateLabel = bitrateNum > 0 ? `${bitrateNum}KBPS ` : '';

  return {
    id: `radio-${station.stationuuid}`,
    title: station.name,
    artist: station.tags.slice(0, 2).join(' · ') || 'Live Broadcast',
    album: station.tags.slice(0, 2).join(' · ') || 'Live FM / Internet Radio',
    duration: 0,
    coverUrl: station.favicon || obsidianTideCover,
    palette: {
      primary: '#be123c',
      secondary: '#1e1b4b',
      tertiary: '#38bdf8',
      glow: 'rgba(190, 18, 60, 0.45)',
    },
    source: 'radio',
    qualityBadge: chosen?.badge || `LIVE RADIO · ${station.countrycode}`,
    sampleRate: chosen?.sampleRate || `${bitrateLabel}${codec}`.trim(),
    bitDepth: 'Live Stream',
    format: codec,
    availableQualities: sortedQualities,
    selectedQualityId: chosen?.id ?? 'best',
    lrcLyrics: '',
    streamUrl: chosen?.streamUrl || station.urlResolved || station.url,
    isLiveRadio: true,
    radioStation: station,
    countryCode: station.countrycode,
  };
}
