import crypto from 'node:crypto';
import express, { type Request, type Response, type Router } from 'express';
import {
  normalizeMixcloudCloudcast,
  sanitizeHttpsMediaUrl,
  upgradeSoundCloudArtwork,
  type NormalizedMixcloudShow,
  type NormalizedSoundCloudItem,
} from './sourcesRoutes.ts';

export type ExternalAuthProvider = 'mixcloud' | 'soundcloud';

export interface ExternalUserSummary {
  id: string;
  username: string;
  displayName: string;
  profileUrl: string;
  avatarUrl: string;
}

interface PendingExternalAuthState {
  provider: ExternalAuthProvider;
  nonceHash: string;
  codeVerifier: string;
  redirectUri: string;
  openerOrigin: string;
  pollToken: string;
  expiresAt: number;
}

type CompletedExternalAuthResult =
  | {
      status: 'pending';
      provider: ExternalAuthProvider;
      createdAt: number;
    }
  | {
      status: 'success';
      provider: ExternalAuthProvider;
      sessionToken: string;
      user: ExternalUserSummary;
      createdAt: number;
    }
  | {
      status: 'error';
      provider: ExternalAuthProvider;
      error: string;
      createdAt: number;
    };

export interface ExternalAuthSession {
  sessionId: string;
  provider: ExternalAuthProvider;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: ExternalUserSummary;
  createdAt: number;
}

const STATE_TTL_MS = 10 * 60 * 1000;
const AUTH_RESULT_TTL_MS = 2 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const MAX_SESSIONS = 5000;
const POLL_TOKEN_RE = /^[a-f0-9]{32,96}$/;

export const OAUTH_STATE_NONCE_COOKIE = 'verlune_src_oauth_nonce';

const SESSION_COOKIE_NAMES: Record<ExternalAuthProvider, string> = {
  mixcloud: 'verlune_mixcloud_sid',
  soundcloud: 'verlune_soundcloud_sid',
};

const SEAL_COOKIE_NAMES: Record<ExternalAuthProvider, string> = {
  mixcloud: 'verlune_mixcloud_seal',
  soundcloud: 'verlune_soundcloud_seal',
};

const SESSION_SEAL_RAW =
  (process.env['EXTERNAL_SESSION_SECRET'] || process.env['SPOTIFY_SESSION_SECRET'] || '').trim() ||
  crypto.randomBytes(32).toString('hex');
const SESSION_SEAL_KEY = crypto.createHash('sha256').update(SESSION_SEAL_RAW).digest();

const globalStore = globalThis as typeof globalThis & {
  __verluneExtPendingStates?: Map<string, PendingExternalAuthState>;
  __verluneExtCompletedResults?: Map<string, CompletedExternalAuthResult>;
  __verluneExtSessions?: Map<string, ExternalAuthSession>;
  __verluneExtRefreshLocks?: Map<string, Promise<ExternalAuthSession>>;
};

const pendingStates = (globalStore.__verluneExtPendingStates ??= new Map());
const completedResults = (globalStore.__verluneExtCompletedResults ??= new Map());
const sessions = (globalStore.__verluneExtSessions ??= new Map());
const refreshLocks = (globalStore.__verluneExtRefreshLocks ??= new Map());

function isExternalProvider(value: string): value is ExternalAuthProvider {
  return value === 'mixcloud' || value === 'soundcloud';
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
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

function isLoopbackHost(host: string): boolean {
  const bare = host.replace(/^\[([^\]]+)\](:\d+)?$/, '$1').replace(/:\d+$/, '').toLowerCase();
  return bare === '127.0.0.1' || bare === 'localhost' || bare === '::1';
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = firstHeaderValue(req.headers['x-forwarded-proto']).toLowerCase();
  const xfSsl = firstHeaderValue(req.headers['x-forwarded-ssl']).toLowerCase();
  const cfVisitor = String(req.headers['cf-visitor'] || '').toLowerCase();
  const origin = String(req.headers.origin || '').toLowerCase();
  const appUrl = (process.env['APP_URL'] || '').toLowerCase();
  const host =
    firstHeaderValue(req.headers['x-forwarded-host']) || firstHeaderValue(req.headers.host);
  return (
    req.secure ||
    xfProto.includes('https') ||
    xfSsl === 'on' ||
    cfVisitor.includes('"https"') ||
    origin.startsWith('https://') ||
    (!isLoopbackHost(host) && appUrl.startsWith('https://'))
  );
}

export function getAppBaseUrl(req?: Request): string {
  if (req) {
    const reqHost =
      firstHeaderValue(req.headers['x-forwarded-host']) ||
      firstHeaderValue(req.headers.host);
    if (reqHost && !isLoopbackHost(reqHost)) {
      const proto = isHttpsRequest(req) ? 'https' : 'http';
      return `${proto}://${reqHost}`.replace(/\/+$/, '');
    }
  }
  const raw = (process.env['APP_URL'] || '').trim().replace(/\/+$/, '');
  if (raw) return raw;
  const port = Number(process.env['PORT']) || 3000;
  return `http://localhost:${port}`;
}

export function getExpectedAppOrigin(req?: Request): string {
  try {
    return new URL(getAppBaseUrl(req)).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export function getExternalRedirectUri(provider: ExternalAuthProvider, req?: Request): string {
  return `${getAppBaseUrl(req)}/api/sources/auth/${provider}/callback`;
}

export function isAllowedMutationOrigin(req: Request): boolean {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!originHeader) return false;
  if (originHeader === getExpectedAppOrigin()) return true;
  if (originHeader === getExpectedAppOrigin(req)) {
    const reqHost =
      firstHeaderValue(req.headers['x-forwarded-host']) ||
      firstHeaderValue(req.headers.host);
    if (reqHost && !isLoopbackHost(reqHost)) {
      return true;
    }
  }

  // Allow direct loopback origins on the active server port only when the request did NOT traverse a non-loopback proxy host
  const forwardedHost = firstHeaderValue(req.headers['x-forwarded-host']);
  if (forwardedHost && !isLoopbackHost(forwardedHost)) {
    return false;
  }
  const appUrlConfigured = Boolean((process.env['APP_URL'] || '').trim());
  if (appUrlConfigured && !forwardedHost) {
    // Allow direct localhost/127.0.0.1 test/dev requests to the local Node server port
    const hostHeader = firstHeaderValue(req.headers.host);
    if (hostHeader && !isLoopbackHost(hostHeader)) {
      return false;
    }
  } else if (appUrlConfigured) {
    return false;
  }

  try {
    const parsedOrigin = new URL(originHeader);
    const port = String(Number(process.env['PORT']) || 3000);
    const originPort = parsedOrigin.port || (parsedOrigin.protocol === 'https:' ? '443' : '80');
    return isLoopbackHost(parsedOrigin.host) && originPort === port;
  } catch {
    return false;
  }
}

export function getProviderCredentials(provider: ExternalAuthProvider): {
  clientId: string;
  clientSecret: string;
  configured: boolean;
} {
  if (provider === 'mixcloud') {
    const clientId = (process.env['MIXCLOUD_CLIENT_ID'] || '').trim();
    const clientSecret = (process.env['MIXCLOUD_CLIENT_SECRET'] || '').trim();
    return {
      clientId,
      clientSecret,
      configured: Boolean(clientId && clientSecret),
    };
  }
  const clientId = (process.env['SOUNDCLOUD_CLIENT_ID'] || '').trim();
  const clientSecret = (process.env['SOUNDCLOUD_CLIENT_SECRET'] || '').trim();
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
  };
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const out: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function buildUnpartitionedCookieAttrs(req: Request, maxAgeSeconds: number, cookiePath = '/'): string {
  if (isHttpsRequest(req)) {
    return `Path=${cookiePath}; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None`;
  }
  return `Path=${cookiePath}; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax`;
}

function appendSetCookie(res: Response, cookieString: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieString]);
    return;
  }
  const list = Array.isArray(existing) ? existing.map(String) : [String(existing)];
  list.push(cookieString);
  res.setHeader('Set-Cookie', list);
}

function sealSession(session: ExternalAuthSession): string | null {
  try {
    const compact: ExternalAuthSession = {
      sessionId: session.sessionId,
      provider: session.provider,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresAt: session.expiresAt,
      user: {
        id: session.user.id,
        username: session.user.username,
        displayName: session.user.displayName,
        profileUrl: session.user.profileUrl,
        avatarUrl:
          session.user.avatarUrl && session.user.avatarUrl.length <= 320
            ? session.user.avatarUrl
            : '',
      },
      createdAt: session.createdAt,
    };
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', SESSION_SEAL_KEY, iv);
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(compact), 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    const encoded = Buffer.concat([iv, tag, encrypted]).toString('base64url');
    return encoded.length <= 3600 ? encoded : null;
  } catch {
    return null;
  }
}

function unsealSession(rawToken: string | undefined): ExternalAuthSession | null {
  if (!rawToken || rawToken.length > 4000) return null;
  try {
    const raw = Buffer.from(rawToken, 'base64url');
    if (raw.byteLength < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', SESSION_SEAL_KEY, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plaintext) as Partial<ExternalAuthSession>;
    if (
      !parsed ||
      typeof parsed.sessionId !== 'string' ||
      !isExternalProvider(String(parsed.provider || '')) ||
      typeof parsed.accessToken !== 'string' ||
      typeof parsed.createdAt !== 'number' ||
      !parsed.user?.id
    ) {
      return null;
    }
    if (Date.now() - parsed.createdAt > SESSION_TTL_MS) {
      return null;
    }
    return parsed as ExternalAuthSession;
  } catch {
    return null;
  }
}

function pruneMaps(): void {
  const now = Date.now();
  for (const [k, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }
  for (const [k, entry] of completedResults.entries()) {
    const ttl = entry.status === 'pending' ? STATE_TTL_MS : AUTH_RESULT_TTL_MS;
    if (now - entry.createdAt > ttl) completedResults.delete(k);
  }
  for (const [k, s] of sessions.entries()) {
    if (now - s.createdAt > SESSION_TTL_MS) sessions.delete(k);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldest = sessions.keys().next().value;
    if (!oldest) break;
    sessions.delete(oldest);
  }
}

export function createExternalOAuthState(
  provider: ExternalAuthProvider,
  redirectUri: string,
  openerOrigin: string
): {
  state: string;
  nonce: string;
  pollToken: string;
  codeVerifier: string;
  codeChallenge: string;
} {
  pruneMaps();
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const pollToken = crypto.randomBytes(24).toString('hex');
  const codeVerifier = crypto.randomBytes(48).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

  pendingStates.set(state, {
    provider,
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    redirectUri,
    openerOrigin,
    pollToken,
    expiresAt: Date.now() + STATE_TTL_MS,
  });
  completedResults.set(pollToken, {
    status: 'pending',
    provider,
    createdAt: Date.now(),
  });

  return { state, nonce, pollToken, codeVerifier, codeChallenge };
}

export function consumeExternalOAuthState(
  provider: ExternalAuthProvider,
  incomingState: string | undefined,
  cookieNonce: string | undefined
): PendingExternalAuthState | null {
  pruneMaps();
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState); // Strictly single-use
  if (entry.provider !== provider || entry.expiresAt <= Date.now()) return null;
  if (!safeTokenEquals(entry.nonceHash, sha256Hex(cookieNonce))) {
    return null;
  }
  return entry;
}

function setProviderSessionCookies(
  res: Response,
  req: Request,
  session: ExternalAuthSession
): void {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const attrs = buildUnpartitionedCookieAttrs(req, maxAge, '/');
  appendSetCookie(
    res,
    `${SESSION_COOKIE_NAMES[session.provider]}=${encodeURIComponent(session.sessionId)}; ${attrs}`
  );
  const sealed = sealSession(session);
  if (sealed) {
    appendSetCookie(
      res,
      `${SEAL_COOKIE_NAMES[session.provider]}=${encodeURIComponent(sealed)}; ${attrs}`
    );
  }
}

function clearProviderSessionCookies(
  res: Response,
  req: Request,
  provider: ExternalAuthProvider
): void {
  const attrs = buildUnpartitionedCookieAttrs(req, 0, '/');
  appendSetCookie(res, `${SESSION_COOKIE_NAMES[provider]}=; ${attrs}`);
  appendSetCookie(res, `${SEAL_COOKIE_NAMES[provider]}=; ${attrs}`);
}

function extractProviderSession(
  req: Request,
  provider: ExternalAuthProvider
): ExternalAuthSession | null {
  const headerName = provider === 'mixcloud' ? 'x-mixcloud-session' : 'x-soundcloud-session';
  const rawHeader = req.headers[headerName];
  const headerToken = typeof rawHeader === 'string' ? rawHeader.trim() : '';
  if (headerToken) {
    const byHeader = sessions.get(headerToken);
    if (byHeader && byHeader.provider === provider) {
      return byHeader;
    }
  }

  const cookies = parseCookies(req.headers.cookie);
  const sid = cookies[SESSION_COOKIE_NAMES[provider]];
  if (sid) {
    const byCookie = sessions.get(sid);
    if (byCookie && byCookie.provider === provider) {
      return byCookie;
    }
  }

  const sealed = unsealSession(cookies[SEAL_COOKIE_NAMES[provider]]);
  if (sealed && sealed.provider === provider) {
    if (!headerToken || safeTokenEquals(headerToken, sealed.sessionId)) {
      sessions.set(sealed.sessionId, sealed);
      return sealed;
    }
  }
  return null;
}

export function getSoundCloudUserAccessToken(req: Request): string | null {
  const session = extractProviderSession(req, 'soundcloud');
  if (!session) return null;
  if (session.expiresAt > 0 && session.expiresAt <= Date.now()) {
    return null;
  }
  return session.accessToken || null;
}

export async function getValidSoundCloudUserAccessToken(req: Request): Promise<string | null> {
  const session = extractProviderSession(req, 'soundcloud');
  if (!session) return null;
  try {
    const refreshed = await refreshSoundCloudSessionIfNeeded(session);
    return refreshed.accessToken || null;
  } catch {
    return session.expiresAt > 0 && session.expiresAt <= Date.now() ? null : session.accessToken || null;
  }
}

async function refreshSoundCloudSessionIfNeeded(
  session: ExternalAuthSession
): Promise<ExternalAuthSession> {
  if (session.provider !== 'soundcloud') return session;
  if (!session.expiresAt || session.expiresAt > Date.now() + 90_000) {
    return session;
  }
  if (!session.refreshToken) {
    return session;
  }

  const lock = refreshLocks.get(session.sessionId);
  if (lock) return lock;

  const { clientId, clientSecret } = getProviderCredentials('soundcloud');
  if (!clientId || !clientSecret) return session;

  const run = (async () => {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: session.refreshToken,
    });
    const res = await fetch('https://secure.soundcloud.com/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body,
    });
    if (!res.ok) {
      if (res.status === 400 || res.status === 401) {
        sessions.delete(session.sessionId);
      }
      throw new Error(`SoundCloud session refresh failed (${res.status})`);
    }
    const tokenJson = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!tokenJson.access_token) {
      throw new Error('SoundCloud refresh response missing access_token');
    }
    session.accessToken = tokenJson.access_token;
    if (tokenJson.refresh_token) {
      session.refreshToken = tokenJson.refresh_token;
    }
    session.expiresAt = Date.now() + (tokenJson.expires_in ?? 3600) * 1000;
    return session;
  })().finally(() => {
    refreshLocks.delete(session.sessionId);
  });

  refreshLocks.set(session.sessionId, run);
  return run;
}

export const EXTERNAL_OAUTH_CALLBACK_BRIDGE_JS = `(function () {
  var el = document.getElementById('verlune-src-oauth-payload');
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

  var posted = false;
  if (data) {
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(data, targetOrigin);
        posted = true;
      }
    } catch (e) {}
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        var ch = new BroadcastChannel('verlune_external_oauth');
        ch.postMessage(data);
        ch.close();
      }
    } catch (e) {}
  }

  window.setTimeout(function () {
    if (posted) {
      try {
        window.close();
      } catch (e) {}
    }
    window.setTimeout(function () {
      if (!window.closed) {
        window.location.replace('/');
      }
    }, 350);
  }, 150);
})();
`;

function renderExternalOAuthCallbackHtml(
  providerLabel: string,
  payload: Record<string, unknown>,
  message: string,
  targetOrigin: string
): string {
  const safeJson = JSON.stringify({ data: payload, targetOrigin }).replace(/</g, '\\u003c');
  const safeMsg = escapeHtml(message);
  const safeTitle = escapeHtml(providerLabel);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Verlune · ${safeTitle} Sign-In</title>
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
      <h1>${safeTitle} Connection</h1>
      <p>${safeMsg}</p>
      <a class="return-btn" href="/">Return to Verlune</a>
    </div>
    <script id="verlune-src-oauth-payload" type="application/json">${safeJson}</script>
    <script src="/api/sources/auth/callback-bridge.js" defer></script>
  </body>
</html>`;
}

async function fetchJson(url: string, init?: RequestInit, timeoutMs = 9000): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'User-Agent': 'Verlune/1.0 (Spatial Web Media Player)',
        Accept: 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchMixcloudApi(
  endpointPath: string,
  accessToken: string
): Promise<globalThis.Response> {
  const pathClean = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  const res = await fetchJson(`https://api.mixcloud.com${pathClean}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status !== 401 && res.status !== 403) {
    return res;
  }
  const sep = pathClean.includes('?') ? '&' : '?';
  return fetchJson(
    `https://api.mixcloud.com${pathClean}${sep}access_token=${encodeURIComponent(accessToken)}`
  );
}

function normalizeSoundCloudTrackEntry(raw: unknown, defaultGenre = 'SoundCloud'): NormalizedSoundCloudItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  // SoundCloud likes endpoints sometimes wrap track inside `{ track: ... }`
  const t =
    entry.track && typeof entry.track === 'object'
      ? (entry.track as Record<string, unknown>)
      : entry;
  const permalink = sanitizeHttpsMediaUrl(t.permalink_url);
  const title = typeof t.title === 'string' ? t.title.trim() : '';
  if (!permalink || !title) return null;

  const user =
    t.user && typeof t.user === 'object' ? (t.user as Record<string, unknown>) : {};
  const artist =
    (typeof user.username === 'string' && user.username.trim()) || 'SoundCloud Artist';
  const artworkRaw =
    typeof t.artwork_url === 'string' && t.artwork_url
      ? t.artwork_url
      : typeof user.avatar_url === 'string'
        ? user.avatar_url
        : '';
  const durationMs =
    typeof t.duration === 'number' && Number.isFinite(t.duration) ? t.duration : 0;
  const isPlaylist =
    permalink.includes('/sets/') || t.kind === 'playlist' || Array.isArray(t.tracks);

  return {
    id: `soundcloud:${String(t.id ?? permalink)}`,
    title,
    artist,
    authorUrl: sanitizeHttpsMediaUrl(user.permalink_url),
    permalinkUrl: permalink,
    coverUrl: upgradeSoundCloudArtwork(artworkRaw),
    description: typeof t.description === 'string' ? t.description.slice(0, 260).trim() : '',
    durationSeconds: Math.round(durationMs / 1000),
    genre:
      typeof t.genre === 'string' && t.genre.trim()
        ? t.genre.trim()
        : isPlaylist
          ? 'Playlist / Set'
          : defaultGenre,
    isPlaylist,
  };
}

export function createExternalAuthRouter(): Router {
  const router = express.Router();

  router.get('/callback-bridge.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.status(200).send(EXTERNAL_OAUTH_CALLBACK_BRIDGE_JS);
  });

  // Public provider configuration & redirect URIs (no secrets exposed)
  router.get('/config', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const mc = getProviderCredentials('mixcloud');
    const sc = getProviderCredentials('soundcloud');
    res.status(200).json({
      mixcloud: {
        configured: mc.configured,
        redirectUri: getExternalRedirectUri('mixcloud', req),
        developerPortalUrl: 'https://www.mixcloud.com/developers/',
      },
      soundcloud: {
        configured: sc.configured,
        redirectUri: getExternalRedirectUri('soundcloud', req),
        developerPortalUrl: 'https://soundcloud.com/you/apps',
      },
    });
  });

  // Current login status for both Mixcloud and SoundCloud
  router.get('/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const mcCreds = getProviderCredentials('mixcloud');
    const scCreds = getProviderCredentials('soundcloud');

    const mcSession = extractProviderSession(req, 'mixcloud');
    let scSession = extractProviderSession(req, 'soundcloud');
    if (scSession) {
      try {
        scSession = await refreshSoundCloudSessionIfNeeded(scSession);
      } catch {
        scSession = extractProviderSession(req, 'soundcloud');
      }
    }

    res.status(200).json({
      mixcloud: {
        configured: mcCreds.configured,
        redirectUri: getExternalRedirectUri('mixcloud', req),
        developerPortalUrl: 'https://www.mixcloud.com/developers/',
        connected: Boolean(mcSession),
        sessionToken: mcSession?.sessionId ?? null,
        user: mcSession?.user ?? null,
      },
      soundcloud: {
        configured: scCreds.configured,
        redirectUri: getExternalRedirectUri('soundcloud', req),
        developerPortalUrl: 'https://soundcloud.com/you/apps',
        connected: Boolean(scSession),
        sessionToken: scSession?.sessionId ?? null,
        user: scSession?.user ?? null,
      },
    });
  });

  // Start OAuth 2.0/2.1 popup flow directly against Mixcloud or SoundCloud authorize URL
  router.get('/:provider/url', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawProvider = String(req.params.provider || '').toLowerCase();
    if (!isExternalProvider(rawProvider)) {
      res.status(404).json({ error: 'Unsupported OAuth provider' });
      return;
    }

    const creds = getProviderCredentials(rawProvider);
    if (!creds.configured) {
      const envPrefix = rawProvider.toUpperCase();
      res.status(400).json({
        error: `${rawProvider === 'mixcloud' ? 'Mixcloud' : 'SoundCloud'} OAuth credentials (${envPrefix}_CLIENT_ID and ${envPrefix}_CLIENT_SECRET) are not configured on the server.`,
        notConfigured: true,
        redirectUri: getExternalRedirectUri(rawProvider, req),
      });
      return;
    }

    const redirectUri = getExternalRedirectUri(rawProvider, req);
    let openerOrigin = getExpectedAppOrigin(req);
    if (!(process.env['APP_URL'] || '').trim() && typeof req.headers.origin === 'string') {
      try {
        const parsedOrigin = new URL(req.headers.origin.trim());
        const port = String(Number(process.env['PORT']) || 3000);
        const originPort = parsedOrigin.port || (parsedOrigin.protocol === 'https:' ? '443' : '80');
        if (isLoopbackHost(parsedOrigin.host) && originPort === port) {
          openerOrigin = parsedOrigin.origin;
        }
      } catch {
        // fallback to getExpectedAppOrigin()
      }
    }
    const { state, nonce, pollToken, codeChallenge } = createExternalOAuthState(
      rawProvider,
      redirectUri,
      openerOrigin
    );

    const nonceCookieAttrs = buildUnpartitionedCookieAttrs(
      req,
      Math.floor(STATE_TTL_MS / 1000),
      '/api/sources/auth'
    );
    appendSetCookie(
      res,
      `${OAUTH_STATE_NONCE_COOKIE}=${encodeURIComponent(nonce)}; ${nonceCookieAttrs}`
    );

    let url = '';
    if (rawProvider === 'mixcloud') {
      const params = new URLSearchParams({
        client_id: creds.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        state,
      });
      url = `https://www.mixcloud.com/oauth/authorize?${params.toString()}`;
    } else {
      const params = new URLSearchParams({
        client_id: creds.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        code_challenge_method: 'S256',
        code_challenge: codeChallenge,
        state,
      });
      url = `https://secure.soundcloud.com/authorize?${params.toString()}`;
    }

    res.status(200).json({
      url,
      redirectUri,
      pollToken,
    });
  });

  // One-time poll handoff (COOP / mobile fallback)
  router.get('/:provider/auth-status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    pruneMaps();
    const rawProvider = String(req.params.provider || '').toLowerCase();
    if (!isExternalProvider(rawProvider)) {
      res.status(404).json({ error: 'Unsupported OAuth provider' });
      return;
    }

    const pollToken = typeof req.query.pollToken === 'string' ? req.query.pollToken.trim() : '';
    if (!pollToken || !POLL_TOKEN_RE.test(pollToken)) {
      res.status(400).json({ error: 'Invalid pollToken' });
      return;
    }

    const entry = completedResults.get(pollToken);
    if (!entry || entry.provider !== rawProvider) {
      res.status(200).json({ status: 'not_found' });
      return;
    }
    if (entry.status === 'pending') {
      res.status(200).json({ status: 'pending' });
      return;
    }

    completedResults.delete(pollToken);
    if (entry.status === 'error') {
      res.status(200).json({ status: 'error', error: entry.error });
      return;
    }

    const session = sessions.get(entry.sessionToken);
    if (session) {
      setProviderSessionCookies(res, req, session);
    }
    res.status(200).json({
      status: 'success',
      sessionToken: entry.sessionToken,
      user: entry.user,
    });
  });

  // OAuth Callback handler (registers both /callback and /callback/)
  router.get(['/:provider/callback', '/:provider/callback/'], async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawProvider = String(req.params.provider || '').toLowerCase();
    if (!isExternalProvider(rawProvider)) {
      res.status(404).send('Unknown OAuth provider');
      return;
    }

    const providerLabel = rawProvider === 'mixcloud' ? 'Mixcloud' : 'SoundCloud';
    const targetOrigin = getExpectedAppOrigin(req);
    const cookies = parseCookies(req.headers.cookie);
    const cookieNonce = cookies[OAUTH_STATE_NONCE_COOKIE];

    // Clear short-lived state nonce cookie immediately
    appendSetCookie(
      res,
      `${OAUTH_STATE_NONCE_COOKIE}=; ${buildUnpartitionedCookieAttrs(req, 0, '/api/sources/auth')}`
    );

    const errParam = typeof req.query.error === 'string' ? req.query.error : '';
    const errDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';

    // Peak pollToken before consuming state so error handoff reaches opener
    const peekedState = state ? pendingStates.get(state) : undefined;
    const recordAttemptError = (msg: string) => {
      if (peekedState?.pollToken) {
        completedResults.set(peekedState.pollToken, {
          status: 'error',
          provider: rawProvider,
          error: msg,
          createdAt: Date.now(),
        });
      }
    };

    if (errParam) {
      if (state) pendingStates.delete(state);
      const msg = errDesc || `${providerLabel} authorization was cancelled (${errParam}).`;
      recordAttemptError(msg);
      res
        .status(200)
        .type('html')
        .send(
          renderExternalOAuthCallbackHtml(
            providerLabel,
            { type: 'VERLUNE_EXTERNAL_OAUTH_ERROR', provider: rawProvider, error: msg },
            msg,
            targetOrigin
          )
        );
      return;
    }

    const verifiedState = consumeExternalOAuthState(rawProvider, state, cookieNonce);
    if (!verifiedState || !code) {
      const msg =
        'Invalid or expired OAuth state. Ensure third-party cookies are enabled in your browser and try again.';
      recordAttemptError(msg);
      res
        .status(400)
        .type('html')
        .send(
          renderExternalOAuthCallbackHtml(
            providerLabel,
            { type: 'VERLUNE_EXTERNAL_OAUTH_ERROR', provider: rawProvider, error: msg },
            msg,
            targetOrigin
          )
        );
      return;
    }

    const creds = getProviderCredentials(rawProvider);
    if (!creds.configured) {
      const msg = `${providerLabel} server credentials are missing.`;
      recordAttemptError(msg);
      res
        .status(400)
        .type('html')
        .send(
          renderExternalOAuthCallbackHtml(
            providerLabel,
            { type: 'VERLUNE_EXTERNAL_OAUTH_ERROR', provider: rawProvider, error: msg },
            msg,
            targetOrigin
          )
        );
      return;
    }

    try {
      let accessToken = '';
      let refreshToken = '';
      let expiresAt = 0;
      let user: ExternalUserSummary;

      if (rawProvider === 'mixcloud') {
        const tokenBody = new URLSearchParams({
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          redirect_uri: verifiedState.redirectUri,
          code,
        });
        const tokenRes = await fetchJson('https://www.mixcloud.com/oauth/access_token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: tokenBody,
        });
        const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
          access_token?: string;
          error?: string;
          error_description?: string;
        };
        if (!tokenRes.ok || !tokenJson.access_token) {
          throw new Error(
            tokenJson.error_description ||
              tokenJson.error ||
              `Mixcloud token exchange failed (${tokenRes.status})`
          );
        }
        accessToken = tokenJson.access_token;

        const meRes = await fetchMixcloudApi('/me/', accessToken);
        if (!meRes.ok) {
          throw new Error(`Unable to fetch Mixcloud user profile (${meRes.status})`);
        }
        const meJson = (await meRes.json()) as Record<string, unknown>;
        const username =
          (typeof meJson.username === 'string' && meJson.username.trim()) ||
          (typeof meJson.key === 'string' ? meJson.key.replace(/\//g, '') : 'mixcloud-user');
        const displayName =
          (typeof meJson.name === 'string' && meJson.name.trim()) || username;
        const pics =
          meJson.pictures && typeof meJson.pictures === 'object'
            ? (meJson.pictures as Record<string, unknown>)
            : {};
        const avatarUrl =
          sanitizeHttpsMediaUrl(pics.large) ||
          sanitizeHttpsMediaUrl(pics.medium) ||
          sanitizeHttpsMediaUrl(pics['320wx320h']) ||
          '';

        user = {
          id: `mixcloud:${username}`,
          username,
          displayName,
          profileUrl: sanitizeHttpsMediaUrl(meJson.url) || `https://www.mixcloud.com/${username}/`,
          avatarUrl,
        };
      } else {
        const tokenBody = new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          redirect_uri: verifiedState.redirectUri,
          code,
          code_verifier: verifiedState.codeVerifier,
        });
        const tokenRes = await fetchJson('https://secure.soundcloud.com/oauth/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: tokenBody,
        });
        const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
          error?: string;
          error_description?: string;
        };
        if (!tokenRes.ok || !tokenJson.access_token) {
          throw new Error(
            tokenJson.error_description ||
              tokenJson.error ||
              `SoundCloud token exchange failed (${tokenRes.status})`
          );
        }
        accessToken = tokenJson.access_token;
        refreshToken = tokenJson.refresh_token || '';
        expiresAt = Date.now() + (tokenJson.expires_in ?? 3600) * 1000;

        const meRes = await fetchJson('https://api.soundcloud.com/me', {
          headers: { Authorization: `OAuth ${accessToken}` },
        });
        if (!meRes.ok) {
          throw new Error(`Unable to fetch SoundCloud user profile (${meRes.status})`);
        }
        const meJson = (await meRes.json()) as Record<string, unknown>;
        const username =
          (typeof meJson.username === 'string' && meJson.username.trim()) ||
          String(meJson.id ?? 'soundcloud-user');
        const fullName =
          typeof meJson.full_name === 'string' && meJson.full_name.trim()
            ? meJson.full_name.trim()
            : username;

        user = {
          id: `soundcloud:${String(meJson.id ?? username)}`,
          username,
          displayName: fullName,
          profileUrl:
            sanitizeHttpsMediaUrl(meJson.permalink_url) || `https://soundcloud.com/${username}`,
          avatarUrl: sanitizeHttpsMediaUrl(meJson.avatar_url),
        };
      }

      const sessionId = crypto.randomBytes(32).toString('hex');
      const session: ExternalAuthSession = {
        sessionId,
        provider: rawProvider,
        accessToken,
        refreshToken,
        expiresAt,
        user,
        createdAt: Date.now(),
      };
      sessions.set(sessionId, session);
      completedResults.set(verifiedState.pollToken, {
        status: 'success',
        provider: rawProvider,
        sessionToken: sessionId,
        user,
        createdAt: Date.now(),
      });

      setProviderSessionCookies(res, req, session);
      const callbackTargetOrigin = verifiedState.openerOrigin || targetOrigin;
      res
        .status(200)
        .type('html')
        .send(
          renderExternalOAuthCallbackHtml(
            providerLabel,
            {
              type: 'VERLUNE_EXTERNAL_OAUTH_SUCCESS',
              provider: rawProvider,
              sessionToken: sessionId,
              user,
            },
            `Signed in as ${user.displayName}. Returning to Verlune...`,
            callbackTargetOrigin
          )
        );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : `${providerLabel} authentication failed`;
      if (verifiedState.pollToken) {
        completedResults.set(verifiedState.pollToken, {
          status: 'error',
          provider: rawProvider,
          error: msg,
          createdAt: Date.now(),
        });
      }
      res
        .status(500)
        .type('html')
        .send(
          renderExternalOAuthCallbackHtml(
            providerLabel,
            { type: 'VERLUNE_EXTERNAL_OAUTH_ERROR', provider: rawProvider, error: msg },
            `Could not sign in to ${providerLabel}: ${msg}`,
            targetOrigin
          )
        );
    }
  });

  // Origin-validated Sign Out mutation
  router.post('/:provider/logout', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isAllowedMutationOrigin(req)) {
      res.status(403).json({ error: 'Forbidden: Invalid request origin' });
      return;
    }

    const rawProvider = String(req.params.provider || '').toLowerCase();
    if (!isExternalProvider(rawProvider)) {
      res.status(404).json({ error: 'Unsupported OAuth provider' });
      return;
    }

    const active = extractProviderSession(req, rawProvider);
    if (active) {
      sessions.delete(active.sessionId);
    }
    const headerName = rawProvider === 'mixcloud' ? 'x-mixcloud-session' : 'x-soundcloud-session';
    const rawHeader = req.headers[headerName];
    if (typeof rawHeader === 'string' && rawHeader.trim()) {
      sessions.delete(rawHeader.trim());
    }
    const cookies = parseCookies(req.headers.cookie);
    const sidCookie = cookies[SESSION_COOKIE_NAMES[rawProvider]];
    if (sidCookie) sessions.delete(sidCookie);

    clearProviderSessionCookies(res, req, rawProvider);
    res.status(200).json({ ok: true });
  });

  // Authenticated Mixcloud user library proxy (/me/feed, /me/favorites, /me/listen-later, /me/cloudcasts)
  router.get('/mixcloud/library', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = extractProviderSession(req, 'mixcloud');
    if (!session) {
      res.status(401).json({ error: 'Sign in to Mixcloud first.' });
      return;
    }

    const section = String(req.query.section || 'favorites').toLowerCase();
    const endpointMap: Record<string, string> = {
      feed: '/me/feed/?limit=18',
      favorites: '/me/favorites/?limit=18',
      'listen-later': '/me/listen-later/?limit=18',
      cloudcasts: '/me/cloudcasts/?limit=18',
    };
    const pathTarget = endpointMap[section];
    if (!pathTarget) {
      res.status(400).json({ error: 'Unsupported Mixcloud library section.' });
      return;
    }

    try {
      const upstream = await fetchMixcloudApi(pathTarget, session.accessToken);
      if (upstream.status === 401 || upstream.status === 403) {
        sessions.delete(session.sessionId);
        clearProviderSessionCookies(res, req, 'mixcloud');
        res.status(401).json({ error: 'Mixcloud session expired. Please sign in again.' });
        return;
      }
      if (!upstream.ok) {
        res.status(502).json({ error: `Mixcloud API returned HTTP ${upstream.status}` });
        return;
      }
      const payload = (await upstream.json()) as { data?: unknown[] };
      const rawEntries = Array.isArray(payload.data) ? payload.data : [];
      const flattenedEntries = rawEntries.flatMap((entry) => {
        if (
          entry &&
          typeof entry === 'object' &&
          Array.isArray((entry as { cloudcasts?: unknown[] }).cloudcasts)
        ) {
          return (entry as { cloudcasts: unknown[] }).cloudcasts;
        }
        return [entry];
      });
      const shows: NormalizedMixcloudShow[] = [];
      const seenKeys = new Set<string>();
      for (const entry of flattenedEntries) {
        const normalized = normalizeMixcloudCloudcast(entry);
        if (normalized && !seenKeys.has(normalized.key)) {
          seenKeys.add(normalized.key);
          shows.push(normalized);
        }
      }
      res.status(200).json({ shows, section });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to load Mixcloud library.',
      });
    }
  });

  // Authenticated SoundCloud user library proxy (/me/likes/tracks, /me/playlists, /me/tracks)
  router.get('/soundcloud/library', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawSession = extractProviderSession(req, 'soundcloud');
    if (!rawSession) {
      res.status(401).json({ error: 'Sign in to SoundCloud first.' });
      return;
    }

    const section = String(req.query.section || 'likes').toLowerCase();
    const endpointMap: Record<string, string> = {
      likes: 'https://api.soundcloud.com/me/likes/tracks?limit=20&linked_partitioning=false',
      playlists: 'https://api.soundcloud.com/me/playlists?limit=20&linked_partitioning=false',
      tracks: 'https://api.soundcloud.com/me/tracks?limit=20&linked_partitioning=false',
    };
    const targetUrl = endpointMap[section];
    if (!targetUrl) {
      res.status(400).json({ error: 'Unsupported SoundCloud library section.' });
      return;
    }

    try {
      const session = await refreshSoundCloudSessionIfNeeded(rawSession);
      const upstream = await fetchJson(targetUrl, {
        headers: { Authorization: `OAuth ${session.accessToken}` },
      });
      if (upstream.status === 401 || upstream.status === 403) {
        sessions.delete(session.sessionId);
        clearProviderSessionCookies(res, req, 'soundcloud');
        res.status(401).json({ error: 'SoundCloud session expired. Please sign in again.' });
        return;
      }
      if (!upstream.ok) {
        res.status(502).json({ error: `SoundCloud API returned HTTP ${upstream.status}` });
        return;
      }
      const payload = (await upstream.json()) as unknown;
      const rawItems = Array.isArray(payload)
        ? payload
        : payload && typeof payload === 'object' && Array.isArray((payload as { collection?: unknown[] }).collection)
          ? (payload as { collection: unknown[] }).collection
          : [];
      const items = rawItems
        .map((entry) => normalizeSoundCloudTrackEntry(entry))
        .filter((x): x is NormalizedSoundCloudItem => x !== null);
      res.status(200).json({ items, section });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to load SoundCloud library.',
      });
    }
  });

  return router;
}
