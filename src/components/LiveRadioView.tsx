import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Globe, Heart, Play, Plus, Radio, RefreshCw, Search } from 'lucide-react';
import {
  COUNTRY_OPTIONS,
  getCountryName,
  RADIO_GENRES,
  type RadioGenre,
} from '../services/localeService';
import { getStationFallbackCover, stationToTrack } from '../services/radioBrowserService';
import type { RadioStation, StreamingQualityTier, Track } from '../types/media';

interface LiveRadioViewProps {
  countryCode: string;
  stations: RadioStation[];
  favoriteStations: RadioStation[];
  isLoading: boolean;
  currentTrackId: string;
  preferredStreamingQuality: StreamingQualityTier;
  onCountryChange: (code: string) => void;
  onRefreshStations: () => void;
  onPlayStation: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onToggleFavorite: (station: RadioStation) => void;
}

export function LiveRadioView({
  countryCode,
  stations,
  favoriteStations,
  isLoading,
  currentTrackId,
  preferredStreamingQuality,
  onCountryChange,
  onRefreshStations,
  onPlayStation,
  onAddToQueue,
  onToggleFavorite,
}: LiveRadioViewProps) {
  const [selectedGenre, setSelectedGenre] = useState<RadioGenre>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const favoriteIds = useMemo(
    () => new Set(favoriteStations.map((s) => s.stationuuid)),
    [favoriteStations]
  );

  const filteredStations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stations.filter((station) => {
      const matchesGenre =
        selectedGenre === 'All' ||
        station.tags.some((tag) => tag.includes(selectedGenre.toLowerCase())) ||
        station.name.toLowerCase().includes(selectedGenre.toLowerCase());

      const matchesQuery =
        !q ||
        station.name.toLowerCase().includes(q) ||
        station.tags.some((t) => t.includes(q));

      return matchesGenre && matchesQuery;
    });
  }, [stations, selectedGenre, searchQuery]);

  const ukFlagships = useMemo(
    () => filteredStations.filter((s) => s.isHighlightedUK),
    [filteredStations]
  );
  const directoryStations = useMemo(
    () =>
      countryCode === 'GB'
        ? filteredStations.filter((s) => !s.isHighlightedUK)
        : filteredStations,
    [countryCode, filteredStations]
  );

  const renderStationCard = (station: RadioStation, index: number) => {
    const track = stationToTrack(station, preferredStreamingQuality);
    const isPlayingNow = track.id === currentTrackId;
    const isFav = favoriteIds.has(station.stationuuid);

    return (
      <motion.div
        key={station.stationuuid}
        whileHover={{ scale: 1.03 }}
        whileTap={{ scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 320, damping: 24 }}
        className={`tvos-glass group relative flex items-center gap-4 overflow-hidden rounded-3xl p-4 transition-colors ${
          isPlayingNow ? 'border-rose-400/40 bg-white/[0.09]' : 'hover:border-white/25'
        }`}
        style={{
          boxShadow: isPlayingNow
            ? '0 22px 48px -14px rgba(225, 29, 72, 0.45)'
            : undefined,
        }}
      >
        {/* Subtle diagonal glass sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/[0.08] via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300"
        />

        <button
          type="button"
          onClick={() => onPlayStation(track)}
          className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <img
            src={station.favicon || getStationFallbackCover(index)}
            alt={station.name}
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.src = getStationFallbackCover(index);
            }}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity">
            <Play className="h-5 w-5 fill-white text-white translate-x-[1px]" />
          </div>
        </button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onPlayStation(track)}
            className="block w-full text-left focus-visible:outline-none"
          >
            <p className="font-display text-base font-bold text-white truncate">
              {station.name}
            </p>
            <p className="mt-0.5 text-xs text-[#9CA3AF] truncate capitalize">
              {station.tags.slice(0, 3).join(' · ') || station.country}
            </p>
          </button>
          <div className="mt-2 flex items-center gap-2 font-mono-tabular text-[11px] text-white/70">
            <span>{station.countrycode}</span>
            <span aria-hidden="true">·</span>
            <span>{station.codec || 'STREAM'}</span>
            {station.bitrate > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{station.bitrate} kbps</span>
              </>
            )}
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-1.5 shrink-0">
          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            onClick={() => onToggleFavorite(station)}
            aria-label={isFav ? `Remove ${station.name} from favorites` : `Save ${station.name}`}
            className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
              isFav
                ? 'bg-rose-500/20 border-rose-400/35 text-rose-300'
                : 'bg-white/[0.06] border-white/10 text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Heart className={`h-4 w-4 ${isFav ? 'fill-rose-400 text-rose-400' : ''}`} />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            onClick={() => onAddToQueue(track)}
            aria-label={`Add ${station.name} to queue`}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-[#9CA3AF] hover:bg-white/15 hover:text-white transition-colors"
          >
            <Plus className="h-4 w-4" />
          </motion.button>
        </div>
      </motion.div>
    );
  };

  return (
    <div className="mx-auto max-w-[1320px] px-6 pt-6 pb-36 space-y-10">
      {/* Header & Country Selector */}
      <div className="tvos-glass flex flex-col lg:flex-row lg:items-center justify-between gap-6 rounded-3xl p-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
              Live Radio · {getCountryName(countryCode)}
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 border border-rose-400/30 px-3 py-1 font-mono-tabular text-xs font-semibold text-rose-200">
              <Radio className="h-3.5 w-3.5 text-rose-400" />
              <span>{stations.length} LIVE HTTPS STREAMS</span>
            </span>
          </div>
          <p className="text-sm text-[#9CA3AF]">
            Locale-aware global radio powered by Radio Browser, BBC Live Segment Polling, MusicBrainz, and LRCLIB.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search stations..."
              className="w-48 sm:w-56 rounded-full bg-black/40 border border-white/15 pl-10 pr-4 py-2 text-sm text-white placeholder-[#9CA3AF]/70 focus:border-white/35 focus:outline-none"
            />
          </div>

          <div className="relative flex items-center">
            <Globe className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#9CA3AF]" />
            <select
              aria-label="Select country or region"
              value={countryCode}
              onChange={(e) => onCountryChange(e.target.value)}
              className="appearance-none rounded-full bg-black/45 border border-white/15 pl-10 pr-8 py-2 text-sm font-medium text-white focus:border-white/35 focus:outline-none cursor-pointer"
            >
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c.code} value={c.code} className="bg-[#0b0c10] text-white">
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={onRefreshStations}
            className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </motion.button>
        </div>
      </div>

      {/* Genre Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {RADIO_GENRES.map((genre) => {
          const active = selectedGenre === genre;
          return (
            <motion.button
              key={genre}
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => setSelectedGenre(genre)}
              className={`whitespace-nowrap shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition-colors border ${
                active
                  ? 'bg-white text-[#070709] border-white'
                  : 'bg-white/[0.04] text-[#9CA3AF] border-white/10 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              {genre}
            </motion.button>
          );
        })}
      </div>

      {/* Saved Favorite Stations */}
      {favoriteStations.length > 0 && (
        <section aria-label="Favorite Stations" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
              Saved Stations
            </h2>
            <span className="font-mono-tabular text-xs text-[#9CA3AF]">
              {favoriteStations.length} saved
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {favoriteStations.map((st, idx) => renderStationCard(st, idx))}
          </div>
        </section>
      )}

      {/* UK Highlighted Stations when in GB */}
      {countryCode === 'GB' && ukFlagships.length > 0 && (
        <section aria-label="UK Flagship Broadcasts" className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
                United Kingdom Highlights
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                BBC live track polling enabled for BBC Radio 6 Music, Radio 1, Radio 2 &amp; 1Xtra
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {ukFlagships.map((st, idx) => renderStationCard(st, idx))}
          </div>
        </section>
      )}

      {/* Full Country Radio Directory */}
      <section aria-label="Regional Directory" className="space-y-4">
        <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
          {countryCode === 'GB' ? 'More UK Stations' : `${getCountryName(countryCode)} Stations`}
        </h2>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="tvos-glass h-24 rounded-3xl animate-pulse bg-white/[0.04]"
              />
            ))}
          </div>
        ) : directoryStations.length === 0 ? (
          <div className="tvos-glass rounded-3xl p-10 text-center space-y-2">
            <p className="font-display text-lg font-semibold text-white">
              No Stations Match Current Filter
            </p>
            <p className="text-sm text-[#9CA3AF]">
              Switch genre to All or clear the station search query.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {directoryStations.map((st, idx) => renderStationCard(st, idx))}
          </div>
        )}
      </section>
    </div>
  );
}
