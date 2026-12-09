/**
 * Optional scrobbling service supporting ListenBrainz and Last.fm.
 * Configuration is persisted in localStorage under 'verlune_scrobble_config'.
 */

const STORAGE_KEY = 'verlune_scrobble_config';
const LISTENBRAINZ_API_URL = 'https://api.listenbrainz.org/1/submit-listens';
const LASTFM_API_URL = 'https://ws.audioscrobbler.com/2.0/';

export interface ListenBrainzConfig {
  enabled: boolean;
  userToken: string;
}

export interface LastFmConfig {
  enabled: boolean;
  apiKey: string;
  sessionKey: string;
}

export interface ScrobbleConfig {
  enabled: boolean;
  listenBrainz: ListenBrainzConfig;
  lastFm: LastFmConfig;
}

export interface ScrobbleTrackInput {
  title: string;
  artist: string;
  album?: string;
  durationSeconds?: number;
}

const DEFAULT_CONFIG: ScrobbleConfig = {
  enabled: false,
  listenBrainz: {
    enabled: false,
    userToken: '',
  },
  lastFm: {
    enabled: false,
    apiKey: '',
    sessionKey: '',
  },
};

function cloneDefaultConfig(): ScrobbleConfig {
  return {
    enabled: DEFAULT_CONFIG.enabled,
    listenBrainz: { ...DEFAULT_CONFIG.listenBrainz },
    lastFm: { ...DEFAULT_CONFIG.lastFm },
  };
}

/**
 * Retrieves the current scrobbling configuration from localStorage.
 * Returns a safe default configuration if unavailable or malformed.
 */
export function getScrobbleConfig(): ScrobbleConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return cloneDefaultConfig();
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return cloneDefaultConfig();
    }

    const parsed = JSON.parse(raw) as Partial<ScrobbleConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      listenBrainz: {
        enabled: Boolean(parsed.listenBrainz?.enabled),
        userToken: typeof parsed.listenBrainz?.userToken === 'string'
          ? parsed.listenBrainz.userToken.trim()
          : '',
      },
      lastFm: {
        enabled: Boolean(parsed.lastFm?.enabled),
        apiKey: typeof parsed.lastFm?.apiKey === 'string'
          ? parsed.lastFm.apiKey.trim()
          : '',
        sessionKey: typeof parsed.lastFm?.sessionKey === 'string'
          ? parsed.lastFm.sessionKey.trim()
          : '',
      },
    };
  } catch {
    return cloneDefaultConfig();
  }
}

/**
 * Persists the scrobbling configuration to localStorage.
 */
export function saveScrobbleConfig(config: ScrobbleConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }

  try {
    const normalised: ScrobbleConfig = {
      enabled: Boolean(config.enabled),
      listenBrainz: {
        enabled: Boolean(config.listenBrainz?.enabled),
        userToken: typeof config.listenBrainz?.userToken === 'string'
          ? config.listenBrainz.userToken.trim()
          : '',
      },
      lastFm: {
        enabled: Boolean(config.lastFm?.enabled),
        apiKey: typeof config.lastFm?.apiKey === 'string'
          ? config.lastFm.apiKey.trim()
          : '',
        sessionKey: typeof config.lastFm?.sessionKey === 'string'
          ? config.lastFm.sessionKey.trim()
          : '',
      },
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalised));
  } catch {
    // Ignore storage quota or serialisation errors so playback is unaffected.
  }
}

async function submitToListenBrainz(
  track: ScrobbleTrackInput,
  userToken: string,
  listenedAt: number,
): Promise<void> {
  const additionalInfo: Record<string, unknown> = {
    media_player: 'Verlune',
  };
  if (typeof track.durationSeconds === 'number' && Number.isFinite(track.durationSeconds) && track.durationSeconds > 0) {
    additionalInfo.duration = Math.round(track.durationSeconds);
  }

  const trackMetadata: Record<string, unknown> = {
    artist_name: track.artist,
    track_name: track.title,
    additional_info: additionalInfo,
  };
  if (track.album) {
    trackMetadata.release_name = track.album;
  }

  const response = await fetch(LISTENBRAINZ_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Token ${userToken}`,
    },
    body: JSON.stringify({
      listen_type: 'single',
      payload: [
        {
          listened_at: listenedAt,
          track_metadata: trackMetadata,
        },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`ListenBrainz scrobble failed with status ${response.status}`);
  }
}

async function submitToLastFm(
  track: ScrobbleTrackInput,
  apiKey: string,
  sessionKey: string,
  timestamp: number,
): Promise<void> {
  const params = new URLSearchParams({
    method: 'track.scrobble',
    artist: track.artist,
    track: track.title,
    timestamp: String(timestamp),
    api_key: apiKey,
    sk: sessionKey,
    format: 'json',
  });

  if (track.album) {
    params.set('album', track.album);
  }
  if (typeof track.durationSeconds === 'number' && Number.isFinite(track.durationSeconds) && track.durationSeconds > 0) {
    params.set('duration', String(Math.round(track.durationSeconds)));
  }

  const response = await fetch(LASTFM_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });

  if (!response.ok) {
    throw new Error(`Last.fm scrobble failed with status ${response.status}`);
  }
}

/**
 * Scrobbles a played track to all enabled and configured providers.
 * Safely no-ops if scrobbling is disabled, unconfigured, or missing required metadata.
 */
export async function scrobbleTrack(track: ScrobbleTrackInput): Promise<void> {
  const config = getScrobbleConfig();
  if (!config.enabled) {
    return;
  }

  const title = track.title?.trim();
  const artist = track.artist?.trim();
  if (!title || !artist) {
    return;
  }

  const normalisedTrack: ScrobbleTrackInput = {
    title,
    artist,
    album: track.album?.trim() || undefined,
    durationSeconds: track.durationSeconds,
  };

  const timestamp = Math.floor(Date.now() / 1000);
  const tasks: Promise<void>[] = [];

  if (config.listenBrainz.enabled && config.listenBrainz.userToken) {
    tasks.push(submitToListenBrainz(normalisedTrack, config.listenBrainz.userToken, timestamp));
  }

  if (config.lastFm.enabled && config.lastFm.apiKey && config.lastFm.sessionKey) {
    tasks.push(submitToLastFm(normalisedTrack, config.lastFm.apiKey, config.lastFm.sessionKey, timestamp));
  }

  if (tasks.length === 0) {
    return;
  }

  await Promise.allSettled(tasks);
}
