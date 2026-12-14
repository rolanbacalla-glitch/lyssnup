import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import express from 'express';
import { assertSafeExternalStreamUrl, isPrivateOrBlockedIp } from './networkSafety.ts';

export interface ParsedPodcastEpisode {
  id: string;
  title: string;
  description: string;
  audioUrl: string;
  audioType: string;
  durationSeconds: number;
  pubDate: string;
  imageUrl: string;
  episodeNumber?: number;
  seasonNumber?: number;
}

export interface ParsedPodcastFeed {
  title: string;
  author: string;
  description: string;
  imageUrl: string;
  feedUrl: string;
  episodes: ParsedPodcastEpisode[];
}

export interface ParsedAudiobookChapter {
  id: string;
  index: number;
  title: string;
  startTime: number;
  endTime: number;
  durationSeconds: number;
  audioUrl?: string;
}

const MAX_RSS_BYTES = 4 * 1024 * 1024;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9._-]{1,128}$/;

interface AbsSessionRecord {
  serverUrl: string;
  token: string;
  createdAt: number;
  expiresAt: number;
}

const ABS_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const absSessions = new Map<string, AbsSessionRecord>();

function pruneAbsSessions(): void {
  const now = Date.now();
  for (const [id, rec] of absSessions.entries()) {
    if (rec.expiresAt <= now) {
      absSessions.delete(id);
    }
  }
}

export function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    });
}

export function stripHtmlToPlainText(input: string): string {
  const decoded = decodeXmlEntities(input);
  return decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseItunesDurationSeconds(raw: string | undefined | null): number {
  if (!raw) return 0;
  const cleaned = raw.trim();
  if (!cleaned) return 0;
  if (/^\d+(\.\d+)?$/.test(cleaned)) {
    const secs = Math.round(Number.parseFloat(cleaned));
    return Number.isFinite(secs) && secs >= 0 ? secs : 0;
  }
  const parts = cleaned.split(':').map((p) => Number.parseFloat(p.trim()));
  if (parts.some((p) => !Number.isFinite(p) || p < 0)) return 0;
  if (parts.length === 3) {
    return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  if (parts.length === 2) {
    return Math.round(parts[0] * 60 + parts[1]);
  }
  return 0;
}

function sanitizeHttpUrl(raw: string | undefined | null): string {
  if (!raw) return '';
  try {
    const trimmed = decodeXmlEntities(raw).trim();
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (parsed.username || parsed.password) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function extractFirstTagText(xml: string, tagNames: string[]): string {
  for (const tag of tagNames) {
    const escaped = tag.replace(':', '\\:');
    const match = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i').exec(xml);
    if (match?.[1]) {
      return decodeXmlEntities(match[1]).trim();
    }
  }
  return '';
}

function extractTagAttr(xml: string, tagName: string, attrName: string): string {
  const escapedTag = tagName.replace(':', '\\:');
  const tagRegex = new RegExp(`<${escapedTag}\\s+([^>]*?)\\/?>`, 'i');
  const tagMatch = tagRegex.exec(xml);
  if (!tagMatch?.[1]) return '';
  const attrs = tagMatch[1];
  const attrRegex = new RegExp(`${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const attrMatch = attrRegex.exec(attrs);
  return decodeXmlEntities(attrMatch?.[1] ?? attrMatch?.[2] ?? '').trim();
}

export function parsePodcastRssXml(xml: string, feedUrl: string): ParsedPodcastFeed {
  const itemMatches = Array.from(xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi));
  const firstItemIdx = xml.search(/<item\b/i);
  const channelHeader = firstItemIdx >= 0 ? xml.slice(0, firstItemIdx) : xml;

  const channelTitle = stripHtmlToPlainText(extractFirstTagText(channelHeader, ['title'])) || 'Podcast';
  const channelAuthor =
    stripHtmlToPlainText(
      extractFirstTagText(channelHeader, ['itunes:author', 'author', 'dc:creator'])
    ) || channelTitle;
  const channelDesc = stripHtmlToPlainText(
    extractFirstTagText(channelHeader, ['itunes:summary', 'description'])
  ).slice(0, 600);

  const itunesImg = sanitizeHttpUrl(extractTagAttr(channelHeader, 'itunes:image', 'href'));
  const rssImageBlock = /<image\b[^>]*>([\s\S]*?)<\/image>/i.exec(channelHeader)?.[1] ?? '';
  const rssImageUrl = sanitizeHttpUrl(extractFirstTagText(rssImageBlock, ['url']));
  const channelImage = itunesImg || rssImageUrl;

  const episodes: ParsedPodcastEpisode[] = [];
  for (let i = 0; i < itemMatches.length && episodes.length < 120; i += 1) {
    const itemXml = itemMatches[i][1];
    const enclosureUrl = sanitizeHttpUrl(extractTagAttr(itemXml, 'enclosure', 'url'));
    const mediaContentUrl = !enclosureUrl
      ? sanitizeHttpUrl(extractTagAttr(itemXml, 'media:content', 'url'))
      : '';
    const audioUrl = enclosureUrl || mediaContentUrl;
    if (!audioUrl) continue;

    const audioType =
      extractTagAttr(itemXml, 'enclosure', 'type') ||
      extractTagAttr(itemXml, 'media:content', 'type') ||
      'audio/mpeg';

    const title =
      stripHtmlToPlainText(extractFirstTagText(itemXml, ['itunes:title', 'title'])) ||
      `Episode ${i + 1}`;
    const rawGuid = extractFirstTagText(itemXml, ['guid']);
    const epId = rawGuid
      ? crypto.createHash('sha1').update(`${feedUrl}|${rawGuid}`).digest('hex').slice(0, 16)
      : crypto.createHash('sha1').update(`${feedUrl}|${audioUrl}`).digest('hex').slice(0, 16);

    const description = stripHtmlToPlainText(
      extractFirstTagText(itemXml, ['itunes:summary', 'description', 'content:encoded'])
    ).slice(0, 420);
    const pubDate = extractFirstTagText(itemXml, ['pubDate']);
    const durationSeconds = parseItunesDurationSeconds(
      extractFirstTagText(itemXml, ['itunes:duration'])
    );
    const epImage =
      sanitizeHttpUrl(extractTagAttr(itemXml, 'itunes:image', 'href')) || channelImage;

    const epNumRaw = extractFirstTagText(itemXml, ['itunes:episode']);
    const seasonNumRaw = extractFirstTagText(itemXml, ['itunes:season']);
    const episodeNumber = /^\d+$/.test(epNumRaw) ? Number.parseInt(epNumRaw, 10) : undefined;
    const seasonNumber = /^\d+$/.test(seasonNumRaw) ? Number.parseInt(seasonNumRaw, 10) : undefined;

    episodes.push({
      id: `pod-ep-${epId}`,
      title,
      description,
      audioUrl,
      audioType,
      durationSeconds,
      pubDate,
      imageUrl: epImage,
      episodeNumber,
      seasonNumber,
    });
  }

  return {
    title: channelTitle,
    author: channelAuthor,
    description: channelDesc,
    imageUrl: channelImage,
    feedUrl,
    episodes,
  };
}

async function fetchSafeTextWithRedirects(rawUrl: string, maxBytes: number): Promise<string> {
  let currentUrl = (await assertSafeExternalStreamUrl(rawUrl)).toString();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    for (let hop = 0; hop < 4; hop += 1) {
      const res = await fetch(currentUrl, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Verlune/1.2 (Podcast & Audiobook Player)',
          Accept: 'application/rss+xml, application/xml, text/xml, application/json, */*',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error('Redirect without location header');
        const nextUrl = new URL(loc, currentUrl).toString();
        currentUrl = (await assertSafeExternalStreamUrl(nextUrl)).toString();
        continue;
      }

      if (!res.ok) {
        throw new Error(`Upstream returned HTTP ${res.status}`);
      }

      const contentLength = Number.parseInt(res.headers.get('content-length') || '0', 10);
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        throw new Error('Feed exceeds maximum supported size');
      }

      const reader = res.body?.getReader();
      if (!reader) {
        return await res.text();
      }
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel();
            throw new Error('Feed exceeds maximum supported size');
          }
          chunks.push(value);
        }
      }
      const combined = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      return combined.toString('utf8');
    }
    throw new Error('Too many redirects while loading feed');
  } finally {
    clearTimeout(timeout);
  }
}

function isLinkLocalOrCloudMetadata(ipOrHost: string): boolean {
  const lower = ipOrHost.toLowerCase().replace(/^::ffff:/i, '');
  if (
    lower === 'metadata.google.internal' ||
    lower === 'metadata' ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (net.isIP(lower) === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 169 && parts[1] === 254) return true; // Cloud metadata & link-local
    if (parts[0] === 0) return true;
  }
  if (net.isIP(lower) === 6) {
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true;
    }
  }
  return false;
}

/**
 * Validates a user-provided Audiobookshelf server URL.
 * Always blocks cloud metadata / link-local addresses and embedded URL credentials.
 * Allows private/LAN Audiobookshelf hosts only when the caller itself is on LAN/loopback;
 * otherwise enforces public-only hosts via assertSafeExternalStreamUrl.
 */
async function assertSafeAudiobookshelfServer(
  rawServer: string,
  req: express.Request
): Promise<string> {
  const trimmed = rawServer.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed.length > 512) {
    throw new Error('Enter a valid Audiobookshelf server URL (e.g. https://abs.example.com).');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid Audiobookshelf server URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Audiobookshelf server URL must start with https:// or http://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Do not embed credentials in the Audiobookshelf server URL.');
  }
  if (isLinkLocalOrCloudMetadata(parsed.hostname)) {
    throw new Error('Restricted Audiobookshelf server host.');
  }

  const remoteIp = (req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/i, '');
  const callerIsLocal = Boolean(remoteIp && isPrivateOrBlockedIp(remoteIp));

  if (!callerIsLocal) {
    await assertSafeExternalStreamUrl(parsed.origin);
    return parsed.origin;
  }

  // Even for local callers, verify DNS resolution doesn't target link-local cloud metadata IPs
  if (net.isIP(parsed.hostname) === 0 && parsed.hostname.toLowerCase() !== 'localhost') {
    const records = await dns.lookup(parsed.hostname, { all: true });
    for (const rec of records) {
      if (isLinkLocalOrCloudMetadata(rec.address)) {
        throw new Error('Audiobookshelf host resolved to a restricted metadata address.');
      }
    }
  }

  return parsed.origin;
}

function getAbsSession(req: express.Request): AbsSessionRecord | null {
  pruneAbsSessions();
  const headerId =
    typeof req.headers['x-abs-session'] === 'string' ? req.headers['x-abs-session'].trim() : '';
  const queryId = typeof req.query.session === 'string' ? req.query.session.trim() : '';
  const sessionId = headerId || queryId;
  if (!sessionId || !/^[a-f0-9]{48,64}$/i.test(sessionId)) {
    return null;
  }
  return absSessions.get(sessionId) ?? null;
}

export function createSpokenWordRouter(): express.Router {
  const router = express.Router();

  // 1. Podcast Discovery Search (Apple iTunes Search API — public HTTPS, zero API key needed)
  router.get('/podcasts/search', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 160) : '';
    const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 20;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(30, limitRaw)) : 20;
    const searchTerm = rawQuery || 'music design technology science history';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const url = new URL('https://itunes.apple.com/search');
      url.searchParams.set('media', 'podcast');
      url.searchParams.set('entity', 'podcast');
      url.searchParams.set('term', searchTerm);
      url.searchParams.set('limit', String(limit));

      const upstream = await fetch(url.toString(), {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Verlune/1.2 (Podcast Player)',
          Accept: 'application/json',
        },
      });
      if (!upstream.ok) {
        res.status(502).json({ error: `Podcast search returned HTTP ${upstream.status}` });
        return;
      }

      const data = (await upstream.json()) as {
        results?: Array<{
          collectionId?: number;
          collectionName?: string;
          artistName?: string;
          feedUrl?: string;
          artworkUrl600?: string;
          artworkUrl100?: string;
          primaryGenreName?: string;
          genres?: string[];
          trackCount?: number;
        }>;
      };

      const podcasts = (data.results ?? [])
        .filter((item) => typeof item.feedUrl === 'string' && item.feedUrl.startsWith('http'))
        .map((item) => ({
          id: `pod-${item.collectionId ?? crypto.randomBytes(6).toString('hex')}`,
          title: (item.collectionName || 'Untitled Podcast').trim(),
          author: (item.artistName || 'Unknown Creator').trim(),
          feedUrl: sanitizeHttpUrl(item.feedUrl),
          artworkUrl: sanitizeHttpUrl(item.artworkUrl600 || item.artworkUrl100),
          genre: (item.primaryGenreName || item.genres?.[0] || 'Podcast').trim(),
          episodeCount: typeof item.trackCount === 'number' ? item.trackCount : 0,
        }))
        .filter((item) => Boolean(item.feedUrl));

      res.setHeader('Cache-Control', 'public, max-age=180');
      res.status(200).json({ podcasts });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to search podcasts right now.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // 2. Podcast RSS Feed Parser (SSRF-hardened + HTML-sanitized)
  router.get('/podcasts/feed', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing podcast feed URL' });
      return;
    }

    try {
      const xml = await fetchSafeTextWithRedirects(rawUrl, MAX_RSS_BYTES);
      const parsed = parsePodcastRssXml(xml, rawUrl);
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.status(200).json(parsed);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to parse podcast RSS feed.',
      });
    }
  });

  // 3. LibriVox Public-Domain Audiobook Discovery
  router.get('/audiobooks/librivox', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 18;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(25, limitRaw)) : 18;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const url = new URL('https://librivox.org/api/feed/audiobooks/');
      url.searchParams.set('format', 'json');
      url.searchParams.set('extended', '1');
      url.searchParams.set('limit', String(limit));
      if (rawQuery) {
        url.searchParams.set('title', `^${rawQuery}`);
      }

      let upstream = await fetch(url.toString(), {
        signal: controller.signal,
        headers: { 'User-Agent': 'Verlune/1.2 (Audiobook Player)' },
      });

      // If prefix title query returns 404 on LibriVox, retry with broader author/recent query
      if (upstream.status === 404 && rawQuery) {
        const fallbackUrl = new URL('https://librivox.org/api/feed/audiobooks/');
        fallbackUrl.searchParams.set('format', 'json');
        fallbackUrl.searchParams.set('extended', '1');
        fallbackUrl.searchParams.set('limit', String(limit));
        fallbackUrl.searchParams.set('author', rawQuery);
        upstream = await fetch(fallbackUrl.toString(), {
          signal: controller.signal,
          headers: { 'User-Agent': 'Verlune/1.2 (Audiobook Player)' },
        });
      }

      if (upstream.status === 404) {
        res.status(200).json({ books: [] });
        return;
      }

      if (!upstream.ok) {
        res.status(502).json({ error: `LibriVox returned HTTP ${upstream.status}` });
        return;
      }

      const payload = (await upstream.json()) as {
        books?: Array<{
          id?: string;
          title?: string;
          description?: string;
          language?: string;
          totaltimesecs?: number;
          totaltime?: string;
          num_sections?: string | number;
          url_rss?: string;
          url_iarchive?: string;
          authors?: Array<{ first_name?: string; last_name?: string }>;
        }>;
      };

      const books = (payload.books ?? [])
        .filter((b) => Boolean(b.id && b.title))
        .map((b) => {
          const authorName =
            (b.authors ?? [])
              .map((a) => `${a.first_name ?? ''} ${a.last_name ?? ''}`.trim())
              .filter(Boolean)
              .join(', ') || 'LibriVox Narrators';

          // Extract Internet Archive identifier from url_iarchive for cover art if present
          const archiveMatch = b.url_iarchive?.match(/archive\.org\/details\/([a-zA-Z0-9._-]+)/i);
          const archiveId = archiveMatch?.[1];
          const coverUrl = archiveId
            ? `https://archive.org/services/img/${encodeURIComponent(archiveId)}`
            : '';

          return {
            id: `librivox-${b.id}`,
            source: 'librivox' as const,
            externalId: String(b.id),
            title: stripHtmlToPlainText(b.title || 'Untitled Audiobook'),
            author: authorName,
            description: stripHtmlToPlainText(b.description || '').slice(0, 320),
            language: b.language || 'English',
            durationSeconds:
              typeof b.totaltimesecs === 'number'
                ? b.totaltimesecs
                : parseItunesDurationSeconds(b.totaltime),
            chapterCount: Number(b.num_sections) || 0,
            coverUrl,
            rssUrl: sanitizeHttpUrl(b.url_rss),
          };
        });

      res.setHeader('Cache-Control', 'public, max-age=300');
      res.status(200).json({ books });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to query LibriVox catalog.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // 4. LibriVox Audiobook Chapters (strict numeric ID -> RSS tracklist)
  router.get('/audiobooks/librivox/:id/chapters', async (req, res) => {
    const id = req.params.id?.trim() || '';
    if (!/^\d{1,10}$/.test(id)) {
      res.status(400).json({ error: 'Invalid LibriVox audiobook ID' });
      return;
    }

    try {
      const xml = await fetchSafeTextWithRedirects(`https://librivox.org/rss/${id}`, MAX_RSS_BYTES);
      const parsed = parsePodcastRssXml(xml, `https://librivox.org/rss/${id}`);
      let offset = 0;
      const chapters: ParsedAudiobookChapter[] = parsed.episodes.map((ep, idx) => {
        const dur = ep.durationSeconds || 0;
        const start = offset;
        offset += dur;
        return {
          id: ep.id,
          index: idx,
          title: ep.title,
          startTime: start,
          endTime: offset,
          durationSeconds: dur,
          audioUrl: ep.audioUrl,
        };
      });

      res.setHeader('Cache-Control', 'public, max-age=300');
      res.status(200).json({
        title: parsed.title,
        author: parsed.author,
        coverUrl: parsed.imageUrl,
        chapters,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to load LibriVox chapters.',
      });
    }
  });

  // 5. Internet Archive Audiobook Discovery
  router.get('/audiobooks/archive', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 18;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(25, limitRaw)) : 18;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const sanitizedQuery = rawQuery.replace(/[()":\\]/g, ' ').trim();
      const qClause = sanitizedQuery
        ? `mediatype:audio AND (collection:librivoxaudio OR collection:audio_bookspoetry) AND (title:(${sanitizedQuery}) OR creator:(${sanitizedQuery}))`
        : `mediatype:audio AND (collection:librivoxaudio OR collection:audio_bookspoetry)`;

      const url = new URL('https://archive.org/advancedsearch.php');
      url.searchParams.set('q', qClause);
      url.searchParams.append('fl[]', 'identifier');
      url.searchParams.append('fl[]', 'title');
      url.searchParams.append('fl[]', 'creator');
      url.searchParams.append('fl[]', 'description');
      url.searchParams.append('fl[]', 'language');
      url.searchParams.append('fl[]', 'downloads');
      url.searchParams.set('sort[]', 'downloads desc');
      url.searchParams.set('rows', String(limit));
      url.searchParams.set('output', 'json');

      const upstream = await fetch(url.toString(), {
        signal: controller.signal,
        headers: { 'User-Agent': 'Verlune/1.2 (Audiobook Player)' },
      });
      if (!upstream.ok) {
        res.status(502).json({ error: `Internet Archive returned HTTP ${upstream.status}` });
        return;
      }

      const payload = (await upstream.json()) as {
        response?: {
          docs?: Array<{
            identifier?: string;
            title?: string;
            creator?: string | string[];
            description?: string | string[];
            language?: string | string[];
          }>;
        };
      };

      const books = (payload.response?.docs ?? [])
        .filter((doc) => typeof doc.identifier === 'string' && SAFE_ID_PATTERN.test(doc.identifier))
        .map((doc) => {
          const id = doc.identifier!;
          const creator = Array.isArray(doc.creator)
            ? doc.creator.join(', ')
            : doc.creator || 'Internet Archive';
          const desc = Array.isArray(doc.description)
            ? doc.description[0] || ''
            : doc.description || '';
          const lang = Array.isArray(doc.language) ? doc.language[0] || 'English' : doc.language || 'English';

          return {
            id: `archive-${id}`,
            source: 'archive' as const,
            externalId: id,
            title: stripHtmlToPlainText(doc.title || id),
            author: stripHtmlToPlainText(creator),
            description: stripHtmlToPlainText(desc).slice(0, 320),
            language: lang,
            durationSeconds: 0,
            chapterCount: 0,
            coverUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
          };
        });

      res.setHeader('Cache-Control', 'public, max-age=300');
      res.status(200).json({ books });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to search Internet Archive.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // 6. Internet Archive Audiobook Chapters (metadata API -> direct MP3/M4B tracks)
  router.get('/audiobooks/archive/:identifier/chapters', async (req, res) => {
    const identifier = req.params.identifier?.trim() || '';
    if (!SAFE_ID_PATTERN.test(identifier)) {
      res.status(400).json({ error: 'Invalid Internet Archive item identifier' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const upstream = await fetch(
        `https://archive.org/metadata/${encodeURIComponent(identifier)}`,
        {
          signal: controller.signal,
          headers: { 'User-Agent': 'Verlune/1.2 (Audiobook Player)' },
        }
      );
      if (!upstream.ok) {
        res.status(502).json({ error: `Internet Archive metadata returned HTTP ${upstream.status}` });
        return;
      }

      const payload = (await upstream.json()) as {
        metadata?: { title?: string; creator?: string | string[] };
        files?: Array<{
          name?: string;
          format?: string;
          title?: string;
          track?: string;
          length?: string;
          source?: string;
        }>;
      };

      const audioFiles = (payload.files ?? [])
        .filter((f) => {
          const name = (f.name || '').toLowerCase();
          const fmt = (f.format || '').toLowerCase();
          if (!name || name.includes('_64kb.mp3')) return false;
          return (
            name.endsWith('.mp3') ||
            name.endsWith('.m4b') ||
            name.endsWith('.ogg') ||
            fmt.includes('mp3') ||
            fmt.includes('mpeg-4 audio')
          );
        })
        .sort((a, b) => {
          const trackA = Number.parseInt(a.track || '9999', 10);
          const trackB = Number.parseInt(b.track || '9999', 10);
          if (trackA !== trackB) return trackA - trackB;
          return (a.name || '').localeCompare(b.name || '');
        })
        .slice(0, 120);

      // Fallback to 64kb MP3 if no higher-bitrate MP3 was found
      const chosenFiles =
        audioFiles.length > 0
          ? audioFiles
          : (payload.files ?? [])
              .filter((f) => (f.name || '').toLowerCase().endsWith('.mp3'))
              .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
              .slice(0, 120);

      let offset = 0;
      const chapters: ParsedAudiobookChapter[] = chosenFiles.map((f, idx) => {
        const dur = parseItunesDurationSeconds(f.length);
        const start = offset;
        offset += dur;
        const encodedFile = (f.name || '')
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/');
        return {
          id: `archive-${identifier}-ch-${idx + 1}`,
          index: idx,
          title:
            stripHtmlToPlainText(f.title || '') ||
            (f.name || `Chapter ${idx + 1}`).replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '),
          startTime: start,
          endTime: offset,
          durationSeconds: dur,
          audioUrl: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedFile}`,
        };
      });

      const creator = Array.isArray(payload.metadata?.creator)
        ? payload.metadata?.creator.join(', ')
        : payload.metadata?.creator || 'Internet Archive';

      res.setHeader('Cache-Control', 'public, max-age=300');
      res.status(200).json({
        title: stripHtmlToPlainText(payload.metadata?.title || identifier),
        author: stripHtmlToPlainText(creator),
        coverUrl: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
        chapters,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to load Internet Archive chapters.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // 7. Self-Hosted Audiobookshelf Session & REST Proxy (credentials stay server-side in RAM)
  router.post('/audiobookshelf/session', async (req, res) => {
    const body = (req.body ?? {}) as { serverUrl?: unknown; token?: unknown };
    const rawServer = typeof body.serverUrl === 'string' ? body.serverUrl.trim() : '';
    const token = typeof body.token === 'string' ? body.token.trim() : '';

    if (!rawServer || !token || token.length > 2048) {
      res.status(400).json({ error: 'Provide your Audiobookshelf server URL and API token.' });
      return;
    }

    let safeServer: string;
    try {
      safeServer = await assertSafeAudiobookshelfServer(rawServer, req);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid Audiobookshelf server URL.',
      });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const [meRes, libsRes] = await Promise.all([
        fetch(`${safeServer}/api/me`, {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${safeServer}/api/libraries`, {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      if (meRes.status === 401 || meRes.status === 403 || libsRes.status === 401) {
        res.status(401).json({ error: 'Audiobookshelf rejected the API token.' });
        return;
      }
      if (!meRes.ok || !libsRes.ok) {
        res.status(502).json({ error: 'Unable to reach Audiobookshelf API endpoints.' });
        return;
      }

      const meData = (await meRes.json()) as { username?: string; type?: string };
      const libsData = (await libsRes.json()) as {
        libraries?: Array<{ id?: string; name?: string; mediaType?: string }>;
      };

      pruneAbsSessions();
      if (absSessions.size >= 64) {
        const oldest = absSessions.keys().next().value;
        if (oldest) absSessions.delete(oldest);
      }

      const sessionId = crypto.randomBytes(24).toString('hex');
      const now = Date.now();
      absSessions.set(sessionId, {
        serverUrl: safeServer,
        token,
        createdAt: now,
        expiresAt: now + ABS_SESSION_TTL_MS,
      });

      const libraries = (libsData.libraries ?? [])
        .filter((l) => Boolean(l.id && l.name))
        .map((l) => ({
          id: l.id!,
          name: l.name!,
          mediaType: l.mediaType || 'book',
        }));

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        sessionId,
        serverUrl: safeServer,
        username: meData.username || 'Audiobookshelf User',
        libraries,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to connect to your Audiobookshelf server.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  router.delete('/audiobookshelf/session', (req, res) => {
    const headerId =
      typeof req.headers['x-abs-session'] === 'string' ? req.headers['x-abs-session'].trim() : '';
    if (headerId) {
      absSessions.delete(headerId);
    }
    res.status(200).json({ ok: true });
  });

  router.get('/audiobookshelf/libraries/:libraryId/items', async (req, res) => {
    const session = getAbsSession(req);
    if (!session) {
      res.status(401).json({ error: 'Connect your Audiobookshelf server first.' });
      return;
    }
    const libraryId = req.params.libraryId?.trim() || '';
    if (!SAFE_ID_PATTERN.test(libraryId)) {
      res.status(400).json({ error: 'Invalid library ID' });
      return;
    }

    const sessionId = (req.headers['x-abs-session'] as string) || '';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const upstream = await fetch(
        `${session.serverUrl}/api/libraries/${encodeURIComponent(libraryId)}/items?limit=60`,
        {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${session.token}` },
        }
      );
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Failed to load Audiobookshelf library items.' });
        return;
      }

      const payload = (await upstream.json()) as {
        results?: Array<{
          id?: string;
          media?: {
            duration?: number;
            numChapters?: number;
            metadata?: {
              title?: string;
              authorName?: string;
              description?: string;
              language?: string;
            };
          };
        }>;
      };

      const books = (payload.results ?? [])
        .filter((item) => Boolean(item.id))
        .map((item) => ({
          id: `abs-${item.id}`,
          source: 'audiobookshelf' as const,
          externalId: item.id!,
          title: item.media?.metadata?.title || 'Untitled Audiobook',
          author: item.media?.metadata?.authorName || 'Unknown Author',
          description: stripHtmlToPlainText(item.media?.metadata?.description || '').slice(0, 320),
          language: item.media?.metadata?.language || '',
          durationSeconds: Math.round(item.media?.duration ?? 0),
          chapterCount: item.media?.numChapters ?? 0,
          coverUrl: `/api/audiobookshelf/cover/${encodeURIComponent(item.id!)}?session=${encodeURIComponent(sessionId)}`,
        }));

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ books });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch Audiobookshelf items.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  router.get('/audiobookshelf/items/:itemId', async (req, res) => {
    const session = getAbsSession(req);
    if (!session) {
      res.status(401).json({ error: 'Connect your Audiobookshelf server first.' });
      return;
    }
    const itemId = req.params.itemId?.trim() || '';
    if (!SAFE_ID_PATTERN.test(itemId)) {
      res.status(400).json({ error: 'Invalid item ID' });
      return;
    }

    const sessionId = (req.headers['x-abs-session'] as string) || '';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const upstream = await fetch(
        `${session.serverUrl}/api/items/${encodeURIComponent(itemId)}?expanded=1&include=progress`,
        {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${session.token}` },
        }
      );
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Unable to load Audiobookshelf book details.' });
        return;
      }

      const item = (await upstream.json()) as {
        id?: string;
        userMediaProgress?: {
          currentTime?: number;
          duration?: number;
          progress?: number;
          isFinished?: boolean;
        };
        media?: {
          duration?: number;
          metadata?: { title?: string; authorName?: string };
          chapters?: Array<{ id?: number | string; start?: number; end?: number; title?: string }>;
          audioFiles?: Array<{
            index?: number;
            ino?: string;
            duration?: number;
            mimeType?: string;
            metadata?: { filename?: string };
          }>;
        };
      };

      const audioFiles = (item.media?.audioFiles ?? [])
        .filter((f) => Boolean(f.ino))
        .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

      const firstAudio = audioFiles[0];
      const streamUrl = firstAudio?.ino
        ? `/api/audiobookshelf/stream/${encodeURIComponent(itemId)}/${encodeURIComponent(firstAudio.ino)}?session=${encodeURIComponent(sessionId)}`
        : '';

      const rawChapters = item.media?.chapters ?? [];
      let chapters: ParsedAudiobookChapter[];
      if (rawChapters.length > 0 && audioFiles.length <= 1) {
        chapters = rawChapters.map((ch, idx) => ({
          id: `abs-${itemId}-ch-${ch.id ?? idx}`,
          index: idx,
          title: ch.title || `Chapter ${idx + 1}`,
          startTime: Math.max(0, Number(ch.start ?? 0)),
          endTime: Math.max(0, Number(ch.end ?? 0)),
          durationSeconds: Math.max(0, Math.round(Number(ch.end ?? 0) - Number(ch.start ?? 0))),
          audioUrl: streamUrl,
        }));
      } else {
        let offset = 0;
        chapters = audioFiles.map((f, idx) => {
          const dur = Math.round(f.duration ?? 0);
          const start = offset;
          offset += dur;
          return {
            id: `abs-${itemId}-file-${f.ino}`,
            index: idx,
            title:
              rawChapters[idx]?.title ||
              (f.metadata?.filename || `Part ${idx + 1}`).replace(/\.[^/.]+$/, ''),
            startTime: start,
            endTime: offset,
            durationSeconds: dur,
            audioUrl: `/api/audiobookshelf/stream/${encodeURIComponent(itemId)}/${encodeURIComponent(f.ino!)}?session=${encodeURIComponent(sessionId)}`,
          };
        });
      }

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        id: itemId,
        title: item.media?.metadata?.title || 'Untitled Audiobook',
        author: item.media?.metadata?.authorName || 'Unknown Author',
        durationSeconds: Math.round(item.media?.duration ?? 0),
        coverUrl: `/api/audiobookshelf/cover/${encodeURIComponent(itemId)}?session=${encodeURIComponent(sessionId)}`,
        primaryStreamUrl: streamUrl,
        isSingleFileBook: audioFiles.length <= 1,
        chapters,
        progress: {
          currentTime: Number(item.userMediaProgress?.currentTime ?? 0),
          isFinished: Boolean(item.userMediaProgress?.isFinished),
        },
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch Audiobookshelf item.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  router.patch('/audiobookshelf/progress/:itemId', async (req, res) => {
    const session = getAbsSession(req);
    if (!session) {
      res.status(401).json({ error: 'Audiobookshelf session expired.' });
      return;
    }
    const itemId = req.params.itemId?.trim() || '';
    if (!SAFE_ID_PATTERN.test(itemId)) {
      res.status(400).json({ error: 'Invalid item ID' });
      return;
    }

    const body = (req.body ?? {}) as {
      currentTime?: unknown;
      duration?: unknown;
      isFinished?: unknown;
    };
    const currentTime =
      typeof body.currentTime === 'number' && Number.isFinite(body.currentTime) && body.currentTime >= 0
        ? body.currentTime
        : 0;
    const duration =
      typeof body.duration === 'number' && Number.isFinite(body.duration) && body.duration > 0
        ? body.duration
        : 0;
    const progress = duration > 0 ? Math.min(1, Number((currentTime / duration).toFixed(4))) : 0;
    const isFinished = typeof body.isFinished === 'boolean' ? body.isFinished : progress >= 0.985;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const upstream = await fetch(
        `${session.serverUrl}/api/me/progress/${encodeURIComponent(itemId)}`,
        {
          method: 'PATCH',
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${session.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            currentTime,
            duration,
            progress,
            isFinished,
          }),
        }
      );
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Failed to sync progress to Audiobookshelf.' });
        return;
      }
      res.status(200).json({ ok: true, currentTime, progress, isFinished });
    } catch {
      res.status(502).json({ error: 'Unable to reach Audiobookshelf for progress sync.' });
    } finally {
      clearTimeout(timeout);
    }
  });

  router.get('/audiobookshelf/cover/:itemId', async (req, res) => {
    const session = getAbsSession(req);
    if (!session) {
      res.status(401).end();
      return;
    }
    const itemId = req.params.itemId?.trim() || '';
    if (!SAFE_ID_PATTERN.test(itemId)) {
      res.status(400).end();
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const upstream = await fetch(
        `${session.serverUrl}/api/items/${encodeURIComponent(itemId)}/cover`,
        {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${session.token}` },
        }
      );
      if (!upstream.ok || !upstream.body) {
        res.status(404).end();
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.toLowerCase().startsWith('image/')) {
        res.status(415).end();
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      Readable.fromWeb(upstream.body as unknown as NodeWebReadableStream).pipe(res);
    } catch {
      res.status(404).end();
    } finally {
      clearTimeout(timeout);
    }
  });

  router.get('/audiobookshelf/stream/:itemId/:ino', async (req, res) => {
    const session = getAbsSession(req);
    if (!session) {
      res.status(401).json({ error: 'Audiobookshelf session expired.' });
      return;
    }
    const itemId = req.params.itemId?.trim() || '';
    const ino = req.params.ino?.trim() || '';
    if (!SAFE_ID_PATTERN.test(itemId) || !SAFE_ID_PATTERN.test(ino)) {
      res.status(400).json({ error: 'Invalid Audiobookshelf stream parameters.' });
      return;
    }

    const controller = new AbortController();
    req.on('close', () => controller.abort());

    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${session.token}`,
      };
      if (typeof req.headers.range === 'string') {
        headers.Range = req.headers.range;
      }

      const upstream = await fetch(
        `${session.serverUrl}/api/items/${encodeURIComponent(itemId)}/file/${encodeURIComponent(ino)}`,
        {
          signal: controller.signal,
          headers,
        }
      );

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).end();
        return;
      }

      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      res.setHeader('Cache-Control', 'no-store');
      if (upstream.body) {
        Readable.fromWeb(upstream.body as unknown as NodeWebReadableStream).pipe(res);
      } else {
        res.end();
      }
    } catch {
      if (!res.headersSent) {
        res.status(502).end();
      }
    }
  });

  // 8. Range-enabled, SSRF-hardened audio relay for podcast & public-domain audiobook enclosures
  router.get('/spoken/audio', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing audio URL' });
      return;
    }

    let currentUrl: string;
    try {
      currentUrl = (await assertSafeExternalStreamUrl(rawUrl)).toString();
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid or restricted audio stream URL.',
      });
      return;
    }

    const controller = new AbortController();
    req.on('close', () => controller.abort());

    try {
      const headers: Record<string, string> = {
        'User-Agent': 'Verlune/1.2 (Podcast & Audiobook Player)',
        Accept: 'audio/*, application/octet-stream, */*;q=0.5',
      };
      if (typeof req.headers.range === 'string') {
        headers.Range = req.headers.range;
      }

      let upstream: Response | null = null;
      for (let hop = 0; hop < 5; hop += 1) {
        const resp = await fetch(currentUrl, {
          redirect: 'manual',
          signal: controller.signal,
          headers,
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc) {
            res.status(502).end();
            return;
          }
          try {
            currentUrl = (
              await assertSafeExternalStreamUrl(new URL(loc, currentUrl).toString())
            ).toString();
          } catch (err) {
            res.status(400).json({
              error: err instanceof Error ? err.message : 'Restricted redirect target.',
            });
            return;
          }
          continue;
        }
        upstream = resp;
        break;
      }

      if (!upstream || (!upstream.ok && upstream.status !== 206)) {
        res.status(upstream?.status ?? 502).end();
        return;
      }

      const contentType = (upstream.headers.get('content-type') || 'audio/mpeg').toLowerCase();
      if (
        contentType.startsWith('text/html') ||
        contentType.startsWith('application/json') ||
        contentType.includes('javascript')
      ) {
        res.status(415).end();
        return;
      }

      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      res.setHeader('Cache-Control', 'public, max-age=300');
      if (upstream.body) {
        Readable.fromWeb(upstream.body as unknown as NodeWebReadableStream).pipe(res);
      } else {
        res.end();
      }
    } catch {
      if (!res.headersSent) {
        res.status(502).end();
      }
    }
  });

  return router;
}
