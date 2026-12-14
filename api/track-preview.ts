export const config = {
  runtime: 'edge',
};

const ALLOWED_PREVIEW_HOSTS = [
  'audio-ssl.itunes.apple.com',
  'dzcdn.net',
];

function isAllowedPreviewUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const ok = ALLOWED_PREVIEW_HOSTS.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`)
    );
    return ok ? parsed : null;
  } catch {
    return null;
  }
}

export default async function handler(request: Request): Promise<Response> {
  const reqUrl = new URL(request.url);
  const rawUrl = (reqUrl.searchParams.get('url') || '').trim();
  const parsed = isAllowedPreviewUrl(rawUrl);
  if (!parsed) {
    return Response.json({ error: 'Invalid or unsupported preview URL' }, { status: 400 });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const onAbort = () => controller.abort();
  request.signal.addEventListener('abort', onAbort, { once: true });

  try {
    const upstream = await fetch(parsed.toString(), {
      signal: controller.signal,
      headers: {
        Accept: 'audio/*',
      },
    });
    if (!upstream.ok || !upstream.body) {
      return Response.json({ error: 'Preview stream unavailable' }, { status: 502 });
    }
    const contentLength = Number(upstream.headers.get('content-length') || '0');
    if (contentLength > 2.5 * 1024 * 1024) {
      return Response.json({ error: 'Preview file too large' }, { status: 413 });
    }
    const ct = upstream.headers.get('content-type') || 'audio/mpeg';
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': ct.startsWith('audio/') ? ct : 'audio/mpeg',
        'Cache-Control': 'public, max-age=86400',
      },
    });
  } catch {
    return Response.json({ error: 'Preview fetch failed' }, { status: 502 });
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', onAbort);
  }
}
