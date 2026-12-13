import { describe, expect, it } from 'vitest';
import {
  buildCarModeFavourites,
  buildCountryShelfItems,
  buildFavouritesShelf,
  buildGenreShelfItems,
  buildNearYouShelf,
  buildRadioShelfOrder,
  filterRadioStations,
  formatStationBitrateCodec,
  getStationNowPlayingText,
  getStationPrimaryGenre,
  matchesLanguageFilter,
} from '../../src/components/radio/radioShelves';
import type { RadioStation, Track } from '../../src/types/media';

function makeStation(overrides: Partial<RadioStation> = {}): RadioStation {
  return {
    stationuuid: overrides.stationuuid ?? 'st-1',
    name: overrides.name ?? 'Test FM',
    url: overrides.url ?? 'https://stream.example.com/live',
    urlResolved: overrides.urlResolved ?? 'https://stream.example.com/live',
    homepage: overrides.homepage ?? 'https://example.com',
    favicon: overrides.favicon ?? '',
    countrycode: overrides.countrycode ?? 'GB',
    country: overrides.country ?? 'United Kingdom',
    tags: overrides.tags ?? ['alternative', 'indie'],
    codec: overrides.codec ?? 'AAC',
    bitrate: overrides.bitrate ?? 320,
    votes: overrides.votes ?? 100,
    ...overrides,
  };
}

describe('radioShelves — pure shelf-building and filtering logic', () => {
  it('orders shelves as Favourites, Near you, Curated packs, Genres, Countries', () => {
    const order = buildRadioShelfOrder({
      favouritesCount: 3,
      nearYouCount: 12,
      countryCode: 'GB',
      curatedPacksCount: 6,
      genresCount: 13,
      countriesCount: 15,
    });

    expect(order.map((s) => s.id)).toEqual([
      'favourites',
      'near-you',
      'curated-packs',
      'genres',
      'countries',
    ]);
    expect(order[0].title).toBe('Favourites');
    expect(order[1].title).toBe('Near you');
    expect(order[1].subtitle).toContain('United Kingdom');
    expect(order[2].title).toBe('Curated packs');
    expect(order[3].title).toBe('Genres');
    expect(order[4].title).toBe('Countries');
  });

  it('omits Favourites shelf when user has no saved stations', () => {
    const order = buildRadioShelfOrder({
      favouritesCount: 0,
      nearYouCount: 8,
      countryCode: 'ALL',
      genresCount: 10,
      countriesCount: 10,
    });

    expect(order.map((s) => s.id)).toEqual([
      'near-you',
      'curated-packs',
      'genres',
      'countries',
    ]);
    expect(order[0].subtitle).toBe('Popular live streams worldwide');
  });

  it('prioritises UK flagships and local matches in Near you shelf', () => {
    const stations = [
      makeStation({ stationuuid: 'us-1', name: 'KEXP', countrycode: 'US' }),
      makeStation({ stationuuid: 'gb-reg', name: 'Soho Radio', countrycode: 'GB' }),
      makeStation({
        stationuuid: 'gb-bbc',
        name: 'BBC Radio 6 Music',
        countrycode: 'GB',
        isHighlightedUK: true,
      }),
      makeStation({ stationuuid: 'gb-reg', name: 'Duplicate Soho', countrycode: 'GB' }),
    ];

    const nearYou = buildNearYouShelf(stations, 'GB');
    expect(nearYou.map((s) => s.stationuuid)).toEqual(['gb-bbc', 'gb-reg', 'us-1']);
  });

  it('filters stations by genre, bitrate, codec, language, and saved-only', () => {
    const stations = [
      makeStation({
        stationuuid: 'bbc6',
        name: 'BBC Radio 6 Music',
        countrycode: 'GB',
        tags: ['alternative', 'electronic'],
        codec: 'AAC',
        bitrate: 320,
      }),
      makeStation({
        stationuuid: 'fip',
        name: 'FIP',
        countrycode: 'FR',
        country: 'France',
        tags: ['jazz', 'eclectic'],
        codec: 'MP3',
        bitrate: 192,
      }),
      makeStation({
        stationuuid: 'low-jazz',
        name: 'Low Jazz',
        countrycode: 'US',
        tags: ['jazz'],
        codec: 'MP3',
        bitrate: 64,
      }),
    ];

    const favIds = new Set(['fip']);

    const frenchJazz = filterRadioStations(stations, {
      query: '',
      tag: 'Jazz',
      minBitrate: 128,
      codec: 'MP3',
      sortBy: 'clickcount',
      language: 'fr',
      savedOnly: false,
    });
    expect(frenchJazz.map((s) => s.stationuuid)).toEqual(['fip']);

    const savedOnly = filterRadioStations(
      stations,
      {
        query: '',
        tag: 'All',
        minBitrate: 0,
        codec: 'ALL',
        sortBy: 'clickcount',
        savedOnly: true,
      },
      { favoriteIds: favIds }
    );
    expect(savedOnly.map((s) => s.stationuuid)).toEqual(['fip']);

    expect(matchesLanguageFilter(stations[0], 'en')).toBe(true);
    expect(matchesLanguageFilter(stations[1], 'en')).toBe(false);
    expect(matchesLanguageFilter(stations[1], 'fr')).toBe(true);
  });

  it('builds Favourites shelf deduplicated and respects active filters', () => {
    const favs = [
      makeStation({ stationuuid: 'a', name: 'BBC 6', codec: 'AAC', bitrate: 320 }),
      makeStation({ stationuuid: 'a', name: 'BBC 6 dup', codec: 'AAC', bitrate: 320 }),
      makeStation({ stationuuid: 'b', name: 'FIP', codec: 'MP3', bitrate: 128 }),
    ];

    expect(buildFavouritesShelf(favs).map((s) => s.stationuuid)).toEqual(['a', 'b']);
    expect(
      buildFavouritesShelf(favs, { codec: 'AAC', minBitrate: 256 }).map((s) => s.stationuuid)
    ).toEqual(['a']);
  });

  it('builds genre and country shelf items with active flags and counts', () => {
    const stations = [
      makeStation({ stationuuid: '1', countrycode: 'GB', tags: ['jazz', 'shoegaze'] }),
      makeStation({ stationuuid: '2', countrycode: 'GB', tags: ['jazz', 'ambient'] }),
      makeStation({ stationuuid: '3', countrycode: 'JP', tags: ['city pop'] }),
    ];

    const genres = buildGenreShelfItems(stations, 'Jazz');
    const jazz = genres.find((g) => g.id === 'jazz');
    expect(jazz).toBeDefined();
    expect(jazz?.active).toBe(true);
    expect(jazz?.stationCount).toBe(2);
    expect(genres.some((g) => g.id === 'shoegaze')).toBe(true);

    const countries = buildCountryShelfItems(stations, 'JP');
    expect(countries[0].code).toBe('JP');
    expect(countries[0].active).toBe(true);
    expect(countries[0].languageLabel).toBe('Japanese');
    const gb = countries.find((c) => c.code === 'GB');
    expect(gb?.stationCount).toBe(2);
  });

  it('formats bitrate/codec, primary genre, and now-playing text cleanly', () => {
    const station = makeStation({
      stationuuid: 'uk-bbc-6music',
      bitrate: 320,
      codec: 'aac',
      tags: ['alternative', 'indie'],
    });

    expect(formatStationBitrateCodec(station)).toBe('320 kbps · AAC');
    expect(formatStationBitrateCodec({ bitrate: 0, codec: 'FLAC' })).toBe('FLAC');
    expect(formatStationBitrateCodec({ bitrate: 0, codec: '' })).toBe('Live stream');
    expect(getStationPrimaryGenre(station)).toBe('Alternative');
    expect(getStationPrimaryGenre({ tags: [] })).toBe('Live radio');

    const activeTrack = {
      id: 'radio-uk-bbc-6music',
      liveTrackArtist: 'Radiohead',
      liveTrackTitle: 'Reckoner',
    } as Track;

    expect(getStationNowPlayingText(station, activeTrack)).toBe('Radiohead — Reckoner');
    expect(getStationNowPlayingText(station, null)).toBeNull();
    expect(
      getStationNowPlayingText({ ...station, liveShowName: 'Mary Anne Hobbs' }, null)
    ).toBe('Mary Anne Hobbs');
  });

  it('caps and deduplicates Car Mode favourites', () => {
    const favs = Array.from({ length: 8 }, (_, idx) =>
      makeStation({ stationuuid: idx === 1 ? 'st-0' : `st-${idx}` })
    );
    const carFavs = buildCarModeFavourites(favs, 4);
    expect(carFavs).toHaveLength(4);
    expect(new Set(carFavs.map((s) => s.stationuuid)).size).toBe(4);
  });
});
