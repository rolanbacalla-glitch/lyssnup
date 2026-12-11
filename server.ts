import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  clearServerDiagnostics,
  formatServerDiagnosticsText,
  getServerDiagnosticsSnapshot,
  recordServerDiagnostic,
  validateClientDiagnosticPayload,
} from './server/diagnostics.ts';
import { createSpotifyRouter } from './server/spotifyAuth.ts';
import {
  createNetworkVolumeRouter,
  isAllowedLanAudioHost,
  networkVolumeHub,
} from './server/networkVolumeSync.ts';
import {
  classifyRadioMetadataText,
  createIcyMetadataDemuxer,
  extractStreamTitleField,
  publishRadioMetadata,
  registerRadioMetadataRoutes,
} from './server/radioMetadata.ts';
import { buildCompanionExtensionZip } from './server/companionExtensionZip.ts';

interface StagedCastMediaEntry {
  id: string;
  buffer: Buffer;
  contentType: string;
  createdAt: number;
}

const CAST_MEDIA_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_CAST_MEDIA_ENTRIES = 16;
const MAX_CAST_MEDIA_BYTES = 180 * 1024 * 1024; // 180 MB
const MAX_TOTAL_CAST_MEDIA_BYTES = 256 * 1024 * 1024; // 256 MB global cap
const stagedCastMediaStore = new Map<string, StagedCastMediaEntry>();

function getTotalStagedCastMediaBytes(): number {
  let total = 0;
  for (const entry of stagedCastMediaStore.values()) {
    total += entry.buffer.byteLength;
  }
  return total;
}

function pruneStagedCastMedia(): void {
  const now = Date.now();
  for (const [key, entry] of stagedCastMediaStore.entries()) {
    if (now - entry.createdAt > CAST_MEDIA_TTL_MS) {
      stagedCastMediaStore.delete(key);
    }
  }
  while (
    stagedCastMediaStore.size >= MAX_CAST_MEDIA_ENTRIES ||
    getTotalStagedCastMediaBytes() > MAX_TOTAL_CAST_MEDIA_BYTES
  ) {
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
  userAgent = 'Verlune/1.0 (Spatial Audio Player)',
  requestIcyMeta = false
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
          'Icy-MetaData': requestIcyMeta ? '1' : '0',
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
  signal: AbortSignal,
  requestIcyMeta = false
): Promise<{ contentType: string; headers: Record<string, string>; stream: Readable }> {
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
        `GET ${pathAndQuery} HTTP/1.0\r\nHost: ${hostHeader}\r\nUser-Agent: WinampMPEG/5.0\r\nAccept: */*\r\nIcy-MetaData: ${requestIcyMeta ? '1' : '0'}\r\nConnection: close\r\n\r\n`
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

      const rawHeaders: Record<string, string> = {};
      for (const hLine of rawHead.split(/\r?\n/).slice(1)) {
        const colonIdx = hLine.indexOf(':');
        if (colonIdx > 0) {
          rawHeaders[hLine.slice(0, colonIdx).trim().toLowerCase()] = hLine.slice(colonIdx + 1).trim();
        }
      }

      const ctMatch = rawHead.match(/^content-type:\s*([^\r\n;]+)/im);
      const contentType = ctMatch?.[1]?.trim() || 'audio/mpeg';

      if (remainder.length > 0) {
        passThrough.push(remainder);
      }

      resolve({ contentType, headers: rawHeaders, stream: passThrough });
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
  allowHls = false,
  tapIcyMetadata = false
): Promise<OpenedStreamResult> {
  let currentUrl = initialUrl;

  const attachIcyTapIfPresent = (
    rawStream: Readable,
    headers: http.IncomingHttpHeaders | Record<string, string>
  ): Readable => {
    if (!tapIcyMetadata) return rawStream;
    const metaintVal = Number(headers['icy-metaint']);
    const icyName = typeof headers['icy-name'] === 'string' ? headers['icy-name'].trim() : undefined;
    const icyGenre = typeof headers['icy-genre'] === 'string' ? headers['icy-genre'].trim() : undefined;
    const icyDescription =
      typeof headers['icy-description'] === 'string' ? headers['icy-description'].trim() : undefined;
    const icyBr = Number(headers['icy-br']);
    const icyBitrate = Number.isFinite(icyBr) && icyBr > 0 ? icyBr : undefined;

    if (icyName || icyGenre || icyDescription) {
      publishRadioMetadata(initialUrl, {
        kind: 'station',
        icyName,
        icyGenre,
        icyBitrate,
        icyDescription,
        source: 'icy-stream',
        updatedAt: new Date().toISOString(),
      });
    }

    if (!Number.isFinite(metaintVal) || metaintVal <= 0) {
      return rawStream;
    }

    const demuxer = createIcyMetadataDemuxer(metaintVal, (rawMeta) => {
      const streamTitle = extractStreamTitleField(rawMeta);
      const parsed = classifyRadioMetadataText(streamTitle, {
        stationName: icyName,
        source: 'icy-stream',
        icyName,
        icyGenre,
        icyBitrate,
        icyDescription,
      });
      publishRadioMetadata(initialUrl, parsed);
    });

    rawStream.on('error', (err) => demuxer.destroy(err));
    demuxer.on('close', () => rawStream.destroy());
    return rawStream.pipe(demuxer);
  };

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safeUrl = await assertSafeExternalStreamUrl(currentUrl);
    let response: {
      statusCode: number;
      headers: http.IncomingHttpHeaders;
      stream: Readable;
    };

    try {
      response = await openNodeHttpStream(safeUrl, signal, 'Verlune/1.0 (Spatial Audio Player)', tapIcyMetadata);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = (err as { code?: string })?.code || '';
      // Shoutcast v1 responds with "ICY 200 OK" instead of "HTTP/1.x 200 OK"
      if (
        safeUrl.protocol === 'http:' &&
        (code === 'HPE_INVALID_CONSTANT' || msg.includes('HPE_INVALID_CONSTANT'))
      ) {
        const icy = await openRawIcySocketStream(safeUrl, signal, tapIcyMetadata);
        return {
          finalUrl: safeUrl.toString(),
          statusCode: 200,
          contentType: icy.contentType,
          stream: attachIcyTapIfPresent(icy.stream, icy.headers),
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
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        tapIcyMetadata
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
        stream: attachIcyTapIfPresent(retry.stream, retry.headers),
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
      stream: attachIcyTapIfPresent(stream, headers),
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

async function createAppServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  const isProdEnv = process.env.NODE_ENV === 'production';
  const cspHeaderValue = isProdEnv
    ? [
        "default-src 'self'",
        "script-src 'self' https://www.gstatic.com https://sdk.scdn.co",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https:",
        "media-src 'self' blob: data: https:",
        "connect-src 'self' https: wss: blob: data: http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*",
        "worker-src 'self' blob:",
        "frame-src 'self' https://sdk.scdn.co https://accounts.spotify.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        'upgrade-insecure-requests',
      ].join('; ')
    : [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.gstatic.com https://sdk.scdn.co",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https: http:",
        "media-src 'self' blob: data: https: http:",
        "connect-src 'self' https: http: wss: ws: blob: data:",
        "worker-src 'self' blob:",
        "frame-src 'self' https://sdk.scdn.co https://accounts.spotify.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=(self)'
    );
    res.setHeader('Content-Security-Policy', cspHeaderValue);
    if (isProdEnv) {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    }
    next();
  });
  app.use(express.json({ limit: '64kb' }));

  // Per-IP & global concurrency limits + idle timeout helpers for live audio relays
  const MAX_CONCURRENT_RADIO_STREAMS_PER_IP = Number(process.env.MAX_RADIO_STREAMS_PER_IP) || 4;
  const MAX_CONCURRENT_HLS_STREAMS_PER_IP = Number(process.env.MAX_HLS_STREAMS_PER_IP) || 8;
  const MAX_GLOBAL_ACTIVE_STREAMS = Number(process.env.MAX_GLOBAL_ACTIVE_STREAMS) || 120;
  const RADIO_STREAM_IDLE_TIMEOUT_MS = Number(process.env.RADIO_STREAM_IDLE_TIMEOUT_MS) || 35_000;
  const HLS_STREAM_IDLE_TIMEOUT_MS = Number(process.env.HLS_STREAM_IDLE_TIMEOUT_MS) || 25_000;
  const MAX_STREAM_SESSION_MS = Number(process.env.MAX_STREAM_SESSION_MS) || 4 * 60 * 60 * 1000;

  const activeRadioStreamsByIp = new Map<string, number>();
  const activeHlsStreamsByIp = new Map<string, number>();
  let totalActiveRelayStreams = 0;

  const getNormalizedClientIp = (req: express.Request): string =>
    (req.ip || req.socket.remoteAddress || 'unknown').replace(/^::ffff:/i, '');

  const acquireStreamSlot = (
    bucket: Map<string, number>,
    ip: string,
    maxPerIp: number
  ): (() => void) | null => {
    const currentForIp = bucket.get(ip) ?? 0;
    if (currentForIp >= maxPerIp || totalActiveRelayStreams >= MAX_GLOBAL_ACTIVE_STREAMS) {
      return null;
    }
    bucket.set(ip, currentForIp + 1);
    totalActiveRelayStreams += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      totalActiveRelayStreams = Math.max(0, totalActiveRelayStreams - 1);
      const nextCount = (bucket.get(ip) ?? 1) - 1;
      if (nextCount <= 0) {
        bucket.delete(ip);
      } else {
        bucket.set(ip, nextCount);
      }
    };
  };

  const apiRateWindowMs = 60 * 1000;
  const apiRateMax = 300;
  const apiRateHits = new Map<string, { count: number; resetAt: number }>();
  app.use('/api', (req, res, next) => {
    const now = Date.now();
    const key = (req.ip || req.socket.remoteAddress || 'unknown').replace(/^::ffff:/i, '');
    const entry = apiRateHits.get(key);
    if (!entry || now >= entry.resetAt) {
      apiRateHits.set(key, { count: 1, resetAt: now + apiRateWindowMs });
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > apiRateMax) {
      res.status(429).json({ error: 'Too many requests, please try again later.' });
      return;
    }
    next();
  });

  const requireLanOrLoopback: express.RequestHandler = (req, res, next) => {
    const remoteIp = (req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/i, '');
    if (remoteIp && isPrivateOrBlockedIp(remoteIp)) {
      next();
      return;
    }
    res.status(403).json({ error: 'Forbidden: LAN or loopback access required' });
  };

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const isProd = process.env.NODE_ENV === 'production';
    let releaseId: string | null = null;
    if (isProd) {
      const distDir = path.join(__dirname, 'dist');
      const indexPath = path.join(distDir, 'index.html');
      if (!fs.existsSync(indexPath)) {
        res.status(503).json({
          ok: false,
          status: 'unhealthy',
          error: 'Production build missing',
          timestamp: new Date().toISOString(),
        });
        return;
      }
      const manifestPath = path.join(distDir, 'release-manifest.json');
      try {
        if (fs.existsSync(manifestPath)) {
          const raw = fs.readFileSync(manifestPath, 'utf8');
          const parsed = JSON.parse(raw) as { releaseId?: unknown };
          if (typeof parsed.releaseId === 'string') {
            releaseId = parsed.releaseId;
          }
        }
      } catch {
        // Ignore unreadable manifest
      }
    }
    res.status(200).json({
      ok: true,
      status: 'healthy',
      releaseId,
      environment: isProd ? 'production' : 'development',
      uptimeSeconds: Math.round(process.uptime()),
      activeStreamRelays: totalActiveRelayStreams,
      maxStreamRelays: MAX_GLOBAL_ACTIVE_STREAMS,
      timestamp: new Date().toISOString(),
    });
  });

  // Observe /api/* failures automatically into the sanitized server diagnostic ring buffer
  app.use('/api', (req, res, next) => {
    const reqPath = req.path || '';
    if (reqPath.startsWith('/diagnostics') || reqPath === '/health') {
      next();
      return;
    }
    const started = Date.now();
    res.on('finish', () => {
      const status = res.statusCode;
      const isExpectedMiss =
        (reqPath === '/station-logo' && status === 404) ||
        (reqPath === '/radio-stream' && status === 415) ||
        (reqPath === '/track-features' && status === 404);
      if (status >= 400 && !isExpectedMiss) {
        recordServerDiagnostic({
          severity: status >= 500 ? 'error' : 'warn',
          source: 'api-route',
          message: `${req.method} /api${reqPath} returned HTTP ${status} (${Date.now() - started}ms)`,
          statusCode: status,
          path: `/api${reqPath}`,
        });
      }
    });
    next();
  });

  const DIAGNOSTICS_OWNER_EMAIL = 'rolan.bacalla@gmail.com';
  const DIAGNOSTICS_PB_BASE = (
    process.env.POCKETBASE_URL ||
    process.env.VITE_POCKETBASE_URL ||
    'https://pb.rolanbacalla.online'
  )
    .trim()
    .replace(/\/+$/, '');
  const verifiedDiagnosticsTokens = new Map<string, number>();

  const requireDiagnosticsOwner: express.RequestHandler = async (req, res, next) => {
    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    const match = /^Bearer\s+(.+)$/i.exec(authHeader);
    const token = match?.[1]?.trim() || '';
    if (!token || token.length > 4096) {
      res.status(403).json({ error: 'Forbidden: Diagnostics access is restricted to the owner account.' });
      return;
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const cachedUntil = verifiedDiagnosticsTokens.get(tokenHash);
    if (cachedUntil && cachedUntil > Date.now()) {
      next();
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const verifyRes = await fetch(`${DIAGNOSTICS_PB_BASE}/api/collections/users/auth-refresh`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      });
      if (!verifyRes.ok) {
        verifiedDiagnosticsTokens.delete(tokenHash);
        res.status(403).json({ error: 'Forbidden: Owner session could not be verified.' });
        return;
      }
      const payload = (await verifyRes.json()) as {
        record?: { email?: unknown } | null;
      };
      const verifiedEmail =
        typeof payload.record?.email === 'string'
          ? payload.record.email.trim().toLowerCase()
          : '';
      if (verifiedEmail !== DIAGNOSTICS_OWNER_EMAIL) {
        verifiedDiagnosticsTokens.delete(tokenHash);
        res.status(403).json({ error: 'Forbidden: Diagnostics access is restricted to the owner account.' });
        return;
      }
      if (verifiedDiagnosticsTokens.size >= 64) {
        const oldestKey = verifiedDiagnosticsTokens.keys().next().value;
        if (oldestKey) verifiedDiagnosticsTokens.delete(oldestKey);
      }
      verifiedDiagnosticsTokens.set(tokenHash, Date.now() + 60_000);
      next();
    } catch {
      res.status(403).json({ error: 'Forbidden: Unable to verify owner session.' });
    } finally {
      clearTimeout(timeout);
    }
  };

  app.get('/api/diagnostics', requireLanOrLoopback, requireDiagnosticsOwner, (req, res) => {
    const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'json';
    if (format === 'text' || format === 'txt' || format === 'markdown' || format === 'md') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.status(200).send(formatServerDiagnosticsText());
      return;
    }
    res.status(200).json(getServerDiagnosticsSnapshot());
  });

  app.post(
    '/api/diagnostics/report',
    requireLanOrLoopback,
    express.text({ type: 'text/plain', limit: '64kb' }),
    (req, res) => {
      const validated = validateClientDiagnosticPayload(req.body);
      if (!validated) {
        res.status(400).json({ error: 'Invalid diagnostic payload' });
        return;
      }
      recordServerDiagnostic(validated);
      if (validated.severity === 'fatal') {
        console.error(`[ClientCrash] (${validated.source}) ${validated.message}`);
      }
      res.status(202).json({ ok: true });
    }
  );

  app.delete('/api/diagnostics', requireLanOrLoopback, requireDiagnosticsOwner, (_req, res) => {
    clearServerDiagnostics();
    recordServerDiagnostic({
      severity: 'info',
      source: 'diagnostics',
      message: 'Server diagnostic log cleared',
    });
    res.status(200).json({ ok: true });
  });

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

  // Safe, cached radio station logo & broadcaster artwork resolver.
  // Supports HTTP/HTTPS favicons, upgrades dead or tiny `.ico` favicons by discovering
  // official `apple-touch-icon`, SVG icons, or `og:image` from the broadcaster homepage,
  // and optionally falls back to a Radio Browser name lookup for persisted stations.
  interface StationLogoCacheEntry {
    miss?: boolean;
    buffer?: Buffer;
    contentType?: string;
    cachedAt: number;
  }

  const STATION_LOGO_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
  const STATION_LOGO_MISS_TTL_MS = 15 * 60 * 1000;
  const STATION_LOGO_MAX_ENTRIES = 250;
  const STATION_LOGO_MAX_CACHE_BYTES = 24 * 1024 * 1024;
  const STATION_LOGO_MAX_IMAGE_BYTES = 2 * 1024 * 1024;
  const STATION_LOGO_MAX_HTML_BYTES = 128 * 1024;
  const STATION_LOGO_MAX_REDIRECTS = 5;

  const stationLogoCache = new Map<string, StationLogoCacheEntry>();
  let stationLogoCacheBytes = 0;

  const ALLOWED_IMAGE_MIMES = new Set([
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
    'image/gif',
    'image/x-icon',
    'image/vnd.microsoft.icon',
    'image/avif',
    'image/svg+xml',
  ]);

  const pruneStationLogoCache = () => {
    const now = Date.now();
    for (const [k, v] of stationLogoCache.entries()) {
      const ttl = v.miss ? STATION_LOGO_MISS_TTL_MS : STATION_LOGO_CACHE_TTL_MS;
      if (now - v.cachedAt > ttl) {
        stationLogoCacheBytes -= v.buffer?.byteLength ?? 0;
        stationLogoCache.delete(k);
      }
    }
    while (
      stationLogoCache.size > STATION_LOGO_MAX_ENTRIES ||
      stationLogoCacheBytes > STATION_LOGO_MAX_CACHE_BYTES
    ) {
      const oldestKey = stationLogoCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = stationLogoCache.get(oldestKey);
      stationLogoCacheBytes -= oldest?.buffer?.byteLength ?? 0;
      stationLogoCache.delete(oldestKey);
    }
  };

  const setStationLogoCache = (key: string, entry: StationLogoCacheEntry) => {
    const existing = stationLogoCache.get(key);
    if (existing) {
      stationLogoCacheBytes -= existing.buffer?.byteLength ?? 0;
      stationLogoCache.delete(key);
    }
    stationLogoCache.set(key, entry);
    stationLogoCacheBytes += entry.buffer?.byteLength ?? 0;
    pruneStationLogoCache();
  };

  const detectImageMime = (rawCt: string | null, buf: Buffer): string | null => {
    if (buf.byteLength < 64) return null;
    const headStr = buf.subarray(0, Math.min(256, buf.byteLength)).toString('utf8').trimStart();
    if (/^(?:<!doctype\s+html|<html[\s>])/i.test(headStr)) {
      return null;
    }

    const baseCt = (rawCt || '').toLowerCase().split(';')[0].trim();
    if (ALLOWED_IMAGE_MIMES.has(baseCt)) {
      if (baseCt === 'image/svg+xml' && !/<svg[\s>]/i.test(headStr)) {
        return null;
      }
      return baseCt === 'image/jpg' ? 'image/jpeg' : baseCt;
    }

    // Magic byte sniffing for CDNs returning application/octet-stream
    if (buf.byteLength >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return 'image/png';
    }
    if (buf.byteLength >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }
    if (buf.byteLength >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
      return 'image/webp';
    }
    if (buf.byteLength >= 4 && buf.subarray(0, 4).toString('ascii') === 'GIF8') {
      return 'image/gif';
    }
    if (buf.byteLength >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
      return 'image/x-icon';
    }
    if (/<svg[\s>]/i.test(headStr)) {
      return 'image/svg+xml';
    }
    return null;
  };

  const fetchSafeExternalBuffer = async (
    initialUrl: string,
    accept: string,
    maxBytes: number,
    timeoutMs: number
  ): Promise<{ buffer: Buffer; contentType: string; finalUrl: string } | null> => {
    let currentUrl = initialUrl;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      for (let hop = 0; hop <= STATION_LOGO_MAX_REDIRECTS; hop++) {
        const safeUrl = await assertSafeExternalStreamUrl(currentUrl);
        const upstream = await fetch(safeUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            Accept: accept,
          },
        });

        if (upstream.status >= 300 && upstream.status < 400) {
          const loc = upstream.headers.get('location');
          if (!loc) return null;
          currentUrl = new URL(loc, safeUrl).toString();
          continue;
        }

        if (!upstream.ok || !upstream.body) {
          return null;
        }

        const reader = upstream.body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            total += value.byteLength;
            if (total > maxBytes) {
              await reader.cancel().catch(() => undefined);
              // For HTML pages, returning the capped prefix (head section) is enough to extract meta/link tags
              if (accept.includes('text/html')) {
                chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes))));
                break;
              }
              return null;
            }
            chunks.push(value);
          }
        }

        return {
          buffer: Buffer.concat(chunks.map((c) => Buffer.from(c))),
          contentType: upstream.headers.get('content-type') || '',
          finalUrl: safeUrl.toString(),
        };
      }
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const fetchVerifiedImage = async (
    rawUrl: string,
    timeoutMs = 3000
  ): Promise<{ buffer: Buffer; contentType: string } | null> => {
    const trimmed = rawUrl.trim();
    if (!/^https?:\/\//i.test(trimmed)) return null;

    const attempts: string[] = [];
    if (trimmed.startsWith('http://')) {
      attempts.push(trimmed.replace(/^http:\/\//i, 'https://'));
      attempts.push(trimmed);
    } else {
      attempts.push(trimmed);
    }

    for (const candidate of attempts) {
      const res = await fetchSafeExternalBuffer(
        candidate,
        'image/avif,image/webp,image/png,image/svg+xml,image/jpeg,image/*;q=0.8',
        STATION_LOGO_MAX_IMAGE_BYTES,
        timeoutMs
      );
      if (!res) continue;
      const mime = detectImageMime(res.contentType, res.buffer);
      if (mime) {
        return { buffer: res.buffer, contentType: mime };
      }
    }
    return null;
  };

  const isLowQualityFaviconUrl = (urlStr: string): boolean => {
    const lower = urlStr.toLowerCase();
    try {
      const parsed = new URL(urlStr);
      const host = parsed.hostname.toLowerCase();
      if (host === 'ui-avatars.com' || host.endsWith('.ui-avatars.com')) return true;
      const p = parsed.pathname.toLowerCase();
      if (p.endsWith('.ico')) return true;
      if (/favicon-(?:16x16|32x32)\./i.test(p)) return true;
    } catch {
      return true;
    }
    return lower.includes('ui-avatars.com');
  };

  const extractBrandImageCandidatesFromHtml = (html: string, baseUrl: string): string[] => {
    const scored: Array<{ url: string; score: number }> = [];
    const seen = new Set<string>();

    const addCandidate = (rawHref: string | undefined, score: number) => {
      if (!rawHref) return;
      const cleaned = rawHref.trim().replace(/&amp;/g, '&');
      if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('javascript:')) return;
      try {
        const resolved = new URL(cleaned, baseUrl).toString();
        if (!/^https?:\/\//i.test(resolved)) return;
        if (seen.has(resolved)) return;
        seen.add(resolved);
        scored.push({ url: resolved, score });
      } catch {
        // Ignore malformed URLs
      }
    };

    const getAttr = (tag: string, attrName: string): string | undefined => {
      const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
      const m = tag.match(re);
      return m?.[1] ?? m?.[2] ?? m?.[3];
    };

    const parseSizeScore = (sizes?: string): number => {
      if (!sizes) return 0;
      const matches = [...sizes.matchAll(/(\d{2,4})x(\d{2,4})/gi)];
      let best = 0;
      for (const m of matches) {
        const dim = Math.min(Number(m[1]), Number(m[2]));
        if (Number.isFinite(dim) && dim > best) best = dim;
      }
      return Math.min(260, best);
    };

    const headSlice = html.slice(0, 65536);

    for (const m of headSlice.matchAll(/<link\b[^>]*>/gi)) {
      const tag = m[0];
      const rel = (getAttr(tag, 'rel') || '').toLowerCase();
      const href = getAttr(tag, 'href');
      if (!href) continue;
      const type = (getAttr(tag, 'type') || '').toLowerCase();
      const sizes = getAttr(tag, 'sizes');
      const sizeBonus = parseSizeScore(sizes);

      if (rel.includes('apple-touch-icon')) {
        addCandidate(href, 180 + (sizeBonus || 120));
      } else if (rel.includes('icon')) {
        if (type.includes('svg') || /\.svg(?:$|\?)/i.test(href)) {
          addCandidate(href, 240);
        } else if (sizeBonus >= 96) {
          addCandidate(href, 140 + sizeBonus);
        } else if (!/\.ico(?:$|\?)/i.test(href)) {
          addCandidate(href, 95 + sizeBonus);
        } else {
          addCandidate(href, 35);
        }
      }
    }

    for (const m of headSlice.matchAll(/<meta\b[^>]*>/gi)) {
      const tag = m[0];
      const prop = (getAttr(tag, 'property') || getAttr(tag, 'name') || '').toLowerCase();
      const content = getAttr(tag, 'content');
      if (!content) continue;
      if (prop === 'og:image' || prop === 'og:image:url' || prop === 'og:image:secure_url') {
        addCandidate(content, 220);
      } else if (prop === 'twitter:image' || prop === 'twitter:image:src') {
        addCandidate(content, 190);
      } else if (prop === 'msapplication-tileimage') {
        addCandidate(content, 150);
      }
    }

    // Standard origin-level fallback locations
    try {
      const origin = new URL(baseUrl).origin;
      addCandidate(`${origin}/apple-touch-icon.png`, 70);
      addCandidate(`${origin}/favicon.ico`, 20);
    } catch {
      // Ignore
    }

    return scored
      .sort((a, b) => b.score - a.score)
      .map((item) => item.url)
      .slice(0, 6);
  };

  app.get('/api/station-logo', async (req, res) => {
    const rawFavicon = typeof req.query.favicon === 'string' ? req.query.favicon.trim().slice(0, 1024) : '';
    const rawHomepage = typeof req.query.homepage === 'string' ? req.query.homepage.trim().slice(0, 1024) : '';
    const rawName = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 120) : '';
    const rawCc = typeof req.query.cc === 'string' ? req.query.cc.trim().toUpperCase().slice(0, 4) : '';

    if (!rawFavicon && !rawHomepage && !rawName) {
      res.status(400).json({ error: 'Missing favicon, homepage, or station name' });
      return;
    }

    const cacheKey = `${rawFavicon}|${rawHomepage}|${rawName.toLowerCase()}|${rawCc}`;
    const sendImageResponse = (buffer: Buffer, contentType: string) => {
      res.status(200);
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      if (contentType === 'image/svg+xml') {
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      }
      res.end(buffer);
    };

    const cached = stationLogoCache.get(cacheKey);
    if (cached) {
      const ttl = cached.miss ? STATION_LOGO_MISS_TTL_MS : STATION_LOGO_CACHE_TTL_MS;
      if (Date.now() - cached.cachedAt <= ttl) {
        if (cached.miss || !cached.buffer || !cached.contentType) {
          res.status(404).json({ error: 'Station logo unavailable' });
          return;
        }
        sendImageResponse(cached.buffer, cached.contentType);
        return;
      }
      stationLogoCacheBytes -= cached.buffer?.byteLength ?? 0;
      stationLogoCache.delete(cacheKey);
    }

    const lowQualityFavicon = rawFavicon ? isLowQualityFaviconUrl(rawFavicon) : false;

    // 1. Direct high-quality favicon fetch (supports both https:// and http:// Radio Browser URLs)
    if (rawFavicon && !lowQualityFavicon) {
      const directImg = await fetchVerifiedImage(rawFavicon, 3000);
      if (directImg) {
        setStationLogoCache(cacheKey, {
          buffer: directImg.buffer,
          contentType: directImg.contentType,
          cachedAt: Date.now(),
        });
        sendImageResponse(directImg.buffer, directImg.contentType);
        return;
      }
    }

    // 2. Discover official high-res brand icon / og:image from the broadcaster's homepage
    if (rawHomepage && /^https?:\/\//i.test(rawHomepage)) {
      const homepageTarget = rawHomepage.startsWith('http://')
        ? rawHomepage.replace(/^http:\/\//i, 'https://')
        : rawHomepage;
      let htmlRes = await fetchSafeExternalBuffer(
        homepageTarget,
        'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        STATION_LOGO_MAX_HTML_BYTES,
        3200
      );
      if (!htmlRes && rawHomepage.startsWith('http://')) {
        htmlRes = await fetchSafeExternalBuffer(
          rawHomepage,
          'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          STATION_LOGO_MAX_HTML_BYTES,
          2500
        );
      }

      if (htmlRes) {
        const htmlText = htmlRes.buffer.toString('utf8');
        const candidates = extractBrandImageCandidatesFromHtml(htmlText, htmlRes.finalUrl);
        for (const candidateUrl of candidates) {
          const img = await fetchVerifiedImage(candidateUrl, 2500);
          if (img && (img.contentType === 'image/svg+xml' || img.buffer.byteLength >= 200)) {
            setStationLogoCache(cacheKey, {
              buffer: img.buffer,
              contentType: img.contentType,
              cachedAt: Date.now(),
            });
            sendImageResponse(img.buffer, img.contentType);
            return;
          }
        }
      }
    }

    // 3. Fallback to the original `.ico` favicon (skip generic ui-avatars placeholders)
    if (rawFavicon && lowQualityFavicon && !rawFavicon.toLowerCase().includes('ui-avatars.com')) {
      const icoImg = await fetchVerifiedImage(rawFavicon, 2500);
      if (icoImg) {
        setStationLogoCache(cacheKey, {
          buffer: icoImg.buffer,
          contentType: icoImg.contentType,
          cachedAt: Date.now(),
        });
        sendImageResponse(icoImg.buffer, icoImg.contentType);
        return;
      }
    }

    // 4. Last-resort Radio Browser name lookup (helps recover logos for persisted stations whose favicon/homepage was missing)
    if (rawName) {
      try {
        const sp = new URLSearchParams();
        sp.set('name', rawName);
        sp.set('limit', '6');
        sp.set('order', 'votes');
        sp.set('reverse', 'true');
        sp.set('hidebroken', 'true');
        if (rawCc && /^[A-Z]{2}$/.test(rawCc)) {
          sp.set('countrycode', rawCc);
        }
        const lookupController = new AbortController();
        const lookupTimer = setTimeout(() => lookupController.abort(), 3000);
        const rows = (await fetchRadioBrowserMirror(
          `/json/stations/search?${sp.toString()}`,
          lookupController.signal
        ).catch(() => [])) as Array<{ favicon?: string; name?: string }>;
        clearTimeout(lookupTimer);

        for (const row of rows) {
          const fav = (row?.favicon || '').trim();
          if (!fav || !/^https?:\/\//i.test(fav) || fav.toLowerCase().includes('ui-avatars.com')) {
            continue;
          }
          const img = await fetchVerifiedImage(fav, 2500);
          if (img) {
            setStationLogoCache(cacheKey, {
              buffer: img.buffer,
              contentType: img.contentType,
              cachedAt: Date.now(),
            });
            sendImageResponse(img.buffer, img.contentType);
            return;
          }
        }
      } catch {
        // Fall through to clean 404
      }
    }

    setStationLogoCache(cacheKey, { miss: true, cachedAt: Date.now() });
    res.status(404).json({ error: 'Station logo unavailable' });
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
              'User-Agent': 'Verlune/1.0 (Spatial Web Media Player)',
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

    const sanitizePreviewUrl = (raw: unknown): string | undefined => {
      if (typeof raw !== 'string') return undefined;
      try {
        const parsed = new URL(raw.trim());
        if (parsed.protocol !== 'https:') return undefined;
        const host = parsed.hostname.toLowerCase();
        if (
          host === 'audio-ssl.itunes.apple.com' ||
          host === 'dzcdn.net' ||
          host.endsWith('.dzcdn.net')
        ) {
          return parsed.toString();
        }
        return undefined;
      } catch {
        return undefined;
      }
    };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    req.on('close', () => controller.abort());

    try {
      let rbPayload: Record<string, unknown> | null = null;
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
            rbPayload = {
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
            };
          }
        }
      }

      // Parallel lookup: Deezer (real integrated gain + BPM) & iTunes (primaryGenreName + previewUrl)
      const inferGenreDefaults = (genreRaw: string) => {
        const g = genreRaw.toLowerCase();
        if (/classical|opera|chamber|orchestra|piano|instrumental|new age|ambient|sleep/.test(g)) {
          return { tempo: 72, energy: 0.24, danceability: 0.22, acousticness: 0.88, instrumentalness: 0.85, speechiness: 0.04, valence: 0.38, dynamicRangeDb: 14 };
        }
        if (/jazz|blues|bossa|lounge|soul/.test(g)) {
          return { tempo: 92, energy: 0.38, danceability: 0.48, acousticness: 0.68, instrumentalness: 0.42, speechiness: 0.06, valence: 0.48, dynamicRangeDb: 11.5 };
        }
        if (/folk|singer|songwriter|acoustic|country/.test(g)) {
          return { tempo: 96, energy: 0.44, danceability: 0.48, acousticness: 0.72, instrumentalness: 0.12, speechiness: 0.05, valence: 0.5, dynamicRangeDb: 10 };
        }
        if (/spoken|podcast|audiobook|comedy|talk|news/.test(g)) {
          return { tempo: 96, energy: 0.32, danceability: 0.2, acousticness: 0.7, instrumentalness: 0.02, speechiness: 0.82, valence: 0.45, dynamicRangeDb: 11 };
        }
        if (/metal|hard rock|punk|grunge/.test(g)) {
          return { tempo: 134, energy: 0.88, danceability: 0.52, acousticness: 0.06, instrumentalness: 0.2, speechiness: 0.08, valence: 0.42, dynamicRangeDb: 6 };
        }
        if (/electronic|dance|house|techno|trance|edm|dubstep|drum & bass/.test(g)) {
          return { tempo: 126, energy: 0.82, danceability: 0.78, acousticness: 0.08, instrumentalness: 0.38, speechiness: 0.06, valence: 0.6, dynamicRangeDb: 6.5 };
        }
        if (/hip-hop|rap|r&b/.test(g)) {
          return { tempo: 98, energy: 0.68, danceability: 0.78, acousticness: 0.16, instrumentalness: 0.08, speechiness: 0.24, valence: 0.54, dynamicRangeDb: 7 };
        }
        if (/rock|alternative|indie/.test(g)) {
          return { tempo: 120, energy: 0.74, danceability: 0.56, acousticness: 0.18, instrumentalness: 0.18, speechiness: 0.06, valence: 0.52, dynamicRangeDb: 7.5 };
        }
        return { tempo: 112, energy: 0.66, danceability: 0.66, acousticness: 0.22, instrumentalness: 0.12, speechiness: 0.06, valence: 0.55, dynamicRangeDb: 7.5 };
      };

      if (artist || title) {
        const dzQuery = [artist ? `artist:"${artist}"` : '', title ? `track:"${title}"` : '']
          .filter(Boolean)
          .join(' ');
        const itunesTerm = [artist, title].filter(Boolean).join(' ');

        const [searchRes, itunesRes] = await Promise.all([
          rbPayload
            ? Promise.resolve(null)
            : fetch(`https://api.deezer.com/search?q=${encodeURIComponent(dzQuery)}&limit=1`, {
                signal: controller.signal,
                headers: { Accept: 'application/json' },
              }).catch(() => null),
          fetch(
            `https://itunes.apple.com/search?term=${encodeURIComponent(itunesTerm)}&entity=song&limit=1`,
            { signal: controller.signal, headers: { Accept: 'application/json' } }
          ).catch(() => null),
        ]);

        let genre = '';
        let itunesPreviewUrl: string | undefined;
        if (itunesRes?.ok) {
          const itunesJson = (await itunesRes.json().catch(() => null)) as {
            results?: Array<{ primaryGenreName?: string; previewUrl?: string }>;
          } | null;
          genre = itunesJson?.results?.[0]?.primaryGenreName || '';
          itunesPreviewUrl = sanitizePreviewUrl(itunesJson?.results?.[0]?.previewUrl);
        }

        if (rbPayload) {
          clearTimeout(timeout);
          res.status(200).json({
            ...rbPayload,
            genre: genre || undefined,
            previewUrl: itunesPreviewUrl,
          });
          return;
        }

        const genreDefaults = inferGenreDefaults(genre);
        let dzBpm = 0;
        let dzGain: number | null = null;
        let dzPreviewUrl: string | undefined;

        if (searchRes?.ok) {
          const searchJson = (await searchRes.json().catch(() => null)) as {
            data?: Array<{ id?: number; preview?: string }>;
          } | null;
          const hit = searchJson?.data?.[0];
          dzPreviewUrl = sanitizePreviewUrl(hit?.preview);
          const trackId = hit?.id;
          if (trackId) {
            const trackRes = await fetch(`https://api.deezer.com/track/${trackId}`, {
              signal: controller.signal,
              headers: { Accept: 'application/json' },
            }).catch(() => null);

            if (trackRes?.ok) {
              const dz = (await trackRes.json().catch(() => null)) as {
                bpm?: number;
                gain?: number;
                preview?: string;
              } | null;
              if (dz) {
                if (typeof dz.bpm === 'number' && Number.isFinite(dz.bpm) && dz.bpm > 30) {
                  dzBpm = Math.max(45, Math.min(210, dz.bpm));
                }
                if (typeof dz.gain === 'number' && Number.isFinite(dz.gain)) {
                  dzGain = Math.max(-32, Math.min(-2, dz.gain));
                }
                dzPreviewUrl = dzPreviewUrl || sanitizePreviewUrl(dz.preview);
              }
            }
          }
        }

        if (dzBpm > 0 || dzGain !== null || genre || itunesPreviewUrl || dzPreviewUrl) {
          const tempo = dzBpm > 0 ? dzBpm : genreDefaults.tempo;
          const loudnessDb =
            dzGain !== null
              ? dzGain
              : Math.max(-24, Math.min(-5, -18 + genreDefaults.energy * 12));
          // Blend loudness-derived energy with genre energy so quiet acoustic tracks stay genuinely soft
          const loudnessEnergy = clampUnit((loudnessDb + 25) / 17, genreDefaults.energy);
          const energy = clampUnit(genreDefaults.energy * 0.55 + loudnessEnergy * 0.45, genreDefaults.energy);
          const acousticness = clampUnit(
            genre
              ? genreDefaults.acousticness * 0.7 + (1 - loudnessEnergy) * 0.3
              : 1 - loudnessEnergy * 0.82,
            genreDefaults.acousticness
          );

          clearTimeout(timeout);
          res.status(200).json({
            tempo,
            energy,
            danceability: genreDefaults.danceability,
            acousticness,
            instrumentalness: genreDefaults.instrumentalness,
            speechiness: genreDefaults.speechiness,
            valence: genreDefaults.valence,
            loudnessDb,
            dynamicRangeDb: genreDefaults.dynamicRangeDb,
            genre: genre || undefined,
            previewUrl: dzPreviewUrl || itunesPreviewUrl,
            source: dzGain !== null || dzBpm > 0 ? 'deezer' : 'itunes',
          });
          return;
        }
      }

      if (rbPayload) {
        clearTimeout(timeout);
        res.status(200).json(rbPayload);
        return;
      }

      clearTimeout(timeout);
      res.status(404).json({ error: 'Track audio features unavailable' });
    } catch {
      clearTimeout(timeout);
      res.status(502).json({ error: 'Track audio feature lookup failed' });
    }
  });

  // SSRF-safe proxy for 30s official iTunes/Deezer audio previews used by the built-in spectral analyzer
  app.get('/api/track-preview', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    let parsed: URL | null = null;
    try {
      const candidate = new URL(rawUrl);
      const host = candidate.hostname.toLowerCase();
      if (
        candidate.protocol === 'https:' &&
        (host === 'audio-ssl.itunes.apple.com' ||
          host === 'dzcdn.net' ||
          host.endsWith('.dzcdn.net'))
      ) {
        parsed = candidate;
      }
    } catch {
      parsed = null;
    }

    if (!parsed) {
      res.status(400).json({ error: 'Invalid or unsupported preview URL' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    req.on('close', () => controller.abort());

    try {
      const upstream = await fetch(parsed.toString(), {
        signal: controller.signal,
        headers: { Accept: 'audio/*' },
      });
      if (!upstream.ok) {
        clearTimeout(timeout);
        res.status(502).json({ error: 'Preview stream unavailable' });
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      clearTimeout(timeout);
      if (buf.length === 0 || buf.length > 2.5 * 1024 * 1024) {
        res.status(413).json({ error: 'Preview buffer out of bounds' });
        return;
      }
      const ct = upstream.headers.get('content-type') || 'audio/mpeg';
      res.setHeader('Content-Type', ct.startsWith('audio/') ? ct : 'audio/mpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.status(200).send(buf);
    } catch {
      clearTimeout(timeout);
      res.status(502).json({ error: 'Preview fetch failed' });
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

    const clientIp = getNormalizedClientIp(req);
    const releaseSlot = acquireStreamSlot(
      activeRadioStreamsByIp,
      clientIp,
      MAX_CONCURRENT_RADIO_STREAMS_PER_IP
    );
    if (!releaseSlot) {
      res.setHeader('Retry-After', '5');
      res.status(429).json({ error: 'Too many active radio stream relays for this address' });
      return;
    }

    const controller = new AbortController();
    let openedStream: Readable | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    let sessionTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (sessionTimer) {
        clearTimeout(sessionTimer);
        sessionTimer = null;
      }
      releaseSlot();
    };

    const abortForTimeout = () => {
      controller.abort();
      openedStream?.destroy();
      if (!res.headersSent) {
        res.status(504).json({ error: 'Audio stream relay timed out due to inactivity' });
      } else {
        res.end();
      }
      cleanup();
    };

    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(abortForTimeout, RADIO_STREAM_IDLE_TIMEOUT_MS);
    };

    resetIdleTimer();
    sessionTimer = setTimeout(abortForTimeout, MAX_STREAM_SESSION_MS);

    req.on('close', () => {
      controller.abort();
      openedStream?.destroy();
      cleanup();
    });
    res.on('finish', cleanup);
    res.on('close', cleanup);

    try {
      const upstream = await fetchValidatedAudioStream(rawUrl, controller.signal, false, true);
      openedStream = upstream.stream;
      resetIdleTimer();

      res.status(200);
      res.setHeader('Content-Type', upstream.contentType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      upstream.stream.on('data', () => {
        resetIdleTimer();
      });

      upstream.stream.on('end', cleanup);
      upstream.stream.on('close', cleanup);
      upstream.stream.on('error', () => {
        cleanup();
        if (!res.headersSent) {
          res.status(502).end();
        } else {
          res.end();
        }
      });

      upstream.stream.pipe(res);
    } catch (err) {
      cleanup();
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

    const clientIp = getNormalizedClientIp(req);
    const releaseSlot = acquireStreamSlot(
      activeHlsStreamsByIp,
      clientIp,
      MAX_CONCURRENT_HLS_STREAMS_PER_IP
    );
    if (!releaseSlot) {
      res.setHeader('Retry-After', '5');
      res.status(429).json({ error: 'Too many concurrent HLS relay requests for this address' });
      return;
    }

    const controller = new AbortController();
    let openedStream: Readable | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      releaseSlot();
    };

    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        controller.abort();
        openedStream?.destroy();
        if (!res.headersSent) {
          res.status(504).json({ error: 'HLS relay timed out' });
        } else {
          res.end();
        }
        cleanup();
      }, HLS_STREAM_IDLE_TIMEOUT_MS);
    };

    resetIdleTimer();

    req.on('close', () => {
      controller.abort();
      openedStream?.destroy();
      cleanup();
    });
    res.on('finish', cleanup);
    res.on('close', cleanup);

    try {
      const upstream = await fetchValidatedAudioStream(rawUrl, controller.signal, true);
      openedStream = upstream.stream;
      resetIdleTimer();

      const isManifest =
        upstream.contentType.toLowerCase().includes('mpegurl') ||
        upstream.finalUrl.split('?')[0].toLowerCase().endsWith('.m3u8');

      if (isManifest) {
        const text = await readStreamTextLimited(upstream.stream, 2 * 1024 * 1024);
        const rewritten = rewriteHlsPlaylist(text, upstream.finalUrl);
        cleanup();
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
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      upstream.stream.on('data', () => {
        resetIdleTimer();
      });

      upstream.stream.on('end', cleanup);
      upstream.stream.on('close', cleanup);
      upstream.stream.on('error', () => {
        cleanup();
        if (!res.headersSent) {
          res.status(502).end();
        } else {
          res.end();
        }
      });

      upstream.stream.pipe(res);
    } catch {
      cleanup();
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
    requireLanOrLoopback,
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

  app.use('/api/network-volume', requireLanOrLoopback, createNetworkVolumeRouter());
  registerRadioMetadataRoutes(app, assertSafeExternalStreamUrl);

  // Server-side LAN Chromecast discovery & CastV2 control (works in any browser when server runs on the LAN)
  let activeCastV2Client: { close: () => void } | null = null;

  app.get('/api/cast/devices', requireLanOrLoopback, async (_req, res) => {
    try {
      const bonjourMod = (await import('bonjour-service')) as unknown as {
        Bonjour?: new () => {
          find: (
            opts: { type: string },
            onUp: (service: {
              name?: string;
              host?: string;
              port?: number;
              addresses?: string[];
              txt?: Record<string, string>;
            }) => void
          ) => { stop: () => void };
          destroy: () => void;
        };
        default?: new () => {
          find: (
            opts: { type: string },
            onUp: (service: {
              name?: string;
              host?: string;
              port?: number;
              addresses?: string[];
              txt?: Record<string, string>;
            }) => void
          ) => { stop: () => void };
          destroy: () => void;
        };
      };
      const BonjourCtor = bonjourMod.Bonjour ?? bonjourMod.default;
      if (!BonjourCtor) {
        res.status(500).json({ error: 'bonjour-service not available', devices: [] });
        return;
      }

      const bonjour = new BonjourCtor();
      const found = new Map<
        string,
        { id: string; name: string; model: string; host: string; port: number }
      >();

      const browser = bonjour.find({ type: 'googlecast' }, (service) => {
        const ipv4 = service.addresses?.find((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a));
        const host = ipv4 || service.addresses?.[0] || service.host;
        if (!host) return;
        const txt = service.txt || {};
        const friendlyName = txt.fn || service.name || `Chromecast (${host})`;
        const model = txt.md || 'Chromecast / Google Cast';
        const id = txt.id || `${host}:${service.port || 8009}`;
        found.set(id, {
          id,
          name: friendlyName,
          model,
          host,
          port: service.port || 8009,
        });
      });

      await new Promise<void>((resolve) => setTimeout(resolve, 1500));
      try {
        browser.stop();
        bonjour.destroy();
      } catch {
        // Ignore cleanup error
      }

      res.json({ devices: Array.from(found.values()) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Chromecast discovery failed',
        devices: [],
      });
    }
  });

  app.post('/api/cast/play', requireLanOrLoopback, express.json(), async (req, res) => {
    const body = (req.body || {}) as {
      host?: string;
      port?: number;
      contentUrl?: string;
      contentType?: string;
      title?: string;
      artist?: string;
      album?: string;
      coverUrl?: string;
      streamType?: 'BUFFERED' | 'LIVE';
      currentTime?: number;
    };

    if (!body.host || !body.contentUrl) {
      res.status(400).json({ error: 'host and contentUrl are required' });
      return;
    }

    if (!isAllowedLanAudioHost(body.host)) {
      res.status(400).json({ error: 'Only private LAN or .local Chromecast hosts are permitted' });
      return;
    }

    try {
      const castMod = (await import('castv2-client')) as unknown as {
        Client: new () => {
          connect: (opts: { host: string; port?: number } | string, cb: () => void) => void;
          launch: (
            app: unknown,
            cb: (
              err: Error | null,
              player: {
                load: (
                  media: Record<string, unknown>,
                  opts: { autoplay?: boolean; currentTime?: number },
                  cb: (loadErr: Error | null, status?: unknown) => void
                ) => void;
              }
            ) => void
          ) => void;
          on: (ev: string, cb: (err: Error) => void) => void;
          close: () => void;
        };
        DefaultMediaReceiver: unknown;
      };

      if (activeCastV2Client) {
        try {
          activeCastV2Client.close();
        } catch {
          // Ignore
        }
        activeCastV2Client = null;
      }

      const client = new castMod.Client();
      activeCastV2Client = client;

      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('Timed out connecting to Chromecast'));
        }, 8000);

        client.on('error', (err) => {
          clearTimeout(timeout);
          reject(err);
        });

        client.connect({ host: body.host!, port: body.port || 8009 }, () => {
          client.launch(castMod.DefaultMediaReceiver, (launchErr, player) => {
            if (launchErr) {
              clearTimeout(timeout);
              reject(launchErr);
              return;
            }
            const media: Record<string, unknown> = {
              contentId: body.contentUrl,
              contentType: body.contentType || 'audio/mpeg',
              streamType: body.streamType || 'BUFFERED',
              metadata: {
                type: 0,
                metadataType: 3,
                title: body.title || 'Verlune Audio',
                artist: body.artist || '',
                albumName: body.album || '',
                images: body.coverUrl ? [{ url: body.coverUrl }] : [],
              },
            };
            player.load(
              media,
              {
                autoplay: true,
                currentTime:
                  body.streamType === 'LIVE' ? 0 : Math.max(0, body.currentTime || 0),
              },
              (loadErr) => {
                clearTimeout(timeout);
                if (loadErr) reject(loadErr);
                else resolve();
              }
            );
          });
        });
      });

      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to cast to device',
      });
    }
  });

  app.post('/api/cast/stop', requireLanOrLoopback, (_req, res) => {
    if (activeCastV2Client) {
      try {
        activeCastV2Client.close();
      } catch {
        // Ignore
      }
      activeCastV2Client = null;
    }
    res.json({ ok: true });
  });

  app.post('/api/cast/volume', requireLanOrLoopback, express.json(), async (req, res) => {
    const body = (req.body || {}) as {
      host?: unknown;
      port?: unknown;
      volume?: unknown;
      muted?: unknown;
      originClientId?: unknown;
    };

    const host = typeof body.host === 'string' ? body.host.trim() : '';
    if (!host || !isAllowedLanAudioHost(host)) {
      res.status(400).json({ error: 'Only private LAN or .local Chromecast hosts are permitted' });
      return;
    }

    if (typeof body.volume !== 'number' || !Number.isFinite(body.volume)) {
      res.status(400).json({ error: 'volume must be a finite number between 0 and 1' });
      return;
    }

    const port =
      typeof body.port === 'number' && Number.isInteger(body.port) && body.port >= 1 && body.port <= 65535
        ? body.port
        : 8009;

    const result = await networkVolumeHub.setChromecastVolumeDirect({
      host,
      port,
      volume: Math.max(0, Math.min(1, body.volume)),
      muted: Boolean(body.muted),
      originClientId: typeof body.originClientId === 'string' ? body.originClientId : undefined,
    });

    if (!result.ok) {
      res.status(502).json({ error: result.error || 'Failed to update Chromecast volume', state: result.state });
      return;
    }
    res.json({ ok: true, state: result.state });
  });

  app.get('/api/companion-extension.zip', async (_req, res) => {
    try {
      const zipBuf = await buildCompanionExtensionZip(__dirname);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="verlune-audio-bridge.zip"'
      );
      res.setHeader('Cache-Control', 'no-store');
      res.send(zipBuf);
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to package companion Chrome extension',
      });
    }
  });

  app.use(
    '/api',
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      recordServerDiagnostic({
        severity: 'error',
        source: 'express-error-middleware',
        message: `Unhandled error in ${req.method} ${req.path}`,
        statusCode: 500,
        path: req.originalUrl,
        error: err,
      });
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal server error' });
      }
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    const aistudioAssetsSegment = `${path.sep}aistudio${path.sep}`;
    app.use(
      express.static(distDir, {
        etag: true,
        lastModified: true,
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith(`${path.sep}index.html`) ||
            filePath.endsWith(`${path.sep}sw.js`) ||
            filePath.endsWith(`${path.sep}boot-recovery.js`) ||
            filePath.endsWith(`${path.sep}release-manifest.json`)
          ) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (
            filePath.includes(`${path.sep}assets${path.sep}`) &&
            !filePath.includes(aistudioAssetsSegment)
          ) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      })
    );
    app.get('/{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    recordServerDiagnostic({
      severity: 'info',
      source: 'server-lifecycle',
      message: `Verlune server listening on port ${PORT} (${process.env.NODE_ENV || 'development'})`,
    });
    console.log(`Verlune server listening on http://${HOST}:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  recordServerDiagnostic({
    severity: 'error',
    source: 'process:unhandledRejection',
    message: reason instanceof Error ? reason.message : String(reason),
    error: reason,
  });
});

process.on('uncaughtExceptionMonitor', (err) => {
  recordServerDiagnostic({
    severity: 'fatal',
    source: 'process:uncaughtException',
    message: err.message || 'Uncaught server exception',
    error: err,
  });
});

void createAppServer();
