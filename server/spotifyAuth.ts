import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';

export const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'user-library-read',
  'user-library-modify',
  'user-follow-read',
  'user-follow-modify',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
  'user-read-recently-played',
  'user-top-read',
].join(' ');

const COOKIE_NAME = 'lyssnup_spotify_sid';
const SEAL_COOKIE_NAME = 'lyssnup_spotify_seal';
const AUTH_STATE_TTL_MS = 10 * 60 * 1000;
const AUTH_RESULT_TTL_MS = 2 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CLIENT_ID_RE = /^[a-zA-Z0-9]{16,64}$/;
const POLL_TOKEN_RE = /^[a-f0-9]{32,96}$/;
const SPOTIFY_ID_RE = /^[a-zA-Z0-9]{1,64}$/;
const SPOTIFY_URI_RE = /^spotify:(track|album|playlist|artist|episode|show):[a-zA-Z0-9]{1,64}$/;

// Session sealing key: reads optional SPOTIFY_SESSION_SECRET from process.env with a per-process random fallback.
const SESSION_SEAL_RAW =
  (process.env.SPOTIFY_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const SESSION_SEAL_KEY = crypto.createHash('sha256').update(SESSION_SEAL_RAW).digest();

interface PendingAuthState {
  codeVerifier: string;
  clientId: string;
  redirectUri: string;
  openerOrigin: string;
  pollToken: string;
  createdAt: number;
}

type CompletedAuthResult =
  | {
      status: 'pending';
      createdAt: number;
    }
  | {
      status: 'success';
      sessionToken: string;
      user: SpotifyUserSummary;
      createdAt: number;
    }
  | {
      status: 'error';
      error: string;
      createdAt: number;
    };

export interface SpotifyUserSummary {
  id: string;
  displayName: string;
  email?: string;
  product: string;
  country?: string;
  avatarUrl?: string;
}

interface SpotifySession {
  sessionId: string;
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: SpotifyUserSummary;
  createdAt: number;
  lastRefreshedAt?: number;
}

const pendingAuthStates = new Map<string, PendingAuthState>();
const completedAuthResults = new Map<string, CompletedAuthResult>();
const sessions = new Map<string, SpotifySession>();
const refreshLocks = new Map<string, Promise<SpotifySession>>();

class SpotifyRefreshError extends Error {
  readonly isAuthRevoked: boolean;
  readonly statusCode: number;

  constructor(message: string, options: { isAuthRevoked: boolean; statusCode: number }) {
    super(message);
    this.name = 'SpotifyRefreshError';
    this.isAuthRevoked = options.isAuthRevoked;
    this.statusCode = options.statusCode;
  }
}

function isAuthRevokedError(err: unknown): boolean {
  return err instanceof SpotifyRefreshError && err.isAuthRevoked;
}

function pruneExpiredAuthStates(): void {
  const now = Date.now();
  for (const [key, value] of pendingAuthStates.entries()) {
    if (now - value.createdAt > AUTH_STATE_TTL_MS) {
      pendingAuthStates.delete(key);
    }
  }
  for (const [key, value] of completedAuthResults.entries()) {
    const ttl = value.status === 'pending' ? AUTH_STATE_TTL_MS : AUTH_RESULT_TTL_MS;
    if (now - value.createdAt > ttl) {
      completedAuthResults.delete(key);
    }
  }
  for (const [sid, session] of sessions.entries()) {
    if (now - session.createdAt > SESSION_TTL_MS) {
      sessions.delete(sid);
    }
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function firstHeaderValue(val: string | string[] | undefined): string {
  if (typeof val === 'string') return val.split(',')[0].trim();
  if (Array.isArray(val) && val.length > 0) return String(val[0]).split(',')[0].trim();
  return '';
}

function normalizeLoopbackHost(host: string): string {
  return host.replace(/^localhost(?=:\d+|$)/i, '127.0.0.1');
}

function isLoopbackHost(host: string): boolean {
  const bare = host.replace(/^\[([^\]]+)\](:\d+)?$/, '$1').replace(/:\d+$/, '').toLowerCase();
  return bare === '127.0.0.1' || bare === 'localhost' || bare === '::1';
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = firstHeaderValue(req.headers['x-forwarded-proto']).toLowerCase();
  const xfSsl = firstHeaderValue(req.headers['x-forwarded-ssl']).toLowerCase();
  const cfVisitor = String(req.headers['cf-visitor'] || '').toLowerCase();
  const forwarded = String(req.headers.forwarded || '').toLowerCase();
  const origin = String(req.headers.origin || '').toLowerCase();
  const referer = String(req.headers.referer || '').toLowerCase();
  const host =
    firstHeaderValue(req.headers['x-forwarded-host']) ||
    firstHeaderValue(req.headers.host);
  const appUrl = (process.env.APP_URL || '').toLowerCase();

  return (
    req.secure ||
    xfProto.includes('https') ||
    xfSsl === 'on' ||
    cfVisitor.includes('"https"') ||
    forwarded.includes('proto=https') ||
    origin.startsWith('https://') ||
    referer.startsWith('https://') ||
    (!isLoopbackHost(host) && appUrl.startsWith('https://'))
  );
}

export function getSpotifyRedirectUri(req?: Request): string {
  if (req) {
    const rawHost =
      firstHeaderValue(req.headers['x-forwarded-host']) ||
      firstHeaderValue(req.headers.host);
    if (rawHost) {
      const normalizedHost = normalizeLoopbackHost(rawHost);
      // Spotify strictly requires https:// for all non-loopback domains (e.g. behind Cloudflare Tunnel / reverse proxies)
      const proto = !isLoopbackHost(normalizedHost) || isHttpsRequest(req) ? 'https' : 'http';
      return `${proto}://${normalizedHost}/api/spotify/callback`;
    }
  }
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl) {
    return `${appUrl}/api/spotify/callback`;
  }
  const port = Number(process.env.PORT) || 3000;
  return `http://127.0.0.1:${port}/api/spotify/callback`;
}

function resolveSpotifyClientId(candidate?: string): string | null {
  const envId = (process.env.SPOTIFY_CLIENT_ID || '').trim();
  if (envId && CLIENT_ID_RE.test(envId)) {
    return envId;
  }
  const trimmed = (candidate || '').trim();
  if (trimmed && CLIENT_ID_RE.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function sealSessionPayload(session: SpotifySession): string | null {
  try {
    const compact: SpotifySession = {
      sessionId: session.sessionId,
      clientId: session.clientId,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresAt: session.expiresAt,
      user: {
        id: session.user.id,
        displayName: session.user.displayName,
        email: session.user.email,
        product: session.user.product,
        country: session.user.country,
        avatarUrl:
          session.user.avatarUrl && session.user.avatarUrl.length <= 300
            ? session.user.avatarUrl
            : undefined,
      },
      createdAt: session.createdAt,
      lastRefreshedAt: session.lastRefreshedAt,
    };
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', SESSION_SEAL_KEY, iv);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(compact), 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    const encoded = Buffer.concat([iv, tag, ciphertext]).toString('base64url');
    return encoded.length <= 3600 ? encoded : null;
  } catch {
    return null;
  }
}

function unsealSessionPayload(rawToken: string | undefined): SpotifySession | null {
  if (!rawToken || rawToken.length > 4000) return null;
  try {
    const raw = Buffer.from(rawToken, 'base64url');
    if (raw.byteLength < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', SESSION_SEAL_KEY, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plaintext) as Partial<SpotifySession>;
    if (
      !parsed ||
      typeof parsed.sessionId !== 'string' ||
      typeof parsed.clientId !== 'string' ||
      typeof parsed.accessToken !== 'string' ||
      typeof parsed.refreshToken !== 'string' ||
      typeof parsed.expiresAt !== 'number' ||
      typeof parsed.createdAt !== 'number' ||
      !parsed.user?.id
    ) {
      return null;
    }
    if (Date.now() - parsed.createdAt > SESSION_TTL_MS) {
      return null;
    }
    return parsed as SpotifySession;
  } catch {
    return null;
  }
}

function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractSessionId(req: Request): string | null {
  const authHeader = req.headers.authorization;
  const bearer =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
  if (bearer && sessions.has(bearer)) {
    return bearer;
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieSid = cookies[COOKIE_NAME];
  if (cookieSid && sessions.has(cookieSid)) {
    return cookieSid;
  }
  // Rehydrate from sealed cookie if server restarted and SPOTIFY_SESSION_SECRET matches
  const sealed = unsealSessionPayload(cookies[SEAL_COOKIE_NAME]);
  if (sealed) {
    if (!bearer || safeTokenEquals(bearer, sealed.sessionId)) {
      sessions.set(sealed.sessionId, sealed);
      return sealed.sessionId;
    }
  }
  return null;
}

function hasMatchingSessionCookie(req: Request, sessionId: string): boolean {
  const cookies = parseCookies(req.headers.cookie);
  const rawSid = cookies[COOKIE_NAME];
  return Boolean(rawSid && safeTokenEquals(rawSid, sessionId));
}

export function buildCookieAttrs(req: Request, maxAgeSeconds: number): string {
  if (isHttpsRequest(req)) {
    return `Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None; Partitioned`;
  }
  return `Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax`;
}

function setSessionCookie(res: Response, req: Request, session: SpotifySession): void {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const attrs = buildCookieAttrs(req, maxAge);
  const cookies = [`${COOKIE_NAME}=${encodeURIComponent(session.sessionId)}; ${attrs}`];
  const sealed = sealSessionPayload(session);
  if (sealed) {
    cookies.push(`${SEAL_COOKIE_NAME}=${encodeURIComponent(sealed)}; ${attrs}`);
  }
  res.setHeader('Set-Cookie', cookies);
}

function clearSessionCookie(res: Response, req: Request): void {
  const attrs = buildCookieAttrs(req, 0);
  res.setHeader('Set-Cookie', [`${COOKIE_NAME}=; ${attrs}`, `${SEAL_COOKIE_NAME}=; ${attrs}`]);
}

function verifyMutationCsrf(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith === 'Verlune' || requestedWith === 'Lyssnup') {
    next();
    return;
  }
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // Fall through to 403
    }
  }
  res.status(403).json({ error: 'Invalid request origin' });
}

interface RefreshTokenOptions {
  force?: boolean;
  failedAccessToken?: string;
  minRemainingMs?: number;
}

async function performSpotifyTokenRefresh(session: SpotifySession): Promise<SpotifySession> {
  if (!session.refreshToken) {
    sessions.delete(session.sessionId);
    throw new SpotifyRefreshError('Spotify session expired; please sign in again.', {
      isAuthRevoked: true,
      statusCode: 401,
    });
  }

  let lastStatus = 502;
  let lastErrorCode = '';
  let lastErrorDesc = '';

  // Retry once on transient network/5xx/429 glitches, never consuming or deleting session prematurely
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, 400));
    }

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
      client_id: session.clientId,
    });

    let tokenRes: globalThis.Response;
    try {
      tokenRes = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
    } catch (netErr) {
      lastStatus = 502;
      lastErrorDesc = netErr instanceof Error ? netErr.message : 'Network error';
      continue;
    }

    lastStatus = tokenRes.status;
    const rawBody = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (tokenRes.ok && rawBody.access_token) {
      session.accessToken = rawBody.access_token;
      if (rawBody.refresh_token) {
        session.refreshToken = rawBody.refresh_token;
      }
      session.expiresAt = Date.now() + (rawBody.expires_in ?? 3600) * 1000;
      session.lastRefreshedAt = Date.now();
      return session;
    }

    lastErrorCode = typeof rawBody.error === 'string' ? rawBody.error : '';
    lastErrorDesc =
      typeof rawBody.error_description === 'string' ? rawBody.error_description : '';

    // Permanent grant/credential rejection (revoked refresh token, invalid client, etc.)
    const isPermanentRejection =
      (tokenRes.status === 400 || tokenRes.status === 401) &&
      (lastErrorCode === 'invalid_grant' ||
        lastErrorCode === 'invalid_client' ||
        lastErrorCode === 'unauthorized_client' ||
        /revoked|expired|invalid/i.test(lastErrorDesc || lastErrorCode));

    if (isPermanentRejection) {
      sessions.delete(session.sessionId);
      throw new SpotifyRefreshError(
        `Spotify session expired or credentials were revoked${
          lastErrorDesc ? ` (${lastErrorDesc})` : ''
        }. Please sign in again.`,
        { isAuthRevoked: true, statusCode: 401 }
      );
    }

    // Transient 429/5xx — retry once, do NOT delete valid session
    if (tokenRes.status !== 429 && tokenRes.status < 500) {
      break;
    }
  }

  throw new SpotifyRefreshError(
    lastErrorDesc || `Temporary Spotify authentication error (${lastStatus})`,
    { isAuthRevoked: false, statusCode: lastStatus >= 500 ? 503 : lastStatus }
  );
}

async function refreshSessionTokenIfNeeded(
  session: SpotifySession,
  options: RefreshTokenOptions = {}
): Promise<SpotifySession> {
  const minRemainingMs = options.minRemainingMs ?? 90_000;

  const shouldRefreshNow = () => {
    const now = Date.now();
    if (options.failedAccessToken && session.accessToken !== options.failedAccessToken) {
      // Another concurrent request already rotated the token away from the failing one
      return now >= session.expiresAt - 60_000;
    }
    if (options.force) {
      if (
        session.lastRefreshedAt &&
        now - session.lastRefreshedAt < 15_000 &&
        now < session.expiresAt - 60_000
      ) {
        return false;
      }
      return true;
    }
    return now >= session.expiresAt - minRemainingMs;
  };

  if (!shouldRefreshNow()) {
    return session;
  }

  // Coalesce concurrent refresh calls per session so single-use PKCE refresh_token never races
  const existingLock = refreshLocks.get(session.sessionId);
  if (existingLock) {
    const updated = await existingLock;
    if (!shouldRefreshNow()) {
      return updated;
    }
  }

  const run = performSpotifyTokenRefresh(session).finally(() => {
    if (refreshLocks.get(session.sessionId) === run) {
      refreshLocks.delete(session.sessionId);
    }
  });
  refreshLocks.set(session.sessionId, run);
  return run;
}

async function spotifyApiFetch(
  session: SpotifySession,
  endpointPath: string,
  init: RequestInit = {}
): Promise<globalThis.Response> {
  const active = await refreshSessionTokenIfNeeded(session);
  const url = endpointPath.startsWith('https://api.spotify.com/')
    ? endpointPath
    : `https://api.spotify.com/v1${endpointPath.startsWith('/') ? '' : '/'}${endpointPath}`;

  const doFetch = (token: string) =>
    fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

  const tokenSent = active.accessToken;
  let res = await doFetch(tokenSent);
  if (res.status === 401 && active.refreshToken) {
    const refreshed = await refreshSessionTokenIfNeeded(active, {
      force: true,
      failedAccessToken: tokenSent,
    });
    res = await doFetch(refreshed.accessToken);
  }
  return res;
}

export const SPOTIFY_CALLBACK_BRIDGE_JS = `(function () {
  var el = document.getElementById('verlune-oauth-payload');
  var parsed = null;
  if (el && el.textContent) {
    try {
      parsed = JSON.parse(el.textContent);
    } catch (e) {}
  }
  var data = parsed && parsed.data ? parsed.data : null;
  var targetOrigin = parsed && typeof parsed.targetOrigin === 'string'
    ? parsed.targetOrigin
    : window.location.origin;

  var postedToOpener = false;
  if (data) {
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(data, targetOrigin);
        postedToOpener = true;
      }
    } catch (e) {}
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        var ch = new BroadcastChannel('lyssnup_spotify_oauth');
        ch.postMessage(data);
        ch.close();
      }
    } catch (e) {}
  }

  window.setTimeout(function () {
    if (postedToOpener) {
      try {
        window.close();
      } catch (e) {}
    }
    window.setTimeout(function () {
      if (!window.closed) {
        window.location.replace('/');
      }
    }, 350);
  }, 180);
})();
`;

export function renderPopupCallbackHtml(
  payload: Record<string, unknown>,
  message: string,
  targetOrigin: string
): string {
  // Safely embed JSON inside non-executable application/json script block by escaping '<'
  const safeBridgePayload = JSON.stringify({ data: payload, targetOrigin }).replace(/</g, '\\u003c');
  const safeMsg = escapeHtml(message);
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta http-equiv="refresh" content="2;url=/" />
    <title>Verlune · Spotify Authentication</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #0d0d10;
        color: #f9fafb;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        text-align: center;
        padding: 24px;
      }
      .card {
        max-width: 380px;
        width: 100%;
        background: rgba(255,255,255,0.06);
        border: 1px solid rgba(255,255,255,0.14);
        border-radius: 20px;
        padding: 28px 24px;
      }
      h1 { font-size: 18px; margin: 0 0 8px; }
      p { font-size: 13px; color: #9ca3af; margin: 0 0 18px; line-height: 1.5; }
      .return-btn {
        display: inline-block;
        padding: 10px 18px;
        border-radius: 999px;
        background: #f9fafb;
        color: #0d0d10;
        font-size: 13px;
        font-weight: 600;
        text-decoration: none;
      }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>Spotify Connection</h1>
      <p>${safeMsg}</p>
      <a class="return-btn" href="/">Return to Verlune</a>
    </div>
    <script id="verlune-oauth-payload" type="application/json">${safeBridgePayload}</script>
    <script src="/api/spotify/callback-bridge.js" defer></script>
  </body>
</html>`;
}

export function createSpotifyRouter(): Router {
  const router = express.Router();
  router.use(verifyMutationCsrf);

  // Same-origin external callback bridge script (compliant with strict production CSP script-src 'self')
  router.get('/callback-bridge.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.status(200).send(SPOTIFY_CALLBACK_BRIDGE_JS);
  });

  // Public Spotify configuration info (no secrets exposed)
  router.get('/config', (req, res) => {
    const envClientId = (process.env.SPOTIFY_CLIENT_ID || '').trim();
    res.status(200).json({
      hasEnvClientId: Boolean(envClientId && CLIENT_ID_RE.test(envClientId)),
      redirectUri: getSpotifyRedirectUri(req),
      scopes: SPOTIFY_SCOPES.split(' '),
    });
  });

  // Build Spotify PKCE OAuth authorization URL
  router.get('/auth-url', (req, res) => {
    pruneExpiredAuthStates();
    const queryClientId = typeof req.query.clientId === 'string' ? req.query.clientId : '';
    const clientId = resolveSpotifyClientId(queryClientId);
    if (!clientId) {
      res.status(400).json({
        error:
          'Spotify Client ID is required. Set SPOTIFY_CLIENT_ID in environment secrets or enter your Spotify Client ID.',
      });
      return;
    }

    const redirectUri = getSpotifyRedirectUri(req);
    const redirectOrigin = new URL(redirectUri).origin;
    let openerOrigin = redirectOrigin;
    const reqReferer = typeof req.headers.referer === 'string' ? req.headers.referer : '';
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const candidateOrigin = reqOrigin || reqReferer;
    if (candidateOrigin) {
      try {
        const parsed = new URL(candidateOrigin);
        const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '');
        if (
          parsed.origin === redirectOrigin ||
          (reqHost && normalizeLoopbackHost(parsed.host) === normalizeLoopbackHost(reqHost))
        ) {
          openerOrigin = parsed.origin;
        }
      } catch {
        // Keep redirectOrigin fallback
      }
    }

    const state = crypto.randomBytes(24).toString('hex');
    const pollToken = crypto.randomBytes(24).toString('hex');
    const codeVerifier = crypto.randomBytes(48).toString('base64url');
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');

    const now = Date.now();
    pendingAuthStates.set(state, {
      codeVerifier,
      clientId,
      redirectUri,
      openerOrigin,
      pollToken,
      createdAt: now,
    });
    completedAuthResults.set(pollToken, {
      status: 'pending',
      createdAt: now,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      state,
      scope: SPOTIFY_SCOPES,
      code_challenge_method: 'S256',
      code_challenge: codeChallenge,
      show_dialog: 'true',
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      url: `https://accounts.spotify.com/authorize?${params.toString()}`,
      redirectUri,
      pollToken,
    });
  });

  // One-time OAuth completion handoff for contexts where cross-partition cookies or window.opener are restricted
  router.get('/auth-status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    pruneExpiredAuthStates();
    const pollToken = typeof req.query.pollToken === 'string' ? req.query.pollToken.trim() : '';
    if (!pollToken || !POLL_TOKEN_RE.test(pollToken)) {
      res.status(400).json({ error: 'Invalid pollToken' });
      return;
    }

    const entry = completedAuthResults.get(pollToken);
    if (!entry) {
      res.status(200).json({ status: 'not_found' });
      return;
    }
    if (entry.status === 'pending') {
      res.status(200).json({ status: 'pending' });
      return;
    }

    completedAuthResults.delete(pollToken);

    if (entry.status === 'error') {
      res.status(200).json({ status: 'error', error: entry.error });
      return;
    }

    const session = sessions.get(entry.sessionToken);
    if (session) {
      setSessionCookie(res, req, session);
    }
    res.status(200).json({
      status: 'success',
      sessionToken: entry.sessionToken,
      user: entry.user,
    });
  });

  // OAuth callback handler (handles both /callback and /callback/)
  const callbackHandler = async (req: Request, res: Response) => {
    pruneExpiredAuthStates();
    res.setHeader('Cache-Control', 'no-store');
    const fallbackOrigin = new URL(getSpotifyRedirectUri(req)).origin;
    const errParam = typeof req.query.error === 'string' ? req.query.error : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';

    const pending = state ? pendingAuthStates.get(state) : undefined;
    if (state) pendingAuthStates.delete(state);
    const targetOrigin = pending?.openerOrigin || fallbackOrigin;

    const recordAttemptError = (msg: string) => {
      if (pending?.pollToken) {
        completedAuthResults.set(pending.pollToken, {
          status: 'error',
          error: msg,
          createdAt: Date.now(),
        });
      }
    };

    if (errParam) {
      const msg = `Spotify authorization denied: ${errParam}`;
      recordAttemptError(msg);
      res
        .status(200)
        .type('html')
        .send(
          renderPopupCallbackHtml(
            { type: 'SPOTIFY_AUTH_ERROR', error: msg },
            `Authorization cancelled (${errParam}). You can close this window.`,
            targetOrigin
          )
        );
      return;
    }

    if (!pending || !code) {
      const msg = 'Invalid or expired Spotify login state.';
      recordAttemptError(msg);
      res
        .status(400)
        .type('html')
        .send(
          renderPopupCallbackHtml(
            { type: 'SPOTIFY_AUTH_ERROR', error: msg },
            'Login session expired or invalid. Please close this window and try again.',
            targetOrigin
          )
        );
      return;
    }

    try {
      const tokenBody = new URLSearchParams({
        client_id: pending.clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: pending.redirectUri,
        code_verifier: pending.codeVerifier,
      });

      const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody,
      });

      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        const msg = tokenJson.error_description || tokenJson.error || 'Token exchange failed';
        recordAttemptError(msg);
        res
          .status(400)
          .type('html')
          .send(
            renderPopupCallbackHtml(
              { type: 'SPOTIFY_AUTH_ERROR', error: msg },
              `Could not complete Spotify sign-in: ${msg}`,
              targetOrigin
            )
          );
        return;
      }

      const meRes = await fetch('https://api.spotify.com/v1/me', {
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          Accept: 'application/json',
        },
      });

      if (!meRes.ok) {
        const errText = await meRes.text().catch(() => '');
        const msg =
          meRes.status === 403
            ? 'Spotify returned 403. Ensure your Spotify account email is added under User Management in your Spotify Developer Dashboard and that your account meets Spotify API requirements.'
            : `Failed to fetch Spotify profile (${meRes.status}) ${errText.slice(0, 120)}`;
        recordAttemptError(msg);
        res
          .status(403)
          .type('html')
          .send(
            renderPopupCallbackHtml(
              { type: 'SPOTIFY_AUTH_ERROR', error: msg },
              msg,
              targetOrigin
            )
          );
        return;
      }

      const meJson = (await meRes.json()) as {
        id: string;
        display_name?: string;
        email?: string;
        product?: string;
        country?: string;
        images?: Array<{ url?: string }>;
      };

      const sessionId = crypto.randomBytes(32).toString('hex');
      const user: SpotifyUserSummary = {
        id: meJson.id,
        displayName: meJson.display_name || meJson.id || 'Spotify User',
        email: meJson.email,
        product: meJson.product || 'unknown',
        country: meJson.country,
        avatarUrl: meJson.images?.[0]?.url,
      };

      const session: SpotifySession = {
        sessionId,
        clientId: pending.clientId,
        accessToken: tokenJson.access_token,
        refreshToken: tokenJson.refresh_token || '',
        expiresAt: Date.now() + (tokenJson.expires_in ?? 3600) * 1000,
        user,
        createdAt: Date.now(),
        lastRefreshedAt: Date.now(),
      };
      sessions.set(sessionId, session);
      completedAuthResults.set(pending.pollToken, {
        status: 'success',
        sessionToken: sessionId,
        user,
        createdAt: Date.now(),
      });

      setSessionCookie(res, req, session);
      res
        .status(200)
        .type('html')
        .send(
          renderPopupCallbackHtml(
            {
              type: 'SPOTIFY_AUTH_SUCCESS',
              sessionToken: sessionId,
              user,
            },
            `Signed in as ${user.displayName}. Returning to Verlune...`,
            targetOrigin
          )
        );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected Spotify authentication error';
      recordAttemptError(msg);
      res
        .status(500)
        .type('html')
        .send(
          renderPopupCallbackHtml(
            { type: 'SPOTIFY_AUTH_ERROR', error: msg },
            `Authentication error: ${msg}`,
            targetOrigin
          )
        );
    }
  };

  router.get(['/callback', '/callback/'], callbackHandler);

  // Check current session
  router.get('/me', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = extractSessionId(req);
    if (!sid) {
      res.status(200).json({ connected: false, user: null });
      return;
    }
    const session = sessions.get(sid);
    if (!session) {
      res.status(200).json({ connected: false, user: null });
      return;
    }
    const prevRefreshToken = session.refreshToken;
    const needsCookiePin = !hasMatchingSessionCookie(req, session.sessionId);
    try {
      await refreshSessionTokenIfNeeded(session);
      if (needsCookiePin || session.refreshToken !== prevRefreshToken) {
        setSessionCookie(res, req, session);
      }
      res.status(200).json({
        connected: true,
        sessionToken: session.sessionId,
        user: session.user,
        tokensUpdatedAt: session.lastRefreshedAt ?? session.createdAt,
      });
    } catch (err) {
      if (isAuthRevokedError(err)) {
        clearSessionCookie(res, req);
        res.status(200).json({ connected: false, user: null });
        return;
      }
      // Transient token-endpoint failure: preserve session if access token is still alive or recoverable
      if (session.expiresAt > Date.now() || Boolean(session.refreshToken)) {
        if (needsCookiePin) {
          setSessionCookie(res, req, session);
        }
        res.status(200).json({
          connected: true,
          sessionToken: session.sessionId,
          user: session.user,
          tokensUpdatedAt: session.lastRefreshedAt ?? session.createdAt,
        });
        return;
      }
      clearSessionCookie(res, req);
      res.status(200).json({ connected: false, user: null });
    }
  });

  // Provide fresh OAuth token for Spotify Web Playback SDK (5-minute proactive refresh buffer)
  router.get('/sdk-token', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = extractSessionId(req);
    const session = sid ? sessions.get(sid) : undefined;
    if (!session) {
      res.status(401).json({ error: 'Not signed in to Spotify', authExpired: true });
      return;
    }
    const force = req.query.force === '1';
    const prevRefreshToken = session.refreshToken;
    try {
      const active = await refreshSessionTokenIfNeeded(session, {
        force,
        minRemainingMs: 5 * 60_000,
      });
      if (active.refreshToken !== prevRefreshToken) {
        setSessionCookie(res, req, active);
      }
      res.status(200).json({
        accessToken: active.accessToken,
        expiresAt: active.expiresAt,
        tokensUpdatedAt: active.lastRefreshedAt ?? active.createdAt,
      });
    } catch (err) {
      if (isAuthRevokedError(err)) {
        clearSessionCookie(res, req);
        res.status(401).json({
          error: err instanceof Error ? err.message : 'Spotify token expired',
          authExpired: true,
        });
        return;
      }
      // Transient upstream outage: return 503 without clearing credentials so SDK can retry
      const status = err instanceof SpotifyRefreshError ? err.statusCode : 503;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Temporary Spotify token refresh failure',
        authExpired: false,
      });
    }
  });

  // Disconnect Spotify session (purge bearer, cookie, and sealed session IDs)
  router.post('/logout', (req, res) => {
    const authHeader = req.headers.authorization;
    const bearer =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';
    if (bearer) {
      sessions.delete(bearer);
    }
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[COOKIE_NAME]) {
      sessions.delete(cookies[COOKIE_NAME]);
    }
    const sealed = unsealSessionPayload(cookies[SEAL_COOKIE_NAME]);
    if (sealed?.sessionId) {
      sessions.delete(sealed.sessionId);
    }
    clearSessionCookie(res, req);
    res.status(200).json({ ok: true });
  });

  // Require authenticated Spotify session for all browsing & player routes below
  const requireSession = (req: Request, res: Response): SpotifySession | null => {
    const sid = extractSessionId(req);
    const session = sid ? sessions.get(sid) : undefined;
    if (!session) {
      res.status(401).json({ error: 'Spotify sign-in required', authExpired: true });
      return null;
    }
    return session;
  };

  // Export active session tokens for authenticated user profile persistence (e.g. PocketBase)
  router.get('/session-tokens', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const prevRefreshToken = session.refreshToken;
    try {
      const active = await refreshSessionTokenIfNeeded(session);
      if (active.refreshToken !== prevRefreshToken) {
        setSessionCookie(res, req, active);
      }
      res.status(200).json({
        accessToken: active.accessToken,
        refreshToken: active.refreshToken,
        expiresAt: active.expiresAt,
        clientId: active.clientId,
        tokensUpdatedAt: active.lastRefreshedAt ?? active.createdAt,
      });
    } catch (err) {
      if (isAuthRevokedError(err)) {
        clearSessionCookie(res, req);
        res.status(401).json({ error: 'Spotify credentials expired', authExpired: true });
        return;
      }
      // Return current credentials if refresh failed transiently
      res.status(200).json({
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        expiresAt: session.expiresAt,
        clientId: session.clientId,
        tokensUpdatedAt: session.lastRefreshedAt ?? session.createdAt,
      });
    }
  });

  // Restore a saved Spotify session from authenticated user storage after validation against Spotify
  router.post('/restore-session', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as {
      accessToken?: unknown;
      refreshToken?: unknown;
      expiresAt?: unknown;
      clientId?: unknown;
    } | undefined;

    const accessToken = typeof body?.accessToken === 'string' ? body.accessToken.trim() : '';
    const refreshToken = typeof body?.refreshToken === 'string' ? body.refreshToken.trim() : '';
    const rawExpiresAt = Number(body?.expiresAt);
    const expiresAt = Number.isFinite(rawExpiresAt) ? rawExpiresAt : 0;
    const requestedClientId = typeof body?.clientId === 'string' ? body.clientId.trim() : '';
    const clientId = resolveSpotifyClientId(requestedClientId);

    if (
      !accessToken ||
      !refreshToken ||
      accessToken.length > 4096 ||
      refreshToken.length > 4096
    ) {
      res.status(400).json({ error: 'Valid Spotify accessToken and refreshToken are required' });
      return;
    }

    if (!clientId) {
      res.status(400).json({
        error: 'Spotify Client ID is required to restore session.',
      });
      return;
    }

    const tempSession: SpotifySession = {
      sessionId: crypto.randomBytes(32).toString('hex'),
      clientId,
      accessToken,
      refreshToken,
      expiresAt,
      user: {
        id: 'restoring',
        displayName: 'Spotify User',
        product: 'unknown',
      },
      createdAt: Date.now(),
      lastRefreshedAt: Date.now(),
    };

    try {
      await refreshSessionTokenIfNeeded(tempSession, { minRemainingMs: 5 * 60_000 });
      let meRes = await fetch('https://api.spotify.com/v1/me', {
        headers: {
          Authorization: `Bearer ${tempSession.accessToken}`,
          Accept: 'application/json',
        },
      });
      if (meRes.status === 401) {
        await refreshSessionTokenIfNeeded(tempSession, {
          force: true,
          failedAccessToken: tempSession.accessToken,
        });
        meRes = await fetch('https://api.spotify.com/v1/me', {
          headers: {
            Authorization: `Bearer ${tempSession.accessToken}`,
            Accept: 'application/json',
          },
        });
      }

      if (!meRes.ok) {
        const isAuthFail = meRes.status === 401 || meRes.status === 403;
        res.status(isAuthFail ? 401 : 502).json({
          error: `Saved Spotify session could not be verified (${meRes.status})`,
          authExpired: isAuthFail,
        });
        return;
      }

      const meJson = (await meRes.json()) as {
        id: string;
        display_name?: string;
        email?: string;
        product?: string;
        country?: string;
        images?: Array<{ url?: string }>;
      };

      const user: SpotifyUserSummary = {
        id: meJson.id,
        displayName: meJson.display_name || meJson.id || 'Spotify User',
        email: meJson.email,
        product: meJson.product || 'unknown',
        country: meJson.country,
        avatarUrl: meJson.images?.[0]?.url,
      };

      tempSession.user = user;
      sessions.set(tempSession.sessionId, tempSession);
      setSessionCookie(res, req, tempSession);

      res.status(200).json({
        connected: true,
        sessionToken: tempSession.sessionId,
        user,
        tokens: {
          accessToken: tempSession.accessToken,
          refreshToken: tempSession.refreshToken,
          expiresAt: tempSession.expiresAt,
          clientId: tempSession.clientId,
        },
        tokensUpdatedAt: tempSession.lastRefreshedAt ?? tempSession.createdAt,
      });
    } catch (err) {
      if (err instanceof SpotifyRefreshError) {
        res.status(err.statusCode).json({
          error: err.message,
          authExpired: err.isAuthRevoked,
        });
        return;
      }
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to verify saved Spotify session',
        authExpired: false,
      });
    }
  });

  const respondSpotifyProxyError = (
    req: Request,
    res: Response,
    err: unknown,
    fallbackMessage: string
  ): void => {
    if (err instanceof SpotifyRefreshError) {
      if (err.isAuthRevoked) {
        clearSessionCookie(res, req);
      }
      res.status(err.statusCode).json({
        error: err.message,
        authExpired: err.isAuthRevoked,
      });
      return;
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : fallbackMessage,
    });
  };

  // Browse user library sections
  router.get('/library', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const section = typeof req.query.section === 'string' ? req.query.section : 'saved-tracks';
    const rawOffset = Number(req.query.offset);
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(50, Math.floor(rawLimit)))
      : 30;
    const rawTimeRange = typeof req.query.timeRange === 'string' ? req.query.timeRange : 'medium_term';
    const timeRange =
      rawTimeRange === 'short_term' || rawTimeRange === 'long_term'
        ? rawTimeRange
        : 'medium_term';
    const rawAfter = typeof req.query.after === 'string' ? req.query.after.trim() : '';
    const after = rawAfter && SPOTIFY_ID_RE.test(rawAfter) ? rawAfter : '';

    let endpoint: string;
    switch (section) {
      case 'saved-tracks':
        endpoint = `/me/tracks?limit=${limit}&offset=${offset}`;
        break;
      case 'saved-albums':
        endpoint = `/me/albums?limit=${limit}&offset=${offset}`;
        break;
      case 'playlists':
        endpoint = `/me/playlists?limit=${limit}&offset=${offset}`;
        break;
      case 'recently-played':
        endpoint = `/me/player/recently-played?limit=${limit}`;
        break;
      case 'top-tracks':
        endpoint = `/me/top/tracks?limit=${limit}&offset=${offset}&time_range=${timeRange}`;
        break;
      case 'top-artists':
        endpoint = `/me/top/artists?limit=${limit}&offset=${offset}&time_range=${timeRange}`;
        break;
      case 'followed-artists':
        endpoint = `/me/following?type=artist&limit=${limit}${after ? `&after=${encodeURIComponent(after)}` : ''}`;
        break;
      case 'saved-shows':
        endpoint = `/me/shows?limit=${limit}&offset=${offset}`;
        break;
      case 'saved-episodes':
        endpoint = `/me/episodes?limit=${limit}&offset=${offset}`;
        break;
      default:
        res.status(400).json({ error: 'Unsupported Spotify library section' });
        return;
    }

    try {
      const apiRes = await spotifyApiFetch(session, endpoint);
      const data = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) {
        res.status(apiRes.status).json(data);
        return;
      }
      res.status(200).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load Spotify library',
      });
    }
  });

  const parseSpotifyIdList = (raw: unknown, maxCount = 40): string[] => {
    const items = Array.isArray(raw)
      ? raw
      : typeof raw === 'string'
        ? raw.split(',')
        : [];
    const unique = new Set<string>();
    for (const item of items) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (SPOTIFY_ID_RE.test(trimmed)) {
        unique.add(trimmed);
        if (unique.size >= maxCount) break;
      }
    }
    return Array.from(unique);
  };

  // Check whether tracks / albums / artists / shows are saved or followed in the user's Spotify library
  router.get('/library/contains', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const type = typeof req.query.type === 'string' ? req.query.type : '';
    const ids = parseSpotifyIdList(req.query.ids, 40);
    if (ids.length === 0) {
      res.status(200).json({ map: {} });
      return;
    }

    const joined = ids.map((id) => encodeURIComponent(id)).join(',');
    let endpoint = '';
    if (type === 'tracks') {
      endpoint = `/me/tracks/contains?ids=${joined}`;
    } else if (type === 'albums') {
      endpoint = `/me/albums/contains?ids=${joined}`;
    } else if (type === 'artists') {
      endpoint = `/me/following/contains?type=artist&ids=${joined}`;
    } else if (type === 'shows') {
      endpoint = `/me/shows/contains?ids=${joined}`;
    } else {
      res.status(400).json({ error: 'Unsupported contains type' });
      return;
    }

    try {
      const apiRes = await spotifyApiFetch(session, endpoint);
      if (!apiRes.ok) {
        res.status(200).json({ map: {}, insufficientScope: apiRes.status === 403 });
        return;
      }
      const flags = (await apiRes.json().catch(() => [])) as unknown;
      const map: Record<string, boolean> = {};
      if (Array.isArray(flags)) {
        ids.forEach((id, idx) => {
          map[id] = Boolean(flags[idx]);
        });
      }
      res.status(200).json({ map });
    } catch {
      res.status(200).json({ map: {} });
    }
  });

  const handleLibraryMutation = async (
    req: Request,
    res: Response,
    kind: 'tracks' | 'albums' | 'following' | 'shows',
    method: 'PUT' | 'DELETE'
  ) => {
    const session = requireSession(req, res);
    if (!session) return;

    const body = (req.body || {}) as { ids?: unknown };
    const ids = parseSpotifyIdList(body.ids ?? req.query.ids, 40);
    if (ids.length === 0) {
      res.status(400).json({ error: 'At least one valid Spotify ID is required' });
      return;
    }

    const joined = ids.map((id) => encodeURIComponent(id)).join(',');
    const endpoint =
      kind === 'tracks'
        ? `/me/tracks?ids=${joined}`
        : kind === 'albums'
          ? `/me/albums?ids=${joined}`
          : kind === 'following'
            ? `/me/following?type=artist&ids=${joined}`
            : `/me/shows?ids=${joined}`;

    try {
      const apiRes = await spotifyApiFetch(session, endpoint, { method });
      if (apiRes.ok || apiRes.status === 204) {
        res.status(200).json({ ok: true, ids });
        return;
      }
      const data = (await apiRes.json().catch(() => ({}))) as {
        error?: { message?: string } | string;
      };
      const rawMsg =
        typeof data.error === 'string' ? data.error : data.error?.message || '';
      const insufficientScope =
        apiRes.status === 403 && /scope|permission|insufficient/i.test(rawMsg || 'scope');
      res.status(apiRes.status).json({
        error: insufficientScope
          ? 'Additional Spotify permissions are needed. Sign out and sign back in once to enable Spotify library sync.'
          : rawMsg || `Spotify library update failed (${apiRes.status})`,
        insufficientScope,
      });
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to update Spotify library');
    }
  };

  router.put('/library/tracks', (req, res) => void handleLibraryMutation(req, res, 'tracks', 'PUT'));
  router.delete('/library/tracks', (req, res) => void handleLibraryMutation(req, res, 'tracks', 'DELETE'));
  router.put('/library/albums', (req, res) => void handleLibraryMutation(req, res, 'albums', 'PUT'));
  router.delete('/library/albums', (req, res) => void handleLibraryMutation(req, res, 'albums', 'DELETE'));
  router.put('/library/following', (req, res) => void handleLibraryMutation(req, res, 'following', 'PUT'));
  router.delete('/library/following', (req, res) => void handleLibraryMutation(req, res, 'following', 'DELETE'));
  router.put('/library/shows', (req, res) => void handleLibraryMutation(req, res, 'shows', 'PUT'));
  router.delete('/library/shows', (req, res) => void handleLibraryMutation(req, res, 'shows', 'DELETE'));

  // Album detail + tracks
  router.get('/albums/:id/tracks', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const albumId = req.params.id;
    if (!SPOTIFY_ID_RE.test(albumId)) {
      res.status(400).json({ error: 'Invalid Spotify album ID' });
      return;
    }

    try {
      const apiRes = await spotifyApiFetch(session, `/albums/${encodeURIComponent(albumId)}`);
      const data = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) {
        res.status(apiRes.status).json(data);
        return;
      }
      res.status(200).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load Spotify album',
      });
    }
  });

  // Playlist items (handles 2026 /items, /tracks fallback, and non-owned Dev Mode 403 cleanly)
  router.get('/playlists/:id/tracks', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const playlistId = req.params.id;
    if (!SPOTIFY_ID_RE.test(playlistId)) {
      res.status(400).json({ error: 'Invalid Spotify playlist ID' });
      return;
    }

    const rawOffset = Number(req.query.offset);
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(50, Math.floor(rawLimit)))
      : 50;

    try {
      let apiRes = await spotifyApiFetch(
        session,
        `/playlists/${encodeURIComponent(playlistId)}/items?limit=${limit}&offset=${offset}`
      );
      if (apiRes.status === 404 || apiRes.status === 403) {
        const legacyRes = await spotifyApiFetch(
          session,
          `/playlists/${encodeURIComponent(playlistId)}/tracks?limit=${limit}&offset=${offset}`
        );
        if (legacyRes.ok || (apiRes.status === 404 && legacyRes.status !== 404)) {
          apiRes = legacyRes;
        }
      }

      if (apiRes.status === 403 && offset === 0) {
        const plRes = await spotifyApiFetch(
          session,
          `/playlists/${encodeURIComponent(playlistId)}`
        );
        if (plRes.ok) {
          const plData = (await plRes.json().catch(() => ({}))) as {
            tracks?: { items?: unknown[]; total?: number; next?: string | null };
            items?: { items?: unknown[]; total?: number; next?: string | null };
          };
          const nested = plData.items?.items ? plData.items : plData.tracks;
          if (nested && Array.isArray(nested.items)) {
            res.status(200).json({
              items: nested.items,
              total: nested.total ?? nested.items.length,
              next: nested.next ?? null,
              restricted: false,
            });
            return;
          }
        }
      }

      if (apiRes.status === 403) {
        res.status(200).json({
          items: [],
          total: 0,
          next: null,
          restricted: true,
        });
        return;
      }

      const data = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) {
        res.status(apiRes.status).json(data);
        return;
      }
      res.status(200).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load Spotify playlist tracks',
      });
    }
  });

  // Create a playlist in the user's Spotify account
  router.post('/playlists', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const body = (req.body || {}) as {
      name?: unknown;
      description?: unknown;
      isPublic?: unknown;
    };
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 300) : '';
    const isPublic = typeof body.isPublic === 'boolean' ? body.isPublic : false;

    if (!name) {
      res.status(400).json({ error: 'Playlist name is required' });
      return;
    }

    try {
      const payload = JSON.stringify({
        name,
        description,
        public: isPublic,
      });
      let apiRes = await spotifyApiFetch(
        session,
        `/users/${encodeURIComponent(session.user.id)}/playlists`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        }
      );
      if (apiRes.status === 404) {
        apiRes = await spotifyApiFetch(session, '/me/playlists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        });
      }
      const data = (await apiRes.json().catch(() => ({}))) as {
        error?: { message?: string } | string;
      };
      if (!apiRes.ok) {
        const rawMsg =
          typeof data.error === 'string' ? data.error : data.error?.message || '';
        const insufficientScope =
          apiRes.status === 403 && /scope|permission|insufficient/i.test(rawMsg || 'scope');
        res.status(apiRes.status).json({
          error: insufficientScope
            ? 'Playlist write permission required. Sign out and sign back in once to create Spotify playlists.'
            : rawMsg || `Failed to create Spotify playlist (${apiRes.status})`,
          insufficientScope,
        });
        return;
      }
      res.status(201).json(data);
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to create Spotify playlist');
    }
  });

  // Add tracks/episodes to an owned or collaborative Spotify playlist
  router.post('/playlists/:id/tracks', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const playlistId = req.params.id;
    if (!SPOTIFY_ID_RE.test(playlistId)) {
      res.status(400).json({ error: 'Invalid Spotify playlist ID' });
      return;
    }

    const body = (req.body || {}) as { uris?: unknown };
    const uris = Array.isArray(body.uris)
      ? body.uris.filter((u): u is string => typeof u === 'string' && SPOTIFY_URI_RE.test(u)).slice(0, 50)
      : [];
    if (uris.length === 0) {
      res.status(400).json({ error: 'At least one valid Spotify track or episode URI is required' });
      return;
    }

    try {
      const payload = JSON.stringify({ uris });
      let apiRes = await spotifyApiFetch(
        session,
        `/playlists/${encodeURIComponent(playlistId)}/items`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        }
      );
      if (apiRes.status === 404 || apiRes.status === 403) {
        const legacyRes = await spotifyApiFetch(
          session,
          `/playlists/${encodeURIComponent(playlistId)}/tracks`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
          }
        );
        if (legacyRes.ok || apiRes.status === 404) {
          apiRes = legacyRes;
        }
      }
      const data = (await apiRes.json().catch(() => ({}))) as {
        error?: { message?: string } | string;
      };
      if (!apiRes.ok) {
        const rawMsg =
          typeof data.error === 'string' ? data.error : data.error?.message || '';
        const insufficientScope =
          apiRes.status === 403 && /scope|permission|insufficient/i.test(rawMsg || '');
        res.status(apiRes.status).json({
          error: insufficientScope
            ? 'Playlist write permission required. Sign out and sign back in once to edit playlists.'
            : rawMsg || `Failed to add items to playlist (${apiRes.status})`,
          insufficientScope,
        });
        return;
      }
      res.status(200).json({ ok: true, ...data });
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to add tracks to Spotify playlist');
    }
  });

  // Remove tracks/episodes from an owned or collaborative Spotify playlist
  router.delete('/playlists/:id/tracks', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const playlistId = req.params.id;
    if (!SPOTIFY_ID_RE.test(playlistId)) {
      res.status(400).json({ error: 'Invalid Spotify playlist ID' });
      return;
    }

    const body = (req.body || {}) as { uris?: unknown };
    const uris = Array.isArray(body.uris)
      ? body.uris.filter((u): u is string => typeof u === 'string' && SPOTIFY_URI_RE.test(u)).slice(0, 50)
      : [];
    if (uris.length === 0) {
      res.status(400).json({ error: 'At least one valid Spotify URI is required' });
      return;
    }

    try {
      let apiRes = await spotifyApiFetch(
        session,
        `/playlists/${encodeURIComponent(playlistId)}/items`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: uris.map((uri) => ({ uri })) }),
        }
      );
      if (apiRes.status === 404 || apiRes.status === 400 || apiRes.status === 403) {
        const legacyRes = await spotifyApiFetch(
          session,
          `/playlists/${encodeURIComponent(playlistId)}/tracks`,
          {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tracks: uris.map((uri) => ({ uri })) }),
          }
        );
        if (legacyRes.ok || apiRes.status === 404) {
          apiRes = legacyRes;
        }
      }
      const data = (await apiRes.json().catch(() => ({}))) as {
        error?: { message?: string } | string;
      };
      if (!apiRes.ok) {
        const rawMsg =
          typeof data.error === 'string' ? data.error : data.error?.message || '';
        const insufficientScope =
          apiRes.status === 403 && /scope|permission|insufficient/i.test(rawMsg || '');
        res.status(apiRes.status).json({
          error: insufficientScope
            ? 'Playlist write permission required. Sign out and sign back in once to edit playlists.'
            : rawMsg || `Failed to remove items from playlist (${apiRes.status})`,
          insufficientScope,
        });
        return;
      }
      res.status(200).json({ ok: true, ...data });
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to remove tracks from Spotify playlist');
    }
  });

  // Browse new releases (supports offset pagination + fallback cleanly if restricted in Dev Mode)
  router.get('/browse/new-releases', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const rawOffset = Number(req.query.offset);
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(30, Math.floor(rawLimit)))
      : 20;

    try {
      const apiRes = await spotifyApiFetch(
        session,
        `/browse/new-releases?limit=${limit}&offset=${offset}`
      );
      if (apiRes.ok) {
        const data = await apiRes.json().catch(() => ({}));
        res.status(200).json(data);
        return;
      }
      if (apiRes.status === 403 || apiRes.status === 404 || apiRes.status === 400) {
        const year = new Date().getFullYear();
        const searchParams = new URLSearchParams({
          q: `tag:new year:${year}`,
          type: 'album',
          limit: '10',
          offset: String(offset),
        });
        const fallbackRes = await spotifyApiFetch(session, `/search?${searchParams.toString()}`);
        const fallbackData = await fallbackRes.json().catch(() => ({}));
        if (fallbackRes.ok) {
          res.status(200).json(fallbackData);
          return;
        }
      }
      const errData = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(errData);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load Spotify new releases',
      });
    }
  });

  // Browse all Spotify categories (up to 50 official categories)
  router.get('/browse/categories', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(50, Math.floor(rawLimit)))
      : 50;

    try {
      const apiRes = await spotifyApiFetch(session, `/browse/categories?limit=${limit}`);
      if (apiRes.ok) {
        const data = await apiRes.json().catch(() => ({}));
        res.status(200).json(data);
        return;
      }
      res.status(200).json({ categories: { items: [] }, fallback: true });
    } catch {
      res.status(200).json({ categories: { items: [] }, fallback: true });
    }
  });

  // Browse playlists/content for a category (supports offset pagination + /search fallback for Dev Mode)
  router.get('/browse/categories/:id/playlists', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const categoryId = req.params.id;
    if (!SPOTIFY_ID_RE.test(categoryId) && !/^[a-zA-Z0-9_-]{1,64}$/.test(categoryId)) {
      res.status(400).json({ error: 'Invalid category ID' });
      return;
    }
    const rawOffset = Number(req.query.offset);
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const queryHint =
      typeof req.query.q === 'string' && req.query.q.trim()
        ? req.query.q.trim().slice(0, 80)
        : categoryId.replace(/[-_]/g, ' ');

    try {
      const [catRes, searchRes] = await Promise.all([
        offset === 0
          ? spotifyApiFetch(
              session,
              `/browse/categories/${encodeURIComponent(categoryId)}/playlists?limit=20&offset=${offset}`
            )
          : Promise.resolve(null),
        spotifyApiFetch(
          session,
          `/search?${new URLSearchParams({
            q: queryHint,
            type: 'track,album,playlist',
            limit: '10',
            offset: String(offset),
          }).toString()}`
        ),
      ]);

      const catData =
        catRes && catRes.ok
          ? ((await catRes.json().catch(() => ({}))) as {
              playlists?: { items?: unknown[]; next?: string | null };
            })
          : {};
      const searchData = searchRes.ok
        ? ((await searchRes.json().catch(() => ({}))) as {
            tracks?: { items?: unknown[]; next?: string | null };
            albums?: { items?: unknown[]; next?: string | null };
            playlists?: { items?: unknown[]; next?: string | null };
          })
        : {};

      const mergedPlaylists =
        catData.playlists?.items && catData.playlists.items.length > 0
          ? catData.playlists
          : searchData.playlists;

      res.status(200).json({
        playlists: mergedPlaylists ?? { items: [], next: null },
        albums: searchData.albums ?? { items: [], next: null },
        tracks: searchData.tracks ?? { items: [], next: null },
        hasMore: Boolean(
          searchData.tracks?.next || searchData.albums?.next || searchData.playlists?.next
        ),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load category content',
      });
    }
  });

  // Artist profile, top tracks, discography, follow status, and artist playlists
  router.get('/artists/:id', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const artistId = req.params.id;
    if (!SPOTIFY_ID_RE.test(artistId)) {
      res.status(400).json({ error: 'Invalid Spotify artist ID' });
      return;
    }

    const nameHint = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 100) : '';

    try {
      const [artistRes, albumsResInitial, topTracksRes, followRes] = await Promise.all([
        spotifyApiFetch(session, `/artists/${encodeURIComponent(artistId)}`),
        spotifyApiFetch(
          session,
          `/artists/${encodeURIComponent(artistId)}/albums?include_groups=album,single,compilation,appears_on&limit=20`
        ),
        spotifyApiFetch(session, `/artists/${encodeURIComponent(artistId)}/top-tracks`),
        spotifyApiFetch(
          session,
          `/me/following/contains?type=artist&ids=${encodeURIComponent(artistId)}`
        ).catch(() => null),
      ]);

      let albumsRes = albumsResInitial;
      if (albumsRes.status === 400) {
        albumsRes = await spotifyApiFetch(
          session,
          `/artists/${encodeURIComponent(artistId)}/albums?include_groups=album,single,compilation,appears_on&limit=10`
        );
      }

      const artistData = artistRes.ok
        ? ((await artistRes.json().catch(() => null)) as { name?: string } | null)
        : null;
      const albumsData = albumsRes.ok
        ? ((await albumsRes.json().catch(() => ({}))) as {
            items?: unknown[];
            next?: string | null;
            total?: number;
          })
        : { items: [], next: null, total: 0 };

      let isFollowing = false;
      if (followRes && followRes.ok) {
        const flags = (await followRes.json().catch(() => [])) as unknown;
        if (Array.isArray(flags)) isFollowing = Boolean(flags[0]);
      }

      let topTracksList: unknown[] = [];
      if (topTracksRes.ok) {
        const topJson = (await topTracksRes.json().catch(() => ({}))) as { tracks?: unknown[] };
        topTracksList = topJson.tracks || [];
      }

      const resolvedArtistName = artistData?.name || nameHint;
      let artistPlaylists: unknown[] = [];

      if (resolvedArtistName) {
        const needTracksOrAlbums = topTracksList.length === 0 || !albumsData.items?.length;
        const searchTypes = needTracksOrAlbums ? 'track,album,playlist' : 'playlist';
        const searchParams = new URLSearchParams({
          q: needTracksOrAlbums ? `artist:"${resolvedArtistName}"` : `"This Is ${resolvedArtistName}" OR "${resolvedArtistName}"`,
          type: searchTypes,
          limit: '10',
        });
        const fallbackSearch = await spotifyApiFetch(session, `/search?${searchParams.toString()}`);
        if (fallbackSearch.ok) {
          const searchJson = (await fallbackSearch.json().catch(() => ({}))) as {
            tracks?: { items?: unknown[] };
            albums?: { items?: unknown[] };
            playlists?: { items?: unknown[] };
          };
          if (topTracksList.length === 0) {
            topTracksList = searchJson.tracks?.items || [];
          }
          if ((!albumsData.items || albumsData.items.length === 0) && searchJson.albums?.items) {
            albumsData.items = searchJson.albums.items;
          }
          artistPlaylists = searchJson.playlists?.items || [];
        }
      }

      res.status(200).json({
        artist: artistData,
        tracks: topTracksList,
        albums: albumsData.items || [],
        albumsHasMore: Boolean(albumsData.next),
        albumsTotal: albumsData.total ?? (albumsData.items?.length || 0),
        playlists: artistPlaylists,
        isFollowing,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load Spotify artist',
      });
    }
  });

  // Paginated artist discography filtered by release group (album, single, compilation, appears_on)
  router.get('/artists/:id/albums', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const artistId = req.params.id;
    if (!SPOTIFY_ID_RE.test(artistId)) {
      res.status(400).json({ error: 'Invalid Spotify artist ID' });
      return;
    }

    const rawOffset = Number(req.query.offset);
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(50, Math.floor(rawLimit)))
      : 20;

    const allowedGroups = new Set(['album', 'single', 'compilation', 'appears_on']);
    const rawGroups =
      typeof req.query.includeGroups === 'string'
        ? req.query.includeGroups
        : 'album,single,compilation,appears_on';
    const filteredGroups = rawGroups
      .split(',')
      .map((g) => g.trim())
      .filter((g) => allowedGroups.has(g));
    const includeGroups =
      filteredGroups.length > 0 ? filteredGroups.join(',') : 'album,single,compilation,appears_on';

    try {
      let apiRes = await spotifyApiFetch(
        session,
        `/artists/${encodeURIComponent(artistId)}/albums?include_groups=${encodeURIComponent(includeGroups)}&limit=${limit}&offset=${offset}`
      );
      if (apiRes.status === 400 && limit > 10) {
        apiRes = await spotifyApiFetch(
          session,
          `/artists/${encodeURIComponent(artistId)}/albums?include_groups=${encodeURIComponent(includeGroups)}&limit=10&offset=${offset}`
        );
      }
      const data = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) {
        res.status(apiRes.status).json(data);
        return;
      }
      res.status(200).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load artist discography',
      });
    }
  });

  // Show (Podcast) detail + paginated episodes
  router.get('/shows/:id', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const showId = req.params.id;
    if (!SPOTIFY_ID_RE.test(showId)) {
      res.status(400).json({ error: 'Invalid Spotify show ID' });
      return;
    }

    const rawOffset = Number(req.query.offset);
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(50, Math.floor(rawLimit)))
      : 20;

    try {
      const [showRes, episodesResInitial, savedCheckRes] = await Promise.all([
        offset === 0
          ? spotifyApiFetch(session, `/shows/${encodeURIComponent(showId)}`)
          : Promise.resolve(null),
        spotifyApiFetch(
          session,
          `/shows/${encodeURIComponent(showId)}/episodes?limit=${limit}&offset=${offset}`
        ),
        offset === 0
          ? spotifyApiFetch(
              session,
              `/me/shows/contains?ids=${encodeURIComponent(showId)}`
            ).catch(() => null)
          : Promise.resolve(null),
      ]);

      let episodesRes = episodesResInitial;
      if (episodesRes.status === 400 && limit > 10) {
        episodesRes = await spotifyApiFetch(
          session,
          `/shows/${encodeURIComponent(showId)}/episodes?limit=10&offset=${offset}`
        );
      }

      const showData =
        showRes && showRes.ok ? await showRes.json().catch(() => null) : null;
      const episodesData = episodesRes.ok
        ? await episodesRes.json().catch(() => ({ items: [], next: null, total: 0 }))
        : { items: [], next: null, total: 0 };

      let isSaved = false;
      if (savedCheckRes && savedCheckRes.ok) {
        const flags = (await savedCheckRes.json().catch(() => [])) as unknown;
        if (Array.isArray(flags)) isSaved = Boolean(flags[0]);
      }

      res.status(200).json({
        show: showData,
        episodes: episodesData,
        isSaved,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load Spotify show',
      });
    }
  });

  // Catalogue search including tracks, albums, playlists, artists, shows, and episodes
  router.get('/search', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.status(400).json({ error: 'Search query is required' });
      return;
    }
    const rawOffset = Number(req.query.offset);
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const allowedTypes = new Set(['track', 'album', 'playlist', 'artist', 'show', 'episode']);
    const rawType =
      typeof req.query.type === 'string'
        ? req.query.type
        : 'track,album,playlist,artist,show,episode';
    const filteredTypes = rawType
      .split(',')
      .map((t) => t.trim())
      .filter((t) => allowedTypes.has(t));
    const typesParam = filteredTypes.length > 0 ? filteredTypes.join(',') : 'track,album,playlist';

    const params = new URLSearchParams({
      q: q.slice(0, 120),
      type: typesParam,
      limit: '10',
      offset: String(offset),
    });

    try {
      const apiRes = await spotifyApiFetch(session, `/search?${params.toString()}`);
      const data = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) {
        res.status(apiRes.status).json(data);
        return;
      }
      res.status(200).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Spotify search failed',
      });
    }
  });

  // List Spotify Connect devices
  router.get('/devices', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    const prevRefreshToken = session.refreshToken;
    try {
      const apiRes = await spotifyApiFetch(session, '/me/player/devices');
      if (session.refreshToken !== prevRefreshToken) {
        setSessionCookie(res, req, session);
      }
      const data = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) {
        res.status(apiRes.status).json(data);
        return;
      }
      res.status(200).json(data);
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to list Spotify Connect devices');
    }
  });

  // Get current playback state
  router.get('/player', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    const prevRefreshToken = session.refreshToken;
    try {
      const apiRes = await spotifyApiFetch(session, '/me/player');
      if (session.refreshToken !== prevRefreshToken) {
        setSessionCookie(res, req, session);
      }
      if (apiRes.status === 204) {
        res.status(200).json({ active: false, state: null });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) {
        res.status(apiRes.status).json(data);
        return;
      }
      res.status(200).json({ active: true, state: data });
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to read Spotify playback state');
    }
  });

  // Compact track loudness timeline from Spotify Audio Analysis (returns 404/403 gracefully if restricted)
  router.get('/audio-analysis/:id', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    const trackId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9]{1,64}$/.test(trackId)) {
      res.status(400).json({ error: 'Invalid Spotify track ID' });
      return;
    }
    try {
      const apiRes = await spotifyApiFetch(
        session,
        `/audio-analysis/${encodeURIComponent(trackId)}`
      );
      if (!apiRes.ok) {
        res.status(apiRes.status).json({ available: false });
        return;
      }
      const raw = (await apiRes.json().catch(() => null)) as {
        track?: { tempo?: number; loudness?: number; duration?: number };
        segments?: Array<{
          start?: number;
          loudness_start?: number;
          loudness_max?: number;
        }>;
      } | null;

      const segments = Array.isArray(raw?.segments) ? raw.segments : [];
      // Downsample to <= ~600 points (~0.35s resolution) to keep payload tiny & fast
      const minStepSec = segments.length > 600 ? (raw?.track?.duration || 240) / 600 : 0.18;
      const timeline: Array<{ t: number; db: number; peakDb: number }> = [];
      let lastT = -1;
      for (const seg of segments) {
        const t = typeof seg.start === 'number' && Number.isFinite(seg.start) ? seg.start : -1;
        if (t < 0) continue;
        if (lastT >= 0 && t - lastT < minStepSec) continue;
        const db =
          typeof seg.loudness_start === 'number' && Number.isFinite(seg.loudness_start)
            ? Math.max(-60, Math.min(0, seg.loudness_start))
            : -24;
        const peakDb =
          typeof seg.loudness_max === 'number' && Number.isFinite(seg.loudness_max)
            ? Math.max(db, Math.min(0, seg.loudness_max))
            : db;
        timeline.push({
          t: Math.round(t * 100) / 100,
          db: Math.round(db * 10) / 10,
          peakDb: Math.round(peakDb * 10) / 10,
        });
        lastT = t;
      }

      res.status(200).json({
        available: timeline.length >= 4,
        tempo: raw?.track?.tempo,
        loudnessDb: raw?.track?.loudness,
        timeline,
      });
    } catch {
      res.status(502).json({ available: false });
    }
  });

  // Start / Resume playback on target device
  router.put('/player/play', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const body = (req.body || {}) as {
      deviceId?: string;
      uris?: string[];
      contextUri?: string;
      positionMs?: number;
      offsetUri?: string;
    };

    const query = new URLSearchParams();
    if (typeof body.deviceId === 'string' && SPOTIFY_ID_RE.test(body.deviceId)) {
      query.set('device_id', body.deviceId);
    }

    const payload: Record<string, unknown> = {};
    if (Array.isArray(body.uris)) {
      const safeUris = body.uris.filter((u) => typeof u === 'string' && SPOTIFY_URI_RE.test(u));
      if (safeUris.length > 0) payload.uris = safeUris.slice(0, 50);
    }
    if (typeof body.contextUri === 'string' && SPOTIFY_URI_RE.test(body.contextUri)) {
      payload.context_uri = body.contextUri;
    }
    if (typeof body.offsetUri === 'string' && SPOTIFY_URI_RE.test(body.offsetUri)) {
      payload.offset = { uri: body.offsetUri };
    }
    if (typeof body.positionMs === 'number' && Number.isFinite(body.positionMs) && body.positionMs >= 0) {
      payload.position_ms = Math.floor(body.positionMs);
    }

    const qs = query.toString();
    const endpoint = `/me/player/play${qs ? `?${qs}` : ''}`;

    const prevRefreshToken = session.refreshToken;
    try {
      const apiRes = await spotifyApiFetch(session, endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (session.refreshToken !== prevRefreshToken) {
        setSessionCookie(res, req, session);
      }
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to start Spotify playback');
    }
  });

  // Pause playback
  router.put('/player/pause', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const deviceId =
      typeof req.query.deviceId === 'string' && SPOTIFY_ID_RE.test(req.query.deviceId)
        ? req.query.deviceId
        : undefined;
    const endpoint = `/me/player/pause${deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : ''}`;

    const prevRefreshToken = session.refreshToken;
    try {
      const apiRes = await spotifyApiFetch(session, endpoint, { method: 'PUT' });
      if (session.refreshToken !== prevRefreshToken) {
        setSessionCookie(res, req, session);
      }
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to pause Spotify playback');
    }
  });

  // Seek playback position
  router.put('/player/seek', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const positionMs = Number(req.query.positionMs);
    if (!Number.isFinite(positionMs) || positionMs < 0) {
      res.status(400).json({ error: 'Invalid positionMs' });
      return;
    }

    const query = new URLSearchParams({ position_ms: String(Math.floor(positionMs)) });
    if (typeof req.query.deviceId === 'string' && SPOTIFY_ID_RE.test(req.query.deviceId)) {
      query.set('device_id', req.query.deviceId);
    }

    const prevRefreshToken = session.refreshToken;
    try {
      const apiRes = await spotifyApiFetch(session, `/me/player/seek?${query.toString()}`, {
        method: 'PUT',
      });
      if (session.refreshToken !== prevRefreshToken) {
        setSessionCookie(res, req, session);
      }
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to seek Spotify playback');
    }
  });

  // Set playback volume
  router.put('/player/volume', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const vol = Number(req.query.volumePercent);
    if (!Number.isFinite(vol) || vol < 0 || vol > 100) {
      res.status(400).json({ error: 'volumePercent must be between 0 and 100' });
      return;
    }

    const query = new URLSearchParams({ volume_percent: String(Math.round(vol)) });
    if (typeof req.query.deviceId === 'string' && SPOTIFY_ID_RE.test(req.query.deviceId)) {
      query.set('device_id', req.query.deviceId);
    }

    const prevRefreshToken = session.refreshToken;
    try {
      const apiRes = await spotifyApiFetch(session, `/me/player/volume?${query.toString()}`, {
        method: 'PUT',
      });
      if (session.refreshToken !== prevRefreshToken) {
        setSessionCookie(res, req, session);
      }
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to set Spotify volume');
    }
  });

  // Transfer playback to target Spotify Connect device
  router.put('/player/transfer', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const body = (req.body || {}) as { deviceId?: string; play?: boolean };
    if (typeof body.deviceId !== 'string' || !SPOTIFY_ID_RE.test(body.deviceId)) {
      res.status(400).json({ error: 'Valid deviceId is required' });
      return;
    }

    const prevRefreshToken = session.refreshToken;
    try {
      const apiRes = await spotifyApiFetch(session, '/me/player', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device_ids: [body.deviceId],
          play: Boolean(body.play),
        }),
      });
      if (session.refreshToken !== prevRefreshToken) {
        setSessionCookie(res, req, session);
      }
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to transfer Spotify playback');
    }
  });

  // Skip to next track in active Spotify context
  router.post('/player/next', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const deviceId =
      typeof req.query.deviceId === 'string' && SPOTIFY_ID_RE.test(req.query.deviceId)
        ? req.query.deviceId
        : undefined;
    const endpoint = `/me/player/next${deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : ''}`;

    const prevRefreshToken = session.refreshToken;
    try {
      const apiRes = await spotifyApiFetch(session, endpoint, { method: 'POST' });
      if (session.refreshToken !== prevRefreshToken) {
        setSessionCookie(res, req, session);
      }
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to skip to next Spotify track');
    }
  });

  // Skip to previous track in active Spotify context
  router.post('/player/previous', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const deviceId =
      typeof req.query.deviceId === 'string' && SPOTIFY_ID_RE.test(req.query.deviceId)
        ? req.query.deviceId
        : undefined;
    const endpoint = `/me/player/previous${deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : ''}`;

    const prevRefreshToken = session.refreshToken;
    try {
      const apiRes = await spotifyApiFetch(session, endpoint, { method: 'POST' });
      if (session.refreshToken !== prevRefreshToken) {
        setSessionCookie(res, req, session);
      }
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      respondSpotifyProxyError(req, res, err, 'Failed to skip to previous Spotify track');
    }
  });

  return router;
}
