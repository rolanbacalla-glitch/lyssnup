import type { SpotifyAdapterStatus } from '../../audio/SpotifyAdapter';
import type { UPnPBridgeMode, UPnPSocketStatus } from '../../audio/UPnPBridgeAdapter';
import { stripBridgeTokenFromUrl } from '../../services/upnpBridgeCredentials';
import {
  SOUNDCLOUD_SOURCE_ENABLED,
  type ExternalAuthStatusBundle,
} from '../../services/externalSourcesService';
import type { SpotifyUserProfile } from '../../types/media';

export type SourceId =
  | 'spotify'
  | 'youtube-music'
  | 'soundcloud'
  | 'mixcloud'
  | 'network-servers'
  | 'local-folders';

export type SourceStatusKind = 'connected' | 'not-connected' | 'limited';

export const SOURCE_STATUS_LABELS: Record<SourceStatusKind, string> = {
  connected: 'Connected',
  'not-connected': 'Not connected',
  limited: 'Limited',
};

export interface SourceRowDescriptor {
  id: SourceId;
  name: string;
  status: SourceStatusKind;
  statusLabel: string;
  detail: string;
}

export interface SourcesStatusInput {
  spotifyUser?: SpotifyUserProfile | null;
  spotifySdkStatus?: Pick<SpotifyAdapterStatus, 'sdkReady' | 'sdkError'> | null;
  isSpotifyRestoring?: boolean;
  youtubeApiKeyConfigured?: boolean;
  youtubeAvailable?: boolean;
  externalAuth?: ExternalAuthStatusBundle | null;
  soundCloudSearchEnabled?: boolean;
  mixcloudPublicAvailable?: boolean;
  upnpMode?: UPnPBridgeMode;
  upnpSocketStatus?: UPnPSocketStatus;
  upnpServerCount?: number;
  upnpBridgeUrl?: string;
  localFolderCount?: number;
  savedLocalFolderCount?: number;
  localTrackCount?: number;
}

export interface SourcesStatusSummary {
  connectedCount: number;
  limitedCount: number;
  notConnectedCount: number;
  summaryText: string;
}

function pluralise(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function getSpotifySourceStatus(
  input: Pick<SourcesStatusInput, 'spotifyUser' | 'spotifySdkStatus' | 'isSpotifyRestoring'>
): SourceRowDescriptor {
  const { spotifyUser, spotifySdkStatus, isSpotifyRestoring } = input;

  if (!spotifyUser) {
    return {
      id: 'spotify',
      name: 'Spotify',
      status: 'not-connected',
      statusLabel: SOURCE_STATUS_LABELS['not-connected'],
      detail: isSpotifyRestoring
        ? 'Restoring saved session…'
        : 'Sign in to stream your Spotify library and playlists',
    };
  }

  const isFreeLimited =
    spotifyUser.product === 'free' ||
    /premium account required/i.test(spotifySdkStatus?.sdkError || '');

  if (isFreeLimited && !spotifySdkStatus?.sdkReady) {
    return {
      id: 'spotify',
      name: 'Spotify',
      status: 'limited',
      statusLabel: SOURCE_STATUS_LABELS.limited,
      detail: `${spotifyUser.displayName} · Free account (playback limited)`,
    };
  }

  return {
    id: 'spotify',
    name: 'Spotify',
    status: 'connected',
    statusLabel: SOURCE_STATUS_LABELS.connected,
    detail: spotifySdkStatus?.sdkReady
      ? `${spotifyUser.displayName} · Web Playback ready`
      : `${spotifyUser.displayName} · Spotify Connect ready`,
  };
}

export function getYouTubeMusicSourceStatus(
  input: Pick<SourcesStatusInput, 'youtubeApiKeyConfigured' | 'youtubeAvailable'>
): SourceRowDescriptor {
  if (input.youtubeAvailable === false) {
    return {
      id: 'youtube-music',
      name: 'YouTube Music',
      status: 'not-connected',
      statusLabel: SOURCE_STATUS_LABELS['not-connected'],
      detail: 'Unavailable in this environment',
    };
  }

  if (input.youtubeApiKeyConfigured) {
    return {
      id: 'youtube-music',
      name: 'YouTube Music',
      status: 'connected',
      statusLabel: SOURCE_STATUS_LABELS.connected,
      detail: 'Full catalogue search and link playback active',
    };
  }

  return {
    id: 'youtube-music',
    name: 'YouTube Music',
    status: 'limited',
    statusLabel: SOURCE_STATUS_LABELS.limited,
    detail: 'Link playback and live sessions active · add API key for full search',
  };
}

export function getSoundCloudSourceStatus(
  input: Pick<SourcesStatusInput, 'externalAuth' | 'soundCloudSearchEnabled'>
): SourceRowDescriptor {
  const sc = input.externalAuth?.soundcloud;
  if (sc?.connected) {
    const accountName = sc.user
      ? `${sc.user.displayName}${sc.user.username ? ` (@${sc.user.username})` : ''}`
      : 'Signed in';
    return {
      id: 'soundcloud',
      name: 'SoundCloud',
      status: 'connected',
      statusLabel: SOURCE_STATUS_LABELS.connected,
      detail: `Signed in as ${accountName}`,
    };
  }

  if (input.soundCloudSearchEnabled) {
    return {
      id: 'soundcloud',
      name: 'SoundCloud',
      status: 'limited',
      statusLabel: SOURCE_STATUS_LABELS.limited,
      detail: 'Catalogue search and links active · sign in for likes and playlists',
    };
  }

  return {
    id: 'soundcloud',
    name: 'SoundCloud',
    status: 'not-connected',
    statusLabel: SOURCE_STATUS_LABELS['not-connected'],
    detail: 'Paste links directly, or sign in for likes and playlists',
  };
}

export function getMixcloudSourceStatus(
  input: Pick<SourcesStatusInput, 'externalAuth' | 'mixcloudPublicAvailable'>
): SourceRowDescriptor {
  const mc = input.externalAuth?.mixcloud;
  if (mc?.connected) {
    const accountName = mc.user
      ? `${mc.user.displayName}${mc.user.username ? ` (@${mc.user.username})` : ''}`
      : 'Signed in';
    return {
      id: 'mixcloud',
      name: 'Mixcloud',
      status: 'connected',
      statusLabel: SOURCE_STATUS_LABELS.connected,
      detail: `Signed in as ${accountName}`,
    };
  }

  if (input.mixcloudPublicAvailable === false) {
    return {
      id: 'mixcloud',
      name: 'Mixcloud',
      status: 'not-connected',
      statusLabel: SOURCE_STATUS_LABELS['not-connected'],
      detail: 'Sign in for your feed, favourites, and DJ mixes',
    };
  }

  return {
    id: 'mixcloud',
    name: 'Mixcloud',
    status: 'limited',
    statusLabel: SOURCE_STATUS_LABELS.limited,
    detail: 'Public shows active · sign in for feed and favourites',
  };
}

export function getNetworkServersSourceStatus(
  input: Pick<SourcesStatusInput, 'upnpMode' | 'upnpSocketStatus' | 'upnpServerCount' | 'upnpBridgeUrl'>
): SourceRowDescriptor {
  const serverCount = Math.max(0, input.upnpServerCount ?? 0);

  if (input.upnpSocketStatus === 'connected' && serverCount > 0) {
    return {
      id: 'network-servers',
      name: 'Network servers (UPnP/DLNA)',
      status: 'connected',
      statusLabel: SOURCE_STATUS_LABELS.connected,
      detail: `${pluralise(serverCount, 'network server', 'network servers')} available`,
    };
  }

  if (input.upnpSocketStatus === 'connected') {
    return {
      id: 'network-servers',
      name: 'Network servers (UPnP/DLNA)',
      status: 'limited',
      statusLabel: SOURCE_STATUS_LABELS.limited,
      detail: 'Bridge connected · no media servers found on this network',
    };
  }

  if (input.upnpSocketStatus === 'connecting') {
    return {
      id: 'network-servers',
      name: 'Network servers (UPnP/DLNA)',
      status: 'limited',
      statusLabel: SOURCE_STATUS_LABELS.limited,
      detail: 'Connecting to local network bridge…',
    };
  }

  if (input.upnpMode === 'demo' || input.upnpSocketStatus === 'demo-ready') {
    return {
      id: 'network-servers',
      name: 'Network servers (UPnP/DLNA)',
      status: 'limited',
      statusLabel: SOURCE_STATUS_LABELS.limited,
      detail: 'Demo server mode · configure bridge address for live NAS drives',
    };
  }

  const safeBridgeUrl = input.upnpBridgeUrl ? stripBridgeTokenFromUrl(input.upnpBridgeUrl) : '';

  return {
    id: 'network-servers',
    name: 'Network servers (UPnP/DLNA)',
    status: 'not-connected',
    statusLabel: SOURCE_STATUS_LABELS['not-connected'],
    detail: safeBridgeUrl
      ? `Bridge offline (${safeBridgeUrl})`
      : 'Connect a local network bridge for NAS and DLNA libraries',
  };
}

export function getLocalFoldersSourceStatus(
  input: Pick<SourcesStatusInput, 'localFolderCount' | 'savedLocalFolderCount' | 'localTrackCount'>
): SourceRowDescriptor {
  const connectedFolders = Math.max(0, input.localFolderCount ?? 0);
  const savedFolders = Math.max(0, input.savedLocalFolderCount ?? 0);
  const localTracks = Math.max(0, input.localTrackCount ?? 0);

  if (connectedFolders > 0) {
    const trackSuffix = localTracks > 0 ? ` · ${pluralise(localTracks, 'track', 'tracks')}` : '';
    return {
      id: 'local-folders',
      name: 'Local folders',
      status: 'connected',
      statusLabel: SOURCE_STATUS_LABELS.connected,
      detail: `${pluralise(connectedFolders, 'folder', 'folders')} connected${trackSuffix}`,
    };
  }

  if (savedFolders > 0) {
    return {
      id: 'local-folders',
      name: 'Local folders',
      status: 'limited',
      statusLabel: SOURCE_STATUS_LABELS.limited,
      detail: `${pluralise(savedFolders, 'saved folder', 'saved folders')} awaiting permission to reconnect`,
    };
  }

  if (localTracks > 0) {
    return {
      id: 'local-folders',
      name: 'Local folders',
      status: 'limited',
      statusLabel: SOURCE_STATUS_LABELS.limited,
      detail: `${pluralise(localTracks, 'imported track', 'imported tracks')} · add a folder for persistent access`,
    };
  }

  return {
    id: 'local-folders',
    name: 'Local folders',
    status: 'not-connected',
    statusLabel: SOURCE_STATUS_LABELS['not-connected'],
    detail: 'Add FLAC, WAV, ALAC, AIFF, or MP3 folders from this device',
  };
}

export function buildSourceRows(input: SourcesStatusInput): SourceRowDescriptor[] {
  return [
    getSpotifySourceStatus(input),
    getYouTubeMusicSourceStatus(input),
    ...(SOUNDCLOUD_SOURCE_ENABLED ? [getSoundCloudSourceStatus(input)] : []),
    getMixcloudSourceStatus(input),
    getNetworkServersSourceStatus(input),
    getLocalFoldersSourceStatus(input),
  ];
}

export function summarizeSourceStatuses(rows: SourceRowDescriptor[]): SourcesStatusSummary {
  let connectedCount = 0;
  let limitedCount = 0;
  let notConnectedCount = 0;

  for (const row of rows) {
    if (row.status === 'connected') connectedCount += 1;
    else if (row.status === 'limited') limitedCount += 1;
    else notConnectedCount += 1;
  }

  const parts: string[] = [];
  if (connectedCount > 0) parts.push(`${connectedCount} connected`);
  if (limitedCount > 0) parts.push(`${limitedCount} limited`);
  if (parts.length === 0) parts.push('No sources connected');

  return {
    connectedCount,
    limitedCount,
    notConnectedCount,
    summaryText: parts.join(' · '),
  };
}
