import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ChevronDown,
  ChevronUp,
  Globe,
  Heart,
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
  RADIO_GENRES,
} from '../services/localeService';
import {
  getStationFallbackCover,
  stationToTrack,
  type RadioCodecFilter,
  type RadioSortBy,
} from '../services/radioBrowserService';
import { CURATED_RADIO_PACKS, type CuratedRadioPack } from '../data/curatedRadioPacks';
import type { RadioStation, StreamingQualityTier, Track } from '../types/media';

export interface RadioBrowserFilters {
  query: string;
  tag: string;
  minBitrate: number;
  codec: RadioCodecFilter;
  sortBy: RadioSortBy;
}

interface LiveRadioViewProps {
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
}

const SORT_OPTIONS: { id: RadioSortBy; label: string }[] = [
  { id: 'clickcount', label: 'Most Popular' },
  { id: 'clicktimestamp', label: 'Trending' },
  { id: 'votes', label: 'Top Voted' },
  { id: 'bitrate', label: 'Highest Bitrate' },
  { id: 'name', label: 'A – Z' },
];

const BITRATE_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'Any Bitrate' },
  { value: 128, label: '128+ kbps' },
  { value: 192, label: '192+ kbps' },
  { value: 320, label: '320+ kbps' },
];

const CODEC_OPTIONS: { id: RadioCodecFilter; label: string }[] = [
  { id: 'ALL', label: 'All Codecs' },
  { id: 'MP3', label: 'MP3' },
  { id: 'AAC', label: 'AAC' },
  { id: 'FLAC', label: 'FLAC' },
  { id: 'OGG', label: 'OGG' },
];

interface RadioStationCardProps {
  station: RadioStation;
  isPlayingNow: boolean;
  isFav: boolean;
  preferredStreamingQuality: StreamingQualityTier;
  onPlayStation: (track: Track) => void;
  onToggleFavorite: (station: RadioStation) => void;
  onFilterByTag: (formattedTag: string) => void;
}

const RadioStationCard = memo(function RadioStationCard({
  station,
  isPlayingNow,
  isFav,
  preferredStreamingQuality,
  onPlayStation,
  onToggleFavorite,
  onFilterByTag,
}: RadioStationCardProps) {
  const track = useMemo(
    () => stationToTrack(station, preferredStreamingQuality),
    [station, preferredStreamingQuality]
  );

  return (
    <div
      className={`tvos-glass verlune-browse-card group relative flex items-center gap-3.5 sm:gap-4 overflow-hidden rounded-2xl p-3.5 sm:p-4 transition-[transform,border-color,background-color] duration-200 hover:-translate-y-0.5 hover:scale-[1.015] active:scale-[0.985] ${
        isPlayingNow
          ? 'border-rose-400/50 bg-white/[0.11] z-10 -translate-y-0.5 scale-[1.02]'
          : 'hover:border-white/20'
      }`}
      style={{
        boxShadow: isPlayingNow
          ? '0 24px 52px -12px rgba(225, 29, 72, 0.5)'
          : undefined,
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/[0.08] via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200"
      />

      <button
        type="button"
        onClick={() => onPlayStation(track)}
        aria-label={`Play ${station.name}`}
        className="verlune-artwork-trigger relative h-12 w-12 sm:h-16 sm:w-16 shrink-0 overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        <img
          src={station.favicon || getStationFallbackCover(station)}
          alt={station.name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={(e) => {
            if (e.currentTarget.dataset.fallbackApplied) return;
            e.currentTarget.dataset.fallbackApplied = '1';
            e.currentTarget.src = getStationFallbackCover(station);
          }}
          className={`h-full w-full object-cover transition-transform duration-300 ${
            isPlayingNow ? 'scale-105' : 'group-hover:scale-105'
          }`}
        />
        <div
          className={`absolute inset-0 flex items-center justify-center transition-opacity ${
            isPlayingNow
              ? 'bg-black/35 opacity-100'
              : 'bg-black/50 opacity-0 group-hover:opacity-100'
          }`}
        >
          <Play className="h-5 w-5 fill-white text-white translate-x-[1px]" />
        </div>
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onPlayStation(track)}
            className="min-w-0 flex-1 text-left focus-visible:outline-none"
          >
            <p className="font-display text-sm font-semibold text-white truncate">
              {station.name}
            </p>
          </button>
          {isPlayingNow && (
            <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[10px] font-semibold tracking-wider text-rose-300 uppercase shrink-0">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
              <span>On Air</span>
            </span>
          )}
        </div>

        {/* Interactive Tag Quick-Filter Links */}
        <div className="mt-1 flex items-center gap-1.5 overflow-hidden text-xs text-white">
          {station.tags.length > 0 ? (
            station.tags.slice(0, 3).map((tag, tIdx) => (
              <span key={`${station.stationuuid}-${tag}-${tIdx}`} className="inline-flex items-center gap-1.5 truncate">
                {tIdx > 0 && <span aria-hidden="true">·</span>}
                <button
                  type="button"
                  onClick={() =>
                    onFilterByTag(tag.replace(/\b\w/g, (ch) => ch.toUpperCase()))
                  }
                  className="capitalize hover:text-white transition-colors truncate"
                  title={`Filter by ${tag}`}
                >
                  {tag}
                </button>
              </span>
            ))
          ) : (
            <span className="truncate">Radio Station</span>
          )}
        </div>
      </div>

      <div className="relative z-10 flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onToggleFavorite(station)}
          aria-label={isFav ? `Remove ${station.name} from favorites` : `Save ${station.name}`}
          className={`verlune-dock-plain-icon flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full transition-transform duration-150 hover:scale-110 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
            isFav
              ? 'verlune-plain-heart-active scale-105 text-rose-400'
              : 'text-[#9CA3AF] hover:text-white'
          }`}
        >
          <Heart className={`h-[18px] w-[18px] sm:h-4 sm:w-4 ${isFav ? 'fill-rose-400 text-rose-400' : ''}`} />
        </button>
      </div>
    </div>
  );
});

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
}: LiveRadioViewProps) {
  const [draftQuery, setDraftQuery] = useState(filters.query);
  const [showFilterBrowser, setShowFilterBrowser] = useState(false);
  const [showAllTags, setShowAllTags] = useState(false);
  const [showAllHighlights, setShowAllHighlights] = useState(false);
  const [showAllFavorites, setShowAllFavorites] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const resultsAnchorRef = useRef<HTMLDivElement>(null);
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

  // Extract popular micro-tags dynamically from loaded stations
  const genreBrowserTags = useMemo(() => {
    const base = [...RADIO_GENRES] as string[];
    const lowerSet = new Set(base.map((g) => g.toLowerCase()));
    const tagCounts = new Map<string, number>();

    stations.forEach((st) => {
      st.tags.forEach((rawTag) => {
        const clean = rawTag.trim().toLowerCase();
        if (!clean || clean.length < 2 || clean.length > 22 || lowerSet.has(clean)) return;
        tagCounts.set(clean, (tagCounts.get(clean) ?? 0) + 1);
      });
    });

    const dynamic = Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([tag]) => tag.replace(/\b\w/g, (ch) => ch.toUpperCase()));

    if (
      filters.tag &&
      filters.tag.toLowerCase() !== 'all' &&
      !lowerSet.has(filters.tag.toLowerCase()) &&
      !dynamic.some((t) => t.toLowerCase() === filters.tag.toLowerCase())
    ) {
      dynamic.unshift(filters.tag);
    }

    return [...base, ...dynamic];
  }, [stations, filters.tag]);

  const visibleTags = showAllTags ? genreBrowserTags : genreBrowserTags.slice(0, 10);

  // Respect server-side multi-strategy search results without discarding tag/country matches
  const locallyFilteredStations = useMemo(() => {
    const tag = filters.tag.trim().toLowerCase();
    return stations.filter((station) => {
      if (savedOnly && !favoriteIds.has(station.stationuuid)) return false;
      if (filters.minBitrate > 0 && station.bitrate < filters.minBitrate) return false;
      if (
        filters.codec !== 'ALL' &&
        !station.codec.toUpperCase().includes(filters.codec)
      ) {
        return false;
      }
      if (!isSearchActive && tag && tag !== 'all') {
        const hasTag =
          station.tags.some((t) => t.includes(tag)) ||
          station.name.toLowerCase().includes(tag);
        if (!hasTag) return false;
      }
      return true;
    });
  }, [stations, filters, savedOnly, favoriteIds, isSearchActive]);

  const ukFlagships = useMemo(
    () =>
      countryCode === 'GB' && !savedOnly && !isSearchActive
        ? locallyFilteredStations.filter((s) => s.isHighlightedUK)
        : [],
    [countryCode, locallyFilteredStations, savedOnly, isSearchActive]
  );

  const visibleUkFlagships = showAllHighlights
    ? ukFlagships
    : ukFlagships.slice(0, 6);

  const directoryStations = useMemo(
    () =>
      countryCode === 'GB' && !savedOnly && !isSearchActive
        ? locallyFilteredStations.filter((s) => !s.isHighlightedUK)
        : locallyFilteredStations,
    [countryCode, locallyFilteredStations, savedOnly, isSearchActive]
  );

  const activeFilterCount =
    (filters.tag !== 'All' ? 1 : 0) +
    (filters.minBitrate > 0 ? 1 : 0) +
    (filters.codec !== 'ALL' ? 1 : 0) +
    (filters.sortBy !== 'clickcount' ? 1 : 0) +
    (savedOnly ? 1 : 0);

  const hasAnyActiveFilter = activeFilterCount > 0 || draftQuery.trim().length > 0;

  const activePack = useMemo(
    () =>
      !isSearchActive && !savedOnly && filters.codec === 'ALL'
        ? CURATED_RADIO_PACKS.find(
            (pack) =>
              countryCode === pack.countryCode &&
              filters.tag.toLowerCase() === pack.tag.toLowerCase() &&
              filters.minBitrate === pack.minBitrate
          ) ?? null
        : null,
    [countryCode, filters.codec, filters.minBitrate, filters.tag, isSearchActive, savedOnly]
  );

  const resetAllFilters = () => {
    prePackStateRef.current = null;
    setDraftQuery('');
    setSavedOnly(false);
    onFiltersChange({
      query: '',
      tag: 'All',
      minBitrate: 0,
      codec: 'ALL',
      sortBy: 'clickcount',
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
    window.requestAnimationFrame(() => {
      resultsAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleClearActivePack = () => {
    const prev = prePackStateRef.current;
    prePackStateRef.current = null;
    setDraftQuery(prev?.filters.query ?? '');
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
    if (locallyFilteredStations.length === 0) return;
    let chosen = locallyFilteredStations[0];
    if (random && locallyFilteredStations.length > 1) {
      const candidates = locallyFilteredStations.filter(
        (s) => `radio-${s.stationuuid}` !== currentTrackId
      );
      const pool = candidates.length > 0 ? candidates : locallyFilteredStations;
      chosen = pool[Math.floor(Math.random() * pool.length)];
    }
    onPlayStation(stationToTrack(chosen, preferredStreamingQuality));
    if (activePack) {
      onShowToast?.(`Tuned into ${chosen.name} (${activePack.title})`);
    }
  };

  const renderStationCard = (station: RadioStation) => (
    <RadioStationCard
      key={station.stationuuid}
      station={station}
      isPlayingNow={`radio-${station.stationuuid}` === currentTrackId}
      isFav={favoriteIds.has(station.stationuuid)}
      preferredStreamingQuality={preferredStreamingQuality}
      onPlayStation={onPlayStation}
      onToggleFavorite={onToggleFavorite}
      onFilterByTag={(tag) => onFiltersChange({ ...filters, tag })}
    />
  );

  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6 pt-5 sm:pt-6 pb-10 sm:pb-12 space-y-8">
      {/* Header & Primary Discovery Controls */}
      <div className="tvos-glass flex flex-col gap-3.5 sm:gap-4 rounded-2xl sm:rounded-3xl p-4 sm:p-6">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-display text-xl sm:text-3xl font-bold tracking-[-0.02em] text-white text-balance">
              Live Radio · {getCountryName(countryCode)}
            </h1>
            <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] sm:text-xs font-semibold text-rose-300 whitespace-nowrap">
              <Radio className="h-3.5 w-3.5 text-rose-400" />
              <span>{locallyFilteredStations.length} LIVE</span>
              <span className="hidden sm:inline">HTTPS STREAMS</span>
            </span>
          </div>
          <p className="hidden sm:block max-w-3xl text-sm text-[#9CA3AF]">
            Search 40,000+ global stations by genre, audio codec, bitrate, or popularity with live BBC &amp; MusicBrainz metadata.
          </p>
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
              placeholder="Search any station, genre, country..."
              className="w-full rounded-full bg-black/45 border border-white/15 pl-10 pr-8 py-2 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
            />
            {draftQuery && (
              <button
                type="button"
                onClick={() => {
                  setDraftQuery('');
                  onFiltersChange({ ...filters, query: '' });
                }}
                aria-label="Clear station search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#9CA3AF] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </form>

          <div className="relative flex items-center sm:w-auto sm:max-w-[215px] shrink-0">
            <Globe className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#9CA3AF]" />
            <select
              aria-label="Select country or region"
              value={countryCode}
              onChange={(e) => onCountryChange(e.target.value)}
              className="w-full appearance-none rounded-full bg-black/45 border border-white/15 pl-10 pr-8 py-2 text-sm font-medium text-white focus:border-white/35 focus:outline-none cursor-pointer truncate"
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
              whileTap={{ scale: 0.94 }}
              onClick={() => setShowFilterBrowser((prev) => !prev)}
              aria-expanded={showFilterBrowser}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showFilterBrowser || activeFilterCount > 0
                  ? 'bg-white text-[#070709] border-white'
                  : 'bg-white/[0.08] border-white/15 text-white hover:bg-white/15'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={onSurpriseStation}
              disabled={isSurprising}
              title="Tune into a random live station"
              className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Shuffle className={`h-3.5 w-3.5 ${isSurprising ? 'animate-spin' : ''}`} />
              <span>Surprise</span>
              <span className="hidden xl:inline">Me</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={onRefreshStations}
              aria-label="Refresh stations"
              className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </motion.button>
          </div>
        </div>

        {/* Collapsible Faceted Filter Browser (Sort, Minimum Bitrate, Codec, Saved Only) */}
        {showFilterBrowser && (
          <div className="border-t border-white/10 pt-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
              {/* Sort Order */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#9CA3AF]">Sort Directory By</p>
                <div className="flex flex-wrap gap-1.5">
                  {SORT_OPTIONS.map((opt) => {
                    const active = filters.sortBy === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onFiltersChange({ ...filters, sortBy: opt.id })}
                        className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#070709]'
                            : 'bg-white/[0.05] border border-white/10 text-[#9CA3AF] hover:text-white'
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
                <p className="text-xs font-medium text-[#9CA3AF]">Minimum Audio Quality</p>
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
                        className={`rounded-full px-3 py-1.5 text-xs font-medium font-mono-tabular transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#070709]'
                            : 'bg-white/[0.05] border border-white/10 text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Codec + Saved Only */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#9CA3AF]">Stream Codec &amp; Scope</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {CODEC_OPTIONS.map((opt) => {
                    const active = filters.codec === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onFiltersChange({ ...filters, codec: opt.id })}
                        className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#070709]'
                            : 'bg-white/[0.05] border border-white/10 text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setSavedOnly((prev) => !prev)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      savedOnly
                        ? 'bg-rose-500/25 border border-rose-400/45 text-white'
                        : 'bg-white/[0.05] border border-white/10 text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    Saved Only
                  </button>
                </div>
              </div>
            </div>

            {hasAnyActiveFilter && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/10 px-3.5 py-1.5 text-xs font-medium text-[#D1D5DB] hover:bg-white/15 hover:text-white transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset All Filters</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dynamic Genre & Micro-Tag Filter Browser (single snap-scrolling rail on <640px phones) */}
      <div className="-mx-4 px-4 sm:mx-0 sm:px-0 flex flex-nowrap sm:flex-wrap items-center gap-2 overflow-x-auto sm:overflow-visible no-scrollbar snap-x">
        {visibleTags.map((genre) => {
          const active = filters.tag.toLowerCase() === genre.toLowerCase();
          return (
            <motion.button
              key={genre}
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => onFiltersChange({ ...filters, tag: genre })}
              className={`whitespace-nowrap shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition-colors border ${
                active
                  ? 'bg-white text-[#070709] border-white'
                  : 'bg-white/[0.04] text-white border-white/20 hover:bg-white/[0.12]'
              }`}
            >
              {genre}
            </motion.button>
          );
        })}

        {genreBrowserTags.length > 10 && (
          <button
            type="button"
            onClick={() => setShowAllTags((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-full bg-white/[0.04] border border-white/10 px-3.5 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap"
          >
            <span>{showAllTags ? 'Less Genres' : `More Genres (+${genreBrowserTags.length - 10})`}</span>
            {showAllTags ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>

      {/* Curated Editorial Radio Starter Packs */}
      {!isSearchActive && !savedOnly && (
        <section className="space-y-3" aria-label="Curated Radio Packs">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <h2 className="font-display text-base sm:text-lg font-semibold text-white">
                Curated Radio Packs
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                Tap a pack to filter the Radio Directory below by mood, bitrate, and region.
              </p>
            </div>
            <span className="hidden sm:inline text-xs font-mono-tabular text-[#9CA3AF]">
              {CURATED_RADIO_PACKS.length} collections
            </span>
          </div>

          <div className="-mx-4 px-4 flex flex-nowrap gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory sm:mx-0 sm:px-0 sm:grid sm:grid-cols-2 lg:grid-cols-3 sm:overflow-visible">
            {CURATED_RADIO_PACKS.map((pack: CuratedRadioPack) => {
              const isPackActive = activePack?.id === pack.id;
              return (
                <button
                  key={pack.id}
                  type="button"
                  aria-pressed={isPackActive}
                  onClick={() => handleSelectPack(pack)}
                  style={{
                    backgroundImage: `linear-gradient(135deg, ${pack.accentFrom}44 0%, ${pack.accentTo}88 100%)`,
                  }}
                  className={`group relative flex w-[272px] shrink-0 snap-start sm:w-auto flex-col justify-between gap-2.5 rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                    isPackActive
                      ? 'border-white/60 shadow-lg'
                      : 'border-white/12 hover:border-white/30'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-semibold text-white truncate">
                        {pack.title}
                      </span>
                      <span
                        className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                          isPackActive ? 'text-white font-semibold' : 'text-white/75'
                        }`}
                      >
                        {isPackActive ? 'Active' : 'Explore'}
                      </span>
                    </div>
                    <p className="text-xs text-[#E5E7EB]/85 line-clamp-1">{pack.subtitle}</p>
                  </div>
                  <p className="text-[11px] text-[#D1D5DB]/75 font-mono-tabular truncate">
                    {pack.metaLine}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Saved Favorite Stations */}
      {favoriteStations.length > 0 && (
        <section aria-label="Favorite Stations" className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
              Saved Stations
            </h2>
            <div className="flex items-center gap-3">
              <span className="font-mono-tabular text-xs text-[#9CA3AF]">
                {favoriteStations.length} saved
              </span>
              {favoriteStations.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllFavorites((prev) => !prev)}
                  className="text-xs font-medium text-white/80 hover:text-white transition-colors"
                >
                  {showAllFavorites ? 'Show less' : `Show all (${favoriteStations.length})`}
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
            {(showAllFavorites ? favoriteStations : favoriteStations.slice(0, 6)).map(
              (st) => renderStationCard(st)
            )}
          </div>
        </section>
      )}

      {/* Results Anchor for Curated Pack Scroll & Active Pack Summary */}
      <div ref={resultsAnchorRef} className="scroll-mt-20 sm:scroll-mt-24 space-y-8">
        {activePack && (
          <div
            role="region"
            aria-label={`Active Curated Pack: ${activePack.title}`}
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
                    : `${locallyFilteredStations.length} ${
                        locallyFilteredStations.length === 1 ? 'station' : 'stations'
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
                disabled={isSearchSettling || locallyFilteredStations.length === 0}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Play Top Station</span>
              </button>
              <button
                type="button"
                onClick={() => handlePlayPackStation(true)}
                disabled={isSearchSettling || locallyFilteredStations.length === 0}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/10 border border-white/20 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Shuffle</span>
              </button>
              <button
                type="button"
                onClick={handleClearActivePack}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-black/30 border border-white/15 px-3.5 py-2 text-xs font-medium text-white/85 hover:bg-black/45 hover:text-white transition-colors whitespace-nowrap"
              >
                <X className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            </div>
          </div>
        )}

      {/* UK Highlighted Stations when in GB */}
      {countryCode === 'GB' && ukFlagships.length > 0 && (
        <section aria-label="UK Flagship Broadcasts" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
                United Kingdom Highlights
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                BBC live track polling enabled for BBC Radio 6 Music, Radio 1, Radio 2 &amp; 1Xtra
              </p>
            </div>
            {ukFlagships.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllHighlights((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] border border-white/10 px-3.5 py-1.5 text-xs font-medium text-white/85 hover:bg-white/15 transition-colors whitespace-nowrap"
              >
                <span>
                  {showAllHighlights
                    ? 'Show Fewer'
                    : `Show All (${ukFlagships.length})`}
                </span>
                {showAllHighlights ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
            {visibleUkFlagships.map((st) => renderStationCard(st))}
          </div>
        </section>
      )}

      {/* Full Country / Global Radio Directory with Show More Pagination */}
      <section aria-label="Radio Directory" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
              {draftQuery.trim()
                ? `Search Results for "${draftQuery.trim()}"`
                : countryCode === 'GB' && !savedOnly
                  ? 'More UK Stations'
                  : countryCode === 'ALL'
                    ? 'Worldwide Radio Directory'
                    : `${getCountryName(countryCode)} Stations`}
            </h2>
            {draftQuery.trim() && (
              <p className="mt-0.5 text-xs text-[#9CA3AF]">
                Matched across global &amp; regional station names, genre tags, and countries
              </p>
            )}
          </div>
          <span className="font-mono-tabular text-xs text-[#9CA3AF]">
            {isSearchSettling
              ? 'Searching...'
              : `Showing ${directoryStations.length} ${
                  directoryStations.length === 1 ? 'station' : 'stations'
                }`}
          </span>
        </div>

        {isSearchSettling ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="tvos-glass h-20 sm:h-24 rounded-2xl sm:rounded-3xl animate-pulse bg-white/[0.04]"
              />
            ))}
          </div>
        ) : directoryStations.length === 0 ? (
          <div className="tvos-glass rounded-3xl p-10 text-center space-y-4">
            <p className="font-display text-lg font-semibold text-white">
              No Stations Match Current Filters
            </p>
            <p className="text-sm text-[#9CA3AF]">
              Try lowering the minimum bitrate, switching to Worldwide, or clearing your search query.
            </p>
            {hasAnyActiveFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Filters</span>
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
              {directoryStations.map((st) => renderStationCard(st))}
            </div>

            {hasMore && !savedOnly && (
              <div className="flex justify-center pt-4">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={onLoadMoreStations}
                  disabled={isLoadingMore}
                  className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-6 py-2.5 text-sm font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  {isLoadingMore ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      <span>Loading more stations...</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-4 w-4" />
                      <span>Show More Stations</span>
                    </>
                  )}
                </motion.button>
              </div>
            )}
          </>
        )}
      </section>
      </div>
    </div>
  );
});
