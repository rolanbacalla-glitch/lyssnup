import { memo, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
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
  Sparkles,
  Trash2,
  UploadCloud,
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
import { MIN_ACCEPTABLE_ARTWORK_PX, TARGET_HD_ARTWORK_PX } from '../services/metadataEnrichmentService';
import {
  canPinTrackOffline,
  formatOfflineBytes,
  type OfflineStorageOverview,
} from '../services/offlineCacheService';
import { getStationFallbackCover, stationToTrack } from '../services/radioBrowserService';
import type { SpotifyConfigInfo } from '../services/spotifyService';
import type {
  AudioSourceType,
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
import { groupTracksIntoAlbums, type AlbumGroup } from '../utils/albumGrouping';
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
import { StreamingBrandLogo, type StreamingBrandId } from './StreamingBrandLogo';

interface LibraryViewProps {
  tracks: Track[];
  playlists: SavedPlaylist[];
  history: ListeningHistoryEntry[];
  currentTrackId: string;
  folderImportSummary: FolderImportSummary | null;
  isImportingFolder: boolean;
  initialSourceFilter?: SourceFilter;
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

type SourceFilter =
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

const STREAMING_SOURCES: AudioSourceType[] = [
  'spotify',
  'mixcloud',
  'soundcloud',
  'youtube-music',
  'apple-music',
  'deezer',
  'amazon-music',
];

export const LibraryView = memo(function LibraryView({
  tracks,
  playlists,
  history,
  currentTrackId,
  folderImportSummary,
  isImportingFolder,
  initialSourceFilter,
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
  const [filter, setFilter] = useState<SourceFilter>(initialSourceFilter ?? 'local');
  const [favoritesSubFilter, setFavoritesSubFilter] = useState<FavoritesSubFilter>('all');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('albums');
  const [selectedAlbumKey, setSelectedAlbumKey] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [showFormatMatrix, setShowFormatMatrix] = useState(false);
  const [showSkippedDetails, setShowSkippedDetails] = useState(false);

  useEffect(() => {
    if (initialSourceFilter) {
      setFilter(initialSourceFilter);
      setSelectedAlbumKey(null);
    }
  }, [initialSourceFilter]);

  const supportedFormats = useMemo(() => getSupportedAudioFormatsMatrix(), []);
  const pinnedIds = useMemo(() => pinnedTrackIds ?? new Set<string>(), [pinnedTrackIds]);
  const pinningIds = useMemo(() => pinningTrackIds ?? new Set<string>(), [pinningTrackIds]);
  const totalFavoritesCount = favoriteStations.length + favoriteTracks.length;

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

  const filteredTracks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tracks.filter((track) => {
      if (track.isLiveRadio) return false;

      const matchesSource =
        filter === 'all'
          ? true
          : filter === 'offline'
            ? pinnedIds.has(track.id)
            : filter === 'local'
              ? track.source === 'local' || Boolean(track.objectUrl) || pinnedIds.has(track.id)
              : filter === 'streaming'
                ? STREAMING_SOURCES.includes(track.source)
                : track.source === filter;

      const matchesQuery =
        !q ||
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q) ||
        track.album.toLowerCase().includes(q) ||
        (track.format && track.format.toLowerCase().includes(q)) ||
        (track.folderName && track.folderName.toLowerCase().includes(q));

      return matchesSource && matchesQuery;
    });
  }, [tracks, filter, query, pinnedIds]);

  const albums = useMemo(
    () => groupTracksIntoAlbums(filteredTracks),
    [filteredTracks]
  );

  const activeAlbum: AlbumGroup | null = useMemo(() => {
    if (!selectedAlbumKey) return null;
    return albums.find((a) => a.key === selectedAlbumKey) ?? null;
  }, [albums, selectedAlbumKey]);

  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6 pt-5 sm:pt-6 pb-10 sm:pb-12 space-y-8">
      {/* Header + Folder / File Import Controls */}
      <div className="flex flex-col gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-3xl font-bold tracking-[-0.02em] text-white text-balance">
            Unified Library &amp; Local Drive Albums
          </h1>
          <p className="hidden sm:block mt-1 max-w-3xl text-sm text-[#9CA3AF]">
            Browse your mounted computer music folders by Album, inspect true track bitrates &amp; sample rates, and auto-upgrade album covers to {TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX} HD.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap lg:flex-nowrap items-stretch sm:items-center gap-2.5 min-w-0">
          <div className="relative w-full sm:flex-1 sm:min-w-[200px] lg:max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search albums, artists, tracks..."
              className="w-full rounded-full bg-white/[0.06] border border-white/15 pl-10 pr-4 py-2 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 lg:ml-auto">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onTriggerFolderPicker}
              disabled={isImportingFolder}
              className="hidden sm:inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <FolderPlus className="h-4 w-4" />
              <span>
                {isImportingFolder ? 'Scanning Folder...' : 'Mount Folder'}
              </span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onTriggerFilePicker}
              className="inline-flex items-center gap-2 rounded-full bg-white text-[#070709] sm:bg-white/[0.08] sm:border sm:border-white/15 px-4 py-2 text-xs sm:text-sm font-semibold sm:font-medium sm:text-white hover:bg-white/90 sm:hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
            >
              <FileAudio className="h-4 w-4" />
              <span>Import Files</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setShowFormatMatrix((prev) => !prev)}
              className={`hidden sm:inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                showFormatMatrix
                  ? 'bg-white text-[#070709] border-white'
                  : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
              }`}
            >
              <Cpu className="h-4 w-4" />
              <span>Formats</span>
              <span className="hidden xl:inline">&amp; Bitrates</span>
            </motion.button>
          </div>
        </div>
      </div>

      {/* Collapsible Playable Audio Format, Bitrate & Artwork Resolution Criteria Matrix */}
      {showFormatMatrix && (
        <section
          aria-label="Playable Audio Formats and Bitrate Compatibility"
          className="tvos-glass rounded-3xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Web Audio Format Matrix &amp; High-Res Cover Art Acceptance Criteria
              </h2>
              <p className="mt-0.5 text-xs text-[#9CA3AF]">
                Binary header inspection (`fLaC` STREAMINFO &amp; Vorbis Comments, `RIFF/WAVE`, `ID3/MPEG`, `OggS`, `ftyp`) + automatic high-resolution cover art verification (minimum {MIN_ACCEPTABLE_ARTWORK_PX}×{MIN_ACCEPTABLE_ARTWORK_PX} px, auto-upgraded to {TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX} px).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 font-mono-tabular text-xs font-medium text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Min Cover Resolution: {MIN_ACCEPTABLE_ARTWORK_PX}×{MIN_ACCEPTABLE_ARTWORK_PX}px ({TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX} HD Target)</span>
              </span>
            </div>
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
                <p className="text-xs font-medium text-white/85 truncate">
                  {spec.name}
                </p>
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
                Album Artwork Resolution Acceptance Criteria ({MIN_ACCEPTABLE_ARTWORK_PX}×{MIN_ACCEPTABLE_ARTWORK_PX} px Minimum):{' '}
              </span>
              Local folder thumbnails smaller than {MIN_ACCEPTABLE_ARTWORK_PX}×{MIN_ACCEPTABLE_ARTWORK_PX} px (such as Windows Media Player `AlbumArtSmall.jpg` or 200×200 `Folder.jpg`) are automatically rejected and upgraded to {TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX} px master covers from Apple Music / iTunes, Deezer Public Catalog, and the MusicBrainz Cover Art Archive.
            </div>
          </div>
        </section>
      )}

      {/* Latest Mounted Computer Folder & Bitrate Analysis Report */}
      {folderImportSummary && (
        <section
          aria-label="Mounted Folder Bitrate Summary"
          className="tvos-glass rounded-3xl p-6 space-y-4 border border-white/15"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/[0.09] border border-white/15">
                <HardDrive className="h-5 w-5 text-white" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="font-display text-lg font-bold text-white">
                    Mounted Drive Folder: {folderImportSummary.rootFolderName}
                  </h2>
                  <span className="rounded-full bg-emerald-500/20 border border-emerald-400/35 px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-emerald-200">
                    {folderImportSummary.albumsDetected ?? albums.length}{' '}
                    {(folderImportSummary.albumsDetected ?? albums.length) === 1
                      ? 'Album'
                      : 'Albums'}{' '}
                    · {folderImportSummary.playableTracksImported} Playable Tracks Verified
                  </span>
                  {(folderImportSummary.highResCoversUpgraded ?? 0) > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 border border-sky-400/35 px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-sky-200">
                      <Sparkles className="h-3 w-3" />
                      <span>
                        {folderImportSummary.highResCoversUpgraded} HD Covers ({TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX}) Downloaded
                      </span>
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#9CA3AF]">
                  Grouped by Album &amp; Disc · Average Bitrate:{' '}
                  <span className="font-mono-tabular text-white font-medium">
                    {folderImportSummary.averageBitrateKbps.toLocaleString()} kbps
                  </span>{' '}
                  · {folderImportSummary.losslessCount} Lossless / {folderImportSummary.lossyCount} Lossy · Artwork Criteria: ≥{MIN_ACCEPTABLE_ARTWORK_PX}×{MIN_ACCEPTABLE_ARTWORK_PX} px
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
                  className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-400/30 px-3 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/25 transition-colors"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>
                    {folderImportSummary.skippedAudioFiles.length} unsupported audio{' '}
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

      {/* Persistent Local Library Handles — 1-Tap Reconnect Prompt after Reload */}
      {savedFolderHandles.length > 0 && onReconnectSavedFolder && (
        <section
          aria-label="Saved Local Music Folders"
          className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-5 border border-white/15 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <FolderOpen className="h-4 w-4 shrink-0 text-white/80" />
              <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
                Saved Local Folders
              </h2>
              <span className="font-mono-tabular text-xs text-[#9CA3AF]">
                · 1-tap reconnect after reload
              </span>
            </div>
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
                    <p className="text-sm font-semibold text-white truncate">
                      {folder.name}
                    </p>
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
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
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
                          ? 'Reconnecting...'
                          : isConnected
                            ? 'Rescan Folder'
                            : 'Reconnect Folder'}
                      </span>
                    </button>

                    {onRemoveSavedFolder && (
                      <button
                        type="button"
                        onClick={() => onRemoveSavedFolder(folder.id)}
                        aria-label={`Remove saved folder ${folder.name}`}
                        title="Forget saved folder"
                        className="verlune-dock-plain-icon inline-flex h-9 w-9 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white transition-colors"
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

      {/* Offline Storage Meter & Cache Status */}
      {(offlineStorage && (offlineStorage.count > 0 || filter === 'offline' || !isOnline)) && (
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
                    Offline Audio Storage
                  </h2>
                  {!isOnline && (
                    <span className="text-xs font-semibold text-amber-300">
                      · Offline Mode Active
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
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-[#D1D5DB] hover:bg-white/15 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear Offline Cache</span>
              </button>
            )}
          </div>

          <div className="space-y-1">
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
          </div>
        </section>
      )}

      {/* Source Filter & Albums vs Tracks View Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full py-0.5">
          {(
            [
              {
                id: 'favourites',
                label:
                  totalFavoritesCount > 0
                    ? `Favourites (${totalFavoritesCount})`
                    : 'Favourites',
                icon: Heart,
              },
              { id: 'local', label: 'Local Drive Collection', icon: HardDrive },
              {
                id: 'offline',
                label:
                  pinnedIds.size > 0
                    ? `Available Offline (${pinnedIds.size})`
                    : 'Available Offline',
                icon: CloudDownload,
              },
              { id: 'upnp', label: 'UPnP Network', icon: Disc3 },
              { id: 'spotify', label: 'Spotify', brand: 'spotify' },
            ] as {
              id: SourceFilter;
              label: string;
              icon?: React.ComponentType<{ className?: string }>;
              brand?: StreamingBrandId;
            }[]
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setFilter(item.id);
                  setSelectedAlbumKey(null);
                }}
                className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  filter === item.id
                    ? 'bg-white border-white text-[#070709] font-semibold'
                    : 'bg-white/[0.06] border-white/15 text-[#9CA3AF] hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                {item.brand ? (
                  <StreamingBrandLogo brand={item.brand} size="sm" />
                ) : Icon ? (
                  <Icon className="h-3.5 w-3.5" />
                ) : null}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Display Mode Switch: Album Format (Default) vs Flat Tracklist */}
        {filter !== 'spotify' && filter !== 'favourites' && (
          <div className="flex items-center gap-1 rounded-full bg-white/[0.04] border border-white/10 p-1 w-fit">
            <button
              type="button"
              onClick={() => setDisplayMode('albums')}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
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
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                displayMode === 'tracks'
                  ? 'bg-white text-[#070709]'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <ListMusic className="h-3.5 w-3.5" />
              <span>All Tracks ({filteredTracks.length})</span>
            </button>
          </div>
        )}
      </div>

      {/* Main Content Area: Unified Favourites OR Spotify Live Browser OR Album/Track Grid */}
      {filter === 'favourites' ? (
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
              label: 'All Sources',
              count: resolvedFavoriteTracks.length + filteredFavoriteStations.length,
            },
            { id: 'radio', label: 'Radio', count: filteredFavoriteStations.length },
            { id: 'mixes', label: 'Mixes & YouTube', count: mixesCount },
            { id: 'spoken', label: 'Podcasts & Books', count: spokenCount },
            { id: 'spotify', label: 'Spotify', count: spotifyFavCount },
            { id: 'local-upnp', label: 'Local & UPnP', count: localUpnpFavCount },
          ];

          return (
            <section aria-label="Unified Favourites" className="space-y-4">
              {totalFavoritesCount > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full py-0.5">
                  {favTabs
                    .filter((t) => t.id === 'all' || t.count > 0)
                    .map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFavoritesSubFilter(tab.id)}
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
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
                      ? 'No Favourites Saved Yet'
                      : 'No Matching Favourites'}
                  </h2>
                  <p className="text-sm text-[#9CA3AF] max-w-md mx-auto">
                    Tap the Heart button on Now Playing, Live Radio, Mixcloud, SoundCloud, Podcasts, Audiobooks, Spotify, UPnP, or Local tracks to keep everything you love in one place.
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
                              setFilter('spotify');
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
                                  className={`absolute inset-0 flex items-center justify-center bg-black/55 transition-opacity ${
                                    isPlayingNow ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                                  }`}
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
                                {playability === 'needs-folder-reconnect' ? (
                                  <button
                                    type="button"
                                    onClick={handlePrimaryAction}
                                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/15 border border-white/20 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25 whitespace-nowrap"
                                  >
                                    <RefreshCw className="h-3.5 w-3.5" />
                                    <span>
                                      {savedFolderHandles.length > 0 ? 'Reconnect' : 'Import'}
                                    </span>
                                  </button>
                                ) : playability === 'needs-spotify-auth' ? (
                                  <button
                                    type="button"
                                    onClick={handlePrimaryAction}
                                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#1DB954]/20 border border-[#1DB954]/40 px-3 py-1.5 text-xs font-semibold text-[#1DB954] hover:bg-[#1DB954]/30 whitespace-nowrap"
                                  >
                                    <span>Connect Spotify</span>
                                  </button>
                                ) : playability === 'needs-abs-auth' ? (
                                  <button
                                    type="button"
                                    onClick={handlePrimaryAction}
                                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/12 border border-white/20 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20 whitespace-nowrap"
                                  >
                                    <span>Reconnect ABS</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={handlePrimaryAction}
                                    aria-label={`Play ${resolvedTrack.title}`}
                                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                      isPlayingNow
                                        ? 'bg-white text-[#070709]'
                                        : 'bg-white/10 text-white hover:bg-white/20'
                                    }`}
                                  >
                                    <Play className="h-3 w-3 fill-current" />
                                    <span>{isPlayingNow ? 'Playing' : 'Play'}</span>
                                  </button>
                                )}

                                {onToggleFavoriteTrack && (
                                  <button
                                    type="button"
                                    onClick={() => onToggleFavoriteTrack(resolvedTrack)}
                                    aria-label={`Remove ${resolvedTrack.title} from favourites`}
                                    aria-pressed={true}
                                    className="flex h-10 w-10 items-center justify-center rounded-full text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors"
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
                          Saved Radio Stations ({filteredFavoriteStations.length})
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
                                    Live Radio
                                    {st.country ? ` · ${st.country}` : ''}
                                    {st.bitrate > 0 ? ` · ${st.bitrate} kbps` : ''}
                                  </p>
                                </button>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onPlayTrack(stationTrack)}
                                    aria-label={`Play ${st.name}`}
                                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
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
                                      className="flex h-10 w-10 items-center justify-center rounded-full text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors"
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
      ) : filter === 'spotify' ? (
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
      ) : filteredTracks.length === 0 ? (
        <div className="tvos-glass rounded-3xl p-12 text-center space-y-4">
          <Music2 className="mx-auto h-10 w-10 text-[#9CA3AF]" />
          <h2 className="font-display text-xl font-semibold text-white">
            No Matching Albums or Tracks
          </h2>
          <p className="text-sm text-[#9CA3AF] max-w-md mx-auto">
            Click &ldquo;Mount Music Folder&rdquo; above or drag a music folder from your computer drive onto this window to organize your collection into albums.
          </p>
        </div>
      ) : displayMode === 'albums' ? (
        activeAlbum ? (
          /* Selected Album Detail View + Ordered Multi-Disc Tracklist */
          <section
            aria-label={`Album ${activeAlbum.album}`}
            className="tvos-glass rounded-3xl p-6 sm:p-8 space-y-8 border border-white/15"
          >
            {/* Top Back Navigation */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
              <button
                type="button"
                onClick={() => setSelectedAlbumKey(null)}
                className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back to All Albums ({albums.length})</span>
              </button>

              <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs text-[#9CA3AF]">
                {activeAlbum.coverResolution && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 text-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      Cover Art: {activeAlbum.coverResolution} px
                      {activeAlbum.artworkUpgraded ? ' (HD Database Upgrade)' : ' (Verified)'}
                    </span>
                  </span>
                )}
              </div>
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
                  <span
                    className={`rounded-full px-3 py-1 font-mono-tabular text-[11px] font-semibold uppercase tracking-wider border ${
                      activeAlbum.isLossless
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/35'
                        : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35'
                    }`}
                  >
                    {activeAlbum.qualityTierLabel ||
                      (activeAlbum.isLossless ? 'Lossless Album' : 'Digital Album')}
                  </span>
                  <span className="rounded-full bg-white/[0.08] border border-white/15 px-3 py-1 font-mono-tabular text-[11px] text-white">
                    {activeAlbum.primaryFormat} · {activeAlbum.bitDepth} / {activeAlbum.sampleRate}
                    {activeAlbum.avgBitrateKbps > 0
                      ? ` · ${activeAlbum.avgBitrateKbps.toLocaleString()} kbps avg`
                      : ''}
                  </span>
                  {activeAlbum.discNumbers.length > 1 && (
                    <span className="rounded-full bg-white/[0.08] border border-white/15 px-3 py-1 font-mono-tabular text-[11px] text-white/90">
                      {activeAlbum.discNumbers.length} Discs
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
                  {activeAlbum.tracks.length === 1 ? 'track' : 'tracks'} · Total Duration{' '}
                  {formatTime(activeAlbum.totalDuration)}
                  {activeAlbum.coverSource ? ` · Artwork: ${activeAlbum.coverSource}` : ''}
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
                    className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors shadow-lg"
                  >
                    <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                    <span>Play Album</span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => onQueueAlbum(activeAlbum.tracks)}
                    className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-5 py-2.5 text-sm font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Album to Queue</span>
                  </motion.button>

                  {onPinAlbum && activeAlbum.tracks.some((t) => canPinTrackOffline(t)) && (() => {
                    const pinnable = activeAlbum.tracks.filter((t) => canPinTrackOffline(t));
                    const allPinned =
                      pinnable.length > 0 && pinnable.every((t) => pinnedIds.has(t.id));
                    const anyPinning = pinnable.some((t) => pinningIds.has(t.id));
                    return (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => onPinAlbum(activeAlbum.tracks)}
                        disabled={anyPinning}
                        className={`inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap disabled:opacity-60 ${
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
                            ? 'Saving Offline...'
                            : allPinned
                              ? 'Available Offline'
                              : 'Save Album Offline'}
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
                        const trackNumDisplay =
                          track.trackNumber ?? idxInDisc + 1;
                        const effectiveBitrate = extractEffectiveBitrateKbps(track);
                        const bitrateText =
                          formatBitrateKbps(effectiveBitrate, { mode: track.bitrateMode }) ??
                          '';
                        const depthAndRate = formatDepthAndSampleRate(
                          track.bitDepth,
                          track.sampleRate
                        );

                        return (
                          <div
                            key={track.id}
                            className={`flex items-center gap-3 sm:gap-4 px-4 py-3 transition-colors ${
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
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] hover:bg-white hover:text-[#070709] text-xs font-mono-tabular text-[#9CA3AF] transition-colors"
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
                              className="min-w-0 flex-1 text-left"
                            >
                              <p className="font-display text-sm sm:text-base font-semibold text-white truncate">
                                {track.title}
                              </p>
                              <p className="text-xs text-[#9CA3AF] truncate">
                                {track.artist}
                                {track.fileSizeLabel ? ` · ${track.fileSizeLabel}` : ''}
                                {pinnedIds.has(track.id) && (
                                  <span className="text-emerald-300 font-medium">
                                    {' '}· Available Offline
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

                            <span className="font-mono-tabular text-xs text-[#9CA3AF] w-12 text-right shrink-0">
                              {formatTime(track.duration)}
                            </span>

                            {onTogglePinTrack && canPinTrackOffline(track) && (
                              <button
                                type="button"
                                onClick={() => onTogglePinTrack(track)}
                                disabled={pinningIds.has(track.id)}
                                title={
                                  pinnedIds.has(track.id)
                                    ? 'Available offline — click to remove from offline cache'
                                    : 'Pin track for offline playback'
                                }
                                aria-label={
                                  pinnedIds.has(track.id)
                                    ? `Remove ${track.title} from offline storage`
                                    : `Pin ${track.title} for offline playback`
                                }
                                aria-pressed={pinnedIds.has(track.id)}
                                className={`verlune-dock-plain-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-50 ${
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

                            {onToggleFavoriteTrack && (() => {
                              const isFav = isFavoriteTrack?.(track) ?? false;
                              return (
                                <button
                                  type="button"
                                  onClick={() => onToggleFavoriteTrack(track)}
                                  title={isFav ? 'Remove from favourites' : 'Save to favourites'}
                                  aria-label={
                                    isFav
                                      ? `Remove ${track.title} from favourites`
                                      : `Save ${track.title} to favourites`
                                  }
                                  aria-pressed={isFav}
                                  className={`verlune-dock-plain-icon flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                                    isFav
                                      ? 'text-rose-400 hover:text-rose-300'
                                      : 'text-[#9CA3AF] hover:text-white'
                                  }`}
                                >
                                  <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                                </button>
                              );
                            })()}

                            <button
                              type="button"
                              onClick={() => onAddToQueue(track)}
                              title="Add track to Up Next queue"
                              aria-label={`Add ${track.title} to queue`}
                              className="verlune-dock-plain-icon flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white transition-colors"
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
          /* Album Grid View (Default View — Click Any Album to Show Tracks) */
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5">
            {albums.map((album) => {
              const hasActiveTrack = album.tracks.some((t) => t.id === currentTrackId);

              return (
                <div
                  key={album.key}
                  className={`tvos-glass verlune-browse-card group relative flex flex-col overflow-hidden rounded-2xl sm:rounded-3xl p-2.5 sm:p-4 transition-[transform,border-color,background-color] duration-200 hover:scale-[1.015] active:scale-[0.985] ${
                    hasActiveTrack
                      ? 'border-white/30 bg-white/[0.08]'
                      : 'hover:border-white/20'
                  }`}
                  style={{
                    boxShadow: hasActiveTrack
                      ? `0 24px 52px -14px ${(album.palette?.glow ?? 'rgba(255,255,255,0.25)')}`
                      : undefined,
                  }}
                >
                  {/* Clickable Album Cover -> Opens Album Tracklist */}
                  <div className="relative aspect-square w-full overflow-hidden rounded-xl sm:rounded-2xl bg-black/40">
                    <button
                      type="button"
                      onClick={() => setSelectedAlbumKey(album.key)}
                      aria-label={`Open album ${album.album} by ${album.artist}`}
                      className="verlune-artwork-trigger block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      <img
                        src={album.coverUrl}
                        alt={`${album.album} cover`}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 sm:from-black/85 via-black/10 sm:via-black/15 to-transparent opacity-70 sm:opacity-80 group-hover:opacity-95 transition-opacity" />
                    </button>

                    {/* Top-Left Format / Lossless Badge (hidden on <640px phones to keep cover art pristine) */}
                    <span
                      className={`hidden sm:inline-block pointer-events-none absolute top-3 left-3 rounded-full px-2.5 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase tracking-wider border ${
                        album.isLossless
                          ? 'bg-sky-950/85 text-sky-200 border-sky-400/35'
                          : 'bg-emerald-950/85 text-emerald-200 border-emerald-400/35'
                      }`}
                    >
                      {album.primaryFormat}
                      {album.avgBitrateKbps > 0
                        ? ` · ${album.avgBitrateKbps.toLocaleString()} kbps`
                        : ''}
                    </span>

                    {/* Top-Right HD Cover Resolution Badge (hidden on <640px phones) */}
                    {album.coverResolution && (
                      <span className="hidden sm:inline-block pointer-events-none absolute top-3 right-3 rounded-full bg-black/75 border border-white/15 px-2 py-0.5 font-mono-tabular text-[10px] text-white/85">
                        {album.coverResolution}
                      </span>
                    )}

                    {/* Bottom Track Count Pill (desktop/tablet) & Play Album Action Button */}
                    <div className="absolute bottom-2.5 sm:bottom-3 left-2.5 sm:left-3 right-2.5 sm:right-3 flex items-center justify-end sm:justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedAlbumKey(album.key)}
                        className="hidden sm:inline-block font-mono-tabular text-[11px] font-medium text-white/95 bg-black/75 px-3 py-1 rounded-full border border-white/15 truncate hover:bg-black/90"
                      >
                        {album.tracks.length}{' '}
                        {album.tracks.length === 1 ? 'track' : 'tracks'}
                        {album.discNumbers.length > 1
                          ? ` · ${album.discNumbers.length} CDs`
                          : ''}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayAlbum(
                            attachCollectionToTracks(album.tracks, {
                              key: `local-album:${album.key}`,
                              type: 'album',
                              title: album.album,
                              subtitle: album.artist,
                              coverUrl: album.coverUrl,
                              trackCount: album.tracks.length,
                            }),
                            0
                          );
                        }}
                        title={`Play album ${album.album}`}
                        aria-label={`Play album ${album.album}`}
                        className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg hover:scale-105 transition-transform"
                      >
                        <Play className="h-3.5 w-3.5 sm:h-4 sm:w-4 fill-current translate-x-[1px]" />
                      </button>
                    </div>
                  </div>

                  {/* Album Title, Artist & View Tracks Footer */}
                  <div className="mt-2.5 sm:mt-4 flex items-start justify-between gap-1.5 sm:gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSelectedAlbumKey(album.key)}
                      className="min-w-0 flex-1 text-left space-y-0.5 sm:space-y-1"
                    >
                      <p className="font-display text-sm sm:text-lg font-bold text-white truncate">
                        {album.album}
                      </p>
                      <p className="text-xs sm:text-sm text-[#9CA3AF] truncate">{album.artist}</p>
                      <p className="sm:hidden font-mono-tabular text-[10px] text-[#9CA3AF] truncate pt-0.5">
                        {album.primaryFormat} · {album.tracks.length}{' '}
                        {album.tracks.length === 1 ? 'track' : 'tracks'}
                      </p>
                      <p className="hidden sm:block font-mono-tabular text-[11px] text-[#9CA3AF] truncate pt-0.5">
                        {[
                          formatDepthAndSampleRate(album.bitDepth, album.sampleRate),
                          formatTime(album.totalDuration),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        {album.tracks.length > 0 &&
                        album.tracks.every((t) => pinnedIds.has(t.id)) ? (
                          <span className="text-emerald-300 font-medium"> · Offline</span>
                        ) : null}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => onQueueAlbum(album.tracks)}
                      title={`Add ${album.album} to queue`}
                      aria-label={`Add ${album.album} to queue`}
                      className="verlune-dock-plain-icon mt-0.5 sm:mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/80 hover:text-white transition-colors"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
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
                style={{
                  boxShadow: isActive
                    ? `0 24px 52px -14px ${(track.palette?.glow ?? 'rgba(255,255,255,0.25)')}`
                    : undefined,
                }}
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
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-70 group-hover:opacity-95 transition-opacity" />

                  <div className="absolute bottom-3 left-3 right-3 flex items-center justify-end gap-2">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg opacity-0 group-hover:opacity-100 transition-opacity">
                      <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                    </span>
                  </div>
                </button>

                <div className="mt-4 flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track)}
                    className="min-w-0 flex-1 text-left space-y-1"
                  >
                    <p className="font-display text-lg font-bold text-white truncate">
                      {track.title}
                    </p>
                    <p className="text-sm text-[#9CA3AF] truncate">
                      {track.artist} · {track.album}
                    </p>
                    <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-tabular text-[11px] text-white/75">
                      <span>{summaryLine}</span>
                      {track.duration > 0 && (
                        <>
                          <span aria-hidden="true" className="text-white/30">
                            ·
                          </span>
                          <span>{formatTime(track.duration)}</span>
                        </>
                      )}
                      {pinnedIds.has(track.id) && (
                        <>
                          <span aria-hidden="true" className="text-white/30">
                            ·
                          </span>
                          <span className="font-medium text-emerald-300">
                            Available Offline
                          </span>
                        </>
                      )}
                    </div>
                  </button>

                  <div className="mt-1 flex items-center gap-1 shrink-0">
                    {onTogglePinTrack && canPinTrackOffline(track) && (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.88 }}
                        onClick={() => onTogglePinTrack(track)}
                        disabled={pinningIds.has(track.id)}
                        aria-label={
                          pinnedIds.has(track.id)
                            ? `Remove ${track.title} from offline storage`
                            : `Pin ${track.title} for offline playback`
                        }
                        title={
                          pinnedIds.has(track.id)
                            ? 'Available offline — click to remove'
                            : 'Pin track for offline playback'
                        }
                        className={`verlune-dock-plain-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-50 ${
                          pinnedIds.has(track.id)
                            ? 'text-emerald-300 hover:text-emerald-200'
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
                      </motion.button>
                    )}

                    {onToggleFavoriteTrack && (() => {
                      const isFav = isFavoriteTrack?.(track) ?? false;
                      return (
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.88 }}
                          onClick={() => onToggleFavoriteTrack(track)}
                          aria-label={
                            isFav
                              ? `Remove ${track.title} from favourites`
                              : `Save ${track.title} to favourites`
                          }
                          aria-pressed={isFav}
                          title={isFav ? 'Remove from favourites' : 'Save to favourites'}
                          className={`verlune-dock-plain-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                            isFav
                              ? 'text-rose-400 hover:text-rose-300'
                              : 'text-white/80 hover:text-white'
                          }`}
                        >
                          <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                        </motion.button>
                      );
                    })()}

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.88 }}
                      onClick={() => onAddToQueue(track)}
                      aria-label={`Add ${track.title} to queue`}
                      className="verlune-dock-plain-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/80 hover:text-white transition-colors"
                    >
                      <Plus className="h-4 w-4" />
                    </motion.button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Dual Action Callout: Mount Entire Computer Music Folder OR Drop Individual Audio Files */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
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
                Mount Local Computer Music Folder
              </p>
              <p className="text-xs text-[#9CA3AF]">
                Groups albums &amp; multi-disc sets, verifies kbps bitrates, and upgrades low-res covers (&lt;{MIN_ACCEPTABLE_ARTWORK_PX}px) to {TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX} HD
              </p>
            </div>
          </div>
          <span className="w-full sm:w-auto text-center rounded-full bg-white px-4 py-2.5 sm:py-2 text-xs font-semibold text-[#070709] whitespace-nowrap shrink-0">
            Select Folder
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
                Drop Folder or Audio Files Anywhere
              </p>
              <p className="text-xs text-[#9CA3AF]">
                Drag a music directory from Finder / Explorer to automatically build your Album collection
              </p>
            </div>
          </div>
          <span className="w-full sm:w-auto text-center px-4 py-2.5 sm:py-2 text-xs font-medium text-white/80 whitespace-nowrap shrink-0">
            Select Files
          </span>
        </motion.button>
      </div>

      {/* Saved Mixed Playlists (PocketBase playlists) */}
      {playlists.length > 0 && (
        <section aria-label="Saved Playlists" className="space-y-4">
          <div className="flex items-center gap-2.5">
            <ListMusic className="h-5 w-5 text-white/80" />
            <h2 className="font-display text-xl font-bold text-white">
              Saved Mixed Playlists
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
            {playlists.map((pl) => (
              <motion.div
                key={pl.id}
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.98 }}
                transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                className="tvos-glass flex items-center justify-between gap-4 rounded-2xl p-4"
              >
                <button
                  type="button"
                  onClick={() => onLoadPlaylist(pl)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="font-display text-base font-semibold text-white truncate">
                    {pl.name}
                  </p>
                  <p className="mt-0.5 text-xs text-[#9CA3AF] font-mono-tabular">
                    {pl.tracks.length} tracks · Mixed Sources
                  </p>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onLoadPlaylist(pl)}
                    aria-label={`Play ${pl.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#070709]"
                  >
                    <Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePlaylist(pl.id)}
                    aria-label={`Delete ${pl.name}`}
                    className="verlune-dock-plain-icon flex h-8 w-8 items-center justify-center rounded-full text-[#9CA3AF] hover:text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        </section>
      )}

      {/* Listening History (PocketBase listening_history) */}
      {history.length > 0 && (
        <section aria-label="Recent Listening History" className="space-y-4">
          <div className="flex items-center gap-2.5">
            <Clock className="h-5 w-5 text-white/80" />
            <h2 className="font-display text-xl font-bold text-white">
              Recent Listening History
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
                  className="group flex w-full items-center justify-between gap-4 rounded-2xl px-2.5 py-2.5 text-left transition-colors hover:bg-white/[0.06] active:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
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
                    {new Date(item.playedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
});
