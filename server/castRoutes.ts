import crypto from 'node:crypto';
import express from 'express';
import { isAllowedAudioContentType } from './networkSafety.ts';
import { isAllowedLanAudioHost, networkVolumeHub } from './networkVolumeSync.ts';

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

export function createCastRouter(options: {
  requireLanOrLoopback: express.RequestHandler;
}): express.Router {
  const { requireLanOrLoopback } = options;
  const router = express.Router();

  const stagedCastMediaStore = new Map<string, StagedCastMediaEntry>();
  let activeCastV2Client: { close: () => void } | null = null;

  const getTotalStagedCastMediaBytes = (): number => {
    let total = 0;
    for (const entry of stagedCastMediaStore.values()) {
      total += entry.buffer.byteLength;
    }
    return total;
  };

  const pruneStagedCastMedia = (): void => {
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
  };

  router.post(
    '/cast-media',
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
      const safeMime = isAllowedAudioContentType(rawMime)
        ? rawMime.split(';')[0].trim()
        : 'audio/wav';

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

  router.options('/cast-media/:id', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
    res.status(204).end();
  });

  router.get('/cast-media/:id', (req, res) => {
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

  router.get('/cast/devices', requireLanOrLoopback, async (_req, res) => {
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

  router.post('/cast/play', requireLanOrLoopback, express.json(), async (req, res) => {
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

  router.post('/cast/stop', requireLanOrLoopback, (_req, res) => {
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

  router.post('/cast/volume', requireLanOrLoopback, express.json(), async (req, res) => {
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
      typeof body.port === 'number' &&
      Number.isInteger(body.port) &&
      body.port >= 1 &&
      body.port <= 65535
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
      res.status(502).json({
        error: result.error || 'Failed to update Chromecast volume',
        state: result.state,
      });
      return;
    }
    res.json({ ok: true, state: result.state });
  });

  return router;
}
