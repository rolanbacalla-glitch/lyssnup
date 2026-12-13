import { describe, expect, it } from 'vitest';
import type { SourceAttributionInput } from '../../src/utils/sourceAttribution';
import {
  formatSourceAttributionLine,
  getSourceAttribution,
} from '../../src/utils/sourceAttribution';

function makeTrack(overrides: Partial<SourceAttributionInput>): SourceAttributionInput {
  return {
    id: 'track-1',
    title: 'Test Track',
    album: 'Test Album',
    source: 'local',
    format: 'FLAC',
    bitDepth: '24-bit',
    sampleRate: '96 kHz',
    qualityBadge: 'Hi-Res Lossless',
    ...overrides,
  };
}

describe('getSourceAttribution', () => {
  it('formats local hi-res FLAC tracks cleanly', () => {
    const track = makeTrack({
      source: 'local',
      format: 'FLAC',
      bitDepth: '24-bit',
      sampleRate: '96 kHz',
      folderName: 'Jazz Collection',
    });

    const attr = getSourceAttribution(track);
    expect(attr).toEqual({
      sourceLabel: 'This device',
      detail: 'Jazz Collection',
      qualityLabel: '24/96 FLAC',
    });
    expect(formatSourceAttributionLine(attr)).toBe('This device · 24/96 FLAC');
    expect(formatSourceAttributionLine(attr, { includeDetail: true })).toBe(
      'This device · Jazz Collection · 24/96 FLAC'
    );
  });

  it('formats UPnP tracks with server name, NAS shorthand, and fallback', () => {
    const nasTrack = makeTrack({
      source: 'upnp',
      upnpServerName: 'NAS',
      format: 'FLAC',
      bitDepth: '24-bit',
      sampleRate: '96 kHz',
    });
    const nasAttr = getSourceAttribution(nasTrack);
    expect(nasAttr).toEqual({
      sourceLabel: 'From your NAS',
      detail: 'NAS',
      qualityLabel: '24/96 FLAC',
    });
    expect(formatSourceAttributionLine(nasAttr)).toBe('From your NAS · 24/96 FLAC');

    const namedServer = makeTrack({
      source: 'upnp',
      upnpServerName: 'Synology DiskStation',
      format: 'ALAC',
      bitDepth: '16-bit',
      sampleRate: '44.1 kHz',
    });
    const namedAttr = getSourceAttribution(namedServer);
    expect(namedAttr.sourceLabel).toBe('From Synology DiskStation');
    expect(namedAttr.detail).toBe('Synology DiskStation');
    expect(namedAttr.qualityLabel).toBe('16/44.1 ALAC');
    // Should not duplicate detail when already inside sourceLabel
    expect(formatSourceAttributionLine(namedAttr, { includeDetail: true })).toBe(
      'From Synology DiskStation · 16/44.1 ALAC'
    );

    const unnamedServer = makeTrack({
      source: 'upnp',
      upnpServerName: undefined,
      format: 'FLAC',
      bitDepth: '16-bit',
      sampleRate: '44.1 kHz',
    });
    expect(getSourceAttribution(unnamedServer).sourceLabel).toBe(
      'From your network server'
    );
  });

  it('formats live radio with Live flag, station name, and bitrate', () => {
    const radioTrack = makeTrack({
      source: 'radio',
      isLiveRadio: true,
      title: 'BBC 6 Music',
      format: 'AAC',
      bitDepth: 'Live HLS Stream',
      sampleRate: '320 kbps AAC',
      bitrateKbps: 320,
      radioStation: {
        stationuuid: 'bbc-6-music',
        name: 'BBC 6 Music',
        url: 'https://example.test/6music',
        urlResolved: 'https://example.test/6music',
        homepage: 'https://www.bbc.co.uk/6music',
        favicon: '',
        countrycode: 'GB',
        country: 'United Kingdom',
        tags: ['indie', 'alternative'],
        codec: 'AAC',
        bitrate: 320,
        votes: 100,
      },
    });

    const attr = getSourceAttribution(radioTrack);
    expect(attr).toEqual({
      sourceLabel: 'BBC 6 Music',
      detail: 'United Kingdom',
      qualityLabel: '320 kbps',
      isLive: true,
    });
    expect(formatSourceAttributionLine(attr)).toBe('Live · BBC 6 Music · 320 kbps');
  });

  it('falls back to codec for radio when bitrate is unknown', () => {
    const radioTrack = makeTrack({
      source: 'radio',
      isLiveRadio: true,
      title: 'NTS Radio',
      format: 'MP3',
      bitDepth: '',
      sampleRate: '',
      bitrateKbps: undefined,
      radioStation: undefined,
    });

    const attr = getSourceAttribution(radioTrack);
    expect(attr.isLive).toBe(true);
    expect(attr.sourceLabel).toBe('NTS Radio');
    expect(attr.qualityLabel).toBe('MP3');
    expect(formatSourceAttributionLine(attr)).toBe('Live · NTS Radio · MP3');
  });

  it('formats podcast episodes with show detail and bitrate', () => {
    const podcastTrack = makeTrack({
      source: 'podcast',
      title: 'Episode 412: The Blitz',
      album: 'The Rest Is History',
      podcastShowTitle: 'The Rest Is History',
      format: 'MP3',
      bitDepth: '',
      sampleRate: '',
      bitrateKbps: 128,
    });

    const attr = getSourceAttribution(podcastTrack);
    expect(attr).toEqual({
      sourceLabel: 'Podcast',
      detail: 'The Rest Is History',
      qualityLabel: '128 kbps MP3',
    });
    expect(formatSourceAttributionLine(attr, { includeDetail: true })).toBe(
      'Podcast · The Rest Is History · 128 kbps MP3'
    );
  });

  it('formats audiobooks with provider detail and strips non-codec AUDIOBOOK format', () => {
    const bookTrack = makeTrack({
      source: 'audiobook',
      audiobookProvider: 'audiobookshelf',
      format: 'AUDIOBOOK',
      bitDepth: '',
      sampleRate: '',
      bitrateKbps: 96,
    });

    const attr = getSourceAttribution(bookTrack);
    expect(attr).toEqual({
      sourceLabel: 'Audiobook',
      detail: 'Audiobookshelf',
      qualityLabel: '96 kbps',
    });

    const localBook = makeTrack({
      source: 'audiobook',
      audiobookProvider: 'local',
      format: 'M4B',
      bitDepth: '',
      sampleRate: '',
      bitrateKbps: undefined,
    });
    expect(getSourceAttribution(localBook)).toEqual({
      sourceLabel: 'Audiobook',
      detail: 'This device',
      qualityLabel: 'M4B',
    });
  });

  it('handles Spotify Premium and Spotify free-account limitation', () => {
    const spotifyTrack = makeTrack({
      source: 'spotify',
      format: 'AAC',
      bitDepth: '256 kbps',
      sampleRate: '44.1 kHz',
      bitrateKbps: 256,
      qualityBadge: 'Spotify Connect',
    });

    const premiumAttr = getSourceAttribution(spotifyTrack, {
      spotifyProduct: 'premium',
    });
    expect(premiumAttr).toEqual({
      sourceLabel: 'Spotify',
      qualityLabel: '256 kbps AAC',
    });
    expect(formatSourceAttributionLine(premiumAttr)).toBe('Spotify · 256 kbps AAC');

    const freeViaProduct = getSourceAttribution(spotifyTrack, {
      spotifyProduct: 'free',
    });
    expect(freeViaProduct).toEqual({
      sourceLabel: 'Spotify',
      limitation: 'free account (limited)',
    });
    expect(formatSourceAttributionLine(freeViaProduct)).toBe(
      'Spotify · free account (limited)'
    );

    const freeViaBadge = getSourceAttribution(
      makeTrack({
        source: 'spotify',
        qualityBadge: 'Spotify Free',
      })
    );
    expect(freeViaBadge.limitation).toBe('free account (limited)');
    expect(formatSourceAttributionLine(freeViaBadge)).toBe(
      'Spotify · free account (limited)'
    );
  });

  it('handles YouTube Music, SoundCloud, and Mixcloud', () => {
    const yt = getSourceAttribution(
      makeTrack({
        source: 'youtube-music',
        format: 'OPUS',
        bitDepth: '',
        sampleRate: '',
        bitrateKbps: 160,
      })
    );
    expect(yt).toEqual({
      sourceLabel: 'YouTube Music',
      qualityLabel: '160 kbps OPUS',
    });

    const sc = getSourceAttribution(
      makeTrack({
        source: 'soundcloud',
        format: 'SOUNDCLOUD',
        bitDepth: '',
        sampleRate: '',
        bitrateKbps: undefined,
      })
    );
    expect(sc).toEqual({
      sourceLabel: 'SoundCloud',
      qualityLabel: 'AAC / OPUS',
    });

    const mc = getSourceAttribution(
      makeTrack({
        source: 'mixcloud',
        format: 'MIXCLOUD',
        bitDepth: '',
        sampleRate: '',
        bitrateKbps: 128,
      })
    );
    expect(mc).toEqual({
      sourceLabel: 'Mixcloud',
      qualityLabel: '128 kbps AAC',
    });
  });
});
