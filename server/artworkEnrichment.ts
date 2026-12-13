import express from 'express';
import { assertSafeExternalStreamUrl, fetchRadioBrowserMirror } from './networkSafety.ts';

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

export function createArtworkEnrichmentRouter(): express.Router {
  const router = express.Router();

  const stationLogoCache = new Map<string, StationLogoCacheEntry>();
  let stationLogoCacheBytes = 0;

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

    if (buf.byteLength >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return 'image/png';
    }
    if (buf.byteLength >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }
    if (
      buf.byteLength >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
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

  router.get('/station-logo', async (req, res) => {
    const rawFavicon =
      typeof req.query.favicon === 'string' ? req.query.favicon.trim().slice(0, 1024) : '';
    const rawHomepage =
      typeof req.query.homepage === 'string' ? req.query.homepage.trim().slice(0, 1024) : '';
    const rawName = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 120) : '';
    const rawCc =
      typeof req.query.cc === 'string' ? req.query.cc.trim().toUpperCase().slice(0, 4) : '';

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
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; style-src 'unsafe-inline'; sandbox"
        );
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

  router.get('/highres-artwork', async (req, res) => {
    const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    const rawAlbum = typeof req.query.album === 'string' ? req.query.album.trim() : '';
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim() : '';

    const cleanQueryText = (input: string) =>
      input
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(
          /\((?:[^)]*(?:remaster|deluxe|edition|flac|mp3|disc|cd\s*\d+|limited|anniversary|bonus|version)[^)]*)\)/gi,
          ' '
        )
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
      if (artist || album) {
        const albumTerm = [artist, album].filter(Boolean).join(' ');
        const itAlbumRes = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(albumTerm)}&entity=album&limit=4`,
          { signal: controller.signal, headers: { Accept: 'application/json' } }
        ).catch(() => null);

        if (itAlbumRes?.ok) {
          const itAlbumJson = (await itAlbumRes.json()) as {
            results?: Array<{ artworkUrl100?: string }>;
          };
          const best = itAlbumJson.results?.find((r) => r.artworkUrl100);
          if (best?.artworkUrl100) {
            clearTimeout(timeout);
            res.status(200).json({
              coverUrl: best.artworkUrl100.replace(/100x100bb/i, '1000x1000bb'),
              resolution: '1000x1000',
              width: 1000,
              height: 1000,
              source: 'Apple Music / iTunes High-Res Catalog',
            });
            return;
          }
        }
      }

      if (artist || album) {
        const dzQuery = [artist, album || title].filter(Boolean).join(' ');
        const dzRes = await fetch(
          `https://api.deezer.com/search/album?q=${encodeURIComponent(dzQuery)}&limit=3`,
          { signal: controller.signal, headers: { Accept: 'application/json' } }
        ).catch(() => null);

        if (dzRes?.ok) {
          const dzJson = (await dzRes.json()) as {
            data?: Array<{ cover_xl?: string; cover_big?: string }>;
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

  router.get('/track-features', async (req, res) => {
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

      const inferGenreDefaults = (genreRaw: string) => {
        const g = genreRaw.toLowerCase();
        if (/classical|opera|chamber|orchestra|piano|instrumental|new age|ambient|sleep/.test(g)) {
          return {
            tempo: 72,
            energy: 0.24,
            danceability: 0.22,
            acousticness: 0.88,
            instrumentalness: 0.85,
            speechiness: 0.04,
            valence: 0.38,
            dynamicRangeDb: 14,
          };
        }
        if (/jazz|blues|bossa|lounge|soul/.test(g)) {
          return {
            tempo: 92,
            energy: 0.38,
            danceability: 0.48,
            acousticness: 0.68,
            instrumentalness: 0.42,
            speechiness: 0.06,
            valence: 0.48,
            dynamicRangeDb: 11.5,
          };
        }
        if (/folk|singer|songwriter|acoustic|country/.test(g)) {
          return {
            tempo: 96,
            energy: 0.44,
            danceability: 0.48,
            acousticness: 0.72,
            instrumentalness: 0.12,
            speechiness: 0.05,
            valence: 0.5,
            dynamicRangeDb: 10,
          };
        }
        if (/spoken|podcast|audiobook|comedy|talk|news/.test(g)) {
          return {
            tempo: 96,
            energy: 0.32,
            danceability: 0.2,
            acousticness: 0.7,
            instrumentalness: 0.02,
            speechiness: 0.82,
            valence: 0.45,
            dynamicRangeDb: 11,
          };
        }
        if (/metal|hard rock|punk|grunge/.test(g)) {
          return {
            tempo: 134,
            energy: 0.88,
            danceability: 0.52,
            acousticness: 0.06,
            instrumentalness: 0.2,
            speechiness: 0.08,
            valence: 0.42,
            dynamicRangeDb: 6,
          };
        }
        if (/electronic|dance|house|techno|trance|edm|dubstep|drum & bass/.test(g)) {
          return {
            tempo: 126,
            energy: 0.82,
            danceability: 0.78,
            acousticness: 0.08,
            instrumentalness: 0.38,
            speechiness: 0.06,
            valence: 0.6,
            dynamicRangeDb: 6.5,
          };
        }
        if (/hip-hop|rap|r&b/.test(g)) {
          return {
            tempo: 98,
            energy: 0.68,
            danceability: 0.78,
            acousticness: 0.16,
            instrumentalness: 0.08,
            speechiness: 0.24,
            valence: 0.54,
            dynamicRangeDb: 7,
          };
        }
        if (/rock|alternative|indie/.test(g)) {
          return {
            tempo: 120,
            energy: 0.74,
            danceability: 0.56,
            acousticness: 0.18,
            instrumentalness: 0.18,
            speechiness: 0.06,
            valence: 0.52,
            dynamicRangeDb: 7.5,
          };
        }
        return {
          tempo: 112,
          energy: 0.66,
          danceability: 0.66,
          acousticness: 0.22,
          instrumentalness: 0.12,
          speechiness: 0.06,
          valence: 0.55,
          dynamicRangeDb: 7.5,
        };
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
          const loudnessEnergy = clampUnit((loudnessDb + 25) / 17, genreDefaults.energy);
          const energy = clampUnit(
            genreDefaults.energy * 0.55 + loudnessEnergy * 0.45,
            genreDefaults.energy
          );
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

  router.get('/track-preview', async (req, res) => {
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

  return router;
}
