import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Disc3,
  ExternalLink,
  Heart,
  History,
  ListMusic,
  LogIn,
  LogOut,
  MonitorSpeaker,
  Music2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import type { SpotifyAdapterStatus } from '../audio/SpotifyAdapter';
import {
  spotifyService,
  type SpotifyConfigInfo,
  type SpotifySearchResults,
} from '../services/spotifyService';
import type {
  SpotifyDevice,
  SpotifyPlaylistSummary,
  SpotifySavedAlbum,
  SpotifyUserProfile,
  Track,
} from '../types/media';
import { formatTime } from '../utils/lrcParser';
import { StreamingBrandLogo } from './StreamingBrandLogo';

type SpotifyBrowseTab =
  | 'saved-tracks'
  | 'saved-albums'
  | 'playlists'
  | 'recently-played'
  | 'search';

interface SpotifyBrowserPanelProps {
  user: SpotifyUserProfile | null;
  config: SpotifyConfigInfo | null;
  sdkStatus: SpotifyAdapterStatus;
  devices: SpotifyDevice[];
  activeDeviceId: string | null;
  currentTrackId: string;
  isLoggingIn: boolean;
  authError: string | null;
  initialClientId?: string;
  onLogin: (clientId?: string) => Promise<void>;
  onLogout: () => Promise<void>;
  onRefreshDevices: () => Promise<void>;
  onSelectDevice: (deviceId: string | null) => void;
  onPlayCollection: (tracks: Track[], startIndex?: number) => void;
  onAddToQueue: (track: Track) => void;
  onQueueCollection: (tracks: Track[]) => void;
}

export function SpotifyBrowserPanel({
  user,
  config,
  sdkStatus,
  devices,
  activeDeviceId,
  currentTrackId,
  isLoggingIn,
  authError,
  initialClientId = '',
  onLogin,
  onLogout,
  onRefreshDevices,
  onSelectDevice,
  onPlayCollection,
  onAddToQueue,
  onQueueCollection,
}: SpotifyBrowserPanelProps) {
  const [clientIdInput, setClientIdInput] = useState(initialClientId);
  const [copiedUri, setCopiedUri] = useState(false);

  const [activeTab, setActiveTab] = useState<SpotifyBrowseTab>('saved-tracks');
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [savedTracks, setSavedTracks] = useState<Track[]>([]);
  const [savedTracksHasMore, setSavedTracksHasMore] = useState(false);
  const [savedTracksTotal, setSavedTracksTotal] = useState(0);

  const [savedAlbums, setSavedAlbums] = useState<SpotifySavedAlbum[]>([]);
  const [savedAlbumsHasMore, setSavedAlbumsHasMore] = useState(false);
  const [selectedAlbum, setSelectedAlbum] = useState<SpotifySavedAlbum | null>(null);

  const [playlists, setPlaylists] = useState<SpotifyPlaylistSummary[]>([]);
  const [playlistsHasMore, setPlaylistsHasMore] = useState(false);
  const [selectedPlaylist, setSelectedPlaylist] = useState<SpotifyPlaylistSummary | null>(null);
  const [selectedPlaylistTracks, setSelectedPlaylistTracks] = useState<Track[]>([]);

  const [recentTracks, setRecentTracks] = useState<Track[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SpotifySearchResults | null>(null);
  const [isSearching, setIsSearching] = useState(false);

  const [isRefreshingDevices, setIsRefreshingDevices] = useState(false);

  const redirectUri = config?.redirectUri || `${window.location.origin}/`;
  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  const handleCopyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const loadSection = useCallback(
    async (tab: SpotifyBrowseTab) => {
      if (!user) return;
      setLoadError(null);
      setIsLoading(true);
      try {
        if (tab === 'saved-tracks') {
          const res = await spotifyService.getSavedTracks(0, 30);
          setSavedTracks(res.tracks);
          setSavedTracksHasMore(res.hasMore);
          setSavedTracksTotal(res.total);
        } else if (tab === 'saved-albums') {
          const res = await spotifyService.getSavedAlbums(0, 24);
          setSavedAlbums(res.albums);
          setSavedAlbumsHasMore(res.hasMore);
        } else if (tab === 'playlists') {
          const res = await spotifyService.getPlaylists(0, 30);
          setPlaylists(res.playlists);
          setPlaylistsHasMore(res.hasMore);
        } else if (tab === 'recently-played') {
          const tracks = await spotifyService.getRecentlyPlayed(30);
          setRecentTracks(tracks);
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Unable to load Spotify data');
      } finally {
        setIsLoading(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (user && activeTab !== 'search') {
      void loadSection(activeTab);
    }
  }, [user, activeTab, loadSection]);

  const handleLoadMoreTracks = async () => {
    setIsLoading(true);
    try {
      const res = await spotifyService.getSavedTracks(savedTracks.length, 30);
      setSavedTracks((prev) => [...prev, ...res.tracks]);
      setSavedTracksHasMore(res.hasMore);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more tracks');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLoadMoreAlbums = async () => {
    setIsLoading(true);
    try {
      const res = await spotifyService.getSavedAlbums(savedAlbums.length, 24);
      setSavedAlbums((prev) => [...prev, ...res.albums]);
      setSavedAlbumsHasMore(res.hasMore);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more albums');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLoadMorePlaylists = async () => {
    setIsLoading(true);
    try {
      const res = await spotifyService.getPlaylists(playlists.length, 30);
      setPlaylists((prev) => [...prev, ...res.playlists]);
      setPlaylistsHasMore(res.hasMore);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more playlists');
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenAlbum = async (album: SpotifySavedAlbum) => {
    setSelectedAlbum(album);
    setSelectedPlaylist(null);
    if (album.tracks.length === 0) {
      setIsLoading(true);
      setLoadError(null);
      try {
        const full = await spotifyService.getAlbumTracks(album.id);
        setSelectedAlbum(full);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Failed to load album tracks');
      } finally {
        setIsLoading(false);
      }
    }
  };

  const handleOpenPlaylist = async (playlist: SpotifyPlaylistSummary) => {
    setSelectedPlaylist(playlist);
    setSelectedAlbum(null);
    setSelectedPlaylistTracks([]);
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await spotifyService.getPlaylistTracks(playlist.id, 0, 50);
      setSelectedPlaylistTracks(res.tracks);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load playlist tracks');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRunSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setActiveTab('search');
    setSelectedAlbum(null);
    setSelectedPlaylist(null);
    setIsSearching(true);
    setLoadError(null);
    try {
      const results = await spotifyService.searchCatalog(q);
      setSearchResults(results);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Spotify search failed');
    } finally {
      setIsSearching(false);
    }
  };

  const handleRefreshDevicesClick = async () => {
    setIsRefreshingDevices(true);
    try {
      await onRefreshDevices();
    } finally {
      setIsRefreshingDevices(false);
    }
  };

  if (!user) {
    return (
      <section className="tvos-glass rounded-3xl p-6 sm:p-8 border border-[#1DB954]/25 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#1DB954]/15 border border-[#1DB954]/30">
              <StreamingBrandLogo brand="spotify" size="lg" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                  Sign in with Spotify Premium
                </h2>
                <span className="rounded-full bg-[#1DB954]/15 border border-[#1DB954]/35 px-2.5 py-0.5 text-[11px] font-medium text-[#4ade80]">
                  OAuth PKCE · Official Web Playback SDK
                </span>
              </div>
              <p className="text-sm text-[#9CA3AF] max-w-2xl">
                Connect your Spotify Premium account to browse your Liked Songs, Saved Albums, Playlists, Recently Played, and the full Spotify catalogue directly inside Lyssnup.
              </p>
            </div>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            disabled={isLoggingIn}
            onClick={() => void onLogin(clientIdInput)}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#1DB954] px-6 py-3 text-sm font-semibold text-[#04140A] hover:bg-[#1ed760] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 shadow-[0_8px_24px_rgba(29,185,84,0.3)]"
          >
            <LogIn className="h-4 w-4" />
            <span>{isLoggingIn ? 'Waiting for Spotify Login...' : 'Sign in with Spotify'}</span>
          </motion.button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-white/10">
          {!config?.hasEnvClientId && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#D1D5DB]">
                Spotify App Client ID
              </label>
              <input
                type="text"
                value={clientIdInput}
                onChange={(e) => setClientIdInput(e.target.value)}
                placeholder="Paste your 32-character Spotify Client ID"
                className="w-full rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 font-mono-tabular text-xs sm:text-sm text-white placeholder-[#9CA3AF]/50 focus:border-[#1DB954]/60 focus:outline-none"
              />
              <p className="text-[11px] text-[#9CA3AF]">
                From your Spotify Developer Dashboard app settings (or configure <code className="text-white/80">SPOTIFY_CLIENT_ID</code> in environment secrets).
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#D1D5DB]">
              Spotify Redirect URI (Exact Match Required in Developer Dashboard)
            </span>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 font-mono-tabular text-[11px] text-emerald-300">
                {redirectUri}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyRedirectUri()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.08] border border-white/15 px-3.5 py-2.5 text-xs font-medium text-white hover:bg-white/15 shrink-0"
              >
                {copiedUri ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedUri ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <p className="text-[11px] text-[#9CA3AF]">
              {config?.mode === 'browser-pkce'
                ? 'Static site detected: add this exact root URL (including the trailing /) under Redirect URIs in your Spotify App settings, and list your Spotify email under User Management.'
                : 'Add this exact Redirect URI in your Spotify Developer Dashboard, enable Web Playback SDK & Web API, and list your Spotify email under User Management.'}
            </p>
          </div>
        </div>

        {authError && (
          <div className="flex items-start gap-2.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-xs text-rose-100">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
            <span>{authError}</span>
          </div>
        )}
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Connected Account & Playback Device Header */}
      <section className="tvos-glass rounded-3xl p-5 sm:p-6 border border-[#1DB954]/25 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.displayName}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-2xl object-cover border border-white/15"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1DB954]/15 border border-[#1DB954]/30">
                <StreamingBrandLogo brand="spotify" size="lg" />
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-white">
                  {user.displayName}
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide border ${
                    user.product === 'premium'
                      ? 'bg-[#1DB954]/20 text-[#4ade80] border-[#1DB954]/40'
                      : 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                  }`}
                >
                  {user.product === 'premium' ? 'Spotify Premium' : `Tier: ${user.product}`}
                </span>
              </div>
              <p className="text-xs text-[#9CA3AF]">
                {sdkStatus.sdkReady
                  ? 'Browser Web Playback SDK connected (Lyssnup Spatial Player)'
                  : devices.length > 0
                    ? `${devices.length} Spotify Connect device${devices.length === 1 ? '' : 's'} available`
                    : 'Preparing Spotify playback target...'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Target Device Picker */}
            <div className="flex items-center gap-1.5 rounded-full bg-black/45 border border-white/15 px-3 py-1.5">
              <MonitorSpeaker className="h-3.5 w-3.5 text-[#1DB954] shrink-0" />
              <select
                aria-label="Spotify Playback Device"
                value={activeDeviceId ?? (sdkStatus.sdkReady ? sdkStatus.sdkDeviceId ?? '' : '')}
                onChange={(e) => onSelectDevice(e.target.value || null)}
                className="bg-transparent text-xs font-medium text-white focus:outline-none max-w-[220px]"
              >
                {sdkStatus.sdkReady && sdkStatus.sdkDeviceId && (
                  <option value={sdkStatus.sdkDeviceId} className="bg-[#111216] text-white">
                    Lyssnup Spatial Player (This Browser)
                  </option>
                )}
                {devices
                  .filter((d) => d.id !== sdkStatus.sdkDeviceId)
                  .map((d) => (
                    <option key={d.id} value={d.id} className="bg-[#111216] text-white">
                      {d.name} ({d.type}){d.is_active ? ' · Active' : ''}
                    </option>
                  ))}
                {!sdkStatus.sdkReady && devices.length === 0 && (
                  <option value="" className="bg-[#111216] text-white">
                    No active device found
                  </option>
                )}
              </select>
              <button
                type="button"
                onClick={() => void handleRefreshDevicesClick()}
                disabled={isRefreshingDevices}
                title="Refresh Spotify Connect devices"
                aria-label="Refresh Spotify Connect devices"
                className="rounded-full p-1 text-[#9CA3AF] hover:text-white transition-colors"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingDevices ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => void onLogout()}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>

        {user.product !== 'premium' && (
          <div className="flex items-start gap-2.5 rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-3 text-xs text-amber-100">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" />
            <span>
              Spotify Web Playback SDK requires a Spotify Premium subscription. You can still browse your library, and playback requires a Premium account.
            </span>
          </div>
        )}

        {sdkStatus.sdkError && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-sky-500/12 border border-sky-400/30 px-4 py-3 text-xs text-sky-100">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 text-sky-300 mt-0.5" />
              <span>{sdkStatus.sdkError}</span>
            </div>
            {isInIframe && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 whitespace-nowrap shrink-0"
              >
                <span>Open in New Tab</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        )}
      </section>

      {/* Spotify Library Tabs + Catalogue Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar rounded-full bg-white/[0.04] border border-white/10 p-1 w-fit max-w-full">
          {(
            [
              { id: 'saved-tracks', label: 'Liked Songs', icon: Heart },
              { id: 'saved-albums', label: 'Saved Albums', icon: Disc3 },
              { id: 'playlists', label: 'Playlists', icon: ListMusic },
              { id: 'recently-played', label: 'Recently Played', icon: History },
              { id: 'search', label: 'Search Catalogue', icon: Sparkles },
            ] as {
              id: SpotifyBrowseTab;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
            }[]
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setSelectedAlbum(null);
                  setSelectedPlaylist(null);
                }}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  active ? 'bg-[#1DB954] text-[#04140A] font-semibold' : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={(e) => void handleRunSearch(e)} className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Spotify songs, albums, playlists..."
              className="w-full rounded-full bg-white/[0.06] border border-white/15 pl-10 pr-4 py-2 text-xs sm:text-sm text-white placeholder-[#9CA3AF]/70 focus:border-[#1DB954]/60 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={isSearching || !searchQuery.trim()}
            className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 disabled:opacity-50 whitespace-nowrap"
          >
            {isSearching ? 'Searching...' : 'Search'}
          </button>
        </form>
      </div>

      {loadError && (
        <div className="flex items-start gap-2.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-xs text-rose-100">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Selected Album or Playlist Drill-Down */}
      {(selectedAlbum || selectedPlaylist) ? (
        <section className="tvos-glass rounded-3xl p-6 space-y-6 border border-white/15">
          <button
            type="button"
            onClick={() => {
              setSelectedAlbum(null);
              setSelectedPlaylist(null);
            }}
            className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>

          {(() => {
            const title = selectedAlbum ? selectedAlbum.name : selectedPlaylist!.name;
            const subtitle = selectedAlbum
              ? selectedAlbum.artist
              : `Playlist by ${selectedPlaylist!.ownerName}`;
            const cover = selectedAlbum ? selectedAlbum.coverUrl : selectedPlaylist!.coverUrl;
            const tracksList = selectedAlbum ? selectedAlbum.tracks : selectedPlaylistTracks;

            return (
              <>
                <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
                  <div className="h-40 w-40 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/40">
                    {cover ? (
                      <img
                        src={cover}
                        alt={title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Music2 className="h-12 w-12 text-white/30" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
                    <h3 className="font-display text-2xl sm:text-3xl font-bold text-white truncate">
                      {title}
                    </h3>
                    <p className="text-sm text-[#9CA3AF]">{subtitle}</p>
                    <p className="font-mono-tabular text-xs text-white/60">
                      {tracksList.length} tracks loaded
                    </p>
                    {tracksList.length > 0 && (
                      <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => onPlayCollection(tracksList, 0)}
                          className="inline-flex items-center gap-2 rounded-full bg-[#1DB954] px-5 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760]"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span>Play All</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onQueueCollection(tracksList)}
                          className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Add All to Queue</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {isLoading ? (
                  <p className="text-sm text-[#9CA3AF] py-6 text-center">Loading Spotify tracks...</p>
                ) : (
                  <SpotifyTrackList
                    tracks={tracksList}
                    currentTrackId={currentTrackId}
                    onPlayTrack={(idx) => onPlayCollection(tracksList, idx)}
                    onAddToQueue={onAddToQueue}
                  />
                )}
              </>
            );
          })()}
        </section>
      ) : activeTab === 'saved-tracks' ? (
        <section className="tvos-glass rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-bold text-white">Liked Songs</h3>
              <p className="text-xs text-[#9CA3AF]">
                {savedTracksTotal > 0 ? `${savedTracksTotal.toLocaleString()} saved tracks` : 'Your Spotify library tracks'}
              </p>
            </div>
            {savedTracks.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayCollection(savedTracks, 0)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#1DB954] px-4 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760]"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Play Liked Songs</span>
              </button>
            )}
          </div>

          {isLoading && savedTracks.length === 0 ? (
            <p className="text-sm text-[#9CA3AF] py-8 text-center">Loading your Liked Songs...</p>
          ) : savedTracks.length === 0 ? (
            <p className="text-sm text-[#9CA3AF] py-8 text-center">No Liked Songs found in this Spotify account.</p>
          ) : (
            <>
              <SpotifyTrackList
                tracks={savedTracks}
                currentTrackId={currentTrackId}
                onPlayTrack={(idx) => onPlayCollection(savedTracks, idx)}
                onAddToQueue={onAddToQueue}
              />
              {savedTracksHasMore && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => void handleLoadMoreTracks()}
                    className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                  >
                    {isLoading ? 'Loading...' : 'Load More Liked Songs'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ) : activeTab === 'saved-albums' ? (
        <section className="space-y-4">
          {isLoading && savedAlbums.length === 0 ? (
            <div className="tvos-glass rounded-3xl p-10 text-center text-sm text-[#9CA3AF]">
              Loading your Saved Albums...
            </div>
          ) : savedAlbums.length === 0 ? (
            <div className="tvos-glass rounded-3xl p-10 text-center text-sm text-[#9CA3AF]">
              No Saved Albums found in your Spotify library.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
                {savedAlbums.map((album) => (
                  <div
                    key={album.id}
                    className="tvos-glass group rounded-3xl p-4 flex flex-col gap-3 hover:border-white/25 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpenAlbum(album)}
                      className="relative aspect-square w-full overflow-hidden rounded-2xl border border-white/10 bg-black/40"
                    >
                      {album.coverUrl ? (
                        <img
                          src={album.coverUrl}
                          alt={album.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center">
                          <Disc3 className="h-10 w-10 text-white/30" />
                        </div>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleOpenAlbum(album)}
                      className="text-left min-w-0 space-y-0.5"
                    >
                      <p className="font-display text-sm sm:text-base font-bold text-white truncate">
                        {album.name}
                      </p>
                      <p className="text-xs text-[#9CA3AF] truncate">{album.artist}</p>
                      <p className="font-mono-tabular text-[11px] text-white/60">
                        {album.totalTracks} tracks
                      </p>
                    </button>
                  </div>
                ))}
              </div>
              {savedAlbumsHasMore && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => void handleLoadMoreAlbums()}
                    className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2 text-xs font-medium text-white hover:bg-white/15"
                  >
                    {isLoading ? 'Loading...' : 'Load More Albums'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ) : activeTab === 'playlists' ? (
        <section className="space-y-4">
          {isLoading && playlists.length === 0 ? (
            <div className="tvos-glass rounded-3xl p-10 text-center text-sm text-[#9CA3AF]">
              Loading your Playlists...
            </div>
          ) : playlists.length === 0 ? (
            <div className="tvos-glass rounded-3xl p-10 text-center text-sm text-[#9CA3AF]">
              No playlists found in your Spotify account.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
                {playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => void handleOpenPlaylist(pl)}
                    className="tvos-glass group rounded-3xl p-4 flex flex-col gap-3 text-left hover:border-white/25 transition-colors"
                  >
                    <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-white/10 bg-black/40">
                      {pl.coverUrl ? (
                        <img
                          src={pl.coverUrl}
                          alt={pl.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center">
                          <ListMusic className="h-10 w-10 text-white/30" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-display text-sm sm:text-base font-bold text-white truncate">
                        {pl.name}
                      </p>
                      <p className="text-xs text-[#9CA3AF] truncate">By {pl.ownerName}</p>
                      <p className="font-mono-tabular text-[11px] text-white/60">
                        {pl.totalTracks} tracks
                      </p>
                    </div>
                  </button>
                ))}
              </div>
              {playlistsHasMore && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => void handleLoadMorePlaylists()}
                    className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2 text-xs font-medium text-white hover:bg-white/15"
                  >
                    {isLoading ? 'Loading...' : 'Load More Playlists'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ) : activeTab === 'recently-played' ? (
        <section className="tvos-glass rounded-3xl p-5 sm:p-6 space-y-4">
          <h3 className="font-display text-lg font-bold text-white">Recently Played on Spotify</h3>
          {isLoading && recentTracks.length === 0 ? (
            <p className="text-sm text-[#9CA3AF] py-8 text-center">Loading listening history...</p>
          ) : recentTracks.length === 0 ? (
            <p className="text-sm text-[#9CA3AF] py-8 text-center">No recent Spotify playback history yet.</p>
          ) : (
            <SpotifyTrackList
              tracks={recentTracks}
              currentTrackId={currentTrackId}
              onPlayTrack={(idx) => onPlayCollection(recentTracks, idx)}
              onAddToQueue={onAddToQueue}
            />
          )}
        </section>
      ) : (
        /* Catalogue Search Tab */
        <section className="space-y-6">
          {!searchResults ? (
            <div className="tvos-glass rounded-3xl p-10 text-center space-y-2">
              <Search className="mx-auto h-8 w-8 text-[#1DB954]" />
              <p className="font-display text-lg font-semibold text-white">
                Search the Spotify Catalogue
              </p>
              <p className="text-xs sm:text-sm text-[#9CA3AF]">
                Enter an artist, song, album, or playlist above to stream directly from Spotify.
              </p>
            </div>
          ) : (
            <>
              {searchResults.tracks.length > 0 && (
                <div className="tvos-glass rounded-3xl p-5 sm:p-6 space-y-4">
                  <h3 className="font-display text-lg font-bold text-white">Matching Tracks</h3>
                  <SpotifyTrackList
                    tracks={searchResults.tracks}
                    currentTrackId={currentTrackId}
                    onPlayTrack={(idx) => onPlayCollection(searchResults.tracks, idx)}
                    onAddToQueue={onAddToQueue}
                  />
                </div>
              )}

              {searchResults.albums.length > 0 && (
                <div className="space-y-3">
                  <h3 className="font-display text-lg font-bold text-white">Albums</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {searchResults.albums.map((album) => (
                      <button
                        key={album.id}
                        type="button"
                        onClick={() => void handleOpenAlbum(album)}
                        className="tvos-glass group rounded-2xl p-3.5 flex flex-col gap-2.5 text-left hover:border-white/25 transition-colors"
                      >
                        <div className="aspect-square w-full overflow-hidden rounded-xl border border-white/10 bg-black/40">
                          {album.coverUrl && (
                            <img
                              src={album.coverUrl}
                              alt={album.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <p className="font-display text-sm font-bold text-white truncate">
                          {album.name}
                        </p>
                        <p className="text-xs text-[#9CA3AF] truncate">{album.artist}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {searchResults.playlists.length > 0 && (
                <div className="space-y-3">
                  <h3 className="font-display text-lg font-bold text-white">Playlists</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {searchResults.playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => void handleOpenPlaylist(pl)}
                        className="tvos-glass group rounded-2xl p-3.5 flex flex-col gap-2.5 text-left hover:border-white/25 transition-colors"
                      >
                        <div className="aspect-square w-full overflow-hidden rounded-xl border border-white/10 bg-black/40">
                          {pl.coverUrl && (
                            <img
                              src={pl.coverUrl}
                              alt={pl.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <p className="font-display text-sm font-bold text-white truncate">
                          {pl.name}
                        </p>
                        <p className="text-xs text-[#9CA3AF] truncate">{pl.ownerName}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {searchResults.tracks.length === 0 &&
                searchResults.albums.length === 0 &&
                searchResults.playlists.length === 0 && (
                  <div className="tvos-glass rounded-3xl p-10 text-center text-sm text-[#9CA3AF]">
                    No Spotify results matched &ldquo;{searchQuery}&rdquo;.
                  </div>
                )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

interface SpotifyTrackListProps {
  tracks: Track[];
  currentTrackId: string;
  onPlayTrack: (index: number) => void;
  onAddToQueue: (track: Track) => void;
}

function SpotifyTrackList({
  tracks,
  currentTrackId,
  onPlayTrack,
  onAddToQueue,
}: SpotifyTrackListProps) {
  return (
    <div className="divide-y divide-white/[0.06] rounded-2xl bg-black/25 border border-white/10 overflow-hidden">
      {tracks.map((track, idx) => {
        const isActive = track.id === currentTrackId;
        return (
          <div
            key={`${track.id}-${idx}`}
            className={`flex items-center gap-3 px-3.5 py-2.5 transition-colors ${
              isActive ? 'bg-[#1DB954]/15' : 'hover:bg-white/[0.05]'
            }`}
          >
            <button
              type="button"
              onClick={() => onPlayTrack(idx)}
              className="group relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/40"
            >
              {track.coverUrl ? (
                <img
                  src={track.coverUrl}
                  alt={track.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Music2 className="h-4 w-4 text-white/30" />
                </div>
              )}
              <div
                className={`absolute inset-0 flex items-center justify-center bg-black/55 transition-opacity ${
                  isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                <Play className="h-4 w-4 fill-white text-white" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => onPlayTrack(idx)}
              className="min-w-0 flex-1 text-left"
            >
              <p className="font-display text-sm font-semibold text-white truncate">
                {track.title}
              </p>
              <p className="text-xs text-[#9CA3AF] truncate">
                {track.artist} · {track.album}
              </p>
            </button>

            <span className="hidden sm:inline font-mono-tabular text-xs text-[#9CA3AF] shrink-0">
              {formatTime(track.duration)}
            </span>

            <button
              type="button"
              onClick={() => onAddToQueue(track)}
              aria-label={`Add ${track.title} to queue`}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[#9CA3AF] hover:bg-white/15 hover:text-white transition-colors"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
