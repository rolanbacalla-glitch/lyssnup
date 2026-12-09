export const config = {
  runtime: 'edge',
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400',
};

interface MasterStationArtwork {
  slug: string;
  stationuuid: string;
  name: string;
  shortTitle: string;
  artworkUrl: string;
  dialBadge: string;
  subtitle: string;
  palette: {
    primary: string;
    secondary: string;
    tertiary: string;
    glow: string;
    bg1: string;
    bg2: string;
    accent: string;
  };
}

const MASTER_STATIONS: MasterStationArtwork[] = [
  {
    slug: 'bbc-6music',
    stationuuid: 'uk-bbc-6music',
    name: 'BBC Radio 6 Music',
    shortTitle: '6 Music',
    artworkUrl: '/assets/stations/bbc-6music.png',
    dialBadge: 'DAB · BBC SOUNDS · 320 KBPS',
    subtitle: 'ALTERNATIVE · INDIE · ELECTRONIC',
    palette: {
      primary: '#9e384e',
      secondary: '#19060e',
      tertiary: '#f43f5e',
      glow: 'rgba(251, 113, 133, 0.45)',
      bg1: '#881337',
      bg2: '#19060e',
      accent: '#fb7185',
    },
  },
  {
    slug: 'nts-1',
    stationuuid: 'uk-nts-1',
    name: 'NTS Radio 1',
    shortTitle: 'NTS 1',
    artworkUrl: '/assets/stations/nts-1.png',
    dialBadge: "DON'T ASSUME · LONDON · 256 KBPS",
    subtitle: 'UNDERGROUND · AMBIENT · EXPERIMENTAL',
    palette: {
      primary: '#424685',
      secondary: '#090a10',
      tertiary: '#6366f1',
      glow: 'rgba(129, 140, 248, 0.45)',
      bg1: '#1e1b4b',
      bg2: '#090a10',
      accent: '#818cf8',
    },
  },
  {
    slug: 'kexp',
    stationuuid: 'kexp-90-3',
    name: 'KEXP 90.3 FM',
    shortTitle: 'KEXP',
    artworkUrl: '/assets/stations/kexp.png',
    dialBadge: '90.3 FM · SEATTLE · 320 KBPS',
    subtitle: 'WHERE THE MUSIC MATTERS',
    palette: {
      primary: '#ffb70f',
      secondary: '#140c08',
      tertiary: '#f97316',
      glow: 'rgba(251, 146, 60, 0.50)',
      bg1: '#ea580c',
      bg2: '#140c08',
      accent: '#fb923c',
    },
  },
  {
    slug: 'capital-fm',
    stationuuid: 'uk-capital-fm',
    name: 'Capital FM UK',
    shortTitle: 'Capital',
    artworkUrl: '/assets/stations/capital-fm.png',
    dialBadge: '95.8 FM · LONDON · 128 KBPS',
    subtitle: "THE UK'S NO.1 HIT MUSIC STATION",
    palette: {
      primary: '#2369ff',
      secondary: '#070d1e',
      tertiary: '#ef4444',
      glow: 'rgba(96, 165, 250, 0.48)',
      bg1: '#1d4ed8',
      bg2: '#070d1e',
      accent: '#60a5fa',
    },
  },
  {
    slug: 'classic-fm',
    stationuuid: 'uk-classic-fm',
    name: 'Classic FM UK',
    shortTitle: 'Classic FM',
    artworkUrl: '/assets/stations/classic-fm.png',
    dialBadge: '100-102 FM · UK · 128 KBPS',
    subtitle: 'RELAX WITH THE GREATEST MUSIC',
    palette: {
      primary: '#746936',
      secondary: '#040b14',
      tertiary: '#d97706',
      glow: 'rgba(251, 191, 36, 0.42)',
      bg1: '#0f2b48',
      bg2: '#040b14',
      accent: '#fbbf24',
    },
  },
  {
    slug: 'jazz-london',
    stationuuid: 'uk-jazz-london',
    name: 'Jazz London Radio',
    shortTitle: 'Jazz London',
    artworkUrl: '/assets/stations/jazz-london.png',
    dialBadge: 'LONDON DAB · 256 KBPS',
    subtitle: 'JAZZ · SOUL · BLUES · FUNK',
    palette: {
      primary: '#9e5b0a',
      secondary: '#140b06',
      tertiary: '#d97706',
      glow: 'rgba(245, 158, 11, 0.45)',
      bg1: '#92400e',
      bg2: '#140b06',
      accent: '#f59e0b',
    },
  },
  {
    slug: 'bbc-radio1',
    stationuuid: 'uk-bbc-radio1',
    name: 'BBC Radio 1',
    shortTitle: 'Radio 1',
    artworkUrl: '/assets/stations/bbc-radio1.png',
    dialBadge: '97-99 FM · UK · 320 KBPS',
    subtitle: 'THE SOUND OF NEW MUSIC',
    palette: {
      primary: '#04273d',
      secondary: '#05131f',
      tertiary: '#0ea5e9',
      glow: 'rgba(56, 189, 248, 0.50)',
      bg1: '#0284c7',
      bg2: '#05131f',
      accent: '#38bdf8',
    },
  },
  {
    slug: 'bbc-radio2',
    stationuuid: 'uk-bbc-radio2',
    name: 'BBC Radio 2',
    shortTitle: 'Radio 2',
    artworkUrl: '/assets/stations/bbc-radio2.png',
    dialBadge: '88-91 FM · UK · 320 KBPS',
    subtitle: "THE UK'S MOST LISTENED TO STATION",
    palette: {
      primary: '#b0480d',
      secondary: '#1a0802',
      tertiary: '#fb923c',
      glow: 'rgba(249, 115, 22, 0.46)',
      bg1: '#c2410c',
      bg2: '#1a0802',
      accent: '#f97316',
    },
  },
  {
    slug: 'bbc-1xtra',
    stationuuid: 'uk-bbc-1xtra',
    name: 'BBC Radio 1Xtra',
    shortTitle: '1Xtra',
    artworkUrl: '/assets/stations/bbc-1xtra.png',
    dialBadge: 'DAB · UK · 320 KBPS',
    subtitle: 'AMPLIFYING BLACK MUSIC & CULTURE',
    palette: {
      primary: '#7f44b6',
      secondary: '#130421',
      tertiary: '#a855f7',
      glow: 'rgba(192, 132, 252, 0.48)',
      bg1: '#7e22ce',
      bg2: '#130421',
      accent: '#c084fc',
    },
  },
  {
    slug: 'rinse-fm',
    stationuuid: 'uk-rinse-fm',
    name: 'Rinse FM London',
    shortTitle: 'Rinse FM',
    artworkUrl: '/assets/stations/rinse-fm.png',
    dialBadge: '106.8 FM · LONDON · 192 KBPS',
    subtitle: 'GRIME · GARAGE · DUBSTEP · HOUSE',
    palette: {
      primary: '#987210',
      secondary: '#09090b',
      tertiary: '#eab308',
      glow: 'rgba(250, 204, 21, 0.48)',
      bg1: '#854d0e',
      bg2: '#09090b',
      accent: '#facc15',
    },
  },
  {
    slug: 'worldwide-fm',
    stationuuid: 'uk-worldwide-fm',
    name: 'Worldwide FM',
    shortTitle: 'Worldwide',
    artworkUrl: '/assets/stations/worldwide-fm.png',
    dialBadge: 'LONDON / GLOBAL · 192 KBPS',
    subtitle: 'EXPLORING SOUND FROM EVERY CORNER',
    palette: {
      primary: '#19867a',
      secondary: '#041614',
      tertiary: '#14b8a6',
      glow: 'rgba(45, 212, 191, 0.48)',
      bg1: '#0f766e',
      bg2: '#041614',
      accent: '#2dd4bf',
    },
  },
  {
    slug: 'fip',
    stationuuid: 'fr-fip-paris',
    name: 'FIP Radio Paris',
    shortTitle: 'FIP',
    artworkUrl: '/assets/stations/fip.png',
    dialBadge: 'PARIS · RADIO FRANCE · 192 KBPS',
    subtitle: 'ÉLECTRO · JAZZ · MONDE · ROCK',
    palette: {
      primary: '#ab3a70',
      secondary: '#150410',
      tertiary: '#ec4899',
      glow: 'rgba(244, 114, 182, 0.48)',
      bg1: '#be185d',
      bg2: '#150410',
      accent: '#f472b6',
    },
  },
];

function findMasterStation(query: string): MasterStationArtwork | undefined {
  const clean = query.trim().toLowerCase();
  if (!clean) return undefined;

  return MASTER_STATIONS.find((st) => {
    if (st.slug.toLowerCase() === clean) return true;
    if (st.stationuuid.toLowerCase() === clean) return true;
    if (st.name.toLowerCase() === clean) return true;
    if (st.shortTitle.toLowerCase() === clean) return true;

    if (clean.includes('6music') || clean.includes('6 music')) return st.slug === 'bbc-6music';
    if (clean.includes('nts') && (clean.includes('1') || clean.includes('one') || clean.includes('radio'))) return st.slug === 'nts-1';
    if (clean.includes('kexp')) return st.slug === 'kexp';
    if (clean.includes('capital') && (clean.includes('fm') || clean.includes('uk') || clean.includes('london'))) return st.slug === 'capital-fm';
    if (clean.includes('classic') && (clean.includes('fm') || clean.includes('uk'))) return st.slug === 'classic-fm';
    if (clean.includes('jazz london') || clean.includes('jazzlondon')) return st.slug === 'jazz-london';
    if (clean.includes('1xtra') || clean.includes('1 xtra')) return st.slug === 'bbc-1xtra';
    if (clean.includes('radio 1') || clean.includes('radio1') || clean.includes('bbc 1')) return st.slug === 'bbc-radio1';
    if (clean.includes('radio 2') || clean.includes('radio2') || clean.includes('bbc 2')) return st.slug === 'bbc-radio2';
    if (clean.includes('rinse')) return st.slug === 'rinse-fm';
    if (clean.includes('worldwide')) return st.slug === 'worldwide-fm';
    if (clean.includes('fip')) return st.slug === 'fip';

    return false;
  });
}

function cleanQueryText(input: string): string {
  return input
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\((?:[^)]*(?:remaster|deluxe|edition|flac|mp3|disc|cd\s*\d+|limited|anniversary|bonus|version)[^)]*)\)/gi,
      ' '
    )
    .replace(/\b(?:cd|disc|disk)\s*\d+\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const reqUrl = new URL(request.url);
  const stationQuery = cleanQueryText(
    reqUrl.searchParams.get('station') ||
    reqUrl.searchParams.get('stationName') ||
    reqUrl.searchParams.get('slug') ||
    reqUrl.searchParams.get('stationuuid') ||
    reqUrl.searchParams.get('name') ||
    ''
  );

  // 1. Direct High-Resolution Station Emblem Resolution
  if (stationQuery) {
    const matched = findMasterStation(stationQuery);
    if (matched) {
      return Response.json(
        {
          coverUrl: matched.artworkUrl,
          resolution: '1024x1024',
          width: 1024,
          height: 1024,
          aspectRatio: '1:1',
          source: 'Lyssnup Studio 1024x1024 Enhanced Station Emblem',
          station: {
            slug: matched.slug,
            stationuuid: matched.stationuuid,
            name: matched.name,
            shortTitle: matched.shortTitle,
            dialBadge: matched.dialBadge,
            subtitle: matched.subtitle,
            palette: matched.palette,
          },
        },
        { headers: CORS_HEADERS }
      );
    }
  }

  // 2. High-Resolution Music Album / Song Artwork Search
  const artist = cleanQueryText(reqUrl.searchParams.get('artist') || '');
  const album = cleanQueryText(reqUrl.searchParams.get('album') || '');
  const title = cleanQueryText(reqUrl.searchParams.get('title') || '');

  if (!artist && !album && !title && !stationQuery) {
    return Response.json(
      { error: 'Missing station, artist, album, or title query' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  const onAbort = () => controller.abort();
  request.signal.addEventListener('abort', onAbort, { once: true });

  try {
    if (artist || album) {
      const albumTerm = [artist, album].filter(Boolean).join(' ');
      const itAlbumRes = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(albumTerm)}&entity=album&limit=4`,
        { signal: controller.signal, headers: { Accept: 'application/json' } }
      ).catch(() => null);

      if (itAlbumRes?.ok) {
        const itAlbumJson = (await itAlbumRes.json()) as {
          results?: Array<{ artworkUrl100?: string }>;
        };
        const best = itAlbumJson.results?.find((r) => r.artworkUrl100);
        if (best?.artworkUrl100) {
          return Response.json(
            {
              coverUrl: best.artworkUrl100.replace(/100x100bb/i, '1000x1000bb'),
              resolution: '1000x1000',
              width: 1000,
              height: 1000,
              source: 'Apple Music / iTunes High-Res Catalog',
            },
            { headers: CORS_HEADERS }
          );
        }
      }
    }

    if (artist || album) {
      const dzQuery = [artist, album || title].filter(Boolean).join(' ');
      const dzRes = await fetch(
        `https://api.deezer.com/search/album?q=${encodeURIComponent(dzQuery)}&limit=3`,
        { signal: controller.signal, headers: { Accept: 'application/json' } }
      ).catch(() => null);

      if (dzRes?.ok) {
        const dzJson = (await dzRes.json()) as {
          data?: Array<{ cover_xl?: string; cover_big?: string }>;
        };
        const item = dzJson.data?.find((d) => d.cover_xl || d.cover_big);
        const hdUrl = item?.cover_xl || item?.cover_big;
        if (hdUrl) {
          const isXl = Boolean(item?.cover_xl);
          return Response.json(
            {
              coverUrl: hdUrl,
              resolution: isXl ? '1000x1000' : '500x500',
              width: isXl ? 1000 : 500,
              height: isXl ? 1000 : 500,
              source: 'Deezer High-Res Public Catalog',
            },
            { headers: CORS_HEADERS }
          );
        }
      }
    }

    if (artist || title) {
      const songTerm = [artist, title || album].filter(Boolean).join(' ');
      const itSongRes = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(songTerm)}&entity=song&limit=3`,
        { signal: controller.signal, headers: { Accept: 'application/json' } }
      ).catch(() => null);

      if (itSongRes?.ok) {
        const itSongJson = (await itSongRes.json()) as {
          results?: Array<{ artworkUrl100?: string }>;
        };
        const rawArt = itSongJson.results?.[0]?.artworkUrl100;
        if (rawArt) {
          return Response.json(
            {
              coverUrl: rawArt.replace(/100x100bb/i, '1000x1000bb'),
              resolution: '1000x1000',
              width: 1000,
              height: 1000,
              source: 'Apple Music / iTunes High-Res Catalog',
            },
            { headers: CORS_HEADERS }
          );
        }
      }
    }

    return Response.json(
      { error: 'No high-resolution artwork found' },
      { status: 404, headers: CORS_HEADERS }
    );
  } catch {
    return Response.json(
      { error: 'High-res artwork lookup failed' },
      { status: 502, headers: CORS_HEADERS }
    );
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', onAbort);
  }
}
