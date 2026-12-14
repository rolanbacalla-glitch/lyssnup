import { fetchValidatedEdgeStream, rewriteHlsPlaylist } from './_streamProxy';

export const config = {
  runtime: 'edge',
};

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Cache-Control': 'no-store',
};

export default async function handler(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const reqUrl = new URL(request.url);
  const rawUrl = (reqUrl.searchParams.get('url') || '').trim();
  if (!rawUrl) {
    return Response.json({ error: 'Missing url parameter' }, { status: 400, headers: CORS_HEADERS });
  }

  const connectController = new AbortController();
  const connectTimeout = setTimeout(() => connectController.abort(), 15_000);
  const onClientAbort = () => connectController.abort();
  request.signal.addEventListener('abort', onClientAbort, { once: true });

  try {
    const upstream = await fetchValidatedEdgeStream(rawUrl, connectController.signal, true);
    clearTimeout(connectTimeout);
    request.signal.removeEventListener('abort', onClientAbort);

    if (typeof upstream.playlistText === 'string') {
      const rewritten = rewriteHlsPlaylist(upstream.playlistText, upstream.finalUrl);
      return new Response(rewritten, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
        },
      });
    }

    if (!upstream.response?.body) {
      return Response.json(
        { error: 'Empty upstream HLS response' },
        { status: 502, headers: CORS_HEADERS }
      );
    }

    return new Response(upstream.response.body, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': upstream.contentType,
      },
    });
  } catch {
    clearTimeout(connectTimeout);
    request.signal.removeEventListener('abort', onClientAbort);
    return Response.json(
      { error: 'Unable to relay HLS audio stream' },
      { status: 502, headers: CORS_HEADERS }
    );
  }
}
