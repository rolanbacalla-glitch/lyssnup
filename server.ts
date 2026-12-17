import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  clearServerDiagnostics,
  formatServerDiagnosticsText,
  getKeeperHealthSummary,
  getKeeperStatusReport,
  getServerDiagnosticsSnapshot,
  recordServerDiagnostic,
  setKeeperReleaseId,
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
import { createUpnpSessionRouter } from './server/upnpSession.ts';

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

  const resolveCurrentReleaseId = (): string | null => {
    const isProd = process.env.NODE_ENV === 'production';
    let releaseId: string | null = process.env.RELEASE_ID?.trim() || null;
    if (isProd) {
      const distDir = path.join(__dirname, 'dist');
      const manifestPath = path.join(distDir, 'release-manifest.json');
      try {
        if (fs.existsSync(manifestPath)) {
          const raw = fs.readFileSync(manifestPath, 'utf8');
          const parsed = JSON.parse(raw) as { releaseId?: unknown };
          if (typeof parsed.releaseId === 'string' && parsed.releaseId.trim()) {
            releaseId = parsed.releaseId.trim();
          }
        }
      } catch {
        // Ignore unreadable manifest
      }
    }
    setKeeperReleaseId(releaseId);
    return releaseId;
  };

  resolveCurrentReleaseId();

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const isProd = process.env.NODE_ENV === 'production';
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
    }
    const releaseId = resolveCurrentReleaseId();
    const keeperSummary = getKeeperHealthSummary(releaseId);
    const streamStats = radioProxy.getActiveStreamStats();
    res.status(200).json({
      ok: true,
      status: 'healthy',
      releaseId,
      keeper: {
        status: keeperSummary.status,
        recentCrashes: keeperSummary.recentCrashes,
        releaseId: keeperSummary.releaseId,
      },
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
    if (reqPath.startsWith('/diagnostics') || reqPath.startsWith('/keeper') || reqPath === '/health') {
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
    'https://pb.verlune.stream'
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

  app.get('/api/keeper/status', requireLanOrLoopback, requireDiagnosticsOwner, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const requestedReleaseId =
      typeof req.query.releaseId === 'string' && req.query.releaseId.trim()
        ? req.query.releaseId.trim()
        : resolveCurrentReleaseId();
    res.status(200).json(getKeeperStatusReport(requestedReleaseId));
  });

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
      recordServerDiagnostic({
        ...validated,
        releaseId: validated.releaseId ?? resolveCurrentReleaseId() ?? undefined,
      });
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

  // --- Feedback Inbox (Public validated submit; strictly owner-only read/triage/delete) ---
  interface ServerFeedbackRecord {
    id: string;
    referenceId: string;
    kind: 'bug' | 'feature';
    title: string;
    details: string;
    area: string;
    severity?: 'minor' | 'playback' | 'blocking';
    contactEmail?: string;
    context?: Record<string, unknown>;
    createdAt: string;
    status: 'open' | 'in-progress' | 'resolved' | 'dismissed';
    ownerNote?: string;
  }

  const MAX_SERVER_FEEDBACK_ITEMS = 200;
  const serverFeedbackStore: ServerFeedbackRecord[] = [];
  const feedbackRateLimits = new Map<string, { count: number; resetAt: number }>();
  const VALID_FEEDBACK_AREAS = new Set([
    'playback',
    'collection',
    'streaming',
    'radio-spoken',
    'mobile-tablet',
    'other',
  ]);
  const VALID_FEEDBACK_SEVERITIES = new Set(['minor', 'playback', 'blocking']);
  const VALID_FEEDBACK_STATUSES = new Set(['open', 'in-progress', 'resolved', 'dismissed']);
  const FEEDBACK_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  app.post('/api/feedback', express.json({ limit: '24kb' }), (req, res) => {
    const ipKey = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
    const now = Date.now();
    const bucket = feedbackRateLimits.get(ipKey);
    if (bucket && bucket.resetAt > now) {
      if (bucket.count >= 20) {
        res.status(429).json({ error: 'Too many feedback submissions. Please try again later.' });
        return;
      }
      bucket.count += 1;
    } else {
      if (feedbackRateLimits.size > 512) feedbackRateLimits.clear();
      feedbackRateLimits.set(ipKey, { count: 1, resetAt: now + 15 * 60_000 });
    }

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid feedback payload.' });
      return;
    }

    const kind = body.kind === 'feature' ? 'feature' : body.kind === 'bug' ? 'bug' : null;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const details = typeof body.details === 'string' ? body.details.trim() : '';
    const area =
      typeof body.area === 'string' && VALID_FEEDBACK_AREAS.has(body.area)
        ? body.area
        : 'other';
    const rawRef = typeof body.referenceId === 'string' ? body.referenceId.trim() : '';
    const referenceId = /^VLN-[A-Z2-9]{6}$/.test(rawRef)
      ? rawRef
      : `VLN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    if (!kind || title.length < 4 || title.length > 120 || details.length < 10 || details.length > 2000) {
      res.status(400).json({ error: 'Feedback summary or details failed validation.' });
      return;
    }

    const rawEmail = typeof body.contactEmail === 'string' ? body.contactEmail.trim() : '';
    if (rawEmail && (rawEmail.length > 160 || !FEEDBACK_EMAIL_PATTERN.test(rawEmail))) {
      res.status(400).json({ error: 'Invalid reply email address.' });
      return;
    }

    const severity =
      kind === 'bug' &&
      typeof body.severity === 'string' &&
      VALID_FEEDBACK_SEVERITIES.has(body.severity)
        ? (body.severity as 'minor' | 'playback' | 'blocking')
        : undefined;

    let safeContext: Record<string, unknown> | undefined;
    if (body.context && typeof body.context === 'object' && !Array.isArray(body.context)) {
      const ctx = body.context as Record<string, unknown>;
      safeContext = {
        appVersion: typeof ctx.appVersion === 'string' ? ctx.appVersion.slice(0, 24) : undefined,
        viewport: typeof ctx.viewport === 'string' ? ctx.viewport.slice(0, 24) : undefined,
        pointer: ctx.pointer === 'touch' ? 'touch' : 'mouse',
        platform: typeof ctx.platform === 'string' ? ctx.platform.slice(0, 48) : undefined,
        pathname: typeof ctx.pathname === 'string' ? ctx.pathname.split(/[?#]/)[0].slice(0, 120) : '/',
        online: typeof ctx.online === 'boolean' ? ctx.online : true,
        capturedAt: typeof ctx.capturedAt === 'string' ? ctx.capturedAt.slice(0, 40) : new Date().toISOString(),
      };
    }

    const hasCollision = serverFeedbackStore.some((item) => item.referenceId === referenceId);
    const uniqueReferenceId = hasCollision
      ? `VLN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
      : referenceId;

    const record: ServerFeedbackRecord = {
      id: uniqueReferenceId,
      referenceId: uniqueReferenceId,
      kind,
      title,
      details,
      area,
      severity,
      contactEmail: rawEmail || undefined,
      context: safeContext,
      createdAt:
        typeof body.createdAt === 'string' && !Number.isNaN(Date.parse(body.createdAt))
          ? body.createdAt
          : new Date().toISOString(),
      status: 'open',
    };

    serverFeedbackStore.unshift(record);
    if (serverFeedbackStore.length > MAX_SERVER_FEEDBACK_ITEMS) {
      serverFeedbackStore.length = MAX_SERVER_FEEDBACK_ITEMS;
    }

    res.status(201).json({ ok: true, referenceId: uniqueReferenceId });
  });

  app.get('/api/feedback', requireDiagnosticsOwner, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ items: serverFeedbackStore });
  });

  app.patch('/api/feedback/:refId', requireDiagnosticsOwner, express.json({ limit: '8kb' }), (req, res) => {
    const refId = String(req.params.refId || '').trim();
    const target = serverFeedbackStore.find(
      (item) => item.referenceId === refId || item.id === refId
    );
    if (!target) {
      res.status(404).json({ error: 'Feedback item not found.' });
      return;
    }
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid update payload.' });
      return;
    }
    if (body.status !== undefined) {
      if (typeof body.status !== 'string' || !VALID_FEEDBACK_STATUSES.has(body.status)) {
        res.status(400).json({ error: 'Invalid feedback status.' });
        return;
      }
      target.status = body.status as ServerFeedbackRecord['status'];
    }
    if (body.ownerNote !== undefined) {
      if (typeof body.ownerNote !== 'string') {
        res.status(400).json({ error: 'Invalid owner note.' });
        return;
      }
      target.ownerNote = body.ownerNote.trim().slice(0, 1000) || undefined;
    }
    res.status(200).json({ ok: true, item: target });
  });

  app.delete('/api/feedback/:refId', requireDiagnosticsOwner, (req, res) => {
    const refId = String(req.params.refId || '').trim();
    const idx = serverFeedbackStore.findIndex(
      (item) => item.referenceId === refId || item.id === refId
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Feedback item not found.' });
      return;
    }
    serverFeedbackStore.splice(idx, 1);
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
  app.use('/api/upnp', createUpnpSessionRouter());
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

  const DEFAULT_WASAPI_RELEASE_ASSET_URL =
    'https://github.com/rolanbacalla-glitch/verlune/releases/latest/download/verlune-audio-engine.exe';
  const DEFAULT_WASAPI_RELEASE_PAGE_URL =
    'https://github.com/rolanbacalla-glitch/verlune/releases/latest';
  const DEFAULT_WASAPI_WORKFLOW_URL =
    'https://github.com/rolanbacalla-glitch/verlune/actions/workflows/build-windows-wasapi.yml';

  function resolveBundledWasapiBinaryPath(): string | null {
    const candidates = [
      (process.env.WASAPI_ENGINE_PATH || '').trim(),
      path.join(__dirname, 'desktop', 'resources', 'win', 'x64', 'verlune-audio-engine.exe'),
      path.join(__dirname, 'public', 'downloads', 'verlune-audio-engine.exe'),
      path.join(__dirname, 'dist', 'downloads', 'verlune-audio-engine.exe'),
      path.join(
        __dirname,
        'native',
        'wasapi-engine',
        'target',
        'x86_64-pc-windows-msvc',
        'release',
        'verlune-audio-engine.exe'
      ),
      path.join(__dirname, 'native', 'wasapi-engine', 'target', 'release', 'verlune-audio-engine.exe'),
    ];
    for (const candidate of candidates) {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  function resolveConfiguredWasapiDownloadUrl(): string | null {
    const raw = (process.env.WASAPI_ENGINE_DOWNLOAD_URL || '').trim();
    if (!raw) return null;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      // Ignore malformed env override
    }
    return null;
  }

  app.get('/api/wasapi-engine/info', (_req, res) => {
    const localBinary = resolveBundledWasapiBinaryPath();
    const configuredUrl = resolveConfiguredWasapiDownloadUrl();
    const source = localBinary
      ? 'bundled'
      : configuredUrl
        ? 'configured'
        : 'github-release';
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      filename: 'verlune-audio-engine.exe',
      platform: 'windows-x64',
      directBinaryAvailable: Boolean(localBinary || configuredUrl),
      source,
      downloadUrl: '/api/wasapi-engine/download',
      releaseUrl: DEFAULT_WASAPI_RELEASE_PAGE_URL,
      workflowUrl: DEFAULT_WASAPI_WORKFLOW_URL,
    });
  });

  app.get('/api/wasapi-engine/download', (_req, res) => {
    const localBinary = resolveBundledWasapiBinaryPath();
    if (localBinary) {
      res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="verlune-audio-engine.exe"'
      );
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(localBinary);
      return;
    }
    const configuredUrl = resolveConfiguredWasapiDownloadUrl();
    if (configuredUrl) {
      res.redirect(302, configuredUrl);
      return;
    }
    res.redirect(302, DEFAULT_WASAPI_RELEASE_ASSET_URL);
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
