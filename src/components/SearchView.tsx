import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  BookOpen,
  Disc3,
  Heart,
  ListPlus,
  Loader2,
  Mic,
  Music2,
  Play,
  Podcast,
  Radio,
  Search,
  Settings,
  X,
} from 'lucide-react';
import {
  mixcloudShowToTrack,
  searchMixcloudShows,
  searchSoundCloudCatalog,
  searchYouTubeMusic,
  SOUNDCLOUD_SOURCE_ENABLED,
  soundCloudItemToTrack,
  youtubeItemToTrack,
} from '../services/externalSourcesService';
import {
  getStationFallbackCover,
  searchRadioStations,
  stationToTrack,
} from '../services/radioBrowserService';
import {
  audiobookChapterToTrack,
  fetchArchiveChapters,
  fetchLibriVoxChapters,
  fetchPodcastFeed,
  podcastEpisodeToTrack,
  searchArchiveAudiobooks,
  searchLibriVoxAudiobooks,
  searchPodcasts,
} from '../services/spokenWordService';
import { spotifyService } from '../services/spotifyService';
import {
  getSourceBadgeMeta,
  mergeAndGroupSearchResults,
  scoreSearchMatch,
  searchLocalCatalog,
  UNIFIED_CATEGORY_LABELS,
  UNIFIED_CATEGORY_ORDER,
  type UnifiedSearchCategory,
  type UnifiedSearchItem,
  type UnifiedSearchSourceStatus,
} from '../services/unifiedSearch';
import type {
  RadioStation,
  StreamingQualityTier,
  Track,
  UPnPServer,
} from '../types/media';
import { formatLongDuration } from './home/homeData';

export interface SearchViewProps {
  catalogTracks: Track[];
  upnpServers?: UPnPServer[];
  favoriteStations?: RadioStation[];
  countryCode?: string;
  preferredStreamingQuality?: StreamingQualityTier;
  spotifyConnected?: boolean;
  currentTrackId?: string;
  initialQuery?: string;
  onPlayTrack: (track: Track) => void;
  onPlayAlbum?: (tracks: Track[], startIndex?: number) => void;
  onAddToQueue?: (track: Track) => void;
  onToggleFavoriteStation?: (station: RadioStation) => void;
  onOpenSourcesSettings?: () => void;
  onNavigateTab?: (tab: 'library' | 'live-radio' | 'podcasts' | 'mixes' | 'settings') => void;
}

const RECENT_SEARCHES_KEY = 'verlune_recent_unified_searches_v1';

function loadRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).slice(0, 8)
      : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return loadRecentSearches();
  const next = [
    trimmed,
    ...loadRecentSearches().filter((q) => q.toLowerCase() !== trimmed.toLowerCase()),
  ].slice(0, 8);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

function CategoryIcon({ category }: { category: UnifiedSearchCategory }) {
  switch (category) {
    case 'albums':
      return <Disc3 className="h-4 w-4 text-white/75" />;
    case 'artists':
      return <Mic className="h-4 w-4 text-white/75" />;
    case 'tracks':
      return <Music2 className="h-4 w-4 text-white/75" />;
    case 'stations':
      return <Radio className="h-4 w-4 text-white/75" />;
    case 'episodes':
      return <Podcast className="h-4 w-4 text-white/75" />;
    case 'books':
      return <BookOpen className="h-4 w-4 text-white/75" />;
    case 'mixes':
      return <AudioWaveform className="h-4 w-4 text-white/75" />;
  }
}

export const SearchView = memo(function SearchView({
  catalogTracks,
  upnpServers = [],
  favoriteStations = [],
  countryCode = 'GB',
  preferredStreamingQuality = 'best',
  spotifyConnected = false,
  currentTrackId,
  initialQuery = '',
  onPlayTrack,
  onPlayAlbum,
  onAddToQueue,
  onToggleFavoriteStation,
  onOpenSourcesSettings,
}: SearchViewProps) {
  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery.trim());
  const [activeCategory, setActiveCategory] = useState<'all' | UnifiedSearchCategory>('all');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());

  const [remoteItems, setRemoteItems] = useState<UnifiedSearchItem[]>([]);
  const [sourceStatuses, setSourceStatuses] = useState<UnifiedSearchSourceStatus[]>([]);
  const [isSearchingRemote, setIsSearchingRemote] = useState(false);
  const [loadingItemId, setLoadingItemId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialQuery && initialQuery !== query) {
      setQuery(initialQuery);
    }
  }, [initialQuery, query]);

  // Debounce query input (280ms)
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setDebouncedQuery('');
      setRemoteItems([]);
      setSourceStatuses([]);
      setIsSearchingRemote(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
      setRecentSearches(saveRecentSearch(trimmed));
    }, 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Local + UPnP synchronous search
  const localItems = useMemo(() => {
    if (!debouncedQuery) return [];
    return searchLocalCatalog(debouncedQuery, catalogTracks, upnpServers);
  }, [catalogTracks, debouncedQuery, upnpServers]);

  // Remote sources fan-out (graceful per service)
  useEffect(() => {
    if (!debouncedQuery) return;
    const controller = new AbortController();
    setIsSearchingRemote(true);
    setActionError(null);

    const runSearch = async () => {
      const statuses: UnifiedSearchSourceStatus[] = [];
      const collected: UnifiedSearchItem[] = [];

      const [
        radioRes,
        podcastRes,
        libriRes,
        archiveRes,
        mixcloudRes,
        soundCloudRes,
        youtubeRes,
        spotifyRes,
      ] = await Promise.allSettled([
        searchRadioStations({
          countryCode: 'ALL',
          query: debouncedQuery,
          limit: 10,
        }),
        searchPodcasts(debouncedQuery, 8),
        searchLibriVoxAudiobooks(debouncedQuery, 6),
        searchArchiveAudiobooks(debouncedQuery, 6),
        searchMixcloudShows(debouncedQuery, 8, controller.signal),
        SOUNDCLOUD_SOURCE_ENABLED
          ? searchSoundCloudCatalog(debouncedQuery, controller.signal)
          : Promise.resolve({ configured: false, items: [] }),
        searchYouTubeMusic(debouncedQuery, 'music', controller.signal),
        spotifyConnected && spotifyService.hasSession()
          ? spotifyService.searchCatalog(debouncedQuery, 0, [
              'album',
              'artist',
              'track',
              'episode',
            ])
          : Promise.resolve(null),
      ]);

      if (controller.signal.aborted) return;

      // Radio stations
      if (radioRes.status === 'fulfilled') {
        statuses.push({ source: 'radio', label: 'Radio', state: 'ok' });
        for (const st of radioRes.value.stations || []) {
          collected.push({
            id: `station:${st.stationuuid}`,
            category: 'stations',
            source: 'radio',
            sourceLabel: 'Live Radio',
            title: st.name,
            subtitle: [st.country || countryCode, ...st.tags.slice(0, 2)]
              .filter(Boolean)
              .join(' · '),
            meta: st.bitrate > 0 ? `${st.bitrate} kbps ${st.codec}` : st.codec || 'Live',
            coverUrl: st.favicon || getStationFallbackCover(st),
            isLive: true,
            score: scoreSearchMatch(debouncedQuery, {
              title: st.name,
              subtitle: st.country,
              extra: st.tags.join(' '),
            }),
            station: st,
            track: stationToTrack(st, preferredStreamingQuality),
          });
        }
      } else {
        statuses.push({ source: 'radio', label: 'Radio', state: 'error' });
      }

      // Podcasts
      if (podcastRes.status === 'fulfilled') {
        statuses.push({ source: 'podcast', label: 'Podcasts', state: 'ok' });
        for (const show of podcastRes.value || []) {
          collected.push({
            id: `podcast-show:${show.id}`,
            category: 'episodes',
            source: 'podcast',
            sourceLabel: 'Podcast',
            title: show.title,
            subtitle: show.author || 'Podcast show',
            meta: show.episodeCount > 0 ? `${show.episodeCount} episodes` : show.genre,
            coverUrl: show.artworkUrl,
            score: scoreSearchMatch(debouncedQuery, {
              title: show.title,
              subtitle: show.author,
              extra: show.genre,
            }),
            podcastShow: show,
          });
        }
      } else {
        statuses.push({ source: 'podcast', label: 'Podcasts', state: 'error' });
      }

      // Audiobooks (LibriVox + Internet Archive)
      const booksLoaded: UnifiedSearchItem[] = [];
      if (libriRes.status === 'fulfilled') {
        for (const book of libriRes.value || []) {
          booksLoaded.push({
            id: `book:librivox:${book.id}`,
            category: 'books',
            source: 'audiobook',
            sourceLabel: 'LibriVox',
            title: book.title,
            subtitle: book.author || 'Audiobook',
            meta:
              book.chapterCount > 0
                ? `${book.chapterCount} chapters`
                : formatLongDuration(book.durationSeconds),
            coverUrl: book.coverUrl,
            durationSeconds: book.durationSeconds,
            score: scoreSearchMatch(debouncedQuery, {
              title: book.title,
              subtitle: book.author,
              extra: book.description,
            }),
            audiobook: book,
          });
        }
      }
      if (archiveRes.status === 'fulfilled') {
        for (const book of archiveRes.value || []) {
          booksLoaded.push({
            id: `book:archive:${book.id}`,
            category: 'books',
            source: 'audiobook',
            sourceLabel: 'Internet Archive',
            title: book.title,
            subtitle: book.author || 'Audiobook',
            meta: formatLongDuration(book.durationSeconds) || book.language,
            coverUrl: book.coverUrl,
            durationSeconds: book.durationSeconds,
            score: scoreSearchMatch(debouncedQuery, {
              title: book.title,
              subtitle: book.author,
              extra: book.description,
            }),
            audiobook: book,
          });
        }
      }
      collected.push(...booksLoaded);
      statuses.push({
        source: 'audiobook',
        label: 'Audiobooks',
        state:
          libriRes.status === 'fulfilled' || archiveRes.status === 'fulfilled' ? 'ok' : 'error',
      });

      // Mixcloud
      if (mixcloudRes.status === 'fulfilled') {
        statuses.push({ source: 'mixcloud', label: 'Mixcloud', state: 'ok' });
        for (const show of mixcloudRes.value.shows || []) {
          collected.push({
            id: `mix:mixcloud:${show.id}`,
            category: 'mixes',
            source: 'mixcloud',
            sourceLabel: 'Mixcloud',
            title: show.name,
            subtitle: show.artist,
            meta: formatLongDuration(show.durationSeconds) || show.tags.slice(0, 2).join(' · '),
            coverUrl: show.coverUrl,
            durationSeconds: show.durationSeconds,
            score: scoreSearchMatch(debouncedQuery, {
              title: show.name,
              subtitle: show.artist,
              extra: show.tags.join(' '),
            }),
            mixcloudShow: show,
            track: mixcloudShowToTrack(show),
          });
        }
      } else {
        statuses.push({ source: 'mixcloud', label: 'Mixcloud', state: 'error' });
      }

      // SoundCloud
      if (SOUNDCLOUD_SOURCE_ENABLED) {
        if (soundCloudRes.status === 'fulfilled') {
          if (!soundCloudRes.value.configured) {
            statuses.push({
              source: 'soundcloud',
              label: 'SoundCloud',
              state: 'disconnected',
              message: 'Connect in Settings → Sources',
            });
          } else {
            statuses.push({ source: 'soundcloud', label: 'SoundCloud', state: 'ok' });
            for (const item of soundCloudRes.value.items || []) {
              collected.push({
                id: `mix:soundcloud:${item.id}`,
                category: 'mixes',
                source: 'soundcloud',
                sourceLabel: 'SoundCloud',
                title: item.title,
                subtitle: item.artist,
                meta: formatLongDuration(item.durationSeconds) || item.genre,
                coverUrl: item.coverUrl,
                durationSeconds: item.durationSeconds,
                score: scoreSearchMatch(debouncedQuery, {
                  title: item.title,
                  subtitle: item.artist,
                  extra: item.genre,
                }),
                soundCloudItem: item,
                track: soundCloudItemToTrack(item),
              });
            }
          }
        } else {
          statuses.push({ source: 'soundcloud', label: 'SoundCloud', state: 'disconnected' });
        }
      }

      // YouTube Music
      if (youtubeRes.status === 'fulfilled') {
        if (!youtubeRes.value.configured) {
          statuses.push({
            source: 'youtube-music',
            label: 'YouTube',
            state: 'disconnected',
          });
        } else {
          statuses.push({ source: 'youtube-music', label: 'YouTube', state: 'ok' });
          for (const yt of youtubeRes.value.items || []) {
            collected.push({
              id: `track:youtube:${yt.id}`,
              category: 'tracks',
              source: 'youtube-music',
              sourceLabel: 'YouTube',
              title: yt.title,
              subtitle: yt.artist || yt.channelTitle,
              meta: formatLongDuration(yt.durationSeconds),
              coverUrl: yt.coverUrl,
              durationSeconds: yt.durationSeconds,
              score: scoreSearchMatch(debouncedQuery, {
                title: yt.title,
                subtitle: yt.artist,
                extra: yt.channelTitle,
              }),
              youtubeItem: yt,
              track: youtubeItemToTrack(yt),
            });
          }
        }
      } else {
        statuses.push({ source: 'youtube-music', label: 'YouTube', state: 'disconnected' });
      }

      // Spotify
      if (!spotifyConnected || !spotifyService.hasSession()) {
        statuses.push({
          source: 'spotify',
          label: 'Spotify',
          state: 'disconnected',
          message: 'Not connected',
        });
      } else if (spotifyRes.status === 'fulfilled' && spotifyRes.value) {
        statuses.push({ source: 'spotify', label: 'Spotify', state: 'ok' });
        for (const album of spotifyRes.value.albums || []) {
          collected.push({
            id: `album:spotify:${album.id}`,
            category: 'albums',
            source: 'spotify',
            sourceLabel: 'Spotify',
            title: album.name,
            subtitle: album.artist,
            meta: `${album.totalTracks} tracks`,
            coverUrl: album.coverUrl,
            score: scoreSearchMatch(debouncedQuery, {
              title: album.name,
              subtitle: album.artist,
            }),
            spotifyAlbum: album,
            tracks: album.tracks.length > 0 ? album.tracks : undefined,
          });
        }
        for (const artist of spotifyRes.value.artists || []) {
          collected.push({
            id: `artist:spotify:${artist.id}`,
            category: 'artists',
            source: 'spotify',
            sourceLabel: 'Spotify',
            title: artist.name,
            subtitle: artist.genres.slice(0, 2).join(' · ') || 'Artist',
            coverUrl: artist.coverUrl,
            score: scoreSearchMatch(debouncedQuery, {
              title: artist.name,
              extra: artist.genres.join(' '),
            }),
            spotifyArtist: artist,
          });
        }
        for (const track of spotifyRes.value.tracks || []) {
          collected.push({
            id: `track:spotify:${track.id}`,
            category: 'tracks',
            source: 'spotify',
            sourceLabel: 'Spotify',
            title: track.title,
            subtitle: track.artist,
            meta: track.album,
            coverUrl: track.coverUrl,
            durationSeconds: track.duration,
            score: scoreSearchMatch(debouncedQuery, {
              title: track.title,
              subtitle: track.artist,
              extra: track.album,
            }),
            track,
          });
        }
        for (const ep of spotifyRes.value.episodes || []) {
          collected.push({
            id: `episode:spotify:${ep.id}`,
            category: 'episodes',
            source: 'spotify',
            sourceLabel: 'Spotify',
            title: ep.name,
            subtitle: ep.showName,
            meta: formatLongDuration(ep.durationSec),
            coverUrl: ep.coverUrl,
            durationSeconds: ep.durationSec,
            score: scoreSearchMatch(debouncedQuery, {
              title: ep.name,
              subtitle: ep.showName,
            }),
            spotifyEpisode: ep,
            track: ep.track,
          });
        }
      } else {
        statuses.push({ source: 'spotify', label: 'Spotify', state: 'error' });
      }

      setRemoteItems(collected);
      setSourceStatuses(statuses);
      setIsSearchingRemote(false);
    };

    void runSearch();
    return () => controller.abort();
  }, [countryCode, debouncedQuery, preferredStreamingQuality, spotifyConnected]);

  const groups = useMemo(() => {
    if (!debouncedQuery) return [];
    return mergeAndGroupSearchResults(debouncedQuery, [...localItems, ...remoteItems]);
  }, [debouncedQuery, localItems, remoteItems]);

  const visibleGroups = useMemo(() => {
    if (activeCategory === 'all') return groups;
    return groups.filter((g) => g.category === activeCategory);
  }, [activeCategory, groups]);

  const favoriteStationIds = useMemo(
    () => new Set(favoriteStations.map((s) => s.stationuuid)),
    [favoriteStations]
  );

  const disconnectedSources = useMemo(
    () => sourceStatuses.filter((s) => s.state === 'disconnected'),
    [sourceStatuses]
  );

  const handleActivateItem = useCallback(
    async (item: UnifiedSearchItem) => {
      setActionError(null);
      if (item.tracks && item.tracks.length > 0) {
        if (onPlayAlbum) onPlayAlbum(item.tracks, 0);
        else onPlayTrack(item.tracks[0]);
        return;
      }
      if (item.track) {
        onPlayTrack(item.track);
        return;
      }

      setLoadingItemId(item.id);
      try {
        if (item.spotifyAlbum) {
          const full = await spotifyService.getAlbumTracks(item.spotifyAlbum.id);
          if (full.tracks.length > 0) {
            if (onPlayAlbum) onPlayAlbum(full.tracks, 0);
            else onPlayTrack(full.tracks[0]);
          }
          return;
        }
        if (item.spotifyArtist) {
          const details = await spotifyService.getArtistDetails(
            item.spotifyArtist.id,
            item.spotifyArtist.name
          );
          if (details.topTracks.length > 0) {
            if (onPlayAlbum) onPlayAlbum(details.topTracks, 0);
            else onPlayTrack(details.topTracks[0]);
          }
          return;
        }
        if (item.podcastShow) {
          const feed = await fetchPodcastFeed(item.podcastShow.feedUrl);
          if (feed.episodes.length > 0) {
            const track = podcastEpisodeToTrack(item.podcastShow, feed.episodes[0]);
            onPlayTrack(track);
          } else {
            setActionError('No playable episodes found for this podcast.');
          }
          return;
        }
        if (item.audiobook) {
          const chaptersRes =
            item.audiobook.source === 'librivox'
              ? await fetchLibriVoxChapters(item.audiobook.externalId)
              : await fetchArchiveChapters(item.audiobook.externalId);
          if (chaptersRes.chapters.length > 0) {
            const tracks = chaptersRes.chapters.map((ch) =>
              audiobookChapterToTrack(item.audiobook!, ch, chaptersRes.chapters.length)
            );
            if (onPlayAlbum) onPlayAlbum(tracks, 0);
            else onPlayTrack(tracks[0]);
          } else {
            setActionError('No playable chapters found for this audiobook.');
          }
        }
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Unable to start playback.');
      } finally {
        setLoadingItemId(null);
      }
    },
    [onPlayAlbum, onPlayTrack]
  );

  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6 pt-4 sm:pt-6 pb-8 space-y-6">
      {/* Header & Unified Search Box */}
      <header className="space-y-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-white">
            Search
          </h1>
          <p className="mt-1 text-sm text-[#9CA3AF]">
            Search your collection, network servers, live radio, podcasts, audiobooks, and mixes in one place.
          </p>
        </div>

        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#9CA3AF]"
          />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Albums, artists, stations, episodes, books, or DJ mixes…"
            aria-label="Search across all sources"
            className="min-h-[48px] w-full rounded-2xl border border-white/15 bg-white/[0.06] pl-12 pr-12 text-base text-white placeholder:text-[#9CA3AF] focus:border-white/35 focus:bg-white/[0.09] focus:outline-none transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full text-[#9CA3AF] hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Type Filter Chips */}
        {debouncedQuery && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setActiveCategory('all')}
              className={`min-h-[44px] shrink-0 rounded-full px-4 text-xs font-semibold transition-colors ${
                activeCategory === 'all'
                  ? 'bg-white text-[#070709]'
                  : 'border border-white/12 bg-white/[0.04] text-[#D1D5DB] hover:bg-white/[0.09]'
              }`}
            >
              All ({groups.reduce((sum, g) => sum + g.items.length, 0)})
            </button>
            {UNIFIED_CATEGORY_ORDER.map((cat) => {
              const count = groups.find((g) => g.category === cat)?.items.length ?? 0;
              if (count === 0) return null;
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`min-h-[44px] shrink-0 rounded-full px-4 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-white text-[#070709]'
                      : 'border border-white/12 bg-white/[0.04] text-[#D1D5DB] hover:bg-white/[0.09]'
                  }`}
                >
                  {UNIFIED_CATEGORY_LABELS[cat]} ({count})
                </button>
              );
            })}
          </div>
        )}
      </header>

      {actionError && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {actionError}
        </div>
      )}

      {/* Empty Query State */}
      {!debouncedQuery ? (
        <div className="space-y-6">
          {recentSearches.length > 0 && (
            <section aria-label="Recent searches" className="space-y-3">
              <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Recent searches
              </h2>
              <div className="flex flex-wrap gap-2">
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setQuery(term)}
                    className="min-h-[44px] rounded-full border border-white/12 bg-white/[0.05] px-4 text-xs font-medium text-white hover:bg-white/[0.11] transition-colors"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-6 space-y-3">
            <h2 className="font-display text-base font-bold text-white">
              Everything you listen to, grouped by type
            </h2>
            <p className="text-sm text-[#9CA3AF] max-w-2xl">
              Type an artist, album, radio station, podcast, audiobook, or DJ mix. Results are grouped into Albums, Artists, Tracks, Stations, Episodes, Books, and Mixes with a badge showing where each item comes from.
            </p>
            {!spotifyConnected && onOpenSourcesSettings && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onOpenSourcesSettings}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white hover:bg-white/[0.12] transition-colors"
                >
                  <Settings className="h-4 w-4 text-white/75" />
                  <span>Connect more sources in Settings → Sources</span>
                </button>
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Live searching indicator */}
          {isSearchingRemote && (
            <div className="flex items-center gap-2 text-xs text-[#9CA3AF]">
              <Loader2 className="h-4 w-4 animate-spin text-white/75" />
              <span>Searching connected sources for “{debouncedQuery}”…</span>
            </div>
          )}

          {/* Grouped Results BY TYPE */}
          {visibleGroups.map((group) => (
            <section key={group.category} aria-label={group.label} className="space-y-3">
              <div className="flex items-center gap-2">
                <CategoryIcon category={group.category} />
                <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-white">
                  {group.label}
                </h2>
                <span className="font-mono-tabular text-xs text-[#9CA3AF]">
                  {group.items.length}
                </span>
              </div>

              <div className="divide-y divide-white/[0.07] overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]">
                {group.items.map((item) => {
                  const badge = getSourceBadgeMeta(item.source, item.sourceLabel);
                  const isCurrent = Boolean(item.track && item.track.id === currentTrackId);
                  const isBusy = loadingItemId === item.id;
                  const isFavStation = Boolean(
                    item.station && favoriteStationIds.has(item.station.stationuuid)
                  );

                  return (
                    <div
                      key={item.id}
                      className={`flex items-center gap-3 px-3.5 py-2.5 transition-colors ${
                        isCurrent ? 'bg-white/[0.10]' : 'hover:bg-white/[0.06]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleActivateItem(item)}
                        disabled={isBusy}
                        className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/30">
                          {item.coverUrl ? (
                            <img
                              src={item.coverUrl}
                              alt={item.title}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-white/[0.05]">
                              <CategoryIcon category={item.category} />
                            </div>
                          )}
                          {isBusy && (
                            <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                              <Loader2 className="h-4 w-4 animate-spin text-white" />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="font-display text-sm font-semibold text-white truncate">
                              {item.title}
                            </p>
                            {item.isLive && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-rose-200">
                                <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                                Live
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#9CA3AF]">
                            <span className="truncate">{item.subtitle}</span>
                            {item.meta && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{item.meta}</span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Source Badge */}
                        <span
                          className={`hidden sm:inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.accentClass}`}
                        >
                          {badge.label}
                        </span>
                      </button>

                      {/* Mobile compact source badge + actions */}
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`sm:hidden inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.accentClass}`}
                        >
                          {badge.label}
                        </span>

                        {item.station && onToggleFavoriteStation && (
                          <button
                            type="button"
                            onClick={() => onToggleFavoriteStation(item.station!)}
                            aria-label={
                              isFavStation
                                ? `Remove ${item.title} from favourites`
                                : `Save ${item.title} to favourites`
                            }
                            className={`flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10 ${
                              isFavStation ? 'text-rose-400' : 'text-[#9CA3AF]'
                            }`}
                          >
                            <Heart className={`h-4 w-4 ${isFavStation ? 'fill-current' : ''}`} />
                          </button>
                        )}

                        {item.track && !item.isLive && onAddToQueue && (
                          <button
                            type="button"
                            onClick={() => onAddToQueue(item.track!)}
                            aria-label={`Add ${item.title} to queue`}
                            className="flex h-11 w-11 items-center justify-center rounded-full text-[#9CA3AF] hover:bg-white/10 hover:text-white"
                          >
                            <ListPlus className="h-4 w-4" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleActivateItem(item)}
                          aria-label={`Play ${item.title}`}
                          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white hover:text-[#070709] transition-colors"
                        >
                          <Play className="h-4 w-4 translate-x-[1px] fill-current" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          {/* No Results Empty State */}
          {!isSearchingRemote && visibleGroups.length === 0 && (
            <div className="rounded-3xl border border-white/12 bg-white/[0.04] p-6 sm:p-8 text-center space-y-3">
              <p className="font-display text-base font-bold text-white">
                No results for “{debouncedQuery}”
              </p>
              <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
                Check the spelling, try fewer words, or connect additional streaming services and network servers in Settings → Sources.
              </p>
              {onOpenSourcesSettings && (
                <button
                  type="button"
                  onClick={onOpenSourcesSettings}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-4 text-xs font-semibold text-[#070709] hover:bg-white/90"
                >
                  <Settings className="h-4 w-4" />
                  <span>Open Settings → Sources</span>
                </button>
              )}
            </div>
          )}

          {/* Disconnected Sources Hint */}
          {disconnectedSources.length > 0 && onOpenSourcesSettings && (
            <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[#9CA3AF]">
                Not searching{' '}
                <span className="text-white font-medium">
                  {disconnectedSources.map((s) => s.label).join(', ')}
                </span>{' '}
                because those sources are not connected yet.
              </p>
              <button
                type="button"
                onClick={onOpenSourcesSettings}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white hover:bg-white/[0.12]"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Settings → Sources</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
