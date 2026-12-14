import { PROVIDER_QUALITY_OPTIONS } from '../data/demoLibrary';
import { isMobileOrTabletDevice } from '../hooks/useMobileWakeLock';
import type {
  ColorPalette,
  SpotifyArtistSummary,
  SpotifyBrowseCategory,
  SpotifyDevice,
  SpotifyEpisodeSummary,
  SpotifyPlaylistSummary,
  SpotifySavedAlbum,
  SpotifyShowSummary,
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
  'user-library-modify',
  'user-follow-read',
  'user-follow-modify',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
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
  volumePercent?: number | null;
  currentTrack?: Track;
}

export type SpotifySearchItemType =
  | 'track'
  | 'album'
  | 'playlist'
  | 'artist'
  | 'show'
  | 'episode';

export interface SpotifySearchResults {
  tracks: Track[];
  albums: SpotifySavedAlbum[];
  playlists: SpotifyPlaylistSummary[];
  artists: SpotifyArtistSummary[];
  shows: SpotifyShowSummary[];
  episodes: SpotifyEpisodeSummary[];
  hasMore: {
    tracks: boolean;
    albums: boolean;
    playlists: boolean;
    artists: boolean;
    shows: boolean;
    episodes: boolean;
  };
}

export interface SpotifyArtistDetails {
  artist: SpotifyArtistSummary;
  topTracks: Track[];
  albums: SpotifySavedAlbum[];
  albumsHasMore: boolean;
  albumsTotal: number;
  playlists: SpotifyPlaylistSummary[];
  isFollowing: boolean;
}

export interface SpotifyCategoryContent {
  playlists: SpotifyPlaylistSummary[];
  albums: SpotifySavedAlbum[];
  tracks: Track[];
  hasMore: boolean;
}

export interface SpotifyShowDetails {
  show: SpotifyShowSummary;
  episodes: SpotifyEpisodeSummary[];
  hasMore: boolean;
  total: number;
  isSaved: boolean;
}

const BROWSE_ACCENT_POOL = [
  '#148A08',
  '#BC5900',
  '#DC148C',
  '#E91429',
  '#006450',
  '#8D67AB',
  '#477D95',
  '#1E3264',
  '#503750',
  '#BA5D07',
  '#E13300',
  '#7D4B32',
  '#0D73EC',
  '#27856A',
  '#A56752',
  '#8C1932',
];

export const SPOTIFY_BROWSE_CATEGORIES: SpotifyBrowseCategory[] = [
  { id: 'charts', name: 'Charts & Trending', accentColor: '#0D73EC', query: 'top hits global chart' },
  { id: 'pop', name: 'Pop', accentColor: '#148A08', query: 'pop hits' },
  { id: 'hiphop', name: 'Hip-Hop', accentColor: '#BC5900', query: 'hip hop rap' },
  { id: 'rnb', name: 'R&B & Soul', accentColor: '#DC148C', query: 'r&b soul' },
  { id: 'indie', name: 'Indie', accentColor: '#E91429', query: 'indie alternative' },
  { id: 'electronic', name: 'Dance / Electronic', accentColor: '#006450', query: 'electronic house dance' },
  { id: 'rock', name: 'Rock', accentColor: '#8D67AB', query: 'rock classic alternative' },
  { id: 'chill', name: 'Chill & Lo-Fi', accentColor: '#477D95', query: 'chill lo-fi ambient' },
  { id: 'jazz', name: 'Jazz', accentColor: '#1E3264', query: 'jazz contemporary' },
  { id: 'focus', name: 'Focus', accentColor: '#503750', query: 'focus instrumental piano' },
  { id: 'workout', name: 'Workout', accentColor: '#E1118C', query: 'workout gym energy' },
  { id: 'party', name: 'Party', accentColor: '#8C1932', query: 'party club dance hits' },
  { id: 'sleep', name: 'Sleep & Ambient', accentColor: '#1E3264', query: 'sleep ambient rain' },
  { id: 'acoustic', name: 'Acoustic', accentColor: '#BA5D07', query: 'acoustic singer songwriter' },
  { id: 'latin', name: 'Latin', accentColor: '#E13300', query: 'latin reggaeton' },
  { id: 'classical', name: 'Classical', accentColor: '#7D4B32', query: 'classical orchestral' },
  { id: 'kpop', name: 'K-Pop', accentColor: '#E61E32', query: 'k-pop hits' },
  { id: 'country', name: 'Country', accentColor: '#D84000', query: 'country hits americana' },
  { id: 'metal', name: 'Metal', accentColor: '#4B4B55', query: 'heavy metal hard rock' },
  { id: 'afro', name: 'Afrobeats', accentColor: '#27856A', query: 'afrobeats amapiano' },
  { id: '90s', name: '90s Nostalgia', accentColor: '#503750', query: '90s classics hits' },
  { id: '80s', name: '80s Classics', accentColor: '#A56752', query: '80s synth pop classics' },
  { id: '2000s', name: '2000s Throwbacks', accentColor: '#477D95', query: '2000s throwback hits' },
  { id: 'soul', name: 'Funk & Soul', accentColor: '#BA5D07', query: 'funk soul motown' },
];

const CLIENT_ID_RE = /^[a-zA-Z0-9]{16,64}$/;
const SPOTIFY_ID_RE = /^[a-zA-Z0-9]{1,64}$/;
const SPOTIFY_URI_RE = /^spotify:(track|album|playlist|artist|episode|show):[a-zA-Z0-9]{1,64}$/;
const PKCE_SESSION_KEY = 'lyssnup_spotify_pkce_pending';
const SERVER_POLL_SESSION_KEY = 'verlune_spotify_oauth_poll';
const OAUTH_CHANNEL_NAME = 'lyssnup_spotify_oauth';

const SPOTIFY_DEFAULT_PALETTE: ColorPalette = {
  primary: '#1DB954',
  secondary: '#062c18',
  tertiary: '#4ade80',
  glow: 'rgba(29, 185, 84, 0.44)',
};

export class SpotifyApiError extends Error {
  readonly status: number;
  readonly isAuthError: boolean;
  readonly isTransient: boolean;
  readonly insufficientScope: boolean;

  constructor(
    message: string,
    options: {
      status: number;
      isAuthError: boolean;
      isTransient: boolean;
      insufficientScope?: boolean;
    }
  ) {
    super(message);
    this.name = 'SpotifyApiError';
    this.status = options.status;
    this.isAuthError = options.isAuthError;
    this.isTransient = options.isTransient;
    this.insufficientScope = Boolean(options.insufficientScope);
  }
}

export function isSpotifyAuthError(err: unknown): boolean {
  if (err instanceof SpotifyApiError) {
    return err.isAuthError;
  }
  if (err instanceof Error) {
    return /not signed in to spotify|spotify sign-in required|session expired|token refresh failed|invalid_grant|revoked/i.test(
      err.message
    );
  }
  return false;
}

export function isSpotifyInsufficientScopeError(err: unknown): boolean {
  if (err instanceof SpotifyApiError && err.insufficientScope) {
    return true;
  }
  if (err instanceof Error) {
    return /insufficient.*scope|additional spotify permissions|playlist write permission|sign out and sign back in/i.test(
      err.message
    );
  }
  return false;
}

export function isSpotifyTransientError(err: unknown): boolean {
  if (err instanceof SpotifyApiError) {
    return err.isTransient;
  }
  if (err instanceof TypeError) {
    return true; // Network fetch error
  }
  if (err instanceof Error) {
    return /temporary|network|timeout|502|503|504|429/i.test(err.message);
  }
  return false;
}

const SPOTIFY_PUBLIC_CLIENT_ID_STORAGE_KEY = 'verlune_spotify_client_id';

export interface SpotifySessionTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  clientId?: string;
}

// Held strictly in JS memory (never localStorage/sessionStorage)
let inMemorySessionToken: string | null = null;
let lastServerTokensUpdatedAt = 0;
let authEpoch = 0;
let lastAuthErrorMessage: string | null = null;

interface BrowserSpotifySession {
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: SpotifyUserProfile;
}

let browserSession: BrowserSpotifySession | null = null;
let browserRefreshPromise: Promise<BrowserSpotifySession> | null = null;
let lastBrowserRefreshAt = 0;
let cachedConfig: SpotifyConfigInfo | null = null;
let configPromise: Promise<SpotifyConfigInfo> | null = null;

const authExpiredListeners = new Set<(reason: string) => void>();
const browserTokensUpdatedListeners = new Set<(tokens: SpotifySessionTokens) => void>();
let lastAuthExpiredNoticeAt = 0;

function notifyAuthExpired(reason: string): void {
  const hadSession = Boolean(browserSession || inMemorySessionToken);
  authEpoch += 1;
  inMemorySessionToken = null;
  lastServerTokensUpdatedAt = 0;
  browserSession = null;
  const now = Date.now();
  if (!hadSession && now - lastAuthExpiredNoticeAt < 4000) {
    return;
  }
  if (now - lastAuthExpiredNoticeAt < 2000) {
    return;
  }
  lastAuthExpiredNoticeAt = now;
  for (const listener of authExpiredListeners) {
    try {
      listener(reason);
    } catch {
      // Ignore subscriber errors
    }
  }
}

function emitTokensUpdated(payload: SpotifySessionTokens): void {
  if (!payload.accessToken || !payload.refreshToken) return;
  if (payload.clientId) {
    savePublicSpotifyClientId(payload.clientId);
  }
  for (const listener of browserTokensUpdatedListeners) {
    try {
      listener(payload);
    } catch {
      // Ignore subscriber errors
    }
  }
}

function notifyBrowserTokensUpdated(): void {
  if (!browserSession?.accessToken || !browserSession?.refreshToken) return;
  emitTokensUpdated({
    accessToken: browserSession.accessToken,
    refreshToken: browserSession.refreshToken,
    expiresAt: browserSession.expiresAt,
    clientId: browserSession.clientId,
  });
}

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
  uri?: string;
  name?: string;
  images?: RawSpotifyImage[];
  genres?: string[];
  followers?: { total?: number };
}

interface RawSpotifyAlbum {
  id?: string;
  uri?: string;
  name?: string;
  album_type?: string;
  album_group?: string;
  release_date?: string;
  total_tracks?: number;
  images?: RawSpotifyImage[];
  artists?: RawSpotifyArtist[];
  tracks?: {
    items?: RawSpotifyTrack[];
  };
}

interface RawSpotifyShow {
  id?: string;
  uri?: string;
  name?: string;
  publisher?: string;
  description?: string;
  images?: RawSpotifyImage[];
  total_episodes?: number;
}

interface RawSpotifyEpisode {
  id?: string;
  uri?: string;
  type?: string;
  name?: string;
  description?: string;
  duration_ms?: number;
  release_date?: string;
  explicit?: boolean;
  images?: RawSpotifyImage[];
  show?: RawSpotifyShow;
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
  show?: RawSpotifyShow;
  images?: RawSpotifyImage[];
  description?: string;
  release_date?: string;
}

interface RawSpotifyPlaylist {
  id?: string;
  uri?: string;
  name?: string;
  description?: string;
  public?: boolean;
  collaborative?: boolean;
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

export function getSavedSpotifyClientId(): string {
  try {
    const raw = window.localStorage.getItem(SPOTIFY_PUBLIC_CLIENT_ID_STORAGE_KEY) || '';
    const trimmed = raw.trim();
    if (CLIENT_ID_RE.test(trimmed)) return trimmed;
  } catch {
    // Ignore storage errors
  }
  return getEnvPublicClientId();
}

export function savePublicSpotifyClientId(clientId?: string | null): void {
  const trimmed = (clientId || '').trim();
  if (!trimmed || !CLIENT_ID_RE.test(trimmed)) return;
  try {
    window.localStorage.setItem(SPOTIFY_PUBLIC_CLIENT_ID_STORAGE_KEY, trimmed);
  } catch {
    // Ignore storage errors
  }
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

interface PendingServerPoll {
  pollToken: string;
  redirectUri: string;
  createdAt: number;
}

function writePendingServerPoll(pending: PendingServerPoll): void {
  const serialized = JSON.stringify(pending);
  try {
    window.localStorage.setItem(SERVER_POLL_SESSION_KEY, serialized);
  } catch {
    // Ignore storage errors in restricted contexts
  }
  try {
    window.sessionStorage.setItem(SERVER_POLL_SESSION_KEY, serialized);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function readPendingServerPoll(): PendingServerPoll | null {
  try {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(SERVER_POLL_SESSION_KEY);
    } catch {
      raw = null;
    }
    if (!raw) {
      raw = window.sessionStorage.getItem(SERVER_POLL_SESSION_KEY);
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingServerPoll>;
    if (
      !parsed ||
      typeof parsed.pollToken !== 'string' ||
      typeof parsed.createdAt !== 'number' ||
      Date.now() - parsed.createdAt > 5 * 60 * 1000
    ) {
      clearPendingServerPoll();
      return null;
    }
    return {
      pollToken: parsed.pollToken,
      redirectUri: typeof parsed.redirectUri === 'string' ? parsed.redirectUri : '',
      createdAt: parsed.createdAt,
    };
  } catch {
    return null;
  }
}

function clearPendingServerPoll(): void {
  try {
    window.localStorage.removeItem(SERVER_POLL_SESSION_KEY);
  } catch {
    // Ignore
  }
  try {
    window.sessionStorage.removeItem(SERVER_POLL_SESSION_KEY);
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
    p.style.cssText = 'font-size:13px;color:#9ca3af;margin:0 0 18px;line-height:1.5;';
    p.textContent = error
      ? `Authorization cancelled (${error}). Returning to Verlune...`
      : 'Completing Spotify sign-in. Returning to Verlune...';
    const link = document.createElement('a');
    link.href = '/';
    link.textContent = 'Return to Verlune';
    link.style.cssText =
      'display:inline-block;padding:10px 18px;border-radius:999px;background:#f9fafb;color:#0d0d10;font-size:13px;font-weight:600;text-decoration:none;';
    card.appendChild(h1);
    card.appendChild(p);
    card.appendChild(link);
    wrapper.appendChild(card);
    root.appendChild(wrapper);
  }

  window.setTimeout(() => {
    try {
      if (window.opener && !window.opener.closed) {
        window.close();
      }
    } catch {
      // Ignore close errors in Custom Tabs / standalone tabs
    }
    window.setTimeout(() => {
      if (!window.closed) {
        window.location.replace('/');
      }
    }, 350);
  }, 180);

  return true;
}

function mapSpotifyShow(raw: RawSpotifyShow | null | undefined): SpotifyShowSummary | null {
  if (!raw || !raw.id || !raw.name) return null;
  return {
    id: raw.id,
    uri: raw.uri || `spotify:show:${raw.id}`,
    name: raw.name,
    publisher: raw.publisher || 'Spotify Podcast',
    description: raw.description || '',
    coverUrl: pickBestImage(raw.images),
    totalEpisodes: raw.total_episodes ?? 0,
  };
}

function mapSpotifyEpisode(
  raw: RawSpotifyEpisode | null | undefined,
  showFallback?: { id?: string; name?: string; publisher?: string; coverUrl?: string }
): SpotifyEpisodeSummary | null {
  if (!raw || !raw.uri || !raw.name) return null;
  const id = raw.id || raw.uri.split(':').pop() || raw.uri;
  const showId = raw.show?.id || showFallback?.id;
  const showName = raw.show?.name || showFallback?.name || raw.show?.publisher || showFallback?.publisher || 'Spotify Podcast';
  const coverUrl =
    pickBestImage(raw.images) ||
    pickBestImage(raw.show?.images) ||
    showFallback?.coverUrl ||
    '';
  const durationSec = Math.max(1, Math.round((raw.duration_ms ?? 0) / 1000));
  const bestOption = PROVIDER_QUALITY_OPTIONS.spotify[0];

  const track: Track = {
    id: `spotify-ep-${id}`,
    title: raw.name,
    artist: showName,
    album: showName,
    duration: durationSec,
    coverUrl,
    coverResolution: coverUrl ? '640×640' : undefined,
    coverSource: 'Spotify Podcast',
    palette: SPOTIFY_DEFAULT_PALETTE,
    source: 'spotify',
    qualityBadge: bestOption.badge,
    sampleRate: bestOption.sampleRate,
    bitDepth: bestOption.bitDepth,
    format: bestOption.format,
    bitrateKbps: bestOption.bitrateKbps,
    selectedQualityId: 'best',
    availableQualities: PROVIDER_QUALITY_OPTIONS.spotify,
    lrcLyrics: '',
    spotifyUri: raw.uri,
    spotifyId: id,
    spotifyAlbumId: showId,
    isExplicit: Boolean(raw.explicit),
    isSpokenWord: true,
    podcastShowTitle: showName,
    episodeDescription: raw.description || '',
    publishedAt: raw.release_date,
  };

  return {
    id,
    uri: raw.uri,
    name: raw.name,
    description: raw.description || '',
    showId,
    showName,
    coverUrl,
    releaseDate: raw.release_date,
    durationSec,
    isExplicit: Boolean(raw.explicit),
    track,
  };
}

function mapSpotifyTrack(
  raw: RawSpotifyTrack,
  albumFallback?: { name?: string; coverUrl?: string; id?: string; artist?: string }
): Track | null {
  if (!raw || !raw.uri || !raw.name) return null;
  if (raw.type === 'episode') {
    const ep = mapSpotifyEpisode(raw as unknown as RawSpotifyEpisode);
    return ep?.track ?? null;
  }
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
    spotifyArtistId: raw.artists?.[0]?.id,
    isExplicit: Boolean(raw.explicit),
  };
}

function mapSpotifyArtist(raw: RawSpotifyArtist): SpotifyArtistSummary | null {
  if (!raw || !raw.id || !raw.name) return null;
  return {
    id: raw.id,
    uri: raw.uri || `spotify:artist:${raw.id}`,
    name: raw.name,
    coverUrl: pickBestImage(raw.images),
    genres: Array.isArray(raw.genres) ? raw.genres.slice(0, 4) : [],
    followers: typeof raw.followers?.total === 'number' ? raw.followers.total : undefined,
  };
}

function mapSpotifyPlaylist(raw: RawSpotifyPlaylist | null | undefined): SpotifyPlaylistSummary | null {
  if (!raw || !raw.id || !raw.name) return null;
  return {
    id: raw.id,
    uri: raw.uri || `spotify:playlist:${raw.id}`,
    name: raw.name,
    description: raw.description || '',
    ownerName: raw.owner?.display_name || raw.owner?.id || 'Spotify',
    ownerId: raw.owner?.id,
    coverUrl: pickBestImage(raw.images),
    totalTracks: raw.items?.total ?? raw.tracks?.total ?? 0,
    isPublic: typeof raw.public === 'boolean' ? raw.public : undefined,
    collaborative: typeof raw.collaborative === 'boolean' ? raw.collaborative : undefined,
  };
}

function normalizeAlbumType(raw?: string): SpotifySavedAlbum['albumType'] {
  if (raw === 'album' || raw === 'single' || raw === 'compilation' || raw === 'appears_on') {
    return raw;
  }
  return undefined;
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
    artistId: raw.artists?.[0]?.id,
    albumType: normalizeAlbumType(raw.album_group || raw.album_type),
    coverUrl,
    releaseDate: raw.release_date,
    totalTracks: raw.total_tracks ?? nestedTracks.length,
    tracks: nestedTracks,
  };
}

interface ServerRequestOptions {
  skipAuthEvent?: boolean;
}

async function serverApiRequest<T>(
  path: string,
  init: RequestInit = {},
  options: ServerRequestOptions = {}
): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('X-Requested-With', 'Verlune');
  if (inMemorySessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers,
      credentials: 'include',
    });
  } catch (netErr) {
    throw new SpotifyApiError(
      netErr instanceof Error ? netErr.message : 'Network request to Spotify relay failed',
      { status: 503, isAuthError: false, isTransient: true }
    );
  }

  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string | { message?: string };
    authExpired?: boolean;
    insufficientScope?: boolean;
  };

  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string'
        ? data.error
        : data.error?.message || `Spotify API error (${res.status})`;
    const isAuthError = res.status === 401;
    const isTransient = res.status === 429 || res.status >= 500;
    const insufficientScope =
      Boolean(data.insufficientScope) ||
      (res.status === 403 && /scope|permission|insufficient/i.test(errMsg));
    if (isAuthError && !options.skipAuthEvent) {
      notifyAuthExpired(
        errMsg || 'Spotify session expired or credentials were rejected. Please sign in again.'
      );
    }
    throw new SpotifyApiError(errMsg, {
      status: res.status,
      isAuthError,
      isTransient,
      insufficientScope,
    });
  }

  return data;
}

interface RefreshBrowserOptions {
  force?: boolean;
  failedAccessToken?: string;
  minRemainingMs?: number;
}

async function executeBrowserTokenRefresh(
  session: BrowserSpotifySession
): Promise<BrowserSpotifySession> {
  if (!session.refreshToken) {
    const msg = 'Spotify session expired; please sign in again.';
    notifyAuthExpired(msg);
    throw new SpotifyApiError(msg, { status: 401, isAuthError: true, isTransient: false });
  }

  let lastStatus = 502;
  let lastErrorCode = '';
  let lastErrorDesc = '';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) {
      await new Promise((r) => window.setTimeout(r, 400));
    }

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
      client_id: session.clientId,
    });

    let res: Response;
    try {
      res = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
    } catch (netErr) {
      lastStatus = 503;
      lastErrorDesc = netErr instanceof Error ? netErr.message : 'Network error';
      continue;
    }

    lastStatus = res.status;
    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (res.ok && data.access_token) {
      session.accessToken = data.access_token;
      if (data.refresh_token) {
        session.refreshToken = data.refresh_token;
      }
      session.expiresAt = Date.now() + (data.expires_in ?? 3600) * 1000;
      lastBrowserRefreshAt = Date.now();
      notifyBrowserTokensUpdated();
      return session;
    }

    lastErrorCode = typeof data.error === 'string' ? data.error : '';
    lastErrorDesc = typeof data.error_description === 'string' ? data.error_description : '';

    const isPermanentRejection =
      (res.status === 400 || res.status === 401) &&
      (lastErrorCode === 'invalid_grant' ||
        lastErrorCode === 'invalid_client' ||
        lastErrorCode === 'unauthorized_client' ||
        /revoked|expired|invalid/i.test(lastErrorDesc || lastErrorCode));

    if (isPermanentRejection) {
      const msg = `Spotify session expired or credentials were revoked${
        lastErrorDesc ? ` (${lastErrorDesc})` : ''
      }. Please sign in again.`;
      notifyAuthExpired(msg);
      throw new SpotifyApiError(msg, { status: 401, isAuthError: true, isTransient: false });
    }

    if (res.status !== 429 && res.status < 500) {
      break;
    }
  }

  throw new SpotifyApiError(
    lastErrorDesc || `Temporary Spotify authentication error (${lastStatus})`,
    {
      status: lastStatus >= 500 ? 503 : lastStatus,
      isAuthError: false,
      isTransient: true,
    }
  );
}

async function refreshBrowserSessionIfNeeded(
  options: RefreshBrowserOptions = {}
): Promise<BrowserSpotifySession> {
  if (!browserSession) {
    throw new SpotifyApiError('Not signed in to Spotify', {
      status: 401,
      isAuthError: true,
      isTransient: false,
    });
  }

  const minRemainingMs = options.minRemainingMs ?? 90_000;
  const shouldRefreshNow = (s: BrowserSpotifySession) => {
    const now = Date.now();
    if (options.failedAccessToken && s.accessToken !== options.failedAccessToken) {
      return now >= s.expiresAt - 60_000;
    }
    if (options.force) {
      if (
        lastBrowserRefreshAt > 0 &&
        now - lastBrowserRefreshAt < 15_000 &&
        now < s.expiresAt - 60_000
      ) {
        return false;
      }
      return true;
    }
    return now >= s.expiresAt - minRemainingMs;
  };

  if (!shouldRefreshNow(browserSession)) {
    return browserSession;
  }

  if (browserRefreshPromise) {
    const updated = await browserRefreshPromise;
    if (!shouldRefreshNow(updated)) {
      return updated;
    }
  }

  const targetSession = browserSession;
  const run = executeBrowserTokenRefresh(targetSession).finally(() => {
    if (browserRefreshPromise === run) {
      browserRefreshPromise = null;
    }
  });
  browserRefreshPromise = run;
  return run;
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

  const tokenSent = session.accessToken;
  let res = await doFetch(tokenSent);
  if (res.status === 401 && session.refreshToken) {
    const refreshed = await refreshBrowserSessionIfNeeded({
      force: true,
      failedAccessToken: tokenSent,
    });
    res = await doFetch(refreshed.accessToken);
    if (res.status === 401) {
      notifyAuthExpired(
        'Spotify credentials were rejected or expired. Please sign in to Spotify again.'
      );
    }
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
    const insufficientScope =
      res.status === 403 && /scope|permission|insufficient/i.test(errMsg);
    throw new SpotifyApiError(
      insufficientScope
        ? 'Additional Spotify permissions are needed. Sign out and sign back in once to enable Spotify library sync.'
        : errMsg,
      {
        status: res.status,
        isAuthError: res.status === 401,
        isTransient: res.status === 429 || res.status >= 500,
        insufficientScope,
      }
    );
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
    product: meJson.product || 'unknown',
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
  lastBrowserRefreshAt = Date.now();
  notifyBrowserTokensUpdated();

  return user;
}

function isTrustedCallbackOrigin(origin: string, expectedRedirectOrigin: string): boolean {
  if (!origin) return false;
  return origin === window.location.origin || origin === expectedRedirectOrigin;
}

const SWR_TTL_MS = 120_000;

interface SwrEntry<T> {
  value?: T;
  fetchedAt: number;
  inFlight?: Promise<T>;
}

class SpotifyService {
  private feedCache = new Map<string, SwrEntry<unknown>>();

  subscribeAuthExpired(listener: (reason: string) => void): () => void {
    authExpiredListeners.add(listener);
    return () => {
      authExpiredListeners.delete(listener);
    };
  }

  subscribeBrowserTokensUpdated(
    listener: (tokens: SpotifySessionTokens) => void
  ): () => void {
    browserTokensUpdatedListeners.add(listener);
    return () => {
      browserTokensUpdatedListeners.delete(listener);
    };
  }

  async syncServerSessionTokens(): Promise<SpotifySessionTokens | null> {
    if (await this.isBrowserMode()) {
      return getBrowserSpotifySessionTokens();
    }
    try {
      const res = await serverApiRequest<
        SpotifySessionTokens & { tokensUpdatedAt?: number }
      >('/api/spotify/session-tokens', {}, { skipAuthEvent: true });
      if (res.accessToken && res.refreshToken) {
        if (typeof res.tokensUpdatedAt === 'number' && res.tokensUpdatedAt > 0) {
          lastServerTokensUpdatedAt = res.tokensUpdatedAt;
        }
        const tokens: SpotifySessionTokens = {
          accessToken: res.accessToken,
          refreshToken: res.refreshToken,
          expiresAt: res.expiresAt,
          clientId: res.clientId,
        };
        emitTokensUpdated(tokens);
        return tokens;
      }
      return null;
    } catch {
      return null;
    }
  }

  clearFeedCache(): void {
    this.feedCache.clear();
  }

  private async fetchWithSwr<T>(key: string, fetcher: () => Promise<T>, ttlMs = SWR_TTL_MS): Promise<T> {
    const existing = this.feedCache.get(key) as SwrEntry<T> | undefined;
    const now = Date.now();

    if (existing?.value !== undefined) {
      if (now - existing.fetchedAt < ttlMs) {
        return existing.value;
      }
      // Stale: trigger background revalidation if not already in-flight
      if (!existing.inFlight) {
        const bg = fetcher()
          .then((fresh) => {
            this.feedCache.set(key, { value: fresh, fetchedAt: Date.now() });
            return fresh;
          })
          .catch(() => existing.value as T)
          .finally(() => {
            const cur = this.feedCache.get(key) as SwrEntry<T> | undefined;
            if (cur) delete cur.inFlight;
          });
        existing.inFlight = bg;
      }
      return existing.value;
    }

    if (existing?.inFlight) {
      return existing.inFlight;
    }

    const req = fetcher()
      .then((fresh) => {
        this.feedCache.set(key, { value: fresh, fetchedAt: Date.now() });
        return fresh;
      })
      .catch((err) => {
        this.feedCache.delete(key);
        throw err;
      });
    this.feedCache.set(key, { fetchedAt: 0, inFlight: req });
    return req;
  }

  async getConfig(): Promise<SpotifyConfigInfo> {
    if (cachedConfig) return cachedConfig;
    if (configPromise) return configPromise;

    configPromise = (async () => {
      try {
        const res = await fetch('/api/spotify/config', {
          headers: { 'X-Requested-With': 'Verlune' },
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

  getAuthEpoch(): number {
    return authEpoch;
  }

  consumeLastAuthError(): string | null {
    const msg = lastAuthErrorMessage;
    lastAuthErrorMessage = null;
    return msg;
  }

  async checkSession(): Promise<SpotifyUserProfile | null> {
    const epochAtStart = authEpoch;
    const cfg = await this.getConfig();
    if (epochAtStart !== authEpoch) return null;

    // Handle same-tab browser PKCE redirect fallback if URL carries ?code=... or ?error=...
    if (cfg.mode === 'browser-pkce') {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');
      const errParam = params.get('error');
      const state = params.get('state');
      if (state && (code || errParam)) {
        const pending = readPendingPkce();
        clearPendingPkce();
        window.history.replaceState({}, document.title, window.location.pathname);
        if (errParam) {
          lastAuthErrorMessage = `Spotify authorization denied: ${errParam}`;
          return null;
        }
        if (code && pending && pending.state === state) {
          try {
            const user = await exchangeBrowserPkceCode(code, pending);
            if (epochAtStart !== authEpoch) {
              browserSession = null;
              return null;
            }
            return user;
          } catch (err) {
            lastAuthErrorMessage = err instanceof Error ? err.message : 'Spotify login failed';
            return null;
          }
        }
      }
      return browserSession?.user ?? null;
    }

    // Handle same-tab mobile OAuth redirect return via single-use opaque pollToken
    const pendingPoll = readPendingServerPoll();
    if (pendingPoll) {
      clearPendingServerPoll();
      try {
        const handoff = await serverApiRequest<{
          status: 'pending' | 'not_found' | 'success' | 'error';
          sessionToken?: string;
          user?: SpotifyUserProfile;
          error?: string;
        }>(
          `/api/spotify/auth-status?pollToken=${encodeURIComponent(pendingPoll.pollToken)}`,
          {},
          { skipAuthEvent: true }
        );
        if (epochAtStart !== authEpoch) return null;
        if (handoff.status === 'success' && handoff.user) {
          lastAuthErrorMessage = null;
          if (handoff.sessionToken) {
            inMemorySessionToken = handoff.sessionToken;
          }
          void this.syncServerSessionTokens();
          return {
            ...handoff.user,
            avatarUrl: safeImageUrl(handoff.user.avatarUrl) || undefined,
          };
        }
        if (handoff.status === 'error') {
          lastAuthErrorMessage = handoff.error || 'Spotify authentication failed';
          return null;
        }
      } catch {
        // Fall through to /api/spotify/me check
      }
    }

    try {
      const res = await serverApiRequest<{
        connected: boolean;
        sessionToken?: string;
        user: SpotifyUserProfile | null;
        tokensUpdatedAt?: number;
      }>('/api/spotify/me', {}, { skipAuthEvent: true });
      if (epochAtStart !== authEpoch) {
        return null;
      }
      if (res.connected && res.user) {
        lastAuthErrorMessage = null;
        if (res.sessionToken) {
          inMemorySessionToken = res.sessionToken;
        }
        if (
          typeof res.tokensUpdatedAt === 'number' &&
          res.tokensUpdatedAt > lastServerTokensUpdatedAt
        ) {
          lastServerTokensUpdatedAt = res.tokensUpdatedAt;
          void this.syncServerSessionTokens();
        }
        return {
          ...res.user,
          avatarUrl: safeImageUrl(res.user.avatarUrl) || undefined,
        };
      }
      inMemorySessionToken = null;
      lastServerTokensUpdatedAt = 0;
      return null;
    } catch {
      return null;
    }
  }

  private async loginWithBrowserPkce(clientIdInput?: string): Promise<SpotifyUserProfile> {
    const candidate =
      (clientIdInput || '').trim() || getSavedSpotifyClientId() || getEnvPublicClientId();
    if (!candidate || !CLIENT_ID_RE.test(candidate)) {
      throw new Error(
        'Please enter a valid 32-character Spotify App Client ID from your Spotify Developer Dashboard.'
      );
    }
    savePublicSpotifyClientId(candidate);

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
      'verlune_spotify_oauth',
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
    const epochAtStart = authEpoch;
    lastAuthErrorMessage = null;
    const cfg = await this.getConfig();
    if (cfg.mode === 'browser-pkce') {
      return this.loginWithBrowserPkce(clientId);
    }

    const effectiveClientId = (clientId || '').trim() || getSavedSpotifyClientId();
    if (effectiveClientId && CLIENT_ID_RE.test(effectiveClientId)) {
      savePublicSpotifyClientId(effectiveClientId);
    }
    const qs = effectiveClientId
      ? `?clientId=${encodeURIComponent(effectiveClientId)}`
      : '';
    const { url, redirectUri, pollToken } = await serverApiRequest<{
      url: string;
      redirectUri: string;
      pollToken?: string;
    }>(`/api/spotify/auth-url${qs}`);

    let expectedRedirectOrigin = window.location.origin;
    try {
      expectedRedirectOrigin = new URL(redirectUri).origin;
    } catch {
      // Fallback to current window origin
    }

    const popup = isMobileOrTabletDevice()
      ? null
      : window.open(
          url,
          'verlune_spotify_oauth',
          'width=520,height=740,menubar=no,toolbar=no,location=yes,resizable=yes,scrollbars=yes'
        );

    if (!popup) {
      // On mobile PWAs / strict popup blockers, continue via same-tab OAuth redirect.
      // Store single-use opaque pollToken briefly so checkSession() claims the session or error on return.
      if (pollToken) {
        writePendingServerPoll({
          pollToken,
          redirectUri,
          createdAt: Date.now(),
        });
      }
      window.location.assign(url);
      return new Promise<SpotifyUserProfile>(() => {
        // Navigation in progress
      });
    }

    return new Promise<SpotifyUserProfile>((resolve, reject) => {
      let settled = false;
      let verifyingSession = false;
      const openedAt = Date.now();
      let broadcastChannel: BroadcastChannel | null = null;

      const finishSuccess = (
        user: SpotifyUserProfile,
        sessionToken?: string,
        cookieAlreadyPinned = false
      ) => {
        if (settled) return;
        settled = true;
        cleanup();
        clearPendingServerPoll();
        if (epochAtStart !== authEpoch) {
          reject(new Error('Spotify sign-in was cancelled.'));
          return;
        }
        if (sessionToken) {
          inMemorySessionToken = sessionToken;
        }
        // Pin the Partitioned cookie inside the caller frame (crucial in embedded iframe partitions)
        if (!cookieAlreadyPinned && inMemorySessionToken) {
          void serverApiRequest('/api/spotify/me', {}, { skipAuthEvent: true }).catch(() => undefined);
        }
        void this.syncServerSessionTokens();
        resolve({
          ...user,
          avatarUrl: safeImageUrl(user.avatarUrl) || undefined,
        });
      };

      const finishError = (message: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        clearPendingServerPoll();
        reject(new Error(message));
      };

      const handleAuthPayload = (
        payload:
          | {
              type?: string;
              sessionToken?: string;
              user?: SpotifyUserProfile;
              error?: string;
            }
          | undefined
      ) => {
        if (!payload || typeof payload.type !== 'string') return;
        if (payload.type === 'SPOTIFY_AUTH_SUCCESS' && payload.user) {
          finishSuccess(payload.user, payload.sessionToken, false);
        } else if (payload.type === 'SPOTIFY_AUTH_ERROR') {
          finishError(payload.error || 'Spotify authentication failed');
        }
      };

      const verifySessionFallback = async (rejectIfMissing: boolean) => {
        if (settled || verifyingSession) return;
        verifyingSession = true;
        try {
          if (pollToken) {
            const handoff = await serverApiRequest<{
              status: 'pending' | 'not_found' | 'success' | 'error';
              sessionToken?: string;
              user?: SpotifyUserProfile;
              error?: string;
            }>(
              `/api/spotify/auth-status?pollToken=${encodeURIComponent(pollToken)}`,
              {},
              { skipAuthEvent: true }
            ).catch(() => null);

            if (handoff?.status === 'success' && handoff.user) {
              finishSuccess(handoff.user, handoff.sessionToken, true);
              return;
            }
            if (handoff?.status === 'error') {
              finishError(handoff.error || 'Spotify authentication failed');
              return;
            }
          }

          const restoredUser = await this.checkSession();
          if (restoredUser) {
            finishSuccess(restoredUser, undefined, true);
            return;
          }
          if (rejectIfMissing) {
            finishError(
              `Spotify sign-in did not complete. If you saw a redirect_uri error, add this exact Redirect URI in Spotify Developer Dashboard: ${redirectUri}`
            );
          }
        } catch {
          if (rejectIfMissing) {
            finishError(
              `Spotify sign-in did not complete. If you saw a redirect_uri error, add this exact Redirect URI in Spotify Developer Dashboard: ${redirectUri}`
            );
          }
        } finally {
          verifyingSession = false;
        }
      };

      const onWindowReturn = () => {
        if (settled || Date.now() - openedAt < 1200) return;
        if (document.visibilityState === 'visible') {
          void verifySessionFallback(false);
        }
      };

      const cleanup = () => {
        window.removeEventListener('message', onMessage);
        window.removeEventListener('focus', onWindowReturn);
        document.removeEventListener('visibilitychange', onWindowReturn);
        window.clearInterval(closedTimer);
        window.clearInterval(pollTimer);
        window.clearTimeout(timeoutTimer);
        if (broadcastChannel) {
          try {
            broadcastChannel.close();
          } catch {
            // Ignore BroadcastChannel close error
          }
          broadcastChannel = null;
        }
      };

      const onMessage = (event: MessageEvent) => {
        if (event.source !== popup) return;
        if (!isTrustedCallbackOrigin(event.origin, expectedRedirectOrigin)) return;
        handleAuthPayload(
          event.data as
            | {
                type?: string;
                sessionToken?: string;
                user?: SpotifyUserProfile;
                error?: string;
              }
            | undefined
        );
      };

      try {
        if (typeof BroadcastChannel !== 'undefined') {
          broadcastChannel = new BroadcastChannel('lyssnup_spotify_oauth');
          broadcastChannel.onmessage = (event: MessageEvent) => {
            handleAuthPayload(
              event.data as
                | {
                    type?: string;
                    sessionToken?: string;
                    user?: SpotifyUserProfile;
                    error?: string;
                  }
                | undefined
            );
          };
        }
      } catch {
        broadcastChannel = null;
      }

      const closedTimer = window.setInterval(() => {
        if (!settled && popup.closed) {
          window.setTimeout(() => {
            if (!settled) {
              void verifySessionFallback(true);
            }
          }, 350);
        }
      }, 400);

      // Gentle poll fallback in case cross-partition iframes/Custom Tabs block opener postMessage & popup.closed
      const pollTimer = window.setInterval(() => {
        if (!settled && Date.now() - openedAt >= 2000) {
          void verifySessionFallback(false);
        }
      }, 1500);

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
      window.addEventListener('focus', onWindowReturn);
      document.addEventListener('visibilitychange', onWindowReturn);
    });
  }

  async logout(): Promise<void> {
    authEpoch += 1;
    browserSession = null;
    inMemorySessionToken = null;
    lastServerTokensUpdatedAt = 0;
    lastAuthErrorMessage = null;
    this.clearFeedCache();
    clearPendingPkce();
    clearPendingServerPoll();
    if (await this.isBrowserMode()) {
      return;
    }
    try {
      await serverApiRequest('/api/spotify/logout', { method: 'POST' }, { skipAuthEvent: true });
    } catch {
      // Ignore logout errors if server already dropped session
    } finally {
      inMemorySessionToken = null;
    }
  }

  async getSdkAccessToken(forceRefresh = false): Promise<string> {
    if (await this.isBrowserMode()) {
      const active = await refreshBrowserSessionIfNeeded({
        force: forceRefresh,
        minRemainingMs: 5 * 60_000,
      });
      return active.accessToken;
    }
    const qs = forceRefresh ? '?force=1' : '';
    const res = await serverApiRequest<{
      accessToken: string;
      expiresAt: number;
      tokensUpdatedAt?: number;
    }>(`/api/spotify/sdk-token${qs}`);
    if (
      typeof res.tokensUpdatedAt === 'number' &&
      res.tokensUpdatedAt > lastServerTokensUpdatedAt
    ) {
      lastServerTokensUpdatedAt = res.tokensUpdatedAt;
      void this.syncServerSessionTokens();
    }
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
    return this.fetchWithSwr(`recently-played:${safeLimit}`, async () => {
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
    });
  }

  async getSavedAlbums(
    offset = 0,
    limit = 24
  ): Promise<{ albums: SpotifySavedAlbum[]; hasMore: boolean; total: number }> {
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    return this.fetchWithSwr(`saved-albums:${safeOffset}:${safeLimit}`, async () => {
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
    });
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
    return this.fetchWithSwr(`playlists:${safeOffset}:${safeLimit}`, async () => {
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
        .map((pl) => mapSpotifyPlaylist(pl))
        .filter((pl): pl is SpotifyPlaylistSummary => Boolean(pl));

      return {
        playlists,
        hasMore: Boolean(data.next),
        total: data.total ?? playlists.length,
      };
    });
  }

  async getPlaylistTracks(
    playlistId: string,
    offset = 0,
    limit = 50
  ): Promise<{ tracks: Track[]; hasMore: boolean; total: number; restricted?: boolean }> {
    if (!SPOTIFY_ID_RE.test(playlistId)) {
      throw new Error('Invalid Spotify playlist ID');
    }
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));

    type PlaylistItemsResp = {
      items?: Array<{ item?: RawSpotifyTrack; track?: RawSpotifyTrack }>;
      total?: number;
      next?: string | null;
      restricted?: boolean;
    };

    let data: PlaylistItemsResp;
    if (await this.isBrowserMode()) {
      // 2026 Spotify Web API uses /items with /tracks + playlist fallback, and handles 403 Dev Mode gracefully
      let res = await directSpotifyFetch(
        `/playlists/${encodeURIComponent(playlistId)}/items?limit=${safeLimit}&offset=${safeOffset}`
      );
      if (res.status === 404 || res.status === 403) {
        const legacyRes = await directSpotifyFetch(
          `/playlists/${encodeURIComponent(playlistId)}/tracks?limit=${safeLimit}&offset=${safeOffset}`
        );
        if (legacyRes.ok || (res.status === 404 && legacyRes.status !== 404)) {
          res = legacyRes;
        }
      }

      if (res.status === 403 && safeOffset === 0) {
        const plRes = await directSpotifyFetch(`/playlists/${encodeURIComponent(playlistId)}`);
        if (plRes.ok) {
          const plJson = (await plRes.json().catch(() => ({}))) as {
            tracks?: PlaylistItemsResp;
            items?: PlaylistItemsResp;
          };
          const nested = plJson.items?.items ? plJson.items : plJson.tracks;
          if (nested && Array.isArray(nested.items)) {
            const nestedTracks = nested.items
              .map((entry) => {
                const raw = entry?.item ?? entry?.track;
                return raw ? mapSpotifyTrack(raw) : null;
              })
              .filter((t): t is Track => Boolean(t));
            return {
              tracks: nestedTracks,
              hasMore: Boolean(nested.next),
              total: nested.total ?? nestedTracks.length,
              restricted: false,
            };
          }
        }
      }

      if (res.status === 403) {
        return {
          tracks: [],
          hasMore: false,
          total: 0,
          restricted: true,
        };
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
      restricted: Boolean(data.restricted),
    };
  }

  async getTopTracks(
    limit = 20,
    timeRange: 'short_term' | 'medium_term' | 'long_term' = 'medium_term'
  ): Promise<Track[]> {
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    return this.fetchWithSwr(`top-tracks:${safeLimit}:${timeRange}`, async () => {
      try {
        const data = (await this.isBrowserMode())
          ? await directSpotifyJson<{ items?: RawSpotifyTrack[] }>(
              `/me/top/tracks?limit=${safeLimit}&time_range=${timeRange}`
            )
          : await serverApiRequest<{ items?: RawSpotifyTrack[] }>(
              `/api/spotify/library?section=top-tracks&limit=${safeLimit}&timeRange=${timeRange}`
            );
        return (data.items || [])
          .map((t) => mapSpotifyTrack(t))
          .filter((t): t is Track => Boolean(t));
      } catch {
        return [];
      }
    });
  }

  async getTopArtists(
    limit = 20,
    timeRange: 'short_term' | 'medium_term' | 'long_term' = 'medium_term'
  ): Promise<SpotifyArtistSummary[]> {
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    return this.fetchWithSwr(`top-artists:${safeLimit}:${timeRange}`, async () => {
      try {
        const data = (await this.isBrowserMode())
          ? await directSpotifyJson<{ items?: RawSpotifyArtist[] }>(
              `/me/top/artists?limit=${safeLimit}&time_range=${timeRange}`
            )
          : await serverApiRequest<{ items?: RawSpotifyArtist[] }>(
              `/api/spotify/library?section=top-artists&limit=${safeLimit}&timeRange=${timeRange}`
            );
        return (data.items || [])
          .map((a) => mapSpotifyArtist(a))
          .filter((a): a is SpotifyArtistSummary => Boolean(a));
      } catch {
        return [];
      }
    });
  }

  async getFollowedArtists(
    after = '',
    limit = 24
  ): Promise<{ artists: SpotifyArtistSummary[]; nextAfter: string | null; hasMore: boolean; total: number }> {
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    const safeAfter = after && SPOTIFY_ID_RE.test(after) ? after : '';
    return this.fetchWithSwr(`followed-artists:${safeAfter}:${safeLimit}`, async () => {
      try {
        type FollowResp = {
          artists?: {
            items?: RawSpotifyArtist[];
            next?: string | null;
            cursors?: { after?: string | null };
            total?: number;
          };
        };
        const data = (await this.isBrowserMode())
          ? await directSpotifyJson<FollowResp>(
              `/me/following?type=artist&limit=${safeLimit}${safeAfter ? `&after=${encodeURIComponent(safeAfter)}` : ''}`
            )
          : await serverApiRequest<FollowResp>(
              `/api/spotify/library?section=followed-artists&limit=${safeLimit}${safeAfter ? `&after=${encodeURIComponent(safeAfter)}` : ''}`
            );
        const artists = (data.artists?.items || [])
          .map((a) => mapSpotifyArtist(a))
          .filter((a): a is SpotifyArtistSummary => Boolean(a));
        const nextAfter = data.artists?.cursors?.after || null;
        return {
          artists,
          nextAfter,
          hasMore: Boolean(data.artists?.next && nextAfter),
          total: data.artists?.total ?? artists.length,
        };
      } catch {
        return { artists: [], nextAfter: null, hasMore: false, total: 0 };
      }
    });
  }

  async getSavedShows(
    offset = 0,
    limit = 24
  ): Promise<{ shows: SpotifyShowSummary[]; hasMore: boolean; total: number }> {
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    return this.fetchWithSwr(`saved-shows:${safeOffset}:${safeLimit}`, async () => {
      try {
        type ShowResp = {
          items?: Array<{ show?: RawSpotifyShow }>;
          next?: string | null;
          total?: number;
        };
        const data = (await this.isBrowserMode())
          ? await directSpotifyJson<ShowResp>(`/me/shows?limit=${safeLimit}&offset=${safeOffset}`)
          : await serverApiRequest<ShowResp>(
              `/api/spotify/library?section=saved-shows&offset=${safeOffset}&limit=${safeLimit}`
            );
        const shows = (data.items || [])
          .map((entry) => mapSpotifyShow(entry.show))
          .filter((s): s is SpotifyShowSummary => Boolean(s));
        return {
          shows,
          hasMore: Boolean(data.next),
          total: data.total ?? shows.length,
        };
      } catch {
        return { shows: [], hasMore: false, total: 0 };
      }
    });
  }

  async getSavedEpisodes(
    offset = 0,
    limit = 24
  ): Promise<{ episodes: SpotifyEpisodeSummary[]; hasMore: boolean; total: number }> {
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    return this.fetchWithSwr(`saved-episodes:${safeOffset}:${safeLimit}`, async () => {
      try {
        type EpResp = {
          items?: Array<{ episode?: RawSpotifyEpisode }>;
          next?: string | null;
          total?: number;
        };
        const data = (await this.isBrowserMode())
          ? await directSpotifyJson<EpResp>(`/me/episodes?limit=${safeLimit}&offset=${safeOffset}`)
          : await serverApiRequest<EpResp>(
              `/api/spotify/library?section=saved-episodes&offset=${safeOffset}&limit=${safeLimit}`
            );
        const episodes = (data.items || [])
          .map((entry) => mapSpotifyEpisode(entry.episode))
          .filter((e): e is SpotifyEpisodeSummary => Boolean(e));
        return {
          episodes,
          hasMore: Boolean(data.next),
          total: data.total ?? episodes.length,
        };
      } catch {
        return { episodes: [], hasMore: false, total: 0 };
      }
    });
  }

  async getShowDetails(
    showId: string,
    offset = 0,
    limit = 20
  ): Promise<SpotifyShowDetails> {
    if (!SPOTIFY_ID_RE.test(showId)) {
      throw new Error('Invalid Spotify show ID');
    }
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));

    type ShowDetailResp = {
      show?: RawSpotifyShow | null;
      episodes?: { items?: RawSpotifyEpisode[]; next?: string | null; total?: number };
      isSaved?: boolean;
    };

    let rawData: ShowDetailResp;
    if (await this.isBrowserMode()) {
      const [showRes, epResInitial, savedRes] = await Promise.all([
        safeOffset === 0
          ? directSpotifyFetch(`/shows/${encodeURIComponent(showId)}`)
          : Promise.resolve(null),
        directSpotifyFetch(
          `/shows/${encodeURIComponent(showId)}/episodes?limit=${safeLimit}&offset=${safeOffset}`
        ),
        safeOffset === 0
          ? directSpotifyFetch(`/me/shows/contains?ids=${encodeURIComponent(showId)}`).catch(() => null)
          : Promise.resolve(null),
      ]);
      let epRes = epResInitial;
      if (epRes.status === 400 && safeLimit > 10) {
        epRes = await directSpotifyFetch(
          `/shows/${encodeURIComponent(showId)}/episodes?limit=10&offset=${safeOffset}`
        );
      }
      const showJson = showRes && showRes.ok ? ((await showRes.json().catch(() => null)) as RawSpotifyShow | null) : null;
      const epJson = epRes.ok
        ? ((await epRes.json().catch(() => ({}))) as { items?: RawSpotifyEpisode[]; next?: string | null; total?: number })
        : { items: [], next: null, total: 0 };
      let isSaved = false;
      if (savedRes && savedRes.ok) {
        const flags = (await savedRes.json().catch(() => [])) as unknown;
        if (Array.isArray(flags)) isSaved = Boolean(flags[0]);
      }
      rawData = { show: showJson, episodes: epJson, isSaved };
    } else {
      rawData = await serverApiRequest<ShowDetailResp>(
        `/api/spotify/shows/${encodeURIComponent(showId)}?offset=${safeOffset}&limit=${safeLimit}`
      );
    }

    const mappedShow: SpotifyShowSummary = (rawData.show ? mapSpotifyShow(rawData.show) : null) || {
      id: showId,
      uri: `spotify:show:${showId}`,
      name: 'Spotify Podcast',
      publisher: 'Spotify',
      description: '',
      coverUrl: '',
      totalEpisodes: rawData.episodes?.total ?? 0,
    };

    const episodes = (rawData.episodes?.items || [])
      .map((ep) =>
        mapSpotifyEpisode(ep, {
          id: mappedShow.id,
          name: mappedShow.name,
          publisher: mappedShow.publisher,
          coverUrl: mappedShow.coverUrl,
        })
      )
      .filter((ep): ep is SpotifyEpisodeSummary => Boolean(ep));

    return {
      show: mappedShow,
      episodes,
      hasMore: Boolean(rawData.episodes?.next),
      total: rawData.episodes?.total ?? episodes.length,
      isSaved: Boolean(rawData.isSaved),
    };
  }

  async getNewReleases(
    limit = 20,
    offset = 0
  ): Promise<{ albums: SpotifySavedAlbum[]; hasMore: boolean }> {
    const safeLimit = Math.max(1, Math.min(30, Math.floor(limit)));
    const safeOffset = Math.max(0, Math.floor(offset));
    type AlbumResp = { albums?: { items?: RawSpotifyAlbum[]; next?: string | null } };
    return this.fetchWithSwr(`new-releases:${safeLimit}:${safeOffset}`, async () => {
      try {
        let data: AlbumResp;
        if (await this.isBrowserMode()) {
          const res = await directSpotifyFetch(
            `/browse/new-releases?limit=${safeLimit}&offset=${safeOffset}`
          );
          if (res.ok) {
            data = (await res.json().catch(() => ({}))) as AlbumResp;
          } else {
            const year = new Date().getFullYear();
            data = await directSpotifyJson<AlbumResp>(
              `/search?${new URLSearchParams({
                q: `tag:new year:${year}`,
                type: 'album',
                limit: '10',
                offset: String(safeOffset),
              }).toString()}`
            );
          }
        } else {
          data = await serverApiRequest<AlbumResp>(
            `/api/spotify/browse/new-releases?limit=${safeLimit}&offset=${safeOffset}`
          );
        }

        const albums = (data.albums?.items || [])
          .map((a) => mapSpotifyAlbum(a))
          .filter((a): a is SpotifySavedAlbum => Boolean(a));
        return {
          albums,
          hasMore: Boolean(data.albums?.next),
        };
      } catch {
        return { albums: [], hasMore: false };
      }
    });
  }

  async getBrowseCategories(): Promise<SpotifyBrowseCategory[]> {
    type CatResp = {
      categories?: { items?: Array<{ id?: string; name?: string; icons?: RawSpotifyImage[] }> };
    };
    return this.fetchWithSwr('browse-categories:all', async () => {
      try {
        const data = (await this.isBrowserMode())
          ? await directSpotifyFetch('/browse/categories?limit=50').then(async (res) =>
              res.ok ? ((await res.json().catch(() => ({}))) as CatResp) : { categories: { items: [] } }
            )
          : await serverApiRequest<CatResp>('/api/spotify/browse/categories?limit=50');

        const apiItems = data.categories?.items || [];
        const iconByName = new Map<string, string>();
        const iconById = new Map<string, string>();
        for (const item of apiItems) {
          const url = safeImageUrl(item.icons?.[0]?.url);
          if (item.name && url) {
            iconByName.set(item.name.toLowerCase(), url);
          }
          if (item.id && url) {
            iconById.set(item.id.toLowerCase(), url);
          }
        }

        const merged: SpotifyBrowseCategory[] = SPOTIFY_BROWSE_CATEGORIES.map((cat) => ({
          ...cat,
          iconUrl:
            iconById.get(cat.id.toLowerCase()) ||
            iconByName.get(cat.name.toLowerCase()) ||
            undefined,
        }));

        const existingKeys = new Set(
          merged.flatMap((c) => [c.id.toLowerCase(), c.name.toLowerCase()])
        );

        let colorIdx = 0;
        for (const item of apiItems) {
          if (!item.id || !item.name) continue;
          const idKey = item.id.toLowerCase();
          const nameKey = item.name.toLowerCase();
          if (existingKeys.has(idKey) || existingKeys.has(nameKey)) continue;
          existingKeys.add(idKey);
          existingKeys.add(nameKey);
          merged.push({
            id: item.id,
            name: item.name,
            iconUrl: safeImageUrl(item.icons?.[0]?.url) || undefined,
            accentColor: BROWSE_ACCENT_POOL[colorIdx % BROWSE_ACCENT_POOL.length],
            query: item.name.toLowerCase(),
          });
          colorIdx += 1;
        }

        return merged;
      } catch {
        return SPOTIFY_BROWSE_CATEGORIES;
      }
    });
  }

  async getCategoryBrowseContent(
    category: SpotifyBrowseCategory,
    offset = 0
  ): Promise<SpotifyCategoryContent> {
    const safeOffset = Math.max(0, Math.floor(offset));
    type CatContentResp = {
      playlists?: { items?: (RawSpotifyPlaylist | null)[]; next?: string | null };
      albums?: { items?: RawSpotifyAlbum[]; next?: string | null };
      tracks?: { items?: RawSpotifyTrack[]; next?: string | null };
      hasMore?: boolean;
    };

    let data: CatContentResp = {};
    if (await this.isBrowserMode()) {
      const [catRes, searchRes] = await Promise.all([
        safeOffset === 0
          ? directSpotifyFetch(
              `/browse/categories/${encodeURIComponent(category.id)}/playlists?limit=20&offset=${safeOffset}`
            )
          : Promise.resolve(null),
        directSpotifyFetch(
          `/search?${new URLSearchParams({
            q: category.query,
            type: 'track,album,playlist',
            limit: '10',
            offset: String(safeOffset),
          }).toString()}`
        ),
      ]);
      const catJson =
        catRes && catRes.ok
          ? ((await catRes.json().catch(() => ({}))) as {
              playlists?: { items?: (RawSpotifyPlaylist | null)[]; next?: string | null };
            })
          : {};
      const searchJson = searchRes.ok
        ? ((await searchRes.json().catch(() => ({}))) as CatContentResp)
        : {};

      data = {
        playlists:
          catJson.playlists?.items && catJson.playlists.items.length > 0
            ? catJson.playlists
            : searchJson.playlists,
        albums: searchJson.albums,
        tracks: searchJson.tracks,
        hasMore: Boolean(
          searchJson.tracks?.next || searchJson.albums?.next || searchJson.playlists?.next
        ),
      };
    } else {
      data = await serverApiRequest<CatContentResp>(
        `/api/spotify/browse/categories/${encodeURIComponent(category.id)}/playlists?q=${encodeURIComponent(category.query)}&offset=${safeOffset}`
      );
    }

    return {
      playlists: (data.playlists?.items || [])
        .map((pl) => mapSpotifyPlaylist(pl))
        .filter((pl): pl is SpotifyPlaylistSummary => Boolean(pl)),
      albums: (data.albums?.items || [])
        .map((a) => mapSpotifyAlbum(a))
        .filter((a): a is SpotifySavedAlbum => Boolean(a)),
      tracks: (data.tracks?.items || [])
        .map((t) => mapSpotifyTrack(t))
        .filter((t): t is Track => Boolean(t)),
      hasMore: Boolean(
        data.hasMore || data.tracks?.next || data.albums?.next || data.playlists?.next
      ),
    };
  }

  async getArtistDetails(artistId: string, nameHint = ''): Promise<SpotifyArtistDetails> {
    if (!SPOTIFY_ID_RE.test(artistId)) {
      throw new Error('Invalid Spotify artist ID');
    }

    type ArtistResp = {
      artist?: RawSpotifyArtist | null;
      tracks?: RawSpotifyTrack[];
      albums?: RawSpotifyAlbum[];
      albumsHasMore?: boolean;
      albumsTotal?: number;
      playlists?: (RawSpotifyPlaylist | null)[];
      isFollowing?: boolean;
    };

    let rawData: ArtistResp;
    if (await this.isBrowserMode()) {
      const [artistRes, albumsResInitial, topTracksRes, followRes] = await Promise.all([
        directSpotifyFetch(`/artists/${encodeURIComponent(artistId)}`),
        directSpotifyFetch(
          `/artists/${encodeURIComponent(artistId)}/albums?include_groups=album,single,compilation,appears_on&limit=20`
        ),
        directSpotifyFetch(`/artists/${encodeURIComponent(artistId)}/top-tracks`),
        directSpotifyFetch(`/me/following/contains?type=artist&ids=${encodeURIComponent(artistId)}`).catch(() => null),
      ]);
      let albumsRes = albumsResInitial;
      if (albumsRes.status === 400) {
        albumsRes = await directSpotifyFetch(
          `/artists/${encodeURIComponent(artistId)}/albums?include_groups=album,single,compilation,appears_on&limit=10`
        );
      }

      const artistJson = artistRes.ok
        ? ((await artistRes.json().catch(() => null)) as RawSpotifyArtist | null)
        : null;
      const albumsJson = albumsRes.ok
        ? ((await albumsRes.json().catch(() => ({}))) as {
            items?: RawSpotifyAlbum[];
            next?: string | null;
            total?: number;
          })
        : { items: [], next: null, total: 0 };
      let tracksList = topTracksRes.ok
        ? (((await topTracksRes.json().catch(() => ({}))) as { tracks?: RawSpotifyTrack[] }).tracks || [])
        : [];
      let isFollowing = false;
      if (followRes && followRes.ok) {
        const flags = (await followRes.json().catch(() => [])) as unknown;
        if (Array.isArray(flags)) isFollowing = Boolean(flags[0]);
      }

      const resolvedName = artistJson?.name || nameHint;
      let artistPlaylists: (RawSpotifyPlaylist | null)[] = [];
      if (resolvedName) {
        const needTracksOrAlbums = tracksList.length === 0 || !albumsJson.items?.length;
        const searchRes = await directSpotifyFetch(
          `/search?${new URLSearchParams({
            q: needTracksOrAlbums
              ? `artist:"${resolvedName}"`
              : `"This Is ${resolvedName}" OR "${resolvedName}"`,
            type: needTracksOrAlbums ? 'track,album,playlist' : 'playlist',
            limit: '10',
          }).toString()}`
        );
        if (searchRes.ok) {
          const searchJson = (await searchRes.json().catch(() => ({}))) as {
            tracks?: { items?: RawSpotifyTrack[] };
            albums?: { items?: RawSpotifyAlbum[] };
            playlists?: { items?: (RawSpotifyPlaylist | null)[] };
          };
          if (tracksList.length === 0) {
            tracksList = searchJson.tracks?.items || [];
          }
          if ((!albumsJson.items || albumsJson.items.length === 0) && searchJson.albums?.items) {
            albumsJson.items = searchJson.albums.items;
          }
          artistPlaylists = searchJson.playlists?.items || [];
        }
      }

      rawData = {
        artist: artistJson,
        tracks: tracksList,
        albums: albumsJson.items || [],
        albumsHasMore: Boolean(albumsJson.next),
        albumsTotal: albumsJson.total ?? (albumsJson.items?.length || 0),
        playlists: artistPlaylists,
        isFollowing,
      };
    } else {
      const qs = nameHint ? `?name=${encodeURIComponent(nameHint.slice(0, 100))}` : '';
      rawData = await serverApiRequest<ArtistResp>(
        `/api/spotify/artists/${encodeURIComponent(artistId)}${qs}`
      );
    }

    const mappedArtist: SpotifyArtistSummary =
      (rawData.artist ? mapSpotifyArtist(rawData.artist) : null) || {
        id: artistId,
        uri: `spotify:artist:${artistId}`,
        name: nameHint || 'Spotify Artist',
        coverUrl: '',
        genres: [],
      };

    const topTracks = (rawData.tracks || [])
      .map((t) => mapSpotifyTrack(t))
      .filter((t): t is Track => Boolean(t));

    const albums = (rawData.albums || [])
      .map((a) => mapSpotifyAlbum(a))
      .filter((a): a is SpotifySavedAlbum => Boolean(a));

    const playlists = (rawData.playlists || [])
      .map((pl) => mapSpotifyPlaylist(pl))
      .filter((pl): pl is SpotifyPlaylistSummary => Boolean(pl));

    return {
      artist: mappedArtist,
      topTracks,
      albums,
      albumsHasMore: Boolean(rawData.albumsHasMore),
      albumsTotal: rawData.albumsTotal ?? albums.length,
      playlists,
      isFollowing: Boolean(rawData.isFollowing),
    };
  }

  async getArtistAlbums(
    artistId: string,
    includeGroups: string = 'album,single,compilation,appears_on',
    offset = 0,
    limit = 20
  ): Promise<{ albums: SpotifySavedAlbum[]; hasMore: boolean; total: number }> {
    if (!SPOTIFY_ID_RE.test(artistId)) {
      throw new Error('Invalid Spotify artist ID');
    }
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    type ArtistAlbumsResp = { items?: RawSpotifyAlbum[]; next?: string | null; total?: number };

    let data: ArtistAlbumsResp;
    if (await this.isBrowserMode()) {
      let res = await directSpotifyFetch(
        `/artists/${encodeURIComponent(artistId)}/albums?include_groups=${encodeURIComponent(includeGroups)}&limit=${safeLimit}&offset=${safeOffset}`
      );
      if (res.status === 400 && safeLimit > 10) {
        res = await directSpotifyFetch(
          `/artists/${encodeURIComponent(artistId)}/albums?include_groups=${encodeURIComponent(includeGroups)}&limit=10&offset=${safeOffset}`
        );
      }
      data = res.ok
        ? ((await res.json().catch(() => ({}))) as ArtistAlbumsResp)
        : { items: [], next: null, total: 0 };
    } else {
      data = await serverApiRequest<ArtistAlbumsResp>(
        `/api/spotify/artists/${encodeURIComponent(artistId)}/albums?includeGroups=${encodeURIComponent(includeGroups)}&offset=${safeOffset}&limit=${safeLimit}`
      );
    }

    const albums = (data.items || [])
      .map((a) => mapSpotifyAlbum(a))
      .filter((a): a is SpotifySavedAlbum => Boolean(a));

    return {
      albums,
      hasMore: Boolean(data.next),
      total: data.total ?? albums.length,
    };
  }

  async searchCatalog(
    query: string,
    offset = 0,
    types: SpotifySearchItemType[] = ['track', 'album', 'playlist', 'artist', 'show', 'episode']
  ): Promise<SpotifySearchResults> {
    const trimmed = query.trim().slice(0, 120);
    const safeOffset = Math.max(0, Math.floor(offset));
    const typesParam =
      types.length > 0 ? types.join(',') : 'track,album,playlist,artist,show,episode';

    type SearchResp = {
      tracks?: { items?: RawSpotifyTrack[]; next?: string | null };
      albums?: { items?: RawSpotifyAlbum[]; next?: string | null };
      playlists?: { items?: (RawSpotifyPlaylist | null)[]; next?: string | null };
      artists?: { items?: (RawSpotifyArtist | null)[]; next?: string | null };
      shows?: { items?: (RawSpotifyShow | null)[]; next?: string | null };
      episodes?: { items?: (RawSpotifyEpisode | null)[]; next?: string | null };
    };

    const data = (await this.isBrowserMode())
      ? await directSpotifyJson<SearchResp>(
          `/search?${new URLSearchParams({
            q: trimmed,
            type: typesParam,
            limit: '10',
            offset: String(safeOffset),
          }).toString()}`
        )
      : await serverApiRequest<SearchResp>(
          `/api/spotify/search?q=${encodeURIComponent(trimmed)}&type=${encodeURIComponent(typesParam)}&offset=${safeOffset}`
        );

    const tracks = (data.tracks?.items || [])
      .map((t) => mapSpotifyTrack(t))
      .filter((t): t is Track => Boolean(t));

    const albums = (data.albums?.items || [])
      .map((a) => mapSpotifyAlbum(a))
      .filter((a): a is SpotifySavedAlbum => Boolean(a));

    const playlists = (data.playlists?.items || [])
      .map((pl) => mapSpotifyPlaylist(pl))
      .filter((pl): pl is SpotifyPlaylistSummary => Boolean(pl));

    const artists = (data.artists?.items || [])
      .map((ar) => (ar ? mapSpotifyArtist(ar) : null))
      .filter((ar): ar is SpotifyArtistSummary => Boolean(ar));

    const shows = (data.shows?.items || [])
      .map((sh) => mapSpotifyShow(sh))
      .filter((sh): sh is SpotifyShowSummary => Boolean(sh));

    const episodes = (data.episodes?.items || [])
      .map((ep) => mapSpotifyEpisode(ep))
      .filter((ep): ep is SpotifyEpisodeSummary => Boolean(ep));

    return {
      tracks,
      albums,
      playlists,
      artists,
      shows,
      episodes,
      hasMore: {
        tracks: Boolean(data.tracks?.next),
        albums: Boolean(data.albums?.next),
        playlists: Boolean(data.playlists?.next),
        artists: Boolean(data.artists?.next),
        shows: Boolean(data.shows?.next),
        episodes: Boolean(data.episodes?.next),
      },
    };
  }

  async checkSavedStates(
    type: 'tracks' | 'albums' | 'artists' | 'shows',
    ids: string[]
  ): Promise<{ map: Record<string, boolean>; insufficientScope?: boolean }> {
    const cleanIds = Array.from(
      new Set(ids.filter((id) => typeof id === 'string' && SPOTIFY_ID_RE.test(id)))
    ).slice(0, 40);
    if (cleanIds.length === 0) return { map: {} };

    if (await this.isBrowserMode()) {
      const joined = cleanIds.map((id) => encodeURIComponent(id)).join(',');
      const endpoint =
        type === 'tracks'
          ? `/me/tracks/contains?ids=${joined}`
          : type === 'albums'
            ? `/me/albums/contains?ids=${joined}`
            : type === 'artists'
              ? `/me/following/contains?type=artist&ids=${joined}`
              : `/me/shows/contains?ids=${joined}`;
      const res = await directSpotifyFetch(endpoint);
      if (!res.ok) {
        return { map: {}, insufficientScope: res.status === 403 };
      }
      const flags = (await res.json().catch(() => [])) as unknown;
      const map: Record<string, boolean> = {};
      if (Array.isArray(flags)) {
        cleanIds.forEach((id, idx) => {
          map[id] = Boolean(flags[idx]);
        });
      }
      return { map };
    }

    const joined = cleanIds.map((id) => encodeURIComponent(id)).join(',');
    return serverApiRequest<{ map: Record<string, boolean>; insufficientScope?: boolean }>(
      `/api/spotify/library/contains?type=${type}&ids=${joined}`
    );
  }

  async setTracksSaved(trackIds: string[], save: boolean): Promise<void> {
    const cleanIds = trackIds.filter((id) => SPOTIFY_ID_RE.test(id)).slice(0, 40);
    if (cleanIds.length === 0) return;
    if (await this.isBrowserMode()) {
      const joined = cleanIds.map((id) => encodeURIComponent(id)).join(',');
      await directSpotifyJson(`/me/tracks?ids=${joined}`, {
        method: save ? 'PUT' : 'DELETE',
      });
    } else {
      await serverApiRequest('/api/spotify/library/tracks', {
        method: save ? 'PUT' : 'DELETE',
        body: JSON.stringify({ ids: cleanIds }),
      });
    }
    this.clearFeedCache();
  }

  async setAlbumsSaved(albumIds: string[], save: boolean): Promise<void> {
    const cleanIds = albumIds.filter((id) => SPOTIFY_ID_RE.test(id)).slice(0, 40);
    if (cleanIds.length === 0) return;
    if (await this.isBrowserMode()) {
      const joined = cleanIds.map((id) => encodeURIComponent(id)).join(',');
      await directSpotifyJson(`/me/albums?ids=${joined}`, {
        method: save ? 'PUT' : 'DELETE',
      });
    } else {
      await serverApiRequest('/api/spotify/library/albums', {
        method: save ? 'PUT' : 'DELETE',
        body: JSON.stringify({ ids: cleanIds }),
      });
    }
    this.clearFeedCache();
  }

  async setArtistsFollowed(artistIds: string[], follow: boolean): Promise<void> {
    const cleanIds = artistIds.filter((id) => SPOTIFY_ID_RE.test(id)).slice(0, 40);
    if (cleanIds.length === 0) return;
    if (await this.isBrowserMode()) {
      const joined = cleanIds.map((id) => encodeURIComponent(id)).join(',');
      await directSpotifyJson(`/me/following?type=artist&ids=${joined}`, {
        method: follow ? 'PUT' : 'DELETE',
      });
    } else {
      await serverApiRequest('/api/spotify/library/following', {
        method: follow ? 'PUT' : 'DELETE',
        body: JSON.stringify({ ids: cleanIds }),
      });
    }
    this.clearFeedCache();
  }

  async setShowsSaved(showIds: string[], save: boolean): Promise<void> {
    const cleanIds = showIds.filter((id) => SPOTIFY_ID_RE.test(id)).slice(0, 40);
    if (cleanIds.length === 0) return;
    if (await this.isBrowserMode()) {
      const joined = cleanIds.map((id) => encodeURIComponent(id)).join(',');
      await directSpotifyJson(`/me/shows?ids=${joined}`, {
        method: save ? 'PUT' : 'DELETE',
      });
    } else {
      await serverApiRequest('/api/spotify/library/shows', {
        method: save ? 'PUT' : 'DELETE',
        body: JSON.stringify({ ids: cleanIds }),
      });
    }
    this.clearFeedCache();
  }

  async createPlaylist(params: {
    name: string;
    description?: string;
    isPublic?: boolean;
  }): Promise<SpotifyPlaylistSummary> {
    const name = params.name.trim().slice(0, 100);
    if (!name) throw new Error('Playlist name is required');
    const description = (params.description || '').trim().slice(0, 300);
    const isPublic = Boolean(params.isPublic);

    let raw: RawSpotifyPlaylist;
    if (await this.isBrowserMode()) {
      const session = await refreshBrowserSessionIfNeeded();
      const res = await directSpotifyFetch(
        `/users/${encodeURIComponent(session.user.id)}/playlists`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, description, public: isPublic }),
        }
      );
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: { message?: string } | string;
        };
        const msg =
          typeof errJson.error === 'string'
            ? errJson.error
            : errJson.error?.message || `Failed to create playlist (${res.status})`;
        const insufficientScope =
          res.status === 403 && /scope|permission|insufficient/i.test(msg || 'scope');
        throw new SpotifyApiError(
          insufficientScope
            ? 'Playlist write permission required. Sign out and sign back in once to create Spotify playlists.'
            : msg,
          { status: res.status, isAuthError: res.status === 401, isTransient: false, insufficientScope }
        );
      }
      raw = (await res.json()) as RawSpotifyPlaylist;
    } else {
      raw = await serverApiRequest<RawSpotifyPlaylist>('/api/spotify/playlists', {
        method: 'POST',
        body: JSON.stringify({ name, description, isPublic }),
      });
    }

    this.clearFeedCache();
    const mapped = mapSpotifyPlaylist(raw);
    if (!mapped) {
      throw new Error('Could not parse created playlist');
    }
    return mapped;
  }

  async addTracksToPlaylist(playlistId: string, uris: string[]): Promise<void> {
    if (!SPOTIFY_ID_RE.test(playlistId)) throw new Error('Invalid Spotify playlist ID');
    const cleanUris = uris.filter((u) => SPOTIFY_URI_RE.test(u)).slice(0, 50);
    if (cleanUris.length === 0) return;

    if (await this.isBrowserMode()) {
      let res = await directSpotifyFetch(
        `/playlists/${encodeURIComponent(playlistId)}/items`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uris: cleanUris }),
        }
      );
      if (res.status === 404 || res.status === 403) {
        const legacyRes = await directSpotifyFetch(
          `/playlists/${encodeURIComponent(playlistId)}/tracks`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uris: cleanUris }),
          }
        );
        if (legacyRes.ok || res.status === 404) res = legacyRes;
      }
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: { message?: string } | string;
        };
        const msg =
          typeof errJson.error === 'string'
            ? errJson.error
            : errJson.error?.message || `Failed to add items to playlist (${res.status})`;
        const insufficientScope =
          res.status === 403 && /scope|permission|insufficient/i.test(msg || '');
        throw new SpotifyApiError(msg, {
          status: res.status,
          isAuthError: res.status === 401,
          isTransient: false,
          insufficientScope,
        });
      }
    } else {
      await serverApiRequest(`/api/spotify/playlists/${encodeURIComponent(playlistId)}/tracks`, {
        method: 'POST',
        body: JSON.stringify({ uris: cleanUris }),
      });
    }
    this.clearFeedCache();
  }

  async removeTracksFromPlaylist(playlistId: string, uris: string[]): Promise<void> {
    if (!SPOTIFY_ID_RE.test(playlistId)) throw new Error('Invalid Spotify playlist ID');
    const cleanUris = uris.filter((u) => SPOTIFY_URI_RE.test(u)).slice(0, 50);
    if (cleanUris.length === 0) return;

    if (await this.isBrowserMode()) {
      let res = await directSpotifyFetch(
        `/playlists/${encodeURIComponent(playlistId)}/items`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: cleanUris.map((uri) => ({ uri })) }),
        }
      );
      if (res.status === 404 || res.status === 400 || res.status === 403) {
        const legacyRes = await directSpotifyFetch(
          `/playlists/${encodeURIComponent(playlistId)}/tracks`,
          {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tracks: cleanUris.map((uri) => ({ uri })) }),
          }
        );
        if (legacyRes.ok || res.status === 404) res = legacyRes;
      }
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: { message?: string } | string;
        };
        const msg =
          typeof errJson.error === 'string'
            ? errJson.error
            : errJson.error?.message || `Failed to remove items from playlist (${res.status})`;
        const insufficientScope =
          res.status === 403 && /scope|permission|insufficient/i.test(msg || '');
        throw new SpotifyApiError(msg, {
          status: res.status,
          isAuthError: res.status === 401,
          isTransient: false,
          insufficientScope,
        });
      }
    } else {
      await serverApiRequest(`/api/spotify/playlists/${encodeURIComponent(playlistId)}/tracks`, {
        method: 'DELETE',
        body: JSON.stringify({ uris: cleanUris }),
      });
    }
    this.clearFeedCache();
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
      item?: RawSpotifyTrack;
      device?: { id?: string; volume_percent?: number | null };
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
      const mappedTrack = state.item ? mapSpotifyTrack(state.item) ?? undefined : undefined;
      return {
        active: true,
        isPlaying: Boolean(state.is_playing),
        progressMs: state.progress_ms ?? 0,
        durationMs: state.item?.duration_ms ?? 0,
        trackUri: state.item?.uri,
        deviceId: state.device?.id,
        volumePercent: state.device?.volume_percent ?? null,
        currentTrack: mappedTrack,
      };
    }

    const data = await serverApiRequest<{
      active: boolean;
      state: RawState | null;
    }>('/api/spotify/player');

    if (!data.active || !data.state) {
      return { active: false, isPlaying: false, progressMs: 0, durationMs: 0 };
    }

    const mappedTrack = data.state.item ? mapSpotifyTrack(data.state.item) ?? undefined : undefined;
    return {
      active: true,
      isPlaying: Boolean(data.state.is_playing),
      progressMs: data.state.progress_ms ?? 0,
      durationMs: data.state.item?.duration_ms ?? 0,
      trackUri: data.state.item?.uri,
      deviceId: data.state.device?.id,
      volumePercent: data.state.device?.volume_percent ?? null,
      currentTrack: mappedTrack,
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

  async skipNext(deviceId?: string): Promise<void> {
    if (await this.isBrowserMode()) {
      const qs =
        deviceId && SPOTIFY_ID_RE.test(deviceId)
          ? `?device_id=${encodeURIComponent(deviceId)}`
          : '';
      await directSpotifyJson(`/me/player/next${qs}`, { method: 'POST' });
      return;
    }
    const qs = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : '';
    await serverApiRequest(`/api/spotify/player/next${qs}`, { method: 'POST' });
  }

  async skipPrevious(deviceId?: string): Promise<void> {
    if (await this.isBrowserMode()) {
      const qs =
        deviceId && SPOTIFY_ID_RE.test(deviceId)
          ? `?device_id=${encodeURIComponent(deviceId)}`
          : '';
      await directSpotifyJson(`/me/player/previous${qs}`, { method: 'POST' });
      return;
    }
    const qs = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : '';
    await serverApiRequest(`/api/spotify/player/previous${qs}`, { method: 'POST' });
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

  async getTrackAudioAnalysis(trackId: string): Promise<{
    tempo?: number;
    loudnessDb?: number;
    timeline: Array<{ t: number; db: number; peakDb: number }>;
  } | null> {
    if (!SPOTIFY_ID_RE.test(trackId)) return null;
    try {
      if (await this.isBrowserMode()) {
        const res = await directSpotifyFetch(`/audio-analysis/${encodeURIComponent(trackId)}`);
        if (!res.ok) return null;
        const raw = (await res.json().catch(() => null)) as {
          track?: { tempo?: number; loudness?: number; duration?: number };
          segments?: Array<{ start?: number; loudness_start?: number; loudness_max?: number }>;
        } | null;
        const segments = Array.isArray(raw?.segments) ? raw.segments : [];
        if (segments.length < 4) return null;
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
        return timeline.length >= 4
          ? { tempo: raw?.track?.tempo, loudnessDb: raw?.track?.loudness, timeline }
          : null;
      }

      const analysisHeaders: Record<string, string> = {
        Accept: 'application/json',
        'X-Requested-With': 'Verlune',
      };
      if (inMemorySessionToken) {
        analysisHeaders.Authorization = `Bearer ${inMemorySessionToken}`;
      }
      const res = await fetch(`/api/spotify/audio-analysis/${encodeURIComponent(trackId)}`, {
        credentials: 'include',
        headers: analysisHeaders,
      });
      if (!res.ok) return null;
      const data = (await res.json().catch(() => null)) as {
        available?: boolean;
        tempo?: number;
        loudnessDb?: number;
        timeline?: Array<{ t: number; db: number; peakDb: number }>;
      } | null;
      if (!data?.available || !Array.isArray(data.timeline) || data.timeline.length < 4) {
        return null;
      }
      return {
        tempo: data.tempo,
        loudnessDb: data.loudnessDb,
        timeline: data.timeline,
      };
    } catch {
      return null;
    }
  }
}

export function getBrowserSpotifySessionTokens(): SpotifySessionTokens | null {
  if (!browserSession?.accessToken || !browserSession?.refreshToken) return null;
  return {
    accessToken: browserSession.accessToken,
    refreshToken: browserSession.refreshToken,
    expiresAt: browserSession.expiresAt,
    clientId: browserSession.clientId,
  };
}

export async function getActiveSpotifySessionTokens(): Promise<SpotifySessionTokens | null> {
  if (browserSession?.accessToken && browserSession?.refreshToken) {
    return getBrowserSpotifySessionTokens();
  }
  const cfg = await spotifyService.getConfig();
  if (cfg.mode === 'server') {
    return spotifyService.syncServerSessionTokens();
  }
  return null;
}

export async function restoreSpotifySession(
  tokens: SpotifySessionTokens
): Promise<boolean> {
  if (!tokens.accessToken || !tokens.refreshToken) return false;
  const epochAtStart = authEpoch;
  try {
    const cfg = await spotifyService.getConfig();
    if (epochAtStart !== authEpoch) return false;
    const resolvedClientId =
      (tokens.clientId || '').trim() || getSavedSpotifyClientId() || getEnvPublicClientId();
    if (resolvedClientId) {
      savePublicSpotifyClientId(resolvedClientId);
    }

    if (cfg.mode === 'server') {
      const res = await serverApiRequest<{
        connected: boolean;
        sessionToken?: string;
        user?: SpotifyUserProfile;
        tokens?: SpotifySessionTokens;
        tokensUpdatedAt?: number;
      }>(
        '/api/spotify/restore-session',
        {
          method: 'POST',
          body: JSON.stringify({
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            expiresAt: tokens.expiresAt,
            clientId: resolvedClientId || undefined,
          }),
        },
        { skipAuthEvent: true }
      );
      if (epochAtStart !== authEpoch) {
        return false;
      }
      if (res.connected && res.sessionToken) {
        inMemorySessionToken = res.sessionToken;
        if (typeof res.tokensUpdatedAt === 'number' && res.tokensUpdatedAt > 0) {
          lastServerTokensUpdatedAt = res.tokensUpdatedAt;
        }
        if (res.tokens?.accessToken && res.tokens?.refreshToken) {
          emitTokensUpdated(res.tokens);
        }
        return true;
      }
      return false;
    }

    if (!resolvedClientId || !CLIENT_ID_RE.test(resolvedClientId)) return false;

    browserSession = {
      clientId: resolvedClientId,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
      user: {
        id: 'restored',
        displayName: 'Spotify User',
        product: 'unknown',
        country: undefined,
        avatarUrl: undefined,
      },
    };
    const refreshed = await refreshBrowserSessionIfNeeded({ minRemainingMs: 5 * 60_000 });
    const meRes = await fetch('https://api.spotify.com/v1/me', {
      headers: { Authorization: `Bearer ${refreshed.accessToken}` },
    });
    if (!meRes.ok) {
      if (meRes.status === 401 || meRes.status === 403) {
        browserSession = null;
      }
      return false;
    }
    const me = (await meRes.json()) as {
      id?: string;
      display_name?: string;
      product?: string;
      country?: string;
      images?: Array<{ url?: string }>;
    };
    browserSession = {
      ...refreshed,
      user: {
        id: me.id || 'spotify-user',
        displayName: me.display_name || 'Spotify User',
        product: me.product || 'unknown',
        country: me.country || undefined,
        avatarUrl: me.images?.[0]?.url || undefined,
      },
    };
    notifyBrowserTokensUpdated();
    return true;
  } catch {
    return false;
  }
}

export const restoreBrowserSpotifySession = restoreSpotifySession;

export const spotifyService = new SpotifyService();
