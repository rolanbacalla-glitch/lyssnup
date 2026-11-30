import { PROVIDER_QUALITY_OPTIONS } from '../data/demoLibrary';
import type {
  ColorPalette,
  SpotifyDevice,
  SpotifyPlaylistSummary,
  SpotifySavedAlbum,
  SpotifyUserProfile,
  Track,
} from '../types/media';

export interface SpotifyConfigInfo {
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

const SPOTIFY_DEFAULT_PALETTE: ColorPalette = {
  primary: '#1DB954',
  secondary: '#062c18',
  tertiary: '#4ade80',
  glow: 'rgba(29, 185, 84, 0.44)',
};

// Held strictly in JS memory (never localStorage/sessionStorage)
let inMemorySessionToken: string | null = null;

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

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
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

function isTrustedCallbackOrigin(origin: string, expectedRedirectOrigin: string): boolean {
  if (!origin) return false;
  return origin === window.location.origin || origin === expectedRedirectOrigin;
}

class SpotifyService {
  async getConfig(): Promise<SpotifyConfigInfo> {
    return apiRequest<SpotifyConfigInfo>('/api/spotify/config');
  }

  hasSession(): boolean {
    return Boolean(inMemorySessionToken);
  }

  async checkSession(): Promise<SpotifyUserProfile | null> {
    try {
      const res = await apiRequest<{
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

  async loginWithPopup(clientId?: string): Promise<SpotifyUserProfile> {
    const qs = clientId?.trim()
      ? `?clientId=${encodeURIComponent(clientId.trim())}`
      : '';
    const { url, redirectUri } = await apiRequest<{ url: string; redirectUri: string }>(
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
          // Give postMessage a tiny beat to deliver before treating close as cancelled
          window.setTimeout(() => {
            if (!settled) {
              settled = true;
              cleanup();
              reject(new Error('Spotify login window was closed before completing sign-in.'));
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
    try {
      await apiRequest('/api/spotify/logout', { method: 'POST' });
    } finally {
      inMemorySessionToken = null;
    }
  }

  async getSdkAccessToken(): Promise<string> {
    const res = await apiRequest<{ accessToken: string; expiresAt: number }>(
      '/api/spotify/sdk-token'
    );
    return res.accessToken;
  }

  async getSavedTracks(offset = 0, limit = 30): Promise<{ tracks: Track[]; hasMore: boolean; total: number }> {
    const data = await apiRequest<{
      items?: Array<{ track?: RawSpotifyTrack }>;
      total?: number;
      next?: string | null;
    }>(`/api/spotify/library?section=saved-tracks&offset=${offset}&limit=${limit}`);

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
    const data = await apiRequest<{
      items?: Array<{ track?: RawSpotifyTrack }>;
    }>(`/api/spotify/library?section=recently-played&limit=${limit}`);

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
    const data = await apiRequest<{
      items?: Array<{ album?: RawSpotifyAlbum }>;
      total?: number;
      next?: string | null;
    }>(`/api/spotify/library?section=saved-albums&offset=${offset}&limit=${limit}`);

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
    const raw = await apiRequest<RawSpotifyAlbum>(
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
    const data = await apiRequest<{
      items?: RawSpotifyPlaylist[];
      total?: number;
      next?: string | null;
    }>(`/api/spotify/library?section=playlists&offset=${offset}&limit=${limit}`);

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
    const data = await apiRequest<{
      items?: Array<{ item?: RawSpotifyTrack; track?: RawSpotifyTrack }>;
      total?: number;
      next?: string | null;
    }>(
      `/api/spotify/playlists/${encodeURIComponent(playlistId)}/tracks?offset=${offset}&limit=${limit}`
    );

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
    const data = await apiRequest<{
      tracks?: { items?: RawSpotifyTrack[] };
      albums?: { items?: RawSpotifyAlbum[] };
      playlists?: { items?: (RawSpotifyPlaylist | null)[] };
    }>(
      `/api/spotify/search?q=${encodeURIComponent(query)}&type=track,album,playlist&offset=${offset}`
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
    const data = await apiRequest<{ devices?: SpotifyDevice[] }>('/api/spotify/devices');
    return data.devices || [];
  }

  async getPlaybackState(): Promise<SpotifyPlaybackSnapshot> {
    const data = await apiRequest<{
      active: boolean;
      state: {
        is_playing?: boolean;
        progress_ms?: number;
        item?: { uri?: string; duration_ms?: number };
        device?: { id?: string };
      } | null;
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
    await apiRequest('/api/spotify/player/play', {
      method: 'PUT',
      body: JSON.stringify(params),
    });
  }

  async pausePlayback(deviceId?: string): Promise<void> {
    const qs = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : '';
    await apiRequest(`/api/spotify/player/pause${qs}`, { method: 'PUT' });
  }

  async seekPlayback(positionMs: number, deviceId?: string): Promise<void> {
    const qs = new URLSearchParams({ positionMs: String(Math.floor(positionMs)) });
    if (deviceId) qs.set('deviceId', deviceId);
    await apiRequest(`/api/spotify/player/seek?${qs.toString()}`, { method: 'PUT' });
  }

  async setVolume(volumePercent: number, deviceId?: string): Promise<void> {
    const qs = new URLSearchParams({
      volumePercent: String(Math.max(0, Math.min(100, Math.round(volumePercent)))),
    });
    if (deviceId) qs.set('deviceId', deviceId);
    await apiRequest(`/api/spotify/player/volume?${qs.toString()}`, { method: 'PUT' });
  }

  async transferPlayback(deviceId: string, play = false): Promise<void> {
    await apiRequest('/api/spotify/player/transfer', {
      method: 'PUT',
      body: JSON.stringify({ deviceId, play }),
    });
  }
}

export const spotifyService = new SpotifyService();
