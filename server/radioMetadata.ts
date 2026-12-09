import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Transform } from 'node:stream';
import type { Request, Response } from 'express';

export type RadioMetadataKind = 'track' | 'show' | 'station';

export interface ParsedRadioMetadata {
  kind: RadioMetadataKind;
  title?: string;
  artist?: string;
  showName?: string;
  presenter?: string;
  rawStreamTitle?: string;
  icyName?: string;
  icyGenre?: string;
  icyBitrate?: number;
  icyDescription?: string;
  source: 'icy-stream' | 'icy-probe' | 'hls-daterange' | 'hls-id3' | 'bbc-rms';
  updatedAt: string;
}

type ValidateUrlFn = (rawUrl: string) => Promise<URL>;

const MAX_CACHE_ENTRIES = 160;
const METADATA_TTL_MS = 90_000;
const MAX_REDIRECTS = 6;

const metadataCache = new Map<string, { payload: ParsedRadioMetadata; cachedAt: number }>();
const sseSubscribers = new Map<string, Set<Response>>();

function normalizeStreamKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    u.hash = '';
    return u.toString();
  } catch {
    return rawUrl.trim();
  }
}

function pruneCache(): void {
  const now = Date.now();
  for (const [k, v] of metadataCache.entries()) {
    if (now - v.cachedAt > METADATA_TTL_MS) {
      metadataCache.delete(k);
    }
  }
  while (metadataCache.size > MAX_CACHE_ENTRIES) {
    const oldest = metadataCache.keys().next().value;
    if (!oldest) break;
    metadataCache.delete(oldest);
  }
}

export function getCachedRadioMetadata(streamUrl: string): ParsedRadioMetadata | null {
  pruneCache();
  const entry = metadataCache.get(normalizeStreamKey(streamUrl));
  return entry ? entry.payload : null;
}

export function publishRadioMetadata(streamUrl: string, payload: ParsedRadioMetadata): void {
  const key = normalizeStreamKey(streamUrl);
  const existing = metadataCache.get(key)?.payload;

  // Avoid overwriting richer track/show info with a generic station-only stub unless stale
  if (
    existing &&
    payload.kind === 'station' &&
    existing.kind !== 'station' &&
    Date.now() - new Date(existing.updatedAt).getTime() < 45_000
  ) {
    return;
  }

  metadataCache.set(key, { payload, cachedAt: Date.now() });
  pruneCache();

  const subs = sseSubscribers.get(key);
  if (!subs || subs.size === 0) return;

  const eventData = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of subs) {
    try {
      res.write(eventData);
    } catch {
      subs.delete(res);
    }
  }
}

export function decodeIcyBuffer(buf: Buffer): string {
  // Trim trailing zero padding from ICY metadata block
  let end = buf.length;
  while (end > 0 && buf[end - 1] === 0) {
    end--;
  }
  const trimmed = buf.subarray(0, end);
  if (trimmed.length === 0) return '';

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(trimmed);
  } catch {
    return trimmed.toString('latin1');
  }
}

/**
 * Splits interleaved Shoutcast/Icecast metadata blocks cleanly out of the audio stream
 * so the browser <audio> decoder receives 100% pure audio frames while we extract StreamTitle.
 */
export function createIcyMetadataDemuxer(
  metaInterval: number,
  onMetaBlock: (decodedText: string) => void
): Transform {
  let mode: 'audio' | 'meta_len' | 'meta_body' = 'audio';
  let bytesRemaining = Math.max(1, metaInterval);
  let metaChunks: Buffer[] = [];

  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      let offset = 0;
      const audioOut: Buffer[] = [];

      while (offset < chunk.length) {
        if (mode === 'audio') {
          const take = Math.min(bytesRemaining, chunk.length - offset);
          if (take > 0) {
            audioOut.push(chunk.subarray(offset, offset + take));
            offset += take;
            bytesRemaining -= take;
          }
          if (bytesRemaining === 0) {
            mode = 'meta_len';
          }
        } else if (mode === 'meta_len') {
          const lengthByte = chunk[offset++];
          const metaSize = lengthByte * 16;
          if (metaSize === 0) {
            mode = 'audio';
            bytesRemaining = Math.max(1, metaInterval);
          } else {
            mode = 'meta_body';
            bytesRemaining = metaSize;
            metaChunks = [];
          }
        } else {
          const take = Math.min(bytesRemaining, chunk.length - offset);
          if (take > 0) {
            metaChunks.push(chunk.subarray(offset, offset + take));
            offset += take;
            bytesRemaining -= take;
          }
          if (bytesRemaining === 0) {
            const full = metaChunks.length === 1 ? metaChunks[0] : Buffer.concat(metaChunks);
            metaChunks = [];
            try {
              const text = decodeIcyBuffer(full);
              if (text) onMetaBlock(text);
            } catch {
              // Ignore malformed metadata frame
            }
            mode = 'audio';
            bytesRemaining = Math.max(1, metaInterval);
          }
        }
      }

      if (audioOut.length === 1) {
        this.push(audioOut[0]);
      } else if (audioOut.length > 1) {
        this.push(Buffer.concat(audioOut));
      }
      callback();
    },
  });
}

export function extractStreamTitleField(rawMeta: string): string {
  const match =
    rawMeta.match(/StreamTitle\s*=\s*'([^']*(?:''[^']*)*)'/i) ??
    rawMeta.match(/StreamTitle\s*=\s*"([^"]*)"/i) ??
    rawMeta.match(/StreamTitle\s*=\s*([^;]+)/i);
  if (match) {
    return (match[1] ?? '').replace(/''/g, "'").trim();
  }
  return rawMeta.trim();
}

const JINGLE_OR_AD_PATTERNS: RegExp[] = [
  /^https?:\/\//i,
  /\bwww\.[a-z0-9-]+\.[a-z]{2,}/i,
  /^(?:advert|advertisement|commercial(?:\s+break)?|ad\s*break|sponsor(?:ed)?|promo|jingle|id|station\s*id|sweeper|news|weather|traffic|sport(?:s)?\s+bulletin)$/i,
  /^unknown(?:\s+track|\s+artist)?$/i,
  /^(?:stream\s+title|default|live\s+stream|online\s+radio)$/i,
  /\b(?:text|call|whatsapp)\s+\d{4,}/i,
  /\b0800\s?\d+|\b0345\s?\d+/i,
];

function isStationSelfOrPromo(candidate: string, stationName?: string): boolean {
  const clean = candidate.trim();
  if (!clean || clean.length < 2) return true;
  if (JINGLE_OR_AD_PATTERNS.some((re) => re.test(clean))) return true;

  if (stationName) {
    const normCand = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
    const normStation = stationName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (normCand && normStation && (normCand === normStation || normCand.includes(`${normStation}uk`))) {
      return true;
    }
    if (/^listen live to /i.test(clean) || /^you(?:'re| are) listening to /i.test(clean)) {
      return true;
    }
  }
  return false;
}

export function classifyRadioMetadataText(
  rawText: string,
  options: {
    stationName?: string;
    source: ParsedRadioMetadata['source'];
    icyName?: string;
    icyGenre?: string;
    icyBitrate?: number;
    icyDescription?: string;
  }
): ParsedRadioMetadata {
  const updatedAt = new Date().toISOString();
  const baseInfo = {
    icyName: options.icyName,
    icyGenre: options.icyGenre,
    icyBitrate: options.icyBitrate,
    icyDescription: options.icyDescription,
    source: options.source,
    updatedAt,
  };

  const cleaned = (rawText || '')
    .replace(/[\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s*[-–—|]+\s*$/, '')
    .trim();

  if (!cleaned || isStationSelfOrPromo(cleaned, options.stationName)) {
    return {
      kind: 'station',
      rawStreamTitle: cleaned || undefined,
      ...baseInfo,
    };
  }

  // Handle "Title by Artist"
  const byMatch = cleaned.match(/^(.+?)\s+by\s+(.+)$/i);
  if (byMatch && !/^(?:hosted|presented)\s+by/i.test(byMatch[0])) {
    const title = byMatch[1].trim();
    const artist = byMatch[2].trim();
    if (title && artist && !isStationSelfOrPromo(artist, options.stationName)) {
      return {
        kind: 'track',
        title,
        artist,
        rawStreamTitle: cleaned,
        ...baseInfo,
      };
    }
  }

  // Handle "Artist - Title" / "Artist – Title" / "Artist — Title"
  const sepMatch = cleaned.match(/^(.+?)\s+(?:-|–|—|\|)\s+(.+)$/);
  if (sepMatch) {
    const left = sepMatch[1].trim();
    const right = sepMatch[2].trim();

    const looksLikeShow =
      /\b(?:breakfast|drive|morning|evening|afternoon|late|night|weekend|club|show|session|mix|radio|live|podcast|takeover)\b/i.test(
        left
      ) && /\b(?:with|feat\.?|hosted|presented)\b/i.test(`${left} ${right}`);

    if (looksLikeShow) {
      return {
        kind: 'show',
        showName: left,
        presenter: right.replace(/^(?:with|hosted by|presented by)\s+/i, '').trim(),
        rawStreamTitle: cleaned,
        ...baseInfo,
      };
    }

    if (
      left &&
      right &&
      !isStationSelfOrPromo(left, options.stationName) &&
      !isStationSelfOrPromo(right, options.stationName)
    ) {
      // Strip trailing station promo tag like " - Magic Radio"
      const rightSub = right.split(/\s+(?:-|–|—|\|)\s+/);
      const finalTitle =
        rightSub.length > 1 && isStationSelfOrPromo(rightSub[rightSub.length - 1], options.stationName)
          ? rightSub.slice(0, -1).join(' - ').trim()
          : right;

      return {
        kind: 'track',
        artist: left,
        title: finalTitle || right,
        rawStreamTitle: cleaned,
        ...baseInfo,
      };
    }
  }

  // Single-string show / presenter detection
  if (
    /\b(?:with|hosted by|presented by|breakfast|drivetime|drive time|show|session|countdown|chart)\b/i.test(
      cleaned
    )
  ) {
    const withMatch = cleaned.match(/^(.+?)\s+(?:with|hosted by|presented by)\s+(.+)$/i);
    if (withMatch) {
      return {
        kind: 'show',
        showName: withMatch[1].trim(),
        presenter: withMatch[2].trim(),
        rawStreamTitle: cleaned,
        ...baseInfo,
      };
    }
    return {
      kind: 'show',
      showName: cleaned,
      rawStreamTitle: cleaned,
      ...baseInfo,
    };
  }

  // Fallback: unsplit track/program title
  return {
    kind: 'show',
    showName: cleaned,
    rawStreamTitle: cleaned,
    ...baseInfo,
  };
}

function parsePlaylistRedirectOrHls(
  text: string,
  baseUrl: string
): { isHls: boolean; redirectUrl?: string } {
  const trimmed = text.trim();
  if (!trimmed) return { isHls: false };
  if (/#EXT-X-(?:VERSION|TARGETDURATION|MEDIA-SEQUENCE|STREAM-INF|DATERANGE)/i.test(trimmed)) {
    return { isHls: true };
  }
  const plsMatch = trimmed.match(/^File\d+\s*=\s*(https?:\/\/\S+)/im);
  if (plsMatch?.[1]) {
    try {
      return { isHls: false, redirectUrl: new URL(plsMatch[1].trim(), baseUrl).toString() };
    } catch {
      return { isHls: false };
    }
  }
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^https?:\/\//i.test(line)) {
      try {
        return { isHls: false, redirectUrl: new URL(line, baseUrl).toString() };
      } catch {
        continue;
      }
    }
  }
  return { isHls: false };
}

function parseHlsDateRangeMetadata(
  manifestText: string,
  stationName?: string
): ParsedRadioMetadata | null {
  const lines = manifestText.split(/\r?\n/);
  const dateRanges = lines.filter((l) => l.startsWith('#EXT-X-DATERANGE:'));
  for (let i = dateRanges.length - 1; i >= 0; i--) {
    const line = dateRanges[i];
    const attrs: Record<string, string> = {};
    for (const m of line.matchAll(/([A-Z0-9-]+)=(?:"([^"]*)"|([^,]*))/gi)) {
      attrs[m[1].toUpperCase()] = (m[2] ?? m[3] ?? '').trim();
    }
    const title = attrs['X-TITLE'] || attrs['TITLE'] || attrs['X-SONG-TITLE'] || '';
    const artist = attrs['X-ARTIST'] || attrs['ARTIST'] || attrs['X-SONG-ARTIST'] || '';
    const show = attrs['X-PROGRAM'] || attrs['X-SHOW'] || '';
    if (artist && title) {
      return {
        kind: 'track',
        artist,
        title,
        rawStreamTitle: `${artist} - ${title}`,
        source: 'hls-daterange',
        updatedAt: new Date().toISOString(),
      };
    }
    if (title) {
      return classifyRadioMetadataText(title, {
        stationName,
        source: 'hls-daterange',
      });
    }
    if (show) {
      return {
        kind: 'show',
        showName: show,
        rawStreamTitle: show,
        source: 'hls-daterange',
        updatedAt: new Date().toISOString(),
      };
    }
  }

  // Fallback: check #EXTINF comments in radio HLS manifests that carry "Artist - Title"
  const extInfs = lines.filter((l) => l.startsWith('#EXTINF:'));
  for (let i = extInfs.length - 1; i >= 0; i--) {
    const commaIdx = extInfs[i].indexOf(',');
    if (commaIdx === -1) continue;
    const desc = extInfs[i].slice(commaIdx + 1).trim();
    if (desc && !/^\d+(?:\.\d+)?$/.test(desc) && desc !== 'no desc') {
      const parsed = classifyRadioMetadataText(desc, {
        stationName,
        source: 'hls-daterange',
      });
      if (parsed.kind !== 'station') return parsed;
    }
  }

  return null;
}

function parseId3FramesFromSegment(buf: Buffer): { title?: string; artist?: string } | null {
  const id3Idx = buf.indexOf('ID3');
  if (id3Idx === -1 || id3Idx + 10 >= buf.length) return null;

  const majorVersion = buf[id3Idx + 3];
  if (majorVersion < 2 || majorVersion > 4) return null;

  const tagSize =
    ((buf[id3Idx + 6] & 0x7f) << 21) |
    ((buf[id3Idx + 7] & 0x7f) << 14) |
    ((buf[id3Idx + 8] & 0x7f) << 7) |
    (buf[id3Idx + 9] & 0x7f);

  const end = Math.min(buf.length, id3Idx + 10 + tagSize);
  let pos = id3Idx + 10;
  let title: string | undefined;
  let artist: string | undefined;

  const decodeTextFrame = (payload: Buffer): string => {
    if (payload.length === 0) return '';
    const enc = payload[0];
    const body = payload.subarray(1);
    if (enc === 0) return body.toString('latin1').replace(/\0/g, '').trim();
    if (enc === 1 || enc === 2) {
      return body.toString('utf16le').replace(/^\ufeff|\0/g, '').trim();
    }
    return body.toString('utf8').replace(/\0/g, '').trim();
  };

  while (pos + 10 <= end) {
    const frameId = buf.subarray(pos, pos + 4).toString('latin1');
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    const frameSize =
      majorVersion === 4
        ? ((buf[pos + 4] & 0x7f) << 21) |
          ((buf[pos + 5] & 0x7f) << 14) |
          ((buf[pos + 6] & 0x7f) << 7) |
          (buf[pos + 7] & 0x7f)
        : buf.readUInt32BE(pos + 4);

    if (frameSize <= 0 || pos + 10 + frameSize > end) break;
    const framePayload = buf.subarray(pos + 10, pos + 10 + frameSize);

    if (frameId === 'TIT2') {
      title = decodeTextFrame(framePayload) || title;
    } else if (frameId === 'TPE1') {
      artist = decodeTextFrame(framePayload) || artist;
    }

    pos += 10 + frameSize;
  }

  if (!title && !artist) return null;
  return { title, artist };
}

async function fetchTextSafe(
  targetUrl: URL,
  signal: AbortSignal,
  maxBytes = 256 * 1024
): Promise<{ status: number; contentType: string; headers: http.IncomingHttpHeaders; text: string }> {
  return new Promise((resolve, reject) => {
    const client = targetUrl.protocol === 'https:' ? https : http;
    const req = client.request(
      targetUrl,
      {
        method: 'GET',
        insecureHTTPParser: true,
        timeout: 4500,
        headers: {
          'User-Agent': 'Verlune/1.0 (Radio Metadata Probe)',
          Accept: '*/*',
          Connection: 'close',
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        let done = false;

        const finish = () => {
          if (done) return;
          done = true;
          resolve({
            status: res.statusCode ?? 200,
            contentType: String(res.headers['content-type'] || ''),
            headers: res.headers,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        };

        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total <= maxBytes) {
            chunks.push(chunk);
          } else {
            res.destroy();
            finish();
          }
        });
        res.on('end', finish);
        res.on('error', () => finish());
      }
    );

    const onAbort = () => {
      req.destroy();
      reject(new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    req.on('timeout', () => {
      req.destroy(new Error('Timeout'));
    });
    req.on('error', (err) => {
      signal.removeEventListener('abort', onAbort);
      reject(err);
    });
    req.end();
  });
}

async function probeHlsMetadata(
  initialUrl: string,
  validateUrl: ValidateUrlFn,
  signal: AbortSignal,
  stationName?: string
): Promise<ParsedRadioMetadata | null> {
  let currentUrl = initialUrl;

  for (let depth = 0; depth < 3; depth++) {
    const safeUrl = await validateUrl(currentUrl);
    const res = await fetchTextSafe(safeUrl, signal, 384 * 1024);
    if (res.status < 200 || res.status >= 400) return null;

    // Master playlist -> follow first media playlist variant
    if (/#EXT-X-STREAM-INF/i.test(res.text)) {
      const nextLine = res.text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l && !l.startsWith('#'));
      if (!nextLine) return null;
      currentUrl = new URL(nextLine, safeUrl).toString();
      continue;
    }

    const fromTags = parseHlsDateRangeMetadata(res.text, stationName);
    if (fromTags && fromTags.kind !== 'station') {
      return fromTags;
    }

    // Inspect last media segment header for inline ID3 timed metadata
    const segments = res.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    const latestSeg = segments[segments.length - 1];
    if (latestSeg) {
      try {
        const segUrl = await validateUrl(new URL(latestSeg, safeUrl).toString());
        const segBytes = await new Promise<Buffer>((resolve, reject) => {
          const client = segUrl.protocol === 'https:' ? https : http;
          const req = client.request(
            segUrl,
            {
              method: 'GET',
              timeout: 3000,
              headers: {
                'User-Agent': 'Verlune/1.0 (Radio Metadata Probe)',
                Range: 'bytes=0-16383',
                Connection: 'close',
              },
            },
            (segRes) => {
              const parts: Buffer[] = [];
              let len = 0;
              segRes.on('data', (c: Buffer) => {
                parts.push(c);
                len += c.length;
                if (len >= 16384) segRes.destroy();
              });
              segRes.on('end', () => resolve(Buffer.concat(parts)));
              segRes.on('close', () => resolve(Buffer.concat(parts)));
              segRes.on('error', () => resolve(Buffer.concat(parts)));
            }
          );
          req.on('error', reject);
          req.on('timeout', () => req.destroy(new Error('Timeout')));
          req.end();
        });

        const id3 = parseId3FramesFromSegment(segBytes);
        if (id3?.title && id3?.artist) {
          return {
            kind: 'track',
            title: id3.title,
            artist: id3.artist,
            rawStreamTitle: `${id3.artist} - ${id3.title}`,
            source: 'hls-id3',
            updatedAt: new Date().toISOString(),
          };
        }
        if (id3?.title) {
          return classifyRadioMetadataText(id3.title, {
            stationName,
            source: 'hls-id3',
          });
        }
      } catch {
        // Segment ID3 unavailable
      }
    }

    return fromTags;
  }

  return null;
}

async function probeIcyMetadata(
  initialUrl: string,
  validateUrl: ValidateUrlFn,
  signal: AbortSignal,
  stationName?: string
): Promise<ParsedRadioMetadata | null> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop < MAX_REDIRECTS; hop++) {
    const safeUrl = await validateUrl(currentUrl);
    const result = await new Promise<
      | { type: 'redirect'; location: string }
      | { type: 'playlist'; text: string; finalUrl: string }
      | { type: 'meta'; parsed: ParsedRadioMetadata }
      | { type: 'none' }
    >((resolve, reject) => {
      let settled = false;
      const finish = (val:
        | { type: 'redirect'; location: string }
        | { type: 'playlist'; text: string; finalUrl: string }
        | { type: 'meta'; parsed: ParsedRadioMetadata }
        | { type: 'none' }
      ) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };

      const client = safeUrl.protocol === 'https:' ? https : http;
      const req = client.request(
        safeUrl,
        {
          method: 'GET',
          insecureHTTPParser: true,
          timeout: 4500,
          headers: {
            'User-Agent': 'WinampMPEG/5.0 (Verlune/1.0)',
            Accept: 'audio/*,*/*;q=0.8',
            'Icy-MetaData': '1',
            Connection: 'close',
          },
        },
        (res) => {
          const status = res.statusCode ?? 200;
          if (status >= 300 && status < 400 && typeof res.headers.location === 'string') {
            res.destroy();
            finish({ type: 'redirect', location: new URL(res.headers.location, safeUrl).toString() });
            return;
          }
          if (status >= 400) {
            res.destroy();
            finish({ type: 'none' });
            return;
          }

          const ct = String(res.headers['content-type'] || '').toLowerCase();
          const icyName = typeof res.headers['icy-name'] === 'string' ? res.headers['icy-name'].trim() : undefined;
          const icyGenre = typeof res.headers['icy-genre'] === 'string' ? res.headers['icy-genre'].trim() : undefined;
          const icyDescription =
            typeof res.headers['icy-description'] === 'string'
              ? res.headers['icy-description'].trim()
              : undefined;
          const icyBrRaw = Number(res.headers['icy-br']);
          const icyBitrate = Number.isFinite(icyBrRaw) && icyBrRaw > 0 ? icyBrRaw : undefined;
          const metaint = Number(res.headers['icy-metaint']);

          if (
            ct.includes('mpegurl') ||
            ct.includes('scpls') ||
            ct.includes('pls+xml') ||
            /\.(?:m3u8|m3u|pls)(?:$|\?)/i.test(safeUrl.toString())
          ) {
            const chunks: Buffer[] = [];
            let size = 0;
            res.on('data', (c: Buffer) => {
              size += c.length;
              if (size <= 256 * 1024) chunks.push(c);
            });
            res.on('end', () => {
              finish({
                type: 'playlist',
                text: Buffer.concat(chunks).toString('utf8'),
                finalUrl: safeUrl.toString(),
              });
            });
            res.on('error', () => finish({ type: 'none' }));
            return;
          }

          if (!Number.isFinite(metaint) || metaint <= 0) {
            res.destroy();
            if (icyName || icyGenre || icyDescription) {
              finish({
                type: 'meta',
                parsed: {
                  kind: 'station',
                  icyName,
                  icyGenre,
                  icyBitrate,
                  icyDescription,
                  source: 'icy-probe',
                  updatedAt: new Date().toISOString(),
                },
              });
            } else {
              finish({ type: 'none' });
            }
            return;
          }

          const probeTimer = setTimeout(() => {
            res.destroy();
            finish({
              type: 'meta',
              parsed: {
                kind: 'station',
                icyName,
                icyGenre,
                icyBitrate,
                icyDescription,
                source: 'icy-probe',
                updatedAt: new Date().toISOString(),
              },
            });
          }, 3200);

          const demuxer = createIcyMetadataDemuxer(metaint, (rawMeta) => {
            const streamTitle = extractStreamTitleField(rawMeta);
            clearTimeout(probeTimer);
            res.destroy();
            demuxer.destroy();
            finish({
              type: 'meta',
              parsed: classifyRadioMetadataText(streamTitle, {
                stationName: stationName || icyName,
                source: 'icy-probe',
                icyName,
                icyGenre,
                icyBitrate,
                icyDescription,
              }),
            });
          });

          // Drain audio output so transform continues until first metadata block arrives
          demuxer.on('data', () => undefined);
          res.pipe(demuxer);
          res.on('error', () => {
            clearTimeout(probeTimer);
            finish({ type: 'none' });
          });
          res.on('end', () => {
            clearTimeout(probeTimer);
            finish({ type: 'none' });
          });
        }
      );

      const onAbort = () => {
        req.destroy();
        finish({ type: 'none' });
      };
      signal.addEventListener('abort', onAbort, { once: true });

      req.on('timeout', () => {
        req.destroy();
        finish({ type: 'none' });
      });

      req.on('error', (err) => {
        signal.removeEventListener('abort', onAbort);
        const code = (err as { code?: string })?.code || '';
        if (safeUrl.protocol === 'http:' && code === 'HPE_INVALID_CONSTANT') {
          // Shoutcast v1 raw socket ICY probe
          const port = Number(safeUrl.port) || 80;
          const sock = net.connect({ host: safeUrl.hostname, port });
          let headBuf = Buffer.alloc(0);
          let headersDone = false;
          let demuxer: Transform | null = null;

          const closeSock = () => {
            sock.destroy();
            demuxer?.destroy();
          };
          sock.setTimeout(3200, () => {
            closeSock();
            finish({ type: 'none' });
          });
          sock.on('error', () => {
            closeSock();
            finish({ type: 'none' });
          });
          sock.on('connect', () => {
            const pathQ = `${safeUrl.pathname || '/'}${safeUrl.search || ''}`;
            const hostH = safeUrl.port ? `${safeUrl.hostname}:${safeUrl.port}` : safeUrl.hostname;
            sock.write(
              `GET ${pathQ} HTTP/1.0\r\nHost: ${hostH}\r\nUser-Agent: WinampMPEG/5.0\r\nAccept: */*\r\nIcy-MetaData: 1\r\nConnection: close\r\n\r\n`
            );
          });
          sock.on('data', (c: Buffer) => {
            if (headersDone) {
              demuxer?.write(c);
              return;
            }
            headBuf = Buffer.concat([headBuf, c]);
            const idx = headBuf.indexOf('\r\n\r\n');
            if (idx === -1) return;
            headersDone = true;
            const rawHead = headBuf.subarray(0, idx).toString('latin1');
            const rest = headBuf.subarray(idx + 4);
            const miMatch = rawHead.match(/^icy-metaint:\s*(\d+)/im);
            const nameMatch = rawHead.match(/^icy-name:\s*([^\r\n]+)/im);
            const genreMatch = rawHead.match(/^icy-genre:\s*([^\r\n]+)/im);
            const icyName = nameMatch?.[1]?.trim();
            const icyGenre = genreMatch?.[1]?.trim();
            const mi = miMatch ? Number(miMatch[1]) : 0;
            if (!mi || mi <= 0) {
              closeSock();
              finish({ type: 'none' });
              return;
            }
            demuxer = createIcyMetadataDemuxer(mi, (rawMeta) => {
              const streamTitle = extractStreamTitleField(rawMeta);
              closeSock();
              finish({
                type: 'meta',
                parsed: classifyRadioMetadataText(streamTitle, {
                  stationName: stationName || icyName,
                  source: 'icy-probe',
                  icyName,
                  icyGenre,
                }),
              });
            });
            demuxer.on('data', () => undefined);
            if (rest.length > 0) demuxer.write(rest);
          });
          return;
        }
        reject(err);
      });

      req.end();
    });

    if (result.type === 'redirect') {
      currentUrl = result.location;
      continue;
    }
    if (result.type === 'playlist') {
      const parsed = parsePlaylistRedirectOrHls(result.text, result.finalUrl);
      if (parsed.isHls) {
        return probeHlsMetadata(result.finalUrl, validateUrl, signal, stationName);
      }
      if (parsed.redirectUrl) {
        currentUrl = parsed.redirectUrl;
        continue;
      }
      return null;
    }
    if (result.type === 'meta') {
      return result.parsed;
    }
    return null;
  }

  return null;
}

async function fetchBbcRmsMetadata(
  serviceId: string,
  signal: AbortSignal
): Promise<ParsedRadioMetadata | null> {
  if (!/^[a-z0-9_]{2,64}$/i.test(serviceId)) return null;
  try {
    const res = await fetch(
      `https://rms.api.bbc.co.uk/v2/services/${encodeURIComponent(serviceId)}/segments/latest`,
      { signal, headers: { Accept: 'application/json' } }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: Array<{
        titles?: { primary?: string; secondary?: string };
      }>;
    };
    const item = json.data?.[0];
    if (!item?.titles?.primary) return null;
    return {
      kind: 'track',
      artist: item.titles.primary.trim(),
      title: (item.titles.secondary || 'On Air').trim(),
      rawStreamTitle: `${item.titles.primary.trim()} - ${(item.titles.secondary || 'On Air').trim()}`,
      source: 'bbc-rms',
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function resolveRadioMetadata(options: {
  streamUrl?: string;
  stationName?: string;
  bbcServiceId?: string;
  forceProbe?: boolean;
  validateUrl: ValidateUrlFn;
  signal: AbortSignal;
}): Promise<ParsedRadioMetadata | null> {
  const { streamUrl, stationName, bbcServiceId, forceProbe, validateUrl, signal } = options;

  if (bbcServiceId) {
    const bbc = await fetchBbcRmsMetadata(bbcServiceId, signal);
    if (bbc) {
      if (streamUrl) publishRadioMetadata(streamUrl, bbc);
      return bbc;
    }
  }

  if (!streamUrl) return null;

  if (!forceProbe) {
    const cached = getCachedRadioMetadata(streamUrl);
    if (cached && Date.now() - new Date(cached.updatedAt).getTime() < 20_000) {
      return cached;
    }
  }

  try {
    const isHls = streamUrl.split('?')[0].toLowerCase().endsWith('.m3u8');
    const parsed = isHls
      ? await probeHlsMetadata(streamUrl, validateUrl, signal, stationName)
      : await probeIcyMetadata(streamUrl, validateUrl, signal, stationName);

    if (parsed) {
      publishRadioMetadata(streamUrl, parsed);
      return parsed;
    }
  } catch {
    // Return cached fallback if available
  }

  return getCachedRadioMetadata(streamUrl);
}

export function registerRadioMetadataRoutes(
  app: { get: (path: string, handler: (req: Request, res: Response) => void | Promise<void>) => void },
  validateUrl: ValidateUrlFn
): void {
  // On-demand single probe for current live radio metadata (ICY + HLS + BBC RMS)
  app.get('/api/radio-metadata', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const stationName = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 160) : '';
    const bbcServiceId =
      typeof req.query.bbcServiceId === 'string' ? req.query.bbcServiceId.trim().slice(0, 64) : '';
    const forceProbe = req.query.force === '1' || req.query.force === 'true';

    if (!rawUrl && !bbcServiceId) {
      res.status(400).json({ error: 'Missing stream url or bbcServiceId' });
      return;
    }

    if (rawUrl) {
      try {
        await validateUrl(rawUrl);
      } catch {
        res.status(400).json({ error: 'Invalid or restricted stream URL' });
        return;
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    req.on('close', () => {
      clearTimeout(timer);
      controller.abort();
    });

    try {
      const result = await resolveRadioMetadata({
        streamUrl: rawUrl || undefined,
        stationName: stationName || undefined,
        bbcServiceId: bbcServiceId || undefined,
        forceProbe,
        validateUrl,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!result) {
        res.status(200).json({
          kind: 'station',
          source: 'icy-probe',
          updatedAt: new Date().toISOString(),
        } satisfies ParsedRadioMetadata);
        return;
      }
      res.status(200).json(result);
    } catch {
      clearTimeout(timer);
      res.status(400).json({ error: 'Invalid or restricted stream URL' });
    }
  });

  // Real-time SSE stream for radio station metadata (receives instant ICY stream pushes + periodic probes)
  app.get('/api/radio-metadata/stream', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const stationName = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 160) : '';
    const bbcServiceId =
      typeof req.query.bbcServiceId === 'string' ? req.query.bbcServiceId.trim().slice(0, 64) : '';

    if (!rawUrl && !bbcServiceId) {
      res.status(400).json({ error: 'Missing stream url or bbcServiceId' });
      return;
    }

    if (rawUrl) {
      try {
        await validateUrl(rawUrl);
      } catch {
        res.status(400).json({ error: 'Invalid or restricted stream URL' });
        return;
      }
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const key = rawUrl ? normalizeStreamKey(rawUrl) : `bbc:${bbcServiceId}`;
    let subs = sseSubscribers.get(key);
    if (!subs) {
      subs = new Set<Response>();
      sseSubscribers.set(key, subs);
    }
    subs.add(res);

    const controller = new AbortController();
    const runProbe = async (forceProbe: boolean) => {
      if (controller.signal.aborted) return;
      try {
        const meta = await resolveRadioMetadata({
          streamUrl: rawUrl || undefined,
          stationName: stationName || undefined,
          bbcServiceId: bbcServiceId || undefined,
          forceProbe,
          validateUrl,
          signal: controller.signal,
        });
        if (meta && !controller.signal.aborted) {
          res.write(`data: ${JSON.stringify(meta)}\n\n`);
        }
      } catch {
        // Ignore transient probe failures
      }
    };

    const cached = rawUrl ? getCachedRadioMetadata(rawUrl) : null;
    if (cached) {
      res.write(`data: ${JSON.stringify(cached)}\n\n`);
    }
    void runProbe(true);

    const pollInterval = setInterval(() => {
      void runProbe(true);
    }, 25_000);

    const heartbeat = setInterval(() => {
      if (!controller.signal.aborted) {
        res.write(': keepalive\n\n');
      }
    }, 15_000);

    req.on('close', () => {
      controller.abort();
      clearInterval(pollInterval);
      clearInterval(heartbeat);
      const setForUrl = sseSubscribers.get(key);
      setForUrl?.delete(res);
      if (setForUrl && setForUrl.size === 0) {
        sseSubscribers.delete(key);
      }
    });
  });
}
