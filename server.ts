import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const MAX_REDIRECTS = 4;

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
  if (!contentType) return true; // Some Icecast relays omit Content-Type
  const lower = contentType.toLowerCase().split(';')[0].trim();
  if (
    lower.startsWith('text/html') ||
    lower.startsWith('application/json') ||
    lower.startsWith('application/javascript') ||
    lower.startsWith('text/javascript') ||
    lower.startsWith('application/xml') ||
    lower.startsWith('text/xml')
  ) {
    return false;
  }
  return (
    lower.startsWith('audio/') ||
    lower === 'application/ogg' ||
    lower === 'application/octet-stream' ||
    lower === 'application/vnd.apple.mpegurl' ||
    lower === 'application/x-mpegurl' ||
    lower === 'video/mp2t'
  );
}

async function fetchValidatedAudioStream(
  initialUrl: string,
  signal: AbortSignal
): Promise<Response> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safeUrl = await assertSafeExternalStreamUrl(currentUrl);
    const upstream = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent': 'Lyssnup/1.0',
        Accept: 'audio/*,*/*;q=0.8',
      },
    });

    if (
      upstream.status >= 300 &&
      upstream.status < 400 &&
      upstream.headers.has('location')
    ) {
      const location = upstream.headers.get('location') || '';
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    if (!upstream.ok || !upstream.body) {
      throw new Error(`Upstream stream returned HTTP ${upstream.status}`);
    }

    const contentType = upstream.headers.get('content-type');
    if (!isAllowedAudioContentType(contentType)) {
      throw new Error('Upstream response is not an audio stream');
    }

    return upstream;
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
  app.disable('x-powered-by');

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

  // Same-origin CORS-enabled audio stream relay so Web Audio AnalyserNode
  // can synchronize the EQ and oscilloscope directly with live radio audio.
  app.get('/api/radio-stream', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing stream url parameter' });
      return;
    }

    const controller = new AbortController();
    req.on('close', () => {
      controller.abort();
    });

    try {
      const upstream = await fetchValidatedAudioStream(rawUrl, controller.signal);
      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';

      res.status(200);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'no-store');

      const nodeStream = Readable.fromWeb(
        upstream.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>
      );

      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).end();
        } else {
          res.end();
        }
      });

      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent && !controller.signal.aborted) {
        res.status(502).json({ error: 'Unable to relay live audio stream' });
      }
    }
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
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Lyssnup server listening on http://${HOST}:${PORT}`);
  });
}

void createAppServer();
