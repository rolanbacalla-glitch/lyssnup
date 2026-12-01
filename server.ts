import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createSpotifyRouter } from './server/spotifyAuth.ts';

interface StagedCastMediaEntry {
  id: string;
  buffer: Buffer;
  contentType: string;
  createdAt: number;
}

const CAST_MEDIA_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_CAST_MEDIA_ENTRIES = 16;
const MAX_CAST_MEDIA_BYTES = 180 * 1024 * 1024; // 180 MB
const stagedCastMediaStore = new Map<string, StagedCastMediaEntry>();

function pruneStagedCastMedia(): void {
  const now = Date.now();
  for (const [key, entry] of stagedCastMediaStore.entries()) {
    if (now - entry.createdAt > CAST_MEDIA_TTL_MS) {
      stagedCastMediaStore.delete(key);
    }
  }
  while (stagedCastMediaStore.size >= MAX_CAST_MEDIA_ENTRIES) {
    const oldestKey = stagedCastMediaStore.keys().next().value;
    if (!oldestKey) break;
    stagedCastMediaStore.delete(oldestKey);
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const MAX_REDIRECTS = 8;

function isPrivateOrBlockedIp(ip: string): boolean {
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
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true; // Link-local fe80::/10
    }
    if (lower.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

const RADIO_BROWSER_MIRRORS = [
  'https://de1.api.radio-browser.info',
  'https://fi1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
];

async function assertSafeExternalStreamUrl(rawUrl: string): Promise<URL> {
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

function isAllowedAudioContentType(contentType: string | null): boolean {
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

function isPlaylistContentTypeOrUrl(contentType: string | null, urlStr: string): boolean {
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

function parsePlaylistText(
  text: string,
  baseUrl: string
): { kind: 'hls' } | { kind: 'redirect'; url: string } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Detect HLS manifest
  if (
    /#EXT-X-(?:VERSION|TARGETDURATION|MEDIA-SEQUENCE|STREAM-INF|INDEPENDENT-SEGMENTS|MAP|KEY)/i.test(
      trimmed
    )
  ) {
    return { kind: 'hls' };
  }

  // Detect .pls playlist
  const plsMatch = trimmed.match(/^File\d+\s*=\s*(https?:\/\/\S+)/im);
  if (plsMatch?.[1]) {
    try {
      return { kind: 'redirect', url: new URL(plsMatch[1].trim(), baseUrl).toString() };
    } catch {
      return null;
    }
  }

  // Detect .asx playlist
  const asxMatch = trimmed.match(/<ref\s+href\s*=\s*["'](https?:\/\/[^"']+)["']/i);
  if (asxMatch?.[1]) {
    try {
      return { kind: 'redirect', url: new URL(asxMatch[1].trim(), baseUrl).toString() };
    } catch {
      return null;
    }
  }

  // Detect non-HLS .m3u or plain text URL list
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

function rewriteHlsPlaylist(manifestText: string, playlistBaseUrl: string): string {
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
        // Rewrite URI="..." inside #EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA, etc.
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

interface OpenedStreamResult {
  finalUrl: string;
  statusCode: number;
  contentType: string;
  stream: Readable;
}

class HlsDetectedError extends Error {
  resolvedUrl: string;
  constructor(resolvedUrl: string) {
    super('HLS playlist detected');
    this.resolvedUrl = resolvedUrl;
  }
}

async function openNodeHttpStream(
  targetUrl: URL,
  signal: AbortSignal,
  userAgent = 'Lyssnup/1.0 (Spatial Audio Player)'
): Promise<{
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  stream: Readable;
}> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Request aborted'));
      return;
    }

    const client = targetUrl.protocol === 'https:' ? https : http;
    const req = client.request(
      targetUrl,
      {
        method: 'GET',
        insecureHTTPParser: true,
        timeout: 9000,
        headers: {
          'User-Agent': userAgent,
          Accept: 'audio/*,*/*;q=0.8',
          'Icy-MetaData': '0',
          Connection: 'close',
        },
      },
      (res) => {
        resolve({
          statusCode: res.statusCode ?? 200,
          headers: res.headers,
          stream: res,
        });
      }
    );

    const onAbort = () => {
      req.destroy();
      reject(new Error('Request aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });

    req.on('timeout', () => {
      req.destroy(new Error('Upstream stream timed out'));
    });

    req.on('error', (err) => {
      signal.removeEventListener('abort', onAbort);
      reject(err);
    });

    req.end();
  });
}

async function openRawIcySocketStream(
  targetUrl: URL,
  signal: AbortSignal
): Promise<{ contentType: string; stream: Readable }> {
  return new Promise((resolve, reject) => {
    const port = Number(targetUrl.port) || 80;
    const hostHeader = targetUrl.port ? `${targetUrl.hostname}:${targetUrl.port}` : targetUrl.hostname;
    const pathAndQuery = `${targetUrl.pathname || '/'}${targetUrl.search || ''}`;

    const socket = net.connect({ host: targetUrl.hostname, port });
    let headerBuffer = Buffer.alloc(0);
    let headersParsed = false;

    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
      socket.destroy();
    };
    const onAbort = () => cleanup();
    signal.addEventListener('abort', onAbort, { once: true });

    socket.setTimeout(8000, () => {
      if (!headersParsed) {
        cleanup();
        reject(new Error('ICY stream timed out'));
      }
    });

    socket.on('error', (err) => {
      if (!headersParsed) {
        cleanup();
        reject(err);
      }
    });

    socket.on('connect', () => {
      socket.write(
        `GET ${pathAndQuery} HTTP/1.0\r\nHost: ${hostHeader}\r\nUser-Agent: WinampMPEG/5.0\r\nAccept: */*\r\nIcy-MetaData: 0\r\nConnection: close\r\n\r\n`
      );
    });

    const passThrough = new Readable({
      read() {
        socket.resume();
      },
      destroy(_err, cb) {
        cleanup();
        cb(null);
      },
    });

    socket.on('data', (chunk: Buffer) => {
      if (headersParsed) {
        if (!passThrough.push(chunk)) {
          socket.pause();
        }
        return;
      }

      headerBuffer = Buffer.concat([headerBuffer, chunk]);
      const delimiterIdx = headerBuffer.indexOf('\r\n\r\n');
      if (delimiterIdx === -1) {
        if (headerBuffer.length > 16384) {
          cleanup();
          reject(new Error('Invalid Shoutcast response header'));
        }
        return;
      }

      headersParsed = true;
      const rawHead = headerBuffer.subarray(0, delimiterIdx).toString('latin1');
      const remainder = headerBuffer.subarray(delimiterIdx + 4);
      const firstLine = rawHead.split(/\r?\n/)[0] || '';

      if (!/(?:ICY|HTTP\/1\.[01])\s+200/i.test(firstLine)) {
        cleanup();
        reject(new Error(`Upstream ICY returned ${firstLine}`));
        return;
      }

      const ctMatch = rawHead.match(/^content-type:\s*([^\r\n;]+)/im);
      const contentType = ctMatch?.[1]?.trim() || 'audio/mpeg';

      if (remainder.length > 0) {
        passThrough.push(remainder);
      }

      resolve({ contentType, stream: passThrough });
    });

    socket.on('end', () => {
      if (headersParsed) {
        passThrough.push(null);
      } else {
        reject(new Error('Upstream closed before sending headers'));
      }
    });
  });
}

async function readStreamTextLimited(stream: Readable, maxBytes = 1024 * 1024): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      stream.destroy();
      throw new Error('Playlist exceeded size limit');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function fetchValidatedAudioStream(
  initialUrl: string,
  signal: AbortSignal,
  allowHls = false
): Promise<OpenedStreamResult> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safeUrl = await assertSafeExternalStreamUrl(currentUrl);
    let response: {
      statusCode: number;
      headers: http.IncomingHttpHeaders;
      stream: Readable;
    };

    try {
      response = await openNodeHttpStream(safeUrl, signal);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = (err as { code?: string })?.code || '';
      // Shoutcast v1 responds with "ICY 200 OK" instead of "HTTP/1.x 200 OK"
      if (
        safeUrl.protocol === 'http:' &&
        (code === 'HPE_INVALID_CONSTANT' || msg.includes('HPE_INVALID_CONSTANT'))
      ) {
        const icy = await openRawIcySocketStream(safeUrl, signal);
        return {
          finalUrl: safeUrl.toString(),
          statusCode: 200,
          contentType: icy.contentType,
          stream: icy.stream,
        };
      }
      throw err;
    }

    const { statusCode, headers, stream } = response;
    const location = typeof headers.location === 'string' ? headers.location : undefined;

    if (statusCode >= 300 && statusCode < 400 && location) {
      stream.destroy();
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    if (statusCode === 403 || statusCode === 406) {
      // Retry once with standard browser User-Agent for strict radio CDNs
      stream.destroy();
      const retry = await openNodeHttpStream(
        safeUrl,
        signal,
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      );
      if (retry.statusCode >= 300 && retry.statusCode < 400 && typeof retry.headers.location === 'string') {
        retry.stream.destroy();
        currentUrl = new URL(retry.headers.location, safeUrl).toString();
        continue;
      }
      if (retry.statusCode < 200 || retry.statusCode >= 400) {
        retry.stream.destroy();
        throw new Error(`Upstream stream returned HTTP ${retry.statusCode}`);
      }
      const retryCt = typeof retry.headers['content-type'] === 'string' ? retry.headers['content-type'] : null;
      if (!isAllowedAudioContentType(retryCt)) {
        retry.stream.destroy();
        throw new Error('Upstream response is not an audio stream');
      }
      return {
        finalUrl: safeUrl.toString(),
        statusCode: retry.statusCode,
        contentType: retryCt || 'audio/mpeg',
        stream: retry.stream,
      };
    }

    if (statusCode < 200 || statusCode >= 400) {
      stream.destroy();
      throw new Error(`Upstream stream returned HTTP ${statusCode}`);
    }

    const rawCt = typeof headers['content-type'] === 'string' ? headers['content-type'] : null;

    // Handle .pls, .m3u, .m3u8, .asx playlists
    if (isPlaylistContentTypeOrUrl(rawCt, safeUrl.toString())) {
      const playlistText = await readStreamTextLimited(stream);
      const parsed = parsePlaylistText(playlistText, safeUrl.toString());
      if (parsed?.kind === 'hls') {
        if (allowHls) {
          return {
            finalUrl: safeUrl.toString(),
            statusCode: 200,
            contentType: 'application/vnd.apple.mpegurl',
            stream: Readable.from([Buffer.from(playlistText, 'utf8')]),
          };
        }
        throw new HlsDetectedError(safeUrl.toString());
      }
      if (parsed?.kind === 'redirect') {
        currentUrl = parsed.url;
        continue;
      }
      throw new Error('Empty or invalid radio playlist');
    }

    if (!isAllowedAudioContentType(rawCt)) {
      stream.destroy();
      throw new Error('Upstream response is not an audio stream');
    }

    return {
      finalUrl: safeUrl.toString(),
      statusCode,
      contentType: rawCt || 'audio/mpeg',
      stream,
    };
  }

  throw new Error('Too many stream redirects');
}

async function fetchRadioBrowserMirror(
  pathAndQuery: string,
  signal?: AbortSignal
): Promise<unknown[]> {
  let lastErr: unknown = null;
  for (const mirror of RADIO_BROWSER_MIRRORS) {
    try {
      const res = await fetch(`${mirror}${pathAndQuery}`, {
        signal,
        headers: {
          'User-Agent': 'Lyssnup/1.0 (Spatial Web Media Player)',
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

async function createAppServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  app.use('/api/spotify', createSpotifyRouter());

  // Multi-mirror Radio Browser search relay to avoid browser CORS / single-mirror outages
  app.get('/api/radio-search', async (req, res) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    req.on('close', () => clearTimeout(timeout));

    try {
      const forwardParams = new URLSearchParams();
      for (const [key, val] of Object.entries(req.query)) {
        if (typeof val === 'string' && val.trim() !== '') {
          forwardParams.set(key, val.trim());
        }
      }
      if (!forwardParams.has('hidebroken')) {
        forwardParams.set('hidebroken', 'true');
      }

      const rows = await fetchRadioBrowserMirror(
        `/json/stations/search?${forwardParams.toString()}`,
        controller.signal
      );
      clearTimeout(timeout);
      res.status(200).json(rows);
    } catch {
      clearTimeout(timeout);
      res.status(502).json({ error: 'Radio Browser search unavailable' });
    }
  });

  // High-Resolution Album Artwork Database Resolver (Minimum Acceptance: 600x600px, Target: 1000x1000px+)
  // Queries iTunes Album/Track API (1000x1000bb), Deezer Public Album API (1000x1000 cover_xl),
  // and MusicBrainz Cover Art Archive (front-1200)
  app.get('/api/highres-artwork', async (req, res) => {
    const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    const rawAlbum = typeof req.query.album === 'string' ? req.query.album.trim() : '';
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim() : '';

    const cleanQueryText = (input: string) =>
      input
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\((?:[^)]*(?:remaster|deluxe|edition|flac|mp3|disc|cd\s*\d+|limited|anniversary|bonus|version)[^)]*)\)/gi, ' ')
        .replace(/\b(?:cd|disc|disk)\s*\d+\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const artist = cleanQueryText(rawArtist);
    const album = cleanQueryText(rawAlbum);
    const title = cleanQueryText(rawTitle);

    if (!artist && !album && !title) {
      res.status(400).json({ error: 'Missing artist, album, or title query' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    req.on('close', () => clearTimeout(timeout));

    try {
      // 1. iTunes Album Search (1000x1000 px uncompressed master cover)
      if (artist || album) {
        const albumTerm = [artist, album].filter(Boolean).join(' ');
        const itAlbumRes = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(albumTerm)}&entity=album&limit=4`,
          { signal: controller.signal, headers: { Accept: 'application/json' } }
        ).catch(() => null);

        if (itAlbumRes?.ok) {
          const itAlbumJson = (await itAlbumRes.json()) as {
            results?: Array<{
              artistName?: string;
              collectionName?: string;
              artworkUrl100?: string;
            }>;
          };
          const best = itAlbumJson.results?.find((r) => r.artworkUrl100);
          if (best?.artworkUrl100) {
            const hdUrl = best.artworkUrl100.replace(/100x100bb/i, '1000x1000bb');
            clearTimeout(timeout);
            res.status(200).json({
              coverUrl: hdUrl,
              resolution: '1000x1000',
              width: 1000,
              height: 1000,
              source: 'Apple Music / iTunes High-Res Catalog',
            });
            return;
          }
        }
      }

      // 2. Deezer Public Album Search API (1000x1000 px cover_xl)
      if (artist || album) {
        const dzQuery = [artist, album || title].filter(Boolean).join(' ');
        const dzRes = await fetch(
          `https://api.deezer.com/search/album?q=${encodeURIComponent(dzQuery)}&limit=3`,
          { signal: controller.signal, headers: { Accept: 'application/json' } }
        ).catch(() => null);

        if (dzRes?.ok) {
          const dzJson = (await dzRes.json()) as {
            data?: Array<{
              cover_xl?: string;
              cover_big?: string;
            }>;
          };
          const item = dzJson.data?.find((d) => d.cover_xl || d.cover_big);
          const hdUrl = item?.cover_xl || item?.cover_big;
          if (hdUrl) {
            const isXl = Boolean(item?.cover_xl);
            clearTimeout(timeout);
            res.status(200).json({
              coverUrl: hdUrl,
              resolution: isXl ? '1000x1000' : '500x500',
              width: isXl ? 1000 : 500,
              height: isXl ? 1000 : 500,
              source: 'Deezer High-Res Public Catalog',
            });
            return;
          }
        }
      }

      // 3. iTunes Song Search fallback (1000x1000 px)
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
            clearTimeout(timeout);
            res.status(200).json({
              coverUrl: rawArt.replace(/100x100bb/i, '1000x1000bb'),
              resolution: '1000x1000',
              width: 1000,
              height: 1000,
              source: 'Apple Music / iTunes High-Res Catalog',
            });
            return;
          }
        }
      }

      // 4. MusicBrainz Release-Group + Cover Art Archive (1200x1200 px)
      if (artist && (album || title)) {
        const mbQuery = album
          ? `artist:"${artist}" AND releasegroup:"${album}"`
          : `artist:"${artist}" AND recording:"${title}"`;
        const mbEndpoint = album ? 'release-group' : 'recording';
        const mbRes = await fetch(
          `https://musicbrainz.org/ws/2/${mbEndpoint}/?query=${encodeURIComponent(mbQuery)}&fmt=json&limit=2`,
          {
            signal: controller.signal,
            headers: {
              'User-Agent': 'Lyssnup/1.0 (Spatial Web Media Player)',
              Accept: 'application/json',
            },
          }
        ).catch(() => null);

        if (mbRes?.ok) {
          const mbJson = (await mbRes.json()) as {
            'release-groups'?: Array<{ id?: string }>;
            recordings?: Array<{ releases?: Array<{ id?: string }> }>;
          };
          const rgId = mbJson['release-groups']?.[0]?.id;
          const relId = mbJson.recordings?.[0]?.releases?.[0]?.id;
          const caaUrl = rgId
            ? `https://coverartarchive.org/release-group/${encodeURIComponent(rgId)}/front-1200`
            : relId
              ? `https://coverartarchive.org/release/${encodeURIComponent(relId)}/front-1200`
              : null;

          if (caaUrl) {
            clearTimeout(timeout);
            res.status(200).json({
              coverUrl: caaUrl,
              resolution: '1200x1200',
              width: 1200,
              height: 1200,
              source: 'MusicBrainz Cover Art Archive',
            });
            return;
          }
        }
      }

      clearTimeout(timeout);
      res.status(404).json({ error: 'No high-resolution artwork found' });
    } catch {
      clearTimeout(timeout);
      res.status(502).json({ error: 'High-res artwork lookup failed' });
    }
  });

  // Track audio feature resolver (BPM, energy, loudness) for Spotify EQ synchronization
  app.get('/api/track-features', async (req, res) => {
    const rawSpotifyId =
      typeof req.query.spotifyId === 'string' ? req.query.spotifyId.trim() : '';
    const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim() : '';

    const cleanQuery = (input: string) =>
      input
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(
          /\((?:[^)]*(?:remaster|deluxe|edition|feat|ft\.|version|live|mono|stereo)[^)]*)\)/gi,
          ' '
        )
        .replace(/\s+/g, ' ')
        .trim();

    const spotifyId = /^[a-zA-Z0-9]{1,64}$/.test(rawSpotifyId) ? rawSpotifyId : '';
    const artist = cleanQuery(rawArtist);
    const title = cleanQuery(rawTitle);

    if (!spotifyId && !artist && !title) {
      res.status(400).json({ error: 'Missing spotifyId, artist, or title' });
      return;
    }

    const clampUnit = (v: unknown, fb: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fb;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    req.on('close', () => controller.abort());

    try {
      if (spotifyId) {
        const rbRes = await fetch(
          `https://api.reccobeats.com/v1/audio-features?ids=${encodeURIComponent(spotifyId)}`,
          { signal: controller.signal, headers: { Accept: 'application/json' } }
        ).catch(() => null);

        if (rbRes?.ok) {
          const rbJson = (await rbRes.json().catch(() => null)) as {
            content?: Array<{
              tempo?: number;
              energy?: number;
              danceability?: number;
              acousticness?: number;
              instrumentalness?: number;
              speechiness?: number;
              valence?: number;
              loudness?: number;
            }>;
          } | null;
          const item = rbJson?.content?.[0];
          if (item && typeof item.tempo === 'number' && item.tempo > 20) {
            clearTimeout(timeout);
            res.status(200).json({
              tempo: Math.max(45, Math.min(210, item.tempo)),
              energy: clampUnit(item.energy, 0.68),
              danceability: clampUnit(item.danceability, 0.6),
              acousticness: clampUnit(item.acousticness, 0.2),
              instrumentalness: clampUnit(item.instrumentalness, 0.1),
              speechiness: clampUnit(item.speechiness, 0.06),
              valence: clampUnit(item.valence, 0.5),
              loudnessDb:
                typeof item.loudness === 'number' && Number.isFinite(item.loudness)
                  ? Math.max(-35, Math.min(0, item.loudness))
                  : -7,
              source: 'reccobeats',
            });
            return;
          }
        }
      }

      if (artist || title) {
        const q = [artist ? `artist:"${artist}"` : '', title ? `track:"${title}"` : '']
          .filter(Boolean)
          .join(' ');
        const searchRes = await fetch(
          `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=1`,
          { signal: controller.signal, headers: { Accept: 'application/json' } }
        ).catch(() => null);

        if (searchRes?.ok) {
          const searchJson = (await searchRes.json().catch(() => null)) as {
            data?: Array<{ id?: number }>;
          } | null;
          const trackId = searchJson?.data?.[0]?.id;
          if (trackId) {
            const trackRes = await fetch(`https://api.deezer.com/track/${trackId}`, {
              signal: controller.signal,
              headers: { Accept: 'application/json' },
            }).catch(() => null);

            if (trackRes?.ok) {
              const dz = (await trackRes.json().catch(() => null)) as {
                bpm?: number;
                gain?: number;
              } | null;
              if (dz && (typeof dz.bpm === 'number' || typeof dz.gain === 'number')) {
                const tempo =
                  typeof dz.bpm === 'number' && dz.bpm > 30
                    ? Math.max(45, Math.min(210, dz.bpm))
                    : 112;
                const loudnessDb =
                  typeof dz.gain === 'number' && Number.isFinite(dz.gain)
                    ? Math.max(-24, Math.min(0, dz.gain))
                    : -7.5;
                const energy = clampUnit((loudnessDb + 18) / 14 + (tempo - 85) / 180, 0.65);
                clearTimeout(timeout);
                res.status(200).json({
                  tempo,
                  energy,
                  danceability: clampUnit(
                    0.45 + (tempo >= 95 && tempo <= 135 ? 0.28 : 0.12),
                    0.6
                  ),
                  acousticness: clampUnit(1 - energy * 0.85, 0.25),
                  instrumentalness: 0.15,
                  speechiness: 0.06,
                  valence: 0.5,
                  loudnessDb,
                  source: 'deezer',
                });
                return;
              }
            }
          }
        }
      }

      clearTimeout(timeout);
      res.status(404).json({ error: 'Track audio features unavailable' });
    } catch {
      clearTimeout(timeout);
      res.status(502).json({ error: 'Track audio feature lookup failed' });
    }
  });

  // Same-origin CORS-enabled audio stream relay so Web Audio AnalyserNode
  // can synchronize the EQ and oscilloscope directly with live radio audio.
  app.get('/api/radio-stream', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing stream url parameter' });
      return;
    }

    const controller = new AbortController();
    let openedStream: Readable | null = null;
    req.on('close', () => {
      controller.abort();
      openedStream?.destroy();
    });

    try {
      const upstream = await fetchValidatedAudioStream(rawUrl, controller.signal, false);
      openedStream = upstream.stream;

      res.status(200);
      res.setHeader('Content-Type', upstream.contentType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'no-store');

      upstream.stream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).end();
        } else {
          res.end();
        }
      });

      upstream.stream.pipe(res);
    } catch (err) {
      if (err instanceof HlsDetectedError) {
        if (!res.headersSent && !controller.signal.aborted) {
          res.setHeader('X-Stream-Is-HLS', 'true');
          res.setHeader('X-Resolved-Url', err.resolvedUrl);
          res.status(415).json({
            error: 'HLS playlist requires hls-proxy',
            isHls: true,
            resolvedUrl: err.resolvedUrl,
          });
        }
        return;
      }
      if (!res.headersSent && !controller.signal.aborted) {
        res.status(502).json({ error: 'Unable to relay live audio stream' });
      }
    }
  });

  // Same-origin CORS-enabled HLS (.m3u8 + .ts/.aac/.m4s segments) proxy for BBC & global HLS stations
  app.get('/api/hls-proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing url parameter' });
      return;
    }

    const controller = new AbortController();
    let openedStream: Readable | null = null;
    req.on('close', () => {
      controller.abort();
      openedStream?.destroy();
    });

    try {
      const upstream = await fetchValidatedAudioStream(rawUrl, controller.signal, true);
      openedStream = upstream.stream;

      const isManifest =
        upstream.contentType.toLowerCase().includes('mpegurl') ||
        upstream.finalUrl.split('?')[0].toLowerCase().endsWith('.m3u8');

      if (isManifest) {
        const text = await readStreamTextLimited(upstream.stream, 2 * 1024 * 1024);
        const rewritten = rewriteHlsPlaylist(text, upstream.finalUrl);
        res.status(200);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Cache-Control', 'no-store');
        res.send(rewritten);
        return;
      }

      res.status(200);
      res.setHeader('Content-Type', upstream.contentType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'no-store');

      upstream.stream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).end();
        } else {
          res.end();
        }
      });

      upstream.stream.pipe(res);
    } catch {
      if (!res.headersSent && !controller.signal.aborted) {
        res.status(502).json({ error: 'Unable to relay HLS audio stream' });
      }
    }
  });

  // Temporary local audio staging endpoint for Google Cast hardware receivers.
  // Cast receivers cannot resolve browser-only `blob:` URLs; staging the audio buffer
  // exposes an HTTPS byte-range-capable stream with CORS headers that Cast devices can fetch directly.
  app.post(
    '/api/cast-media',
    express.raw({
      type: () => true,
      limit: '180mb',
    }),
    (req, res) => {
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.byteLength === 0) {
        res.status(400).json({ error: 'Empty or invalid audio payload' });
        return;
      }
      if (body.byteLength > MAX_CAST_MEDIA_BYTES) {
        res.status(413).json({ error: 'Audio payload exceeds maximum Cast staging size' });
        return;
      }

      const rawMime =
        typeof req.query.mime === 'string' && req.query.mime.trim()
          ? req.query.mime.trim().toLowerCase()
          : (req.headers['content-type'] || 'audio/wav').toString().toLowerCase();
      const safeMime = isAllowedAudioContentType(rawMime) ? rawMime.split(';')[0].trim() : 'audio/wav';

      pruneStagedCastMedia();
      const id = crypto.randomBytes(18).toString('hex');
      stagedCastMediaStore.set(id, {
        id,
        buffer: body,
        contentType: safeMime,
        createdAt: Date.now(),
      });

      res.status(201).json({
        id,
        urlPath: `/api/cast-media/${id}`,
        contentType: safeMime,
        byteLength: body.byteLength,
      });
    }
  );

  app.options('/api/cast-media/:id', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
    res.status(204).end();
  });

  app.get('/api/cast-media/:id', (req, res) => {
    const id = (req.params.id || '').trim();
    if (!/^[a-f0-9]{36}$/.test(id)) {
      res.status(404).end();
      return;
    }

    pruneStagedCastMedia();
    const entry = stagedCastMediaStore.get(id);
    if (!entry) {
      res.status(404).json({ error: 'Staged Cast media expired or not found' });
      return;
    }

    const total = entry.buffer.byteLength;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', entry.contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');

    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const [startStr, endStr] = rangeHeader.replace(/bytes=/, '').split('-');
      const start = Number.parseInt(startStr, 10);
      const end = endStr ? Number.parseInt(endStr, 10) : total - 1;
      if (
        !Number.isNaN(start) &&
        !Number.isNaN(end) &&
        start >= 0 &&
        end >= start &&
        end < total
      ) {
        const chunk = entry.buffer.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(chunk.byteLength));
        res.end(chunk);
        return;
      }
    }

    res.status(200);
    res.setHeader('Content-Length', String(total));
    res.end(entry.buffer);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Lyssnup server listening on http://${HOST}:${PORT}`);
  });
}

void createAppServer();
