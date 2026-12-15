import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  CloudDownload,
  Cpu,
  Disc3,
  FileAudio,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  ListMusic,
  Loader2,
  Music2,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Server,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UploadCloud,
  Users,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import cobaltHorizonCover from '../assets/images/album_cobalt_horizon_1795936405558.webp';
import type { SpotifyAdapterStatus } from '../audio/SpotifyAdapter';
import {
  type FavoriteTrackEntry,
  getFavoritePlayability,
  getFavoriteSourceLabel,
  relinkFavoriteTrack,
} from '../services/favoritesService';
import type { SavedLocalFolderRecord } from '../services/localFolderHandleService';
import {
  MIN_ACCEPTABLE_ARTWORK_PX,
  TARGET_HD_ARTWORK_PX,
} from '../services/metadataEnrichmentService';
import {
  canPinTrackOffline,
  formatOfflineBytes,
  type OfflineStorageOverview,
} from '../services/offlineCacheService';
import { getStationFallbackCover, stationToTrack } from '../services/radioBrowserService';
import type { SpotifyConfigInfo } from '../services/spotifyService';
import type {
  FolderImportSummary,
  ListeningHistoryEntry,
  RadioStation,
  SavedPlaylist,
  SpotifyDevice,
  SpotifyUserProfile,
  StreamingQualityTier,
  Track,
  UPnPServer,
} from '../types/media';
import type { AlbumGroup } from '../utils/albumGrouping';
import { getSupportedAudioFormatsMatrix } from '../utils/audioFileAnalyzer';
import {
  extractCodecLabel,
  extractEffectiveBitrateKbps,
  formatBitrateKbps,
  formatDepthAndSampleRate,
  formatUnifiedTrackSignalLine,
} from '../utils/audioSpecFormatter';
import { formatTime } from '../utils/lrcParser';
import { attachCollectionToTracks } from '../utils/playbackCollection';
import { SpotifyBrowserPanel } from './SpotifyBrowserPanel';
import { StreamingBrandLogo } from './StreamingBrandLogo';
import { AlphabetScrubber } from './collection/AlphabetScrubber';
import { CollectionAlbumCard } from './collection/CollectionAlbumCard';
import { CollectionArtistsView } from './collection/CollectionArtistsView';
import { CollectionFilterSheet } from './collection/CollectionFilterSheet';
import { YouTubeBrowserPanel } from './collection/YouTubeBrowserPanel';
import {
  countActiveCollectionFilters,
  formatAlbumQualityBadge,
  getAlphabetBucket,
  selectCollectionAlbums,
  type CollectionLocationFilter,
  type CollectionQualityFilter,
  type CollectionSortOrder,
  type CollectionTab,
} from './collection/collectionFilters';

export type { CollectionLocationFilter, CollectionQualityFilter, CollectionSortOrder, CollectionTab };

type LegacySourceFilter =
  | 'favourites'
  | 'all'
  | 'local'
  | 'offline'
  | 'upnp'
  | 'streaming'
  | 'spotify'
  | 'apple-music'
  | 'deezer'
  | 'amazon-music';

type FavoritesSubFilter = 'all' | 'radio' | 'mixes' | 'spoken' | 'spotify' | 'local-upnp';
type DisplayMode = 'albums' | 'tracks';

export interface LibraryViewProps {
  tracks: Track[];
  playlists: SavedPlaylist[];
  history: ListeningHistoryEntry[];
  currentTrackId: string;
  folderImportSummary: FolderImportSummary | null;
  isImportingFolder: boolean;
  initialSourceFilter?: LegacySourceFilter;
  /** Optional initial Collection tab ('albums' | 'artists' | 'playlists' | 'mixes' | 'spotify'). */
  initialTab?: CollectionTab;
  /** Optional callback fired whenever the active Collection tab changes. */
  onActiveTabChange?: (tab: CollectionTab) => void;
  /** Optional initial Location filter ('all' | 'local' | 'upnp' | 'streaming'). */
  initialLocation?: 'all' | 'local' | 'upnp' | 'streaming';
  /** Embedded network servers panel (e.g. <UPnPNetworkView embedded />) rendered when Location = Network servers. */
  upnpPanel?: React.ReactNode;
  /** Embedded shows & mixes panel (e.g. <ShowsAndMixesView />) rendered in the Mixes tab. */
  mixesPanel?: React.ReactNode;
  /** Developer/owner flag: when false (public profile), unconfigured sources are hidden. */
  showUnconfiguredSources?: boolean;
  spotifyUser: SpotifyUserProfile | null;
  spotifyConfig: SpotifyConfigInfo | null;
  spotifySdkStatus: SpotifyAdapterStatus;
  spotifyDevices: SpotifyDevice[];
  activeSpotifyDeviceId: string | null;
  isSpotifyLoggingIn: boolean;
  isSpotifyRestoring?: boolean;
  spotifyAuthError: string | null;
  spotifySavedClientId?: string;
  onSpotifyLogin: (clientId?: string) => Promise<boolean | void>;
  onSpotifyLogout: () => Promise<void>;
  onRefreshSpotifyDevices: () => Promise<void>;
  onSelectSpotifyDevice: (deviceId: string | null) => void;
  onPlayTrack: (track: Track) => void;
  onPlayAlbum: (albumTracks: Track[], startIndex?: number) => void;
  onPlaySpotifyContext: (context: {
    uri: string;
    title: string;
    subtitle: string;
    coverUrl: string;
    type: 'playlist' | 'album' | 'artist';
    startOffsetUri?: string;
  }) => void;
  onPrepareSpotifyGesture?: () => void;
  onAddToQueue: (track: Track) => void;
  onQueueAlbum: (albumTracks: Track[]) => void;
  onLoadPlaylist: (playlist: SavedPlaylist) => void;
  onDeletePlaylist: (id: string) => void;
  onTriggerFilePicker: () => void;
  onTriggerFolderPicker: () => void;
  savedFolderHandles?: SavedLocalFolderRecord[];
  connectedFolderIds?: string[];
  reconnectingFolderId?: string | null;
  onReconnectSavedFolder?: (folderId: string) => void;
  onRemoveSavedFolder?: (folderId: string) => void;
  pinnedTrackIds?: Set<string>;
  pinningTrackIds?: Set<string>;
  offlineStorage?: OfflineStorageOverview;
  isOnline?: boolean;
  onTogglePinTrack?: (track: Track) => void;
  onPinAlbum?: (albumTracks: Track[]) => void;
  onClearOfflineCache?: () => void;
  favoriteTracks?: FavoriteTrackEntry[];
  favoriteStations?: RadioStation[];
  isFavoriteTrack?: (track: Track) => boolean;
  onToggleFavoriteTrack?: (track: Track) => void;
  onToggleFavoriteStation?: (station: RadioStation) => void;
  onPlayFavoriteEntry?: (entry: FavoriteTrackEntry) => void;
  upnpServers?: UPnPServer[];
  absConnected?: boolean;
  preferredStreamingQuality?: StreamingQualityTier;
  onOpenPodcastsTab?: () => void;
}

function mapLegacySourceToLocation(
  legacy?: LegacySourceFilter
): CollectionLocationFilter | null {
  if (!legacy) return null;
  if (legacy === 'all' || legacy === 'local' || legacy === 'upnp' || legacy === 'streaming') {
    return legacy;
  }
  if (
    legacy === 'spotify' ||
    legacy === 'apple-music' ||
    legacy === 'deezer' ||
    legacy === 'amazon-music'
  ) {
    return 'streaming';
  }
  return 'all';
}

export const LibraryView = memo(function LibraryView({
  tracks,
  playlists,
  history,
  currentTrackId,
  folderImportSummary,
  isImportingFolder,
  initialSourceFilter,
  initialTab,
  onActiveTabChange,
  initialLocation,
  upnpPanel,
  mixesPanel,
  showUnconfiguredSources = false,
  spotifyUser,
  spotifyConfig,
  spotifySdkStatus,
  spotifyDevices,
  activeSpotifyDeviceId,
  isSpotifyLoggingIn,
  isSpotifyRestoring,
  spotifyAuthError,
  spotifySavedClientId,
  onSpotifyLogin,
  onSpotifyLogout,
  onRefreshSpotifyDevices,
  onSelectSpotifyDevice,
  onPlayTrack,
  onPlayAlbum,
  onPlaySpotifyContext,
  onPrepareSpotifyGesture,
  onAddToQueue,
  onQueueAlbum,
  onLoadPlaylist,
  onDeletePlaylist,
  onTriggerFilePicker,
  onTriggerFolderPicker,
  savedFolderHandles = [],
  connectedFolderIds = [],
  reconnectingFolderId = null,
  onReconnectSavedFolder,
  onRemoveSavedFolder,
  pinnedTrackIds,
  pinningTrackIds,
  offlineStorage,
  isOnline = true,
  onTogglePinTrack,
  onPinAlbum,
  onClearOfflineCache,
  favoriteTracks = [],
  favoriteStations = [],
  isFavoriteTrack,
  onToggleFavoriteTrack,
  onToggleFavoriteStation,
  onPlayFavoriteEntry,
  upnpServers = [],
  absConnected = false,
  preferredStreamingQuality = 'best',
  onOpenPodcastsTab,
}: LibraryViewProps) {
  const [activeTab, setActiveTab] = useState<CollectionTab>(initialTab ?? 'albums');
  const [location, setLocation] = useState<CollectionLocationFilter>(
    initialLocation ?? mapLegacySourceToLocation(initialSourceFilter) ?? 'all'
  );
  const [quality, setQuality] = useState<CollectionQualityFilter>('all');
  const [downloadedOnly, setDownloadedOnly] = useState<boolean>(
    initialSourceFilter === 'offline'
  );
  const [sort, setSort] = useState<CollectionSortOrder>('recently-added');
  const [showFavouritesView, setShowFavouritesView] = useState<boolean>(
    initialSourceFilter === 'favourites'
  );
  const [favoritesSubFilter, setFavoritesSubFilter] = useState<FavoritesSubFilter>('all');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('albums');
  const [selectedAlbumKey, setSelectedAlbumKey] = useState<string | null>(null);
  const [selectedArtistKey, setSelectedArtistKey] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [showFormatMatrix, setShowFormatMatrix] = useState(false);
  const [showSkippedDetails, setShowSkippedDetails] = useState(false);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onActiveTabChange?.(activeTab);
  }, [activeTab, onActiveTabChange]);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
      setShowFavouritesView(false);
      setSelectedAlbumKey(null);
      setSelectedArtistKey(null);
    }
  }, [initialTab]);

  useEffect(() => {
    if (initialLocation) {
      setLocation(initialLocation);
      setShowFavouritesView(false);
      setSelectedAlbumKey(null);
    }
  }, [initialLocation]);

  useEffect(() => {
    if (!initialSourceFilter) return;
    if (initialSourceFilter === 'favourites') {
      setShowFavouritesView(true);
      setSelectedAlbumKey(null);
      return;
    }
    setShowFavouritesView(false);
    if (initialSourceFilter === 'spotify') {
      setActiveTab('spotify');
      setDownloadedOnly(false);
      setLocation('all');
      setSelectedAlbumKey(null);
      return;
    }
    if (initialSourceFilter === 'offline') {
      setDownloadedOnly(true);
      setLocation('all');
    } else {
      setDownloadedOnly(false);
      setLocation(mapLegacySourceToLocation(initialSourceFilter) ?? 'all');
    }
    setSelectedAlbumKey(null);
  }, [initialSourceFilter]);

  const supportedFormats = useMemo(() => getSupportedAudioFormatsMatrix(), []);
  const pinnedIds = useMemo(() => pinnedTrackIds ?? new Set<string>(), [pinnedTrackIds]);
  const pinningIds = useMemo(() => pinningTrackIds ?? new Set<string>(), [pinningTrackIds]);
  const totalFavoritesCount = favoriteStations.length + favoriteTracks.length;
  const remoteUpnpServers = useMemo(
    () => upnpServers.filter((s) => s.id !== 'upnp-local-drive'),
    [upnpServers]
  );

  const resolvedFavoriteTracks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return favoriteTracks
      .map((entry) => {
        const resolvedTrack = relinkFavoriteTrack(
          entry,
          tracks,
          upnpServers,
          cobaltHorizonCover
        );
        const playability = getFavoritePlayability(resolvedTrack, pinnedIds, {
          spotifyConnected: Boolean(spotifyUser),
          absConnected,
        });
        return { entry, resolvedTrack, playability };
      })
      .filter(({ resolvedTrack }) => {
        if (!q) return true;
        return (
          resolvedTrack.title.toLowerCase().includes(q) ||
          resolvedTrack.artist.toLowerCase().includes(q) ||
          resolvedTrack.album.toLowerCase().includes(q) ||
          getFavoriteSourceLabel(resolvedTrack).toLowerCase().includes(q)
        );
      });
  }, [absConnected, favoriteTracks, pinnedIds, query, spotifyUser, tracks, upnpServers]);

  const filteredFavoriteStations = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return favoriteStations;
    return favoriteStations.filter(
      (st) =>
        st.name.toLowerCase().includes(q) ||
        st.country.toLowerCase().includes(q) ||
        st.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [favoriteStations, query]);

  const { filteredTracks, albums, artists } = useMemo(
    () =>
      selectCollectionAlbums(
        tracks,
        { location, quality, downloadedOnly, sort, query },
        { upnpServers, pinnedIds }
      ),
    [tracks, location, quality, downloadedOnly, sort, query, upnpServers, pinnedIds]
  );

  const activeAlbum: AlbumGroup | null = useMemo(() => {
    if (!selectedAlbumKey) return null;
    return albums.find((a) => a.key === selectedAlbumKey) ?? null;
  }, [albums, selectedAlbumKey]);

  const activeFilterCount = useMemo(
    () => countActiveCollectionFilters({ location, quality, downloadedOnly }),
    [location, quality, downloadedOnly]
  );

  const handleResetFilters = useCallback(() => {
    setLocation('all');
    setQuality('all');
    setDownloadedOnly(false);
    setQuery('');
    setSelectedAlbumKey(null);
  }, []);

  const scrubberLetters = useMemo(() => {
    const items =
      activeTab === 'albums'
        ? albums.map((a) => getAlphabetBucket(a.album))
        : activeTab === 'artists'
          ? artists.map((a) => getAlphabetBucket(a.name))
          : [];
    const unique = Array.from(new Set(items));
    return unique.sort((a, b) => {
      if (a === '#') return 1;
      if (b === '#') return -1;
      return a.localeCompare(b, 'en-GB');
    });
  }, [activeTab, albums, artists]);

  const handleScrubLetter = useCallback(
    (letter: string) => {
      if (activeTab === 'albums' && sort === 'recently-added') {
        setSort('a-z');
      }
      window.requestAnimationFrame(() => {
        const target = gridContainerRef.current?.querySelector<HTMLElement>(
          `[data-letter="${letter}"]`
        );
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },
    [activeTab, sort]
  );

  const showScrubber =
    !showFavouritesView &&
    location !== 'upnp' &&
    ((activeTab === 'albums' && displayMode === 'albums' && !activeAlbum && albums.length >= 6) ||
      (activeTab === 'artists' && !selectedArtistKey && artists.length >= 6));

  const fallbackMixTracks = useMemo(
    () =>
      tracks.filter(
        (t) => t.source === 'mixcloud' || t.source === 'soundcloud'
      ),
    [tracks]
  );

  const [youtubeConfigured, setYoutubeConfigured] = useState(true);
  const canShowSpotifyTab = Boolean(
    spotifyUser || spotifyConfig?.hasEnvClientId || showUnconfiguredSources
  );
  const canShowYouTubeTab = youtubeConfigured || showUnconfiguredSources;

  const collectionTabs: {
    id: CollectionTab;
    label: string;
    icon?: React.ComponentType<{ className?: string }>;
    brand?: 'spotify';
    count?: number;
  }[] = [
    { id: 'albums', label: 'Albums', icon: Disc3, count: albums.length },
    { id: 'artists', label: 'Artists', icon: Users, count: artists.length },
    { id: 'playlists', label: 'Playlists', icon: ListMusic, count: playlists.length },
    { id: 'mixes', label: 'Mixes', icon: Sparkles },
    ...(canShowSpotifyTab ? [{ id: 'spotify' as const, label: 'Spotify', brand: 'spotify' as const }] : []),
    ...(canShowYouTubeTab ? [{ id: 'youtube' as const, label: 'YouTube', icon: Video }] : []),
  ];

  const showFilterControls =
    !showFavouritesView && (activeTab === 'albums' || activeTab === 'artists');

  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6 pt-5 sm:pt-6 pb-12 space-y-6 sm:space-y-7">
      {/* Header + Search & Import Controls */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white text-balance">
              Collection
            </h1>
            <p className="hidden sm:block mt-1 max-w-3xl text-sm text-[#9CA3AF]">
              Your music across this device, network servers and streaming services — inspect true bitrates and auto-upgrade artwork to {TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX} HD.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onTriggerFolderPicker}
              disabled={isImportingFolder}
              className="hidden sm:inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <FolderPlus className="h-4 w-4" />
              <span>{isImportingFolder ? 'Scanning folder…' : 'Mount folder'}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onTriggerFilePicker}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white text-[#070709] sm:bg-white/[0.08] sm:border sm:border-white/15 px-4 py-2 text-xs sm:text-sm font-semibold sm:font-medium sm:text-white hover:bg-white/90 sm:hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
            >
              <FileAudio className="h-4 w-4" />
              <span>Import files</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setShowFormatMatrix((prev) => !prev)}
              className={`hidden sm:inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                showFormatMatrix
                  ? 'bg-white text-[#070709] border-white'
                  : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
              }`}
            >
              <Cpu className="h-4 w-4" />
              <span>Formats</span>
            </motion.button>
          </div>
        </div>

        {/* Primary Tabs: Albums · Artists · Playlists · Mixes (+ Favourites shortcut) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Collection sections"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full py-0.5"
          >
            {collectionTabs.map((tab) => {
              const Icon = tab.icon;
              const isSelected = !showFavouritesView && activeTab === tab.id;
              const isSpotifyTab = tab.id === 'spotify';
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setShowFavouritesView(false);
                    setSelectedAlbumKey(null);
                    setSelectedArtistKey(null);
                  }}
                  className={`inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap shrink-0 rounded-full border px-4 py-2 text-xs sm:text-sm font-semibold transition-colors ${
                    isSelected
                      ? isSpotifyTab
                        ? 'bg-[#1DB954] border-[#1DB954] text-[#04140A]'
                        : 'bg-white border-white text-[#070709]'
                      : isSpotifyTab
                        ? 'bg-[#1DB954]/10 border-[#1DB954]/30 text-white hover:bg-[#1DB954]/20'
                        : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/[0.12] hover:text-white'
                  }`}
                >
                  {tab.brand === 'spotify' ? (
                    <StreamingBrandLogo
                      brand="spotify"
                      size="sm"
                      className={isSelected ? 'brightness-0' : ''}
                    />
                  ) : (
                    Icon && <Icon className="h-4 w-4" />
                  )}
                  <span>{tab.label}</span>
                  {isSpotifyTab && spotifyUser && (
                    <span
                      aria-label="Connected"
                      className={`h-1.5 w-1.5 rounded-full ${
                        isSelected ? 'bg-[#04140A]' : 'bg-[#1DB954]'
                      }`}
                    />
                  )}
                  {typeof tab.count === 'number' && tab.count > 0 && (
                    <span
                      className={`font-mono-tabular text-[11px] ${
                        isSelected ? 'text-[#070709]/70' : 'text-[#9CA3AF]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}

            {(totalFavoritesCount > 0 || showFavouritesView) && (
              <button
                type="button"
                role="tab"
                aria-selected={showFavouritesView}
                onClick={() => {
                  setShowFavouritesView(true);
                  setSelectedAlbumKey(null);
                }}
                className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-full border px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors ${
                  showFavouritesView
                    ? 'bg-rose-500 border-rose-400 text-white'
                    : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                <Heart className={`h-3.5 w-3.5 ${showFavouritesView ? 'fill-current' : ''}`} />
                <span>Favourites</span>
                {totalFavoritesCount > 0 && (
                  <span className="font-mono-tabular text-[11px] opacity-80">
                    {totalFavoritesCount}
                  </span>
                )}
              </button>
            )}
          </div>

          {/* Inline Search Input */}
          {activeTab !== 'mixes' && activeTab !== 'spotify' && (
            <div className="relative w-full sm:w-64 lg:w-72 shrink-0">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter collection…"
                aria-label="Filter collection"
                className="min-h-[44px] w-full rounded-full bg-white/[0.06] border border-white/15 pl-10 pr-4 py-2 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
              />
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Playable Audio Format, Bitrate & Artwork Resolution Matrix */}
      {showFormatMatrix && (
        <section
          aria-label="Playable Audio Formats and Bitrate Compatibility"
          className="tvos-glass rounded-3xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Web Audio Format Matrix &amp; High-Res Cover Art Criteria
              </h2>
              <p className="mt-0.5 text-xs text-[#9CA3AF]">
                Binary header inspection (`fLaC` STREAMINFO &amp; Vorbis Comments, `RIFF/WAVE`, `ID3/MPEG`, `OggS`, `ftyp`) + automatic high-resolution cover art verification (minimum {MIN_ACCEPTABLE_ARTWORK_PX}×{MIN_ACCEPTABLE_ARTWORK_PX} px, auto-upgraded to {TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX} px).
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 font-mono-tabular text-xs font-medium text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                Min cover: {MIN_ACCEPTABLE_ARTWORK_PX}×{MIN_ACCEPTABLE_ARTWORK_PX}px ({TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX} HD target)
              </span>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
            {supportedFormats.map((spec) => (
              <div
                key={spec.ext}
                className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-sm font-bold text-white">
                    .{spec.ext}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      spec.category === 'Lossless Hi-Res' ||
                      spec.category === 'Uncompressed PCM'
                        ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                        : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                    }`}
                  >
                    {spec.category}
                  </span>
                </div>
                <p className="text-xs font-medium text-white/85 truncate">{spec.name}</p>
                <div className="pt-1 border-t border-white/10 space-y-0.5 font-mono-tabular text-[11px] text-[#9CA3AF]">
                  <p>Bitrate: {spec.typicalBitrate}</p>
                  <p>Max Res: {spec.maxResolution}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-sky-500/10 border border-sky-400/25 p-3.5 text-xs text-sky-100/90 flex items-start gap-3">
            <ImageIcon className="h-4 w-4 shrink-0 text-sky-300 mt-0.5" />
            <div>
              <span className="font-semibold text-white">
                Album artwork resolution criteria ({MIN_ACCEPTABLE_ARTWORK_PX}×{MIN_ACCEPTABLE_ARTWORK_PX} px minimum):{' '}
              </span>
              Local folder thumbnails smaller than {MIN_ACCEPTABLE_ARTWORK_PX}×{MIN_ACCEPTABLE_ARTWORK_PX} px are automatically upgraded to {TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX} px master covers from Apple Music / iTunes, Deezer Public Catalogue, and the MusicBrainz Cover Art Archive.
            </div>
          </div>
        </section>
      )}

      {/* Latest Mounted Computer Folder & Bitrate Analysis Report */}
      {folderImportSummary && activeTab === 'albums' && !showFavouritesView && (
        <section
          aria-label="Mounted Folder Bitrate Summary"
          className="tvos-glass rounded-3xl p-5 sm:p-6 space-y-4 border border-white/15"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/[0.09] border border-white/15">
                <HardDrive className="h-5 w-5 text-white" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base sm:text-lg font-bold text-white">
                    Mounted folder: {folderImportSummary.rootFolderName}
                  </h2>
                  <span className="rounded-full bg-emerald-500/20 border border-emerald-400/35 px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-emerald-200">
                    {folderImportSummary.albumsDetected ?? albums.length}{' '}
                    {(folderImportSummary.albumsDetected ?? albums.length) === 1
                      ? 'album'
                      : 'albums'}{' '}
                    · {folderImportSummary.playableTracksImported} tracks verified
                  </span>
                  {(folderImportSummary.highResCoversUpgraded ?? 0) > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 border border-sky-400/35 px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-sky-200">
                      <Sparkles className="h-3 w-3" />
                      <span>
                        {folderImportSummary.highResCoversUpgraded} HD covers ({TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX})
                      </span>
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#9CA3AF]">
                  Average bitrate:{' '}
                  <span className="font-mono-tabular text-white font-medium">
                    {folderImportSummary.averageBitrateKbps.toLocaleString()} kbps
                  </span>{' '}
                  · {folderImportSummary.losslessCount} lossless / {folderImportSummary.lossyCount} lossy
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {folderImportSummary.formatBreakdown.map((fb) => (
                <span
                  key={fb.format}
                  className="rounded-full bg-white/[0.07] border border-white/15 px-3 py-1 font-mono-tabular text-xs text-white"
                >
                  {fb.format}: {fb.count} ({fb.avgBitrateKbps.toLocaleString()} kbps avg)
                </span>
              ))}

              {folderImportSummary.skippedAudioFiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSkippedDetails((prev) => !prev)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-400/30 px-3 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/25 transition-colors"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>
                    {folderImportSummary.skippedAudioFiles.length} unsupported{' '}
                    {folderImportSummary.skippedAudioFiles.length === 1 ? 'codec' : 'codecs'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {showSkippedDetails && folderImportSummary.skippedAudioFiles.length > 0 && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/25 p-4 space-y-2">
              <div className="max-h-28 overflow-y-auto space-y-1 pr-2 font-mono-tabular text-[11px] text-amber-100/85">
                {folderImportSummary.skippedAudioFiles.map((sk, idx) => (
                  <p key={`${sk.fileName}-${idx}`} className="truncate">
                    • {sk.fileName} — {sk.reason}
                  </p>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Persistent Local Library Handles — 1-Tap Reconnect */}
      {savedFolderHandles.length > 0 && onReconnectSavedFolder && activeTab === 'albums' && !showFavouritesView && (
        <section
          aria-label="Saved Local Music Folders"
          className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-5 border border-white/15 space-y-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <FolderOpen className="h-4 w-4 shrink-0 text-white/80" />
            <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
              Saved local folders
            </h2>
            <span className="font-mono-tabular text-xs text-[#9CA3AF]">
              · 1-tap reconnect
            </span>
          </div>

          <div className="divide-y divide-white/[0.08]">
            {savedFolderHandles.map((folder) => {
              const isConnected = connectedFolderIds.includes(folder.id);
              const isReconnecting = reconnectingFolderId === folder.id;
              return (
                <div
                  key={folder.id}
                  className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate">{folder.name}</p>
                    <p className="font-mono-tabular text-xs text-[#9CA3AF] truncate">
                      {folder.trackCount} {folder.trackCount === 1 ? 'track' : 'tracks'}
                      {isConnected ? ' · Connected in this session' : ' · Ready to reconnect'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onReconnectSavedFolder(folder.id)}
                      disabled={isReconnecting || isImportingFolder}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
                        isConnected
                          ? 'bg-white/[0.08] border border-white/15 text-white hover:bg-white/15'
                          : 'bg-white text-[#070709] hover:bg-white/90'
                      }`}
                    >
                      {isReconnecting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {isReconnecting
                          ? 'Reconnecting…'
                          : isConnected
                            ? 'Rescan folder'
                            : 'Reconnect folder'}
                      </span>
                    </button>

                    {onRemoveSavedFolder && (
                      <button
                        type="button"
                        onClick={() => onRemoveSavedFolder(folder.id)}
                        aria-label={`Remove saved folder ${folder.name}`}
                        title="Forget saved folder"
                        className="verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white transition-colors"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Offline Storage Meter */}
      {offlineStorage && (offlineStorage.count > 0 || downloadedOnly || !isOnline) && activeTab === 'albums' && !showFavouritesView && (
        <section
          aria-label="Offline Storage Meter"
          className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-5 border border-white/15 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/[0.08] border border-white/15">
                {isOnline ? (
                  <CloudDownload className="h-4 w-4 text-emerald-300" />
                ) : (
                  <WifiOff className="h-4 w-4 text-amber-300" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <h2 className="font-display text-sm sm:text-base font-bold text-white">
                    Offline audio storage
                  </h2>
                  {!isOnline && (
                    <span className="text-xs font-semibold text-amber-300">
                      · Offline mode active
                    </span>
                  )}
                </div>
                <p className="font-mono-tabular text-xs text-[#9CA3AF]">
                  {offlineStorage.count} {offlineStorage.count === 1 ? 'track' : 'tracks'} available offline ·{' '}
                  <span className="text-white font-medium">
                    {formatOfflineBytes(offlineStorage.estimatedBytes)}
                  </span>
                  {offlineStorage.quotaBytes
                    ? ` used of ${formatOfflineBytes(offlineStorage.quotaBytes)} browser quota`
                    : ' cached locally'}
                </p>
              </div>
            </div>

            {offlineStorage.count > 0 && onClearOfflineCache && (
              <button
                type="button"
                onClick={onClearOfflineCache}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-[#D1D5DB] hover:bg-white/15 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear offline cache</span>
              </button>
            )}
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-emerald-400 transition-[width] duration-300"
              style={{
                width: `${
                  offlineStorage.count === 0
                    ? 0
                    : Math.max(
                        2,
                        offlineStorage.usagePercent ??
                          Math.min(100, (offlineStorage.estimatedBytes / (500 * 1024 * 1024)) * 100)
                      )
                }%`,
              }}
            />
          </div>
        </section>
      )}

      {/* Filter Bar (Desktop) & Compact Filter Bar + Bottom Sheet Trigger (Mobile) */}
      {showFilterControls && (
        <>
          {/* Mobile Compact Toolbar */}
          <div className="flex sm:hidden items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              onClick={() => setIsFilterSheetOpen(true)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeFilterCount > 0
                  ? 'bg-white border-white text-[#070709]'
                  : 'bg-white/[0.08] border-white/15 text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#070709] px-1.5 font-mono-tabular text-[10px] font-bold text-white">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                setSort((prev) => (prev === 'recently-added' ? 'a-z' : 'recently-added'))
              }
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/15 px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0"
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-[#9CA3AF]" />
              <span>{sort === 'recently-added' ? 'Recently added' : sort === 'a-z' ? 'A–Z' : 'Artist A–Z'}</span>
            </button>

            <button
              type="button"
              onClick={() => setDownloadedOnly((prev) => !prev)}
              aria-pressed={downloadedOnly}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                downloadedOnly
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200 font-semibold'
                  : 'bg-white/[0.06] border-white/15 text-[#D1D5DB]'
              }`}
            >
              <CloudDownload className="h-3.5 w-3.5" />
              <span>Downloaded</span>
            </button>

            {location === 'upnp' && (
              <button
                type="button"
                onClick={() => setLocation('all')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/15 border border-white/25 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
              >
                <Server className="h-3.5 w-3.5" />
                <span>Network servers</span>
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {location === 'streaming' && (
              <button
                type="button"
                onClick={() => setLocation('all')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#1DB954]/20 border border-[#1DB954]/40 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#1DB954]" />
                <span>Spotify &amp; streaming</span>
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Desktop Filter Bar */}
          <div className="hidden sm:flex flex-col gap-3 rounded-3xl bg-white/[0.03] border border-white/10 p-3.5">
            {/* Row 1: Location pills + Sort / View mode */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF] mr-1">
                  Location
                </span>
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'local', label: 'This device', icon: HardDrive },
                    { id: 'upnp', label: 'Network servers', icon: Server },
                    { id: 'streaming', label: 'Spotify & streaming', icon: Sparkles },
                  ] as {
                    id: CollectionLocationFilter;
                    label: string;
                    icon?: React.ComponentType<{ className?: string }>;
                  }[]
                ).map((item) => {
                  const Icon = item.icon;
                  const active = location === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setLocation(item.id);
                        setSelectedAlbumKey(null);
                      }}
                      aria-pressed={active}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white border-white text-[#070709] font-semibold'
                          : 'bg-white/[0.05] border-white/10 text-[#D1D5DB] hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {Icon && <Icon className="h-3.5 w-3.5" />}
                      <span>{item.label}</span>
                    </button>
                  );
                })}

                {remoteUpnpServers.map((srv) => {
                  const srvId: CollectionLocationFilter = `server:${srv.id}`;
                  const active = location === srvId;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => {
                        setLocation(srvId);
                        setSelectedAlbumKey(null);
                      }}
                      aria-pressed={active}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white border-white text-[#070709] font-semibold'
                          : 'bg-white/[0.04] border-white/10 text-[#9CA3AF] hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Server className="h-3 w-3 opacity-80" />
                      <span>{srv.name}</span>
                    </button>
                  );
                })}
              </div>

              {/* Sort Toggle (Recently added / A–Z one tap away) */}
              {location !== 'upnp' && (
                <div className="flex items-center gap-2">
                  <div
                    role="group"
                    aria-label="Sort order"
                    className="flex items-center gap-1 rounded-full bg-black/40 border border-white/10 p-1"
                  >
                    {(
                      [
                        { id: 'recently-added', label: 'Recently added' },
                        { id: 'a-z', label: 'A–Z' },
                        { id: 'artist', label: 'Artist' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSort(opt.id)}
                        aria-pressed={sort === opt.id}
                        className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          sort === opt.id
                            ? 'bg-white text-[#070709]'
                            : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Row 2: Quality + Downloaded + Albums/Tracks toggle */}
            {location !== 'upnp' && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF] mr-1">
                    Quality
                  </span>
                  {(
                    [
                      { id: 'all', label: 'Any' },
                      { id: 'hi-res', label: 'Hi-Res' },
                      { id: 'lossless', label: 'Lossless' },
                      { id: 'lossy', label: 'Lossy' },
                    ] as const
                  ).map((qOpt) => {
                    const active = quality === qOpt.id;
                    return (
                      <button
                        key={qOpt.id}
                        type="button"
                        onClick={() => setQuality(qOpt.id)}
                        aria-pressed={active}
                        className={`inline-flex min-h-[34px] items-center rounded-full border px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white border-white text-[#070709] font-semibold'
                            : 'bg-white/[0.05] border-white/10 text-[#D1D5DB] hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {qOpt.label}
                      </button>
                    );
                  })}

                  <span aria-hidden="true" className="mx-1 h-4 w-px bg-white/15" />

                  <button
                    type="button"
                    onClick={() => setDownloadedOnly((prev) => !prev)}
                    aria-pressed={downloadedOnly}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      downloadedOnly
                        ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200 font-semibold'
                        : 'bg-white/[0.05] border-white/10 text-[#D1D5DB] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <CloudDownload className="h-3.5 w-3.5" />
                    <span>Downloaded</span>
                  </button>

                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="ml-1 text-xs font-medium text-[#9CA3AF] hover:text-white underline underline-offset-2"
                    >
                      Clear filters
                    </button>
                  )}
                </div>

                {activeTab === 'albums' && (
                  <div className="flex items-center gap-1 rounded-full bg-white/[0.04] border border-white/10 p-1">
                    <button
                      type="button"
                      onClick={() => setDisplayMode('albums')}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                        displayMode === 'albums'
                          ? 'bg-white text-[#070709]'
                          : 'text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                      <span>Albums ({albums.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDisplayMode('tracks');
                        setSelectedAlbumKey(null);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                        displayMode === 'tracks'
                          ? 'bg-white text-[#070709]'
                          : 'text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      <ListMusic className="h-3.5 w-3.5" />
                      <span>Tracks ({filteredTracks.length})</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* MAIN CONTENT AREA */}
      <div ref={gridContainerRef} className={showScrubber ? 'pr-6 sm:pr-0' : undefined}>
        {showFavouritesView ? (
          /* Unified Favourites View */
          (() => {
            const mixesCount = resolvedFavoriteTracks.filter(
              ({ resolvedTrack }) =>
                resolvedTrack.source === 'mixcloud' ||
                resolvedTrack.source === 'soundcloud' ||
                resolvedTrack.source === 'youtube-music'
            ).length;
            const spokenCount = resolvedFavoriteTracks.filter(
              ({ resolvedTrack }) =>
                resolvedTrack.source === 'podcast' || resolvedTrack.source === 'audiobook'
            ).length;
            const spotifyFavCount = resolvedFavoriteTracks.filter(
              ({ resolvedTrack }) => resolvedTrack.source === 'spotify'
            ).length;
            const localUpnpFavCount = resolvedFavoriteTracks.filter(
              ({ resolvedTrack }) =>
                resolvedTrack.source === 'local' || resolvedTrack.source === 'upnp'
            ).length;

            const subFilteredTracks = resolvedFavoriteTracks.filter(({ resolvedTrack }) => {
              if (favoritesSubFilter === 'all') return true;
              if (favoritesSubFilter === 'radio') return false;
              if (favoritesSubFilter === 'mixes') {
                return (
                  resolvedTrack.source === 'mixcloud' ||
                  resolvedTrack.source === 'soundcloud' ||
                  resolvedTrack.source === 'youtube-music'
                );
              }
              if (favoritesSubFilter === 'spoken') {
                return resolvedTrack.source === 'podcast' || resolvedTrack.source === 'audiobook';
              }
              if (favoritesSubFilter === 'spotify') return resolvedTrack.source === 'spotify';
              if (favoritesSubFilter === 'local-upnp') {
                return resolvedTrack.source === 'local' || resolvedTrack.source === 'upnp';
              }
              return true;
            });

            const showStations =
              (favoritesSubFilter === 'all' || favoritesSubFilter === 'radio') &&
              filteredFavoriteStations.length > 0;
            const totalVisibleFavs =
              subFilteredTracks.length + (showStations ? filteredFavoriteStations.length : 0);

            const favTabs: { id: FavoritesSubFilter; label: string; count: number }[] = [
              {
                id: 'all',
                label: 'All sources',
                count: resolvedFavoriteTracks.length + filteredFavoriteStations.length,
              },
              { id: 'radio', label: 'Radio', count: filteredFavoriteStations.length },
              { id: 'mixes', label: 'Mixes & YouTube', count: mixesCount },
              { id: 'spoken', label: 'Spoken word', count: spokenCount },
              { id: 'spotify', label: 'Spotify', count: spotifyFavCount },
              { id: 'local-upnp', label: 'This device & network', count: localUpnpFavCount },
            ];

            return (
              <section aria-label="Saved Favourites" className="space-y-4">
                {totalFavoritesCount > 0 && (
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full py-0.5">
                    {favTabs
                      .filter((t) => t.id === 'all' || t.count > 0)
                      .map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setFavoritesSubFilter(tab.id)}
                          className={`inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                            favoritesSubFilter === tab.id
                              ? 'bg-white border-white text-[#070709] font-semibold'
                              : 'bg-white/[0.04] border-white/10 text-[#9CA3AF] hover:text-white'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span className="font-mono-tabular opacity-75">{tab.count}</span>
                        </button>
                      ))}
                  </div>
                )}

                {totalVisibleFavs === 0 ? (
                  <div className="tvos-glass rounded-3xl p-10 sm:p-12 text-center space-y-3 border border-white/15">
                    <Heart className="mx-auto h-10 w-10 text-[#9CA3AF]" />
                    <h2 className="font-display text-xl font-semibold text-white">
                      {totalFavoritesCount === 0
                        ? 'No favourites saved yet'
                        : 'No matching favourites'}
                    </h2>
                    <p className="text-sm text-[#9CA3AF] max-w-md mx-auto">
                      Tap the Heart button on Now Playing, Radio, Mixes, Spoken word, or Collection tracks to keep everything you love in one place.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {subFilteredTracks.length > 0 && (
                      <div className="tvos-glass rounded-3xl border border-white/15 overflow-hidden">
                        <div className="divide-y divide-white/[0.07]">
                          {subFilteredTracks.map(({ entry, resolvedTrack, playability }) => {
                            const isPlayingNow = resolvedTrack.id === currentTrackId;
                            const sourceLabel = getFavoriteSourceLabel(resolvedTrack);
                            const statusNote =
                              playability === 'needs-folder-reconnect'
                                ? 'Reconnect saved folder or import file to play'
                                : playability === 'needs-spotify-auth'
                                  ? 'Connect Spotify to stream'
                                  : playability === 'needs-abs-auth'
                                    ? 'Connect Audiobookshelf to stream'
                                    : null;

                            const handlePrimaryAction = () => {
                              if (playability === 'needs-folder-reconnect') {
                                if (savedFolderHandles.length > 0 && onReconnectSavedFolder) {
                                  onReconnectSavedFolder(savedFolderHandles[0].id);
                                } else {
                                  onTriggerFilePicker();
                                }
                                return;
                              }
                              if (playability === 'needs-spotify-auth') {
                                setShowFavouritesView(false);
                                setLocation('streaming');
                                return;
                              }
                              if (playability === 'needs-abs-auth') {
                                onOpenPodcastsTab?.();
                                return;
                              }
                              if (onPlayFavoriteEntry) {
                                onPlayFavoriteEntry(entry);
                              } else {
                                onPlayTrack(resolvedTrack);
                              }
                            };

                            return (
                              <div
                                key={entry.key}
                                className={`flex items-center gap-3 sm:gap-4 px-4 py-3 transition-colors ${
                                  isPlayingNow ? 'bg-white/[0.10]' : 'hover:bg-white/[0.04]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={handlePrimaryAction}
                                  aria-label={`Play ${resolvedTrack.title}`}
                                  className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/40"
                                >
                                  {resolvedTrack.coverUrl ? (
                                    <img
                                      src={resolvedTrack.coverUrl}
                                      alt=""
                                      referrerPolicy="no-referrer"
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    <div className="flex h-full w-full items-center justify-center">
                                      <Disc3 className="h-5 w-5 text-white/40" />
                                    </div>
                                  )}
                                  <div
                                    className="hidden [@media(hover:hover)_and_(pointer:fine)]:flex absolute inset-0 items-center justify-center bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity"
                                  >
                                    <Play className="h-4 w-4 fill-white text-white" />
                                  </div>
                                </button>

                                <button
                                  type="button"
                                  onClick={handlePrimaryAction}
                                  className="min-w-0 flex-1 text-left"
                                >
                                  <p className="font-display text-sm sm:text-base font-semibold text-white truncate">
                                    {resolvedTrack.title}
                                  </p>
                                  <p className="text-xs text-[#9CA3AF] truncate">
                                    {resolvedTrack.artist} · {sourceLabel}
                                    {resolvedTrack.duration > 0
                                      ? ` · ${formatTime(resolvedTrack.duration)}`
                                      : ''}
                                    {statusNote ? ` · ${statusNote}` : ''}
                                  </p>
                                </button>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={handlePrimaryAction}
                                    aria-label={`Play ${resolvedTrack.title}`}
                                    className={`inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                      isPlayingNow
                                        ? 'bg-white text-[#070709]'
                                        : 'bg-white/10 text-white hover:bg-white/20'
                                    }`}
                                  >
                                    <Play className="h-3 w-3 fill-current" />
                                    <span>{isPlayingNow ? 'Playing' : 'Play'}</span>
                                  </button>

                                  {onToggleFavoriteTrack && (
                                    <button
                                      type="button"
                                      onClick={() => onToggleFavoriteTrack(resolvedTrack)}
                                      aria-label={`Remove ${resolvedTrack.title} from favourites`}
                                      aria-pressed={true}
                                      className="flex h-11 w-11 items-center justify-center rounded-full text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors"
                                    >
                                      <Heart className="h-4 w-4 fill-current" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {showStations && (
                      <div className="space-y-2.5">
                        <div className="flex items-center gap-2 px-1">
                          <Radio className="h-4 w-4 text-white/75" />
                          <h3 className="font-display text-sm font-semibold text-white/85">
                            Saved radio stations ({filteredFavoriteStations.length})
                          </h3>
                        </div>
                        <div className="tvos-glass rounded-3xl border border-white/15 overflow-hidden">
                          <div className="divide-y divide-white/[0.07]">
                            {filteredFavoriteStations.map((st) => {
                              const stationTrack = stationToTrack(st, preferredStreamingQuality);
                              const isPlayingNow = stationTrack.id === currentTrackId;
                              return (
                                <div
                                  key={st.stationuuid}
                                  className={`flex items-center gap-3 sm:gap-4 px-4 py-3 transition-colors ${
                                    isPlayingNow ? 'bg-white/[0.10]' : 'hover:bg-white/[0.04]'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => onPlayTrack(stationTrack)}
                                    aria-label={`Play station ${st.name}`}
                                    className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/40"
                                  >
                                    <img
                                      src={st.favicon || getStationFallbackCover(st)}
                                      alt=""
                                      referrerPolicy="no-referrer"
                                      onError={(e) => {
                                        if (e.currentTarget.dataset.fallbackApplied) return;
                                        e.currentTarget.dataset.fallbackApplied = '1';
                                        e.currentTarget.src = getStationFallbackCover(st);
                                      }}
                                      className="h-full w-full object-cover"
                                    />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => onPlayTrack(stationTrack)}
                                    className="min-w-0 flex-1 text-left"
                                  >
                                    <p className="font-display text-sm sm:text-base font-semibold text-white truncate">
                                      {st.name}
                                    </p>
                                    <p className="text-xs text-[#9CA3AF] truncate capitalize">
                                      Live radio
                                      {st.country ? ` · ${st.country}` : ''}
                                      {st.bitrate > 0 ? ` · ${st.bitrate} kbps` : ''}
                                    </p>
                                  </button>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => onPlayTrack(stationTrack)}
                                      aria-label={`Play ${st.name}`}
                                      className={`inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                        isPlayingNow
                                          ? 'bg-white text-[#070709]'
                                          : 'bg-white/10 text-white hover:bg-white/20'
                                      }`}
                                    >
                                      <Play className="h-3 w-3 fill-current" />
                                      <span>{isPlayingNow ? 'On Air' : 'Tune'}</span>
                                    </button>
                                    {onToggleFavoriteStation && (
                                      <button
                                        type="button"
                                        onClick={() => onToggleFavoriteStation(st)}
                                        aria-label={`Remove ${st.name} from favourites`}
                                        aria-pressed={true}
                                        className="flex h-11 w-11 items-center justify-center rounded-full text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors"
                                      >
                                        <Heart className="h-4 w-4 fill-current" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })()
        ) : activeTab === 'youtube' ? (
          /* Dedicated YouTube Browser Tab */
          <section aria-label="YouTube">
            <YouTubeBrowserPanel
              currentTrackId={currentTrackId}
              onPlayTrack={onPlayTrack}
              onPlayCollection={onPlayAlbum}
              onAddToQueue={onAddToQueue}
              isFavoriteTrack={isFavoriteTrack}
              onToggleFavoriteTrack={onToggleFavoriteTrack}
              onConfiguredChange={setYoutubeConfigured}
            />
          </section>
        ) : activeTab === 'spotify' ? (
          /* Dedicated Spotify Browser Tab */
          <section aria-label="Spotify">
            <SpotifyBrowserPanel
              user={spotifyUser}
              config={spotifyConfig}
              sdkStatus={spotifySdkStatus}
              devices={spotifyDevices}
              activeDeviceId={activeSpotifyDeviceId}
              currentTrackId={currentTrackId}
              isLoggingIn={isSpotifyLoggingIn}
              isRestoringSession={isSpotifyRestoring}
              authError={spotifyAuthError}
              initialClientId={spotifySavedClientId}
              onLogin={onSpotifyLogin}
              onLogout={onSpotifyLogout}
              onRefreshDevices={onRefreshSpotifyDevices}
              onSelectDevice={onSelectSpotifyDevice}
              onPlayCollection={onPlayAlbum}
              onPlaySpotifyContext={onPlaySpotifyContext}
              onPreparePlaybackGesture={onPrepareSpotifyGesture}
              onAddToQueue={onAddToQueue}
              onQueueCollection={onQueueAlbum}
              isFavoriteTrack={isFavoriteTrack}
              onToggleFavoriteTrack={onToggleFavoriteTrack}
            />
          </section>
        ) : activeTab === 'mixes' ? (
          /* Mixes Tab: renders nav's mixesPanel (<ShowsAndMixesView />) or a graceful fallback */
          mixesPanel ? (
            <section aria-label="Shows and mixes">{mixesPanel}</section>
          ) : fallbackMixTracks.length > 0 ? (
            <section aria-label="Shows and mixes" className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {fallbackMixTracks.map((track) => (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => onPlayTrack(track)}
                    className="tvos-glass flex items-center gap-4 rounded-2xl p-4 text-left hover:border-white/25 transition-colors"
                  >
                    <img
                      src={track.coverUrl}
                      alt={track.title}
                      className="h-14 w-14 shrink-0 rounded-xl object-cover border border-white/10"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-sm font-bold text-white truncate">
                        {track.title}
                      </p>
                      <p className="text-xs text-[#9CA3AF] truncate">{track.artist}</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ) : (
            <div className="tvos-glass rounded-3xl p-10 sm:p-12 text-center space-y-3 border border-white/15">
              <Sparkles className="mx-auto h-10 w-10 text-[#9CA3AF]" />
              <h2 className="font-display text-xl font-semibold text-white">
                No shows or mixes yet
              </h2>
              <p className="text-sm text-[#9CA3AF] max-w-md mx-auto">
                Connect Mixcloud or SoundCloud in Settings → Sources to browse your followed DJs, radio shows and mixes here.
              </p>
            </div>
          )
        ) : activeTab === 'playlists' ? (
          /* Playlists Tab: Saved Mixed Playlists + Listening History */
          <section aria-label="Playlists" className="space-y-8">
            {playlists.length === 0 ? (
              <div className="tvos-glass rounded-3xl p-10 sm:p-12 text-center space-y-3 border border-white/15">
                <ListMusic className="mx-auto h-10 w-10 text-[#9CA3AF]" />
                <h2 className="font-display text-xl font-semibold text-white">
                  No saved playlists yet
                </h2>
                <p className="text-sm text-[#9CA3AF] max-w-md mx-auto">
                  Save your Up Next queue as a playlist to mix tracks from this device, network servers and streaming services.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
                {playlists.map((pl) => (
                  <motion.div
                    key={pl.id}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                    className="tvos-glass flex items-center justify-between gap-4 rounded-2xl p-4"
                  >
                    <button
                      type="button"
                      onClick={() => onLoadPlaylist(pl)}
                      className="min-w-0 flex-1 text-left min-h-[44px]"
                    >
                      <p className="font-display text-base font-semibold text-white truncate">
                        {pl.name}
                      </p>
                      <p className="mt-0.5 text-xs text-[#9CA3AF] font-mono-tabular">
                        {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'} · Mixed sources
                      </p>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onLoadPlaylist(pl)}
                        aria-label={`Play ${pl.name}`}
                        className="flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-white text-[#070709]"
                      >
                        <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePlaylist(pl.id)}
                        aria-label={`Delete ${pl.name}`}
                        className="verlune-dock-plain-icon flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full text-[#9CA3AF] hover:text-red-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}

            {/* Recent Listening History */}
            {history.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center gap-2.5">
                  <Clock className="h-5 w-5 text-white/80" />
                  <h2 className="font-display text-xl font-bold text-white">
                    Recent listening history
                  </h2>
                </div>
                <div className="tvos-glass rounded-3xl p-4 divide-y divide-white/[0.07]">
                  {history.slice(0, 8).map((item) => {
                    const handlePlayHistoryItem = () => {
                      const matched = tracks.find(
                        (t) =>
                          t.id === item.trackId ||
                          (t.title === item.title && t.artist === item.artist)
                      );
                      if (matched) {
                        onPlayTrack(matched);
                        return;
                      }
                      const fallbackTrack: Track = {
                        id: item.trackId || item.id,
                        title: item.title,
                        artist: item.artist,
                        album: item.source === 'radio' ? 'Live Radio' : item.title,
                        coverUrl: item.coverUrl,
                        palette: {
                          primary: '#E5E7EB',
                          secondary: '#111827',
                          tertiary: '#9CA3AF',
                          glow: 'rgba(229, 231, 235, 0.32)',
                        },
                        duration: 0,
                        source: item.source,
                        qualityBadge: item.source === 'radio' ? 'LIVE' : 'STREAM',
                        sampleRate: '44.1 kHz',
                        bitDepth: '16-bit',
                        format: item.source === 'radio' ? 'RADIO' : 'STREAM',
                        lrcLyrics: '',
                        ...(item.source === 'spotify' && item.trackId?.startsWith('spotify:')
                          ? { spotifyUri: item.trackId }
                          : {}),
                      };
                      onPlayTrack(fallbackTrack);
                    };

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={handlePlayHistoryItem}
                        aria-label={`Play ${item.title} by ${item.artist}`}
                        className="group flex min-h-[56px] w-full items-center justify-between gap-4 rounded-2xl px-2.5 py-2.5 text-left transition-colors hover:bg-white/[0.06] active:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-white/10">
                            <img
                              src={item.coverUrl}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                              <Play className="h-4 w-4 fill-white text-white" />
                            </div>
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">
                              {item.title}
                            </p>
                            <p className="text-xs text-[#9CA3AF] truncate">
                              {item.artist} · {item.source.toUpperCase()}
                            </p>
                          </div>
                        </div>
                        <span className="font-mono-tabular text-xs text-[#9CA3AF] shrink-0">
                          {new Date(item.playedAt).toLocaleTimeString('en-GB', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        ) : location === 'upnp' && upnpPanel ? (
          /* Embedded Network Servers panel when Location = Network servers */
          <section aria-label="Network servers">{upnpPanel}</section>
        ) : activeTab === 'artists' ? (
          /* Artists Tab */
          <CollectionArtistsView
            artists={artists}
            selectedArtistKey={selectedArtistKey}
            currentTrackId={currentTrackId}
            pinnedIds={pinnedIds}
            onSelectArtist={setSelectedArtistKey}
            onSelectAlbum={(albumKey) => {
              setActiveTab('albums');
              setSelectedAlbumKey(albumKey);
            }}
            onPlayAlbum={onPlayAlbum}
            onQueueAlbum={onQueueAlbum}
          />
        ) : (
          /* Albums Tab (Default) */
          <div className="space-y-8">
            {/* Streaming Location: also surface Spotify saved library when viewing Streaming services */}
            {location === 'streaming' && (
              <SpotifyBrowserPanel
                user={spotifyUser}
                config={spotifyConfig}
                sdkStatus={spotifySdkStatus}
                devices={spotifyDevices}
                activeDeviceId={activeSpotifyDeviceId}
                currentTrackId={currentTrackId}
                isLoggingIn={isSpotifyLoggingIn}
                isRestoringSession={isSpotifyRestoring}
                authError={spotifyAuthError}
                initialClientId={spotifySavedClientId}
                onLogin={onSpotifyLogin}
                onLogout={onSpotifyLogout}
                onRefreshDevices={onRefreshSpotifyDevices}
                onSelectDevice={onSelectSpotifyDevice}
                onPlayCollection={onPlayAlbum}
                onPlaySpotifyContext={onPlaySpotifyContext}
                onPreparePlaybackGesture={onPrepareSpotifyGesture}
                onAddToQueue={onAddToQueue}
                onQueueCollection={onQueueAlbum}
                isFavoriteTrack={isFavoriteTrack}
                onToggleFavoriteTrack={onToggleFavoriteTrack}
              />
            )}

            {filteredTracks.length === 0 ? (
              location === 'streaming' ? null : (
                <div className="tvos-glass rounded-3xl p-10 sm:p-12 text-center space-y-4">
                  <Music2 className="mx-auto h-10 w-10 text-[#9CA3AF]" />
                  <h2 className="font-display text-xl font-semibold text-white">
                    No matching albums or tracks
                  </h2>
                  <p className="text-sm text-[#9CA3AF] max-w-md mx-auto">
                    {activeFilterCount > 0 || query.trim()
                      ? 'No items match your active filters. Try resetting filters to view your full collection.'
                      : 'Select “Mount folder” above or drag a music folder from your computer onto this window to organise your collection into albums.'}
                  </p>
                  {(activeFilterCount > 0 || query.trim()) && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90"
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              )
            ) : displayMode === 'albums' ? (
              activeAlbum ? (
                /* Selected Album Detail View + Ordered Multi-Disc Tracklist */
                <section
                  aria-label={`Album ${activeAlbum.album}`}
                  className="tvos-glass rounded-3xl p-5 sm:p-8 space-y-8 border border-white/15"
                >
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
                    <button
                      type="button"
                      onClick={() => setSelectedAlbumKey(null)}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition-colors"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      <span>Back to albums ({albums.length})</span>
                    </button>

                    {activeAlbum.coverResolution && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 font-mono-tabular text-xs text-emerald-200">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>
                          Cover art: {activeAlbum.coverResolution} px
                          {activeAlbum.artworkUpgraded ? ' (HD upgrade)' : ' (verified)'}
                        </span>
                      </span>
                    )}
                  </div>

                  {/* Album Hero Header */}
                  <div className="flex flex-col md:flex-row items-center md:items-end gap-6 sm:gap-8">
                    <div className="relative h-48 w-48 sm:h-56 sm:w-56 shrink-0 overflow-hidden rounded-3xl border border-white/20 shadow-2xl">
                      <img
                        src={activeAlbum.coverUrl}
                        alt={`${activeAlbum.album} album cover`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    </div>

                    <div className="flex-1 min-w-0 space-y-3 text-center md:text-left">
                      <div className="flex flex-wrap items-center justify-center md:justify-start gap-2">
                        <span className="rounded-full bg-white/[0.08] border border-white/15 px-3 py-1 font-mono-tabular text-[11px] font-semibold text-white">
                          {formatAlbumQualityBadge(activeAlbum)}
                        </span>
                        {activeAlbum.avgBitrateKbps > 0 && (
                          <span className="rounded-full bg-white/[0.06] border border-white/10 px-3 py-1 font-mono-tabular text-[11px] text-[#D1D5DB]">
                            {activeAlbum.avgBitrateKbps.toLocaleString()} kbps avg
                          </span>
                        )}
                        {activeAlbum.discNumbers.length > 1 && (
                          <span className="rounded-full bg-white/[0.08] border border-white/15 px-3 py-1 font-mono-tabular text-[11px] text-white/90">
                            {activeAlbum.discNumbers.length} discs
                          </span>
                        )}
                      </div>

                      <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-[-0.03em] text-white text-balance">
                        {activeAlbum.album}
                      </h2>

                      <p className="text-base sm:text-xl font-medium text-white/80">
                        {activeAlbum.artist}
                      </p>

                      <p className="font-mono-tabular text-xs text-[#9CA3AF]">
                        {activeAlbum.tracks.length}{' '}
                        {activeAlbum.tracks.length === 1 ? 'track' : 'tracks'} · Total duration{' '}
                        {formatTime(activeAlbum.totalDuration)}
                      </p>

                      <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-3">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          onClick={() =>
                            onPlayAlbum(
                              attachCollectionToTracks(activeAlbum.tracks, {
                                key: `local-album:${activeAlbum.key}`,
                                type: 'album',
                                title: activeAlbum.album,
                                subtitle: activeAlbum.artist,
                                coverUrl: activeAlbum.coverUrl,
                                trackCount: activeAlbum.tracks.length,
                              }),
                              0
                            )
                          }
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors shadow-lg"
                        >
                          <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                          <span>Play album</span>
                        </motion.button>

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          onClick={() => onQueueAlbum(activeAlbum.tracks)}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-5 py-2.5 text-sm font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
                        >
                          <Plus className="h-4 w-4" />
                          <span>Add to queue</span>
                        </motion.button>

                        {onPinAlbum &&
                          activeAlbum.tracks.some((t) => canPinTrackOffline(t)) &&
                          (() => {
                            const pinnable = activeAlbum.tracks.filter((t) =>
                              canPinTrackOffline(t)
                            );
                            const allPinned =
                              pinnable.length > 0 &&
                              pinnable.every((t) => pinnedIds.has(t.id));
                            const anyPinning = pinnable.some((t) => pinningIds.has(t.id));
                            return (
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.96 }}
                                onClick={() => onPinAlbum(activeAlbum.tracks)}
                                disabled={anyPinning}
                                className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap disabled:opacity-60 ${
                                  allPinned
                                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/25'
                                    : 'bg-white/[0.08] border-white/15 text-white hover:bg-white/15'
                                }`}
                              >
                                {anyPinning ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : allPinned ? (
                                  <CheckCircle2 className="h-4 w-4" />
                                ) : (
                                  <CloudDownload className="h-4 w-4" />
                                )}
                                <span>
                                  {anyPinning
                                    ? 'Saving offline…'
                                    : allPinned
                                      ? 'Downloaded'
                                      : 'Download album'}
                                </span>
                              </motion.button>
                            );
                          })()}
                      </div>
                    </div>
                  </div>

                  {/* Ordered Multi-Disc Tracklist */}
                  <div className="space-y-6 pt-2">
                    {activeAlbum.discNumbers.map((discNum) => {
                      const discTracks = activeAlbum.tracks.filter(
                        (t) => (t.discNumber ?? 1) === discNum
                      );
                      return (
                        <div key={discNum} className="space-y-2">
                          {activeAlbum.discNumbers.length > 1 && (
                            <div className="flex items-center gap-2.5 px-3 py-2 border-b border-white/10 text-xs font-semibold uppercase tracking-wider text-white/80">
                              <Disc3 className="h-4 w-4 text-white/70" />
                              <span>Disc {discNum}</span>
                              <span className="font-mono-tabular text-[#9CA3AF] font-normal">
                                ({discTracks.length} tracks)
                              </span>
                            </div>
                          )}

                          <div className="divide-y divide-white/[0.06] rounded-2xl bg-black/25 border border-white/10 overflow-hidden">
                            {discTracks.map((track, idxInDisc) => {
                              const isPlayingNow = track.id === currentTrackId;
                              const overallIndex = activeAlbum.tracks.findIndex(
                                (t) => t.id === track.id
                              );
                              const trackNumDisplay = track.trackNumber ?? idxInDisc + 1;
                              const effectiveBitrate = extractEffectiveBitrateKbps(track);
                              const bitrateText =
                                formatBitrateKbps(effectiveBitrate, {
                                  mode: track.bitrateMode,
                                }) ?? '';
                              const depthAndRate = formatDepthAndSampleRate(
                                track.bitDepth,
                                track.sampleRate
                              );

                              return (
                                <div
                                  key={track.id}
                                  className={`flex items-center gap-2.5 sm:gap-4 px-3 sm:px-4 py-2.5 transition-colors ${
                                    isPlayingNow
                                      ? 'bg-white/[0.11]'
                                      : 'hover:bg-white/[0.05]'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onPlayAlbum(
                                        attachCollectionToTracks(activeAlbum.tracks, {
                                          key: `local-album:${activeAlbum.key}`,
                                          type: 'album',
                                          title: activeAlbum.album,
                                          subtitle: activeAlbum.artist,
                                          coverUrl: activeAlbum.coverUrl,
                                          trackCount: activeAlbum.tracks.length,
                                        }),
                                        overallIndex >= 0 ? overallIndex : 0
                                      )
                                    }
                                    aria-label={`Play ${track.title}`}
                                    className="flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] hover:bg-white hover:text-[#070709] text-xs font-mono-tabular text-[#9CA3AF] transition-colors"
                                  >
                                    {isPlayingNow ? (
                                      <Play className="h-3.5 w-3.5 fill-current text-white" />
                                    ) : (
                                      <span>{String(trackNumDisplay).padStart(2, '0')}</span>
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      onPlayAlbum(
                                        attachCollectionToTracks(activeAlbum.tracks, {
                                          key: `local-album:${activeAlbum.key}`,
                                          type: 'album',
                                          title: activeAlbum.album,
                                          subtitle: activeAlbum.artist,
                                          coverUrl: activeAlbum.coverUrl,
                                          trackCount: activeAlbum.tracks.length,
                                        }),
                                        overallIndex >= 0 ? overallIndex : 0
                                      )
                                    }
                                    className="min-w-0 flex-1 text-left py-1"
                                  >
                                    <p className="font-display text-sm sm:text-base font-semibold text-white truncate">
                                      {track.title}
                                    </p>
                                    <p className="text-xs text-[#9CA3AF] truncate">
                                      {track.artist}
                                      {track.fileSizeLabel ? ` · ${track.fileSizeLabel}` : ''}
                                      {pinnedIds.has(track.id) && (
                                        <span className="text-emerald-300 font-medium">
                                          {' '}· Offline
                                        </span>
                                      )}
                                    </p>
                                  </button>

                                  <div className="hidden sm:flex items-center gap-2 font-mono-tabular text-xs">
                                    <span className="rounded-full bg-white/[0.06] border border-white/10 px-2.5 py-1 text-white/90">
                                      {[extractCodecLabel(track) || track.format, bitrateText]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </span>
                                    {depthAndRate && (
                                      <span className="text-[#9CA3AF]">{depthAndRate}</span>
                                    )}
                                  </div>

                                  <span className="font-mono-tabular text-xs text-[#9CA3AF] w-11 text-right shrink-0">
                                    {formatTime(track.duration)}
                                  </span>

                                  {onTogglePinTrack && canPinTrackOffline(track) && (
                                    <button
                                      type="button"
                                      onClick={() => onTogglePinTrack(track)}
                                      disabled={pinningIds.has(track.id)}
                                      aria-label={
                                        pinnedIds.has(track.id)
                                          ? `Remove ${track.title} from offline storage`
                                          : `Download ${track.title} for offline playback`
                                      }
                                      aria-pressed={pinnedIds.has(track.id)}
                                      className={`verlune-dock-plain-icon flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-50 ${
                                        pinnedIds.has(track.id)
                                          ? 'text-emerald-300 hover:text-emerald-200'
                                          : 'text-[#9CA3AF] hover:text-white'
                                      }`}
                                    >
                                      {pinningIds.has(track.id) ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                      ) : pinnedIds.has(track.id) ? (
                                        <CheckCircle2 className="h-4 w-4" />
                                      ) : (
                                        <CloudDownload className="h-4 w-4" />
                                      )}
                                    </button>
                                  )}

                                  {onToggleFavoriteTrack &&
                                    (() => {
                                      const isFav = isFavoriteTrack?.(track) ?? false;
                                      return (
                                        <button
                                          type="button"
                                          onClick={() => onToggleFavoriteTrack(track)}
                                          aria-label={
                                            isFav
                                              ? `Remove ${track.title} from favourites`
                                              : `Save ${track.title} to favourites`
                                          }
                                          aria-pressed={isFav}
                                          className={`verlune-dock-plain-icon flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                                            isFav
                                              ? 'text-rose-400 hover:text-rose-300'
                                              : 'text-[#9CA3AF] hover:text-white'
                                          }`}
                                        >
                                          <Heart
                                            className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`}
                                          />
                                        </button>
                                      );
                                    })()}

                                  <button
                                    type="button"
                                    onClick={() => onAddToQueue(track)}
                                    aria-label={`Add ${track.title} to queue`}
                                    className="verlune-dock-plain-icon flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white transition-colors"
                                  >
                                    <Plus className="h-4 w-4" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : (
                /* Default 2-column mobile / responsive desktop Album Grid */
                <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5">
                  {albums.map((album) => (
                    <CollectionAlbumCard
                      key={album.key}
                      album={album}
                      isActive={album.tracks.some((t) => t.id === currentTrackId)}
                      isOffline={
                        album.tracks.length > 0 &&
                        album.tracks.every((t) => pinnedIds.has(t.id))
                      }
                      onSelectAlbum={setSelectedAlbumKey}
                      onPlayAlbum={onPlayAlbum}
                      onQueueAlbum={onQueueAlbum}
                    />
                  ))}
                </div>
              )
            ) : (
              /* Flat All Tracks View */
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                {filteredTracks.map((track) => {
                  const isActive = track.id === currentTrackId;
                  const summaryLine = formatUnifiedTrackSignalLine(track);

                  return (
                    <div
                      key={track.id}
                      className={`tvos-glass verlune-browse-card group relative flex flex-col overflow-hidden rounded-3xl p-4 transition-[transform,border-color,background-color] duration-200 hover:scale-[1.015] active:scale-[0.985] ${
                        isActive ? 'border-white/30 bg-white/[0.08]' : 'hover:border-white/20'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track)}
                        className="verlune-artwork-trigger relative aspect-square w-full overflow-hidden rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                      >
                        <img
                          src={track.coverUrl}
                          alt={`${track.album} cover`}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                        <div className="hidden [@media(hover:hover)_and_(pointer:fine)]:block absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                        <div className="hidden [@media(hover:hover)_and_(pointer:fine)]:block absolute bottom-3 right-3 opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg">
                            <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                          </span>
                        </div>
                      </button>

                      <div className="mt-4 flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onPlayTrack(track)}
                          className="min-w-0 flex-1 text-left space-y-1"
                        >
                          <p className="font-display text-base font-bold text-white truncate">
                            {track.title}
                          </p>
                          <p className="text-xs sm:text-sm text-[#9CA3AF] truncate">
                            {track.artist} · {track.album}
                          </p>
                          <p className="font-mono-tabular text-[11px] text-white/75 truncate">
                            {summaryLine}
                            {track.duration > 0 ? ` · ${formatTime(track.duration)}` : ''}
                            {pinnedIds.has(track.id) ? ' · Offline' : ''}
                          </p>
                        </button>

                        <div className="flex items-center gap-0.5 shrink-0">
                          {onTogglePinTrack && canPinTrackOffline(track) && (
                            <button
                              type="button"
                              onClick={() => onTogglePinTrack(track)}
                              disabled={pinningIds.has(track.id)}
                              aria-label={
                                pinnedIds.has(track.id)
                                  ? `Remove ${track.title} from offline storage`
                                  : `Download ${track.title} for offline playback`
                              }
                              className={`verlune-dock-plain-icon flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full transition-colors ${
                                pinnedIds.has(track.id)
                                  ? 'text-emerald-300'
                                  : 'text-white/80 hover:text-white'
                              }`}
                            >
                              {pinningIds.has(track.id) ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : pinnedIds.has(track.id) ? (
                                <CheckCircle2 className="h-4 w-4" />
                              ) : (
                                <CloudDownload className="h-4 w-4" />
                              )}
                            </button>
                          )}

                          {onToggleFavoriteTrack &&
                            (() => {
                              const isFav = isFavoriteTrack?.(track) ?? false;
                              return (
                                <button
                                  type="button"
                                  onClick={() => onToggleFavoriteTrack(track)}
                                  aria-label={
                                    isFav
                                      ? `Remove ${track.title} from favourites`
                                      : `Save ${track.title} to favourites`
                                  }
                                  aria-pressed={isFav}
                                  className={`verlune-dock-plain-icon flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full transition-colors ${
                                    isFav
                                      ? 'text-rose-400'
                                      : 'text-white/80 hover:text-white'
                                  }`}
                                >
                                  <Heart
                                    className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`}
                                  />
                                </button>
                              );
                            })()}

                          <button
                            type="button"
                            onClick={() => onAddToQueue(track)}
                            aria-label={`Add ${track.title} to queue`}
                            className="verlune-dock-plain-icon flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full text-white/80 hover:text-white transition-colors"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Dual Action Callout: Mount Folder or Import Files */}
            {location !== 'streaming' && !activeAlbum && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 pt-2">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                  onClick={onTriggerFolderPicker}
                  className="tvos-glass flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-3xl border-dashed border-white/25 p-5 text-left hover:bg-white/[0.06] transition-colors"
                >
                  <div className="flex items-start sm:items-center gap-4 min-w-0">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/[0.1] border border-white/20">
                      <FolderPlus className="h-5 w-5 text-white" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <p className="font-display text-base font-semibold text-white">
                        Mount local music folder
                      </p>
                      <p className="text-xs text-[#9CA3AF]">
                        Groups albums &amp; multi-disc sets, verifies bitrates, and upgrades low-res covers (&lt;{MIN_ACCEPTABLE_ARTWORK_PX}px) to {TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX} HD
                      </p>
                    </div>
                  </div>
                  <span className="w-full sm:w-auto text-center rounded-full bg-white px-4 py-2.5 sm:py-2 text-xs font-semibold text-[#070709] whitespace-nowrap shrink-0">
                    Select folder
                  </span>
                </motion.button>

                <motion.button
                  type="button"
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                  onClick={onTriggerFilePicker}
                  className="tvos-glass flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-3xl border-dashed border-white/20 p-5 text-left hover:bg-white/[0.06] transition-colors"
                >
                  <div className="flex items-start sm:items-center gap-4 min-w-0">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/[0.08] border border-white/15">
                      <UploadCloud className="h-5 w-5 text-white" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <p className="font-display text-base font-semibold text-white">
                        Drop folder or audio files anywhere
                      </p>
                      <p className="text-xs text-[#9CA3AF]">
                        Drag a music directory from Finder or Explorer to build your album collection automatically
                      </p>
                    </div>
                  </div>
                  <span className="w-full sm:w-auto text-center px-4 py-2.5 sm:py-2 text-xs font-medium text-white/80 whitespace-nowrap shrink-0">
                    Select files
                  </span>
                </motion.button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mobile Right-Edge A–Z Scrubber for Long Lists */}
      {showScrubber && (
        <AlphabetScrubber letters={scrubberLetters} onSelectLetter={handleScrubLetter} />
      )}

      {/* Mobile Filter Bottom Sheet */}
      <CollectionFilterSheet
        open={isFilterSheetOpen}
        onClose={() => setIsFilterSheetOpen(false)}
        location={location}
        onLocationChange={(loc) => {
          setLocation(loc);
          setSelectedAlbumKey(null);
        }}
        quality={quality}
        onQualityChange={setQuality}
        downloadedOnly={downloadedOnly}
        onDownloadedOnlyChange={setDownloadedOnly}
        sort={sort}
        onSortChange={setSort}
        onResetFilters={handleResetFilters}
        upnpServers={upnpServers}
        activeFilterCount={activeFilterCount}
        resultCount={albums.length}
      />
    </div>
  );
});
