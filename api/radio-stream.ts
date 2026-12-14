import { EdgeHlsDetectedError, fetchValidatedEdgeStream } from './_streamProxy';

export const config = {
  runtime: 'edge',
};

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Access-Control-Expose-Headers': 'X-Stream-Is-HLS, X-Resolved-Url',
  'Cache-Control': 'no-store',
};

export default async function handler(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const reqUrl = new URL(request.url);
  const rawUrl = (reqUrl.searchParams.get('url') || '').trim();
  if (!rawUrl) {
    return Response.json({ error: 'Missing stream url parameter' }, { status: 400, headers: CORS_HEADERS });
  }

  const connectController = new AbortController();
  const connectTimeout = setTimeout(() => connectController.abort(), 15_000);
  const onClientAbort = () => connectController.abort();
  request.signal.addEventListener('abort', onClientAbort, { once: true });

  try {
    const upstream = await fetchValidatedEdgeStream(rawUrl, connectController.signal, false);
    clearTimeout(connectTimeout);
    request.signal.removeEventListener('abort', onClientAbort);
    if (!upstream.response?.body) {
      return Response.json(
        { error: 'Empty upstream audio stream' },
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
  } catch (err) {
    clearTimeout(connectTimeout);
    request.signal.removeEventListener('abort', onClientAbort);
    if (err instanceof EdgeHlsDetectedError) {
      return Response.json(
        {
          error: 'HLS playlist requires hls-proxy',
          isHls: true,
          resolvedUrl: err.resolvedUrl,
        },
        {
          status: 415,
          headers: {
            ...CORS_HEADERS,
            'X-Stream-Is-HLS': 'true',
            'X-Resolved-Url': err.resolvedUrl,
          },
        }
      );
    }
    return Response.json(
      { error: 'Unable to relay live audio stream' },
      { status: 502, headers: CORS_HEADERS }
    );
  }
}
