import { describe, expect, it } from 'vitest';
import type { RadioStation, Track } from '../../src/types/media';
import {
  generateStationBrandArtwork,
  isDemoAlbumArtworkUrl,
  isPlaceholderAvatarUrl,
  normalizePersistedRadioStation,
  normalizePersistedRadioTrack,
  resolveStationArtworkUrl,
} from '../../src/utils/stationArtwork';

describe('stationArtwork', () => {
  it('identifies demo album covers and placeholder avatar URLs', () => {
    expect(isDemoAlbumArtworkUrl('/assets/album_obsidian_tide.jpg')).toBe(true);
    expect(isDemoAlbumArtworkUrl('https://cdn.example.com/logo.png')).toBe(false);
    expect(isPlaceholderAvatarUrl('https://ui-avatars.com/api/?name=FM')).toBe(true);
    expect(isPlaceholderAvatarUrl('https://sounds.files.bbci.co.uk/logo.svg')).toBe(false);
  });

  it('builds deterministic SVG brand emblems with safe XML escaping', () => {
    const svg1 = generateStationBrandArtwork('NTS & Jazz <FM>', 'GB', ['Jazz']);
    const svg2 = generateStationBrandArtwork('NTS & Jazz <FM>', 'GB', ['Jazz']);
    expect(svg1).toBe(svg2);
    expect(svg1.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    const decoded = decodeURIComponent(svg1.slice('data:image/svg+xml;charset=utf-8,'.length));
    expect(decoded).not.toContain('<FM>');
    expect(decoded).toContain('&amp;');
  });

  it('resolves station logos through same-origin /api/station-logo proxy instead of baked-in vinyl PNGs', () => {
    const knownStationUrl = resolveStationArtworkUrl({
      name: 'NTS Radio 1',
      favicon: 'https://www.nts.live/apple-touch-icon.png',
      homepage: 'https://www.nts.live',
      countrycode: 'GB',
    });
    expect(knownStationUrl.startsWith('/api/station-logo?')).toBe(true);
    expect(knownStationUrl).toContain('favicon=');

    const proxiedUrl = resolveStationArtworkUrl({
      name: 'Independent Community FM 99.9',
      favicon: 'https://indiefm.example.org/apple-touch-icon.png',
      homepage: 'https://indiefm.example.org',
      countrycode: 'GB',
    });
    expect(proxiedUrl.startsWith('/api/station-logo?')).toBe(true);
    expect(proxiedUrl).toContain('cc=GB');
    expect(proxiedUrl).toContain('favicon=');
  });

  it('upgrades legacy HTTP or demo favicons on persisted stations and radio tracks', () => {
    const legacyStation: RadioStation = {
      stationuuid: 'uk-bbc-6music',
      name: 'BBC Radio 6 Music',
      url: 'https://example.com/6music.m3u8',
      urlResolved: 'https://example.com/6music.m3u8',
      homepage: 'https://www.bbc.co.uk/sounds',
      favicon: 'http://legacy.bbc.co.uk/favicon.ico',
      countrycode: 'GB',
      country: 'United Kingdom',
      tags: ['alternative'],
      codec: 'AAC',
      bitrate: 320,
      votes: 500,
    };

    const upgradedStation = normalizePersistedRadioStation(legacyStation);
    expect(
      upgradedStation.favicon.startsWith('/assets/stations/') ||
        upgradedStation.favicon.startsWith('/api/station-logo?')
    ).toBe(true);

    const legacyTrack: Track = {
      id: 'radio-uk-bbc-6music',
      title: 'BBC Radio 6 Music',
      artist: 'United Kingdom',
      album: 'Live Radio',
      duration: 0,
      coverUrl: '/assets/album_solar_drift.jpg',
      palette: { primary: '#111', secondary: '#222', accent: '#fff' },
      source: 'radio',
      format: 'AAC',
      sampleRate: '48 kHz',
      bitDepth: 'Live',
      isLossless: false,
      isLiveRadio: true,
      radioStation: legacyStation,
    };

    const upgradedTrack = normalizePersistedRadioTrack(legacyTrack);
    expect(
      upgradedTrack.coverUrl.startsWith('/assets/stations/') ||
        upgradedTrack.coverUrl.startsWith('/api/station-logo?')
    ).toBe(true);
  });
});
