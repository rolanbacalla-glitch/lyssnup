import dns from 'node:dns/promises';
import net from 'node:net';

const MAX_REDIRECTS = 8;

function isPrivateOrBlockedIpLiteral(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').replace(/^::ffff:/i, '');
  const ipv4Match = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const parts = ipv4Match.slice(1).map(Number);
    if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true;
    if (a === 10) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }

  if (clean.includes(':')) {
    const lower = clean.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb')
    ) {
      return true;
    }
    if (lower.startsWith('ff')) return true;
    return false;
  }

  return false;
}

export async function validateExternalStreamUrl(rawUrl: string): Promise<URL> {
  if (!rawUrl || rawUrl.length > 2048) {
    throw new Error('Invalid stream URL');
  }

  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS radio stream URLs are permitted');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in stream URL are not permitted');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    isPrivateOrBlockedIpLiteral(hostname)
  ) {
    throw new Error('Restricted hostname');
  }

  if (net.isIP(hostname) === 0) {
    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      throw new Error('Unable to resolve stream host');
    }
    for (const record of records) {
      if (isPrivateOrBlockedIpLiteral(record.address)) {
        throw new Error('Stream host resolved to a restricted network address');
      }
    }
  }

  return parsed;
}

export function isAllowedAudioContentType(contentType: string | null): boolean {
  if (!contentType) return true;
  const lower = contentType.toLowerCase().split(';')[0].trim();
  if (
    lower.startsWith('text/html') ||
    lower.startsWith('application/json') ||
    lower.startsWith('application/javascript') ||
    lower.startsWith('text/javascript')
  ) {
    return false;
  }
  return (
    lower.startsWith('audio/') ||
    lower === 'application/ogg' ||
    lower === 'application/octet-stream' ||
    lower === 'application/vnd.apple.mpegurl' ||
    lower === 'application/x-mpegurl' ||
    lower === 'application/pls+xml' ||
    lower === 'video/mp2t' ||
    lower === 'video/mp4' ||
    lower === 'text/plain'
  );
}

export function isPlaylistContentTypeOrUrl(
  contentType: string | null,
  urlStr: string
): boolean {
  const lowerCt = (contentType || '').toLowerCase().split(';')[0].trim();
  const lowerPath = urlStr.split('?')[0].toLowerCase();
  return (
    lowerCt === 'application/vnd.apple.mpegurl' ||
    lowerCt === 'application/x-mpegurl' ||
    lowerCt === 'audio/mpegurl' ||
    lowerCt === 'audio/x-mpegurl' ||
    lowerCt === 'audio/x-scpls' ||
    lowerCt === 'application/pls+xml' ||
    lowerCt === 'video/x-ms-asf' ||
    lowerPath.endsWith('.m3u8') ||
    lowerPath.endsWith('.m3u') ||
    lowerPath.endsWith('.pls') ||
    lowerPath.endsWith('.asx')
  );
}

export function parsePlaylistText(
  text: string,
  baseUrl: string
): { kind: 'hls' } | { kind: 'redirect'; url: string } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  if (
    /#EXT-X-(?:VERSION|TARGETDURATION|MEDIA-SEQUENCE|STREAM-INF|INDEPENDENT-SEGMENTS|MAP|KEY)/i.test(
      trimmed
    )
  ) {
    return { kind: 'hls' };
  }

  const plsMatch = trimmed.match(/^File\d+\s*=\s*(https?:\/\/\S+)/im);
  if (plsMatch?.[1]) {
    try {
      return { kind: 'redirect', url: new URL(plsMatch[1].trim(), baseUrl).toString() };
    } catch {
      return null;
    }
  }

  const asxMatch = trimmed.match(/<ref\s+href\s*=\s*["'](https?:\/\/[^"']+)["']/i);
  if (asxMatch?.[1]) {
    try {
      return { kind: 'redirect', url: new URL(asxMatch[1].trim(), baseUrl).toString() };
    } catch {
      return null;
    }
  }

  const lines = trimmed.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^https?:\/\//i.test(line)) {
      try {
        return { kind: 'redirect', url: new URL(line, baseUrl).toString() };
      } catch {
        continue;
      }
    }
  }

  return null;
}

export function rewriteHlsPlaylist(manifestText: string, playlistBaseUrl: string): string {
  const toProxyUrl = (rawRef: string): string => {
    const resolved = new URL(rawRef, playlistBaseUrl).toString();
    return `/api/hls-proxy?url=${encodeURIComponent(resolved)}`;
  };

  return manifestText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/gi, (_m, uriValue: string) => {
          try {
            return `URI="${toProxyUrl(uriValue)}"`;
          } catch {
            return `URI="${uriValue}"`;
          }
        });
      }
      try {
        return toProxyUrl(trimmed);
      } catch {
        return line;
      }
    })
    .join('\n');
}

export class EdgeHlsDetectedError extends Error {
  resolvedUrl: string;
  constructor(resolvedUrl: string) {
    super('HLS playlist detected');
    this.resolvedUrl = resolvedUrl;
  }
}

export async function fetchValidatedEdgeStream(
  initialUrl: string,
  signal: AbortSignal,
  allowHls: boolean
): Promise<{
  finalUrl: string;
  contentType: string;
  response?: Response;
  playlistText?: string;
}> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safeUrl = await validateExternalStreamUrl(currentUrl);
    let res = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent': 'Verlune/1.0 (Spatial Audio Player)',
        Accept: 'audio/*,*/*;q=0.8',
        'Icy-MetaData': '0',
      },
    });

    if (res.status === 403 || res.status === 406) {
      void res.body?.cancel?.().catch(() => undefined);
      res = await fetch(safeUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: 'audio/*,*/*;q=0.8',
          'Icy-MetaData': '0',
        },
      });
    }

    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      void res.body?.cancel?.().catch(() => undefined);
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    if (!res.ok) {
      void res.body?.cancel?.().catch(() => undefined);
      throw new Error(`Upstream stream returned HTTP ${res.status}`);
    }

    const rawCt = res.headers.get('content-type');
    if (isPlaylistContentTypeOrUrl(rawCt, safeUrl.toString())) {
      const playlistText = await res.text();
      if (playlistText.length > 2 * 1024 * 1024) {
        throw new Error('Playlist exceeded size limit');
      }
      const parsed = parsePlaylistText(playlistText, safeUrl.toString());
      if (parsed?.kind === 'hls') {
        if (allowHls) {
          return {
            finalUrl: safeUrl.toString(),
            contentType: 'application/vnd.apple.mpegurl; charset=utf-8',
            playlistText,
          };
        }
        throw new EdgeHlsDetectedError(safeUrl.toString());
      }
      if (parsed?.kind === 'redirect') {
        currentUrl = parsed.url;
        continue;
      }
      throw new Error('Empty or invalid radio playlist');
    }

    if (!isAllowedAudioContentType(rawCt)) {
      void res.body?.cancel?.().catch(() => undefined);
      throw new Error('Upstream response is not an audio stream');
    }

    return {
      finalUrl: safeUrl.toString(),
      contentType: rawCt || 'audio/mpeg',
      response: res,
    };
  }

  throw new Error('Too many stream redirects');
}
