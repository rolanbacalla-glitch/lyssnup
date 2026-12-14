import { memo, useMemo, type ReactNode } from 'react';
import {
  AudioWaveform,
  ChevronRight,
  Clock,
  Disc3,
  Play,
  Podcast,
  Settings,
  X,
} from 'lucide-react';
import { IDLE_EMPTY_TRACK_ID } from '../../data/demoLibrary';
import { loadSpokenResumeMap } from '../../services/spokenWordService';
import type {
  ColorPalette,
  RadioStation,
  RecentPlaybackItem,
  StreamingQualityTier,
  Track,
  UPnPServer,
} from '../../types/media';
import { generateStationBrandArtwork } from '../../utils/stationArtwork';
import {
  buildContinueListeningItems,
  buildRecentlyAddedAlbums,
  findMixResumeProgress,
  formatLongDuration,
  formatRelativeTime,
} from './homeData';
import { useHomeShelves } from './useHomeShelves';

export interface HomeViewProps {
  currentTrack: Track;
  isPlaying: boolean;
  palette?: ColorPalette;
  recentItems: RecentPlaybackItem[];
  catalogTracks?: Track[];
  upnpServers?: UPnPServer[];
  favoriteStations?: RadioStation[];
  localStations?: RadioStation[];
  countryCode?: string;
  preferredStreamingQuality?: StreamingQualityTier;
  nowPlayingSlot?: ReactNode;
  onTogglePlay?: () => void;
  onPlayTrack: (track: Track) => void;
  onPlayAlbum?: (tracks: Track[], startIndex?: number) => void;
  onAddToQueue?: (track: Track) => void;
  onResumeRecentItem: (item: RecentPlaybackItem) => void;
  onRemoveRecentItem: (collectionKey: string) => void;
  onNavigateTab?: (tab: 'library' | 'live-radio' | 'podcasts' | 'mixes' | 'search' | 'settings') => void;
  onOpenSourcesSettings?: () => void;
}

export const HomeView = memo(function HomeView({
  currentTrack,
  isPlaying,
  recentItems,
  catalogTracks = [],
  upnpServers = [],
  nowPlayingSlot,
  onPlayTrack,
  onPlayAlbum,
  onResumeRecentItem,
  onRemoveRecentItem,
  onNavigateTab,
  onOpenSourcesSettings,
}: HomeViewProps) {
  const { subscribedShows, newEpisodes, isLoadingEpisodes, mixShelfItems, isLoadingMixes } =
    useHomeShelves();

  const spokenResumeMap = useMemo(() => loadSpokenResumeMap(), [recentItems]);

  const continueItems = useMemo(
    () => buildContinueListeningItems(recentItems, spokenResumeMap, catalogTracks, 12),
    [catalogTracks, recentItems, spokenResumeMap]
  );

  const recentlyAddedAlbums = useMemo(
    () => buildRecentlyAddedAlbums(catalogTracks, upnpServers, 10),
    [catalogTracks, upnpServers]
  );

  const hasActiveTrack = currentTrack.id !== IDLE_EMPTY_TRACK_ID;

  return (
    <div className="space-y-8 pb-10">
      {/* Optional Desktop Now Playing Stage Slot */}
      {nowPlayingSlot}

      <div className="mx-auto max-w-[1320px] px-4 sm:px-6 space-y-9">
        {/* Continue Listening Shelf */}
        <section aria-label="Continue listening" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
                Continue listening
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                Carry on where you left off across albums, live radio, podcasts, and audiobooks.
              </p>
            </div>
            {continueItems.length > 0 && (
              <span className="font-mono-tabular text-xs text-[#9CA3AF]">
                {continueItems.length} {continueItems.length === 1 ? 'item' : 'items'}
              </span>
            )}
          </div>

          {continueItems.length === 0 ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-[#9CA3AF]">
                Albums, live radio stations, half-finished podcast episodes, and audiobooks appear here for one-click resume.
              </p>
              {onOpenSourcesSettings && (
                <button
                  type="button"
                  onClick={onOpenSourcesSettings}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white hover:bg-white/[0.12]"
                >
                  <Settings className="h-4 w-4" />
                  <span>Connect sources</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {continueItems.slice(0, 10).map((entry) => {
                const isCurrent = hasActiveTrack && currentTrack.id === entry.track.id;
                const isActivelyPlaying = isCurrent && isPlaying;
                return (
                  <div
                    key={entry.key}
                    className={`group relative flex flex-col rounded-2xl border p-3 transition-[transform,border-color,background-color] duration-200 hover:-translate-y-0.5 ${
                      isActivelyPlaying
                        ? 'border-white/35 bg-white/[0.11] -translate-y-0.5'
                        : isCurrent
                          ? 'border-white/25 bg-white/[0.08]'
                          : 'border-white/10 bg-white/[0.04] hover:border-white/20 hover:bg-white/[0.08]'
                    }`}
                    style={{
                      boxShadow: isActivelyPlaying
                        ? `0 20px 44px -14px ${entry.track.palette?.glow ?? 'rgba(255,255,255,0.22)'}`
                        : undefined,
                    }}
                  >
                    <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-white/10 bg-black/30">
                      <button
                        type="button"
                        onClick={() =>
                          entry.recentItem
                            ? onResumeRecentItem(entry.recentItem)
                            : onPlayTrack(entry.track)
                        }
                        aria-label={`Resume ${entry.title}`}
                        className="block h-full w-full"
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
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-white/[0.05]">
                            <Disc3 className="h-9 w-9 text-white/40" />
                          </div>
                        )}
                      </button>

                      {/* Type badge */}
                      <span className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
                        {entry.isLive && (
                          <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                        )}
                        {entry.kindLabel}
                      </span>

                      {/* Remove button */}
                      {entry.recentItem && (
                        <button
                          type="button"
                          onClick={() => onRemoveRecentItem(entry.key)}
                          aria-label={`Remove ${entry.title}`}
                          className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/75 text-white/80 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-white transition-opacity"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {/* Progress bar overlay for in-progress episodes, books, mixes */}
                      {entry.progressPercent > 0 && !entry.isLive && (
                        <div className="absolute inset-x-0 bottom-0 h-1.5 bg-black/60">
                          <div
                            className="h-full bg-white"
                            style={{ width: `${entry.progressPercent}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        entry.recentItem
                          ? onResumeRecentItem(entry.recentItem)
                          : onPlayTrack(entry.track)
                      }
                      className="mt-2.5 min-w-0 text-left focus-visible:outline-none"
                    >
                      <p className="font-display text-sm font-semibold text-white truncate">
                        {entry.title}
                      </p>
                      <p className="text-xs text-[#9CA3AF] truncate">{entry.subtitle}</p>
                      <p className="mt-1 font-mono-tabular text-[11px] text-[#9CA3AF]/90 truncate">
                        {entry.timeLeftLabel
                          ? entry.timeLeftLabel
                          : isCurrent && isPlaying
                            ? 'Playing now'
                            : formatRelativeTime(entry.playedAt)}
                      </p>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recently Added Shelf */}
        <section aria-label="Recently added" className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
              Recently added
            </h2>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('library')}
                className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-[#9CA3AF] hover:text-white"
              >
                <span>Open Collection</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>

          {recentlyAddedAlbums.length === 0 ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-[#9CA3AF]">
                Add local folders, connect a network server, or sign in to Spotify in Settings → Sources to build your collection.
              </p>
              {onOpenSourcesSettings && (
                <button
                  type="button"
                  onClick={onOpenSourcesSettings}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white hover:bg-white/[0.12]"
                >
                  <Settings className="h-4 w-4" />
                  <span>Settings → Sources</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
              {recentlyAddedAlbums.slice(0, 5).map((album) => (
                <button
                  key={album.key}
                  type="button"
                  onClick={() =>
                    onPlayAlbum ? onPlayAlbum(album.tracks, 0) : onPlayTrack(album.tracks[0])
                  }
                  className="group flex flex-col rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-left hover:bg-white/[0.08] transition-colors"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-white/10 bg-black/30">
                    {album.coverUrl ? (
                      <img
                        src={album.coverUrl}
                        alt={album.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-white/[0.05]">
                        <Disc3 className="h-9 w-9 text-white/40" />
                      </div>
                    )}
                    {album.qualityBadge && (
                      <span className="absolute bottom-2 left-2 rounded-md border border-white/15 bg-black/75 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-white backdrop-blur-sm">
                        {album.qualityBadge}
                      </span>
                    )}
                  </div>
                  <p className="mt-2.5 font-display text-sm font-semibold text-white truncate">
                    {album.title}
                  </p>
                  <p className="text-xs text-[#9CA3AF] truncate">{album.artist}</p>
                  <p className="mt-0.5 text-[11px] text-[#9CA3AF]/80 truncate">
                    {album.sourceLabel} · {album.trackCount}{' '}
                    {album.trackCount === 1 ? 'track' : 'tracks'}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* New Episodes Shelf */}
        <section aria-label="New episodes" className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
              New episodes
            </h2>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('podcasts')}
                className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-[#9CA3AF] hover:text-white"
              >
                <span>Open Spoken word</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>

          {isLoadingEpisodes ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {Array.from({ length: 2 }).map((_, i) => (
                <div
                  key={i}
                  className="h-20 animate-pulse rounded-2xl border border-white/10 bg-white/[0.04]"
                />
              ))}
            </div>
          ) : newEpisodes.length === 0 ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <Podcast className="h-5 w-5 shrink-0 text-violet-300" />
                <p className="text-sm text-[#9CA3AF]">
                  {subscribedShows.length === 0
                    ? 'Follow podcasts in Spoken word to see new episodes here as soon as they land.'
                    : 'No recent episodes could be loaded right now.'}
                </p>
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('podcasts')}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white hover:bg-white/[0.12]"
                >
                  <span>Browse podcasts</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {newEpisodes.slice(0, 6).map((ep) => (
                <div
                  key={ep.id}
                  className="flex items-center gap-3.5 rounded-2xl border border-white/10 bg-white/[0.04] p-3 hover:bg-white/[0.08] transition-colors"
                >
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/30">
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
                        <Podcast className="h-6 w-6 text-white/40" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-violet-200 truncate">
                      {ep.showTitle}
                    </p>
                    <p className="font-display text-sm font-semibold text-white truncate">
                      {ep.title}
                    </p>
                    <p className="mt-0.5 font-mono-tabular text-[11px] text-[#9CA3AF]">
                      {formatLongDuration(ep.durationSeconds) || 'Episode'}
                      {ep.pubDate ? ` · ${formatRelativeTime(ep.pubDate)}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPlayTrack(ep.track)}
                    aria-label={`Play ${ep.title}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] shadow hover:scale-105 transition-transform"
                  >
                    <Play className="h-4 w-4 translate-x-[1px] fill-current" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Shows & Mixes Shelf */}
        <section aria-label="Shows and mixes" className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
              Shows &amp; Mixes
            </h2>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('mixes')}
                className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-[#9CA3AF] hover:text-white"
              >
                <span>See all</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>

          {isLoadingMixes ? (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {Array.from({ length: 2 }).map((_, i) => (
                <div
                  key={i}
                  className="h-24 animate-pulse rounded-2xl border border-white/10 bg-white/[0.04]"
                />
              ))}
            </div>
          ) : mixShelfItems.length === 0 ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <AudioWaveform className="h-5 w-5 shrink-0 text-indigo-300" />
                <p className="text-sm text-[#9CA3AF]">
                  Connect Mixcloud or SoundCloud in Settings → Sources to browse DJ sets and creator feeds here.
                </p>
              </div>
              {onOpenSourcesSettings && (
                <button
                  type="button"
                  onClick={onOpenSourcesSettings}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white hover:bg-white/[0.12]"
                >
                  <Settings className="h-4 w-4" />
                  <span>Settings → Sources</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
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
                    className="flex items-center gap-3.5 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 hover:bg-white/[0.08] transition-colors"
                  >
                    <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/30">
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
                          <AudioWaveform className="h-6 w-6 text-white/40" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-[#D1D5DB] truncate">{mix.creator}</p>
                      <p className="font-display text-sm font-bold text-white truncate">
                        {mix.title}
                      </p>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-[#9CA3AF]">
                        <span className="capitalize">
                          {mix.provider === 'mixcloud' ? 'Mixcloud' : 'SoundCloud'}
                        </span>
                        {durationLabel && (
                          <span className="inline-flex items-center gap-1 font-mono-tabular">
                            <Clock className="h-3 w-3" />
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
                        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full bg-white"
                            style={{ width: `${resume.percent}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onPlayTrack(mix.track)}
                      aria-label={`Play ${mix.title}`}
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] shadow hover:scale-105 transition-transform"
                    >
                      <Play className="h-5 w-5 translate-x-[1px] fill-current" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
});
