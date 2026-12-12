import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Readable } from 'node:stream';
import express from 'express';
import {
  assertSafeExternalStreamUrl,
  fetchRadioBrowserMirror,
  isAllowedAudioContentType,
} from './networkSafety.ts';
import {
  classifyRadioMetadataText,
  createIcyMetadataDemuxer,
  extractStreamTitleField,
  publishRadioMetadata,
} from './radioMetadata.ts';

const MAX_REDIRECTS = 8;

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
      response = await openNodeHttpStream(
        safeUrl,
        signal,
        'Verlune/1.0 (Spatial Audio Player)',
        tapIcyMetadata
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = (err as { code?: string })?.code || '';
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
      stream.destroy();
      const retry = await openNodeHttpStream(
        safeUrl,
        signal,
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        tapIcyMetadata
      );
      if (
        retry.statusCode >= 300 &&
        retry.statusCode < 400 &&
        typeof retry.headers.location === 'string'
      ) {
        retry.stream.destroy();
        currentUrl = new URL(retry.headers.location, safeUrl).toString();
        continue;
      }
      if (retry.statusCode < 200 || retry.statusCode >= 400) {
        retry.stream.destroy();
        throw new Error(`Upstream stream returned HTTP ${retry.statusCode}`);
      }
      const retryCt =
        typeof retry.headers['content-type'] === 'string' ? retry.headers['content-type'] : null;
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

export interface RadioProxyBundle {
  router: express.Router;
  getActiveStreamStats: () => { activeStreamRelays: number; maxStreamRelays: number };
}

export function createRadioProxyRouter(): RadioProxyBundle {
  const router = express.Router();

  const MAX_CONCURRENT_RADIO_STREAMS_PER_IP = Number(process.env.MAX_RADIO_STREAMS_PER_IP) || 12;
  const MAX_CONCURRENT_HLS_STREAMS_PER_IP = Number(process.env.MAX_HLS_STREAMS_PER_IP) || 16;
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

  // Multi-mirror Radio Browser search relay
  router.get('/radio-search', async (req, res) => {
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

  // Same-origin CORS-enabled audio stream relay
  router.get('/radio-stream', async (req, res) => {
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

    res.on('finish', cleanup);
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
        openedStream?.destroy();
      }
      cleanup();
    });

    try {
      const upstream = await fetchValidatedAudioStream(rawUrl, controller.signal, false, true);
      openedStream = upstream.stream;
      resetIdleTimer();

      res.status(200);
      res.setHeader('Content-Type', upstream.contentType);
      res.setHeader('Accept-Ranges', 'none');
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

  // Same-origin CORS-enabled HLS proxy
  router.get('/hls-proxy', async (req, res) => {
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

    res.on('finish', cleanup);
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
        openedStream?.destroy();
      }
      cleanup();
    });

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

  return {
    router,
    getActiveStreamStats: () => ({
      activeStreamRelays: totalActiveRelayStreams,
      maxStreamRelays: MAX_GLOBAL_ACTIVE_STREAMS,
    }),
  };
}
