export const config = {
  runtime: 'edge',
};

const RADIO_BROWSER_MIRRORS = [
  'https://de1.api.radio-browser.info',
  'https://fi1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
];

export default async function handler(request: Request): Promise<Response> {
  const reqUrl = new URL(request.url);
  const forwardParams = new URLSearchParams();
  reqUrl.searchParams.forEach((val, key) => {
    if (val.trim() !== '') {
      forwardParams.set(key, val.trim());
    }
  });
  if (!forwardParams.has('hidebroken')) {
    forwardParams.set('hidebroken', 'true');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const onAbort = () => controller.abort();
  request.signal.addEventListener('abort', onAbort, { once: true });

  try {
    for (const mirror of RADIO_BROWSER_MIRRORS) {
      try {
        const res = await fetch(`${mirror}/json/stations/search?${forwardParams.toString()}`, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Lyssnup/1.0 (Spatial Web Media Player)',
            Accept: 'application/json',
          },
        });
        if (!res.ok) continue;
        const data = (await res.json()) as unknown;
        if (Array.isArray(data)) {
          return Response.json(data, {
            status: 200,
            headers: { 'Cache-Control': 'public, max-age=30' },
          });
        }
      } catch {
        // Try next mirror
      }
    }
    return Response.json({ error: 'Radio Browser search unavailable' }, { status: 502 });
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', onAbort);
  }
}
