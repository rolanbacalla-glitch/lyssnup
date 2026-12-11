import { describe, expect, it } from 'vitest';
import { PROVIDER_QUALITY_OPTIONS } from '../../src/data/demoLibrary';
import type { Track } from '../../src/types/media';
import {
  formatDepthAndSampleRate,
  formatQualityOptionSpec,
  formatQualitySelectorPillLabel,
  formatTechnicalSpecOnly,
  formatUnifiedTrackSignalLine,
} from '../../src/utils/audioSpecFormatter';

function makeTrack(overrides: Partial<Track>): Track {
  return {
    id: 'test-track',
    title: 'Better',
    artist: 'Reb Fountain',
    album: 'Water for Gasoline',
    duration: 215,
    coverUrl: '',
    palette: {
      primary: '#1DB954',
      secondary: '#062c18',
      tertiary: '#4ade80',
      glow: 'rgba(29, 185, 84, 0.44)',
    },
    source: 'spotify',
    qualityBadge: 'SPOTIFY CONNECT',
    sampleRate: '44.1 kHz',
    bitDepth: '24-bit',
    format: 'FLAC',
    bitrateKbps: 1411,
    lrcLyrics: '',
    ...overrides,
  };
}

describe('audioSpecFormatter', () => {
  it('deduplicates legacy cached Spotify Connect metadata so 44.1 kHz and 24-bit never appear twice', () => {
    const legacySpotifyConnectTrack = makeTrack({
      qualityBadge: '24-BIT / 44.1KHZ FLAC · SPOTIFY CONNECT',
      sampleRate: '44.1 kHz',
      bitDepth: '24-bit',
      format: 'FLAC',
      bitrateKbps: 1411,
    });

    const kioskLine = formatUnifiedTrackSignalLine(legacySpotifyConnectTrack, {
      uppercase: true,
    });
    expect(kioskLine).toBe('SPOTIFY CONNECT · FLAC · 24-BIT · 44.1 KHZ · 1,411 KBPS');
    expect(kioskLine.match(/44\.1 KHZ/g)?.length).toBe(1);
    expect(kioskLine.match(/24-BIT/g)?.length).toBe(1);
    expect(kioskLine.match(/FLAC/g)?.length).toBe(1);

    const pillLabel = formatQualitySelectorPillLabel(legacySpotifyConnectTrack);
    expect(pillLabel).toBe('SPOTIFY CONNECT');
    expect(formatTechnicalSpecOnly(legacySpotifyConnectTrack)).toBe(
      'FLAC · 24-bit · 44.1 kHz · 1,411 kbps'
    );
  });

  it('prevents duplicate bitrate displays for lossy AAC/MP3 tracks and legacy bitDepth-kbps entries', () => {
    const legacyLossyTrack = makeTrack({
      qualityBadge: '256KBPS AAC · SPOTIFY WEB SDK',
      sampleRate: '44.1 kHz',
      bitDepth: '256 kbps',
      format: 'AAC',
      bitrateKbps: 256,
    });

    expect(formatTechnicalSpecOnly(legacyLossyTrack)).toBe('AAC · 256 kbps · 44.1 kHz');
    expect(
      formatUnifiedTrackSignalLine(legacyLossyTrack, { uppercase: true })
    ).toBe('SPOTIFY WEB SDK · AAC · 256 KBPS · 44.1 KHZ');
    expect(formatDepthAndSampleRate(legacyLossyTrack.bitDepth, legacyLossyTrack.sampleRate)).toBe(
      '44.1 kHz'
    );
  });

  it('deduplicates live radio stations with legacy bitrate+codec inside sampleRate', () => {
    const legacyRadioTrack = makeTrack({
      source: 'radio',
      isLiveRadio: true,
      qualityBadge: 'LIVE RADIO · GB · 320KBPS',
      sampleRate: '320 kbps AAC',
      bitDepth: 'Live HLS Stream',
      format: 'AAC',
      bitrateKbps: undefined,
      radioStation: {
        stationuuid: 'uk-bbc-6music',
        name: 'BBC Radio 6 Music',
        url: 'https://example.com',
        urlResolved: 'https://example.com',
        homepage: 'https://www.bbc.co.uk',
        favicon: '',
        countrycode: 'GB',
        country: 'United Kingdom',
        tags: ['alternative'],
        codec: 'AAC',
        bitrate: 320,
        votes: 100,
      },
    });

    expect(formatTechnicalSpecOnly(legacyRadioTrack, { includeStreamType: true })).toBe(
      'AAC · 320 kbps · Live HLS Stream'
    );
    expect(
      formatUnifiedTrackSignalLine(legacyRadioTrack, { isPlaying: true, uppercase: true })
    ).toBe('ON AIR · AAC · 320 KBPS');
  });

  it('formats all PROVIDER_QUALITY_OPTIONS without duplicate tokens or dangling slashes', () => {
    for (const options of Object.values(PROVIDER_QUALITY_OPTIONS)) {
      for (const opt of options) {
        const formatted = formatQualityOptionSpec(opt);
        expect(formatted).not.toContain(' / ');
        expect(formatted.trim().length).toBeGreaterThan(0);
        // Ensure bitrate appears at most once
        expect(formatted.match(/\bkbps\b/gi)?.length ?? 0).toBeLessThanOrEqual(1);
      }
    }
  });

  it('formats local lossless FLAC files once without repeating codec or bitrate', () => {
    const localFlac = makeTrack({
      source: 'local',
      qualityBadge: 'FLAC · 24-bit/96 kHz · 2800 KBPS',
      sampleRate: '96 kHz',
      bitDepth: '24-bit',
      format: 'FLAC',
      bitrateKbps: 2800,
    });

    expect(formatUnifiedTrackSignalLine(localFlac, { uppercase: true })).toBe(
      'FLAC · 24-BIT · 96 KHZ · 2,800 KBPS'
    );
  });
});
