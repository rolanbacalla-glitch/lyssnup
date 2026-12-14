import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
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
import { createNetworkVolumeRouter } from './server/networkVolumeSync.ts';
import { registerRadioMetadataRoutes } from './server/radioMetadata.ts';
import { buildCompanionExtensionZip } from './server/companionExtensionZip.ts';
import { assertSafeExternalStreamUrl, isPrivateOrBlockedIp } from './server/networkSafety.ts';
import { createRadioProxyRouter } from './server/radioProxy.ts';
import { createArtworkEnrichmentRouter } from './server/artworkEnrichment.ts';
import { createCastRouter } from './server/castRoutes.ts';
import { createSpokenWordRouter } from './server/spokenWordRoutes.ts';
import { createSourcesRouter } from './server/sourcesRoutes.ts';
import { createExternalAuthRouter } from './server/externalAuth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

async function createAppServer() {
  const app = express();
  const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY || '1', 10);
  app.set('trust proxy', Number.isFinite(trustProxyHops) && trustProxyHops >= 0 ? trustProxyHops : 1);
  app.disable('x-powered-by');
  const isProdEnv = process.env.NODE_ENV === 'production';
  const cspHeaderValue = isProdEnv
    ? [
        "default-src 'self'",
        "script-src 'self' https://www.gstatic.com https://sdk.scdn.co https://widget.mixcloud.com https://w.soundcloud.com https://www.youtube.com https://s.ytimg.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https: http:",
        "media-src 'self' blob: data: https: http:",
        "connect-src 'self' https: http: wss: ws: blob: data:",
        "worker-src 'self' blob:",
        "frame-src 'self' https://sdk.scdn.co https://accounts.spotify.com https://www.mixcloud.com https://player-widget.mixcloud.com https://w.soundcloud.com https://www.youtube.com https://www.youtube-nocookie.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ')
    : [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.gstatic.com https://sdk.scdn.co https://widget.mixcloud.com https://w.soundcloud.com https://www.youtube.com https://s.ytimg.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https: http:",
        "media-src 'self' blob: data: https: http:",
        "connect-src 'self' https: http: wss: ws: blob: data:",
        "worker-src 'self' blob:",
        "frame-src 'self' https://sdk.scdn.co https://accounts.spotify.com https://www.mixcloud.com https://player-widget.mixcloud.com https://w.soundcloud.com https://www.youtube.com https://www.youtube-nocookie.com",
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

  const radioProxy = createRadioProxyRouter();

  const apiRateWindowMs = 60 * 1000;
  const apiRateMax = isProdEnv ? 600 : 3000;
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
    const streamStats = radioProxy.getActiveStreamStats();
    res.status(200).json({
      ok: true,
      status: 'healthy',
      releaseId,
      environment: isProd ? 'production' : 'development',
      uptimeSeconds: Math.round(process.uptime()),
      activeStreamRelays: streamStats.activeStreamRelays,
      maxStreamRelays: streamStats.maxStreamRelays,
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

  const DIAGNOSTICS_OWNER_EMAIL = (process.env.DIAGNOSTICS_OWNER_EMAIL || '').trim().toLowerCase();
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
      if (!DIAGNOSTICS_OWNER_EMAIL || verifiedEmail !== DIAGNOSTICS_OWNER_EMAIL) {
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

  // Modular API routers
  app.use('/api/spotify', createSpotifyRouter());
  app.use('/api', radioProxy.router);
  app.use('/api', createArtworkEnrichmentRouter());
  app.use('/api', createCastRouter({ requireLanOrLoopback }));
  app.use('/api', createSpokenWordRouter());
  app.use('/api/sources/auth', createExternalAuthRouter());
  app.use('/api', createSourcesRouter());
  app.use('/api/network-volume', requireLanOrLoopback, createNetworkVolumeRouter());
  registerRadioMetadataRoutes(app, assertSafeExternalStreamUrl);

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
