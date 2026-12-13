import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ChevronDown,
  Globe,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  getCountryName,
  getCountryOptionsWithCode,
} from '../services/localeService';
import {
  stationToTrack,
  type RadioCodecFilter,
  type RadioSortBy,
} from '../services/radioBrowserService';
import { CURATED_RADIO_PACKS, type CuratedRadioPack } from '../data/curatedRadioPacks';
import type { RadioStation, StreamingQualityTier, Track } from '../types/media';
import { HorizontalShelf } from './radio/HorizontalShelf';
import { RadioStationTile } from './radio/RadioStationTile';
import {
  buildCountryShelfItems,
  buildFavouritesShelf,
  buildGenreShelfItems,
  buildNearYouShelf,
  buildRadioShelfOrder,
  filterRadioStations,
  matchActiveCuratedPack,
  RADIO_LANGUAGE_OPTIONS,
} from './radio/radioShelves';

export interface RadioBrowserFilters {
  query: string;
  tag: string;
  minBitrate: number;
  codec: RadioCodecFilter;
  sortBy: RadioSortBy;
}

export interface LiveRadioViewProps {
  countryCode: string;
  stations: RadioStation[];
  favoriteStations: RadioStation[];
  filters: RadioBrowserFilters;
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  isSurprising: boolean;
  currentTrackId: string;
  preferredStreamingQuality: StreamingQualityTier;
  onCountryChange: (code: string) => void;
  onFiltersChange: (next: RadioBrowserFilters) => void;
  onRefreshStations: () => void;
  onLoadMoreStations: () => void;
  onSurpriseStation: () => void;
  onPlayStation: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onToggleFavorite: (station: RadioStation) => void;
  onShowToast?: (msg: string) => void;
  currentTrack?: Track | null;
}

const SORT_OPTIONS: { id: RadioSortBy; label: string }[] = [
  { id: 'clickcount', label: 'Most popular' },
  { id: 'clicktimestamp', label: 'Trending' },
  { id: 'votes', label: 'Top voted' },
  { id: 'bitrate', label: 'Highest bitrate' },
  { id: 'name', label: 'A – Z' },
];

const BITRATE_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'Any bitrate' },
  { value: 128, label: '128+ kbps' },
  { value: 192, label: '192+ kbps' },
  { value: 320, label: '320+ kbps' },
];

const CODEC_OPTIONS: { id: RadioCodecFilter; label: string }[] = [
  { id: 'ALL', label: 'All codecs' },
  { id: 'MP3', label: 'MP3' },
  { id: 'AAC', label: 'AAC' },
  { id: 'FLAC', label: 'FLAC' },
  { id: 'OGG', label: 'OGG' },
];

export const LiveRadioView = memo(function LiveRadioView({
  countryCode,
  stations,
  favoriteStations,
  filters,
  isLoading,
  isLoadingMore,
  hasMore,
  isSurprising,
  currentTrackId,
  preferredStreamingQuality,
  onCountryChange,
  onFiltersChange,
  onRefreshStations,
  onLoadMoreStations,
  onSurpriseStation,
  onPlayStation,
  onAddToQueue: _onAddToQueue,
  onToggleFavorite,
  onShowToast,
  currentTrack,
}: LiveRadioViewProps) {
  const [draftQuery, setDraftQuery] = useState(filters.query);
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const [languageFilter, setLanguageFilter] = useState<string>('ALL');
  const [savedOnly, setSavedOnly] = useState(false);
  const nearYouAnchorRef = useRef<HTMLDivElement>(null);
  const prePackStateRef = useRef<{
    countryCode: string;
    filters: RadioBrowserFilters;
  } | null>(null);

  useEffect(() => {
    setDraftQuery(filters.query);
  }, [filters.query]);

  // Debounce search text to trigger multi-strategy Radio Browser API queries cleanly
  useEffect(() => {
    if (draftQuery === filters.query) return;
    const timer = window.setTimeout(() => {
      onFiltersChange({
        ...filters,
        query: draftQuery,
        ...(draftQuery.trim().length > 0 && filters.tag !== 'All'
          ? { tag: 'All' }
          : {}),
      });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [draftQuery, filters, onFiltersChange]);

  const handleImmediateSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onFiltersChange({
      ...filters,
      query: draftQuery.trim(),
      ...(draftQuery.trim().length > 0 ? { tag: 'All' } : {}),
    });
  };

  const isSearchActive =
    draftQuery.trim().length > 0 || filters.query.trim().length > 0;
  const isSearchSettling =
    isLoading || draftQuery.trim() !== filters.query.trim();

  const favoriteIds = useMemo(
    () => new Set(favoriteStations.map((s) => s.stationuuid)),
    [favoriteStations]
  );

  const filteredStations = useMemo(
    () =>
      filterRadioStations(
        stations,
        {
          ...filters,
          language: languageFilter,
          savedOnly,
        },
        {
          favoriteIds,
          isSearchActive,
        }
      ),
    [stations, filters, languageFilter, savedOnly, favoriteIds, isSearchActive]
  );

  const favouritesShelfStations = useMemo(
    () =>
      buildFavouritesShelf(
        favoriteStations,
        isSearchActive ||
          filters.tag !== 'All' ||
          filters.minBitrate > 0 ||
          filters.codec !== 'ALL' ||
          languageFilter !== 'ALL'
          ? {
              ...filters,
              query: draftQuery,
              language: languageFilter,
            }
          : undefined
      ),
    [favoriteStations, isSearchActive, filters, languageFilter, draftQuery]
  );

  const nearYouStations = useMemo(
    () => buildNearYouShelf(filteredStations, countryCode),
    [filteredStations, countryCode]
  );

  const genreShelfItems = useMemo(
    () => buildGenreShelfItems(stations, filters.tag),
    [stations, filters.tag]
  );

  const countryShelfItems = useMemo(
    () => buildCountryShelfItems(stations, countryCode),
    [stations, countryCode]
  );

  const shelfOrder = useMemo(
    () =>
      buildRadioShelfOrder({
        favouritesCount: favouritesShelfStations.length,
        nearYouCount: nearYouStations.length,
        countryCode,
        curatedPacksCount: CURATED_RADIO_PACKS.length,
        genresCount: genreShelfItems.length,
        countriesCount: countryShelfItems.length,
      }),
    [
      favouritesShelfStations.length,
      nearYouStations.length,
      countryCode,
      genreShelfItems.length,
      countryShelfItems.length,
    ]
  );

  const activeFilterCount =
    (filters.tag !== 'All' ? 1 : 0) +
    (filters.minBitrate > 0 ? 1 : 0) +
    (filters.codec !== 'ALL' ? 1 : 0) +
    (filters.sortBy !== 'clickcount' ? 1 : 0) +
    (languageFilter !== 'ALL' ? 1 : 0) +
    (savedOnly ? 1 : 0);

  const hasAnyActiveFilter =
    activeFilterCount > 0 || draftQuery.trim().length > 0;

  const activePack = useMemo(
    () =>
      matchActiveCuratedPack({
        countryCode,
        tag: filters.tag,
        minBitrate: filters.minBitrate,
        codec: filters.codec,
        isSearchActive,
        savedOnly,
        language: languageFilter,
      }),
    [
      countryCode,
      filters.tag,
      filters.minBitrate,
      filters.codec,
      isSearchActive,
      savedOnly,
      languageFilter,
    ]
  );

  const resetAllFilters = () => {
    prePackStateRef.current = null;
    setDraftQuery('');
    setLanguageFilter('ALL');
    setSavedOnly(false);
    onFiltersChange({
      query: '',
      tag: 'All',
      minBitrate: 0,
      codec: 'ALL',
      sortBy: 'clickcount',
    });
  };

  const scrollToStationsShelf = () => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.requestAnimationFrame(() => {
      nearYouAnchorRef.current?.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    });
  };

  const handleSelectPack = (pack: CuratedRadioPack) => {
    if (!activePack) {
      prePackStateRef.current = {
        countryCode,
        filters: { ...filters },
      };
    }
    setDraftQuery(pack.query);
    setLanguageFilter('ALL');
    setSavedOnly(false);
    onCountryChange(pack.countryCode);
    onFiltersChange({
      query: pack.query,
      tag: pack.tag,
      minBitrate: pack.minBitrate,
      codec: 'ALL',
      sortBy: pack.sortBy,
    });
    onShowToast?.(`Filtered stations to "${pack.title}" (${pack.metaLine})`);
    scrollToStationsShelf();
  };

  const handleClearActivePack = () => {
    const prev = prePackStateRef.current;
    prePackStateRef.current = null;
    setDraftQuery(prev?.filters.query ?? '');
    setLanguageFilter('ALL');
    setSavedOnly(false);
    if (prev) {
      onCountryChange(prev.countryCode);
      onFiltersChange(prev.filters);
    } else {
      onFiltersChange({
        query: '',
        tag: 'All',
        minBitrate: 0,
        codec: 'ALL',
        sortBy: 'clickcount',
      });
    }
    onShowToast?.('Cleared curated radio pack filter');
  };

  const handlePlayPackStation = (random: boolean) => {
    if (nearYouStations.length === 0) return;
    let chosen = nearYouStations[0];
    if (random && nearYouStations.length > 1) {
      const candidates = nearYouStations.filter(
        (s) => `radio-${s.stationuuid}` !== currentTrackId
      );
      const pool = candidates.length > 0 ? candidates : nearYouStations;
      chosen = pool[Math.floor(Math.random() * pool.length)];
    }
    onPlayStation(stationToTrack(chosen, preferredStreamingQuality));
    if (activePack) {
      onShowToast?.(`Tuned into ${chosen.name} (${activePack.title})`);
    }
  };

  const handleSelectGenre = (genreLabel: string) => {
    const isSame = filters.tag.toLowerCase() === genreLabel.toLowerCase();
    onFiltersChange({
      ...filters,
      tag: isSame ? 'All' : genreLabel,
    });
    scrollToStationsShelf();
  };

  const handleSelectCountry = (code: string) => {
    onCountryChange(code);
    scrollToStationsShelf();
  };

  const renderStationTile = (station: RadioStation) => (
    <RadioStationTile
      key={station.stationuuid}
      station={station}
      isPlayingNow={`radio-${station.stationuuid}` === currentTrackId}
      isFavourite={favoriteIds.has(station.stationuuid)}
      preferredStreamingQuality={preferredStreamingQuality}
      currentTrack={currentTrack}
      onPlayStation={onPlayStation}
      onToggleFavourite={onToggleFavorite}
      layout="shelf"
    />
  );

  const nearYouTitle = draftQuery.trim()
    ? `Results for "${draftQuery.trim()}"`
    : activePack
      ? activePack.title
      : filters.tag !== 'All'
        ? `${filters.tag} · ${getCountryName(countryCode)}`
        : 'Near you';

  const nearYouSubtitle = draftQuery.trim()
    ? 'Tap any station to start playing straight away'
    : activePack
      ? activePack.curatorNote
      : countryCode === 'GB'
        ? 'United Kingdom · BBC live track info enabled on flagship stations'
        : countryCode === 'ALL'
          ? 'Popular live streams worldwide'
          : `Live broadcasts in ${getCountryName(countryCode)}`;

  const activeLanguageLabel =
    RADIO_LANGUAGE_OPTIONS.find((opt) => opt.id === languageFilter)?.label || '';

  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6 pt-5 sm:pt-6 pb-12 space-y-7 sm:space-y-8">
      {/* Compact Header & Discovery Controls */}
      <div className="tvos-glass flex flex-col gap-3.5 sm:gap-4 rounded-2xl sm:rounded-3xl p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
            <h1 className="font-display text-xl sm:text-3xl font-bold tracking-[-0.02em] text-white text-balance">
              Radio · {getCountryName(countryCode)}
            </h1>
            <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] sm:text-xs font-semibold text-rose-300 whitespace-nowrap">
              <Radio className="h-3.5 w-3.5 text-rose-400" />
              <span>{nearYouStations.length} LIVE</span>
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap lg:flex-nowrap items-stretch sm:items-center gap-2.5 min-w-0">
          <form
            onSubmit={handleImmediateSearchSubmit}
            className="relative w-full sm:flex-1 sm:min-w-[200px] lg:max-w-sm"
          >
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="search"
              value={draftQuery}
              onChange={(e) => setDraftQuery(e.target.value)}
              placeholder="Search stations, genres, countries..."
              className="min-h-[44px] w-full rounded-full bg-black/45 border border-white/15 pl-10 pr-10 py-2 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
            />
            {draftQuery && (
              <button
                type="button"
                onClick={() => {
                  setDraftQuery('');
                  onFiltersChange({ ...filters, query: '' });
                }}
                aria-label="Clear station search"
                className="absolute right-1 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </form>

          <div className="relative flex items-center sm:w-auto sm:max-w-[220px] shrink-0">
            <Globe className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#9CA3AF]" />
            <select
              aria-label="Select country or region"
              value={countryCode}
              onChange={(e) => onCountryChange(e.target.value)}
              className="min-h-[44px] w-full appearance-none rounded-full bg-black/45 border border-white/15 pl-10 pr-8 py-2 text-sm font-medium text-white focus:border-white/35 focus:outline-none cursor-pointer truncate"
            >
              {getCountryOptionsWithCode(countryCode).map((c) => (
                <option key={c.code} value={c.code} className="bg-[#0b0c10] text-white">
                  {c.name} ({c.code === 'ALL' ? 'Global' : c.code})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 lg:ml-auto">
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => setShowFilterPanel((prev) => !prev)}
              aria-expanded={showFilterPanel}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showFilterPanel || activeFilterCount > 0
                  ? 'bg-white text-[#070709] border-white'
                  : 'bg-white/[0.08] border-white/15 text-white hover:bg-white/15'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={onSurpriseStation}
              disabled={isSurprising}
              title="Tune into a random live station"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Shuffle
                className={`h-4 w-4 ${
                  isSurprising ? 'animate-spin motion-reduce:animate-none' : ''
                }`}
              />
              <span>Surprise me</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={onRefreshStations}
              aria-label="Refresh stations"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-4 w-4 ${
                  isLoading ? 'animate-spin motion-reduce:animate-none' : ''
                }`}
              />
              <span>Refresh</span>
            </motion.button>
          </div>
        </div>

        {/* Active filter summary chips */}
        {hasAnyActiveFilter && !showFilterPanel && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {filters.tag !== 'All' && (
              <button
                type="button"
                onClick={() => onFiltersChange({ ...filters, tag: 'All' })}
                className="inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1.5 rounded-full bg-white/12 border border-white/20 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/20"
              >
                <span>Genre: {filters.tag}</span>
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            {languageFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setLanguageFilter('ALL')}
                className="inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1.5 rounded-full bg-white/12 border border-white/20 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/20"
              >
                <span>Language: {activeLanguageLabel}</span>
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            {filters.minBitrate > 0 && (
              <button
                type="button"
                onClick={() => onFiltersChange({ ...filters, minBitrate: 0 })}
                className="inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1.5 rounded-full bg-white/12 border border-white/20 px-3.5 py-1.5 text-xs font-medium font-mono-tabular text-white hover:bg-white/20"
              >
                <span>{filters.minBitrate}+ kbps</span>
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            {filters.codec !== 'ALL' && (
              <button
                type="button"
                onClick={() => onFiltersChange({ ...filters, codec: 'ALL' })}
                className="inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1.5 rounded-full bg-white/12 border border-white/20 px-3.5 py-1.5 text-xs font-medium font-mono-tabular text-white hover:bg-white/20"
              >
                <span>{filters.codec}</span>
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            {savedOnly && (
              <button
                type="button"
                onClick={() => setSavedOnly(false)}
                className="inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1.5 rounded-full bg-rose-500/25 border border-rose-400/45 px-3.5 py-1.5 text-xs font-medium text-white"
              >
                <span>Favourites only</span>
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/10 px-3.5 py-1.5 text-xs font-medium text-[#D1D5DB] hover:bg-white/15 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>
        )}

        {/* Faceted Filters Panel: Genre, Country/Language, Bitrate, Codec, Sort */}
        {showFilterPanel && (
          <div className="border-t border-white/10 pt-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Language */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#9CA3AF]">Language</p>
                <div className="flex flex-wrap gap-1.5">
                  {RADIO_LANGUAGE_OPTIONS.map((opt) => {
                    const active = languageFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setLanguageFilter(opt.id)}
                        className={`min-h-[44px] sm:min-h-[34px] rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#070709]'
                            : 'bg-white/[0.05] border border-white/10 text-[#D1D5DB] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Minimum Bitrate */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#9CA3AF]">Minimum bitrate</p>
                <div className="flex flex-wrap gap-1.5">
                  {BITRATE_OPTIONS.map((opt) => {
                    const active = filters.minBitrate === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          onFiltersChange({ ...filters, minBitrate: opt.value })
                        }
                        className={`min-h-[44px] sm:min-h-[34px] rounded-full px-3.5 py-1.5 text-xs font-medium font-mono-tabular transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#070709]'
                            : 'bg-white/[0.05] border border-white/10 text-[#D1D5DB] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Codec & Favourites */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#9CA3AF]">Codec &amp; scope</p>
                <div className="flex flex-wrap gap-1.5">
                  {CODEC_OPTIONS.map((opt) => {
                    const active = filters.codec === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onFiltersChange({ ...filters, codec: opt.id })}
                        className={`min-h-[44px] sm:min-h-[34px] rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#070709]'
                            : 'bg-white/[0.05] border border-white/10 text-[#D1D5DB] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setSavedOnly((prev) => !prev)}
                    aria-pressed={savedOnly}
                    className={`min-h-[44px] sm:min-h-[34px] rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      savedOnly
                        ? 'bg-rose-500/25 border border-rose-400/45 text-white'
                        : 'bg-white/[0.05] border border-white/10 text-[#D1D5DB] hover:text-white'
                    }`}
                  >
                    Favourites only
                  </button>
                </div>
              </div>

              {/* Sort Order */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#9CA3AF]">Sort by</p>
                <div className="flex flex-wrap gap-1.5">
                  {SORT_OPTIONS.map((opt) => {
                    const active = filters.sortBy === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onFiltersChange({ ...filters, sortBy: opt.id })}
                        className={`min-h-[44px] sm:min-h-[34px] rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#070709]'
                            : 'bg-white/[0.05] border border-white/10 text-[#D1D5DB] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {hasAnyActiveFilter && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/10 px-4 py-2 text-xs font-medium text-[#D1D5DB] hover:bg-white/15 hover:text-white transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset all filters</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Ordered Horizontal Shelves: Favourites -> Near you -> Curated packs -> Genres -> Countries */}
      {shelfOrder.map((shelf) => {
        if (shelf.id === 'favourites') {
          return (
            <HorizontalShelf
              key="favourites"
              id="radio-shelf-favourites"
              title="Favourites"
              subtitle="Your saved live stations — tap any tile to play"
              badgeText={`${favouritesShelfStations.length} saved`}
            >
              {favouritesShelfStations.map((station) => renderStationTile(station))}
            </HorizontalShelf>
          );
        }

        if (shelf.id === 'near-you') {
          return (
            <div
              key="near-you"
              ref={nearYouAnchorRef}
              className="scroll-mt-20 sm:scroll-mt-24 space-y-4"
            >
              {activePack && (
                <div
                  role="region"
                  aria-label={`Active curated pack: ${activePack.title}`}
                  style={{
                    backgroundImage: `linear-gradient(135deg, ${activePack.accentFrom}42 0%, ${activePack.accentTo}85 100%)`,
                  }}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-white/20 p-4 sm:p-5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h2 className="font-display text-base sm:text-lg font-semibold text-white">
                        {activePack.title}
                      </h2>
                      <span className="text-xs font-mono-tabular text-[#D1D5DB]">
                        {isSearchSettling
                          ? 'Loading stations…'
                          : `${nearYouStations.length} ${
                              nearYouStations.length === 1 ? 'station' : 'stations'
                            }`}
                      </span>
                    </div>
                    <p className="text-xs text-[#E5E7EB]/85">{activePack.curatorNote}</p>
                    <p className="text-[11px] font-mono-tabular text-[#D1D5DB]/80">
                      {activePack.metaLine}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePlayPackStation(false)}
                      disabled={isSearchSettling || nearYouStations.length === 0}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>Play top station</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePlayPackStation(true)}
                      disabled={isSearchSettling || nearYouStations.length === 0}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/10 border border-white/20 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      <span>Shuffle</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClearActivePack}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-black/30 border border-white/15 px-3.5 py-2 text-xs font-medium text-white/85 hover:bg-black/45 hover:text-white transition-colors whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Clear</span>
                    </button>
                  </div>
                </div>
              )}

              <HorizontalShelf
                id="radio-shelf-near-you"
                title={nearYouTitle}
                subtitle={nearYouSubtitle}
                badgeText={
                  isSearchSettling
                    ? 'Searching…'
                    : `${nearYouStations.length} ${
                        nearYouStations.length === 1 ? 'station' : 'stations'
                      }`
                }
              >
                {isSearchSettling ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="tvos-glass w-[176px] sm:w-[204px] shrink-0 snap-start aspect-[4/5] rounded-2xl animate-pulse motion-reduce:animate-none bg-white/[0.04]"
                    />
                  ))
                ) : nearYouStations.length === 0 ? (
                  <div className="tvos-glass w-full rounded-2xl p-6 sm:p-8 text-center space-y-3">
                    <p className="font-display text-base sm:text-lg font-semibold text-white">
                      No stations match your filters
                    </p>
                    <p className="text-xs sm:text-sm text-[#9CA3AF]">
                      Try lowering the minimum bitrate, switching to Worldwide, or clearing your search.
                    </p>
                    {hasAnyActiveFilter && (
                      <button
                        type="button"
                        onClick={resetAllFilters}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reset filters</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    {nearYouStations.map((station) => renderStationTile(station))}

                    {hasMore && !savedOnly && (
                      <button
                        type="button"
                        onClick={onLoadMoreStations}
                        disabled={isLoadingMore}
                        className="tvos-glass flex w-[160px] sm:w-[184px] shrink-0 snap-start flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-white/20 p-5 text-center text-white/85 hover:border-white/40 hover:bg-white/[0.08] hover:text-white transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                      >
                        {isLoadingMore ? (
                          <>
                            <RefreshCw className="h-6 w-6 animate-spin motion-reduce:animate-none" />
                            <span className="text-xs font-semibold">Loading more…</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-6 w-6 -rotate-90" />
                            <span className="text-sm font-semibold">Load more</span>
                            <span className="text-[11px] text-[#9CA3AF]">
                              More live stations
                            </span>
                          </>
                        )}
                      </button>
                    )}
                  </>
                )}
              </HorizontalShelf>
            </div>
          );
        }

        if (shelf.id === 'curated-packs') {
          return (
            <HorizontalShelf
              key="curated-packs"
              id="radio-shelf-curated-packs"
              title="Curated packs"
              subtitle="Hand-picked moods, bitrates, and regions"
              badgeText={`${CURATED_RADIO_PACKS.length} packs`}
            >
              {CURATED_RADIO_PACKS.map((pack: CuratedRadioPack) => {
                const isPackActive = activePack?.id === pack.id;
                return (
                  <button
                    key={pack.id}
                    type="button"
                    aria-pressed={isPackActive}
                    onClick={() => handleSelectPack(pack)}
                    style={{
                      backgroundImage: `linear-gradient(135deg, ${pack.accentFrom}55 0%, ${pack.accentTo}99 100%)`,
                    }}
                    className={`group relative flex min-h-[124px] w-[256px] sm:w-[280px] shrink-0 snap-start flex-col justify-between gap-2.5 rounded-2xl border p-4 text-left transition-all motion-reduce:transition-none hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                      isPackActive
                        ? 'border-white/70 shadow-lg'
                        : 'border-white/15 hover:border-white/35'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm sm:text-base font-semibold text-white truncate">
                          {pack.title}
                        </span>
                        <span
                          className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                            isPackActive ? 'text-white' : 'text-white/75'
                          }`}
                        >
                          {isPackActive ? 'Active' : 'Explore'}
                        </span>
                      </div>
                      <p className="text-xs text-[#E5E7EB]/85 line-clamp-2">
                        {pack.subtitle}
                      </p>
                    </div>
                    <p className="text-[11px] text-[#D1D5DB]/80 font-mono-tabular truncate">
                      {pack.metaLine}
                    </p>
                  </button>
                );
              })}
            </HorizontalShelf>
          );
        }

        if (shelf.id === 'genres') {
          return (
            <HorizontalShelf
              key="genres"
              id="radio-shelf-genres"
              title="Genres"
              subtitle="Swipe sideways and tap a genre to tune the directory"
              actionSlot={
                filters.tag !== 'All' ? (
                  <button
                    type="button"
                    onClick={() => onFiltersChange({ ...filters, tag: 'All' })}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-white/[0.08] border border-white/15 px-3.5 text-xs font-medium text-white hover:bg-white/15 whitespace-nowrap"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>All genres</span>
                  </button>
                ) : undefined
              }
            >
              {genreShelfItems.map((genre) => (
                <button
                  key={genre.id}
                  type="button"
                  aria-pressed={genre.active}
                  onClick={() => handleSelectGenre(genre.label)}
                  style={{
                    backgroundImage: `linear-gradient(135deg, ${genre.accentFrom}52 0%, ${genre.accentTo}99 100%)`,
                  }}
                  className={`flex min-h-[84px] w-[152px] sm:w-[172px] shrink-0 snap-start flex-col justify-between rounded-2xl border p-3.5 text-left transition-all motion-reduce:transition-none hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                    genre.active
                      ? 'border-white shadow-lg ring-1 ring-white/40'
                      : 'border-white/15 hover:border-white/35'
                  }`}
                >
                  <span className="font-display text-sm sm:text-base font-semibold text-white truncate">
                    {genre.label}
                  </span>
                  <span className="font-mono-tabular text-[11px] text-white/75 truncate">
                    {genre.active
                      ? 'Selected'
                      : genre.stationCount > 0
                        ? `${genre.stationCount} live`
                        : 'Browse'}
                  </span>
                </button>
              ))}
            </HorizontalShelf>
          );
        }

        if (shelf.id === 'countries') {
          return (
            <HorizontalShelf
              key="countries"
              id="radio-shelf-countries"
              title="Countries"
              subtitle="Switch region or browse worldwide broadcasts"
            >
              {countryShelfItems.map((country) => (
                <button
                  key={country.code}
                  type="button"
                  aria-pressed={country.active}
                  onClick={() => handleSelectCountry(country.code)}
                  className={`tvos-glass flex min-h-[84px] w-[164px] sm:w-[184px] shrink-0 snap-start flex-col justify-between rounded-2xl border p-3.5 text-left transition-all motion-reduce:transition-none hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                    country.active
                      ? 'border-white bg-white/[0.14] text-white'
                      : 'border-white/12 text-white hover:border-white/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tabular text-xs font-bold tracking-wider text-rose-300">
                      {country.code === 'ALL' ? 'GLOBAL' : country.code}
                    </span>
                    {country.active && (
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-white/90">
                        Active
                      </span>
                    )}
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-display text-sm font-semibold text-white truncate">
                      {country.name}
                    </p>
                    <p className="text-[11px] text-[#9CA3AF] truncate">
                      {country.languageLabel}
                    </p>
                  </div>
                </button>
              ))}
            </HorizontalShelf>
          );
        }

        return null;
      })}
    </div>
  );
});
