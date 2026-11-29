import obsidianTideCover from '../assets/images/album_obsidian_tide_1795936403854.jpg';
import solarDriftCover from '../assets/images/album_solar_drift_1795936404957.jpg';
import velvetEchoCover from '../assets/images/album_velvet_echo_1795936402823.jpg';
import emeraldStaticCover from '../assets/images/album_emerald_static_1795936405736.jpg';
import quartzNocturneCover from '../assets/images/album_quartz_nocturne_1795936406231.jpg';
import cobaltHorizonCover from '../assets/images/album_cobalt_horizon_1795936405558.jpg';

import type { RadioStation, Track } from '../types/media';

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

const UK_FEATURED_STATIONS: RadioStation[] = [
  {
    stationuuid: 'uk-bbc-6music',
    name: 'BBC Radio 6 Music',
    url: 'https://as-hls-ww-live.akamaized.net/pool_81827798/live/ww/bbc_6music/bbc_6music.isml/bbc_6music-audio=320000.norewind.m3u8',
    urlResolved: 'https://stream.live.vc.bbcmedia.co.uk/bbc_6music',
    homepage: 'https://www.bbc.co.uk/sounds/play/live:bbc_6music',
    favicon: obsidianTideCover,
    countrycode: 'GB',
    country: 'United Kingdom',
    tags: ['alternative', 'electronic', 'indie', 'uk'],
    codec: 'AAC',
    bitrate: 320,
    votes: 9800,
    bbcServiceId: 'bbc_6music',
    isHighlightedUK: true,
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
    tags: ['electronic', 'ambient', 'experimental', 'london'],
    codec: 'MP3',
    bitrate: 192,
    votes: 9400,
    isHighlightedUK: true,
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
    tags: ['pop', 'hits', 'london', 'uk'],
    codec: 'MP3',
    bitrate: 128,
    votes: 8600,
    isHighlightedUK: true,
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
    tags: ['jazz', 'soul', 'blues', 'uk'],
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
    tags: ['classical', 'orchestral', 'ambient', 'uk'],
    codec: 'MP3',
    bitrate: 128,
    votes: 8200,
    isHighlightedUK: true,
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
    tags: ['pop', 'electronic', 'uk'],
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
    tags: ['pop', 'soul', 'alternative', 'uk'],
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
    tags: ['electronic', 'soul', 'uk'],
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

export async function fetchStationsByCountry(
  countryCode: string
): Promise<RadioStation[]> {
  const upper = countryCode.toUpperCase();
  const endpoint = `https://de1.api.radio-browser.info/json/stations/bycountrycodeexact/${encodeURIComponent(
    upper
  )}?limit=24&order=clickcount&reverse=true`;

  try {
    const res = await fetch(endpoint, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Radio Browser HTTP ${res.status}`);
    }
    const rawList = (await res.json()) as RawRadioBrowserStation[];

    const mapped: RadioStation[] = [];
    const seenNames = new Set<string>();

    rawList.forEach((raw, idx) => {
      const streamUrl = raw.url_resolved || raw.url || '';
      if (!streamUrl.startsWith('https://')) return;

      const cleanName = raw.name.trim();
      if (!cleanName || seenNames.has(cleanName.toLowerCase())) return;
      seenNames.add(cleanName.toLowerCase());

      const bbcServiceId = inferBbcServiceId(cleanName, streamUrl);
      const isHighlightedUK =
        upper === 'GB' &&
        /bbc radio 6|nts radio|capital fm|jazz fm|classic fm|bbc radio 1|bbc radio 2/i.test(
          cleanName
        );

      mapped.push({
        stationuuid: raw.stationuuid,
        name: cleanName,
        url: raw.url,
        urlResolved: streamUrl,
        homepage: raw.homepage || '',
        favicon:
          raw.favicon && raw.favicon.startsWith('https://')
            ? raw.favicon
            : getStationFallbackCover(idx),
        countrycode: raw.countrycode || upper,
        country: raw.country || upper,
        tags: raw.tags
          ? raw.tags
              .split(',')
              .map((t) => t.trim().toLowerCase())
              .filter(Boolean)
          : [],
        codec: (raw.codec || 'MP3').toUpperCase(),
        bitrate: raw.bitrate || 128,
        votes: raw.votes || 0,
        bbcServiceId,
        isHighlightedUK,
      });
    });

    if (upper === 'GB') {
      // Ensure highlighted UK flagship stations are always present at top
      const combined = [...UK_FEATURED_STATIONS];
      const existingLower = new Set(combined.map((s) => s.name.toLowerCase()));
      for (const st of mapped) {
        if (!existingLower.has(st.name.toLowerCase())) {
          combined.push(st);
          existingLower.add(st.name.toLowerCase());
        }
      }
      return combined.slice(0, 24);
    }

    return mapped.length > 0 ? mapped : UK_FEATURED_STATIONS;
  } catch {
    return upper === 'GB' ? UK_FEATURED_STATIONS : UK_FEATURED_STATIONS;
  }
}

export function stationToTrack(station: RadioStation): Track {
  const codec = station.codec || 'STREAM';
  const bitrate = station.bitrate > 0 ? `${station.bitrate}KBPS ` : '';
  return {
    id: `radio-${station.stationuuid}`,
    title: station.name,
    artist: `${station.country || station.countrycode} · Live Broadcast`,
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
    qualityBadge: `LIVE RADIO · ${station.countrycode}`,
    sampleRate: `${bitrate}${codec}`.trim(),
    bitDepth: 'Live Stream',
    format: codec,
    lrcLyrics: '',
    streamUrl: station.urlResolved || station.url,
    isLiveRadio: true,
    radioStation: station,
    countryCode: station.countrycode,
  };
}
