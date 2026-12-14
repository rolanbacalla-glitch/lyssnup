export const config = {
  runtime: 'edge',
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400',
};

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

  if (!artist && !album && !title) {
    return Response.json(
      { error: 'Missing artist, album, or title query' },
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
