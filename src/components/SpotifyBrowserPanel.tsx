import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  Disc3,
  ExternalLink,
  Heart,
  History,
  Home,
  Info,
  Library,
  ListMusic,
  LogIn,
  LogOut,
  MonitorSpeaker,
  Music2,
  Play,
  Plus,
  RefreshCw,
  Search,
  User,
} from 'lucide-react';
import type { SpotifyAdapterStatus } from '../audio/SpotifyAdapter';
import {
  SPOTIFY_BROWSE_CATEGORIES,
  spotifyService,
  type SpotifyArtistDetails,
  type SpotifyCategoryContent,
  type SpotifyConfigInfo,
  type SpotifySearchResults,
} from '../services/spotifyService';
import type {
  SpotifyArtistSummary,
  SpotifyBrowseCategory,
  SpotifyDevice,
  SpotifyPlaylistSummary,
  SpotifySavedAlbum,
  SpotifyUserProfile,
  Track,
} from '../types/media';
import { formatTime } from '../utils/lrcParser';
import { StreamingBrandLogo } from './StreamingBrandLogo';

type SpotifyTopSection = 'home' | 'browse' | 'library' | 'search';
type SpotifyLibrarySubTab = 'playlists' | 'saved-tracks' | 'saved-albums' | 'recently-played';
type SearchFilterType = 'all' | 'tracks' | 'artists' | 'albums' | 'playlists';
type TopTimeRange = 'short_term' | 'medium_term' | 'long_term';

type SpotifyRoute =
  | { kind: 'home' }
  | { kind: 'browse' }
  | { kind: 'library'; subTab: SpotifyLibrarySubTab }
  | { kind: 'search'; query: string }
  | { kind: 'album'; album: SpotifySavedAlbum }
  | { kind: 'playlist'; playlist: SpotifyPlaylistSummary }
  | { kind: 'artist'; artistId: string; nameHint?: string; preview?: SpotifyArtistSummary }
  | { kind: 'category'; category: SpotifyBrowseCategory };

interface SpotifyContextRequest {
  uri: string;
  title: string;
  subtitle: string;
  coverUrl: string;
  type: 'playlist' | 'album' | 'artist';
  startOffsetUri?: string;
}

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
  onPlaySpotifyContext: (context: SpotifyContextRequest) => void;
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
  onPlaySpotifyContext,
  onAddToQueue,
  onQueueCollection,
}: SpotifyBrowserPanelProps) {
  const [clientIdInput, setClientIdInput] = useState(initialClientId);
  const [copiedUri, setCopiedUri] = useState(false);
  const [isRefreshingDevices, setIsRefreshingDevices] = useState(false);

  // Navigation history stack (Back / Forward like Spotify desktop app)
  const [navStack, setNavStack] = useState<SpotifyRoute[]>([{ kind: 'home' }]);
  const [navIndex, setNavIndex] = useState(0);
  const route = navStack[navIndex] ?? { kind: 'home' };

  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [startingContextId, setStartingContextId] = useState<string | null>(null);

  // Home Hub Data
  const [homeLoaded, setHomeLoaded] = useState(false);
  const [topTracksRange, setTopTracksRange] = useState<TopTimeRange>('medium_term');
  const [topTracks, setTopTracks] = useState<Track[]>([]);
  const [topArtists, setTopArtists] = useState<SpotifyArtistSummary[]>([]);
  const [newReleases, setNewReleases] = useState<SpotifySavedAlbum[]>([]);

  // Browse Categories
  const [categories, setCategories] = useState<SpotifyBrowseCategory[]>(SPOTIFY_BROWSE_CATEGORIES);
  const [categoryContent, setCategoryContent] = useState<SpotifyCategoryContent | null>(null);

  // Library Data
  const [savedTracks, setSavedTracks] = useState<Track[]>([]);
  const [savedTracksHasMore, setSavedTracksHasMore] = useState(false);
  const [savedTracksTotal, setSavedTracksTotal] = useState(0);

  const [savedAlbums, setSavedAlbums] = useState<SpotifySavedAlbum[]>([]);
  const [savedAlbumsHasMore, setSavedAlbumsHasMore] = useState(false);

  const [playlists, setPlaylists] = useState<SpotifyPlaylistSummary[]>([]);
  const [playlistsHasMore, setPlaylistsHasMore] = useState(false);

  const [recentTracks, setRecentTracks] = useState<Track[]>([]);

  // Detail Views Data
  const [activeAlbumDetail, setActiveAlbumDetail] = useState<SpotifySavedAlbum | null>(null);
  const [activePlaylistTracks, setActivePlaylistTracks] = useState<Track[]>([]);
  const [activePlaylistTotal, setActivePlaylistTotal] = useState(0);
  const [activePlaylistRestricted, setActivePlaylistRestricted] = useState(false);
  const [activeArtistDetail, setActiveArtistDetail] = useState<SpotifyArtistDetails | null>(null);

  // Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState<SearchFilterType>('all');
  const [searchResults, setSearchResults] = useState<SpotifySearchResults | null>(null);
  const [isSearching, setIsSearching] = useState(false);

  const detailLoadSeqRef = useRef(0);

  const redirectUri = config?.redirectUri || `${window.location.origin}/`;
  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  const navigateTo = useCallback(
    (next: SpotifyRoute) => {
      setLoadError(null);
      setNavStack((prev) => {
        const sliced = prev.slice(0, navIndex + 1);
        return [...sliced, next];
      });
      setNavIndex((prev) => prev + 1);
    },
    [navIndex]
  );

  const canGoBack = navIndex > 0;
  const canGoForward = navIndex < navStack.length - 1;

  const handleGoBack = () => {
    if (canGoBack) {
      setLoadError(null);
      setNavIndex((i) => Math.max(0, i - 1));
    }
  };

  const handleGoForward = () => {
    if (canGoForward) {
      setLoadError(null);
      setNavIndex((i) => Math.min(navStack.length - 1, i + 1));
    }
  };

  const activeTopSection: SpotifyTopSection =
    route.kind === 'home'
      ? 'home'
      : route.kind === 'browse' || route.kind === 'category'
        ? 'browse'
        : route.kind === 'search'
          ? 'search'
          : 'library';

  const activeLibrarySubTab: SpotifyLibrarySubTab =
    route.kind === 'library' ? route.subTab : 'playlists';

  const handleCopyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const loadHomeData = useCallback(
    async (range: TopTimeRange = 'medium_term') => {
      if (!user) return;
      setIsLoading(true);
      setLoadError(null);
      try {
        const [plRes, albumRes, tracksRes, artistsRes, releasesRes, catsRes] = await Promise.all([
          spotifyService.getPlaylists(0, 24).catch(() => ({ playlists: [], hasMore: false, total: 0 })),
          spotifyService.getSavedAlbums(0, 12).catch(() => ({ albums: [], hasMore: false, total: 0 })),
          spotifyService.getTopTracks(10, range),
          spotifyService.getTopArtists(10, range),
          spotifyService.getNewReleases(10),
          spotifyService.getBrowseCategories(),
        ]);

        if (plRes.playlists.length > 0) setPlaylists(plRes.playlists);
        setPlaylistsHasMore(plRes.hasMore);
        if (albumRes.albums.length > 0) setSavedAlbums(albumRes.albums);
        setSavedAlbumsHasMore(albumRes.hasMore);
        setTopTracks(tracksRes);
        setTopArtists(artistsRes);
        setNewReleases(releasesRes);
        setCategories(catsRes);
        setHomeLoaded(true);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Unable to load Spotify home');
      } finally {
        setIsLoading(false);
      }
    },
    [user]
  );

  const loadLibrarySection = useCallback(
    async (subTab: SpotifyLibrarySubTab) => {
      if (!user) return;
      setLoadError(null);
      setIsLoading(true);
      try {
        if (subTab === 'playlists') {
          const res = await spotifyService.getPlaylists(0, 30);
          setPlaylists(res.playlists);
          setPlaylistsHasMore(res.hasMore);
        } else if (subTab === 'saved-tracks') {
          const res = await spotifyService.getSavedTracks(0, 30);
          setSavedTracks(res.tracks);
          setSavedTracksHasMore(res.hasMore);
          setSavedTracksTotal(res.total);
        } else if (subTab === 'saved-albums') {
          const res = await spotifyService.getSavedAlbums(0, 24);
          setSavedAlbums(res.albums);
          setSavedAlbumsHasMore(res.hasMore);
        } else if (subTab === 'recently-played') {
          const tracks = await spotifyService.getRecentlyPlayed(30);
          setRecentTracks(tracks);
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Unable to load Spotify library');
      } finally {
        setIsLoading(false);
      }
    },
    [user]
  );

  // Sync data when route changes (supports Back / Forward navigation smoothly)
  useEffect(() => {
    if (!user) {
      setHomeLoaded(false);
      return;
    }

    const seq = ++detailLoadSeqRef.current;

    if (route.kind === 'home') {
      if (!homeLoaded) {
        void loadHomeData(topTracksRange);
      }
    } else if (route.kind === 'browse') {
      if (categories.length === 0) {
        void spotifyService.getBrowseCategories().then((cats) => {
          if (detailLoadSeqRef.current === seq) setCategories(cats);
        });
      }
    } else if (route.kind === 'library') {
      void loadLibrarySection(route.subTab);
    } else if (route.kind === 'album') {
      if (route.album.tracks.length > 0) {
        setActiveAlbumDetail(route.album);
      } else {
        setActiveAlbumDetail(route.album);
        setIsLoading(true);
        void spotifyService
          .getAlbumTracks(route.album.id)
          .then((full) => {
            if (detailLoadSeqRef.current === seq) setActiveAlbumDetail(full);
          })
          .catch((err) => {
            if (detailLoadSeqRef.current === seq) {
              setLoadError(err instanceof Error ? err.message : 'Failed to load album tracks');
            }
          })
          .finally(() => {
            if (detailLoadSeqRef.current === seq) setIsLoading(false);
          });
      }
    } else if (route.kind === 'playlist') {
      setActivePlaylistTracks([]);
      setActivePlaylistTotal(route.playlist.totalTracks);
      setActivePlaylistRestricted(false);
      setIsLoading(true);
      void spotifyService
        .getPlaylistTracks(route.playlist.id, 0, 50)
        .then((res) => {
          if (detailLoadSeqRef.current !== seq) return;
          setActivePlaylistTracks(res.tracks);
          setActivePlaylistTotal(res.total || route.playlist.totalTracks);
          setActivePlaylistRestricted(Boolean(res.restricted));
        })
        .catch((err) => {
          if (detailLoadSeqRef.current !== seq) return;
          setLoadError(err instanceof Error ? err.message : 'Failed to load playlist tracks');
        })
        .finally(() => {
          if (detailLoadSeqRef.current === seq) setIsLoading(false);
        });
    } else if (route.kind === 'artist') {
      setActiveArtistDetail(
        route.preview
          ? { artist: route.preview, topTracks: [], albums: [] }
          : {
              artist: {
                id: route.artistId,
                uri: `spotify:artist:${route.artistId}`,
                name: route.nameHint || 'Artist',
                coverUrl: '',
                genres: [],
              },
              topTracks: [],
              albums: [],
            }
      );
      setIsLoading(true);
      void spotifyService
        .getArtistDetails(route.artistId, route.nameHint || route.preview?.name || '')
        .then((details) => {
          if (detailLoadSeqRef.current === seq) {
            setActiveArtistDetail({
              artist: details.artist.coverUrl || !route.preview ? details.artist : route.preview,
              topTracks: details.topTracks,
              albums: details.albums,
            });
          }
        })
        .catch((err) => {
          if (detailLoadSeqRef.current === seq) {
            setLoadError(err instanceof Error ? err.message : 'Failed to load artist details');
          }
        })
        .finally(() => {
          if (detailLoadSeqRef.current === seq) setIsLoading(false);
        });
    } else if (route.kind === 'category') {
      setCategoryContent(null);
      setIsLoading(true);
      void spotifyService
        .getCategoryBrowseContent(route.category)
        .then((content) => {
          if (detailLoadSeqRef.current === seq) setCategoryContent(content);
        })
        .catch((err) => {
          if (detailLoadSeqRef.current === seq) {
            setLoadError(err instanceof Error ? err.message : 'Failed to load category');
          }
        })
        .finally(() => {
          if (detailLoadSeqRef.current === seq) setIsLoading(false);
        });
    }
  }, [
    user,
    route,
    homeLoaded,
    topTracksRange,
    loadHomeData,
    loadLibrarySection,
    categories.length,
  ]);

  const handleChangeTopRange = async (range: TopTimeRange) => {
    setTopTracksRange(range);
    try {
      const [tracksRes, artistsRes] = await Promise.all([
        spotifyService.getTopTracks(10, range),
        spotifyService.getTopArtists(10, range),
      ]);
      setTopTracks(tracksRes);
      setTopArtists(artistsRes);
    } catch {
      // Ignore partial error
    }
  };

  const handleOpenAlbum = (album: SpotifySavedAlbum) => {
    navigateTo({ kind: 'album', album });
  };

  const handleOpenPlaylist = (playlist: SpotifyPlaylistSummary) => {
    navigateTo({ kind: 'playlist', playlist });
  };

  const handleOpenArtist = (artistId: string, nameHint?: string, preview?: SpotifyArtistSummary) => {
    if (!artistId) return;
    navigateTo({ kind: 'artist', artistId, nameHint, preview });
  };

  const handleOpenCategory = (category: SpotifyBrowseCategory) => {
    navigateTo({ kind: 'category', category });
  };

  // Direct Play handlers for cards (Hover Play button!)
  const handleQuickPlayPlaylist = async (pl: SpotifyPlaylistSummary, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setStartingContextId(pl.id);
    setLoadError(null);
    try {
      const res = await spotifyService.getPlaylistTracks(pl.id, 0, 50);
      if (res.tracks.length > 0) {
        onPlayCollection(res.tracks, 0);
      } else {
        onPlaySpotifyContext({
          uri: pl.uri || `spotify:playlist:${pl.id}`,
          title: pl.name,
          subtitle: `Playlist by ${pl.ownerName}`,
          coverUrl: pl.coverUrl,
          type: 'playlist',
        });
      }
    } catch {
      onPlaySpotifyContext({
        uri: pl.uri || `spotify:playlist:${pl.id}`,
        title: pl.name,
        subtitle: `Playlist by ${pl.ownerName}`,
        coverUrl: pl.coverUrl,
        type: 'playlist',
      });
    } finally {
      setStartingContextId(null);
    }
  };

  const handleQuickPlayAlbum = async (album: SpotifySavedAlbum, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (album.tracks.length > 0) {
      onPlayCollection(album.tracks, 0);
      return;
    }
    setStartingContextId(album.id);
    setLoadError(null);
    try {
      const full = await spotifyService.getAlbumTracks(album.id);
      if (full.tracks.length > 0) {
        onPlayCollection(full.tracks, 0);
      } else {
        onPlaySpotifyContext({
          uri: album.uri || `spotify:album:${album.id}`,
          title: album.name,
          subtitle: album.artist,
          coverUrl: album.coverUrl,
          type: 'album',
        });
      }
    } catch {
      onPlaySpotifyContext({
        uri: album.uri || `spotify:album:${album.id}`,
        title: album.name,
        subtitle: album.artist,
        coverUrl: album.coverUrl,
        type: 'album',
      });
    } finally {
      setStartingContextId(null);
    }
  };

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

  const handleRunSearch = async (e?: React.FormEvent, overrideQuery?: string) => {
    e?.preventDefault();
    const q = (overrideQuery ?? searchQuery).trim();
    if (!q) {
      navigateTo({ kind: 'search', query: '' });
      setSearchResults(null);
      return;
    }
    navigateTo({ kind: 'search', query: q });
    setSearchFilter('all');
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
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                Sign in with Spotify Premium
              </h2>
              <p className="text-xs font-medium text-[#4ade80]">
                OAuth PKCE · Official Web Playback SDK
              </p>
              <p className="text-sm text-[#9CA3AF] max-w-2xl pt-0.5">
                Connect your Spotify Premium account to browse Home recommendations, Genres, Artists, Liked Songs, Saved Albums, Playlists, and the full Spotify catalogue directly inside Lyssnup.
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

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-4 border-t border-white/10">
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

  // Quick-Access Tiles (Playlists + Saved Albums combined, Spotify Home top 6 grid)
  const quickAccessItems: Array<
    | { kind: 'playlist'; id: string; title: string; coverUrl: string; data: SpotifyPlaylistSummary }
    | { kind: 'album'; id: string; title: string; coverUrl: string; data: SpotifySavedAlbum }
  > = [
    ...playlists.slice(0, 4).map((p) => ({
      kind: 'playlist' as const,
      id: `pl-${p.id}`,
      title: p.name,
      coverUrl: p.coverUrl,
      data: p,
    })),
    ...savedAlbums.slice(0, 4).map((a) => ({
      kind: 'album' as const,
      id: `al-${a.id}`,
      title: a.name,
      coverUrl: a.coverUrl,
      data: a,
    })),
  ].slice(0, 6);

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
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <h2 className="font-display text-lg font-bold text-white">
                  {user.displayName}
                </h2>
                <span aria-hidden="true" className="text-white/30">·</span>
                <span className={user.product === 'premium' ? 'font-medium text-[#4ade80]' : 'font-medium text-amber-300'}>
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
              className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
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

      {/* Spotify Desktop App Navigation Chrome: History (< >) + Primary Tabs + Search */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* History Back / Forward */}
          <div className="flex items-center gap-1 rounded-full bg-white/[0.04] border border-white/10 p-1">
            <button
              type="button"
              onClick={handleGoBack}
              disabled={!canGoBack}
              aria-label="Go back"
              title="Back"
              className="flex h-8 w-8 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleGoForward}
              disabled={!canGoForward}
              aria-label="Go forward"
              title="Forward"
              className="flex h-8 w-8 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Primary Sections */}
          <nav
            aria-label="Spotify Navigation"
            className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-full bg-white/[0.04] border border-white/10 p-1 max-w-full"
          >
            {(
              [
                { id: 'home', label: 'Home', icon: Home },
                { id: 'browse', label: 'Browse', icon: Compass },
                { id: 'library', label: 'Your Library', icon: Library },
                { id: 'search', label: 'Search', icon: Search },
              ] as {
                id: SpotifyTopSection;
                label: string;
                icon: React.ComponentType<{ className?: string }>;
              }[]
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTopSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (tab.id === 'home') navigateTo({ kind: 'home' });
                    else if (tab.id === 'browse') navigateTo({ kind: 'browse' });
                    else if (tab.id === 'library') {
                      navigateTo({ kind: 'library', subTab: activeLibrarySubTab });
                    } else {
                      navigateTo({ kind: 'search', query: searchQuery.trim() });
                    }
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
          </nav>
        </div>

        <form onSubmit={(e) => void handleRunSearch(e)} className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                const next = e.target.value;
                setSearchQuery(next);
                if (!next.trim()) {
                  setSearchResults(null);
                }
              }}
              placeholder="What do you want to play?"
              className="w-full rounded-full bg-white/[0.06] border border-white/15 pl-10 pr-4 py-2 text-xs sm:text-sm text-white placeholder-[#9CA3AF]/70 focus:border-[#1DB954]/60 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={isSearching || !searchQuery.trim()}
            className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isSearching ? 'Searching...' : 'Search'}
          </button>
        </form>
      </div>

      {/* Your Library Sub-Filters */}
      {route.kind === 'library' && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'playlists', label: 'Playlists', icon: ListMusic },
              { id: 'saved-tracks', label: 'Liked Songs', icon: Heart },
              { id: 'saved-albums', label: 'Saved Albums', icon: Disc3 },
              { id: 'recently-played', label: 'Recently Played', icon: History },
            ] as {
              id: SpotifyLibrarySubTab;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
            }[]
          ).map((sub) => {
            const Icon = sub.icon;
            const active = route.subTab === sub.id;
            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => navigateTo({ kind: 'library', subTab: sub.id })}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors border ${
                  active
                    ? 'bg-white text-[#070709] border-white font-semibold'
                    : 'bg-white/[0.05] text-[#D1D5DB] border-white/10 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{sub.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {loadError && (
        <div className="flex items-start gap-2.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-xs text-rose-100">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
          <span>{loadError}</span>
        </div>
      )}

      {/* ===================== DETAIL ROUTE: ALBUM ===================== */}
      {route.kind === 'album' && (() => {
        const album = activeAlbumDetail ?? route.album;
        return (
          <section className="tvos-glass rounded-3xl p-6 space-y-6 border border-white/15">
            <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
              <div className="h-44 w-44 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/40">
                {album.coverUrl ? (
                  <img
                    src={album.coverUrl}
                    alt={album.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <Disc3 className="h-12 w-12 text-white/30" />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
                <p className="text-xs font-medium text-[#9CA3AF]">Album</p>
                <h3 className="font-display text-2xl sm:text-3xl font-bold text-white truncate">
                  {album.name}
                </h3>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-sm text-[#D1D5DB]">
                  {album.tracks[0]?.spotifyArtistId ? (
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenArtist(album.tracks[0].spotifyArtistId!, album.artist)
                      }
                      className="font-semibold text-white hover:underline"
                    >
                      {album.artist}
                    </button>
                  ) : (
                    <span className="font-semibold text-white">{album.artist}</span>
                  )}
                  {album.releaseDate && (
                    <>
                      <span aria-hidden="true" className="text-white/35">·</span>
                      <span className="font-mono-tabular text-[#9CA3AF]">
                        {album.releaseDate.slice(0, 4)}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true" className="text-white/35">·</span>
                  <span className="font-mono-tabular text-[#9CA3AF]">
                    {album.tracks.length || album.totalTracks} songs
                  </span>
                </div>
                <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      album.tracks.length > 0
                        ? onPlayCollection(album.tracks, 0)
                        : onPlaySpotifyContext({
                            uri: album.uri || `spotify:album:${album.id}`,
                            title: album.name,
                            subtitle: album.artist,
                            coverUrl: album.coverUrl,
                            type: 'album',
                          })
                    }
                    className="inline-flex items-center gap-2 rounded-full bg-[#1DB954] px-5 py-2.5 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>Play Album</span>
                  </button>
                  {album.tracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onQueueCollection(album.tracks)}
                      className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2.5 text-xs font-medium text-white hover:bg-white/15"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add to Queue</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {isLoading && album.tracks.length === 0 ? (
              <p className="text-sm text-[#9CA3AF] py-8 text-center">Loading album tracks...</p>
            ) : (
              <SpotifyTrackList
                tracks={album.tracks}
                currentTrackId={currentTrackId}
                onPlayTrack={(idx) => onPlayCollection(album.tracks, idx)}
                onAddToQueue={onAddToQueue}
                onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
              />
            )}
          </section>
        );
      })()}

      {/* ===================== DETAIL ROUTE: PLAYLIST ===================== */}
      {route.kind === 'playlist' && (() => {
        const pl = route.playlist;
        const trackCountLabel =
          activePlaylistTracks.length > 0
            ? `${activePlaylistTracks.length} tracks loaded`
            : activePlaylistTotal > 0
              ? `${activePlaylistTotal} tracks`
              : 'Spotify Playlist';

        return (
          <section className="tvos-glass rounded-3xl p-6 space-y-6 border border-white/15">
            <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
              <div className="h-44 w-44 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/40">
                {pl.coverUrl ? (
                  <img
                    src={pl.coverUrl}
                    alt={pl.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <ListMusic className="h-12 w-12 text-white/30" />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
                <p className="text-xs font-medium text-[#9CA3AF]">Playlist</p>
                <h3 className="font-display text-2xl sm:text-3xl font-bold text-white truncate">
                  {pl.name}
                </h3>
                {pl.description && (
                  <p className="text-xs text-[#9CA3AF] line-clamp-2 max-w-2xl">
                    {pl.description.replace(/<[^>]+>/g, '')}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs text-[#9CA3AF]">
                  <span className="font-medium text-white/90">By {pl.ownerName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{trackCountLabel}</span>
                </div>

                {/* Play button ALWAYS available — uses tracklist if loaded, or direct Spotify context URI */}
                <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (activePlaylistTracks.length > 0) {
                        onPlayCollection(activePlaylistTracks, 0);
                      } else {
                        onPlaySpotifyContext({
                          uri: pl.uri || `spotify:playlist:${pl.id}`,
                          title: pl.name,
                          subtitle: `Playlist by ${pl.ownerName}`,
                          coverUrl: pl.coverUrl,
                          type: 'playlist',
                        });
                      }
                    }}
                    className="inline-flex items-center gap-2 rounded-full bg-[#1DB954] px-5 py-2.5 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] shadow-[0_6px_20px_rgba(29,185,84,0.28)]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>
                      {activePlaylistTracks.length > 0 ? 'Play Playlist' : 'Stream Playlist on Spotify'}
                    </span>
                  </button>

                  {activePlaylistTracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onQueueCollection(activePlaylistTracks)}
                      className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2.5 text-xs font-medium text-white hover:bg-white/15"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add All to Queue</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {isLoading ? (
              <p className="text-sm text-[#9CA3AF] py-8 text-center">Loading playlist tracks...</p>
            ) : activePlaylistTracks.length > 0 ? (
              <SpotifyTrackList
                tracks={activePlaylistTracks}
                currentTrackId={currentTrackId}
                onPlayTrack={(idx) => onPlayCollection(activePlaylistTracks, idx)}
                onAddToQueue={onAddToQueue}
                onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
              />
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl bg-white/[0.04] border border-white/10 px-5 py-4">
                <div className="flex items-start gap-3">
                  <Info className="h-4 w-4 shrink-0 text-[#4ade80] mt-0.5" />
                  <div className="space-y-1 text-xs">
                    <p className="font-semibold text-white">
                      {activePlaylistRestricted
                        ? 'Direct Playlist Playback Ready'
                        : 'Ready to Stream Playlist'}
                    </p>
                    <p className="text-[#9CA3AF] leading-relaxed">
                      {activePlaylistRestricted
                        ? "Spotify's 2026 Development Mode restricts reading tracklists on playlists owned by other users. Press Stream Playlist on Spotify above to play the full playlist — Lyssnup will automatically display the live playing track title, cover art, progress bar, and Next/Previous track controls."
                        : 'Press Play above to stream this playlist directly through your active Spotify playback device.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onPlaySpotifyContext({
                      uri: pl.uri || `spotify:playlist:${pl.id}`,
                      title: pl.name,
                      subtitle: `Playlist by ${pl.ownerName}`,
                      coverUrl: pl.coverUrl,
                      type: 'playlist',
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#1DB954] px-4 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Play Now</span>
                </button>
              </div>
            )}
          </section>
        );
      })()}

      {/* ===================== DETAIL ROUTE: ARTIST ===================== */}
      {route.kind === 'artist' && (() => {
        const artist = activeArtistDetail?.artist;
        const tracks = activeArtistDetail?.topTracks || [];
        const discography = activeArtistDetail?.albums || [];

        return (
          <section className="space-y-6">
            <div className="tvos-glass rounded-3xl p-6 border border-white/15 flex flex-col sm:flex-row items-center sm:items-end gap-6">
              <div className="h-40 w-40 shrink-0 overflow-hidden rounded-full border border-white/15 bg-black/40">
                {artist?.coverUrl ? (
                  <img
                    src={artist.coverUrl}
                    alt={artist.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <User className="h-12 w-12 text-white/30" />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
                <p className="text-xs font-medium text-[#4ade80]">Artist</p>
                <h3 className="font-display text-2xl sm:text-4xl font-bold text-white truncate">
                  {artist?.name || route.nameHint || 'Artist'}
                </h3>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs text-[#9CA3AF]">
                  {typeof artist?.followers === 'number' && artist.followers > 0 && (
                    <span className="font-mono-tabular">
                      {artist.followers.toLocaleString()} followers
                    </span>
                  )}
                  {artist?.genres && artist.genres.length > 0 && (
                    <>
                      {typeof artist.followers === 'number' && artist.followers > 0 && (
                        <span aria-hidden="true">·</span>
                      )}
                      <span className="capitalize">{artist.genres.join(' · ')}</span>
                    </>
                  )}
                </div>
                <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (tracks.length > 0) {
                        onPlayCollection(tracks, 0);
                      } else if (artist) {
                        onPlaySpotifyContext({
                          uri: artist.uri,
                          title: artist.name,
                          subtitle: 'Artist Radio',
                          coverUrl: artist.coverUrl,
                          type: 'artist',
                        });
                      }
                    }}
                    className="inline-flex items-center gap-2 rounded-full bg-[#1DB954] px-5 py-2.5 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>Play Popular</span>
                  </button>
                  {tracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onQueueCollection(tracks)}
                      className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2.5 text-xs font-medium text-white hover:bg-white/15"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Queue Top Tracks</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {isLoading && tracks.length === 0 && discography.length === 0 ? (
              <div className="tvos-glass rounded-3xl p-10 text-center text-sm text-[#9CA3AF]">
                Loading artist tracks &amp; discography...
              </div>
            ) : (
              <>
                {tracks.length > 0 && (
                  <div className="tvos-glass rounded-3xl p-5 sm:p-6 space-y-4">
                    <h4 className="font-display text-lg font-bold text-white">Popular Tracks</h4>
                    <SpotifyTrackList
                      tracks={tracks}
                      currentTrackId={currentTrackId}
                      onPlayTrack={(idx) => onPlayCollection(tracks, idx)}
                      onAddToQueue={onAddToQueue}
                      onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                    />
                  </div>
                )}

                {discography.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="font-display text-lg font-bold text-white">Discography</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                      {discography.map((alb) => (
                        <AlbumCard
                          key={alb.id}
                          album={alb}
                          isStarting={startingContextId === alb.id}
                          onOpen={() => handleOpenAlbum(alb)}
                          onPlay={(e) => void handleQuickPlayAlbum(alb, e)}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        );
      })()}

      {/* ===================== DETAIL ROUTE: CATEGORY / GENRE HUB ===================== */}
      {route.kind === 'category' && (
        <section className="space-y-6">
          <div
            className="rounded-3xl p-6 sm:p-8 border border-white/15 flex flex-col sm:flex-row sm:items-end justify-between gap-4"
            style={{
              background: `linear-gradient(135deg, ${route.category.accentColor}cc 0%, rgba(12,13,18,0.92) 78%)`,
            }}
          >
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-white/80">Genre &amp; Mood Hub</p>
              <h3 className="font-display text-3xl sm:text-4xl font-bold text-white">
                {route.category.name}
              </h3>
              <p className="text-xs text-white/80">
                Curated playlists, albums, and standout tracks on Spotify
              </p>
            </div>
            {categoryContent && categoryContent.tracks.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayCollection(categoryContent.tracks, 0)}
                className="inline-flex items-center gap-2 rounded-full bg-[#1DB954] px-5 py-2.5 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] w-fit shrink-0"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Play {route.category.name} Mix</span>
              </button>
            )}
          </div>

          {isLoading && !categoryContent ? (
            <div className="tvos-glass rounded-3xl p-10 text-center text-sm text-[#9CA3AF]">
              Loading {route.category.name} playlists &amp; releases...
            </div>
          ) : categoryContent ? (
            <>
              {categoryContent.playlists.length > 0 && (
                <div className="space-y-3">
                  <h4 className="font-display text-lg font-bold text-white">
                    {route.category.name} Playlists
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {categoryContent.playlists.map((pl) => (
                      <PlaylistCard
                        key={pl.id}
                        playlist={pl}
                        isStarting={startingContextId === pl.id}
                        onOpen={() => handleOpenPlaylist(pl)}
                        onPlay={(e) => void handleQuickPlayPlaylist(pl, e)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {categoryContent.albums.length > 0 && (
                <div className="space-y-3">
                  <h4 className="font-display text-lg font-bold text-white">Albums</h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {categoryContent.albums.map((alb) => (
                      <AlbumCard
                        key={alb.id}
                        album={alb}
                        isStarting={startingContextId === alb.id}
                        onOpen={() => handleOpenAlbum(alb)}
                        onPlay={(e) => void handleQuickPlayAlbum(alb, e)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {categoryContent.tracks.length > 0 && (
                <div className="tvos-glass rounded-3xl p-5 sm:p-6 space-y-4">
                  <h4 className="font-display text-lg font-bold text-white">Popular Songs</h4>
                  <SpotifyTrackList
                    tracks={categoryContent.tracks}
                    currentTrackId={currentTrackId}
                    onPlayTrack={(idx) => onPlayCollection(categoryContent.tracks, idx)}
                    onAddToQueue={onAddToQueue}
                    onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                  />
                </div>
              )}
            </>
          ) : null}
        </section>
      )}

      {/* ===================== TOP VIEW: SPOTIFY HOME ===================== */}
      {route.kind === 'home' && (
        <div className="space-y-8">
          {/* Quick-Access 6-Tile Grid (Spotify Desktop Home Header) */}
          {quickAccessItems.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xl font-bold text-white">Jump Back In</h3>
                <button
                  type="button"
                  onClick={() => navigateTo({ kind: 'library', subTab: 'playlists' })}
                  className="text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors"
                >
                  Show all
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {quickAccessItems.map((item) => {
                  const isBusy =
                    startingContextId ===
                    (item.kind === 'playlist' ? item.data.id : item.data.id);
                  return (
                    <div
                      key={item.id}
                      onClick={() =>
                        item.kind === 'playlist'
                          ? handleOpenPlaylist(item.data)
                          : handleOpenAlbum(item.data)
                      }
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          if (item.kind === 'playlist') handleOpenPlaylist(item.data);
                          else handleOpenAlbum(item.data);
                        }
                      }}
                      className="group relative flex items-center gap-3.5 overflow-hidden rounded-2xl bg-white/[0.06] border border-white/10 pr-3 hover:bg-white/[0.11] transition-colors cursor-pointer"
                    >
                      <div className="h-16 w-16 shrink-0 bg-black/40 overflow-hidden">
                        {item.coverUrl ? (
                          <img
                            src={item.coverUrl}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center">
                            <ListMusic className="h-6 w-6 text-white/30" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-display text-sm font-bold text-white truncate">
                          {item.title}
                        </p>
                        <p className="text-[11px] text-[#9CA3AF] truncate">
                          {item.kind === 'playlist'
                            ? `Playlist · ${item.data.ownerName}`
                            : `Album · ${item.data.artist}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          if (item.kind === 'playlist') void handleQuickPlayPlaylist(item.data, e);
                          else void handleQuickPlayAlbum(item.data, e);
                        }}
                        aria-label={`Play ${item.title}`}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1DB954] text-[#04140A] opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity shadow-lg hover:scale-105"
                      >
                        {isBusy ? (
                          <RefreshCw className="h-4 w-4 animate-spin" />
                        ) : (
                          <Play className="h-4 w-4 fill-current ml-0.5" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {isLoading && !homeLoaded ? (
            <div className="tvos-glass rounded-3xl p-10 text-center text-sm text-[#9CA3AF]">
              Loading your Spotify Home feed...
            </div>
          ) : (
            <>
              {/* Your Top Artists */}
              {topArtists.length > 0 && (
                <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-xl font-bold text-white">Your Top Artists</h3>
                    <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] border border-white/10 p-1">
                      {(
                        [
                          { id: 'short_term', label: '4 Weeks' },
                          { id: 'medium_term', label: '6 Months' },
                          { id: 'long_term', label: 'All Time' },
                        ] as { id: TopTimeRange; label: string }[]
                      ).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => void handleChangeTopRange(r.id)}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            topTracksRange === r.id
                              ? 'bg-white text-[#070709]'
                              : 'text-[#9CA3AF] hover:text-white'
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {topArtists.slice(0, 5).map((artist) => (
                      <ArtistCard
                        key={artist.id}
                        artist={artist}
                        onOpen={() => handleOpenArtist(artist.id, artist.name, artist)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Your Top Tracks */}
              {topTracks.length > 0 && (
                <section className="tvos-glass rounded-3xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">On Repeat · Your Top Tracks</h3>
                      <p className="text-xs text-[#9CA3AF]">
                        Your most-played Spotify tracks
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onPlayCollection(topTracks, 0)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#1DB954] px-4 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760]"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>Play Mix</span>
                    </button>
                  </div>
                  <SpotifyTrackList
                    tracks={topTracks.slice(0, 8)}
                    currentTrackId={currentTrackId}
                    onPlayTrack={(idx) => onPlayCollection(topTracks, idx)}
                    onAddToQueue={onAddToQueue}
                    onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                  />
                </section>
              )}

              {/* New Releases */}
              {newReleases.length > 0 && (
                <section className="space-y-3">
                  <h3 className="font-display text-xl font-bold text-white">New Releases</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {newReleases.slice(0, 10).map((alb) => (
                      <AlbumCard
                        key={alb.id}
                        album={alb}
                        isStarting={startingContextId === alb.id}
                        onOpen={() => handleOpenAlbum(alb)}
                        onPlay={(e) => void handleQuickPlayAlbum(alb, e)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Your Playlists Shelf */}
              {playlists.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-xl font-bold text-white">Your Playlists</h3>
                    <button
                      type="button"
                      onClick={() => navigateTo({ kind: 'library', subTab: 'playlists' })}
                      className="text-xs font-medium text-[#9CA3AF] hover:text-white"
                    >
                      See all
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {playlists.slice(0, 5).map((pl) => (
                      <PlaylistCard
                        key={pl.id}
                        playlist={pl}
                        isStarting={startingContextId === pl.id}
                        onOpen={() => handleOpenPlaylist(pl)}
                        onPlay={(e) => void handleQuickPlayPlaylist(pl, e)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* ===================== TOP VIEW: BROWSE GENRES & MOODS ===================== */}
      {route.kind === 'browse' && (
        <section className="space-y-4">
          <div>
            <h3 className="font-display text-xl font-bold text-white">Browse Genres &amp; Moods</h3>
            <p className="text-xs text-[#9CA3AF]">
              Explore curated playlists, albums, and mixes across Spotify genres
            </p>
          </div>
          <CategoryGrid categories={categories} onSelect={handleOpenCategory} />
        </section>
      )}

      {/* ===================== TOP VIEW: LIBRARY SUB-TABS ===================== */}
      {route.kind === 'library' && route.subTab === 'saved-tracks' && (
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
                onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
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
      )}

      {route.kind === 'library' && route.subTab === 'saved-albums' && (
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
                  <AlbumCard
                    key={album.id}
                    album={album}
                    isStarting={startingContextId === album.id}
                    onOpen={() => handleOpenAlbum(album)}
                    onPlay={(e) => void handleQuickPlayAlbum(album, e)}
                  />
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
      )}

      {route.kind === 'library' && route.subTab === 'playlists' && (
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
                  <PlaylistCard
                    key={pl.id}
                    playlist={pl}
                    isStarting={startingContextId === pl.id}
                    onOpen={() => handleOpenPlaylist(pl)}
                    onPlay={(e) => void handleQuickPlayPlaylist(pl, e)}
                  />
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
      )}

      {route.kind === 'library' && route.subTab === 'recently-played' && (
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
              onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
            />
          )}
        </section>
      )}

      {/* ===================== TOP VIEW: SEARCH ===================== */}
      {route.kind === 'search' && (
        <section className="space-y-6">
          {!searchResults ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xl font-bold text-white">Browse All</h3>
                <span className="text-xs text-[#9CA3AF]">
                  Or search songs, artists, albums, and playlists above
                </span>
              </div>
              <CategoryGrid categories={categories} onSelect={handleOpenCategory} />
            </div>
          ) : (
            <>
              {/* Filter Segmented Control */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'tracks', label: `Songs (${searchResults.tracks.length})` },
                    { id: 'artists', label: `Artists (${searchResults.artists.length})` },
                    { id: 'albums', label: `Albums (${searchResults.albums.length})` },
                    { id: 'playlists', label: `Playlists (${searchResults.playlists.length})` },
                  ] as { id: SearchFilterType; label: string }[]
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setSearchFilter(pill.id)}
                    className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors ${
                      searchFilter === pill.id
                        ? 'bg-white text-[#070709] border-white font-semibold'
                        : 'bg-white/[0.05] text-[#D1D5DB] border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              {/* Spotify "Top Result + Songs" Two-Column Hero Split when Filter === 'all' */}
              {searchFilter === 'all' &&
                (searchResults.tracks.length > 0 || searchResults.artists.length > 0) && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                    {/* Top Result Hero */}
                    {(() => {
                      const topArtist = searchResults.artists[0];
                      const topTrack = searchResults.tracks[0];
                      if (!topArtist && !topTrack) return null;

                      if (topArtist) {
                        return (
                          <div className="lg:col-span-5 tvos-glass rounded-3xl p-5 flex flex-col justify-between gap-4 border border-white/15">
                            <div className="flex items-center justify-between">
                              <h4 className="font-display text-base font-bold text-white">Top Result</h4>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenArtist(topArtist.id, topArtist.name, topArtist)
                              }
                              className="text-left space-y-4 group"
                            >
                              <div className="h-24 w-24 overflow-hidden rounded-full border border-white/15 bg-black/40">
                                {topArtist.coverUrl ? (
                                  <img
                                    src={topArtist.coverUrl}
                                    alt={topArtist.name}
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center">
                                    <User className="h-8 w-8 text-white/30" />
                                  </div>
                                )}
                              </div>
                              <div className="space-y-1">
                                <p className="font-display text-2xl font-bold text-white truncate group-hover:underline">
                                  {topArtist.name}
                                </p>
                                <p className="text-xs text-[#9CA3AF]">
                                  Artist{topArtist.genres[0] ? ` · ${topArtist.genres[0]}` : ''}
                                </p>
                              </div>
                            </button>
                            {topTrack && (
                              <button
                                type="button"
                                onClick={() => onPlayCollection(searchResults.tracks, 0)}
                                className="inline-flex items-center gap-2 rounded-full bg-[#1DB954] px-4 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] w-fit"
                              >
                                <Play className="h-3.5 w-3.5 fill-current" />
                                <span>Play {topTrack.title}</span>
                              </button>
                            )}
                          </div>
                        );
                      }

                      return (
                        <div className="lg:col-span-5 tvos-glass rounded-3xl p-5 flex flex-col justify-between gap-4 border border-white/15">
                          <h4 className="font-display text-base font-bold text-white">Top Result</h4>
                          <div className="space-y-3">
                            <div className="h-24 w-24 overflow-hidden rounded-2xl border border-white/15 bg-black/40">
                              {topTrack.coverUrl && (
                                <img
                                  src={topTrack.coverUrl}
                                  alt={topTrack.title}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              )}
                            </div>
                            <p className="font-display text-2xl font-bold text-white truncate">
                              {topTrack.title}
                            </p>
                            <p className="text-xs text-[#9CA3AF] truncate">
                              Song · {topTrack.artist}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onPlayCollection(searchResults.tracks, 0)}
                            className="inline-flex items-center gap-2 rounded-full bg-[#1DB954] px-4 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] w-fit"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                            <span>Play</span>
                          </button>
                        </div>
                      );
                    })()}

                    {/* Songs List */}
                    {searchResults.tracks.length > 0 && (
                      <div className="lg:col-span-7 tvos-glass rounded-3xl p-5 space-y-3 border border-white/15">
                        <h4 className="font-display text-base font-bold text-white">Songs</h4>
                        <SpotifyTrackList
                          tracks={searchResults.tracks.slice(0, 5)}
                          currentTrackId={currentTrackId}
                          onPlayTrack={(idx) => onPlayCollection(searchResults.tracks, idx)}
                          onAddToQueue={onAddToQueue}
                          onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                        />
                      </div>
                    )}
                  </div>
                )}

              {searchFilter === 'tracks' && searchResults.tracks.length > 0 && (
                <div className="tvos-glass rounded-3xl p-5 sm:p-6 space-y-4">
                  <h4 className="font-display text-lg font-bold text-white">Songs</h4>
                  <SpotifyTrackList
                    tracks={searchResults.tracks}
                    currentTrackId={currentTrackId}
                    onPlayTrack={(idx) => onPlayCollection(searchResults.tracks, idx)}
                    onAddToQueue={onAddToQueue}
                    onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                  />
                </div>
              )}

              {(searchFilter === 'all' || searchFilter === 'artists') &&
                searchResults.artists.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="font-display text-lg font-bold text-white">Artists</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                      {searchResults.artists.map((artist) => (
                        <ArtistCard
                          key={artist.id}
                          artist={artist}
                          onOpen={() => handleOpenArtist(artist.id, artist.name, artist)}
                        />
                      ))}
                    </div>
                  </div>
                )}

              {(searchFilter === 'all' || searchFilter === 'albums') &&
                searchResults.albums.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="font-display text-lg font-bold text-white">Albums</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                      {searchResults.albums.map((album) => (
                        <AlbumCard
                          key={album.id}
                          album={album}
                          isStarting={startingContextId === album.id}
                          onOpen={() => handleOpenAlbum(album)}
                          onPlay={(e) => void handleQuickPlayAlbum(album, e)}
                        />
                      ))}
                    </div>
                  </div>
                )}

              {(searchFilter === 'all' || searchFilter === 'playlists') &&
                searchResults.playlists.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="font-display text-lg font-bold text-white">Playlists</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                      {searchResults.playlists.map((pl) => (
                        <PlaylistCard
                          key={pl.id}
                          playlist={pl}
                          isStarting={startingContextId === pl.id}
                          onOpen={() => handleOpenPlaylist(pl)}
                          onPlay={(e) => void handleQuickPlayPlaylist(pl, e)}
                        />
                      ))}
                    </div>
                  </div>
                )}

              {searchResults.tracks.length === 0 &&
                searchResults.artists.length === 0 &&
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

/* ==================== Reusable Spotify Cards & Track List ==================== */

function CategoryGrid({
  categories,
  onSelect,
}: {
  categories: SpotifyBrowseCategory[];
  onSelect: (cat: SpotifyBrowseCategory) => void;
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
      {categories.map((cat) => (
        <button
          key={cat.id}
          type="button"
          onClick={() => onSelect(cat)}
          style={{ backgroundColor: cat.accentColor }}
          className="group relative h-28 sm:h-32 overflow-hidden rounded-2xl p-4 text-left transition-transform duration-200 hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-white"
        >
          <span className="relative z-10 font-display text-base sm:text-lg font-bold text-white leading-tight block pr-12">
            {cat.name}
          </span>
          <div className="absolute -bottom-3 -right-3 h-20 w-20 rotate-[22deg] overflow-hidden rounded-xl bg-black/25 shadow-lg transition-transform duration-300 group-hover:scale-105">
            {cat.iconUrl ? (
              <img
                src={cat.iconUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Music2 className="h-8 w-8 text-white/45" />
              </div>
            )}
          </div>
        </button>
      ))}
    </div>
  );
}

function PlaylistCard({
  playlist,
  isStarting,
  onOpen,
  onPlay,
}: {
  playlist: SpotifyPlaylistSummary;
  isStarting: boolean;
  onOpen: () => void;
  onPlay: (e: React.MouseEvent) => void;
}) {
  return (
    <div
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      className="tvos-glass group rounded-3xl p-4 flex flex-col gap-3 text-left hover:border-white/25 transition-colors cursor-pointer"
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-white/10 bg-black/40">
        {playlist.coverUrl ? (
          <img
            src={playlist.coverUrl}
            alt={playlist.name}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <ListMusic className="h-10 w-10 text-white/30" />
          </div>
        )}
        <button
          type="button"
          onClick={onPlay}
          aria-label={`Play playlist ${playlist.name}`}
          className="absolute bottom-2.5 right-2.5 flex h-11 w-11 items-center justify-center rounded-full bg-[#1DB954] text-[#04140A] shadow-[0_8px_20px_rgba(0,0,0,0.45)] opacity-95 sm:opacity-0 sm:translate-y-1 sm:group-hover:opacity-100 sm:group-hover:translate-y-0 focus-visible:opacity-100 transition-all hover:scale-105 hover:bg-[#1ed760]"
        >
          {isStarting ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4 fill-current ml-0.5" />
          )}
        </button>
      </div>
      <div className="min-w-0 space-y-0.5">
        <p className="font-display text-sm sm:text-base font-bold text-white truncate">
          {playlist.name}
        </p>
        <p className="text-xs text-[#9CA3AF] truncate">
          By {playlist.ownerName}
          {playlist.totalTracks > 0 ? ` · ${playlist.totalTracks} tracks` : ''}
        </p>
      </div>
    </div>
  );
}

function AlbumCard({
  album,
  isStarting,
  onOpen,
  onPlay,
}: {
  album: SpotifySavedAlbum;
  isStarting: boolean;
  onOpen: () => void;
  onPlay: (e: React.MouseEvent) => void;
}) {
  return (
    <div
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      className="tvos-glass group rounded-3xl p-4 flex flex-col gap-3 text-left hover:border-white/25 transition-colors cursor-pointer"
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-white/10 bg-black/40">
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
        <button
          type="button"
          onClick={onPlay}
          aria-label={`Play album ${album.name}`}
          className="absolute bottom-2.5 right-2.5 flex h-11 w-11 items-center justify-center rounded-full bg-[#1DB954] text-[#04140A] shadow-[0_8px_20px_rgba(0,0,0,0.45)] opacity-95 sm:opacity-0 sm:translate-y-1 sm:group-hover:opacity-100 sm:group-hover:translate-y-0 focus-visible:opacity-100 transition-all hover:scale-105 hover:bg-[#1ed760]"
        >
          {isStarting ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4 fill-current ml-0.5" />
          )}
        </button>
      </div>
      <div className="min-w-0 space-y-0.5">
        <p className="font-display text-sm sm:text-base font-bold text-white truncate">
          {album.name}
        </p>
        <p className="text-xs text-[#9CA3AF] truncate">{album.artist}</p>
      </div>
    </div>
  );
}

function ArtistCard({
  artist,
  onOpen,
}: {
  artist: SpotifyArtistSummary;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="tvos-glass group rounded-3xl p-4 flex flex-col items-center gap-3 text-center hover:border-white/25 transition-colors"
    >
      <div className="aspect-square w-full max-w-[160px] overflow-hidden rounded-full border border-white/15 bg-black/40">
        {artist.coverUrl ? (
          <img
            src={artist.coverUrl}
            alt={artist.name}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <User className="h-10 w-10 text-white/30" />
          </div>
        )}
      </div>
      <div className="w-full min-w-0 space-y-0.5">
        <p className="font-display text-sm font-bold text-white truncate">{artist.name}</p>
        <p className="text-xs text-[#9CA3AF]">Artist</p>
      </div>
    </button>
  );
}

interface SpotifyTrackListProps {
  tracks: Track[];
  currentTrackId: string;
  onPlayTrack: (index: number) => void;
  onAddToQueue: (track: Track) => void;
  onOpenArtist?: (artistId: string, name: string) => void;
}

function SpotifyTrackList({
  tracks,
  currentTrackId,
  onPlayTrack,
  onAddToQueue,
  onOpenArtist,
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

            <div className="min-w-0 flex-1 text-left">
              <button
                type="button"
                onClick={() => onPlayTrack(idx)}
                className="block w-full text-left font-display text-sm font-semibold text-white truncate hover:underline"
              >
                {track.title}
              </button>
              <div className="flex items-center gap-1.5 text-xs text-[#9CA3AF] truncate">
                {track.spotifyArtistId && onOpenArtist ? (
                  <button
                    type="button"
                    onClick={() => onOpenArtist(track.spotifyArtistId!, track.artist)}
                    className="hover:text-white hover:underline truncate"
                  >
                    {track.artist}
                  </button>
                ) : (
                  <span className="truncate">{track.artist}</span>
                )}
                <span aria-hidden="true">·</span>
                <span className="truncate">{track.album}</span>
              </div>
            </div>

            <span className="hidden sm:inline font-mono-tabular text-xs text-[#9CA3AF] shrink-0">
              {formatTime(track.duration)}
            </span>

            <button
              type="button"
              onClick={() => onAddToQueue(track)}
              aria-label={`Add ${track.title} to queue`}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[#9CA3AF] hover:bg-white/15 hover:text-white transition-colors"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
