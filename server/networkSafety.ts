import dns from 'node:dns/promises';
import net from 'node:net';

export const RADIO_BROWSER_MIRRORS = [
  'https://de1.api.radio-browser.info',
  'https://fi1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
];

export function isPrivateOrBlockedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  const version = net.isIP(clean);
  if (version === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // Loopback 127.0.0.0/8
    if (a === 169 && b === 254) return true; // Link-local 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a >= 224) return true; // Multicast / Reserved
    return false;
  }

  if (version === 6) {
    const lower = clean.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA fc00::/7
    if (
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb')
    ) {
      return true; // Link-local fe80::/10
    }
    if (lower.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

export async function assertSafeExternalStreamUrl(rawUrl: string): Promise<URL> {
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
    hostname.endsWith('.internal')
  ) {
    throw new Error('Restricted hostname');
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new Error('Blocked IP address');
    }
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Unable to resolve stream host');
  }
  for (const record of records) {
    if (isPrivateOrBlockedIp(record.address)) {
      throw new Error('Stream host resolved to a restricted network address');
    }
  }

  return parsed;
}

export function isAllowedAudioContentType(contentType: string | null): boolean {
  if (!contentType) return true; // Some Icecast/Shoutcast relays omit Content-Type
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

export async function fetchRadioBrowserMirror(
  pathAndQuery: string,
  signal?: AbortSignal
): Promise<unknown[]> {
  let lastErr: unknown = null;
  for (const mirror of RADIO_BROWSER_MIRRORS) {
    try {
      const res = await fetch(`${mirror}${pathAndQuery}`, {
        signal,
        headers: {
          'User-Agent': 'Verlune/1.0 (Spatial Web Media Player)',
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        throw new Error(`Mirror ${mirror} returned ${res.status}`);
      }
      const data = (await res.json()) as unknown;
      if (Array.isArray(data)) {
        return data;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('All Radio Browser mirrors failed');
}
