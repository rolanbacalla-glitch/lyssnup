import { PROVIDER_QUALITY_OPTIONS } from '../data/demoLibrary';
import type {
  ColorPalette,
  SpotifyDevice,
  SpotifyPlaylistSummary,
  SpotifySavedAlbum,
  SpotifyUserProfile,
  Track,
} from '../types/media';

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
];

export type SpotifyAuthMode = 'server' | 'browser-pkce';

export interface SpotifyConfigInfo {
  mode: SpotifyAuthMode;
  hasEnvClientId: boolean;
  redirectUri: string;
  scopes: string[];
}

export interface SpotifyPlaybackSnapshot {
  active: boolean;
  isPlaying: boolean;
  progressMs: number;
  durationMs: number;
  trackUri?: string;
  deviceId?: string;
}

export interface SpotifySearchResults {
  tracks: Track[];
  albums: SpotifySavedAlbum[];
  playlists: SpotifyPlaylistSummary[];
}

const CLIENT_ID_RE = /^[a-zA-Z0-9]{16,64}$/;
const SPOTIFY_ID_RE = /^[a-zA-Z0-9]{1,64}$/;
const SPOTIFY_URI_RE = /^spotify:(track|album|playlist|artist|episode|show):[a-zA-Z0-9]{1,64}$/;
const PKCE_SESSION_KEY = 'lyssnup_spotify_pkce_pending';
const OAUTH_CHANNEL_NAME = 'lyssnup_spotify_oauth';

const SPOTIFY_DEFAULT_PALETTE: ColorPalette = {
  primary: '#1DB954',
  secondary: '#062c18',
  tertiary: '#4ade80',
  glow: 'rgba(29, 185, 84, 0.44)',
};

// Held strictly in JS memory (never localStorage/sessionStorage)
let inMemorySessionToken: string | null = null;

interface BrowserSpotifySession {
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: SpotifyUserProfile;
}

let browserSession: BrowserSpotifySession | null = null;
let cachedConfig: SpotifyConfigInfo | null = null;
let configPromise: Promise<SpotifyConfigInfo> | null = null;

interface PendingBrowserPkce {
  state: string;
  codeVerifier: string;
  clientId: string;
  redirectUri: string;
  createdAt: number;
}

interface RawSpotifyImage {
  url?: string;
  width?: number;
  height?: number;
}

interface RawSpotifyArtist {
  id?: string;
  name?: string;
}

interface RawSpotifyAlbum {
  id?: string;
  uri?: string;
  name?: string;
  release_date?: string;
  total_tracks?: number;
  images?: RawSpotifyImage[];
  artists?: RawSpotifyArtist[];
  tracks?: {
    items?: RawSpotifyTrack[];
  };
}

interface RawSpotifyTrack {
  id?: string;
  uri?: string;
  type?: string;
  name?: string;
  duration_ms?: number;
  track_number?: number;
  disc_number?: number;
  explicit?: boolean;
  artists?: RawSpotifyArtist[];
  album?: RawSpotifyAlbum;
}

interface RawSpotifyPlaylist {
  id?: string;
  uri?: string;
  name?: string;
  description?: string;
  owner?: { display_name?: string; id?: string };
  images?: RawSpotifyImage[];
  tracks?: { total?: number };
  items?: { total?: number };
}

function safeImageUrl(url?: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function pickBestImage(images?: RawSpotifyImage[]): string {
  if (!images || images.length === 0) return '';
  return safeImageUrl(images[0]?.url) || safeImageUrl(images[images.length - 1]?.url);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function generateRandomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function generateCodeVerifier(): string {
  const bytes = new Uint8Array(64);
  window.crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  if (!window.crypto?.subtle) {
    throw new Error(
      'Web Crypto API requires HTTPS or localhost to complete Spotify PKCE authentication.'
    );
  }
  const encoded = new TextEncoder().encode(verifier);
  const digest = await window.crypto.subtle.digest('SHA-256', encoded);
  return toBase64Url(new Uint8Array(digest));
}

function getBrowserRedirectUri(): string {
  const origin = window.location.origin.replace(/^(https?:\/\/)localhost(?=(:\d+)?$)/i, '$1127.0.0.1');
  return `${origin}/`;
}

function getEnvPublicClientId(): string {
  const raw = (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined) || '';
  const trimmed = raw.trim();
  return CLIENT_ID_RE.test(trimmed) ? trimmed : '';
}

function readPendingPkce(): PendingBrowserPkce | null {
  try {
    const raw = window.sessionStorage.getItem(PKCE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingBrowserPkce;
    if (!parsed || Date.now() - parsed.createdAt > 10 * 60 * 1000) {
      window.sessionStorage.removeItem(PKCE_SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writePendingPkce(pending: PendingBrowserPkce): void {
  try {
    window.sessionStorage.setItem(PKCE_SESSION_KEY, JSON.stringify(pending));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function clearPendingPkce(): void {
  try {
    window.sessionStorage.removeItem(PKCE_SESSION_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Invoked in src/main.tsx before React mounts.
 * When Spotify redirects the OAuth popup back to the static SPA root (e.g. https://lyssnup.vercel.app/?code=...&state=...),
 * immediately forward the authorization code to the opener window and close the popup.
 */
export function handleBrowserOAuthCallbackIfPresent(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const error = params.get('error');
  const state = params.get('state');
  if (!state || (!code && !error)) {
    return false;
  }

  const isPopup = Boolean(window.opener && !window.opener.closed);
  if (!isPopup) {
    // Same-tab redirect fallback: let App mount and complete exchange in checkSession()
    return false;
  }

  const payload = {
    type: 'SPOTIFY_PKCE_CALLBACK',
    code: code || '',
    error: error || '',
    state,
  };

  try {
    window.opener.postMessage(payload, window.location.origin);
  } catch {
    // Fallback to BroadcastChannel below
  }

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(OAUTH_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel unavailability
  }

  // Render minimal confirmation screen safely using DOM APIs (no raw HTML injection)
  const root = document.getElementById('root');
  if (root) {
    root.textContent = '';
    const wrapper = document.createElement('div');
    wrapper.style.cssText =
      'min-height:100vh;display:flex;align-items:center;justify-content:center;background:#070709;color:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:24px;text-align:center;';
    const card = document.createElement('div');
    card.style.cssText =
      'max-width:360px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);border-radius:20px;padding:28px 24px;';
    const h1 = document.createElement('h1');
    h1.style.cssText = 'font-size:18px;margin:0 0 8px;font-weight:700;';
    h1.textContent = 'Spotify Connection';
    const p = document.createElement('p');
    p.style.cssText = 'font-size:13px;color:#9ca3af;margin:0;line-height:1.5;';
    p.textContent = error
      ? `Authorization cancelled (${error}). Closing window...`
      : 'Completing Spotify sign-in. Returning to Lyssnup...';
    card.appendChild(h1);
    card.appendChild(p);
    wrapper.appendChild(card);
    root.appendChild(wrapper);
  }

  window.setTimeout(() => {
    window.close();
  }, 180);

  return true;
}

function mapSpotifyTrack(
  raw: RawSpotifyTrack,
  albumFallback?: { name?: string; coverUrl?: string; id?: string; artist?: string }
): Track | null {
  if (!raw || !raw.uri || !raw.name) return null;
  if (raw.type && raw.type !== 'track') return null;

  const artists =
    raw.artists?.map((a) => a.name).filter(Boolean).join(', ') ||
    albumFallback?.artist ||
    'Unknown Artist';
  const albumName = raw.album?.name || albumFallback?.name || 'Spotify';
  const coverUrl = pickBestImage(raw.album?.images) || albumFallback?.coverUrl || '';
  const durationSec = Math.max(1, Math.round((raw.duration_ms ?? 0) / 1000));
  const bestOption = PROVIDER_QUALITY_OPTIONS.spotify[0];

  return {
    id: `spotify-${raw.id || raw.uri}`,
    title: raw.name,
    artist: artists,
    album: albumName,
    duration: durationSec,
    coverUrl,
    coverResolution: coverUrl ? '640×640' : undefined,
    coverSource: 'Spotify Catalog',
    palette: SPOTIFY_DEFAULT_PALETTE,
    source: 'spotify',
    qualityBadge: bestOption.badge,
    sampleRate: bestOption.sampleRate,
    bitDepth: bestOption.bitDepth,
    format: bestOption.format,
    bitrateKbps: bestOption.bitrateKbps,
    selectedQualityId: 'best',
    availableQualities: PROVIDER_QUALITY_OPTIONS.spotify,
    trackNumber: raw.track_number,
    discNumber: raw.disc_number,
    lrcLyrics: '',
    spotifyUri: raw.uri,
    spotifyId: raw.id,
    spotifyAlbumId: raw.album?.id || albumFallback?.id,
    isExplicit: Boolean(raw.explicit),
  };
}

function mapSpotifyAlbum(raw: RawSpotifyAlbum): SpotifySavedAlbum | null {
  if (!raw || !raw.id || !raw.name) return null;
  const coverUrl = pickBestImage(raw.images);
  const artist =
    raw.artists?.map((a) => a.name).filter(Boolean).join(', ') || 'Unknown Artist';
  const nestedTracks = (raw.tracks?.items || [])
    .map((t) =>
      mapSpotifyTrack(t, {
        id: raw.id,
        name: raw.name,
        coverUrl,
        artist,
      })
    )
    .filter((t): t is Track => Boolean(t));

  return {
    id: raw.id,
    uri: raw.uri || `spotify:album:${raw.id}`,
    name: raw.name,
    artist,
    coverUrl,
    releaseDate: raw.release_date,
    totalTracks: raw.total_tracks ?? nestedTracks.length,
    tracks: nestedTracks,
  };
}

async function serverApiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('X-Requested-With', 'Lyssnup');
  if (inMemorySessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string | { message?: string };
  };

  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string'
        ? data.error
        : data.error?.message || `Spotify API error (${res.status})`;
    throw new Error(errMsg);
  }

  return data;
}

async function refreshBrowserSessionIfNeeded(): Promise<BrowserSpotifySession> {
  if (!browserSession) {
    throw new Error('Not signed in to Spotify');
  }
  if (Date.now() < browserSession.expiresAt - 90_000) {
    return browserSession;
  }
  if (!browserSession.refreshToken) {
    browserSession = null;
    throw new Error('Spotify session expired; please sign in again.');
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: browserSession.refreshToken,
    client_id: browserSession.clientId,
  });

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!res.ok) {
    browserSession = null;
    throw new Error('Spotify token refresh failed; please sign in again.');
  }

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) {
    browserSession = null;
    throw new Error('Invalid refresh response from Spotify');
  }

  browserSession.accessToken = data.access_token;
  if (data.refresh_token) {
    browserSession.refreshToken = data.refresh_token;
  }
  browserSession.expiresAt = Date.now() + (data.expires_in ?? 3600) * 1000;
  return browserSession;
}

async function directSpotifyFetch(
  endpointPath: string,
  init: RequestInit = {}
): Promise<Response> {
  const session = await refreshBrowserSessionIfNeeded();
  const url = `https://api.spotify.com/v1${endpointPath.startsWith('/') ? '' : '/'}${endpointPath}`;

  const doFetch = (token: string) => {
    const headers = new Headers(init.headers || {});
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('Accept', 'application/json');
    return fetch(url, { ...init, headers });
  };

  let res = await doFetch(session.accessToken);
  if (res.status === 401 && session.refreshToken) {
    session.expiresAt = 0;
    const refreshed = await refreshBrowserSessionIfNeeded();
    res = await doFetch(refreshed.accessToken);
  }
  return res;
}

async function directSpotifyJson<T>(endpointPath: string, init: RequestInit = {}): Promise<T> {
  const res = await directSpotifyFetch(endpointPath, init);
  if (res.status === 204) {
    return {} as T;
  }
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string | { message?: string };
  };
  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string'
        ? data.error
        : data.error?.message || `Spotify Web API error (${res.status})`;
    throw new Error(errMsg);
  }
  return data;
}

async function exchangeBrowserPkceCode(
  code: string,
  pending: PendingBrowserPkce
): Promise<SpotifyUserProfile> {
  const body = new URLSearchParams({
    client_id: pending.clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: pending.redirectUri,
    code_verifier: pending.codeVerifier,
  });

  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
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
      tokenJson.error_description || tokenJson.error || 'Spotify token exchange failed'
    );
  }

  const meRes = await fetch('https://api.spotify.com/v1/me', {
    headers: {
      Authorization: `Bearer ${tokenJson.access_token}`,
      Accept: 'application/json',
    },
  });

  if (!meRes.ok) {
    if (meRes.status === 403) {
      throw new Error(
        'Spotify returned 403. Ensure your Spotify account email is added under User Management in your Spotify Developer Dashboard.'
      );
    }
    throw new Error(`Failed to fetch Spotify profile (${meRes.status})`);
  }

  const meJson = (await meRes.json()) as {
    id: string;
    display_name?: string;
    email?: string;
    product?: string;
    country?: string;
    images?: RawSpotifyImage[];
  };

  const user: SpotifyUserProfile = {
    id: meJson.id,
    displayName: meJson.display_name || meJson.id || 'Spotify User',
    email: meJson.email,
    product: meJson.product || 'open',
    country: meJson.country,
    avatarUrl: pickBestImage(meJson.images) || undefined,
  };

  browserSession = {
    clientId: pending.clientId,
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token || '',
    expiresAt: Date.now() + (tokenJson.expires_in ?? 3600) * 1000,
    user,
  };

  return user;
}

function isTrustedCallbackOrigin(origin: string, expectedRedirectOrigin: string): boolean {
  if (!origin) return false;
  return origin === window.location.origin || origin === expectedRedirectOrigin;
}

class SpotifyService {
  async getConfig(): Promise<SpotifyConfigInfo> {
    if (cachedConfig) return cachedConfig;
    if (configPromise) return configPromise;

    configPromise = (async () => {
      try {
        const res = await fetch('/api/spotify/config', {
          headers: { 'X-Requested-With': 'Lyssnup' },
          credentials: 'include',
        });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.includes('application/json')) {
          const data = (await res.json()) as Partial<SpotifyConfigInfo>;
          if (typeof data.redirectUri === 'string' && data.redirectUri.length > 0) {
            cachedConfig = {
              mode: 'server',
              hasEnvClientId: Boolean(data.hasEnvClientId),
              redirectUri: data.redirectUri,
              scopes: Array.isArray(data.scopes) ? data.scopes : SPOTIFY_SCOPES,
            };
            return cachedConfig;
          }
        }
      } catch {
        // Static deployment (e.g. Vercel) without Express backend — fall back to browser PKCE
      }

      const envClientId = getEnvPublicClientId();
      cachedConfig = {
        mode: 'browser-pkce',
        hasEnvClientId: Boolean(envClientId),
        redirectUri: getBrowserRedirectUri(),
        scopes: SPOTIFY_SCOPES,
      };
      return cachedConfig;
    })();

    try {
      return await configPromise;
    } finally {
      configPromise = null;
    }
  }

  private async isBrowserMode(): Promise<boolean> {
    const cfg = await this.getConfig();
    return cfg.mode === 'browser-pkce';
  }

  hasSession(): boolean {
    return Boolean(browserSession || inMemorySessionToken);
  }

  async checkSession(): Promise<SpotifyUserProfile | null> {
    const cfg = await this.getConfig();

    // Handle same-tab browser PKCE redirect fallback if URL carries ?code=...&state=...
    if (cfg.mode === 'browser-pkce') {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');
      const state = params.get('state');
      if (code && state) {
        const pending = readPendingPkce();
        clearPendingPkce();
        window.history.replaceState({}, document.title, window.location.pathname);
        if (pending && pending.state === state) {
          try {
            return await exchangeBrowserPkceCode(code, pending);
          } catch {
            return null;
          }
        }
      }
      return browserSession?.user ?? null;
    }

    try {
      const res = await serverApiRequest<{
        connected: boolean;
        sessionToken?: string;
        user: SpotifyUserProfile | null;
      }>('/api/spotify/me');
      if (res.connected && res.user) {
        if (res.sessionToken) {
          inMemorySessionToken = res.sessionToken;
        }
        return {
          ...res.user,
          avatarUrl: safeImageUrl(res.user.avatarUrl) || undefined,
        };
      }
      inMemorySessionToken = null;
      return null;
    } catch {
      return null;
    }
  }

  private async loginWithBrowserPkce(clientIdInput?: string): Promise<SpotifyUserProfile> {
    const candidate = (clientIdInput || '').trim() || getEnvPublicClientId();
    if (!candidate || !CLIENT_ID_RE.test(candidate)) {
      throw new Error(
        'Please enter a valid 32-character Spotify App Client ID from your Spotify Developer Dashboard.'
      );
    }

    const redirectUri = getBrowserRedirectUri();
    const state = generateRandomHex(24);
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = await generateCodeChallenge(codeVerifier);

    const pending: PendingBrowserPkce = {
      state,
      codeVerifier,
      clientId: candidate,
      redirectUri,
      createdAt: Date.now(),
    };
    writePendingPkce(pending);

    const params = new URLSearchParams({
      client_id: candidate,
      response_type: 'code',
      redirect_uri: redirectUri,
      state,
      scope: SPOTIFY_SCOPES.join(' '),
      code_challenge_method: 'S256',
      code_challenge: codeChallenge,
      show_dialog: 'true',
    });

    const authUrl = `https://accounts.spotify.com/authorize?${params.toString()}`;
    const popup = window.open(
      authUrl,
      'lyssnup_spotify_oauth',
      'width=520,height=740,menubar=no,toolbar=no,location=yes,resizable=yes,scrollbars=yes'
    );

    if (!popup) {
      throw new Error(
        'Popup blocked by browser. Please allow popups for this site to sign in with Spotify.'
      );
    }

    return new Promise<SpotifyUserProfile>((resolve, reject) => {
      let settled = false;
      let channel: BroadcastChannel | null = null;

      const cleanup = () => {
        window.removeEventListener('message', onMessage);
        if (channel) {
          channel.close();
          channel = null;
        }
        window.clearInterval(closedTimer);
        window.clearTimeout(timeoutTimer);
      };

      const handleCallbackPayload = (payload: {
        type?: string;
        code?: string;
        error?: string;
        state?: string;
      }) => {
        if (settled || payload.type !== 'SPOTIFY_PKCE_CALLBACK') return;
        if (payload.state !== pending.state) return;

        settled = true;
        cleanup();
        clearPendingPkce();

        if (payload.error) {
          reject(new Error(`Spotify authorization denied: ${payload.error}`));
          return;
        }
        if (!payload.code) {
          reject(new Error('Missing authorization code from Spotify'));
          return;
        }

        void exchangeBrowserPkceCode(payload.code, pending).then(resolve, reject);
      };

      const onMessage = (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return;
        if (event.source && event.source !== popup) return;
        const payload = event.data as
          | { type?: string; code?: string; error?: string; state?: string }
          | undefined;
        if (payload) handleCallbackPayload(payload);
      };

      try {
        if (typeof BroadcastChannel !== 'undefined') {
          channel = new BroadcastChannel(OAUTH_CHANNEL_NAME);
          channel.onmessage = (event: MessageEvent) => {
            const payload = event.data as
              | { type?: string; code?: string; error?: string; state?: string }
              | undefined;
            if (payload) handleCallbackPayload(payload);
          };
        }
      } catch {
        // Ignore BroadcastChannel unavailability
      }

      const closedTimer = window.setInterval(() => {
        if (!settled && popup.closed) {
          window.setTimeout(() => {
            if (!settled) {
              settled = true;
              cleanup();
              clearPendingPkce();
              reject(
                new Error(
                  `Spotify sign-in did not complete. If you saw a redirect_uri error, add this exact Redirect URI in Spotify Developer Dashboard: ${redirectUri}`
                )
              );
            }
          }, 400);
        }
      }, 400);

      const timeoutTimer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          clearPendingPkce();
          try {
            popup.close();
          } catch {
            // Ignore cross-origin close error
          }
          reject(new Error('Spotify sign-in timed out. Please try again.'));
        }
      }, 180_000);

      window.addEventListener('message', onMessage);
    });
  }

  async loginWithPopup(clientId?: string): Promise<SpotifyUserProfile> {
    const cfg = await this.getConfig();
    if (cfg.mode === 'browser-pkce') {
      return this.loginWithBrowserPkce(clientId);
    }

    const qs = clientId?.trim()
      ? `?clientId=${encodeURIComponent(clientId.trim())}`
      : '';
    const { url, redirectUri } = await serverApiRequest<{ url: string; redirectUri: string }>(
      `/api/spotify/auth-url${qs}`
    );

    let expectedRedirectOrigin = window.location.origin;
    try {
      expectedRedirectOrigin = new URL(redirectUri).origin;
    } catch {
      // Fallback to current window origin
    }

    const popup = window.open(
      url,
      'lyssnup_spotify_oauth',
      'width=520,height=740,menubar=no,toolbar=no,location=yes,resizable=yes,scrollbars=yes'
    );

    if (!popup) {
      throw new Error(
        'Popup blocked by browser. Please allow popups for this site to sign in with Spotify.'
      );
    }

    return new Promise<SpotifyUserProfile>((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        window.removeEventListener('message', onMessage);
        window.clearInterval(closedTimer);
        window.clearTimeout(timeoutTimer);
      };

      const onMessage = (event: MessageEvent) => {
        if (event.source !== popup) return;
        if (!isTrustedCallbackOrigin(event.origin, expectedRedirectOrigin)) return;
        const payload = event.data as
          | {
              type?: string;
              sessionToken?: string;
              user?: SpotifyUserProfile;
              error?: string;
            }
          | undefined;
        if (!payload || typeof payload.type !== 'string') return;

        if (payload.type === 'SPOTIFY_AUTH_SUCCESS' && payload.user) {
          settled = true;
          cleanup();
          if (payload.sessionToken) {
            inMemorySessionToken = payload.sessionToken;
          }
          resolve({
            ...payload.user,
            avatarUrl: safeImageUrl(payload.user.avatarUrl) || undefined,
          });
        } else if (payload.type === 'SPOTIFY_AUTH_ERROR') {
          settled = true;
          cleanup();
          reject(new Error(payload.error || 'Spotify authentication failed'));
        }
      };

      const closedTimer = window.setInterval(() => {
        if (!settled && popup.closed) {
          window.setTimeout(() => {
            if (!settled) {
              settled = true;
              cleanup();
              reject(
                new Error(
                  `Spotify sign-in did not complete. If you saw a redirect_uri error, add this exact Redirect URI in Spotify Developer Dashboard: ${redirectUri}`
                )
              );
            }
          }, 350);
        }
      }, 400);

      const timeoutTimer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          try {
            popup.close();
          } catch {
            // Ignore cross-origin close error
          }
          reject(new Error('Spotify sign-in timed out. Please try again.'));
        }
      }, 180_000);

      window.addEventListener('message', onMessage);
    });
  }

  async logout(): Promise<void> {
    browserSession = null;
    clearPendingPkce();
    if (await this.isBrowserMode()) {
      inMemorySessionToken = null;
      return;
    }
    try {
      await serverApiRequest('/api/spotify/logout', { method: 'POST' });
    } finally {
      inMemorySessionToken = null;
    }
  }

  async getSdkAccessToken(): Promise<string> {
    if (await this.isBrowserMode()) {
      const active = await refreshBrowserSessionIfNeeded();
      return active.accessToken;
    }
    const res = await serverApiRequest<{ accessToken: string; expiresAt: number }>(
      '/api/spotify/sdk-token'
    );
    return res.accessToken;
  }

  async getSavedTracks(
    offset = 0,
    limit = 30
  ): Promise<{ tracks: Track[]; hasMore: boolean; total: number }> {
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));

    const data = (await this.isBrowserMode())
      ? await directSpotifyJson<{
          items?: Array<{ track?: RawSpotifyTrack }>;
          total?: number;
          next?: string | null;
        }>(`/me/tracks?limit=${safeLimit}&offset=${safeOffset}`)
      : await serverApiRequest<{
          items?: Array<{ track?: RawSpotifyTrack }>;
          total?: number;
          next?: string | null;
        }>(`/api/spotify/library?section=saved-tracks&offset=${safeOffset}&limit=${safeLimit}`);

    const tracks = (data.items || [])
      .map((entry) => (entry.track ? mapSpotifyTrack(entry.track) : null))
      .filter((t): t is Track => Boolean(t));

    return {
      tracks,
      hasMore: Boolean(data.next),
      total: data.total ?? tracks.length,
    };
  }

  async getRecentlyPlayed(limit = 30): Promise<Track[]> {
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    const data = (await this.isBrowserMode())
      ? await directSpotifyJson<{ items?: Array<{ track?: RawSpotifyTrack }> }>(
          `/me/player/recently-played?limit=${safeLimit}`
        )
      : await serverApiRequest<{ items?: Array<{ track?: RawSpotifyTrack }> }>(
          `/api/spotify/library?section=recently-played&limit=${safeLimit}`
        );

    const seen = new Set<string>();
    const tracks: Track[] = [];
    for (const entry of data.items || []) {
      const mapped = entry.track ? mapSpotifyTrack(entry.track) : null;
      if (mapped && !seen.has(mapped.id)) {
        seen.add(mapped.id);
        tracks.push(mapped);
      }
    }
    return tracks;
  }

  async getSavedAlbums(
    offset = 0,
    limit = 24
  ): Promise<{ albums: SpotifySavedAlbum[]; hasMore: boolean; total: number }> {
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));

    const data = (await this.isBrowserMode())
      ? await directSpotifyJson<{
          items?: Array<{ album?: RawSpotifyAlbum }>;
          total?: number;
          next?: string | null;
        }>(`/me/albums?limit=${safeLimit}&offset=${safeOffset}`)
      : await serverApiRequest<{
          items?: Array<{ album?: RawSpotifyAlbum }>;
          total?: number;
          next?: string | null;
        }>(`/api/spotify/library?section=saved-albums&offset=${safeOffset}&limit=${safeLimit}`);

    const albums = (data.items || [])
      .map((entry) => (entry.album ? mapSpotifyAlbum(entry.album) : null))
      .filter((a): a is SpotifySavedAlbum => Boolean(a));

    return {
      albums,
      hasMore: Boolean(data.next),
      total: data.total ?? albums.length,
    };
  }

  async getAlbumTracks(albumId: string): Promise<SpotifySavedAlbum> {
    if (!SPOTIFY_ID_RE.test(albumId)) {
      throw new Error('Invalid Spotify album ID');
    }
    const raw = (await this.isBrowserMode())
      ? await directSpotifyJson<RawSpotifyAlbum>(`/albums/${encodeURIComponent(albumId)}`)
      : await serverApiRequest<RawSpotifyAlbum>(
          `/api/spotify/albums/${encodeURIComponent(albumId)}/tracks`
        );
    const mapped = mapSpotifyAlbum(raw);
    if (!mapped) {
      throw new Error('Could not parse Spotify album details');
    }
    return mapped;
  }

  async getPlaylists(
    offset = 0,
    limit = 30
  ): Promise<{ playlists: SpotifyPlaylistSummary[]; hasMore: boolean; total: number }> {
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));

    const data = (await this.isBrowserMode())
      ? await directSpotifyJson<{
          items?: RawSpotifyPlaylist[];
          total?: number;
          next?: string | null;
        }>(`/me/playlists?limit=${safeLimit}&offset=${safeOffset}`)
      : await serverApiRequest<{
          items?: RawSpotifyPlaylist[];
          total?: number;
          next?: string | null;
        }>(`/api/spotify/library?section=playlists&offset=${safeOffset}&limit=${safeLimit}`);

    const playlists: SpotifyPlaylistSummary[] = (data.items || [])
      .filter((pl) => Boolean(pl?.id && pl?.name))
      .map((pl) => ({
        id: pl.id!,
        uri: pl.uri || `spotify:playlist:${pl.id}`,
        name: pl.name!,
        description: pl.description || '',
        ownerName: pl.owner?.display_name || pl.owner?.id || 'Spotify',
        coverUrl: pickBestImage(pl.images),
        totalTracks: pl.items?.total ?? pl.tracks?.total ?? 0,
      }));

    return {
      playlists,
      hasMore: Boolean(data.next),
      total: data.total ?? playlists.length,
    };
  }

  async getPlaylistTracks(
    playlistId: string,
    offset = 0,
    limit = 50
  ): Promise<{ tracks: Track[]; hasMore: boolean; total: number }> {
    if (!SPOTIFY_ID_RE.test(playlistId)) {
      throw new Error('Invalid Spotify playlist ID');
    }
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));

    type PlaylistItemsResp = {
      items?: Array<{ item?: RawSpotifyTrack; track?: RawSpotifyTrack }>;
      total?: number;
      next?: string | null;
    };

    let data: PlaylistItemsResp;
    if (await this.isBrowserMode()) {
      // 2026 Spotify Web API uses /items with /tracks fallback for legacy apps
      let res = await directSpotifyFetch(
        `/playlists/${encodeURIComponent(playlistId)}/items?limit=${safeLimit}&offset=${safeOffset}`
      );
      if (res.status === 404) {
        res = await directSpotifyFetch(
          `/playlists/${encodeURIComponent(playlistId)}/tracks?limit=${safeLimit}&offset=${safeOffset}`
        );
      }
      const parsed = (await res.json().catch(() => ({}))) as PlaylistItemsResp & {
        error?: string | { message?: string };
      };
      if (!res.ok) {
        const msg =
          typeof parsed.error === 'string'
            ? parsed.error
            : parsed.error?.message || `Failed to load playlist (${res.status})`;
        throw new Error(msg);
      }
      data = parsed;
    } else {
      data = await serverApiRequest<PlaylistItemsResp>(
        `/api/spotify/playlists/${encodeURIComponent(playlistId)}/tracks?offset=${safeOffset}&limit=${safeLimit}`
      );
    }

    const tracks = (data.items || [])
      .map((entry) => {
        const raw = entry?.item ?? entry?.track;
        return raw ? mapSpotifyTrack(raw) : null;
      })
      .filter((t): t is Track => Boolean(t));

    return {
      tracks,
      hasMore: Boolean(data.next),
      total: data.total ?? tracks.length,
    };
  }

  async searchCatalog(query: string, offset = 0): Promise<SpotifySearchResults> {
    const trimmed = query.trim().slice(0, 120);
    const safeOffset = Math.max(0, Math.floor(offset));

    type SearchResp = {
      tracks?: { items?: RawSpotifyTrack[] };
      albums?: { items?: RawSpotifyAlbum[] };
      playlists?: { items?: (RawSpotifyPlaylist | null)[] };
    };

    const data = (await this.isBrowserMode())
      ? await directSpotifyJson<SearchResp>(
          `/search?${new URLSearchParams({
            q: trimmed,
            type: 'track,album,playlist',
            limit: '10',
            offset: String(safeOffset),
          }).toString()}`
        )
      : await serverApiRequest<SearchResp>(
          `/api/spotify/search?q=${encodeURIComponent(trimmed)}&type=track,album,playlist&offset=${safeOffset}`
        );

    const tracks = (data.tracks?.items || [])
      .map((t) => mapSpotifyTrack(t))
      .filter((t): t is Track => Boolean(t));

    const albums = (data.albums?.items || [])
      .map((a) => mapSpotifyAlbum(a))
      .filter((a): a is SpotifySavedAlbum => Boolean(a));

    const playlists: SpotifyPlaylistSummary[] = (data.playlists?.items || [])
      .filter((pl): pl is RawSpotifyPlaylist => Boolean(pl && pl.id && pl.name))
      .map((pl) => ({
        id: pl.id!,
        uri: pl.uri || `spotify:playlist:${pl.id}`,
        name: pl.name!,
        description: pl.description || '',
        ownerName: pl.owner?.display_name || pl.owner?.id || 'Spotify',
        coverUrl: pickBestImage(pl.images),
        totalTracks: pl.items?.total ?? pl.tracks?.total ?? 0,
      }));

    return { tracks, albums, playlists };
  }

  async getDevices(): Promise<SpotifyDevice[]> {
    const data = (await this.isBrowserMode())
      ? await directSpotifyJson<{ devices?: SpotifyDevice[] }>('/me/player/devices')
      : await serverApiRequest<{ devices?: SpotifyDevice[] }>('/api/spotify/devices');
    return data.devices || [];
  }

  async getPlaybackState(): Promise<SpotifyPlaybackSnapshot> {
    type RawState = {
      is_playing?: boolean;
      progress_ms?: number;
      item?: { uri?: string; duration_ms?: number };
      device?: { id?: string };
    };

    if (await this.isBrowserMode()) {
      const res = await directSpotifyFetch('/me/player');
      if (res.status === 204 || !res.ok) {
        return { active: false, isPlaying: false, progressMs: 0, durationMs: 0 };
      }
      const state = (await res.json().catch(() => null)) as RawState | null;
      if (!state) {
        return { active: false, isPlaying: false, progressMs: 0, durationMs: 0 };
      }
      return {
        active: true,
        isPlaying: Boolean(state.is_playing),
        progressMs: state.progress_ms ?? 0,
        durationMs: state.item?.duration_ms ?? 0,
        trackUri: state.item?.uri,
        deviceId: state.device?.id,
      };
    }

    const data = await serverApiRequest<{
      active: boolean;
      state: RawState | null;
    }>('/api/spotify/player');

    if (!data.active || !data.state) {
      return { active: false, isPlaying: false, progressMs: 0, durationMs: 0 };
    }

    return {
      active: true,
      isPlaying: Boolean(data.state.is_playing),
      progressMs: data.state.progress_ms ?? 0,
      durationMs: data.state.item?.duration_ms ?? 0,
      trackUri: data.state.item?.uri,
      deviceId: data.state.device?.id,
    };
  }

  async playOnDevice(params: {
    deviceId?: string;
    uris?: string[];
    contextUri?: string;
    offsetUri?: string;
    positionMs?: number;
  }): Promise<void> {
    if (await this.isBrowserMode()) {
      const query = new URLSearchParams();
      if (params.deviceId && SPOTIFY_ID_RE.test(params.deviceId)) {
        query.set('device_id', params.deviceId);
      }
      const payload: Record<string, unknown> = {};
      if (Array.isArray(params.uris)) {
        const safeUris = params.uris.filter((u) => SPOTIFY_URI_RE.test(u));
        if (safeUris.length > 0) payload.uris = safeUris.slice(0, 50);
      }
      if (params.contextUri && SPOTIFY_URI_RE.test(params.contextUri)) {
        payload.context_uri = params.contextUri;
      }
      if (params.offsetUri && SPOTIFY_URI_RE.test(params.offsetUri)) {
        payload.offset = { uri: params.offsetUri };
      }
      if (typeof params.positionMs === 'number' && Number.isFinite(params.positionMs) && params.positionMs >= 0) {
        payload.position_ms = Math.floor(params.positionMs);
      }
      const qs = query.toString();
      await directSpotifyJson(`/me/player/play${qs ? `?${qs}` : ''}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return;
    }

    await serverApiRequest('/api/spotify/player/play', {
      method: 'PUT',
      body: JSON.stringify(params),
    });
  }

  async pausePlayback(deviceId?: string): Promise<void> {
    if (await this.isBrowserMode()) {
      const qs =
        deviceId && SPOTIFY_ID_RE.test(deviceId)
          ? `?device_id=${encodeURIComponent(deviceId)}`
          : '';
      await directSpotifyJson(`/me/player/pause${qs}`, { method: 'PUT' });
      return;
    }
    const qs = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : '';
    await serverApiRequest(`/api/spotify/player/pause${qs}`, { method: 'PUT' });
  }

  async seekPlayback(positionMs: number, deviceId?: string): Promise<void> {
    if (await this.isBrowserMode()) {
      const qs = new URLSearchParams({
        position_ms: String(Math.max(0, Math.floor(positionMs))),
      });
      if (deviceId && SPOTIFY_ID_RE.test(deviceId)) {
        qs.set('device_id', deviceId);
      }
      await directSpotifyJson(`/me/player/seek?${qs.toString()}`, { method: 'PUT' });
      return;
    }
    const qs = new URLSearchParams({ positionMs: String(Math.floor(positionMs)) });
    if (deviceId) qs.set('deviceId', deviceId);
    await serverApiRequest(`/api/spotify/player/seek?${qs.toString()}`, { method: 'PUT' });
  }

  async setVolume(volumePercent: number, deviceId?: string): Promise<void> {
    const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
    if (await this.isBrowserMode()) {
      const qs = new URLSearchParams({ volume_percent: String(clamped) });
      if (deviceId && SPOTIFY_ID_RE.test(deviceId)) {
        qs.set('device_id', deviceId);
      }
      await directSpotifyJson(`/me/player/volume?${qs.toString()}`, { method: 'PUT' });
      return;
    }
    const qs = new URLSearchParams({ volumePercent: String(clamped) });
    if (deviceId) qs.set('deviceId', deviceId);
    await serverApiRequest(`/api/spotify/player/volume?${qs.toString()}`, { method: 'PUT' });
  }

  async transferPlayback(deviceId: string, play = false): Promise<void> {
    if (!SPOTIFY_ID_RE.test(deviceId)) {
      throw new Error('Valid Spotify device ID is required');
    }
    if (await this.isBrowserMode()) {
      await directSpotifyJson('/me/player', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device_ids: [deviceId], play }),
      });
      return;
    }
    await serverApiRequest('/api/spotify/player/transfer', {
      method: 'PUT',
      body: JSON.stringify({ deviceId, play }),
    });
  }
}

export const spotifyService = new SpotifyService();
