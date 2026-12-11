import type {
  QualityOption,
  RadioStation,
  StreamingQualityTier,
  Track,
} from '../types/media';
import {
  generateStationBrandArtwork,
  isPlaceholderAvatarUrl,
  isValidHttpUrl,
  resolveStationArtworkUrl,
} from '../utils/stationArtwork';
import { getStationBrandPalette } from '../data/stationPalettes';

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
  fallbackUrls?: string[];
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
    url: 'https://as-hls-ww-live.akamaized.net/pool_81827798/live/ww/bbc_6music/bbc_6music.isml/bbc_6music-audio%3d320000.norewind.m3u8',
    urlResolved: 'https://as-hls-ww-live.akamaized.net/pool_81827798/live/ww/bbc_6music/bbc_6music.isml/bbc_6music-audio%3d320000.norewind.m3u8',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_6music',
    favicon: resolveStationArtworkUrl({
      favicon: 'https://sounds.files.bbci.co.uk/3.7.0/networks/bbc_6music/colour_default.svg',
      homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_6music',
      name: 'BBC Radio 6 Music',
      countrycode: 'GB',
    }),
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['alternative', 'electronic', 'indie'],
    codec: 'AAC',
    bitrate: 320,
    votes: 9800,
    bbcServiceId: 'bbc_6music',
    isHighlightedUK: true,
    availableQualities: [
      {
        id: 'best',
        label: 'HD Broadcast (Best)',
        badge: 'LIVE RADIO · GB · 320KBPS',
        sampleRate: '320 kbps AAC',
        bitDepth: 'Live HLS Stream',
        format: 'AAC',
        bitrateKbps: 320,
        streamUrl: 'https://as-hls-ww-live.akamaized.net/pool_81827798/live/ww/bbc_6music/bbc_6music.isml/bbc_6music-audio%3d320000.norewind.m3u8',
      },
      {
        id: 'high',
        label: 'Standard FM',
        badge: 'LIVE RADIO · GB · 128KBPS',
        sampleRate: '128 kbps AAC',
        bitDepth: 'Live HLS Stream',
        format: 'AAC',
        bitrateKbps: 128,
        streamUrl: 'https://as-hls-ww-live.akamaized.net/pool_81827798/live/ww/bbc_6music/bbc_6music.isml/bbc_6music-audio%3d128000.norewind.m3u8',
      },
    ],
  },
  {
    stationuuid: 'uk-nts-1',
    name: 'NTS Radio 1',
    url: 'https://stream-relay-geo.ntslive.net/stream',
    urlResolved: 'https://audio-edge-vqwx4.yyz.g.radiomast.io/nts1',
    homepage: 'https://www.nts.live',
    favicon: resolveStationArtworkUrl({
      favicon: 'https://www.nts.live/apple-touch-icon.png',
      homepage: 'https://www.nts.live',
      name: 'NTS Radio 1',
      countrycode: 'GB',
    }),
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['electronic', 'ambient', 'experimental'],
    codec: 'MP3',
    bitrate: 256,
    votes: 9400,
    isHighlightedUK: true,
    fallbackUrls: ['https://stream-relay-geo.ntslive.net/stream'],
    availableQualities: [
      {
        id: 'best',
        label: 'High Bitrate (Best)',
        badge: 'LIVE RADIO · GB · 256KBPS',
        sampleRate: '256 kbps MP3',
        bitDepth: 'Live Stream',
        format: 'MP3',
        bitrateKbps: 256,
        streamUrl: 'https://audio-edge-vqwx4.yyz.g.radiomast.io/nts1',
      },
      {
        id: 'standard',
        label: 'Relay Mirror',
        badge: 'LIVE RADIO · GB · 192KBPS',
        sampleRate: '192 kbps MP3',
        bitDepth: 'Live Stream',
        format: 'MP3',
        bitrateKbps: 192,
        streamUrl: 'https://stream-relay-geo.ntslive.net/stream',
      },
    ],
  },
  {
    stationuuid: 'uk-capital-fm',
    name: 'Capital FM UK',
    url: 'https://media-ssl.musicradio.com/CapitalUKMP3',
    urlResolved: 'https://media-ssl.musicradio.com/CapitalUKMP3',
    homepage: 'https://www.capitalfm.com',
    favicon: resolveStationArtworkUrl({
      favicon: 'https://www.capitalfm.com/assets_v4r/capital/img/favicon-196x196.png',
      homepage: 'https://www.capitalfm.com',
      name: 'Capital FM UK',
      countrycode: 'GB',
    }),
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
        streamUrl: 'https://media-ssl.musicradio.com/CapitalUKMP3',
      },
      {
        id: 'standard',
        label: 'AAC Low Bandwidth',
        badge: 'LIVE RADIO · GB · 48KBPS',
        sampleRate: '48 kbps AAC',
        bitDepth: 'Live Stream',
        format: 'AAC',
        bitrateKbps: 48,
        streamUrl: 'https://media-ssl.musicradio.com/CapitalUK',
      },
    ],
  },
  {
    stationuuid: 'uk-jazz-london',
    name: 'Jazz London Radio',
    url: 'https://radio.canstream.co.uk:8075/live.mp3',
    urlResolved: 'https://radio.canstream.co.uk:8075/live.mp3',
    homepage: 'https://www.jazzlondonradio.com/',
    favicon: resolveStationArtworkUrl({
      favicon: 'https://www.jazzlondonradio.com/images/favicon.ico',
      homepage: 'https://www.jazzlondonradio.com/',
      name: 'Jazz London Radio',
      countrycode: 'GB',
    }),
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['jazz', 'soul', 'blues'],
    codec: 'MP3',
    bitrate: 256,
    votes: 7900,
    isHighlightedUK: true,
    fallbackUrls: ['https://radio.canstream.co.uk:8075/live.aac'],
    availableQualities: [
      {
        id: 'best',
        label: 'MP3 High (Best)',
        badge: 'LIVE RADIO · GB · 256KBPS',
        sampleRate: '256 kbps MP3',
        bitDepth: 'Live Stream',
        format: 'MP3',
        bitrateKbps: 256,
        streamUrl: 'https://radio.canstream.co.uk:8075/live.mp3',
      },
      {
        id: 'standard',
        label: 'AAC Compact',
        badge: 'LIVE RADIO · GB · 64KBPS',
        sampleRate: '64 kbps AAC',
        bitDepth: 'Live Stream',
        format: 'AAC',
        bitrateKbps: 64,
        streamUrl: 'https://radio.canstream.co.uk:8075/live.aac',
      },
    ],
  },
  {
    stationuuid: 'uk-classic-fm',
    name: 'Classic FM UK',
    url: 'https://media-ssl.musicradio.com/ClassicFMMP3',
    urlResolved: 'https://media-ssl.musicradio.com/ClassicFMMP3',
    homepage: 'https://www.classicfm.com',
    favicon: resolveStationArtworkUrl({
      favicon: 'https://www.classicfm.com/assets_v4r/classic/img/favicon-196x196.png',
      homepage: 'https://www.classicfm.com',
      name: 'Classic FM UK',
      countrycode: 'GB',
    }),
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
        streamUrl: 'https://media-ssl.musicradio.com/ClassicFMMP3',
      },
      {
        id: 'standard',
        label: 'AAC Compact',
        badge: 'LIVE RADIO · GB · 48KBPS',
        sampleRate: '48 kbps AAC',
        bitDepth: 'Live Stream',
        format: 'AAC',
        bitrateKbps: 48,
        streamUrl: 'https://media-ssl.musicradio.com/ClassicFM',
      },
    ],
  },
  {
    stationuuid: 'uk-bbc-radio1',
    name: 'BBC Radio 1',
    url: 'https://as-hls-ww-live.akamaized.net/pool_01505109/live/ww/bbc_radio_one/bbc_radio_one.isml/bbc_radio_one-audio%3d320000.norewind.m3u8',
    urlResolved: 'https://as-hls-ww-live.akamaized.net/pool_01505109/live/ww/bbc_radio_one/bbc_radio_one.isml/bbc_radio_one-audio%3d320000.norewind.m3u8',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_radio_one',
    favicon: resolveStationArtworkUrl({
      favicon: 'https://sounds.files.bbci.co.uk/3.7.0/networks/bbc_radio_one/colour_default.svg',
      homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_radio_one',
      name: 'BBC Radio 1',
      countrycode: 'GB',
    }),
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['pop', 'electronic', 'dance'],
    codec: 'AAC',
    bitrate: 320,
    votes: 9100,
    bbcServiceId: 'bbc_radio_one',
    isHighlightedUK: true,
    fallbackUrls: [
      'https://as-hls-ww-live.akamaized.net/pool_01505109/live/ww/bbc_radio_one/bbc_radio_one.isml/bbc_radio_one-audio%3d128000.norewind.m3u8',
    ],
  },
  {
    stationuuid: 'uk-bbc-radio2',
    name: 'BBC Radio 2',
    url: 'https://as-hls-ww-live.akamaized.net/pool_74208725/live/ww/bbc_radio_two/bbc_radio_two.isml/bbc_radio_two-audio%3d320000.norewind.m3u8',
    urlResolved: 'https://as-hls-ww-live.akamaized.net/pool_74208725/live/ww/bbc_radio_two/bbc_radio_two.isml/bbc_radio_two-audio%3d320000.norewind.m3u8',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_radio_two',
    favicon: resolveStationArtworkUrl({
      favicon: 'https://sounds.files.bbci.co.uk/3.7.0/networks/bbc_radio_two/colour_default.svg',
      homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_radio_two',
      name: 'BBC Radio 2',
      countrycode: 'GB',
    }),
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['pop', 'soul', 'alternative'],
    codec: 'AAC',
    bitrate: 320,
    votes: 8800,
    bbcServiceId: 'bbc_radio_two',
    isHighlightedUK: true,
    fallbackUrls: [
      'https://as-hls-ww-live.akamaized.net/pool_74208725/live/ww/bbc_radio_two/bbc_radio_two.isml/bbc_radio_two-audio%3d128000.norewind.m3u8',
    ],
  },
  {
    stationuuid: 'uk-bbc-1xtra',
    name: 'BBC Radio 1Xtra',
    url: 'https://as-hls-ww-live.akamaized.net/pool_92079267/live/ww/bbc_1xtra/bbc_1xtra.isml/bbc_1xtra-audio%3d128000.norewind.m3u8',
    urlResolved: 'https://as-hls-ww-live.akamaized.net/pool_92079267/live/ww/bbc_1xtra/bbc_1xtra.isml/bbc_1xtra-audio%3d128000.norewind.m3u8',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_1xtra',
    favicon: resolveStationArtworkUrl({
      favicon: 'https://sounds.files.bbci.co.uk/3.7.0/networks/bbc_1xtra/colour_default.svg',
      homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_1xtra',
      name: 'BBC Radio 1Xtra',
      countrycode: 'GB',
    }),
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['electronic', 'soul', 'hip-hop'],
    codec: 'AAC',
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

export function getStationFallbackCover(
  stationOrIndex:
    | number
    | Pick<RadioStation, 'name' | 'countrycode' | 'tags'>
): string {
  if (typeof stationOrIndex === 'number') {
    return generateStationBrandArtwork(`FM ${stationOrIndex + 1}`);
  }
  return generateStationBrandArtwork(
    stationOrIndex.name,
    stationOrIndex.countrycode,
    stationOrIndex.tags
  );
}

const CLIENT_RADIO_MIRRORS = [
  'https://de1.api.radio-browser.info',
  'https://fi1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
];

async function queryRadioBrowserApi(
  searchParams: URLSearchParams
): Promise<RawRadioBrowserStation[]> {
  if (!searchParams.has('hidebroken')) {
    searchParams.set('hidebroken', 'true');
  }
  const qs = searchParams.toString();

  // 1. Try server-side multi-mirror proxy first
  try {
    const proxyRes = await fetch(`/api/radio-search?${qs}`, {
      headers: { Accept: 'application/json' },
    });
    if (proxyRes.ok) {
      const data = (await proxyRes.json()) as unknown;
      if (Array.isArray(data)) {
        return data as RawRadioBrowserStation[];
      }
    }
  } catch {
    // Fall through to direct mirror failover
  }

  // 2. Direct multi-mirror failover
  for (const mirror of CLIENT_RADIO_MIRRORS) {
    try {
      const res = await fetch(`${mirror}/json/stations/search?${qs}`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as unknown;
        if (Array.isArray(data)) {
          return data as RawRadioBrowserStation[];
        }
      }
    } catch {
      // Try next mirror
    }
  }

  throw new Error('All Radio Browser mirrors unreachable');
}

function groupRawStations(
  rawList: RawRadioBrowserStation[],
  fallbackCountryCode: string
): RadioStationWithQualities[] {
  const grouped = new Map<string, RadioStationWithQualities[]>();

  rawList.forEach((raw) => {
    const streamUrl = (raw.url_resolved || raw.url || '').trim();
    if (!streamUrl.startsWith('https://') && !streamUrl.startsWith('http://')) {
      return;
    }

    const cleanName = raw.name.trim();
    if (!cleanName) return;

    const cc = (raw.countrycode || fallbackCountryCode || 'GB').toUpperCase();
    const key = `${cleanName.toLowerCase()}::${cc}`;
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

    const isHlsUrl = streamUrl.split('?')[0].toLowerCase().endsWith('.m3u8');
    let parsedCodec = (raw.codec || '').trim().toUpperCase();
    if (!parsedCodec || parsedCodec === 'UNKNOWN') {
      parsedCodec = isHlsUrl ? 'AAC' : 'MP3';
    }
    let parsedBitrate = raw.bitrate || 0;
    if (parsedBitrate === 0 && isHlsUrl) {
      const bpsMatch = decodeURIComponent(streamUrl).match(/audio=(\d{5,6})/i);
      if (bpsMatch?.[1]) {
        parsedBitrate = Math.round(Number(bpsMatch[1]) / 1000);
      } else {
        parsedBitrate = 128;
      }
    } else if (parsedBitrate === 0) {
      parsedBitrate = 128;
    }

    const rawFavicon = (raw.favicon || '').trim();
    const rawHomepage = (raw.homepage || '').trim();
    const cleanRawFavicon =
      isValidHttpUrl(rawFavicon) && !isPlaceholderAvatarUrl(rawFavicon) ? rawFavicon : '';
    const cleanRawHomepage = isValidHttpUrl(rawHomepage) ? rawHomepage : '';

    const entry: RadioStationWithQualities = {
      stationuuid: raw.stationuuid,
      name: cleanName,
      url: raw.url,
      urlResolved: streamUrl,
      homepage: cleanRawHomepage,
      favicon: cleanRawFavicon,
      countrycode: cc === 'ALL' ? 'INTL' : cc,
      country: raw.country || (cc === 'ALL' ? 'International' : cc),
      tags: raw.tags
        ? raw.tags
            .split(',')
            .map((t) => t.trim().toLowerCase())
            .filter((t) => Boolean(t) && !locationNoise.has(t))
        : [],
      codec: parsedCodec,
      bitrate: parsedBitrate,
      votes: raw.votes || 0,
      bbcServiceId,
      isHighlightedUK,
    };

    const bucket = grouped.get(key) ?? [];
    bucket.push(entry);
    grouped.set(key, bucket);
  });

  const scoreRawFavicon = (fav: string): number => {
    if (!fav || !isValidHttpUrl(fav) || isPlaceholderAvatarUrl(fav)) return 0;
    let score = fav.startsWith('https://') ? 30 : 20;
    const lowerPath = fav.split('?')[0].toLowerCase();
    if (lowerPath.endsWith('.svg')) score += 45;
    else if (lowerPath.endsWith('.png') || lowerPath.endsWith('.webp')) score += 35;
    else if (lowerPath.endsWith('.jpg') || lowerPath.endsWith('.jpeg')) score += 28;
    else if (lowerPath.endsWith('.ico')) score += 5;
    else score += 15;
    if (/(?:196x196|192x192|256x256|512x512|apple-touch|logo)/i.test(fav)) {
      score += 18;
    }
    return score;
  };

  const mapped: RadioStationWithQualities[] = [];
  for (const variants of grouped.values()) {
    const sorted = [...variants].sort((a, b) => {
      const aHttps = a.urlResolved.startsWith('https://') ? 1 : 0;
      const bHttps = b.urlResolved.startsWith('https://') ? 1 : 0;
      if (b.bitrate !== a.bitrate) return b.bitrate - a.bitrate;
      return bHttps - aHttps;
    });
    const best = { ...sorted[0] };

    // Inherit the highest-quality official favicon & homepage across ALL variants of the same station
    let bestFavicon = '';
    let bestFaviconScore = 0;
    let bestHomepage = best.homepage || '';
    for (const v of sorted) {
      const fScore = scoreRawFavicon(v.favicon);
      if (fScore > bestFaviconScore) {
        bestFaviconScore = fScore;
        bestFavicon = v.favicon;
      }
      if (!bestHomepage && v.homepage) {
        bestHomepage = v.homepage;
      } else if (
        bestHomepage &&
        bestHomepage.startsWith('http://') &&
        v.homepage.startsWith('https://')
      ) {
        bestHomepage = v.homepage;
      }
    }

    best.homepage = bestHomepage;
    best.favicon = resolveStationArtworkUrl({
      favicon: bestFavicon,
      homepage: bestHomepage,
      name: best.name,
      countrycode: best.countrycode,
      tags: best.tags,
    });

    const fallbackUrlSet = new Set<string>();
    for (const v of sorted) {
      if (v.urlResolved && v.urlResolved !== best.urlResolved) {
        fallbackUrlSet.add(v.urlResolved);
      }
      if (v.url && v.url !== best.urlResolved && /^https?:\/\//i.test(v.url)) {
        fallbackUrlSet.add(v.url);
      }
    }
    if (fallbackUrlSet.size > 0) {
      best.fallbackUrls = Array.from(fallbackUrlSet);
    }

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
    const tokens = q.split(/\s+/).filter(Boolean);
    const hay = `${st.name} ${st.tags.join(' ')} ${st.country} ${st.countrycode}`.toLowerCase();
    const matchesAllTokens = tokens.every((tok) => hay.includes(tok));
    if (!matchesAllTokens) return false;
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

function scoreStationRelevance(
  st: RadioStationWithQualities,
  rawQuery: string,
  preferredCountryCode: string
): number {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return st.votes || 0;

  const nameLower = st.name.toLowerCase();
  const tagsJoined = st.tags.join(' ').toLowerCase();
  const countryLower = (st.country || '').toLowerCase();
  const tokens = q.split(/\s+/).filter(Boolean);

  let score = 0;

  // 1. Direct name matching
  if (nameLower === q) {
    score += 200;
  } else if (nameLower.startsWith(q)) {
    score += 140;
  } else if (nameLower.includes(q)) {
    score += 105;
  } else if (tokens.length > 1 && tokens.every((t) => nameLower.includes(t))) {
    score += 85;
  }

  // 2. Token matching across name + tags + country
  const combinedHaystack = `${nameLower} ${tagsJoined} ${countryLower}`;
  if (tokens.every((t) => combinedHaystack.includes(t))) {
    score += 45;
  }
  for (const tok of tokens) {
    if (nameLower.includes(tok)) score += 18;
    if (st.tags.some((tag) => tag === tok)) score += 24;
    else if (tagsJoined.includes(tok)) score += 12;
    if (countryLower.includes(tok)) score += 15;
  }

  // 3. Preferred country affinity boost (without excluding global matches)
  if (
    preferredCountryCode !== 'ALL' &&
    st.countrycode.toUpperCase() === preferredCountryCode.toUpperCase()
  ) {
    score += 22;
  }

  // 4. Stream reliability & popularity tie-breaker
  if (st.urlResolved.startsWith('https://')) {
    score += 6;
  }
  score += Math.min(25, Math.log10((st.votes || 1) + 1) * 6);

  return score;
}

export async function searchRadioStations(
  params: RadioSearchParams
): Promise<RadioSearchResult> {
  const upper = params.countryCode.toUpperCase();
  const limit = params.limit ?? 24;
  const offset = params.offset ?? 0;
  const sortBy: RadioSortBy = params.sortBy ?? 'clickcount';
  const reverse = sortBy === 'name' ? 'false' : 'true';
  const trimmedQuery = (params.query ?? '').trim();

  // MULTI-STRATEGY SEARCH MODE: When the user searches for a station, genre, or location
  if (trimmedQuery.length > 0) {
    const buildBaseSearchParams = (customLimit: number): URLSearchParams => {
      const sp = new URLSearchParams();
      sp.set('limit', String(customLimit));
      sp.set('offset', String(offset));
      sp.set('order', sortBy === 'name' ? 'name' : 'clickcount');
      sp.set('reverse', reverse);
      sp.set('hidebroken', 'true');
      if (params.minBitrate && params.minBitrate > 0) {
        sp.set('bitrateMin', String(params.minBitrate));
      }
      if (params.codec && params.codec !== 'ALL') {
        sp.set('codec', params.codec);
      }
      if (params.tag && params.tag.toLowerCase() !== 'all') {
        sp.set('tag', params.tag.trim().toLowerCase());
      }
      return sp;
    };

    const requests: Promise<RawRadioBrowserStation[]>[] = [];

    // Strategy 1: Global Name Search (finds any station worldwide by name)
    const globalNameParams = buildBaseSearchParams(45);
    globalNameParams.set('name', trimmedQuery);
    requests.push(queryRadioBrowserApi(globalNameParams).catch(() => []));

    // Strategy 2: Regional Name Search (ensures regional stations in selected country are surfaced)
    if (upper !== 'ALL') {
      const regionalNameParams = buildBaseSearchParams(35);
      regionalNameParams.set('name', trimmedQuery);
      regionalNameParams.set('countrycode', upper);
      requests.push(queryRadioBrowserApi(regionalNameParams).catch(() => []));
    }

    // Strategy 3: Tag / Genre / Mood / City Search (when user searches "lofi", "80s", "synthwave", "manila", etc.)
    if (!params.tag || params.tag.toLowerCase() === 'all') {
      const tagParams = buildBaseSearchParams(35);
      tagParams.set('tag', trimmedQuery.toLowerCase());
      requests.push(queryRadioBrowserApi(tagParams).catch(() => []));
    }

    // Strategy 4: Country / State Search (when user searches "Philippines", "Japan", "France", "California", etc.)
    if (trimmedQuery.length >= 3 && offset === 0) {
      const countryParams = buildBaseSearchParams(25);
      countryParams.set('country', trimmedQuery);
      requests.push(queryRadioBrowserApi(countryParams).catch(() => []));
    }

    try {
      const results = await Promise.all(requests);
      const rawCombined: RawRadioBrowserStation[] = [];
      const seenUuids = new Set<string>();

      for (const batch of results) {
        for (const item of batch) {
          if (item && item.stationuuid && !seenUuids.has(item.stationuuid)) {
            seenUuids.add(item.stationuuid);
            rawCombined.push(item);
          }
        }
      }

      const mapped = groupRawStations(rawCombined, upper);

      // Include featured UK stations ONLY if they genuinely match the search query
      if (offset === 0) {
        const matchingFeatured = UK_FEATURED_STATIONS.filter((st) =>
          matchesLocalFilters(st, params)
        );
        const existingNames = new Set(mapped.map((s) => s.name.toLowerCase()));
        for (const feat of matchingFeatured) {
          if (!existingNames.has(feat.name.toLowerCase())) {
            mapped.push(feat);
            existingNames.add(feat.name.toLowerCase());
          }
        }
      }

      // Rank all matched stations by search relevance
      const ranked = mapped.sort(
        (a, b) =>
          scoreStationRelevance(b, trimmedQuery, upper) -
          scoreStationRelevance(a, trimmedQuery, upper)
      );

      return {
        stations: ranked,
        hasMore: results[0]?.length >= 45,
        nextOffset: offset + 45,
      };
    } catch {
      const fallback = UK_FEATURED_STATIONS.filter((st) =>
        matchesLocalFilters(st, params)
      );
      return {
        stations: offset === 0 ? fallback : [],
        hasMore: false,
        nextOffset: offset,
      };
    }
  }

  // DIRECTORY BROWSING MODE (No search query)
  const browseParams = new URLSearchParams();
  browseParams.set('limit', String(Math.max(limit, 32)));
  browseParams.set('offset', String(offset));
  browseParams.set('order', sortBy);
  browseParams.set('reverse', reverse);
  browseParams.set('hidebroken', 'true');

  if (upper !== 'ALL') {
    browseParams.set('countrycode', upper);
  }
  if (params.tag && params.tag.toLowerCase() !== 'all') {
    browseParams.set('tag', params.tag.trim().toLowerCase());
  }
  if (params.minBitrate && params.minBitrate > 0) {
    browseParams.set('bitrateMin', String(params.minBitrate));
  }
  if (params.codec && params.codec !== 'ALL') {
    browseParams.set('codec', params.codec);
  }

  try {
    const rawList = await queryRadioBrowserApi(browseParams);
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
  const sp = new URLSearchParams();
  sp.set('limit', '20');
  sp.set('order', 'random');
  sp.set('hidebroken', 'true');
  sp.set('bitrateMin', '96');
  if (upper !== 'ALL') {
    sp.set('countrycode', upper);
  }
  if (tag && tag.toLowerCase() !== 'all') {
    sp.set('tag', tag.trim().toLowerCase());
  }

  try {
    const rawList = await queryRadioBrowserApi(sp);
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

  const primaryStreamUrl = chosen?.streamUrl || station.urlResolved || station.url;
  const fallbackSet = new Set<string>(station.fallbackUrls ?? []);
  if (station.url && station.url !== primaryStreamUrl && /^https?:\/\//i.test(station.url)) {
    fallbackSet.add(station.url);
  }
  if (
    station.urlResolved &&
    station.urlResolved !== primaryStreamUrl &&
    /^https?:\/\//i.test(station.urlResolved)
  ) {
    fallbackSet.add(station.urlResolved);
  }
  if (sortedQualities) {
    for (const q of sortedQualities) {
      if (q.streamUrl && q.streamUrl !== primaryStreamUrl) {
        fallbackSet.add(q.streamUrl);
      }
    }
  }

  return {
    id: `radio-${station.stationuuid}`,
    title: station.name,
    artist: station.tags.slice(0, 2).join(' · ') || station.country || 'Live Radio',
    album: station.tags.slice(0, 2).join(' · ') || 'Live FM / Internet Radio',
    duration: 0,
    coverUrl:
      station.favicon ||
      generateStationBrandArtwork(station.name, station.countrycode, station.tags),
    palette: (() => {
      const brand =
        getStationBrandPalette(station.stationuuid) ||
        getStationBrandPalette(station.name);
      if (brand) {
        return {
          primary: brand.primary,
          secondary: brand.secondary,
          tertiary: brand.tertiary,
          glow: brand.glow,
        };
      }
      return {
        primary: '#be123c',
        secondary: '#1e1b4b',
        tertiary: '#38bdf8',
        glow: 'rgba(190, 18, 60, 0.45)',
      };
    })(),
    source: 'radio',
    qualityBadge: chosen?.badge || `LIVE RADIO · ${station.countrycode}`,
    sampleRate: chosen?.sampleRate || `${bitrateLabel}${codec}`.trim(),
    bitDepth: 'Live Stream',
    format: codec,
    availableQualities: sortedQualities,
    selectedQualityId: chosen?.id ?? 'best',
    lrcLyrics: '',
    streamUrl: primaryStreamUrl,
    fallbackStreamUrls: fallbackSet.size > 0 ? Array.from(fallbackSet) : undefined,
    isLiveRadio: true,
    radioStation: station,
    countryCode: station.countrycode,
  };
}
