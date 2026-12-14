import { describe, expect, it } from 'vitest';
import {
  getFavoritePlayability,
  getFavoriteSourceLabel,
  getFavoriteTrackKey,
  isLocalFileTrack,
  isTrackFavorited,
  loadFavoriteTracks,
  relinkFavoriteTrack,
  sanitizeTrackForFavoriteStorage,
  saveFavoriteTracks,
  toggleFavoriteTrackInList,
  VERLUNE_FAVORITE_TRACKS_STORAGE_KEY,
} from '../../src/services/favoritesService';
import type { RadioStation, Track, UPnPServer } from '../../src/types/media';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'track-1',
    title: 'Midnight Signal',
    artist: 'Studio Quartet',
    album: 'Analog Sessions',
    duration: 245,
    source: 'local',
    coverUrl: 'https://example.com/cover.jpg',
    qualityBadge: 'LOSSLESS',
    format: 'FLAC',
    ...overrides,
  };
}

describe('favoritesService', () => {
  it('derives stable canonical keys across all Verlune sources', () => {
    expect(
      getFavoriteTrackKey(
        makeTrack({
          id: 'radio-uuid-42',
          source: 'radio',
          isLiveRadio: true,
        })
      )
    ).toBe('radio:uuid-42');

    expect(
      getFavoriteTrackKey(
        makeTrack({
          id: 'sp-temp',
          source: 'spotify',
          spotifyUri: 'spotify:track:abc123',
        })
      )
    ).toBe('spotify:spotify:track:abc123');

    expect(
      getFavoriteTrackKey(
        makeTrack({
          id: 'mc-1',
          source: 'mixcloud',
          mixcloudKey: '/NTSRadio/Late-Night-Show/',
        })
      )
    ).toBe('mixcloud:/ntsradio/late-night-show/');

    expect(
      getFavoriteTrackKey(
        makeTrack({
          id: 'sc-1',
          source: 'soundcloud',
          soundcloudUrl: 'https://SoundCloud.com/forss/flickermood',
        })
      )
    ).toBe('soundcloud:https://soundcloud.com/forss/flickermood');

    expect(
      getFavoriteTrackKey(
        makeTrack({
          id: 'pod-ep-9',
          source: 'podcast',
          streamUrl: 'https://feeds.example.com/ep9.mp3',
        })
      )
    ).toBe('podcast:https://feeds.example.com/ep9.mp3');

    expect(
      getFavoriteTrackKey(
        makeTrack({
          id: 'abs-book-1',
          source: 'audiobook',
          audiobookProvider: 'audiobookshelf',
          audiobookshelfItemId: 'li_9988',
        })
      )
    ).toBe('audiobook:abs:li_9988');

    expect(
      getFavoriteTrackKey(
        makeTrack({
          id: 'local-ephemeral-1',
          source: 'local',
          relativePath: 'Artist/Album/01 - Track.flac',
          objectUrl: 'blob:https://app.test/111',
        })
      )
    ).toBe('local:path:artist/album/01 - track.flac');
  });

  it('strips ephemeral blob URLs and heavy audioProfile timelines during sanitization and storage', () => {
    const storage = createMemoryStorage();
    const rawLocal = makeTrack({
      id: 'local-blob-track',
      source: 'local',
      objectUrl: 'blob:https://verlune.app/audio-999',
      coverUrl: 'blob:https://verlune.app/cover-999',
      collectionCoverUrl: 'blob:https://verlune.app/album-999',
      relativePath: 'Jazz/01.wav',
      audioProfile: {
        averageRms: 0.4,
        peakAmplitude: 0.9,
        crestFactorDb: 7,
        dynamicRangeScore: 8,
        energyLabel: 'Dynamic',
        sourceType: 'analyzed',
        timeline: [{ timeSec: 0, energy: 0.5, bass: 0.4, mids: 0.3, treble: 0.2 }],
      },
    });

    const sanitized = sanitizeTrackForFavoriteStorage(rawLocal);
    expect(sanitized.objectUrl).toBeUndefined();
    expect(sanitized.coverUrl).toBe('');
    expect(sanitized.collectionCoverUrl).toBeUndefined();
    expect(sanitized.audioProfile?.averageRms).toBe(0.4);
    expect((sanitized.audioProfile as Record<string, unknown>)?.timeline).toBeUndefined();

    const toggled = toggleFavoriteTrackInList([], rawLocal);
    expect(toggled.added).toBe(true);
    saveFavoriteTracks(toggled.entries, storage);

    const rawJson = storage.getItem(VERLUNE_FAVORITE_TRACKS_STORAGE_KEY);
    expect(rawJson).toBeTruthy();
    expect(rawJson).not.toContain('blob:');

    const loaded = loadFavoriteTracks(storage);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].key).toBe('local:path:jazz/01.wav');
    expect(loaded[0].track.objectUrl).toBeUndefined();
  });

  it('skips radio entries from non-radio storage and checks radio favorites via favoriteStations', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      VERLUNE_FAVORITE_TRACKS_STORAGE_KEY,
      JSON.stringify([
        {
          key: 'radio:st-1',
          favoritedAt: '2026-12-11T00:00:00.000Z',
          track: makeTrack({ id: 'radio-st-1', source: 'radio', isLiveRadio: true }),
        },
        {
          key: 'soundcloud:https://soundcloud.com/forss/flickermood',
          favoritedAt: '2026-12-11T00:00:00.000Z',
          track: makeTrack({
            id: 'sc-flicker',
            source: 'soundcloud',
            soundcloudUrl: 'https://soundcloud.com/forss/flickermood',
          }),
        },
      ])
    );

    const loaded = loadFavoriteTracks(storage);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].track.source).toBe('soundcloud');

    const station: RadioStation = {
      stationuuid: 'st-1',
      name: 'Radio Swiss Jazz',
      url: 'https://stream.srg-ssr.ch/m/rsj/mp3_128',
      urlResolved: 'https://stream.srg-ssr.ch/m/rsj/mp3_128',
      favicon: '',
      country: 'Switzerland',
      countrycode: 'CH',
      tags: ['jazz'],
      codec: 'MP3',
      bitrate: 128,
      votes: 500,
    };

    expect(
      isTrackFavorited(
        makeTrack({
          id: 'radio-st-1',
          source: 'radio',
          isLiveRadio: true,
          radioStation: station,
        }),
        loaded,
        [station]
      )
    ).toBe(true);
  });

  it('relinks re-mounted local files and UPnP tracks and evaluates playability across auth/folder states', () => {
    const savedLocal = makeTrack({
      id: 'local-old-session',
      source: 'local',
      title: 'Kind of Blue',
      artist: 'Miles Davis',
      album: 'Kind of Blue',
      duration: 320,
      relativePath: 'Miles Davis/Kind of Blue/01.flac',
      objectUrl: undefined,
    });
    const entry = toggleFavoriteTrackInList([], savedLocal).entries[0];

    expect(
      getFavoritePlayability(entry.track, new Set(), { spotifyConnected: false, absConnected: false })
    ).toBe('needs-folder-reconnect');

    // Offline cache fallback makes un-mounted local file playable immediately
    expect(
      getFavoritePlayability(entry.track, new Set([entry.track.id]), {
        spotifyConnected: false,
        absConnected: false,
      })
    ).toBe('playable');

    // Re-mounting the folder produces a fresh track objectId & blob URL
    const remountedLocal = makeTrack({
      id: 'local-new-session',
      source: 'local',
      title: 'Kind of Blue',
      artist: 'Miles Davis',
      album: 'Kind of Blue',
      duration: 320,
      relativePath: 'Miles Davis/Kind of Blue/01.flac',
      objectUrl: 'blob:https://verlune.app/fresh-audio-url',
      coverUrl: 'blob:https://verlune.app/fresh-cover',
    });

    const relinked = relinkFavoriteTrack(entry, [remountedLocal]);
    expect(relinked.objectUrl).toBe('blob:https://verlune.app/fresh-audio-url');
    expect(
      getFavoritePlayability(relinked, new Set(), { spotifyConnected: false, absConnected: false })
    ).toBe('playable');

    // Spotify & Audiobookshelf require active sessions
    const spotifyTrack = makeTrack({ id: 'sp-1', source: 'spotify', spotifyUri: 'spotify:track:1' });
    expect(
      getFavoritePlayability(spotifyTrack, new Set(), { spotifyConnected: false, absConnected: true })
    ).toBe('needs-spotify-auth');
    expect(
      getFavoritePlayability(spotifyTrack, new Set(), { spotifyConnected: true, absConnected: false })
    ).toBe('playable');

    const absTrack = makeTrack({
      id: 'abs-1',
      source: 'audiobook',
      audiobookProvider: 'audiobookshelf',
      audiobookshelfItemId: 'item-1',
    });
    expect(
      getFavoritePlayability(absTrack, new Set(), { spotifyConnected: true, absConnected: false })
    ).toBe('needs-abs-auth');

    // UPnP relinking from connected servers
    const upnpServers: UPnPServer[] = [
      {
        id: 'srv-1',
        name: 'Synology NAS',
        manufacturer: 'Synology',
        location: 'http://192.168.1.10',
        mode: 'demo',
        trackCount: 1,
        containers: [
          {
            id: 'c-1',
            title: 'FLAC Vault',
            tracks: [
              makeTrack({
                id: 'upnp-live-1',
                source: 'upnp',
                streamUrl: 'https://nas.example/flac/01.flac',
                title: 'NAS Master',
                artist: 'NAS Artist',
              }),
            ],
          },
        ],
      },
    ];
    const upnpEntry = toggleFavoriteTrackInList(
      [],
      makeTrack({
        id: 'upnp-old',
        source: 'upnp',
        streamUrl: 'https://nas.example/flac/01.flac',
        title: 'NAS Master',
        artist: 'NAS Artist',
      })
    ).entries[0];
    const relinkedUpnp = relinkFavoriteTrack(upnpEntry, [], upnpServers);
    expect(relinkedUpnp.id).toBe('upnp-live-1');

    // Local .m4b audiobooks are detected accurately as local files
    const localM4b = makeTrack({
      id: 'book-local-1',
      source: 'audiobook',
      audiobookProvider: 'local',
      title: 'Dune',
    });
    expect(isLocalFileTrack(localM4b)).toBe(true);
    expect(getFavoriteSourceLabel(localM4b)).toBe('Local Book');
  });
});
