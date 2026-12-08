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
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-read-recently-played',
  'user-top-read',
].join(' ');

const COOKIE_NAME = 'lyssnup_spotify_sid';
const AUTH_STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CLIENT_ID_RE = /^[a-zA-Z0-9]{16,64}$/;
const SPOTIFY_ID_RE = /^[a-zA-Z0-9]{1,64}$/;
const SPOTIFY_URI_RE = /^spotify:(track|album|playlist|artist|episode|show):[a-zA-Z0-9]{1,64}$/;

interface PendingAuthState {
  codeVerifier: string;
  clientId: string;
  redirectUri: string;
  openerOrigin: string;
  createdAt: number;
}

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
}

const pendingAuthStates = new Map<string, PendingAuthState>();
const sessions = new Map<string, SpotifySession>();

function pruneExpiredAuthStates(): void {
  const now = Date.now();
  for (const [key, value] of pendingAuthStates.entries()) {
    if (now - value.createdAt > AUTH_STATE_TTL_MS) {
      pendingAuthStates.delete(key);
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

function extractSessionId(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer && sessions.has(bearer)) {
      return bearer;
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieSid = cookies[COOKIE_NAME];
  if (cookieSid && sessions.has(cookieSid)) {
    return cookieSid;
  }
  return null;
}

function setSessionCookie(res: Response, req: Request, sessionId: string): void {
  const encoded = encodeURIComponent(sessionId);
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encoded}; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encoded}; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}; HttpOnly; SameSite=Lax`
    );
  }
}

function clearSessionCookie(res: Response, req: Request): void {
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
    );
  }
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

async function refreshSessionTokenIfNeeded(session: SpotifySession): Promise<SpotifySession> {
  if (Date.now() < session.expiresAt - 90_000) {
    return session;
  }
  if (!session.refreshToken) {
    throw new Error('Spotify session expired; please sign in again.');
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
    client_id: session.clientId,
  });

  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!tokenRes.ok) {
    sessions.delete(session.sessionId);
    throw new Error('Spotify token refresh failed; please sign in again.');
  }

  const data = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };

  if (!data.access_token) {
    throw new Error('Invalid refresh response from Spotify');
  }

  session.accessToken = data.access_token;
  if (data.refresh_token) {
    session.refreshToken = data.refresh_token;
  }
  session.expiresAt = Date.now() + (data.expires_in ?? 3600) * 1000;
  return session;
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

  let res = await doFetch(active.accessToken);
  if (res.status === 401 && active.refreshToken) {
    active.expiresAt = 0;
    const refreshed = await refreshSessionTokenIfNeeded(active);
    res = await doFetch(refreshed.accessToken);
  }
  return res;
}

function renderPopupCallbackHtml(
  payload: Record<string, unknown>,
  message: string,
  targetOrigin: string
): string {
  // Safely embed JSON inside <script> by escaping '<'
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const safeOriginJson = JSON.stringify(targetOrigin).replace(/</g, '\\u003c');
  const safeMsg = escapeHtml(message);
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Verlune · Spotify Authentication</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #070709;
        color: #f9fafb;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        text-align: center;
        padding: 24px;
      }
      .card {
        max-width: 380px;
        background: rgba(255,255,255,0.06);
        border: 1px solid rgba(255,255,255,0.14);
        border-radius: 20px;
        padding: 28px 24px;
      }
      h1 { font-size: 18px; margin: 0 0 8px; }
      p { font-size: 13px; color: #9ca3af; margin: 0; line-height: 1.5; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>Spotify Connection</h1>
      <p>${safeMsg}</p>
    </div>
    <script>
      (function () {
        var data = ${safeJson};
        var targetOrigin = ${safeOriginJson};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(data, targetOrigin);
            setTimeout(function () { window.close(); }, 180);
            return;
          }
        } catch (e) {}
        setTimeout(function () { window.location.href = '/'; }, 1200);
      })();
    </script>
  </body>
</html>`;
}

export function createSpotifyRouter(): Router {
  const router = express.Router();
  router.use(verifyMutationCsrf);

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
    const codeVerifier = crypto.randomBytes(48).toString('base64url');
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');

    pendingAuthStates.set(state, {
      codeVerifier,
      clientId,
      redirectUri,
      openerOrigin,
      createdAt: Date.now(),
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

    if (errParam) {
      res
        .status(200)
        .type('html')
        .send(
          renderPopupCallbackHtml(
            { type: 'SPOTIFY_AUTH_ERROR', error: `Spotify authorization denied: ${errParam}` },
            `Authorization cancelled (${errParam}). You can close this window.`,
            targetOrigin
          )
        );
      return;
    }

    if (!pending || !code) {
      res
        .status(400)
        .type('html')
        .send(
          renderPopupCallbackHtml(
            { type: 'SPOTIFY_AUTH_ERROR', error: 'Invalid or expired Spotify login state.' },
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
            ? 'Spotify returned 403. Ensure your Spotify account email is added under User Management in your Spotify Developer Dashboard.'
            : `Failed to fetch Spotify profile (${meRes.status}) ${errText.slice(0, 120)}`;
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

      sessions.set(sessionId, {
        sessionId,
        clientId: pending.clientId,
        accessToken: tokenJson.access_token,
        refreshToken: tokenJson.refresh_token || '',
        expiresAt: Date.now() + (tokenJson.expires_in ?? 3600) * 1000,
        user,
        createdAt: Date.now(),
      });

      setSessionCookie(res, req, sessionId);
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
    try {
      await refreshSessionTokenIfNeeded(session);
      res.status(200).json({
        connected: true,
        sessionToken: session.sessionId,
        user: session.user,
      });
    } catch {
      clearSessionCookie(res, req);
      res.status(200).json({ connected: false, user: null });
    }
  });

  // Provide fresh short-lived OAuth token for Spotify Web Playback SDK
  router.get('/sdk-token', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = extractSessionId(req);
    const session = sid ? sessions.get(sid) : undefined;
    if (!session) {
      res.status(401).json({ error: 'Not signed in to Spotify' });
      return;
    }
    try {
      const active = await refreshSessionTokenIfNeeded(session);
      res.status(200).json({
        accessToken: active.accessToken,
        expiresAt: active.expiresAt,
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Spotify token expired',
      });
    }
  });

  // Disconnect Spotify session
  router.post('/logout', (req, res) => {
    const sid = extractSessionId(req);
    if (sid) {
      sessions.delete(sid);
    }
    clearSessionCookie(res, req);
    res.status(200).json({ ok: true });
  });

  // Require authenticated Spotify session for all browsing & player routes below
  const requireSession = (req: Request, res: Response): SpotifySession | null => {
    const sid = extractSessionId(req);
    const session = sid ? sessions.get(sid) : undefined;
    if (!session) {
      res.status(401).json({ error: 'Spotify sign-in required' });
      return null;
    }
    return session;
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

  // Browse new releases (falls back cleanly to year search if restricted in Dev Mode)
  router.get('/browse/new-releases', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(20, Math.floor(rawLimit)))
      : 10;

    try {
      const apiRes = await spotifyApiFetch(session, `/browse/new-releases?limit=${limit}`);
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

  // Browse Spotify categories (gracefully signals fallback if restricted in Dev Mode)
  router.get('/browse/categories', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(24, Math.floor(rawLimit)))
      : 16;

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

  // Browse playlists/content for a category (with /search fallback for Dev Mode)
  router.get('/browse/categories/:id/playlists', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;

    const categoryId = req.params.id;
    if (!SPOTIFY_ID_RE.test(categoryId) && !/^[a-zA-Z0-9_-]{1,64}$/.test(categoryId)) {
      res.status(400).json({ error: 'Invalid category ID' });
      return;
    }
    const queryHint =
      typeof req.query.q === 'string' && req.query.q.trim()
        ? req.query.q.trim().slice(0, 80)
        : categoryId.replace(/[-_]/g, ' ');

    try {
      const [catRes, searchRes] = await Promise.all([
        spotifyApiFetch(session, `/browse/categories/${encodeURIComponent(categoryId)}/playlists?limit=10`),
        spotifyApiFetch(
          session,
          `/search?${new URLSearchParams({
            q: queryHint,
            type: 'track,album,playlist',
            limit: '10',
          }).toString()}`
        ),
      ]);

      const catData = catRes.ok
        ? ((await catRes.json().catch(() => ({}))) as { playlists?: { items?: unknown[] } })
        : {};
      const searchData = searchRes.ok
        ? ((await searchRes.json().catch(() => ({}))) as {
            tracks?: { items?: unknown[] };
            albums?: { items?: unknown[] };
            playlists?: { items?: unknown[] };
          })
        : {};

      const mergedPlaylists =
        catData.playlists?.items && catData.playlists.items.length > 0
          ? catData.playlists
          : searchData.playlists;

      res.status(200).json({
        playlists: mergedPlaylists ?? { items: [] },
        albums: searchData.albums ?? { items: [] },
        tracks: searchData.tracks ?? { items: [] },
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load category content',
      });
    }
  });

  // Artist profile, top tracks, and discography (with /search fallback if Dev Mode limits /top-tracks)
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
      const [artistRes, albumsRes, topTracksRes] = await Promise.all([
        spotifyApiFetch(session, `/artists/${encodeURIComponent(artistId)}`),
        spotifyApiFetch(
          session,
          `/artists/${encodeURIComponent(artistId)}/albums?include_groups=album,single&limit=10`
        ),
        spotifyApiFetch(session, `/artists/${encodeURIComponent(artistId)}/top-tracks`),
      ]);

      const artistData = artistRes.ok
        ? ((await artistRes.json().catch(() => null)) as { name?: string } | null)
        : null;
      const albumsData = albumsRes.ok
        ? ((await albumsRes.json().catch(() => ({}))) as { items?: unknown[] })
        : { items: [] };
      let topTracksList: unknown[] = [];

      if (topTracksRes.ok) {
        const topJson = (await topTracksRes.json().catch(() => ({}))) as { tracks?: unknown[] };
        topTracksList = topJson.tracks || [];
      }

      const resolvedArtistName = artistData?.name || nameHint;
      if (topTracksList.length === 0 && resolvedArtistName) {
        const searchParams = new URLSearchParams({
          q: `artist:"${resolvedArtistName}"`,
          type: 'track,album',
          limit: '10',
        });
        const fallbackSearch = await spotifyApiFetch(session, `/search?${searchParams.toString()}`);
        if (fallbackSearch.ok) {
          const searchJson = (await fallbackSearch.json().catch(() => ({}))) as {
            tracks?: { items?: unknown[] };
            albums?: { items?: unknown[] };
          };
          topTracksList = searchJson.tracks?.items || [];
          if ((!albumsData.items || albumsData.items.length === 0) && searchJson.albums?.items) {
            albumsData.items = searchJson.albums.items;
          }
        }
      }

      res.status(200).json({
        artist: artistData,
        tracks: topTracksList,
        albums: albumsData.items || [],
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load Spotify artist',
      });
    }
  });

  // Catalogue search (respects Spotify Development Mode max limit=10)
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
    const allowedTypes = new Set(['track', 'album', 'playlist', 'artist']);
    const rawType = typeof req.query.type === 'string' ? req.query.type : 'track,album,playlist';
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
    try {
      const apiRes = await spotifyApiFetch(session, '/me/player/devices');
      const data = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) {
        res.status(apiRes.status).json(data);
        return;
      }
      res.status(200).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to list Spotify Connect devices',
      });
    }
  });

  // Get current playback state
  router.get('/player', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    try {
      const apiRes = await spotifyApiFetch(session, '/me/player');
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
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to read Spotify playback state',
      });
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

    try {
      const apiRes = await spotifyApiFetch(session, endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to start Spotify playback',
      });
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

    try {
      const apiRes = await spotifyApiFetch(session, endpoint, { method: 'PUT' });
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to pause Spotify playback',
      });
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

    try {
      const apiRes = await spotifyApiFetch(session, `/me/player/seek?${query.toString()}`, {
        method: 'PUT',
      });
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to seek Spotify playback',
      });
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

    try {
      const apiRes = await spotifyApiFetch(session, `/me/player/volume?${query.toString()}`, {
        method: 'PUT',
      });
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to set Spotify volume',
      });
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

    try {
      const apiRes = await spotifyApiFetch(session, '/me/player', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device_ids: [body.deviceId],
          play: Boolean(body.play),
        }),
      });
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to transfer Spotify playback',
      });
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

    try {
      const apiRes = await spotifyApiFetch(session, endpoint, { method: 'POST' });
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to skip to next Spotify track',
      });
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

    try {
      const apiRes = await spotifyApiFetch(session, endpoint, { method: 'POST' });
      if (apiRes.status === 204 || apiRes.status === 200 || apiRes.status === 202) {
        res.status(200).json({ ok: true });
        return;
      }
      const data = await apiRes.json().catch(() => ({}));
      res.status(apiRes.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to skip to previous Spotify track',
      });
    }
  });

  return router;
}
