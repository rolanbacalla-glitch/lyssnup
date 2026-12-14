import { memo, useMemo } from 'react';
import {
  AudioWaveform,
  ChevronRight,
  Clock,
  Disc3,
  Heart,
  Library,
  Pause,
  Play,
  Podcast,
  Radio,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { IDLE_EMPTY_TRACK_ID } from '../data/demoLibrary';
import {
  type FavoriteTrackEntry,
  getFavoritePlayability,
  getFavoriteSourceLabel,
  getFavoriteTrackKey,
  relinkFavoriteTrack,
} from '../services/favoritesService';
import { getCountryName } from '../services/localeService';
import { getStationFallbackCover, stationToTrack } from '../services/radioBrowserService';
import { loadSpokenResumeMap } from '../services/spokenWordService';
import type {
  ColorPalette,
  RadioStation,
  RecentPlaybackItem,
  StreamingQualityTier,
  Track,
  UPnPServer,
} from '../types/media';
import { resolveTrackCollection } from '../utils/playbackCollection';
import { generateStationBrandArtwork } from '../utils/stationArtwork';
import {
  buildContinueListeningItems,
  buildRecentlyAddedAlbums,
  findMixResumeProgress,
  formatLongDuration,
  formatRelativeTime,
} from './home/homeData';
import { useHomeShelves } from './home/useHomeShelves';
import { InstallAppBadge } from './InstallAppBadge';
import { StreamingBrandLogo } from './StreamingBrandLogo';

export interface MobileHomeViewProps {
  currentTrack: Track;
  isPlaying: boolean;
  palette?: ColorPalette;
  recentItems: RecentPlaybackItem[];
  favoriteStations: RadioStation[];
  favoriteTracks?: FavoriteTrackEntry[];
  catalogTracks?: Track[];
  upnpServers?: UPnPServer[];
  pinnedTrackIds?: Set<string>;
  spotifyConnected?: boolean;
  absConnected?: boolean;
  localStations: RadioStation[];
  countryCode: string;
  preferredStreamingQuality: StreamingQualityTier;
  onTogglePlay: () => void;
  onOpenNowPlaying: () => void;
  onOpenSettings?: () => void;
  onOpenInstallGuide?: () => void;
  onOpenSourcesSettings?: () => void;
  onOpenSearch?: () => void;
  onOpenMixes?: () => void;
  onOpenSpotify?: () => void;
  onResumeRecentItem: (item: RecentPlaybackItem) => void;
  onRemoveRecentItem: (collectionKey: string) => void;
  onPlayStation: (track: Track) => void;
  onPlayTrack?: (track: Track) => void;
  onPlayAlbum?: (tracks: Track[], startIndex?: number) => void;
  onPlayFavoriteEntry?: (entry: FavoriteTrackEntry) => void;
  onToggleFavoriteStation: (station: RadioStation) => void;
  onNavigateToFavourites?: () => void;
  onNavigateTab: (tab: 'live-radio' | 'podcasts' | 'library' | 'streaming') => void;
}

export const MobileHomeView = memo(function MobileHomeView({
  currentTrack,
  isPlaying,
  palette,
  recentItems,
  favoriteStations,
  favoriteTracks = [],
  catalogTracks = [],
  upnpServers = [],
  pinnedTrackIds = new Set<string>(),
  spotifyConnected = false,
  absConnected = false,
  localStations,
  countryCode,
  preferredStreamingQuality,
  onTogglePlay,
  onOpenNowPlaying,
  onOpenSettings,
  onOpenInstallGuide,
  onOpenSourcesSettings,
  onOpenSearch,
  onOpenMixes,
  onOpenSpotify,
  onResumeRecentItem,
  onRemoveRecentItem,
  onPlayStation,
  onPlayTrack,
  onPlayAlbum,
  onPlayFavoriteEntry,
  onToggleFavoriteStation,
  onNavigateToFavourites,
  onNavigateTab,
}: MobileHomeViewProps) {
  const playTrack = onPlayTrack ?? onPlayStation;
  const openSources = onOpenSourcesSettings ?? onOpenSettings;

  const hasActiveTrack = currentTrack.id !== IDLE_EMPTY_TRACK_ID;
  const isRadio = Boolean(currentTrack.isLiveRadio || currentTrack.source === 'radio');
  const activeAccent = palette?.primary || currentTrack.palette?.primary || '#6366f1';

  const activeTitle = isRadio
    ? currentTrack.liveTrackTitle ||
      currentTrack.liveShowName ||
      currentTrack.radioStation?.name ||
      currentTrack.title
    : currentTrack.title;

  const activeSubtitle = isRadio
    ? currentTrack.liveTrackArtist || currentTrack.radioStation?.name || currentTrack.artist
    : currentTrack.artist;

  const currentCollection = useMemo(
    () => (hasActiveTrack ? resolveTrackCollection(currentTrack) : null),
    [currentTrack, hasActiveTrack]
  );

  const spokenResumeMap = useMemo(() => loadSpokenResumeMap(), [recentItems]);

  const continueItems = useMemo(
    () => buildContinueListeningItems(recentItems, spokenResumeMap, catalogTracks, 12),
    [catalogTracks, recentItems, spokenResumeMap]
  );

  const recentlyAddedAlbums = useMemo(
    () => buildRecentlyAddedAlbums(catalogTracks, upnpServers, 10),
    [catalogTracks, upnpServers]
  );

  const { subscribedShows, newEpisodes, isLoadingEpisodes, mixShelfItems, isLoadingMixes } =
    useHomeShelves();

  const favoriteIds = useMemo(
    () => new Set(favoriteStations.map((s) => s.stationuuid)),
    [favoriteStations]
  );

  const quickStations = useMemo(() => {
    const combined: RadioStation[] = [];
    const seen = new Set<string>();
    for (const st of localStations) {
      if (seen.has(st.stationuuid)) continue;
      seen.add(st.stationuuid);
      combined.push(st);
      if (combined.length >= 10) break;
    }
    return combined;
  }, [localStations]);

  return (
    <div className="sm:hidden px-4 pt-3 pb-6 space-y-7">
      {/* Top Bar: Home title + Install badge + Settings cog (>= 44x44pt) */}
      <header className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-[-0.03em] text-white">
          Home
        </h1>
        <div className="flex items-center gap-2">
          <InstallAppBadge
            variant="mobile-pill"
            onOpenInstallGuide={onOpenInstallGuide}
          />
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open settings"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-white active:scale-95 transition-transform"
            >
              <Settings className="h-5 w-5" />
            </button>
          )}
        </div>
      </header>

      {/* Compact Active Listening Hero Card */}
      {hasActiveTrack && (
        <section aria-label="Currently Playing">
          <div
            className="verlune-mobile-home-hero relative overflow-hidden rounded-3xl border border-white/15 bg-white/[0.06] p-4 shadow-[0_18px_42px_-16px_rgba(0,0,0,0.7)]"
            style={{
              backgroundImage: `radial-gradient(120% 110% at 0% 0%, ${activeAccent}30 0%, transparent 62%)`,
            }}
          >
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={onOpenNowPlaying}
                aria-label={`Open full player for ${activeTitle}`}
                className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/30 shadow-lg active:scale-95 transition-transform"
              >
                {currentTrack.coverUrl ? (
                  <img
                    src={currentTrack.coverUrl}
                    alt={activeTitle}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      if (!isRadio || e.currentTarget.dataset.fallbackApplied) return;
                      e.currentTarget.dataset.fallbackApplied = '1';
                      e.currentTarget.src = generateStationBrandArtwork(
                        currentTrack.radioStation?.name || currentTrack.title,
                        currentTrack.radioStation?.countrycode || currentTrack.countryCode,
                        currentTrack.radioStation?.tags
                      );
                    }}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-white/[0.06]">
                    <Disc3 className="h-7 w-7 text-white/50" />
                  </div>
                )}
                {isPlaying && (
                  <span
                    aria-hidden="true"
                    className="verlune-cover-overlay absolute bottom-1.5 right-1.5 flex h-4 items-end gap-[2px] rounded-md border border-white/20 bg-black/75 px-1 py-0.5 backdrop-blur-sm"
                  >
                    <span className="verlune-eq-bar w-[2px] rounded-full bg-white" style={{ animationDelay: '0ms' }} />
                    <span className="verlune-eq-bar w-[2px] rounded-full bg-white" style={{ animationDelay: '160ms' }} />
                    <span className="verlune-eq-bar w-[2px] rounded-full bg-white" style={{ animationDelay: '320ms' }} />
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={onOpenNowPlaying}
                className="min-w-0 flex-1 text-left focus-visible:outline-none"
              >
                <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular font-semibold tracking-wider uppercase text-white/75">
                  {isRadio && (
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${isPlaying ? 'bg-rose-500' : 'bg-white/40'}`}
                    />
                  )}
                  <span>
                    {isRadio
                      ? isPlaying
                        ? 'On Air'
                        : 'Radio Ready'
                      : isPlaying
                        ? 'Now Playing'
                        : 'Paused'}
                  </span>
                  {currentTrack.format && (
                    <>
                      <span aria-hidden="true" className="text-white/35">·</span>
                      <span className="text-[#9CA3AF]">{currentTrack.format}</span>
                    </>
                  )}
                </div>
                <p className="mt-0.5 font-display text-base font-bold text-white truncate">
                  {activeTitle}
                </p>
                <p className="text-xs text-[#D1D5DB] truncate">{activeSubtitle}</p>
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause playback' : 'Play'}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg active:scale-95 transition-transform"
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 translate-x-[1px] fill-current" />
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenNowPlaying}
              className="mt-3 flex min-h-[44px] w-full items-center justify-between border-t border-white/10 pt-2.5 text-xs font-medium text-white/80 active:opacity-75"
            >
              <span className="inline-flex items-center gap-1.5">
                <Disc3 className="h-3.5 w-3.5" />
                <span>Open Vinyl Deck, Lyrics &amp; Controls</span>
              </span>
              <ChevronRight className="h-4 w-4 text-white/60" />
            </button>
          </div>
        </section>
      )}

      {/* Continue Listening — Mixed Albums, Radio, Podcasts & Audiobooks */}
      <section aria-label="Continue listening" className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-white">
            Continue listening
          </h2>
          {continueItems.length > 0 && (
            <span className="font-mono-tabular text-[11px] text-[#9CA3AF]">
              {continueItems.length} {continueItems.length === 1 ? 'item' : 'items'}
            </span>
          )}
        </div>

        {continueItems.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-2.5 text-xs leading-relaxed text-[#9CA3AF]">
            <p>
              Your last album, radio station, half-finished podcast episode, and current audiobook appear here for one-tap resume.
            </p>
            {openSources && (
              <button
                type="button"
                onClick={openSources}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Connect sources in Settings</span>
              </button>
            )}
          </div>
        ) : (
          <div className="-mx-4 flex gap-3.5 overflow-x-auto px-4 pb-1 no-scrollbar snap-x snap-mandatory">
            {continueItems.map((entry) => {
              const isCurrent = Boolean(
                (currentCollection && entry.collection && currentCollection.key === entry.collection.key) ||
                  (hasActiveTrack && currentTrack.id === entry.track.id)
              );
              const isSpinningNow = isCurrent && isPlaying;

              return (
                <div
                  key={entry.key}
                  className="snap-start shrink-0 w-[148px] flex flex-col"
                >
                  {/* Sleeve + Peeking Vinyl Disc when active */}
                  <div className={`relative mb-2 ${isCurrent ? 'pr-4' : ''}`}>
                    {isCurrent && (
                      <div
                        aria-hidden="true"
                        className={`pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 h-[116px] w-[116px] rounded-full border border-white/15 bg-[#09090c] shadow-lg ${
                          isSpinningNow ? 'animate-[spin_6s_linear_infinite]' : ''
                        }`}
                        style={{
                          backgroundImage:
                            'repeating-radial-gradient(circle at 50% 50%, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, transparent 1px, transparent 3.5px)',
                        }}
                      >
                        <div className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20 bg-white/10" />
                        <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/70" />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        entry.recentItem
                          ? onResumeRecentItem(entry.recentItem)
                          : playTrack(entry.track)
                      }
                      aria-label={`Resume ${entry.title}`}
                      className="relative z-10 block aspect-square w-[132px] overflow-hidden rounded-2xl border border-white/15 bg-white/[0.05] shadow-[0_12px_28px_-10px_rgba(0,0,0,0.75)] active:scale-[0.97] transition-transform"
                    >
                      {entry.coverUrl ? (
                        <img
                          src={entry.coverUrl}
                          alt={entry.title}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            if (!entry.isLive || e.currentTarget.dataset.fallbackApplied) return;
                            e.currentTarget.dataset.fallbackApplied = '1';
                            e.currentTarget.src = generateStationBrandArtwork(
                              entry.track.radioStation?.name || entry.title,
                              entry.track.radioStation?.countrycode || entry.track.countryCode,
                              entry.track.radioStation?.tags
                            );
                          }}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center">
                          <Disc3 className="h-8 w-8 text-white/40" />
                        </div>
                      )}

                      {/* Progress bar for podcasts / books / mixes */}
                      {entry.progressPercent > 0 && !entry.isLive && (
                        <div className="absolute inset-x-0 bottom-0 h-1.5 bg-black/65">
                          <div
                            className="h-full bg-white"
                            style={{ width: `${entry.progressPercent}%` }}
                          />
                        </div>
                      )}
                    </button>

                    {entry.recentItem && (
                      <button
                        type="button"
                        onClick={() => onRemoveRecentItem(entry.key)}
                        aria-label={`Remove ${entry.title}`}
                        className="verlune-cover-overlay absolute top-1 z-20 flex h-11 w-11 items-center justify-center rounded-full text-white active:scale-90"
                        style={{ right: isCurrent ? '0.85rem' : '-0.125rem' }}
                      >
                        <span className="flex h-7 w-7 items-center justify-center rounded-full border border-white/25 bg-black/75 shadow-md backdrop-blur-sm">
                          <X className="h-3.5 w-3.5" />
                        </span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      entry.recentItem
                        ? onResumeRecentItem(entry.recentItem)
                        : playTrack(entry.track)
                    }
                    className="min-w-0 text-left focus-visible:outline-none"
                  >
                    <p className="font-display text-[13px] font-semibold text-white truncate">
                      {entry.title}
                    </p>
                    <p className="text-[11px] text-[#9CA3AF] truncate">{entry.subtitle}</p>
                    <p className="mt-0.5 font-mono-tabular text-[10px] text-[#9CA3AF]/85 truncate">
                      {entry.kindLabel} ·{' '}
                      {entry.timeLeftLabel || formatRelativeTime(entry.playedAt)}
                    </p>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recently Added Albums Shelf */}
      <section aria-label="Recently added" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-white">
            Recently added
          </h2>
          <button
            type="button"
            onClick={() => (onOpenMixes ? onOpenMixes() : onNavigateTab('library'))}
            className="inline-flex min-h-[44px] items-center gap-0.5 text-xs font-medium text-[#9CA3AF] hover:text-white"
          >
            <span>Collection</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {recentlyAddedAlbums.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-2.5 text-xs text-[#9CA3AF]">
            <p>Add local folders or connect a network server in Settings → Sources.</p>
            {openSources && (
              <button
                type="button"
                onClick={openSources}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Settings → Sources</span>
              </button>
            )}
          </div>
        ) : (
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 no-scrollbar snap-x snap-mandatory">
            {recentlyAddedAlbums.slice(0, 8).map((album) => (
              <button
                key={album.key}
                type="button"
                onClick={() =>
                  onPlayAlbum ? onPlayAlbum(album.tracks, 0) : playTrack(album.tracks[0])
                }
                className="snap-start shrink-0 w-[138px] rounded-2xl border border-white/10 bg-white/[0.04] p-2.5 text-left active:scale-[0.97] transition-transform"
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-black/30">
                  {album.coverUrl ? (
                    <img
                      src={album.coverUrl}
                      alt={album.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-white/[0.05]">
                      <Disc3 className="h-7 w-7 text-white/45" />
                    </div>
                  )}
                  {album.qualityBadge && (
                    <span className="absolute bottom-1.5 left-1.5 rounded-md border border-white/15 bg-black/75 px-1.5 py-0.5 font-mono-tabular text-[9px] font-semibold text-white">
                      {album.qualityBadge}
                    </span>
                  )}
                </div>
                <p className="mt-2 font-display text-xs font-semibold text-white truncate">
                  {album.title}
                </p>
                <p className="text-[11px] text-[#9CA3AF] truncate">{album.artist}</p>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* New Episodes Shelf */}
      <section aria-label="New episodes" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-white">
            New episodes
          </h2>
          <button
            type="button"
            onClick={() => onNavigateTab('podcasts')}
            className="inline-flex min-h-[44px] items-center gap-0.5 text-xs font-medium text-[#9CA3AF] hover:text-white"
          >
            <span>Spoken word</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {isLoadingEpisodes ? (
          <div className="h-20 animate-pulse rounded-2xl border border-white/10 bg-white/[0.04]" />
        ) : newEpisodes.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-2.5 text-xs text-[#9CA3AF]">
            <p>
              {subscribedShows.length === 0
                ? 'Follow shows in Spoken word to see new episodes here.'
                : 'No new episodes available right now.'}
            </p>
            <button
              type="button"
              onClick={() => onNavigateTab('podcasts')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white"
            >
              <Podcast className="h-3.5 w-3.5" />
              <span>Browse podcasts</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07] overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]">
            {newEpisodes.slice(0, 4).map((ep) => (
              <div key={ep.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/30">
                  {ep.coverUrl ? (
                    <img
                      src={ep.coverUrl}
                      alt={ep.showTitle}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <Podcast className="h-5 w-5 text-white/45" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-violet-200 truncate">{ep.showTitle}</p>
                  <p className="font-display text-sm font-semibold text-white truncate">{ep.title}</p>
                  <p className="font-mono-tabular text-[10px] text-[#9CA3AF]">
                    {formatLongDuration(ep.durationSeconds) || 'Episode'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => playTrack(ep.track)}
                  aria-label={`Play ${ep.title}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] active:scale-95 transition-transform"
                >
                  <Play className="h-4 w-4 translate-x-[1px] fill-current" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Shows & Mixes Shelf (Mixcloud & SoundCloud) */}
      <section aria-label="Shows and mixes" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-white">
            Shows &amp; Mixes
          </h2>
          <button
            type="button"
            onClick={() => (onOpenMixes ? onOpenMixes() : onNavigateTab('library'))}
            className="inline-flex min-h-[44px] items-center gap-0.5 text-xs font-medium text-[#9CA3AF] hover:text-white"
          >
            <span>See all</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {isLoadingMixes ? (
          <div className="h-24 animate-pulse rounded-2xl border border-white/10 bg-white/[0.04]" />
        ) : mixShelfItems.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-2.5 text-xs text-[#9CA3AF]">
            <p>Connect Mixcloud or SoundCloud in Settings → Sources to browse shows and DJ sets.</p>
            {openSources && (
              <button
                type="button"
                onClick={openSources}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Settings → Sources</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {mixShelfItems.slice(0, 4).map((mix) => {
              const resume = findMixResumeProgress(
                mix.id,
                mix.urlOrKey,
                mix.durationSeconds,
                recentItems
              );
              const durationLabel = formatLongDuration(mix.durationSeconds);
              return (
                <div
                  key={`${mix.provider}:${mix.id}`}
                  className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3"
                >
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/30">
                    {mix.coverUrl ? (
                      <img
                        src={mix.coverUrl}
                        alt={mix.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <AudioWaveform className="h-5 w-5 text-white/45" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] text-[#D1D5DB] truncate">{mix.creator}</p>
                    <p className="font-display text-sm font-semibold text-white truncate">
                      {mix.title}
                    </p>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#9CA3AF]">
                      <span>{mix.provider === 'mixcloud' ? 'Mixcloud' : 'SoundCloud'}</span>
                      {durationLabel && (
                        <span className="inline-flex items-center gap-0.5 font-mono-tabular">
                          · <Clock className="h-3 w-3" />
                          {durationLabel}
                        </span>
                      )}
                      {resume && (
                        <span className="font-mono-tabular text-white/80">
                          · {resume.remainingLabel}
                        </span>
                      )}
                    </div>
                    {resume && (
                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-white"
                          style={{ width: `${resume.percent}%` }}
                        />
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => playTrack(mix.track)}
                    aria-label={`Play ${mix.title}`}
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] shadow active:scale-95 transition-transform"
                  >
                    <Play className="h-5 w-5 translate-x-[1px] fill-current" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Saved Favourites & Radio Stations Strip */}
      {(favoriteStations.length > 0 || favoriteTracks.length > 0) && (
        <section aria-label="Saved favourites" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-white">
              {favoriteTracks.length > 0 ? 'Saved Favourites' : 'Saved Stations'}
            </h2>
            <button
              type="button"
              onClick={() =>
                favoriteTracks.length > 0 && onNavigateToFavourites
                  ? onNavigateToFavourites()
                  : onNavigateTab('live-radio')
              }
              className="inline-flex min-h-[44px] items-center text-xs font-medium text-[#9CA3AF] hover:text-white"
            >
              See all
            </button>
          </div>

          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 no-scrollbar snap-x snap-mandatory">
            {favoriteTracks.slice(0, 8).map((entry) => {
              const resolved = relinkFavoriteTrack(entry, catalogTracks, upnpServers);
              const playability = getFavoritePlayability(resolved, pinnedTrackIds, {
                spotifyConnected,
                absConnected,
              });
              const isPlayingNow =
                hasActiveTrack && getFavoriteTrackKey(currentTrack) === entry.key;
              const sourceLabel = getFavoriteSourceLabel(resolved);
              return (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() =>
                    onPlayFavoriteEntry ? onPlayFavoriteEntry(entry) : playTrack(resolved)
                  }
                  className={`snap-start shrink-0 w-[132px] rounded-2xl border p-2.5 text-left transition-colors active:scale-[0.97] ${
                    isPlayingNow
                      ? 'border-rose-400/50 bg-white/[0.11]'
                      : 'border-white/10 bg-white/[0.04]'
                  }`}
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-black/30">
                    {resolved.coverUrl ? (
                      <img
                        src={resolved.coverUrl}
                        alt={resolved.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-white/[0.05]">
                        <Disc3 className="h-7 w-7 text-white/45" />
                      </div>
                    )}
                  </div>
                  <p className="mt-2 font-display text-xs font-semibold text-white truncate">
                    {resolved.title}
                  </p>
                  <p className="text-[11px] text-[#9CA3AF] truncate">
                    {playability === 'needs-folder-reconnect'
                      ? `Reconnect · ${sourceLabel}`
                      : playability === 'needs-spotify-auth'
                        ? 'Connect Spotify'
                        : playability === 'needs-abs-auth'
                          ? 'Reconnect ABS'
                          : `${resolved.artist} · ${sourceLabel}`}
                  </p>
                </button>
              );
            })}

            {favoriteStations.slice(0, 8).map((st) => {
              const isPlayingNow = `radio-${st.stationuuid}` === currentTrack.id;
              return (
                <button
                  key={st.stationuuid}
                  type="button"
                  onClick={() => onPlayStation(stationToTrack(st, preferredStreamingQuality))}
                  className={`snap-start shrink-0 w-[132px] rounded-2xl border p-2.5 text-left transition-colors active:scale-[0.97] ${
                    isPlayingNow
                      ? 'border-rose-400/50 bg-white/[0.11]'
                      : 'border-white/10 bg-white/[0.04]'
                  }`}
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-black/30">
                    <img
                      src={st.favicon || getStationFallbackCover(st)}
                      alt={st.name}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        if (e.currentTarget.dataset.fallbackApplied) return;
                        e.currentTarget.dataset.fallbackApplied = '1';
                        e.currentTarget.src = getStationFallbackCover(st);
                      }}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <p className="mt-2 font-display text-xs font-semibold text-white truncate">
                    {st.name}
                  </p>
                  <p className="text-[11px] text-[#9CA3AF] truncate capitalize">
                    {st.tags[0] || st.country || 'Live Radio'}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Top Country Popularity Radio Quick List */}
      {quickStations.length > 0 && (
        <section aria-label="Popular radio near you" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-white truncate">
                Top Radio · {getCountryName(countryCode)}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('live-radio')}
              className="inline-flex min-h-[44px] items-center gap-0.5 text-xs font-medium text-[#9CA3AF] hover:text-white shrink-0"
            >
              <span>Browse</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/10 bg-white/[0.04] overflow-hidden">
            {quickStations.slice(0, 6).map((st) => {
              const isPlayingNow = `radio-${st.stationuuid}` === currentTrack.id;
              const isFav = favoriteIds.has(st.stationuuid);
              return (
                <div
                  key={st.stationuuid}
                  className={`flex items-center gap-3 px-3.5 py-2.5 ${
                    isPlayingNow ? 'bg-white/[0.09]' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onPlayStation(stationToTrack(st, preferredStreamingQuality))}
                    className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/30">
                      <img
                        src={st.favicon || getStationFallbackCover(st)}
                        alt={st.name}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.dataset.fallbackApplied) return;
                          e.currentTarget.dataset.fallbackApplied = '1';
                          e.currentTarget.src = getStationFallbackCover(st);
                        }}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-sm font-semibold text-white truncate">
                        {st.name}
                      </p>
                      <p className="text-xs text-[#9CA3AF] truncate capitalize">
                        {st.tags.slice(0, 2).join(' · ') || 'Live Radio'}
                        {st.bitrate > 0 ? ` · ${st.bitrate} kbps` : ''}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleFavoriteStation(st)}
                    aria-label={isFav ? `Remove ${st.name} from favourites` : `Save ${st.name}`}
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:scale-90 transition-transform ${
                      isFav ? 'text-rose-400' : 'text-[#9CA3AF]'
                    }`}
                  >
                    <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Quick Explore Links — Updated IA 2x2 Grid */}
      <section aria-label="Quick navigation" className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onNavigateTab('library')}
          className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-white/12 bg-white/[0.05] px-4 py-3 text-left active:scale-[0.98] transition-transform"
        >
          <Library className="h-5 w-5 text-white shrink-0" />
          <div className="min-w-0">
            <p className="font-display text-sm font-semibold text-white truncate">Collection</p>
            <p className="text-[11px] text-[#9CA3AF] truncate">Albums, artists &amp; mixes</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('live-radio')}
          className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-white/12 bg-white/[0.05] px-4 py-3 text-left active:scale-[0.98] transition-transform"
        >
          <Radio className="h-5 w-5 text-white shrink-0" />
          <div className="min-w-0">
            <p className="font-display text-sm font-semibold text-white truncate">Radio</p>
            <p className="text-[11px] text-[#9CA3AF] truncate">Live stations</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('podcasts')}
          className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-white/12 bg-white/[0.05] px-4 py-3 text-left active:scale-[0.98] transition-transform"
        >
          <Podcast className="h-5 w-5 text-white shrink-0" />
          <div className="min-w-0">
            <p className="font-display text-sm font-semibold text-white truncate">Spoken word</p>
            <p className="text-[11px] text-[#9CA3AF] truncate">Podcasts &amp; books</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => (onOpenSearch ? onOpenSearch() : onNavigateTab('library'))}
          className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-white/12 bg-white/[0.05] px-4 py-3 text-left active:scale-[0.98] transition-transform"
        >
          <Search className="h-5 w-5 text-white shrink-0" />
          <div className="min-w-0">
            <p className="font-display text-sm font-semibold text-white truncate">Search</p>
            <p className="text-[11px] text-[#9CA3AF] truncate">All sources</p>
          </div>
        </button>

        {onOpenSpotify && (
          <button
            type="button"
            onClick={onOpenSpotify}
            className="col-span-2 flex min-h-[58px] items-center justify-between gap-3 rounded-2xl border border-[#1DB954]/30 bg-[#1DB954]/[0.10] px-4 py-3 text-left active:scale-[0.98] transition-transform"
          >
            <span className="flex items-center gap-3 min-w-0">
              <StreamingBrandLogo brand="spotify" size="md" />
              <span className="min-w-0">
                <span className="flex items-center gap-2">
                  <span className="font-display text-sm font-semibold text-white truncate">
                    Spotify
                  </span>
                  {spotifyConnected && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#1DB954]" aria-label="Connected" />
                  )}
                </span>
                <span className="block text-[11px] text-[#D1D5DB]/80 truncate">
                  {spotifyConnected
                    ? 'Browse home, playlists, albums & search'
                    : 'Sign in to browse playlists, albums & search'}
                </span>
              </span>
            </span>
            <ChevronRight className="h-4 w-4 text-[#1DB954] shrink-0" />
          </button>
        )}
      </section>
    </div>
  );
});
