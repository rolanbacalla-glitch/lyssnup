import { describe, expect, it } from 'vitest';
import {
  normalizeMixcloudUrlSync,
  normalizeSoundCloudUrlSync,
  parseIsoDurationSeconds,
  parseYouTubeUrlInput,
  sanitizeHttpsMediaUrl,
  splitArtistAndTrackTitle,
} from '../../server/sourcesRoutes';
import {
  isLikelyMixcloudUrl,
  isLikelySoundCloudUrl,
  isLikelyYouTubeUrl,
  mixcloudShowToTrack,
  soundCloudItemToTrack,
  youtubeItemToTrack,
} from '../../src/services/externalSourcesService';
import { resolveTrackCollection } from '../../src/utils/playbackCollection';

describe('Mixcloud & SoundCloud — Validation & Normalization', () => {
  it('accepts valid SoundCloud and Mixcloud URLs while rejecting non-domain / unsafe URLs', () => {
    expect(isLikelySoundCloudUrl('https://soundcloud.com/forss/flickermood')).toBe(true);
    expect(isLikelySoundCloudUrl('https://on.soundcloud.com/abc123')).toBe(true);
    expect(isLikelySoundCloudUrl('https://127.0.0.1/forss/flickermood')).toBe(false);
    expect(isLikelySoundCloudUrl('javascript:alert(1)')).toBe(false);

    expect(isLikelyMixcloudUrl('https://www.mixcloud.com/nts/floating-points/')).toBe(true);
    expect(isLikelyMixcloudUrl('https://www.mixcloud.com/only-one-segment/')).toBe(false);
    expect(isLikelyMixcloudUrl('https://evil.example.com/a/b')).toBe(false);

    expect(() => normalizeSoundCloudUrlSync('http://169.254.169.254/latest')).toThrow();
    expect(() => normalizeSoundCloudUrlSync('https://soundcloud.com/')).toThrow();
    expect(normalizeSoundCloudUrlSync('http://soundcloud.com/forss/flickermood').protocol).toBe(
      'https:'
    );

    expect(() => normalizeMixcloudUrlSync('https://mixcloud.com/onlyone')).toThrow();
    expect(
      normalizeMixcloudUrlSync('https://www.mixcloud.com/dj/night-mix/').pathname
    ).toBe('/dj/night-mix/');

    expect(sanitizeHttpsMediaUrl('http://i1.sndcdn.com/art.jpg')).toBe(
      'https://i1.sndcdn.com/art.jpg'
    );
    expect(sanitizeHttpsMediaUrl('javascript:alert(1)')).toBe('');
  });

  it('maps Mixcloud shows and SoundCloud items to complete Verlune Track records', () => {
    const mcTrack = mixcloudShowToTrack({
      id: 'mixcloud:/nts/jazz-show/',
      key: '/nts/jazz-show/',
      url: 'https://www.mixcloud.com/nts/jazz-show/',
      name: 'Late Night Spiritual Jazz',
      artist: 'NTS Resident',
      artistUsername: 'nts',
      artistUrl: 'https://www.mixcloud.com/nts/',
      coverUrl: 'https://thumbnailer.mixcloud.com/unsafe/600x600/test.jpg',
      durationSeconds: 3600,
      playCount: 1200,
      listenerCount: 95,
      tags: ['Jazz', 'Spiritual'],
      createdTime: '2026-01-01T00:00:00Z',
    });

    expect(mcTrack.source).toBe('mixcloud');
    expect(mcTrack.mixcloudKey).toBe('/nts/jazz-show/');
    expect(mcTrack.format).toBe('MIXCLOUD');
    expect(mcTrack.duration).toBe(3600);
    expect(resolveTrackCollection(mcTrack)?.title).toBe('Late Night Spiritual Jazz');

    const scTrack = soundCloudItemToTrack({
      id: 'soundcloud:soundcloud.com/forss/flickermood',
      title: 'Flickermood',
      artist: 'Forss',
      authorUrl: 'https://soundcloud.com/forss',
      permalinkUrl: 'https://soundcloud.com/forss/flickermood',
      coverUrl: 'https://i1.sndcdn.com/artworks-123-t500x500.jpg',
      description: 'Electronic classic',
      durationSeconds: 215,
      genre: 'Electronic',
      isPlaylist: false,
    });

    expect(scTrack.source).toBe('soundcloud');
    expect(scTrack.soundcloudUrl).toBe('https://soundcloud.com/forss/flickermood');
    expect(scTrack.format).toBe('SOUNDCLOUD');
    expect(resolveTrackCollection(scTrack)?.subtitle).toBe('Forss');
  });
});

describe('YouTube Music & Official Music Videos — Validation, Parsing & Mapping', () => {
  it('parses valid YouTube Music, standard watch, short, and playlist URLs while blocking SSRF hosts', () => {
    expect(isLikelyYouTubeUrl('https://music.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(true);
    expect(isLikelyYouTubeUrl('https://youtu.be/dQw4w9WgXcQ')).toBe(true);
    expect(isLikelyYouTubeUrl('https://music.youtube.com/playlist?list=PL1234567890')).toBe(true);
    expect(isLikelyYouTubeUrl('https://evil.example.com/watch?v=dQw4w9WgXcQ')).toBe(false);
    expect(isLikelyYouTubeUrl('javascript:alert(1)')).toBe(false);

    expect(parseYouTubeUrlInput('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM123')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      playlistId: 'RDAMVM123',
      canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    expect(parseYouTubeUrlInput('https://youtu.be/dQw4w9WgXcQ').videoId).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeUrlInput('https://www.youtube.com/shorts/dQw4w9WgXcQ').videoId).toBe(
      'dQw4w9WgXcQ'
    );
    expect(parseYouTubeUrlInput('dQw4w9WgXcQ').videoId).toBe('dQw4w9WgXcQ');

    expect(() => parseYouTubeUrlInput('http://127.0.0.1/watch?v=dQw4w9WgXcQ')).toThrow();
    expect(() =>
      parseYouTubeUrlInput('https://user:pass@youtube.com/watch?v=dQw4w9WgXcQ')
    ).toThrow();
    expect(() => parseYouTubeUrlInput('https://youtube.com/channel/UC123')).toThrow();
  });

  it('parses ISO-8601 YouTube durations and splits Artist - Title strings cleanly', () => {
    expect(parseIsoDurationSeconds('PT3M42S')).toBe(222);
    expect(parseIsoDurationSeconds('PT1H2M5S')).toBe(3725);
    expect(parseIsoDurationSeconds('invalid')).toBe(0);

    expect(
      splitArtistAndTrackTitle('Daft Punk - Around The World (Official Music Video)', 'DaftPunkVEVO')
    ).toEqual({
      artist: 'Daft Punk',
      title: 'Around The World',
    });

    expect(splitArtistAndTrackTitle('Midnight Groove', 'Khruangbin - Topic')).toEqual({
      artist: 'Khruangbin',
      title: 'Midnight Groove',
    });
  });

  it('maps NormalizedYouTubeItem to a YouTube Music Verlune Track with video flags', () => {
    const ytTrack = youtubeItemToTrack({
      id: 'youtube:dQw4w9WgXcQ',
      videoId: 'dQw4w9WgXcQ',
      playlistId: 'PL123456',
      title: 'Around The World',
      artist: 'Daft Punk',
      channelTitle: 'Daft Punk',
      channelUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      coverUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      durationSeconds: 241,
      isMusicVideo: true,
    });

    expect(ytTrack.source).toBe('youtube-music');
    expect(ytTrack.youtubeVideoId).toBe('dQw4w9WgXcQ');
    expect(ytTrack.youtubePlaylistId).toBe('PL123456');
    expect(ytTrack.musicVideoSource).toBe('youtube');
    expect(ytTrack.hasVideo).toBe(true);
    expect(ytTrack.format).toBe('YOUTUBE');
    expect(ytTrack.duration).toBe(241);
  });
});
