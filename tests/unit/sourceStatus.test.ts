import { describe, expect, it } from 'vitest';
import {
  buildSourceRows,
  getLocalFoldersSourceStatus,
  getMixcloudSourceStatus,
  getNetworkServersSourceStatus,
  getSoundCloudSourceStatus,
  getSpotifySourceStatus,
  getYouTubeMusicSourceStatus,
  SOURCE_STATUS_LABELS,
  summarizeSourceStatuses,
} from '../../src/components/settings/sourceStatus';

describe('sourceStatus', () => {
  describe('Spotify', () => {
    it('returns not-connected when signed out', () => {
      const row = getSpotifySourceStatus({ spotifyUser: null });
      expect(row.status).toBe('not-connected');
      expect(row.statusLabel).toBe(SOURCE_STATUS_LABELS['not-connected']);
      expect(row.detail).toContain('Sign in');
    });

    it('notes restoring session when signed out and restoring', () => {
      const row = getSpotifySourceStatus({ spotifyUser: null, isSpotifyRestoring: true });
      expect(row.status).toBe('not-connected');
      expect(row.detail).toContain('Restoring');
    });

    it('returns limited for free Spotify accounts without Web Playback SDK', () => {
      const row = getSpotifySourceStatus({
        spotifyUser: { id: 'u1', displayName: 'Alex', product: 'free' },
        spotifySdkStatus: { sdkReady: false, sdkError: null },
      });
      expect(row.status).toBe('limited');
      expect(row.statusLabel).toBe('Limited');
      expect(row.detail).toContain('Free account');
    });

    it('returns limited when SDK reports premium account required', () => {
      const row = getSpotifySourceStatus({
        spotifyUser: { id: 'u2', displayName: 'Sam', product: 'open' },
        spotifySdkStatus: { sdkReady: false, sdkError: 'Spotify Premium account required' },
      });
      expect(row.status).toBe('limited');
    });

    it('returns connected for Premium users with SDK ready', () => {
      const row = getSpotifySourceStatus({
        spotifyUser: { id: 'u3', displayName: 'Jordan', product: 'premium' },
        spotifySdkStatus: { sdkReady: true, sdkError: null },
      });
      expect(row.status).toBe('connected');
      expect(row.statusLabel).toBe('Connected');
      expect(row.detail).toContain('Web Playback ready');
    });
  });

  describe('YouTube Music', () => {
    it('returns connected when API key is configured', () => {
      const row = getYouTubeMusicSourceStatus({ youtubeApiKeyConfigured: true });
      expect(row.status).toBe('connected');
      expect(row.detail).toContain('catalogue');
    });

    it('returns limited in zero-key mode', () => {
      const row = getYouTubeMusicSourceStatus({ youtubeApiKeyConfigured: false });
      expect(row.status).toBe('limited');
      expect(row.detail).toContain('Link playback');
    });

    it('returns not-connected when unavailable', () => {
      const row = getYouTubeMusicSourceStatus({ youtubeAvailable: false });
      expect(row.status).toBe('not-connected');
    });
  });

  describe('SoundCloud', () => {
    it('returns connected when OAuth session is active', () => {
      const row = getSoundCloudSourceStatus({
        externalAuth: {
          soundcloud: {
            configured: true,
            connected: true,
            user: { id: 'sc1', username: 'dj_echo', displayName: 'DJ Echo' },
            redirectUri: '',
            developerPortalUrl: '',
          },
          mixcloud: {
            configured: false,
            connected: false,
            user: null,
            redirectUri: '',
            developerPortalUrl: '',
          },
        },
      });
      expect(row.status).toBe('connected');
      expect(row.detail).toContain('DJ Echo (@dj_echo)');
    });

    it('returns limited when official search is enabled without sign-in', () => {
      const row = getSoundCloudSourceStatus({ soundCloudSearchEnabled: true });
      expect(row.status).toBe('limited');
      expect(row.detail).toContain('Catalogue search');
    });

    it('returns not-connected when signed out without server search', () => {
      const row = getSoundCloudSourceStatus({ soundCloudSearchEnabled: false });
      expect(row.status).toBe('not-connected');
    });
  });

  describe('Mixcloud', () => {
    it('returns connected when OAuth session is active', () => {
      const row = getMixcloudSourceStatus({
        externalAuth: {
          mixcloud: {
            configured: true,
            connected: true,
            user: { id: 'mc1', username: 'nts_fan', displayName: 'NTS Fan' },
            redirectUri: '',
            developerPortalUrl: '',
          },
          soundcloud: {
            configured: false,
            connected: false,
            user: null,
            redirectUri: '',
            developerPortalUrl: '',
          },
        },
      });
      expect(row.status).toBe('connected');
      expect(row.detail).toContain('NTS Fan');
    });

    it('returns limited in public discovery mode with British English copy', () => {
      const row = getMixcloudSourceStatus({});
      expect(row.status).toBe('limited');
      expect(row.detail).toContain('favourites');
    });

    it('returns not-connected when public discovery is unavailable', () => {
      const row = getMixcloudSourceStatus({ mixcloudPublicAvailable: false });
      expect(row.status).toBe('not-connected');
    });
  });

  describe('Network servers (UPnP/DLNA)', () => {
    it('uses plain-English label Network servers (UPnP/DLNA)', () => {
      const row = getNetworkServersSourceStatus({});
      expect(row.name).toBe('Network servers (UPnP/DLNA)');
    });

    it('returns connected when bridge is connected with servers', () => {
      const row = getNetworkServersSourceStatus({
        upnpSocketStatus: 'connected',
        upnpServerCount: 2,
      });
      expect(row.status).toBe('connected');
      expect(row.detail).toContain('2 network servers');
    });

    it('returns limited when bridge is connected but no servers found', () => {
      const row = getNetworkServersSourceStatus({
        upnpSocketStatus: 'connected',
        upnpServerCount: 0,
      });
      expect(row.status).toBe('limited');
    });

    it('returns limited in demo mode', () => {
      const row = getNetworkServersSourceStatus({
        upnpMode: 'demo',
        upnpSocketStatus: 'demo-ready',
      });
      expect(row.status).toBe('limited');
      expect(row.detail).toContain('Demo server mode');
    });

    it('returns not-connected when bridge is offline', () => {
      const row = getNetworkServersSourceStatus({
        upnpMode: 'live',
        upnpSocketStatus: 'disconnected',
        upnpBridgeUrl: 'ws://localhost:8787',
      });
      expect(row.status).toBe('not-connected');
      expect(row.detail).toContain('ws://localhost:8787');
    });
  });

  describe('Local folders', () => {
    it('returns connected when folders are mounted', () => {
      const row = getLocalFoldersSourceStatus({
        localFolderCount: 1,
        localTrackCount: 42,
      });
      expect(row.status).toBe('connected');
      expect(row.detail).toBe('1 folder connected · 42 tracks');
    });

    it('returns limited when saved folders need reconnection permission', () => {
      const row = getLocalFoldersSourceStatus({
        localFolderCount: 0,
        savedLocalFolderCount: 2,
      });
      expect(row.status).toBe('limited');
      expect(row.detail).toContain('2 saved folders');
    });

    it('returns limited when tracks are imported without persistent folders', () => {
      const row = getLocalFoldersSourceStatus({
        localFolderCount: 0,
        savedLocalFolderCount: 0,
        localTrackCount: 12,
      });
      expect(row.status).toBe('limited');
      expect(row.detail).toContain('12 imported tracks');
    });

    it('returns not-connected when no folders or tracks are added', () => {
      const row = getLocalFoldersSourceStatus({});
      expect(row.status).toBe('not-connected');
    });
  });

  describe('buildSourceRows and summarizeSourceStatuses', () => {
    it('returns all 6 sources in canonical order', () => {
      const rows = buildSourceRows({});
      expect(rows.map((r) => r.id)).toEqual([
        'spotify',
        'youtube-music',
        'soundcloud',
        'mixcloud',
        'network-servers',
        'local-folders',
      ]);
    });

    it('summarises connected and limited counts accurately', () => {
      const rows = buildSourceRows({
        spotifyUser: { id: 'u1', displayName: 'Alex', product: 'premium' },
        spotifySdkStatus: { sdkReady: true, sdkError: null },
        youtubeApiKeyConfigured: true,
        upnpSocketStatus: 'disconnected',
        localFolderCount: 1,
      });
      const summary = summarizeSourceStatuses(rows);
      expect(summary.connectedCount).toBe(3);
      expect(summary.limitedCount).toBe(1); // Mixcloud public discovery
      expect(summary.notConnectedCount).toBe(2); // SoundCloud, Network servers
      expect(summary.summaryText).toBe('3 connected · 1 limited');
    });
  });
});
