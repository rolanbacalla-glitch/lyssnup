import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Bookmark,
  Check,
  ChevronDown,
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
  ListPlus,
  LogIn,
  LogOut,
  Mic2,
  MonitorSpeaker,
  MoreHorizontal,
  Music2,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Shuffle,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { preloadSpotifySdk, type SpotifyAdapterStatus } from '../audio/SpotifyAdapter';
import {
  isSpotifyInsufficientScopeError,
  SPOTIFY_BROWSE_CATEGORIES,
  spotifyService,
  type SpotifyArtistDetails,
  type SpotifyCategoryContent,
  type SpotifyConfigInfo,
  type SpotifySearchItemType,
  type SpotifySearchResults,
  type SpotifyShowDetails,
} from '../services/spotifyService';
import type {
  SpotifyArtistSummary,
  SpotifyBrowseCategory,
  SpotifyDevice,
  SpotifyEpisodeSummary,
  SpotifyPlaylistSummary,
  SpotifySavedAlbum,
  SpotifyShowSummary,
  SpotifyUserProfile,
  Track,
} from '../types/media';
import { attachCollectionToTracks } from '../utils/playbackCollection';
import { formatTime } from '../utils/lrcParser';
import { StreamingBrandLogo } from './StreamingBrandLogo';

type SpotifyTopSection = 'home' | 'browse' | 'library' | 'search';
type SpotifyLibrarySubTab =
  | 'playlists'
  | 'saved-tracks'
  | 'saved-albums'
  | 'followed-artists'
  | 'podcasts'
  | 'recently-played';
type SearchFilterType =
  | 'all'
  | 'tracks'
  | 'artists'
  | 'albums'
  | 'playlists'
  | 'shows'
  | 'episodes';
type HomeFilterTab = 'all' | 'playlists' | 'albums' | 'artists' | 'top-tracks' | 'recent';
type TopTimeRange = 'short_term' | 'medium_term' | 'long_term';
type ArtistDiscographyGroup = 'all' | 'album' | 'single' | 'compilation' | 'appears_on';

const DEFAULT_AMBIENT_COLOUR = 'rgba(29, 185, 84, 0.16)';
const AMBIENT_PALETTE = [
  'rgba(29, 185, 84, 0.22)',
  'rgba(0, 133, 133, 0.24)',
  'rgba(32, 56, 160, 0.26)',
  'rgba(139, 92, 246, 0.24)',
  'rgba(236, 72, 153, 0.22)',
  'rgba(217, 119, 6, 0.22)',
];

type SpotifyRoute =
  | { kind: 'home' }
  | { kind: 'browse' }
  | { kind: 'library'; subTab: SpotifyLibrarySubTab }
  | { kind: 'search'; query: string }
  | { kind: 'album'; album: SpotifySavedAlbum }
  | { kind: 'playlist'; playlist: SpotifyPlaylistSummary }
  | { kind: 'artist'; artistId: string; nameHint?: string; preview?: SpotifyArtistSummary }
  | { kind: 'show'; showId: string; preview?: SpotifyShowSummary }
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
  isRestoringSession?: boolean;
  authError: string | null;
  initialClientId?: string;
  onLogin: (clientId?: string) => Promise<boolean | void>;
  onLogout: () => Promise<void>;
  onRefreshDevices: () => Promise<void>;
  onSelectDevice: (deviceId: string | null) => void;
  onPlayCollection: (tracks: Track[], startIndex?: number) => void;
  onPlaySpotifyContext: (context: SpotifyContextRequest) => void;
  onPreparePlaybackGesture?: () => void;
  onAddToQueue: (track: Track) => void;
  onQueueCollection: (tracks: Track[]) => void;
  isFavoriteTrack?: (track: Track) => boolean;
  onToggleFavoriteTrack?: (track: Track) => void;
}

function mergeByKey<T>(existing: T[], incoming: T[], getKey: (item: T) => string): T[] {
  const seen = new Set(existing.map(getKey));
  const merged = [...existing];
  for (const item of incoming) {
    const key = getKey(item);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

export function SpotifyBrowserPanel({
  user,
  config,
  sdkStatus,
  devices,
  activeDeviceId,
  currentTrackId,
  isLoggingIn,
  isRestoringSession = false,
  authError,
  initialClientId = '',
  onLogin,
  onLogout,
  onRefreshDevices,
  onSelectDevice,
  onPlayCollection,
  onPlaySpotifyContext,
  onPreparePlaybackGesture,
  onAddToQueue,
  onQueueCollection,
  isFavoriteTrack,
  onToggleFavoriteTrack,
}: SpotifyBrowserPanelProps) {
  const [clientIdInput, setClientIdInput] = useState(initialClientId);
  useEffect(() => {
    if (initialClientId && !clientIdInput) {
      setClientIdInput(initialClientId);
    }
  }, [initialClientId, clientIdInput]);
  const [copiedUri, setCopiedUri] = useState(false);
  const [isRefreshingDevices, setIsRefreshingDevices] = useState(false);

  // Navigation history stack (Back / Forward like Spotify desktop app)
  const [navStack, setNavStack] = useState<SpotifyRoute[]>([{ kind: 'home' }]);
  const [navIndex, setNavIndex] = useState(0);
  const route = navStack[navIndex] ?? { kind: 'home' };

  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [needsScopeReauth, setNeedsScopeReauth] = useState(false);
  const [startingContextId, setStartingContextId] = useState<string | null>(null);

  // Home & Browse Data
  const [homeLoaded, setHomeLoaded] = useState(false);
  const [topTracksRange, setTopTracksRange] = useState<TopTimeRange>('medium_term');
  const [topTracks, setTopTracks] = useState<Track[]>([]);
  const [topArtists, setTopArtists] = useState<SpotifyArtistSummary[]>([]);
  const [newReleases, setNewReleases] = useState<SpotifySavedAlbum[]>([]);
  const [newReleasesHasMore, setNewReleasesHasMore] = useState(false);

  // Browse Categories
  const [categories, setCategories] = useState<SpotifyBrowseCategory[]>(SPOTIFY_BROWSE_CATEGORIES);
  const [categoryContent, setCategoryContent] = useState<SpotifyCategoryContent | null>(null);
  const [categoryOffset, setCategoryOffset] = useState(0);

  // Library Data
  const [savedTracks, setSavedTracks] = useState<Track[]>([]);
  const [savedTracksHasMore, setSavedTracksHasMore] = useState(false);
  const [savedTracksTotal, setSavedTracksTotal] = useState(0);

  const [savedAlbums, setSavedAlbums] = useState<SpotifySavedAlbum[]>([]);
  const [savedAlbumsHasMore, setSavedAlbumsHasMore] = useState(false);

  const [playlists, setPlaylists] = useState<SpotifyPlaylistSummary[]>([]);
  const [playlistsHasMore, setPlaylistsHasMore] = useState(false);

  const [followedArtists, setFollowedArtists] = useState<SpotifyArtistSummary[]>([]);
  const [followedArtistsAfter, setFollowedArtistsAfter] = useState<string | null>(null);
  const [followedArtistsHasMore, setFollowedArtistsHasMore] = useState(false);

  const [savedShows, setSavedShows] = useState<SpotifyShowSummary[]>([]);
  const [savedShowsHasMore, setSavedShowsHasMore] = useState(false);
  const [savedEpisodes, setSavedEpisodes] = useState<SpotifyEpisodeSummary[]>([]);
  const [savedEpisodesHasMore, setSavedEpisodesHasMore] = useState(false);

  const [recentTracks, setRecentTracks] = useState<Track[]>([]);

  // Detail Views Data
  const [activeAlbumDetail, setActiveAlbumDetail] = useState<SpotifySavedAlbum | null>(null);
  const [activeAlbumSaved, setActiveAlbumSaved] = useState(false);

  const [activePlaylistTracks, setActivePlaylistTracks] = useState<Track[]>([]);
  const [activePlaylistTotal, setActivePlaylistTotal] = useState(0);
  const [activePlaylistHasMore, setActivePlaylistHasMore] = useState(false);
  const [activePlaylistRestricted, setActivePlaylistRestricted] = useState(false);

  const [activeArtistDetail, setActiveArtistDetail] = useState<SpotifyArtistDetails | null>(null);
  const [artistDiscographyGroup, setArtistDiscographyGroup] = useState<ArtistDiscographyGroup>('all');

  const [activeShowDetail, setActiveShowDetail] = useState<SpotifyShowDetails | null>(null);

  // Spotify Library Saved-State Cache (Tracks)
  const [savedTrackIdsMap, setSavedTrackIdsMap] = useState<Record<string, boolean>>({});
  const checkedTrackIdsRef = useRef<Set<string>>(new Set());

  // Playlist Creation & Picker Modal
  const [showCreatePlaylistForm, setShowCreatePlaylistForm] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistDesc, setNewPlaylistDesc] = useState('');
  const [newPlaylistPublic, setNewPlaylistPublic] = useState(false);
  const [isCreatingPlaylist, setIsCreatingPlaylist] = useState(false);
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState<Track | null>(null);
  const [addingToPlaylistId, setAddingToPlaylistId] = useState<string | null>(null);

  // Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState<SearchFilterType>('all');
  const [homeFilter, setHomeFilter] = useState<HomeFilterTab>('all');
  const [showDevSettings, setShowDevSettings] = useState(false);
  const homeContainerRef = useRef<HTMLDivElement | null>(null);
  const [searchResults, setSearchResults] = useState<SpotifySearchResults | null>(null);
  const [searchOffsets, setSearchOffsets] = useState<Record<SearchFilterType, number>>({
    all: 0,
    tracks: 0,
    artists: 0,
    albums: 0,
    playlists: 0,
    shows: 0,
    episodes: 0,
  });
  const [isSearching, setIsSearching] = useState(false);

  const detailLoadSeqRef = useRef(0);

  const redirectUri = config?.redirectUri || `${window.location.origin}/`;
  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  const showTempNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, []);

  const syncTrackSavedStates = useCallback(async (tracks: Track[]) => {
    const uncheckedIds = Array.from(
      new Set(
        tracks
          .filter((t) => !t.isSpokenWord && t.spotifyId && !checkedTrackIdsRef.current.has(t.spotifyId))
          .map((t) => t.spotifyId!)
      )
    ).slice(0, 40);

    if (uncheckedIds.length === 0) return;
    uncheckedIds.forEach((id) => checkedTrackIdsRef.current.add(id));

    try {
      const res = await spotifyService.checkSavedStates('tracks', uncheckedIds);
      if (Object.keys(res.map).length > 0) {
        setSavedTrackIdsMap((prev) => ({ ...prev, ...res.map }));
      }
    } catch {
      // Non-fatal
    }
  }, []);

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

  const handleReconnectForScopes = async () => {
    setNeedsScopeReauth(false);
    setLoadError(null);
    await onLogout();
    await onLogin(clientIdInput);
  };

  const loadHomeData = useCallback(
    async (range: TopTimeRange = 'medium_term') => {
      if (!user) return;
      setIsLoading(true);
      setLoadError(null);
      try {
        const [
          plRes,
          albumRes,
          tracksRes,
          artistsRes,
          releasesRes,
          catsRes,
          recentRes,
          followedRes,
        ] = await Promise.all([
          spotifyService.getPlaylists(0, 24).catch(() => ({ playlists: [], hasMore: false, total: 0 })),
          spotifyService.getSavedAlbums(0, 24).catch(() => ({ albums: [], hasMore: false, total: 0 })),
          spotifyService.getTopTracks(25, range),
          spotifyService.getTopArtists(20, range),
          spotifyService.getNewReleases(20, 0),
          spotifyService.getBrowseCategories(),
          spotifyService.getRecentlyPlayed(30).catch(() => []),
          spotifyService.getFollowedArtists('', 24).catch(() => ({
            artists: [],
            nextAfter: null,
            hasMore: false,
            total: 0,
          })),
        ]);

        if (plRes.playlists.length > 0) setPlaylists(plRes.playlists);
        setPlaylistsHasMore(plRes.hasMore);
        if (albumRes.albums.length > 0) setSavedAlbums(albumRes.albums);
        setSavedAlbumsHasMore(albumRes.hasMore);
        setTopTracks(tracksRes);
        setTopArtists(artistsRes);
        setNewReleases(releasesRes.albums);
        setNewReleasesHasMore(releasesRes.hasMore);
        setCategories(catsRes);
        setRecentTracks(recentRes);
        if (followedRes.artists.length > 0) {
          setFollowedArtists(followedRes.artists);
          setFollowedArtistsAfter(followedRes.nextAfter);
          setFollowedArtistsHasMore(followedRes.hasMore);
        }
        setHomeLoaded(true);
        void syncTrackSavedStates([...tracksRes, ...recentRes]);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Unable to load Spotify home');
      } finally {
        setIsLoading(false);
      }
    },
    [user, syncTrackSavedStates]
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
          const res = await spotifyService.getSavedTracks(0, 40);
          setSavedTracks(res.tracks);
          setSavedTracksHasMore(res.hasMore);
          setSavedTracksTotal(res.total);
          setSavedTrackIdsMap((prev) => {
            const next = { ...prev };
            res.tracks.forEach((t) => {
              if (t.spotifyId) {
                next[t.spotifyId] = true;
                checkedTrackIdsRef.current.add(t.spotifyId);
              }
            });
            return next;
          });
        } else if (subTab === 'saved-albums') {
          const res = await spotifyService.getSavedAlbums(0, 24);
          setSavedAlbums(res.albums);
          setSavedAlbumsHasMore(res.hasMore);
        } else if (subTab === 'followed-artists') {
          const res = await spotifyService.getFollowedArtists('', 24);
          setFollowedArtists(res.artists);
          setFollowedArtistsAfter(res.nextAfter);
          setFollowedArtistsHasMore(res.hasMore);
        } else if (subTab === 'podcasts') {
          const [showsRes, episodesRes] = await Promise.all([
            spotifyService.getSavedShows(0, 24),
            spotifyService.getSavedEpisodes(0, 24),
          ]);
          setSavedShows(showsRes.shows);
          setSavedShowsHasMore(showsRes.hasMore);
          setSavedEpisodes(episodesRes.episodes);
          setSavedEpisodesHasMore(episodesRes.hasMore);
        } else if (subTab === 'recently-played') {
          const tracks = await spotifyService.getRecentlyPlayed(50);
          setRecentTracks(tracks);
          void syncTrackSavedStates(tracks);
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Unable to load Spotify library');
      } finally {
        setIsLoading(false);
      }
    },
    [user, syncTrackSavedStates]
  );

  // Sync data when route changes (supports Back / Forward navigation smoothly)
  useEffect(() => {
    if (!user) {
      setHomeLoaded(false);
      checkedTrackIdsRef.current.clear();
      setSavedTrackIdsMap({});
      return;
    }

    const seq = ++detailLoadSeqRef.current;

    if (route.kind === 'home') {
      if (!homeLoaded) {
        void loadHomeData(topTracksRange);
      }
    } else if (route.kind === 'browse') {
      if (categories.length <= 12) {
        void spotifyService.getBrowseCategories().then((cats) => {
          if (detailLoadSeqRef.current === seq) setCategories(cats);
        });
      }
      if (newReleases.length === 0) {
        void spotifyService.getNewReleases(20, 0).then((res) => {
          if (detailLoadSeqRef.current === seq) {
            setNewReleases(res.albums);
            setNewReleasesHasMore(res.hasMore);
          }
        });
      }
    } else if (route.kind === 'library') {
      void loadLibrarySection(route.subTab);
    } else if (route.kind === 'album') {
      setActiveAlbumSaved(false);
      void spotifyService
        .checkSavedStates('albums', [route.album.id])
        .then((res) => {
          if (detailLoadSeqRef.current === seq) {
            setActiveAlbumSaved(Boolean(res.map[route.album.id]));
          }
        })
        .catch(() => undefined);

      if (route.album.tracks.length > 0) {
        setActiveAlbumDetail(route.album);
        void syncTrackSavedStates(route.album.tracks);
      } else {
        setActiveAlbumDetail(route.album);
        setIsLoading(true);
        void spotifyService
          .getAlbumTracks(route.album.id)
          .then((full) => {
            if (detailLoadSeqRef.current === seq) {
              setActiveAlbumDetail(full);
              void syncTrackSavedStates(full.tracks);
            }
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
      setActivePlaylistHasMore(false);
      setActivePlaylistRestricted(false);
      setIsLoading(true);
      void spotifyService
        .getPlaylistTracks(route.playlist.id, 0, 50)
        .then((res) => {
          if (detailLoadSeqRef.current !== seq) return;
          setActivePlaylistTracks(res.tracks);
          setActivePlaylistTotal(res.total || route.playlist.totalTracks);
          setActivePlaylistHasMore(res.hasMore);
          setActivePlaylistRestricted(Boolean(res.restricted));
          void syncTrackSavedStates(res.tracks);
        })
        .catch((err) => {
          if (detailLoadSeqRef.current !== seq) return;
          setLoadError(err instanceof Error ? err.message : 'Failed to load playlist tracks');
        })
        .finally(() => {
          if (detailLoadSeqRef.current === seq) setIsLoading(false);
        });
    } else if (route.kind === 'artist') {
      setArtistDiscographyGroup('all');
      setActiveArtistDetail(
        route.preview
          ? {
              artist: route.preview,
              topTracks: [],
              albums: [],
              albumsHasMore: false,
              albumsTotal: 0,
              playlists: [],
              isFollowing: false,
            }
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
              albumsHasMore: false,
              albumsTotal: 0,
              playlists: [],
              isFollowing: false,
            }
      );
      setIsLoading(true);
      void spotifyService
        .getArtistDetails(route.artistId, route.nameHint || route.preview?.name || '')
        .then((details) => {
          if (detailLoadSeqRef.current === seq) {
            setActiveArtistDetail({
              ...details,
              artist: details.artist.coverUrl || !route.preview ? details.artist : route.preview,
            });
            void syncTrackSavedStates(details.topTracks);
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
    } else if (route.kind === 'show') {
      setActiveShowDetail(
        route.preview
          ? {
              show: route.preview,
              episodes: [],
              hasMore: false,
              total: route.preview.totalEpisodes,
              isSaved: false,
            }
          : null
      );
      setIsLoading(true);
      void spotifyService
        .getShowDetails(route.showId, 0, 20)
        .then((details) => {
          if (detailLoadSeqRef.current === seq) {
            setActiveShowDetail({
              ...details,
              show: details.show.coverUrl || !route.preview ? details.show : route.preview,
            });
          }
        })
        .catch((err) => {
          if (detailLoadSeqRef.current === seq) {
            setLoadError(err instanceof Error ? err.message : 'Failed to load podcast show');
          }
        })
        .finally(() => {
          if (detailLoadSeqRef.current === seq) setIsLoading(false);
        });
    } else if (route.kind === 'category') {
      setCategoryContent(null);
      setCategoryOffset(0);
      setIsLoading(true);
      void spotifyService
        .getCategoryBrowseContent(route.category, 0)
        .then((content) => {
          if (detailLoadSeqRef.current === seq) {
            setCategoryContent(content);
            setCategoryOffset(10);
            void syncTrackSavedStates(content.tracks);
          }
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
    newReleases.length,
    syncTrackSavedStates,
  ]);

  const handleChangeTopRange = async (range: TopTimeRange) => {
    setTopTracksRange(range);
    try {
      const [tracksRes, artistsRes] = await Promise.all([
        spotifyService.getTopTracks(25, range),
        spotifyService.getTopArtists(20, range),
      ]);
      setTopTracks(tracksRes);
      setTopArtists(artistsRes);
      void syncTrackSavedStates(tracksRes);
    } catch {
      // Ignore partial error
    }
  };

  const handleOpenAlbum = (album: SpotifySavedAlbum) => {
    navigateTo({ kind: 'album', album });
  };

  const handleOpenAlbumById = (
    albumId: string,
    albumName: string,
    artistName: string,
    coverUrl = ''
  ) => {
    if (!albumId) return;
    handleOpenAlbum({
      id: albumId,
      uri: `spotify:album:${albumId}`,
      name: albumName,
      artist: artistName,
      coverUrl,
      totalTracks: 0,
      tracks: [],
    });
  };

  const handleOpenPlaylist = (playlist: SpotifyPlaylistSummary) => {
    navigateTo({ kind: 'playlist', playlist });
  };

  const handleOpenArtist = (artistId: string, nameHint?: string, preview?: SpotifyArtistSummary) => {
    if (!artistId) return;
    navigateTo({ kind: 'artist', artistId, nameHint, preview });
  };

  const handleOpenShow = (show: SpotifyShowSummary) => {
    navigateTo({ kind: 'show', showId: show.id, preview: show });
  };

  const handleOpenCategory = (category: SpotifyBrowseCategory) => {
    navigateTo({ kind: 'category', category });
  };

  // Direct Play handlers for cards (Hover Play button!)
  const handleQuickPlayPlaylist = async (pl: SpotifyPlaylistSummary, e?: React.MouseEvent) => {
    e?.stopPropagation();
    onPreparePlaybackGesture?.();
    setStartingContextId(pl.id);
    setLoadError(null);
    try {
      const res = await spotifyService.getPlaylistTracks(pl.id, 0, 50);
      if (res.tracks.length > 0) {
        onPlayCollection(
          attachCollectionToTracks(res.tracks, {
            key: `spotify:playlist:${pl.id}`,
            type: 'playlist',
            title: pl.name,
            subtitle: pl.ownerName ? `By ${pl.ownerName}` : 'Spotify Playlist',
            coverUrl: pl.coverUrl,
            trackCount: pl.totalTracks || res.tracks.length,
          }),
          0
        );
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
    onPreparePlaybackGesture?.();
    const albumMeta = {
      key: `spotify-album:${album.id}`,
      type: 'album' as const,
      title: album.name,
      subtitle: album.artist,
      coverUrl: album.coverUrl,
      trackCount: album.totalTracks || album.tracks.length,
    };
    if (album.tracks.length > 0) {
      onPlayCollection(attachCollectionToTracks(album.tracks, albumMeta), 0);
      return;
    }
    setStartingContextId(album.id);
    setLoadError(null);
    try {
      const full = await spotifyService.getAlbumTracks(album.id);
      if (full.tracks.length > 0) {
        onPlayCollection(
          attachCollectionToTracks(full.tracks, {
            ...albumMeta,
            trackCount: album.totalTracks || full.tracks.length,
          }),
          0
        );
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

  const handleQuickPlayShow = async (show: SpotifyShowSummary, e?: React.MouseEvent) => {
    e?.stopPropagation();
    onPreparePlaybackGesture?.();
    setStartingContextId(show.id);
    setLoadError(null);
    try {
      const details = await spotifyService.getShowDetails(show.id, 0, 20);
      const tracks = details.episodes.map((ep) => ep.track);
      if (tracks.length > 0) {
        onPlayCollection(
          attachCollectionToTracks(tracks, {
            key: `spotify:show:${show.id}`,
            type: 'podcast',
            title: show.name,
            subtitle: show.publisher,
            coverUrl: show.coverUrl,
            trackCount: show.totalEpisodes || tracks.length,
          }),
          0
        );
      } else {
        setLoadError(`No playable episodes found for ${show.name}.`);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to play podcast show');
    } finally {
      setStartingContextId(null);
    }
  };

  // Pagination & Write Handlers
  const handleLoadMoreTracks = async () => {
    setIsLoadingMore(true);
    try {
      const res = await spotifyService.getSavedTracks(savedTracks.length, 40);
      setSavedTracks((prev) => mergeByKey(prev, res.tracks, (t) => t.id));
      setSavedTracksHasMore(res.hasMore);
      setSavedTrackIdsMap((prev) => {
        const next = { ...prev };
        res.tracks.forEach((t) => {
          if (t.spotifyId) next[t.spotifyId] = true;
        });
        return next;
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more tracks');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleLoadMoreAlbums = async () => {
    setIsLoadingMore(true);
    try {
      const res = await spotifyService.getSavedAlbums(savedAlbums.length, 24);
      setSavedAlbums((prev) => mergeByKey(prev, res.albums, (a) => a.id));
      setSavedAlbumsHasMore(res.hasMore);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more albums');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleLoadMorePlaylists = async () => {
    setIsLoadingMore(true);
    try {
      const res = await spotifyService.getPlaylists(playlists.length, 30);
      setPlaylists((prev) => mergeByKey(prev, res.playlists, (p) => p.id));
      setPlaylistsHasMore(res.hasMore);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more playlists');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleLoadMoreFollowedArtists = async () => {
    if (!followedArtistsAfter) return;
    setIsLoadingMore(true);
    try {
      const res = await spotifyService.getFollowedArtists(followedArtistsAfter, 24);
      setFollowedArtists((prev) => mergeByKey(prev, res.artists, (a) => a.id));
      setFollowedArtistsAfter(res.nextAfter);
      setFollowedArtistsHasMore(res.hasMore);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more followed artists');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleLoadMoreShows = async () => {
    setIsLoadingMore(true);
    try {
      const res = await spotifyService.getSavedShows(savedShows.length, 24);
      setSavedShows((prev) => mergeByKey(prev, res.shows, (s) => s.id));
      setSavedShowsHasMore(res.hasMore);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more podcasts');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleLoadMoreEpisodes = async () => {
    setIsLoadingMore(true);
    try {
      const res = await spotifyService.getSavedEpisodes(savedEpisodes.length, 24);
      setSavedEpisodes((prev) => mergeByKey(prev, res.episodes, (e) => e.id));
      setSavedEpisodesHasMore(res.hasMore);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more episodes');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleLoadMoreNewReleases = async () => {
    setIsLoadingMore(true);
    try {
      const res = await spotifyService.getNewReleases(20, newReleases.length);
      setNewReleases((prev) => mergeByKey(prev, res.albums, (a) => a.id));
      setNewReleasesHasMore(res.hasMore);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more new releases');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleLoadMorePlaylistTracks = async (playlistId: string) => {
    setIsLoadingMore(true);
    try {
      const res = await spotifyService.getPlaylistTracks(playlistId, activePlaylistTracks.length, 50);
      setActivePlaylistTracks((prev) => mergeByKey(prev, res.tracks, (t) => `${t.id}-${t.spotifyUri || ''}`));
      setActivePlaylistHasMore(res.hasMore);
      if (res.total > 0) setActivePlaylistTotal(res.total);
      void syncTrackSavedStates(res.tracks);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more playlist tracks');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleLoadMoreCategory = async (category: SpotifyBrowseCategory) => {
    setIsLoadingMore(true);
    try {
      const next = await spotifyService.getCategoryBrowseContent(category, categoryOffset);
      setCategoryContent((prev) => {
        if (!prev) return next;
        return {
          playlists: mergeByKey(prev.playlists, next.playlists, (p) => p.id),
          albums: mergeByKey(prev.albums, next.albums, (a) => a.id),
          tracks: mergeByKey(prev.tracks, next.tracks, (t) => t.id),
          hasMore: next.hasMore,
        };
      });
      setCategoryOffset((prev) => prev + 10);
      void syncTrackSavedStates(next.tracks);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more category items');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleLoadMoreShowEpisodes = async (showId: string) => {
    if (!activeShowDetail) return;
    setIsLoadingMore(true);
    try {
      const res = await spotifyService.getShowDetails(
        showId,
        activeShowDetail.episodes.length,
        20
      );
      setActiveShowDetail((prev) =>
        prev
          ? {
              ...prev,
              episodes: mergeByKey(prev.episodes, res.episodes, (e) => e.id),
              hasMore: res.hasMore,
            }
          : prev
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more episodes');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleChangeArtistDiscographyGroup = async (
    artistId: string,
    group: ArtistDiscographyGroup
  ) => {
    setArtistDiscographyGroup(group);
    setIsLoadingMore(true);
    try {
      const includeGroups = group === 'all' ? 'album,single,compilation,appears_on' : group;
      const res = await spotifyService.getArtistAlbums(artistId, includeGroups, 0, 20);
      setActiveArtistDetail((prev) =>
        prev
          ? {
              ...prev,
              albums: res.albums,
              albumsHasMore: res.hasMore,
              albumsTotal: res.total,
            }
          : prev
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to filter artist releases');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleLoadMoreArtistAlbums = async (artistId: string) => {
    if (!activeArtistDetail) return;
    setIsLoadingMore(true);
    try {
      const includeGroups =
        artistDiscographyGroup === 'all'
          ? 'album,single,compilation,appears_on'
          : artistDiscographyGroup;
      const res = await spotifyService.getArtistAlbums(
        artistId,
        includeGroups,
        activeArtistDetail.albums.length,
        20
      );
      setActiveArtistDetail((prev) =>
        prev
          ? {
              ...prev,
              albums: mergeByKey(prev.albums, res.albums, (a) => a.id),
              albumsHasMore: res.hasMore,
            }
          : prev
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more releases');
    } finally {
      setIsLoadingMore(false);
    }
  };

  // Spotify Library Write Actions
  const handleToggleSpotifyTrackSaved = async (track: Track) => {
    const id = track.spotifyId;
    if (!id || track.isSpokenWord) return;
    const currentlySaved = Boolean(savedTrackIdsMap[id]);
    const nextSaved = !currentlySaved;

    setSavedTrackIdsMap((prev) => ({ ...prev, [id]: nextSaved }));
    try {
      await spotifyService.setTracksSaved([id], nextSaved);
      showTempNotice(
        nextSaved
          ? `Saved "${track.title}" to Spotify Liked Songs`
          : `Removed "${track.title}" from Spotify Liked Songs`
      );
      if (!nextSaved) {
        setSavedTracks((prev) => prev.filter((t) => t.spotifyId !== id));
      }
    } catch (err) {
      setSavedTrackIdsMap((prev) => ({ ...prev, [id]: currentlySaved }));
      if (isSpotifyInsufficientScopeError(err)) {
        setNeedsScopeReauth(true);
      }
      setLoadError(err instanceof Error ? err.message : 'Failed to update Spotify Liked Songs');
    }
  };

  const handleToggleSpotifyAlbumSaved = async (album: SpotifySavedAlbum) => {
    const nextSaved = !activeAlbumSaved;
    setActiveAlbumSaved(nextSaved);
    try {
      await spotifyService.setAlbumsSaved([album.id], nextSaved);
      showTempNotice(
        nextSaved
          ? `Saved "${album.name}" to your Spotify Library`
          : `Removed "${album.name}" from your Spotify Library`
      );
      if (nextSaved) {
        setSavedAlbums((prev) => mergeByKey([album], prev, (a) => a.id));
      } else {
        setSavedAlbums((prev) => prev.filter((a) => a.id !== album.id));
      }
    } catch (err) {
      setActiveAlbumSaved(!nextSaved);
      if (isSpotifyInsufficientScopeError(err)) {
        setNeedsScopeReauth(true);
      }
      setLoadError(err instanceof Error ? err.message : 'Failed to update Spotify album library');
    }
  };

  const handleToggleFollowArtist = async (artist: SpotifyArtistSummary) => {
    if (!activeArtistDetail) return;
    const nextFollow = !activeArtistDetail.isFollowing;
    setActiveArtistDetail((prev) => (prev ? { ...prev, isFollowing: nextFollow } : prev));
    try {
      await spotifyService.setArtistsFollowed([artist.id], nextFollow);
      showTempNotice(
        nextFollow ? `Following ${artist.name} on Spotify` : `Unfollowed ${artist.name}`
      );
      if (nextFollow) {
        setFollowedArtists((prev) => mergeByKey([artist], prev, (a) => a.id));
      } else {
        setFollowedArtists((prev) => prev.filter((a) => a.id !== artist.id));
      }
    } catch (err) {
      setActiveArtistDetail((prev) => (prev ? { ...prev, isFollowing: !nextFollow } : prev));
      if (isSpotifyInsufficientScopeError(err)) {
        setNeedsScopeReauth(true);
      }
      setLoadError(err instanceof Error ? err.message : 'Failed to update artist follow state');
    }
  };

  const handleToggleSaveShow = async (show: SpotifyShowSummary) => {
    if (!activeShowDetail) return;
    const nextSaved = !activeShowDetail.isSaved;
    setActiveShowDetail((prev) => (prev ? { ...prev, isSaved: nextSaved } : prev));
    try {
      await spotifyService.setShowsSaved([show.id], nextSaved);
      showTempNotice(
        nextSaved
          ? `Saved "${show.name}" to Spotify Podcasts`
          : `Removed "${show.name}" from Spotify Podcasts`
      );
      if (nextSaved) {
        setSavedShows((prev) => mergeByKey([show], prev, (s) => s.id));
      } else {
        setSavedShows((prev) => prev.filter((s) => s.id !== show.id));
      }
    } catch (err) {
      setActiveShowDetail((prev) => (prev ? { ...prev, isSaved: !nextSaved } : prev));
      if (isSpotifyInsufficientScopeError(err)) {
        setNeedsScopeReauth(true);
      }
      setLoadError(err instanceof Error ? err.message : 'Failed to update saved podcasts');
    }
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPlaylistName.trim();
    if (!name) return;
    setIsCreatingPlaylist(true);
    setLoadError(null);
    try {
      const created = await spotifyService.createPlaylist({
        name,
        description: newPlaylistDesc.trim(),
        isPublic: newPlaylistPublic,
      });
      setPlaylists((prev) => [created, ...prev]);
      setNewPlaylistName('');
      setNewPlaylistDesc('');
      setShowCreatePlaylistForm(false);
      showTempNotice(`Created Spotify playlist "${created.name}"`);
      if (playlistPickerTrack?.spotifyUri) {
        await spotifyService.addTracksToPlaylist(created.id, [playlistPickerTrack.spotifyUri]);
        showTempNotice(`Created "${created.name}" and added "${playlistPickerTrack.title}"`);
        setPlaylistPickerTrack(null);
      }
    } catch (err) {
      if (isSpotifyInsufficientScopeError(err)) {
        setNeedsScopeReauth(true);
      }
      setLoadError(err instanceof Error ? err.message : 'Failed to create Spotify playlist');
    } finally {
      setIsCreatingPlaylist(false);
    }
  };

  const handleAddTrackToSpotifyPlaylist = async (playlist: SpotifyPlaylistSummary, track: Track) => {
    if (!track.spotifyUri) return;
    setAddingToPlaylistId(playlist.id);
    try {
      await spotifyService.addTracksToPlaylist(playlist.id, [track.spotifyUri]);
      setPlaylistPickerTrack(null);
      showTempNotice(`Added "${track.title}" to "${playlist.name}"`);
      setPlaylists((prev) =>
        prev.map((p) =>
          p.id === playlist.id ? { ...p, totalTracks: p.totalTracks + 1 } : p
        )
      );
    } catch (err) {
      if (isSpotifyInsufficientScopeError(err)) {
        setNeedsScopeReauth(true);
      }
      setLoadError(err instanceof Error ? err.message : 'Failed to add track to playlist');
    } finally {
      setAddingToPlaylistId(null);
    }
  };

  const handleRemoveTrackFromSpotifyPlaylist = async (
    playlist: SpotifyPlaylistSummary,
    track: Track
  ) => {
    if (!track.spotifyUri) return;
    try {
      await spotifyService.removeTracksFromPlaylist(playlist.id, [track.spotifyUri]);
      setActivePlaylistTracks((prev) =>
        prev.filter((t) => t.spotifyUri !== track.spotifyUri)
      );
      setActivePlaylistTotal((prev) => Math.max(0, prev - 1));
      showTempNotice(`Removed "${track.title}" from "${playlist.name}"`);
    } catch (err) {
      if (isSpotifyInsufficientScopeError(err)) {
        setNeedsScopeReauth(true);
      }
      setLoadError(err instanceof Error ? err.message : 'Failed to remove track from playlist');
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
      const results = await spotifyService.searchCatalog(q, 0, [
        'track',
        'album',
        'playlist',
        'artist',
        'show',
        'episode',
      ]);
      setSearchResults(results);
      setSearchOffsets({
        all: 10,
        tracks: 10,
        artists: 10,
        albums: 10,
        playlists: 10,
        shows: 10,
        episodes: 10,
      });
      void syncTrackSavedStates(results.tracks);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Spotify search failed');
    } finally {
      setIsSearching(false);
    }
  };

  const handleLoadMoreSearch = async (filter: SearchFilterType) => {
    const q = searchQuery.trim();
    if (!q || !searchResults) return;
    const nextOffset = searchOffsets[filter] ?? 10;
    const typeMap: Record<SearchFilterType, SpotifySearchItemType[]> = {
      all: ['track', 'album', 'playlist', 'artist', 'show', 'episode'],
      tracks: ['track'],
      artists: ['artist'],
      albums: ['album'],
      playlists: ['playlist'],
      shows: ['show'],
      episodes: ['episode'],
    };

    setIsLoadingMore(true);
    try {
      const next = await spotifyService.searchCatalog(q, nextOffset, typeMap[filter]);
      setSearchResults((prev) => {
        if (!prev) return next;
        return {
          tracks: mergeByKey(prev.tracks, next.tracks, (t) => t.id),
          albums: mergeByKey(prev.albums, next.albums, (a) => a.id),
          playlists: mergeByKey(prev.playlists, next.playlists, (p) => p.id),
          artists: mergeByKey(prev.artists, next.artists, (a) => a.id),
          shows: mergeByKey(prev.shows, next.shows, (s) => s.id),
          episodes: mergeByKey(prev.episodes, next.episodes, (e) => e.id),
          hasMore: {
            tracks: filter === 'all' || filter === 'tracks' ? next.hasMore.tracks : prev.hasMore.tracks,
            albums: filter === 'all' || filter === 'albums' ? next.hasMore.albums : prev.hasMore.albums,
            playlists:
              filter === 'all' || filter === 'playlists' ? next.hasMore.playlists : prev.hasMore.playlists,
            artists: filter === 'all' || filter === 'artists' ? next.hasMore.artists : prev.hasMore.artists,
            shows: filter === 'all' || filter === 'shows' ? next.hasMore.shows : prev.hasMore.shows,
            episodes:
              filter === 'all' || filter === 'episodes' ? next.hasMore.episodes : prev.hasMore.episodes,
          },
        };
      });
      setSearchOffsets((prev) => ({
        ...prev,
        [filter]: nextOffset + 10,
      }));
      void syncTrackSavedStates(next.tracks);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load more results');
    } finally {
      setIsLoadingMore(false);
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

  const editablePlaylists = useMemo(() => {
    if (!user) return playlists;
    const owned = playlists.filter((p) => p.ownerId === user.id || p.collaborative);
    return owned.length > 0 ? owned : playlists;
  }, [playlists, user]);

  if (!user && isRestoringSession) {
    return (
      <section className="mx-auto max-w-md tvos-glass rounded-3xl p-8 sm:p-10 border border-white/10 space-y-5 text-center">
        <div className="flex flex-col items-center space-y-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#1DB954]/15 border border-[#1DB954]/30 animate-pulse">
            <StreamingBrandLogo brand="spotify" size="lg" />
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
            Restoring Spotify session…
          </h2>
          <p className="text-sm text-[#9CA3AF] leading-relaxed">
            Checking your saved credentials so you stay signed in automatically.
          </p>
        </div>
      </section>
    );
  }

  if (!user) {
    const needsClientIdSetup = Boolean(config && !config.hasEnvClientId && !clientIdInput.trim());
    const isDevSettingsOpen = showDevSettings || needsClientIdSetup;

    return (
      <section className="mx-auto max-w-md tvos-glass rounded-3xl p-8 sm:p-10 border border-white/10 space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#1DB954]/15 border border-[#1DB954]/30">
            <StreamingBrandLogo brand="spotify" size="lg" />
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Welcome back
          </h2>
          <p className="text-sm text-white/90 leading-relaxed">
            Connect your Spotify Premium account to browse and play directly in Verlune.
          </p>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          disabled={isLoggingIn}
          onClick={() => {
            preloadSpotifySdk();
            void onLogin(clientIdInput);
          }}
          className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#1DB954] px-6 py-3.5 text-sm font-bold text-[#04140A] hover:bg-[#1ed760] transition-colors disabled:opacity-60 shadow-[0_8px_24px_rgba(29,185,84,0.3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <LogIn className="h-4 w-4" />
          <span>{isLoggingIn ? 'Waiting for Spotify Login...' : 'Continue with Spotify'}</span>
        </motion.button>

        {authError && (
          <div className="flex items-start gap-2.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-xs text-rose-100 text-left">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
            <span>{authError}</span>
          </div>
        )}

        <div className="pt-2 border-t border-white/10">
          <button
            type="button"
            aria-expanded={isDevSettingsOpen}
            onClick={() => setShowDevSettings((prev) => !prev)}
            className="mx-auto flex items-center justify-center gap-1.5 text-xs font-medium text-white/80 hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white rounded"
          >
            <span>App &amp; Redirect Settings</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-200 ${
                isDevSettingsOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {isDevSettingsOpen && (
            <div className="mt-4 space-y-4 rounded-2xl bg-black/35 border border-white/10 p-4 text-left">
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
                    className="w-full rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 font-mono-tabular text-xs sm:text-sm text-white placeholder-[#9CA3AF] focus:border-[#1DB954]/60 focus:outline-none"
                  />
                  <p className="text-[11px] text-[#9CA3AF]">
                    From your Spotify Developer Dashboard app settings (or configure{' '}
                    <code className="text-white/80">SPOTIFY_CLIENT_ID</code> in environment secrets).
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-[#D1D5DB]">
                  Spotify Redirect URI
                </span>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-xl bg-black/45 border border-white/15 px-3 py-2 font-mono-tabular text-[11px] text-emerald-300">
                    {redirectUri}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyRedirectUri()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.08] border border-white/15 px-3 py-2 text-xs font-medium text-white hover:bg-white/15 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    {copiedUri ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedUri ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-[#9CA3AF]">
                  {config?.mode === 'browser-pkce'
                    ? 'Static site detected: add this exact root URL (including the trailing /) under Redirect URIs in your Spotify App settings, list your Spotify email under User Management, and ensure the app owner has active Spotify Premium.'
                    : 'Add this exact Redirect URI in your Spotify Developer Dashboard, enable Web Playback SDK & Web API, list your Spotify email under User Management, and ensure the app owner has active Spotify Premium.'}
                </p>
              </div>
            </div>
          )}
        </div>
      </section>
    );
  }

  // Quick-Access Tiles (Playlists + Saved Albums combined, Spotify Home 4x2 grid)
  const quickAccessItems: Array<
    | { kind: 'playlist'; id: string; title: string; coverUrl: string; accent: string; data: SpotifyPlaylistSummary }
    | { kind: 'album'; id: string; title: string; coverUrl: string; accent: string; data: SpotifySavedAlbum }
  > = [
    ...playlists.slice(0, 4).map((p, idx) => ({
      kind: 'playlist' as const,
      id: `pl-${p.id}`,
      title: p.name,
      coverUrl: p.coverUrl,
      accent: AMBIENT_PALETTE[idx % AMBIENT_PALETTE.length],
      data: p,
    })),
    ...savedAlbums.slice(0, 4).map((a, idx) => ({
      kind: 'album' as const,
      id: `al-${a.id}`,
      title: a.name,
      coverUrl: a.coverUrl,
      accent: AMBIENT_PALETTE[(idx + 2) % AMBIENT_PALETTE.length],
      data: a,
    })),
  ].slice(0, 8);

  return (
    <div className="min-w-0 space-y-6">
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
                {(() => {
                  const isPremium = user.product === 'premium' || sdkStatus.sdkReady;
                  const isFree =
                    !isPremium &&
                    (user.product === 'free' || /premium account required/i.test(sdkStatus.sdkError || ''));
                  return (
                    <span
                      className={
                        isPremium
                          ? 'font-medium text-[#4ade80]'
                          : isFree
                            ? 'font-medium text-amber-300'
                            : 'font-medium text-[#9CA3AF]'
                      }
                    >
                      {isPremium ? 'Spotify Premium' : isFree ? 'Spotify Free' : 'Spotify Connect'}
                    </span>
                  );
                })()}
              </div>
              <p className="text-xs text-[#9CA3AF]">
                {sdkStatus.sdkReady
                  ? 'Browser Web Playback SDK connected (Verlune Spatial Player)'
                  : devices.length > 0
                    ? `${devices.length} Spotify Connect device${devices.length === 1 ? '' : 's'} available`
                    : 'Preparing Spotify playback target...'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-1.5 rounded-full bg-black/45 border border-white/15 px-3 py-1.5 max-w-full min-w-0">
              <MonitorSpeaker className="h-3.5 w-3.5 text-[#1DB954] shrink-0" />
              <select
                aria-label="Spotify Playback Device"
                value={activeDeviceId ?? (sdkStatus.sdkReady ? sdkStatus.sdkDeviceId ?? '' : '')}
                onChange={(e) => onSelectDevice(e.target.value || null)}
                className="bg-transparent text-xs font-medium text-white focus:outline-none min-w-0 w-full sm:w-auto max-w-[180px] sm:max-w-[220px] truncate"
              >
                {sdkStatus.sdkReady && sdkStatus.sdkDeviceId && (
                  <option value={sdkStatus.sdkDeviceId} className="bg-[#111216] text-white">
                    Verlune Spatial Player (This Browser)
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

        {user.product !== 'premium' &&
          !sdkStatus.sdkReady &&
          (user.product === 'free' || /premium account required/i.test(sdkStatus.sdkError || '')) && (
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

      {/* Spotify Desktop App Navigation Chrome: History Controls + Primary Tabs + Search */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* History Back / Forward */}
          <div className="flex items-center gap-1 rounded-full bg-white/[0.04] border border-white/10 p-1">
            <button
              type="button"
              onClick={() => navIndex > 0 && setNavIndex((i) => Math.max(0, i - 1))}
              disabled={navIndex <= 0}
              aria-label="Go back"
              className="flex h-8 w-8 items-center justify-center rounded-full text-white/85 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                navIndex < navStack.length - 1 &&
                setNavIndex((i) => Math.min(navStack.length - 1, i + 1))
              }
              disabled={navIndex >= navStack.length - 1}
              aria-label="Go forward"
              className="flex h-8 w-8 items-center justify-center rounded-full text-white/85 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-colors"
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
              placeholder="Songs, artists, albums, podcasts..."
              className="w-full rounded-full bg-white/[0.06] border border-white/15 pl-10 pr-4 py-2 text-xs sm:text-sm text-white placeholder-[#9CA3AF] focus:border-[#1DB954]/60 focus:outline-none"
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
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { id: 'playlists', label: 'Playlists', icon: ListMusic },
              { id: 'saved-tracks', label: 'Liked Songs', icon: Heart },
              { id: 'saved-albums', label: 'Saved Albums', icon: Disc3 },
              { id: 'followed-artists', label: 'Followed Artists', icon: Users },
              { id: 'podcasts', label: 'Podcasts & Shows', icon: Mic2 },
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
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg px-3 py-2 text-xs font-medium transition-colors border ${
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

      {needsScopeReauth && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-3 text-xs text-amber-100">
          <div className="flex items-start gap-2.5">
            <Info className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" />
            <span>
              Your current Spotify login session only includes read-only permissions. Reconnect once to grant library &amp; playlist editing access.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleReconnectForScopes()}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#1DB954] px-4 py-1.5 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Reconnect Spotify</span>
          </button>
        </div>
      )}

      {statusNotice && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#1DB954]/15 border border-[#1DB954]/35 px-4 py-2.5 text-xs text-emerald-100">
          <div className="flex items-center gap-2">
            <Check className="h-4 w-4 shrink-0 text-[#4ade80]" />
            <span>{statusNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Dismiss notification"
            className="text-emerald-200/70 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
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
        const resolvedArtistId = album.artistId || album.tracks[0]?.spotifyArtistId;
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
              <div className="w-full flex-1 min-w-0 space-y-1.5 text-center sm:text-left">
                <h3 className="font-display text-xl sm:text-3xl font-bold tracking-tight text-white line-clamp-2 break-words">
                  {album.name}
                </h3>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 text-sm text-[#D1D5DB]">
                  {resolvedArtistId ? (
                    <button
                      type="button"
                      onClick={() => handleOpenArtist(resolvedArtistId, album.artist)}
                      className="font-semibold text-[#1DB954] hover:underline"
                    >
                      {album.artist}
                    </button>
                  ) : (
                    <span className="font-semibold text-[#1DB954]">{album.artist}</span>
                  )}
                </div>
                <p className="text-xs font-mono-tabular text-[#9CA3AF]">
                  {album.albumType === 'single' ? 'Single / EP' : 'Album'}
                  {album.releaseDate ? ` · ${album.releaseDate.slice(0, 4)}` : ''} · {album.tracks.length || album.totalTracks} songs
                </p>
                <div className="pt-3 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      album.tracks.length > 0
                        ? onPlayCollection(
                            attachCollectionToTracks(album.tracks, {
                              key: `spotify-album:${album.id}`,
                              type: 'album',
                              title: album.name,
                              subtitle: album.artist,
                              coverUrl: album.coverUrl,
                              trackCount: album.totalTracks || album.tracks.length,
                            }),
                            0
                          )
                        : onPlaySpotifyContext({
                            uri: album.uri || `spotify:album:${album.id}`,
                            title: album.name,
                            subtitle: album.artist,
                            coverUrl: album.coverUrl,
                            type: 'album',
                          })
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-[#1DB954] px-5 py-2.5 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] transition-colors shadow-[0_8px_24px_rgba(29,185,84,0.28)]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>Play</span>
                  </button>
                  {album.tracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const shuffled = [...album.tracks].sort(() => Math.random() - 0.5);
                        onPlayCollection(
                          attachCollectionToTracks(shuffled, {
                            key: `spotify-album:${album.id}`,
                            type: 'album',
                            title: album.name,
                            subtitle: album.artist,
                            coverUrl: album.coverUrl,
                            trackCount: album.totalTracks || album.tracks.length,
                          }),
                          0
                        );
                      }}
                      className="inline-flex items-center justify-center gap-2 rounded-full bg-white/[0.1] border border-white/20 px-4 py-2.5 text-xs font-medium text-white hover:bg-white/15 transition-colors"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      <span>Shuffle</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleToggleSpotifyAlbumSaved(album)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-medium border transition-colors ${
                      activeAlbumSaved
                        ? 'bg-[#1DB954]/20 border-[#1DB954]/45 text-[#4ade80]'
                        : 'bg-white/[0.08] border-white/15 text-white hover:bg-white/15'
                    }`}
                  >
                    {activeAlbumSaved ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Bookmark className="h-3.5 w-3.5" />
                    )}
                    <span>{activeAlbumSaved ? 'Saved in Library' : 'Save Album'}</span>
                  </button>
                </div>
              </div>
            </div>

            {isLoading && album.tracks.length === 0 ? (
              <p className="text-sm text-[#9CA3AF] py-8 text-center">Loading album tracks...</p>
            ) : (
              <SpotifyTrackList
                tracks={album.tracks}
                currentTrackId={currentTrackId}
                savedTrackIdsMap={savedTrackIdsMap}
                onToggleSpotifySaved={(t) => void handleToggleSpotifyTrackSaved(t)}
                onOpenPlaylistPicker={(t) => setPlaylistPickerTrack(t)}
                isFavoriteTrack={isFavoriteTrack}
                onToggleFavoriteTrack={onToggleFavoriteTrack}
                onPlayTrack={(idx) =>
                  onPlayCollection(
                    attachCollectionToTracks(album.tracks, {
                      key: `spotify-album:${album.id}`,
                      type: 'album',
                      title: album.name,
                      subtitle: album.artist,
                      coverUrl: album.coverUrl,
                      trackCount: album.totalTracks || album.tracks.length,
                    }),
                    idx
                  )
                }
                onAddToQueue={onAddToQueue}
                onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                onOpenAlbum={(albumId, name, artist, cover) =>
                  handleOpenAlbumById(albumId, name, artist, cover)
                }
              />
            )}
          </section>
        );
      })()}

      {/* ===================== DETAIL ROUTE: PLAYLIST ===================== */}
      {route.kind === 'playlist' && (() => {
        const pl = route.playlist;
        const canEditPlaylist = Boolean(pl.ownerId === user.id || pl.collaborative);
        const trackCountLabel =
          activePlaylistTotal > 0
            ? `${activePlaylistTracks.length} of ${activePlaylistTotal.toLocaleString()} tracks loaded`
            : activePlaylistTracks.length > 0
              ? `${activePlaylistTracks.length} tracks loaded`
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
                        onPlayCollection(
                          attachCollectionToTracks(activePlaylistTracks, {
                            key: `spotify:playlist:${pl.id}`,
                            type: 'playlist',
                            title: pl.name,
                            subtitle: pl.ownerName ? `By ${pl.ownerName}` : 'Spotify Playlist',
                            coverUrl: pl.coverUrl,
                            trackCount: activePlaylistTotal || pl.totalTracks || activePlaylistTracks.length,
                          }),
                          0
                        );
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

            {isLoading && activePlaylistTracks.length === 0 ? (
              <p className="text-sm text-[#9CA3AF] py-8 text-center">Loading playlist tracks...</p>
            ) : activePlaylistTracks.length > 0 ? (
              <div className="space-y-4">
                <SpotifyTrackList
                  tracks={activePlaylistTracks}
                  currentTrackId={currentTrackId}
                  savedTrackIdsMap={savedTrackIdsMap}
                  onToggleSpotifySaved={(t) => void handleToggleSpotifyTrackSaved(t)}
                  onOpenPlaylistPicker={(t) => setPlaylistPickerTrack(t)}
                  onRemoveFromPlaylist={
                    canEditPlaylist
                      ? (t) => void handleRemoveTrackFromSpotifyPlaylist(pl, t)
                      : undefined
                  }
                  isFavoriteTrack={isFavoriteTrack}
                  onToggleFavoriteTrack={onToggleFavoriteTrack}
                  onPlayTrack={(idx) =>
                    onPlayCollection(
                      attachCollectionToTracks(activePlaylistTracks, {
                        key: `spotify:playlist:${pl.id}`,
                        type: 'playlist',
                        title: pl.name,
                        subtitle: pl.ownerName ? `By ${pl.ownerName}` : 'Spotify Playlist',
                        coverUrl: pl.coverUrl,
                        trackCount: activePlaylistTotal || pl.totalTracks || activePlaylistTracks.length,
                      }),
                      idx
                    )
                  }
                  onAddToQueue={onAddToQueue}
                  onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                  onOpenAlbum={(albumId, name, artist, cover) =>
                    handleOpenAlbumById(albumId, name, artist, cover)
                  }
                />
                {activePlaylistHasMore && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      disabled={isLoadingMore}
                      onClick={() => void handleLoadMorePlaylistTracks(pl.id)}
                      className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                    >
                      {isLoadingMore ? 'Loading more tracks...' : 'Load More Playlist Tracks'}
                    </button>
                  </div>
                )}
              </div>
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
                        ? "Spotify's Development Mode restricts reading tracklists on playlists owned by other users. Press Stream Playlist on Spotify above to play the full playlist — Verlune will automatically display the live playing track title, cover art, progress bar, and Next/Previous track controls."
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
        const artistPlaylists = activeArtistDetail?.playlists || [];
        const isFollowing = Boolean(activeArtistDetail?.isFollowing);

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
                        onPlayCollection(
                          attachCollectionToTracks(tracks, {
                            key: `spotify:artist:${artist?.id || route.artistId}`,
                            type: 'artist',
                            title: artist?.name || route.nameHint || 'Artist',
                            subtitle: 'Popular Tracks',
                            coverUrl: artist?.coverUrl || tracks[0]?.coverUrl,
                            trackCount: tracks.length,
                          }),
                          0
                        );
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
                  {artist && (
                    <button
                      type="button"
                      onClick={() => void handleToggleFollowArtist(artist)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-medium border transition-colors ${
                        isFollowing
                          ? 'bg-[#1DB954]/20 border-[#1DB954]/45 text-[#4ade80]'
                          : 'bg-white/[0.08] border-white/15 text-white hover:bg-white/15'
                      }`}
                    >
                      {isFollowing ? (
                        <UserCheck className="h-3.5 w-3.5" />
                      ) : (
                        <UserPlus className="h-3.5 w-3.5" />
                      )}
                      <span>{isFollowing ? 'Following' : 'Follow'}</span>
                    </button>
                  )}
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
                  <div className="tvos-glass rounded-3xl p-4 sm:p-6 space-y-4">
                    <h4 className="font-display text-lg font-bold text-white">Popular Tracks</h4>
                    <SpotifyTrackList
                      tracks={tracks}
                      currentTrackId={currentTrackId}
                      savedTrackIdsMap={savedTrackIdsMap}
                      onToggleSpotifySaved={(t) => void handleToggleSpotifyTrackSaved(t)}
                      onOpenPlaylistPicker={(t) => setPlaylistPickerTrack(t)}
                      isFavoriteTrack={isFavoriteTrack}
                      onToggleFavoriteTrack={onToggleFavoriteTrack}
                      onPlayTrack={(idx) =>
                        onPlayCollection(
                          attachCollectionToTracks(tracks, {
                            key: `spotify:artist:${artist?.id || route.artistId}`,
                            type: 'artist',
                            title: artist?.name || route.nameHint || 'Artist',
                            subtitle: 'Popular Tracks',
                            coverUrl: artist?.coverUrl || tracks[0]?.coverUrl,
                            trackCount: tracks.length,
                          }),
                          idx
                        )
                      }
                      onAddToQueue={onAddToQueue}
                      onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                      onOpenAlbum={(albumId, name, artistName, cover) =>
                        handleOpenAlbumById(albumId, name, artistName, cover)
                      }
                    />
                  </div>
                )}

                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h4 className="font-display text-lg font-bold text-white">Discography</h4>
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      {(
                        [
                          { id: 'all', label: 'All Releases' },
                          { id: 'album', label: 'Albums' },
                          { id: 'single', label: 'Singles & EPs' },
                          { id: 'compilation', label: 'Compilations' },
                          { id: 'appears_on', label: 'Appears On' },
                        ] as { id: ArtistDiscographyGroup; label: string }[]
                      ).map((grp) => (
                        <button
                          key={grp.id}
                          type="button"
                          onClick={() =>
                            void handleChangeArtistDiscographyGroup(
                              artist?.id || route.artistId,
                              grp.id
                            )
                          }
                          className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors ${
                            artistDiscographyGroup === grp.id
                              ? 'bg-white text-[#070709] border-white font-semibold'
                              : 'bg-white/[0.05] text-[#D1D5DB] border-white/10 hover:bg-white/10'
                          }`}
                        >
                          {grp.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {discography.length === 0 ? (
                    <div className="tvos-glass rounded-3xl p-8 text-center text-sm text-[#9CA3AF]">
                      {isLoadingMore
                        ? 'Loading releases...'
                        : 'No releases found in this category for this artist.'}
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-5">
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
                      {activeArtistDetail?.albumsHasMore && (
                        <div className="flex justify-center pt-1">
                          <button
                            type="button"
                            disabled={isLoadingMore}
                            onClick={() =>
                              void handleLoadMoreArtistAlbums(artist?.id || route.artistId)
                            }
                            className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                          >
                            {isLoadingMore ? 'Loading more releases...' : 'Load More Releases'}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {artistPlaylists.length > 0 && (
                  <SpotifyShelfCarousel
                    eyebrow="Featuring & Radio"
                    title={`Playlists with ${artist?.name || route.nameHint || 'this artist'}`}
                  >
                    {artistPlaylists.map((pl) => (
                      <PlaylistCard
                        key={pl.id}
                        playlist={pl}
                        variant="carousel"
                        isStarting={startingContextId === pl.id}
                        onOpen={() => handleOpenPlaylist(pl)}
                        onPlay={(e) => void handleQuickPlayPlaylist(pl, e)}
                      />
                    ))}
                  </SpotifyShelfCarousel>
                )}
              </>
            )}
          </section>
        );
      })()}

      {/* ===================== DETAIL ROUTE: SHOW / PODCAST ===================== */}
      {route.kind === 'show' && (() => {
        const show = activeShowDetail?.show ?? route.preview;
        const episodes = activeShowDetail?.episodes || [];
        const isSaved = Boolean(activeShowDetail?.isSaved);

        return (
          <section className="tvos-glass rounded-3xl p-6 space-y-6 border border-white/15">
            <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
              <div className="h-44 w-44 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/40">
                {show?.coverUrl ? (
                  <img
                    src={show.coverUrl}
                    alt={show.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <Mic2 className="h-12 w-12 text-white/30" />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
                <p className="text-xs font-medium text-[#4ade80]">Podcast &amp; Show</p>
                <h3 className="font-display text-2xl sm:text-3xl font-bold text-white line-clamp-2">
                  {show?.name || 'Spotify Podcast'}
                </h3>
                <p className="text-xs text-[#D1D5DB] font-medium">
                  {show?.publisher || 'Spotify'}{show?.totalEpisodes ? ` · ${show.totalEpisodes.toLocaleString()} episodes` : ''}
                </p>
                {show?.description && (
                  <p className="text-xs text-[#9CA3AF] line-clamp-2 max-w-2xl">
                    {show.description}
                  </p>
                )}
                <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                  {episodes.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onPlayCollection(
                          attachCollectionToTracks(
                            episodes.map((e) => e.track),
                            {
                              key: `spotify:show:${show?.id || route.showId}`,
                              type: 'podcast',
                              title: show?.name || 'Podcast',
                              subtitle: show?.publisher || 'Spotify Podcast',
                              coverUrl: show?.coverUrl,
                              trackCount: activeShowDetail?.total || episodes.length,
                            }
                          ),
                          0
                        )
                      }
                      className="inline-flex items-center gap-2 rounded-full bg-[#1DB954] px-5 py-2.5 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760]"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      <span>Play Latest Episode</span>
                    </button>
                  )}
                  {show && (
                    <button
                      type="button"
                      onClick={() => void handleToggleSaveShow(show)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-medium border transition-colors ${
                        isSaved
                          ? 'bg-[#1DB954]/20 border-[#1DB954]/45 text-[#4ade80]'
                          : 'bg-white/[0.08] border-white/15 text-white hover:bg-white/15'
                      }`}
                    >
                      {isSaved ? <Check className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
                      <span>{isSaved ? 'Saved Show' : 'Follow Show'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {isLoading && episodes.length === 0 ? (
              <p className="text-sm text-[#9CA3AF] py-8 text-center">Loading podcast episodes...</p>
            ) : episodes.length === 0 ? (
              <p className="text-sm text-[#9CA3AF] py-8 text-center">No episodes returned for this show.</p>
            ) : (
              <div className="space-y-4">
                <h4 className="font-display text-lg font-bold text-white">All Episodes</h4>
                <EpisodeList
                  episodes={episodes}
                  currentTrackId={currentTrackId}
                  onPlayEpisode={(idx) =>
                    onPlayCollection(
                      attachCollectionToTracks(
                        episodes.map((e) => e.track),
                        {
                          key: `spotify:show:${show?.id || route.showId}`,
                          type: 'podcast',
                          title: show?.name || 'Podcast',
                          subtitle: show?.publisher || 'Spotify Podcast',
                          coverUrl: show?.coverUrl,
                          trackCount: activeShowDetail?.total || episodes.length,
                        }
                      ),
                      idx
                    )
                  }
                  onAddToQueue={onAddToQueue}
                />
                {activeShowDetail?.hasMore && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      disabled={isLoadingMore}
                      onClick={() => void handleLoadMoreShowEpisodes(show?.id || route.showId)}
                      className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                    >
                      {isLoadingMore ? 'Loading more episodes...' : 'Load More Episodes'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })()}

      {/* ===================== DETAIL ROUTE: CATEGORY / GENRE HUB ===================== */}
      {route.kind === 'category' && (
        <section className="space-y-6">
          <div
            className="lyssn-genre-banner rounded-3xl p-6 sm:p-8 border border-white/15 flex flex-col sm:flex-row sm:items-end justify-between gap-4"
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
                onClick={() =>
                  onPlayCollection(
                    attachCollectionToTracks(categoryContent.tracks, {
                      key: `spotify:category:${route.category.id}`,
                      type: 'playlist',
                      title: `${route.category.name} Mix`,
                      subtitle: 'Spotify Genre Mix',
                      coverUrl: categoryContent.tracks[0]?.coverUrl,
                      trackCount: categoryContent.tracks.length,
                    }),
                    0
                  )
                }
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
                <div className="space-y-4">
                  <h4 className="font-display text-lg font-bold text-white">
                    {route.category.name} Playlists
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-5">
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
                <div className="space-y-4">
                  <h4 className="font-display text-lg font-bold text-white">Albums</h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-5">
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
                <div className="tvos-glass rounded-3xl p-4 sm:p-6 space-y-4">
                  <h4 className="font-display text-lg font-bold text-white">Popular Songs</h4>
                  <SpotifyTrackList
                    tracks={categoryContent.tracks}
                    currentTrackId={currentTrackId}
                    savedTrackIdsMap={savedTrackIdsMap}
                    onToggleSpotifySaved={(t) => void handleToggleSpotifyTrackSaved(t)}
                    onOpenPlaylistPicker={(t) => setPlaylistPickerTrack(t)}
                    isFavoriteTrack={isFavoriteTrack}
                    onToggleFavoriteTrack={onToggleFavoriteTrack}
                    onPlayTrack={(idx) =>
                      onPlayCollection(
                        attachCollectionToTracks(categoryContent.tracks, {
                          key: `spotify:category:${route.category.id}`,
                          type: 'playlist',
                          title: `${route.category.name} Mix`,
                          subtitle: 'Spotify Genre Mix',
                          coverUrl: categoryContent.tracks[0]?.coverUrl,
                          trackCount: categoryContent.tracks.length,
                        }),
                        idx
                      )
                    }
                    onAddToQueue={onAddToQueue}
                    onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                    onOpenAlbum={(albumId, name, artistName, cover) =>
                      handleOpenAlbumById(albumId, name, artistName, cover)
                    }
                  />
                </div>
              )}

              {categoryContent.hasMore && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={() => void handleLoadMoreCategory(route.category)}
                    className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                  >
                    {isLoadingMore ? 'Loading more...' : `Load More ${route.category.name}`}
                  </button>
                </div>
              )}
            </>
          ) : null}
        </section>
      )}

      {/* ===================== TOP VIEW: SPOTIFY HOME ===================== */}
      {route.kind === 'home' && (
        <div
          ref={homeContainerRef}
          style={{ '--ambient-colour': DEFAULT_AMBIENT_COLOUR } as React.CSSProperties}
          className="min-w-0 space-y-7 sm:space-y-8 rounded-3xl bg-[radial-gradient(ellipse_at_top,var(--ambient-colour),transparent_58%)] px-1 pb-2 transition-colors duration-500"
        >
          {/* Home Filter Bar */}
          <div className="pt-1">
            <div role="list" aria-label="Home filters" className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'recent', label: 'Recently Played' },
                  { id: 'playlists', label: 'Playlists' },
                  { id: 'albums', label: 'Albums' },
                  { id: 'artists', label: 'Artists' },
                  { id: 'top-tracks', label: 'Top Tracks' },
                ] as { id: HomeFilterTab; label: string }[]
              ).map((chip) => {
                const selected = homeFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    role="checkbox"
                    aria-checked={selected}
                    onClick={() => setHomeFilter(chip.id)}
                    className={`h-9 sm:h-8 shrink-0 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                      selected
                        ? 'bg-white text-[#04140A]'
                        : 'bg-white/[0.08] text-white/90 hover:bg-white/[0.14]'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick-Access 4x2 Grid */}
          {homeFilter === 'all' && quickAccessItems.length > 0 && (
            <section aria-labelledby="spotify-quick-picks-heading" className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                    Quick Picks
                  </p>
                  <h2 id="spotify-quick-picks-heading" className="font-display text-xl font-bold text-white">
                    Jump Back In
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigateTo({ kind: 'library', subTab: 'playlists' })}
                  className="text-xs font-semibold text-[#9CA3AF] hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white rounded"
                >
                  Show all
                </button>
              </div>
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-3.5">
                {quickAccessItems.map((item) => {
                  const isBusy =
                    startingContextId ===
                    (item.kind === 'playlist' ? item.data.id : item.data.id);
                  const setAmbient = (val: string) => {
                    homeContainerRef.current?.style.setProperty('--ambient-colour', val);
                  };
                  return (
                    <div
                      key={item.id}
                      onMouseEnter={() => setAmbient(item.accent)}
                      onMouseLeave={() => setAmbient(DEFAULT_AMBIENT_COLOUR)}
                      onFocus={() => setAmbient(item.accent)}
                      onBlur={() => setAmbient(DEFAULT_AMBIENT_COLOUR)}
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
                      className="group relative flex h-14 items-center gap-3 overflow-hidden rounded-xl bg-white/[0.07] pr-3 hover:bg-white/[0.14] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    >
                      <div className="h-14 w-14 shrink-0 bg-black/40 overflow-hidden">
                        {item.coverUrl ? (
                          <img
                            src={item.coverUrl}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            draggable={false}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center">
                            <ListMusic className="h-4 w-4 text-white/30" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-display text-xs sm:text-[13px] font-bold text-white truncate">
                          {item.title}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (item.kind === 'playlist') void handleQuickPlayPlaylist(item.data, e);
                          else void handleQuickPlayAlbum(item.data, e);
                        }}
                        aria-label={`Play ${item.title}`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1DB954] text-[#04140A] opacity-95 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 focus-visible:opacity-100 transition-opacity shadow-lg hover:scale-105 hover:bg-[#1ed760] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                      >
                        {isBusy ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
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
              {/* Recently Played Shelf */}
              {(homeFilter === 'all' || homeFilter === 'recent') && recentTracks.length > 0 && (
                <SpotifyShelfCarousel
                  eyebrow="History"
                  title="Recently Played"
                  onShowAll={() => navigateTo({ kind: 'library', subTab: 'recently-played' })}
                >
                  {recentTracks.slice(0, homeFilter === 'recent' ? 30 : 14).map((trk, idx) => (
                    <RecentTrackCard
                      key={`rec-${trk.id}-${idx}`}
                      track={trk}
                      isActive={trk.id === currentTrackId}
                      onPlay={() =>
                        onPlayCollection(
                          attachCollectionToTracks(recentTracks, {
                            key: 'spotify:recently-played',
                            type: 'playlist',
                            title: 'Recently Played on Spotify',
                            subtitle: 'Listening History',
                            coverUrl: recentTracks[0]?.coverUrl,
                            trackCount: recentTracks.length,
                          }),
                          idx
                        )
                      }
                      onOpenAlbum={() =>
                        trk.spotifyAlbumId &&
                        handleOpenAlbumById(trk.spotifyAlbumId, trk.album, trk.artist, trk.coverUrl)
                      }
                      onOpenArtist={() =>
                        trk.spotifyArtistId && handleOpenArtist(trk.spotifyArtistId, trk.artist)
                      }
                    />
                  ))}
                </SpotifyShelfCarousel>
              )}

              {/* Your Top Artists */}
              {(homeFilter === 'all' || homeFilter === 'artists') && topArtists.length > 0 && (
                <SpotifyShelfCarousel
                  eyebrow="Based on your listening"
                  title="Your Top Artists"
                  headerRight={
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
                          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                            topTracksRange === r.id
                              ? 'bg-white text-[#070709]'
                              : 'text-[#9CA3AF] hover:text-white'
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  }
                >
                  {topArtists.map((artist) => (
                    <ArtistCard
                      key={artist.id}
                      artist={artist}
                      variant="carousel"
                      onOpen={() => handleOpenArtist(artist.id, artist.name, artist)}
                    />
                  ))}
                </SpotifyShelfCarousel>
              )}

              {/* Followed Artists */}
              {(homeFilter === 'all' || homeFilter === 'artists') && followedArtists.length > 0 && (
                <SpotifyShelfCarousel
                  eyebrow="Subscribed"
                  title="Artists You Follow"
                  onShowAll={() => navigateTo({ kind: 'library', subTab: 'followed-artists' })}
                >
                  {followedArtists.slice(0, 14).map((artist) => (
                    <ArtistCard
                      key={`fol-${artist.id}`}
                      artist={artist}
                      variant="carousel"
                      onOpen={() => handleOpenArtist(artist.id, artist.name, artist)}
                    />
                  ))}
                </SpotifyShelfCarousel>
              )}

              {/* Your Top Tracks */}
              {(homeFilter === 'all' || homeFilter === 'top-tracks') && topTracks.length > 0 && (
                <section className="tvos-glass rounded-3xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                        Heavy Rotation
                      </p>
                      <h2 className="font-display text-lg font-bold text-white">On Repeat · Your Top Tracks</h2>
                      <p className="text-xs text-[#9CA3AF]">
                        Your most-played Spotify tracks
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onPlayCollection(
                          attachCollectionToTracks(topTracks, {
                            key: 'spotify:top-tracks',
                            type: 'playlist',
                            title: 'On Repeat · Your Top Tracks',
                            subtitle: 'Spotify Mix',
                            coverUrl: topTracks[0]?.coverUrl,
                            trackCount: topTracks.length,
                          }),
                          0
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#1DB954] px-4 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white shrink-0"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>Play Mix</span>
                    </button>
                  </div>
                  <SpotifyTrackList
                    tracks={topTracks.slice(0, homeFilter === 'top-tracks' ? 25 : 10)}
                    currentTrackId={currentTrackId}
                    savedTrackIdsMap={savedTrackIdsMap}
                    onToggleSpotifySaved={(t) => void handleToggleSpotifyTrackSaved(t)}
                    onOpenPlaylistPicker={(t) => setPlaylistPickerTrack(t)}
                    isFavoriteTrack={isFavoriteTrack}
                    onToggleFavoriteTrack={onToggleFavoriteTrack}
                    onPlayTrack={(idx) =>
                      onPlayCollection(
                        attachCollectionToTracks(topTracks, {
                          key: 'spotify:top-tracks',
                          type: 'playlist',
                          title: 'On Repeat · Your Top Tracks',
                          subtitle: 'Spotify Mix',
                          coverUrl: topTracks[0]?.coverUrl,
                          trackCount: topTracks.length,
                        }),
                        idx
                      )
                    }
                    onAddToQueue={onAddToQueue}
                    onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                    onOpenAlbum={(albumId, name, artistName, cover) =>
                      handleOpenAlbumById(albumId, name, artistName, cover)
                    }
                  />
                </section>
              )}

              {/* Saved Albums Shelf */}
              {(homeFilter === 'all' || homeFilter === 'albums') && savedAlbums.length > 0 && (
                <SpotifyShelfCarousel
                  eyebrow="Your Library"
                  title="Your Saved Albums"
                  onShowAll={() => navigateTo({ kind: 'library', subTab: 'saved-albums' })}
                >
                  {savedAlbums.slice(0, 14).map((alb) => (
                    <AlbumCard
                      key={`saved-alb-${alb.id}`}
                      album={alb}
                      variant="carousel"
                      isStarting={startingContextId === alb.id}
                      onOpen={() => handleOpenAlbum(alb)}
                      onPlay={(e) => void handleQuickPlayAlbum(alb, e)}
                    />
                  ))}
                </SpotifyShelfCarousel>
              )}

              {/* New Releases */}
              {(homeFilter === 'all' || homeFilter === 'albums') && newReleases.length > 0 && (
                <SpotifyShelfCarousel
                  eyebrow="Fresh Picks"
                  title="New Releases"
                  onShowAll={() => navigateTo({ kind: 'browse' })}
                >
                  {newReleases.slice(0, 20).map((alb) => (
                    <AlbumCard
                      key={alb.id}
                      album={alb}
                      variant="carousel"
                      isStarting={startingContextId === alb.id}
                      onOpen={() => handleOpenAlbum(alb)}
                      onPlay={(e) => void handleQuickPlayAlbum(alb, e)}
                    />
                  ))}
                </SpotifyShelfCarousel>
              )}

              {/* Your Playlists Shelf */}
              {(homeFilter === 'all' || homeFilter === 'playlists') && playlists.length > 0 && (
                <SpotifyShelfCarousel
                  eyebrow="Your Collection"
                  title="Your Playlists"
                  onShowAll={() => navigateTo({ kind: 'library', subTab: 'playlists' })}
                >
                  {playlists.slice(0, 16).map((pl) => (
                    <PlaylistCard
                      key={pl.id}
                      playlist={pl}
                      variant="carousel"
                      isStarting={startingContextId === pl.id}
                      onOpen={() => handleOpenPlaylist(pl)}
                      onPlay={(e) => void handleQuickPlayPlaylist(pl, e)}
                    />
                  ))}
                </SpotifyShelfCarousel>
              )}

              {/* 2-Column Editorial Discovery Feed */}
              {homeFilter === 'all' && (savedAlbums.length > 0 || playlists.length > 0) && (
                <section aria-labelledby="spotify-discovery-heading" className="space-y-4">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                      Editorial Spotlight
                    </p>
                    <h2 id="spotify-discovery-heading" className="font-display text-xl font-bold text-white">
                      Picked For Deeper Listening
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
                    {[
                      ...savedAlbums.slice(0, 2).map((alb) => ({
                        kind: 'album' as const,
                        id: `disc-alb-${alb.id}`,
                        title: alb.name,
                        meta: `Album • ${alb.artist}`,
                        blurb: alb.releaseDate
                          ? `Released ${alb.releaseDate} — tap Play to queue full album playback.`
                          : 'Saved in your library — tap Play to start listening right away.',
                        coverUrl: alb.coverUrl,
                        isBusy: startingContextId === alb.id,
                        onOpen: () => handleOpenAlbum(alb),
                        onPlay: (e: React.MouseEvent) => void handleQuickPlayAlbum(alb, e),
                      })),
                      ...playlists.slice(0, 2).map((pl) => ({
                        kind: 'playlist' as const,
                        id: `disc-pl-${pl.id}`,
                        title: pl.name,
                        meta: `Playlist • ${pl.ownerName}`,
                        blurb:
                          pl.description ||
                          `${pl.totalTracks > 0 ? `${pl.totalTracks} tracks` : 'Curated playlist'} ready for instant playback.`,
                        coverUrl: pl.coverUrl,
                        isBusy: startingContextId === pl.id,
                        onOpen: () => handleOpenPlaylist(pl),
                        onPlay: (e: React.MouseEvent) => void handleQuickPlayPlaylist(pl, e),
                      })),
                    ].map((card) => (
                      <div
                        key={card.id}
                        className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] p-4 sm:p-5 flex flex-col justify-between gap-4 hover:bg-white/[0.07] transition-colors"
                      >
                        <div className="flex items-start gap-4">
                          <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/40">
                            <LazyShelfImage
                              src={card.coverUrl}
                              alt={card.title}
                              fallback={<Disc3 className="h-8 w-8 text-white/30" />}
                            />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-xs font-medium text-[#9CA3AF] truncate">{card.meta}</p>
                            <h3 className="font-display text-base sm:text-lg font-bold text-white line-clamp-2">
                              {card.title}
                            </h3>
                            <p className="text-xs text-[#9CA3AF] line-clamp-2">{card.blurb}</p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-3 pt-1">
                          <button
                            type="button"
                            onClick={card.onOpen}
                            className="h-8 rounded-full border border-white/15 bg-white/[0.06] px-3.5 text-xs font-semibold text-white hover:bg-white/[0.14] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                          >
                            Open Details
                          </button>
                          <button
                            type="button"
                            onClick={card.onPlay}
                            aria-label={`Play ${card.title}`}
                            className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#04140A] shadow-lg hover:scale-105 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                          >
                            {card.isBusy ? (
                              <RefreshCw className="h-4 w-4 animate-spin" />
                            ) : (
                              <Play className="h-4 w-4 fill-current ml-0.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* ===================== TOP VIEW: BROWSE GENRES, NEW RELEASES & CHARTS ===================== */}
      {route.kind === 'browse' && (
        <section className="space-y-8">
          {newReleases.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                    Fresh Drops
                  </p>
                  <h3 className="font-display text-xl font-bold text-white">New Album &amp; Single Releases</h3>
                </div>
                {newReleasesHasMore && (
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={() => void handleLoadMoreNewReleases()}
                    className="rounded-full bg-white/[0.08] border border-white/15 px-4 py-1.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                  >
                    {isLoadingMore ? 'Loading...' : 'Load More'}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-5">
                {newReleases.map((alb) => (
                  <AlbumCard
                    key={`br-${alb.id}`}
                    album={alb}
                    isStarting={startingContextId === alb.id}
                    onOpen={() => handleOpenAlbum(alb)}
                    onPlay={(e) => void handleQuickPlayAlbum(alb, e)}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="space-y-4">
            <div>
              <h3 className="font-display text-xl font-bold text-white">
                Browse All Genres, Charts &amp; Moods
              </h3>
              <p className="text-xs text-[#9CA3AF]">
                Explore playlists, albums, decades, and trending tracks across {categories.length} Spotify hubs
              </p>
            </div>
            <CategoryGrid categories={categories} onSelect={handleOpenCategory} />
          </div>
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
                onClick={() =>
                  onPlayCollection(
                    attachCollectionToTracks(savedTracks, {
                      key: 'spotify:liked-songs',
                      type: 'playlist',
                      title: 'Liked Songs',
                      subtitle: 'Spotify Library',
                      coverUrl: savedTracks[0]?.coverUrl,
                      trackCount: savedTracksTotal || savedTracks.length,
                    }),
                    0
                  )
                }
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
                savedTrackIdsMap={savedTrackIdsMap}
                onToggleSpotifySaved={(t) => void handleToggleSpotifyTrackSaved(t)}
                onOpenPlaylistPicker={(t) => setPlaylistPickerTrack(t)}
                isFavoriteTrack={isFavoriteTrack}
                onToggleFavoriteTrack={onToggleFavoriteTrack}
                onPlayTrack={(idx) =>
                  onPlayCollection(
                    attachCollectionToTracks(savedTracks, {
                      key: 'spotify:liked-songs',
                      type: 'playlist',
                      title: 'Liked Songs',
                      subtitle: 'Spotify Library',
                      coverUrl: savedTracks[0]?.coverUrl,
                      trackCount: savedTracksTotal || savedTracks.length,
                    }),
                    idx
                  )
                }
                onAddToQueue={onAddToQueue}
                onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                onOpenAlbum={(albumId, name, artistName, cover) =>
                  handleOpenAlbumById(albumId, name, artistName, cover)
                }
              />
              {savedTracksHasMore && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={() => void handleLoadMoreTracks()}
                    className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                  >
                    {isLoadingMore ? 'Loading...' : 'Load More Liked Songs'}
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
                    disabled={isLoadingMore}
                    onClick={() => void handleLoadMoreAlbums()}
                    className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                  >
                    {isLoadingMore ? 'Loading...' : 'Load More Albums'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {route.kind === 'library' && route.subTab === 'playlists' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-bold text-white">Your Spotify Playlists</h3>
              <p className="text-xs text-[#9CA3AF]">
                Create playlists or open any playlist to browse and manage tracks
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreatePlaylistForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#1DB954] px-4 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showCreatePlaylistForm ? 'Cancel' : 'New Playlist'}</span>
            </button>
          </div>

          {showCreatePlaylistForm && (
            <form
              onSubmit={(e) => void handleCreatePlaylist(e)}
              className="tvos-glass rounded-3xl p-5 border border-[#1DB954]/30 space-y-3"
            >
              <h4 className="font-display text-sm font-bold text-white">Create Spotify Playlist</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder="Playlist name"
                  className="rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder-[#9CA3AF] focus:border-[#1DB954]/60 focus:outline-none"
                />
                <input
                  type="text"
                  maxLength={300}
                  value={newPlaylistDesc}
                  onChange={(e) => setNewPlaylistDesc(e.target.value)}
                  placeholder="Description (optional)"
                  className="rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder-[#9CA3AF] focus:border-[#1DB954]/60 focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPlaylistPublic}
                    onChange={(e) => setNewPlaylistPublic(e.target.checked)}
                    className="rounded border-white/25 bg-black/40 text-[#1DB954] focus:ring-[#1DB954]"
                  />
                  <span>Make playlist public</span>
                </label>
                <button
                  type="submit"
                  disabled={isCreatingPlaylist || !newPlaylistName.trim()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{isCreatingPlaylist ? 'Creating...' : 'Create Playlist'}</span>
                </button>
              </div>
            </form>
          )}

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
                    disabled={isLoadingMore}
                    onClick={() => void handleLoadMorePlaylists()}
                    className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                  >
                    {isLoadingMore ? 'Loading...' : 'Load More Playlists'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {route.kind === 'library' && route.subTab === 'followed-artists' && (
        <section className="space-y-4">
          {isLoading && followedArtists.length === 0 ? (
            <div className="tvos-glass rounded-3xl p-10 text-center text-sm text-[#9CA3AF]">
              Loading your Followed Artists...
            </div>
          ) : followedArtists.length === 0 ? (
            <div className="tvos-glass rounded-3xl p-10 text-center space-y-2 text-sm text-[#9CA3AF]">
              <p>No followed artists loaded yet.</p>
              <p className="text-xs">
                Follow artists from any Artist page or ensure your session has follow permissions.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-5">
                {followedArtists.map((artist) => (
                  <ArtistCard
                    key={artist.id}
                    artist={artist}
                    onOpen={() => handleOpenArtist(artist.id, artist.name, artist)}
                  />
                ))}
              </div>
              {followedArtistsHasMore && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={() => void handleLoadMoreFollowedArtists()}
                    className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                  >
                    {isLoadingMore ? 'Loading...' : 'Load More Artists'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {route.kind === 'library' && route.subTab === 'podcasts' && (
        <section className="space-y-7">
          {isLoading && savedShows.length === 0 && savedEpisodes.length === 0 ? (
            <div className="tvos-glass rounded-3xl p-10 text-center text-sm text-[#9CA3AF]">
              Loading your Podcasts &amp; Saved Episodes...
            </div>
          ) : savedShows.length === 0 && savedEpisodes.length === 0 ? (
            <div className="tvos-glass rounded-3xl p-10 text-center space-y-2 text-sm text-[#9CA3AF]">
              <p>No saved podcasts or episodes found in your Spotify library.</p>
              <p className="text-xs">Search for any show above to follow it or stream episodes here.</p>
            </div>
          ) : (
            <>
              {savedShows.length > 0 && (
                <div className="space-y-4">
                  <h3 className="font-display text-lg font-bold text-white">Your Shows</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-5">
                    {savedShows.map((show) => (
                      <ShowCard
                        key={show.id}
                        show={show}
                        isStarting={startingContextId === show.id}
                        onOpen={() => handleOpenShow(show)}
                        onPlay={(e) => void handleQuickPlayShow(show, e)}
                      />
                    ))}
                  </div>
                  {savedShowsHasMore && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        disabled={isLoadingMore}
                        onClick={() => void handleLoadMoreShows()}
                        className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                      >
                        {isLoadingMore ? 'Loading...' : 'Load More Shows'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {savedEpisodes.length > 0 && (
                <div className="tvos-glass rounded-3xl p-5 sm:p-6 space-y-4">
                  <h3 className="font-display text-lg font-bold text-white">Saved Episodes</h3>
                  <EpisodeList
                    episodes={savedEpisodes}
                    currentTrackId={currentTrackId}
                    onPlayEpisode={(idx) =>
                      onPlayCollection(
                        attachCollectionToTracks(
                          savedEpisodes.map((ep) => ep.track),
                          {
                            key: 'spotify:saved-episodes',
                            type: 'podcast',
                            title: 'Your Spotify Episodes',
                            subtitle: 'Saved Episodes',
                            coverUrl: savedEpisodes[0]?.coverUrl,
                            trackCount: savedEpisodes.length,
                          }
                        ),
                        idx
                      )
                    }
                    onOpenShow={(showId, showName, coverUrl) =>
                      handleOpenShow({
                        id: showId,
                        uri: `spotify:show:${showId}`,
                        name: showName,
                        publisher: 'Spotify Podcast',
                        description: '',
                        coverUrl,
                        totalEpisodes: 0,
                      })
                    }
                    onAddToQueue={onAddToQueue}
                  />
                  {savedEpisodesHasMore && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        disabled={isLoadingMore}
                        onClick={() => void handleLoadMoreEpisodes()}
                        className="rounded-full bg-white/[0.08] border border-white/15 px-5 py-2 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                      >
                        {isLoadingMore ? 'Loading...' : 'Load More Episodes'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {route.kind === 'library' && route.subTab === 'recently-played' && (
        <section className="tvos-glass rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-lg font-bold text-white">Recently Played on Spotify</h3>
            {recentTracks.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayCollection(recentTracks, 0)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#1DB954] px-4 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760]"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Play History</span>
              </button>
            )}
          </div>
          {isLoading && recentTracks.length === 0 ? (
            <p className="text-sm text-[#9CA3AF] py-8 text-center">Loading listening history...</p>
          ) : recentTracks.length === 0 ? (
            <p className="text-sm text-[#9CA3AF] py-8 text-center">No recent Spotify playback history yet.</p>
          ) : (
            <SpotifyTrackList
              tracks={recentTracks}
              currentTrackId={currentTrackId}
              savedTrackIdsMap={savedTrackIdsMap}
              onToggleSpotifySaved={(t) => void handleToggleSpotifyTrackSaved(t)}
              onOpenPlaylistPicker={(t) => setPlaylistPickerTrack(t)}
              isFavoriteTrack={isFavoriteTrack}
              onToggleFavoriteTrack={onToggleFavoriteTrack}
              onPlayTrack={(idx) => onPlayCollection(recentTracks, idx)}
              onAddToQueue={onAddToQueue}
              onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
              onOpenAlbum={(albumId, name, artistName, cover) =>
                handleOpenAlbumById(albumId, name, artistName, cover)
              }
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
                  Or search songs, artists, albums, playlists &amp; podcasts above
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
                    { id: 'shows', label: `Podcasts (${searchResults.shows.length})` },
                    { id: 'episodes', label: `Episodes (${searchResults.episodes.length})` },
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

                    {/* Songs List (full page instead of truncated 5) */}
                    {searchResults.tracks.length > 0 && (
                      <div className="lg:col-span-7 tvos-glass rounded-3xl p-5 space-y-3 border border-white/15">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-display text-base font-bold text-white">Songs</h4>
                          {searchResults.hasMore.tracks && (
                            <button
                              type="button"
                              onClick={() => setSearchFilter('tracks')}
                              className="text-xs font-medium text-[#9CA3AF] hover:text-white"
                            >
                              Show all songs
                            </button>
                          )}
                        </div>
                        <SpotifyTrackList
                          tracks={searchResults.tracks.slice(0, 10)}
                          currentTrackId={currentTrackId}
                          savedTrackIdsMap={savedTrackIdsMap}
                          onToggleSpotifySaved={(t) => void handleToggleSpotifyTrackSaved(t)}
                          onOpenPlaylistPicker={(t) => setPlaylistPickerTrack(t)}
                          isFavoriteTrack={isFavoriteTrack}
                          onToggleFavoriteTrack={onToggleFavoriteTrack}
                          onPlayTrack={(idx) => onPlayCollection(searchResults.tracks, idx)}
                          onAddToQueue={onAddToQueue}
                          onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                          onOpenAlbum={(albumId, name, artistName, cover) =>
                            handleOpenAlbumById(albumId, name, artistName, cover)
                          }
                        />
                      </div>
                    )}
                  </div>
                )}

              {searchFilter === 'tracks' && searchResults.tracks.length > 0 && (
                <div className="tvos-glass rounded-3xl p-4 sm:p-6 space-y-4">
                  <h4 className="font-display text-lg font-bold text-white">Songs</h4>
                  <SpotifyTrackList
                    tracks={searchResults.tracks}
                    currentTrackId={currentTrackId}
                    savedTrackIdsMap={savedTrackIdsMap}
                    onToggleSpotifySaved={(t) => void handleToggleSpotifyTrackSaved(t)}
                    onOpenPlaylistPicker={(t) => setPlaylistPickerTrack(t)}
                    isFavoriteTrack={isFavoriteTrack}
                    onToggleFavoriteTrack={onToggleFavoriteTrack}
                    onPlayTrack={(idx) => onPlayCollection(searchResults.tracks, idx)}
                    onAddToQueue={onAddToQueue}
                    onOpenArtist={(artistId, name) => handleOpenArtist(artistId, name)}
                    onOpenAlbum={(albumId, name, artistName, cover) =>
                      handleOpenAlbumById(albumId, name, artistName, cover)
                    }
                  />
                </div>
              )}

              {(searchFilter === 'all' || searchFilter === 'artists') &&
                searchResults.artists.length > 0 && (
                  <div className="space-y-4">
                    <h4 className="font-display text-lg font-bold text-white">Artists</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-5">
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
                  <div className="space-y-4">
                    <h4 className="font-display text-lg font-bold text-white">Albums</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-5">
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
                  <div className="space-y-4">
                    <h4 className="font-display text-lg font-bold text-white">Playlists</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-5">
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

              {(searchFilter === 'all' || searchFilter === 'shows') &&
                searchResults.shows.length > 0 && (
                  <div className="space-y-4">
                    <h4 className="font-display text-lg font-bold text-white">Podcasts &amp; Shows</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-5">
                      {searchResults.shows.map((show) => (
                        <ShowCard
                          key={show.id}
                          show={show}
                          isStarting={startingContextId === show.id}
                          onOpen={() => handleOpenShow(show)}
                          onPlay={(e) => void handleQuickPlayShow(show, e)}
                        />
                      ))}
                    </div>
                  </div>
                )}

              {(searchFilter === 'all' || searchFilter === 'episodes') &&
                searchResults.episodes.length > 0 && (
                  <div className="tvos-glass rounded-3xl p-5 sm:p-6 space-y-4">
                    <h4 className="font-display text-lg font-bold text-white">Episodes</h4>
                    <EpisodeList
                      episodes={searchResults.episodes}
                      currentTrackId={currentTrackId}
                      onPlayEpisode={(idx) =>
                        onPlayCollection(
                          attachCollectionToTracks(
                            searchResults.episodes.map((ep) => ep.track),
                            {
                              key: `spotify:search-episodes:${searchQuery}`,
                              type: 'podcast',
                              title: `Episodes matching "${searchQuery}"`,
                              subtitle: 'Spotify Search',
                              coverUrl: searchResults.episodes[0]?.coverUrl,
                              trackCount: searchResults.episodes.length,
                            }
                          ),
                          idx
                        )
                      }
                      onOpenShow={(showId, showName, coverUrl) =>
                        handleOpenShow({
                          id: showId,
                          uri: `spotify:show:${showId}`,
                          name: showName,
                          publisher: 'Spotify Podcast',
                          description: '',
                          coverUrl,
                          totalEpisodes: 0,
                        })
                      }
                      onAddToQueue={onAddToQueue}
                    />
                  </div>
                )}

              {(() => {
                const canLoadMore =
                  searchFilter === 'all'
                    ? Object.values(searchResults.hasMore).some(Boolean)
                    : searchResults.hasMore[searchFilter];
                if (!canLoadMore) return null;
                return (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      disabled={isLoadingMore}
                      onClick={() => void handleLoadMoreSearch(searchFilter)}
                      className="rounded-full bg-white/[0.08] border border-white/15 px-6 py-2.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                    >
                      {isLoadingMore ? 'Loading more results...' : 'Load More Search Results'}
                    </button>
                  </div>
                );
              })()}

              {searchResults.tracks.length === 0 &&
                searchResults.artists.length === 0 &&
                searchResults.albums.length === 0 &&
                searchResults.playlists.length === 0 &&
                searchResults.shows.length === 0 &&
                searchResults.episodes.length === 0 && (
                  <div className="tvos-glass rounded-3xl p-10 text-center text-sm text-[#9CA3AF]">
                    No Spotify results matched &ldquo;{searchQuery}&rdquo;.
                  </div>
                )}
            </>
          )}
        </section>
      )}

      {/* ===================== PLAYLIST PICKER MODAL ===================== */}
      {playlistPickerTrack && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add to Spotify Playlist"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => setPlaylistPickerTrack(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md tvos-glass rounded-3xl border border-white/15 p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-white">Add to Spotify Playlist</h3>
                <p className="text-xs text-[#9CA3AF] truncate">
                  {playlistPickerTrack.title} · {playlistPickerTrack.artist}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPlaylistPickerTrack(null)}
                aria-label="Close playlist picker"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto divide-y divide-white/[0.06] rounded-2xl bg-black/30 border border-white/10">
              {editablePlaylists.length === 0 ? (
                <p className="p-4 text-xs text-[#9CA3AF] text-center">
                  No editable playlists loaded yet. Create a new one below.
                </p>
              ) : (
                editablePlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    disabled={addingToPlaylistId === pl.id}
                    onClick={() => void handleAddTrackToSpotifyPlaylist(pl, playlistPickerTrack)}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.06] transition-colors disabled:opacity-50"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-9 w-9 shrink-0 rounded-lg overflow-hidden bg-black/40 border border-white/10">
                        {pl.coverUrl ? (
                          <img
                            src={pl.coverUrl}
                            alt={pl.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center">
                            <ListMusic className="h-4 w-4 text-white/40" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{pl.name}</p>
                        <p className="text-[11px] text-[#9CA3AF]">{pl.totalTracks} tracks</p>
                      </div>
                    </div>
                    <Plus className="h-4 w-4 text-[#1DB954] shrink-0" />
                  </button>
                ))
              )}
            </div>

            <form onSubmit={(e) => void handleCreatePlaylist(e)} className="flex items-center gap-2 pt-1">
              <input
                type="text"
                maxLength={100}
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="New playlist name..."
                className="flex-1 rounded-full bg-black/45 border border-white/15 px-3.5 py-2 text-xs text-white placeholder-[#9CA3AF] focus:border-[#1DB954]/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isCreatingPlaylist || !newPlaylistName.trim()}
                className="rounded-full bg-[#1DB954] px-4 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] disabled:opacity-50 shrink-0"
              >
                {isCreatingPlaylist ? 'Creating...' : 'Create & Add'}
              </button>
            </form>
          </div>
        </div>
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
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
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

function LazyShelfImage({
  src,
  alt,
  fallback,
  className = 'h-full w-full object-cover transition-transform duration-500 group-hover:scale-105',
}: {
  src?: string;
  alt: string;
  fallback: ReactNode;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (inView || !containerRef.current || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          obs.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, [inView]);

  return (
    <div ref={containerRef} className="h-full w-full">
      {src && inView ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          draggable={false}
          className={className}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center">{fallback}</div>
      )}
    </div>
  );
}

function SpotifyShelfCarousel({
  eyebrow,
  title,
  onShowAll,
  headerRight,
  children,
}: {
  eyebrow?: string;
  title: string;
  onShowAll?: () => void;
  headerRight?: ReactNode;
  children: ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const scrollByAmount = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(240, el.clientWidth * 0.75);
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  return (
    <section className="group/shelf relative space-y-4 min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          {eyebrow && (
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
              {eyebrow}
            </p>
          )}
          <h2 className="font-display text-xl font-bold text-white">{title}</h2>
        </div>
        <div className="flex items-center gap-3">
          {headerRight}
          {onShowAll && (
            <button
              type="button"
              onClick={onShowAll}
              className="text-xs font-semibold text-[#9CA3AF] hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white rounded"
            >
              Show all
            </button>
          )}
        </div>
      </div>

      <div className="relative">
        <button
          type="button"
          onClick={() => scrollByAmount(-1)}
          aria-label={`Scroll ${title} left`}
          className="hidden sm:flex absolute left-1 top-1/2 -translate-y-1/2 z-10 h-9 w-9 items-center justify-center rounded-full bg-black/75 border border-white/15 text-white opacity-0 group-hover/shelf:opacity-100 focus-visible:opacity-100 transition-opacity hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div
          ref={scrollerRef}
          className="flex gap-3.5 sm:gap-4 px-1 py-1 -mx-1 overflow-x-auto no-scrollbar snap-x scroll-smooth"
        >
          {children}
        </div>
        <button
          type="button"
          onClick={() => scrollByAmount(1)}
          aria-label={`Scroll ${title} right`}
          className="hidden sm:flex absolute right-1 top-1/2 -translate-y-1/2 z-10 h-9 w-9 items-center justify-center rounded-full bg-black/75 border border-white/15 text-white opacity-0 group-hover/shelf:opacity-100 focus-visible:opacity-100 transition-opacity hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}

function RecentTrackCard({
  track,
  isActive,
  onPlay,
  onOpenAlbum,
  onOpenArtist,
}: {
  track: Track;
  isActive: boolean;
  onPlay: () => void;
  onOpenAlbum: () => void;
  onOpenArtist: () => void;
}) {
  return (
    <div
      className={`group w-[176px] sm:w-[186px] shrink-0 snap-start rounded-2xl border p-3 flex flex-col gap-3 text-left transition-colors ${
        isActive
          ? 'border-[#1DB954]/50 bg-[#1DB954]/12'
          : 'border-white/[0.06] bg-white/[0.03] hover:border-white/15 hover:bg-white/[0.08]'
      }`}
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-white/10 bg-black/40">
        <button
          type="button"
          onClick={onPlay}
          aria-label={`Play ${track.title}`}
          className="verlune-artwork-trigger block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
        >
          <LazyShelfImage
            src={track.coverUrl}
            alt={track.title}
            fallback={<Music2 className="h-10 w-10 text-white/30" />}
          />
        </button>
        <button
          type="button"
          onClick={onPlay}
          aria-label={`Play ${track.title}`}
          className="hidden [@media(hover:hover)_and_(pointer:fine)]:flex absolute bottom-2.5 right-2.5 h-11 w-11 items-center justify-center rounded-full bg-[#1DB954] text-[#04140A] shadow-[0_8px_20px_rgba(0,0,0,0.45)] opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100 focus-visible:opacity-100 transition-all hover:scale-105 hover:bg-[#1ed760]"
        >
          <Play className="h-4 w-4 fill-current ml-0.5" />
        </button>
      </div>
      <div className="min-w-0 space-y-1">
        <button
          type="button"
          onClick={track.spotifyAlbumId ? onOpenAlbum : onPlay}
          className="block w-full text-left font-display text-sm font-bold text-white truncate hover:underline"
        >
          {track.title}
        </button>
        <button
          type="button"
          onClick={track.spotifyArtistId ? onOpenArtist : onPlay}
          className="block w-full text-left text-xs text-[#9CA3AF] truncate hover:text-white"
        >
          {track.artist}
        </button>
      </div>
    </div>
  );
}

function PlaylistCard({
  playlist,
  isStarting,
  variant = 'grid',
  onOpen,
  onPlay,
}: {
  playlist: SpotifyPlaylistSummary;
  isStarting: boolean;
  variant?: 'grid' | 'carousel';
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
      className={
        variant === 'carousel'
          ? 'group w-[176px] sm:w-[186px] shrink-0 snap-start rounded-2xl border border-white/[0.06] bg-white/[0.03] p-3 flex flex-col gap-3 text-left hover:border-white/15 hover:bg-white/[0.08] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
          : 'tvos-glass group rounded-3xl p-4 flex flex-col gap-3.5 text-left hover:border-white/25 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
      }
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-white/10 bg-black/40">
        <LazyShelfImage
          src={playlist.coverUrl}
          alt={playlist.name}
          fallback={<ListMusic className="h-10 w-10 text-white/30" />}
        />
        <button
          type="button"
          onClick={onPlay}
          aria-label={`Play playlist ${playlist.name}`}
          className="hidden [@media(hover:hover)_and_(pointer:fine)]:flex absolute bottom-2.5 right-2.5 h-11 w-11 items-center justify-center rounded-full bg-[#1DB954] text-[#04140A] shadow-[0_8px_20px_rgba(0,0,0,0.45)] opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100 focus-visible:opacity-100 transition-all hover:scale-105 hover:bg-[#1ed760] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {isStarting ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4 fill-current ml-0.5" />
          )}
        </button>
      </div>
      <div className="min-w-0 space-y-1">
        <p className="font-display text-sm font-bold text-white line-clamp-1">
          {playlist.name}
        </p>
        <p className="text-xs text-[#9CA3AF] line-clamp-2">
          Playlist · {playlist.ownerName}
          {playlist.totalTracks > 0 ? ` · ${playlist.totalTracks} tracks` : ''}
        </p>
      </div>
    </div>
  );
}

function AlbumCard({
  album,
  isStarting,
  variant = 'grid',
  onOpen,
  onPlay,
}: {
  album: SpotifySavedAlbum;
  isStarting: boolean;
  variant?: 'grid' | 'carousel';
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
      className={
        variant === 'carousel'
          ? 'group w-[176px] sm:w-[186px] shrink-0 snap-start rounded-2xl border border-white/[0.06] bg-white/[0.03] p-3 flex flex-col gap-3 text-left hover:border-white/15 hover:bg-white/[0.08] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
          : 'tvos-glass group rounded-3xl p-4 flex flex-col gap-3.5 text-left hover:border-white/25 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
      }
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-white/10 bg-black/40">
        <LazyShelfImage
          src={album.coverUrl}
          alt={album.name}
          fallback={<Disc3 className="h-10 w-10 text-white/30" />}
        />
        <button
          type="button"
          onClick={onPlay}
          aria-label={`Play album ${album.name}`}
          className="hidden [@media(hover:hover)_and_(pointer:fine)]:flex absolute bottom-2.5 right-2.5 h-11 w-11 items-center justify-center rounded-full bg-[#1DB954] text-[#04140A] shadow-[0_8px_20px_rgba(0,0,0,0.45)] opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100 focus-visible:opacity-100 transition-all hover:scale-105 hover:bg-[#1ed760] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {isStarting ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4 fill-current ml-0.5" />
          )}
        </button>
      </div>
      <div className="min-w-0 space-y-1">
        <p className="font-display text-sm font-bold text-white line-clamp-1">
          {album.name}
        </p>
        <p className="text-xs text-[#9CA3AF] line-clamp-2">
          {album.albumType === 'single'
            ? 'Single'
            : album.albumType === 'compilation'
              ? 'Compilation'
              : 'Album'}{' '}
          · {album.artist}
        </p>
      </div>
    </div>
  );
}

function ShowCard({
  show,
  isStarting,
  onOpen,
  onPlay,
}: {
  show: SpotifyShowSummary;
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
      className="tvos-glass group rounded-3xl p-4 flex flex-col gap-3.5 text-left hover:border-white/25 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-white/10 bg-black/40">
        <LazyShelfImage
          src={show.coverUrl}
          alt={show.name}
          fallback={<Radio className="h-10 w-10 text-white/30" />}
        />
        <button
          type="button"
          onClick={onPlay}
          aria-label={`Play latest episode of ${show.name}`}
          className="hidden [@media(hover:hover)_and_(pointer:fine)]:flex absolute bottom-2.5 right-2.5 h-11 w-11 items-center justify-center rounded-full bg-[#1DB954] text-[#04140A] shadow-[0_8px_20px_rgba(0,0,0,0.45)] opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100 focus-visible:opacity-100 transition-all hover:scale-105 hover:bg-[#1ed760]"
        >
          {isStarting ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4 fill-current ml-0.5" />
          )}
        </button>
      </div>
      <div className="min-w-0 space-y-1">
        <p className="font-display text-sm font-bold text-white line-clamp-1">{show.name}</p>
        <p className="text-xs text-[#9CA3AF] line-clamp-2">Podcast · {show.publisher}</p>
      </div>
    </div>
  );
}

function ArtistCard({
  artist,
  variant = 'grid',
  onOpen,
}: {
  artist: SpotifyArtistSummary;
  variant?: 'grid' | 'carousel';
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={
        variant === 'carousel'
          ? 'group w-[176px] sm:w-[186px] shrink-0 snap-start rounded-2xl border border-white/[0.06] bg-white/[0.03] p-3 flex flex-col items-center gap-3 text-center hover:border-white/15 hover:bg-white/[0.08] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
          : 'tvos-glass group rounded-3xl p-4 flex flex-col items-center gap-3.5 text-center hover:border-white/25 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
      }
    >
      <div className="aspect-square w-full max-w-[154px] overflow-hidden rounded-full border border-white/15 bg-black/40">
        <LazyShelfImage
          src={artist.coverUrl}
          alt={artist.name}
          fallback={<User className="h-10 w-10 text-white/30" />}
        />
      </div>
      <div className="w-full min-w-0 space-y-0.5">
        <p className="font-display text-sm font-bold text-white truncate">{artist.name}</p>
        <p className="text-xs text-[#9CA3AF]">Artist</p>
      </div>
    </button>
  );
}

function EpisodeList({
  episodes,
  currentTrackId,
  onPlayEpisode,
  onAddToQueue,
  onOpenShow,
}: {
  episodes: SpotifyEpisodeSummary[];
  currentTrackId: string;
  onPlayEpisode: (index: number) => void;
  onAddToQueue: (track: Track) => void;
  onOpenShow?: (showId: string, showName: string, coverUrl: string) => void;
}) {
  return (
    <div className="divide-y divide-white/[0.06] rounded-2xl bg-black/25 border border-white/10 overflow-hidden">
      {episodes.map((ep, idx) => {
        const isActive = ep.track.id === currentTrackId;
        return (
          <div
            key={`${ep.id}-${idx}`}
            className={`flex items-center gap-3 px-3.5 py-3 transition-colors ${
              isActive ? 'bg-[#1DB954]/15' : 'hover:bg-white/[0.05]'
            }`}
          >
            <button
              type="button"
              onClick={() => onPlayEpisode(idx)}
              className="verlune-artwork-trigger group relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-black/40"
            >
              {ep.coverUrl ? (
                <img
                  src={ep.coverUrl}
                  alt={ep.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Mic2 className="h-4 w-4 text-white/30" />
                </div>
              )}
              <div
                className="hidden [@media(hover:hover)_and_(pointer:fine)]:flex absolute inset-0 items-center justify-center bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <Play className="h-4 w-4 fill-white text-white" />
              </div>
            </button>

            <div className="min-w-0 flex-1 text-left space-y-0.5">
              <button
                type="button"
                onClick={() => onPlayEpisode(idx)}
                className="block w-full text-left font-display text-sm font-semibold text-white truncate hover:underline"
              >
                {ep.name}
              </button>
              <div className="flex items-center gap-1.5 text-xs text-[#9CA3AF] truncate">
                {ep.showId && onOpenShow ? (
                  <button
                    type="button"
                    onClick={() => onOpenShow(ep.showId!, ep.showName, ep.coverUrl)}
                    className="hover:text-white hover:underline truncate"
                  >
                    {ep.showName}
                  </button>
                ) : (
                  <span className="truncate">{ep.showName}</span>
                )}
                {ep.releaseDate && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">{ep.releaseDate}</span>
                  </>
                )}
              </div>
            </div>

            <span className="hidden sm:inline font-mono-tabular text-xs text-[#9CA3AF] shrink-0">
              {formatTime(ep.durationSec)}
            </span>

            <button
              type="button"
              onClick={() => onAddToQueue(ep.track)}
              aria-label={`Add episode ${ep.name} to queue`}
              className="verlune-dock-plain-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white transition-colors"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

interface SpotifyTrackListProps {
  tracks: Track[];
  currentTrackId: string;
  savedTrackIdsMap?: Record<string, boolean>;
  onToggleSpotifySaved?: (track: Track) => void;
  onOpenPlaylistPicker?: (track: Track) => void;
  onRemoveFromPlaylist?: (track: Track) => void;
  onPlayTrack: (index: number) => void;
  onAddToQueue: (track: Track) => void;
  onOpenArtist?: (artistId: string, name: string) => void;
  onOpenAlbum?: (albumId: string, name: string, artist: string, coverUrl: string) => void;
  isFavoriteTrack?: (track: Track) => boolean;
  onToggleFavoriteTrack?: (track: Track) => void;
}

function SpotifyTrackList({
  tracks,
  currentTrackId,
  savedTrackIdsMap = {},
  onToggleSpotifySaved,
  onOpenPlaylistPicker,
  onRemoveFromPlaylist,
  onPlayTrack,
  onAddToQueue,
  onOpenArtist,
  onOpenAlbum,
  isFavoriteTrack,
  onToggleFavoriteTrack,
}: SpotifyTrackListProps) {
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  useEffect(() => {
    if (!actionTrack) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActionTrack(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [actionTrack]);

  const actionTrackIsFav = actionTrack ? (isFavoriteTrack?.(actionTrack) ?? false) : false;
  const actionTrackIsSpotifySaved = Boolean(
    actionTrack?.spotifyId && savedTrackIdsMap[actionTrack.spotifyId]
  );

  return (
    <>
      <div className="divide-y divide-white/[0.06] rounded-2xl bg-black/25 border border-white/10 overflow-hidden">
        {tracks.map((track, idx) => {
          const isActive = track.id === currentTrackId;
          const isFav = isFavoriteTrack?.(track) ?? false;

          return (
            <div
              key={`${track.id}-${idx}`}
              className={`group/row flex items-center gap-3 px-3 sm:px-3.5 py-2.5 transition-colors ${
                isActive ? 'bg-[#1DB954]/15' : 'hover:bg-white/[0.05]'
              }`}
            >
              <button
                type="button"
                onClick={() => onPlayTrack(idx)}
                aria-label={`Play ${track.title}`}
                className="verlune-artwork-trigger group relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-black/40"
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
                  className="hidden [@media(hover:hover)_and_(pointer:fine)]:flex absolute inset-0 items-center justify-center bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <Play className="h-4 w-4 fill-white text-white" />
                </div>
              </button>

              <div className="min-w-0 flex-1 text-left">
                <button
                  type="button"
                  onClick={() => onPlayTrack(idx)}
                  className={`block w-full text-left font-display text-sm font-semibold truncate hover:underline ${
                    isActive ? 'text-[#4ade80]' : 'text-white'
                  }`}
                >
                  {track.title}
                </button>
                <div className="flex items-center gap-1.5 text-xs text-[#9CA3AF] min-w-0">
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
                  {track.album && (
                    <>
                      <span aria-hidden="true" className="shrink-0">·</span>
                      {track.spotifyAlbumId && onOpenAlbum ? (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenAlbum(
                              track.spotifyAlbumId!,
                              track.album,
                              track.artist,
                              track.coverUrl
                            )
                          }
                          className="hover:text-white hover:underline truncate"
                        >
                          {track.album}
                        </button>
                      ) : (
                        <span className="truncate">{track.album}</span>
                      )}
                    </>
                  )}
                </div>
              </div>

              <span className="hidden sm:inline font-mono-tabular text-xs text-[#9CA3AF] shrink-0">
                {formatTime(track.duration)}
              </span>

              {/* Desktop-only quick actions (revealed on hover/focus; favourite stays visible when active) */}
              <div className="hidden sm:flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onAddToQueue(track)}
                  aria-label={`Add ${track.title} to Up Next queue`}
                  title="Add to Up Next queue"
                  className="verlune-dock-plain-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 transition-opacity"
                >
                  <ListPlus className="h-4 w-4" />
                </button>

                {onOpenPlaylistPicker && track.spotifyUri && (
                  <button
                    type="button"
                    onClick={() => onOpenPlaylistPicker(track)}
                    aria-label={`Add ${track.title} to Spotify playlist`}
                    title="Add to Spotify playlist"
                    className="verlune-dock-plain-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 transition-opacity"
                  >
                    <ListMusic className="h-4 w-4" />
                  </button>
                )}

                {onToggleFavoriteTrack && (
                  <button
                    type="button"
                    onClick={() => onToggleFavoriteTrack(track)}
                    aria-label={
                      isFav
                        ? `Remove ${track.title} from Verlune favourites`
                        : `Save ${track.title} to Verlune favourites`
                    }
                    aria-pressed={isFav}
                    title={isFav ? 'Saved in Verlune Favourites' : 'Save to Verlune Favourites'}
                    className={`verlune-dock-plain-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all ${
                      isFav
                        ? 'text-rose-400 hover:text-rose-300 opacity-100'
                        : 'text-[#9CA3AF] hover:text-white opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100'
                    }`}
                  >
                    <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                  </button>
                )}
              </div>

              {/* Universal overflow trigger — only trailing control on mobile so track titles keep full width */}
              <button
                type="button"
                onClick={() => setActionTrack(track)}
                aria-label={`More options for ${track.title}`}
                aria-haspopup="dialog"
                title="More options"
                className="verlune-dock-plain-icon flex h-11 w-11 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white transition-colors"
              >
                <MoreHorizontal className="h-5 w-5 sm:h-4 sm:w-4" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Labelled Track Action Sheet (Bottom sheet on mobile, centered dialog on desktop) */}
      {actionTrack &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Options for ${actionTrack.title}`}
            className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:p-4"
          >
            <button
              type="button"
              aria-label="Close track options"
              onClick={() => setActionTrack(null)}
              className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            />

            <div
              className="relative z-10 w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl border-t sm:border border-white/15 bg-[#121318]/95 backdrop-blur-xl shadow-2xl overflow-hidden"
              style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.75rem)' }}
            >
              {/* Mobile drag handle */}
              <div className="pt-3 pb-1 sm:hidden flex justify-center" aria-hidden="true">
                <div className="h-1 w-10 rounded-full bg-white/20" />
              </div>

              {/* Track context header */}
              <div className="flex items-center gap-3 px-5 pt-3 sm:pt-5 pb-4 border-b border-white/10">
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-black/40 border border-white/10">
                  {actionTrack.coverUrl ? (
                    <img
                      src={actionTrack.coverUrl}
                      alt={actionTrack.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <Music2 className="h-5 w-5 text-white/30" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-base font-bold text-white truncate">
                    {actionTrack.title}
                  </p>
                  <p className="text-xs text-[#9CA3AF] truncate">
                    {actionTrack.artist}
                    {actionTrack.album ? ` · ${actionTrack.album}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActionTrack(null)}
                  aria-label="Close track options"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white/80 hover:bg-white/15 hover:text-white transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Labelled action list */}
              <div className="p-2.5 space-y-1 max-h-[65vh] overflow-y-auto">
                <button
                  type="button"
                  onClick={() => {
                    onAddToQueue(actionTrack);
                    setActionTrack(null);
                  }}
                  className="w-full min-h-[48px] flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl text-left text-sm font-medium text-white hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors"
                >
                  <ListPlus className="h-5 w-5 text-white/75 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <span className="block truncate">Add to Up Next Queue</span>
                  </div>
                </button>

                {onOpenPlaylistPicker && actionTrack.spotifyUri && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = actionTrack;
                      setActionTrack(null);
                      onOpenPlaylistPicker(target);
                    }}
                    className="w-full min-h-[48px] flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl text-left text-sm font-medium text-white hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors"
                  >
                    <ListMusic className="h-5 w-5 text-white/75 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <span className="block truncate">Add to Spotify Playlist…</span>
                    </div>
                  </button>
                )}

                {onToggleSpotifySaved && actionTrack.spotifyId && !actionTrack.isSpokenWord && (
                  <button
                    type="button"
                    aria-pressed={actionTrackIsSpotifySaved}
                    onClick={() => onToggleSpotifySaved(actionTrack)}
                    className="w-full min-h-[48px] flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl text-left text-sm font-medium text-white hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors"
                  >
                    {actionTrackIsSpotifySaved ? (
                      <Check className="h-5 w-5 text-[#1DB954] shrink-0" />
                    ) : (
                      <Plus className="h-5 w-5 text-white/75 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <span className="block truncate">
                        {actionTrackIsSpotifySaved
                          ? 'Saved in Spotify Liked Songs'
                          : 'Save to Spotify Liked Songs'}
                      </span>
                      <span className="block text-xs font-normal text-[#9CA3AF] truncate">
                        {actionTrackIsSpotifySaved
                          ? 'Tap to remove from your Spotify library'
                          : 'Syncs to your Spotify account'}
                      </span>
                    </div>
                  </button>
                )}

                {onToggleFavoriteTrack && (
                  <button
                    type="button"
                    aria-pressed={actionTrackIsFav}
                    onClick={() => onToggleFavoriteTrack(actionTrack)}
                    className="w-full min-h-[48px] flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl text-left text-sm font-medium text-white hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors"
                  >
                    <Heart
                      className={`h-5 w-5 shrink-0 ${
                        actionTrackIsFav ? 'text-rose-400 fill-current' : 'text-white/75'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <span className="block truncate">
                        {actionTrackIsFav
                          ? 'Saved in Verlune Favourites'
                          : 'Save to Verlune Favourites'}
                      </span>
                      <span className="block text-xs font-normal text-[#9CA3AF] truncate">
                        {actionTrackIsFav
                          ? 'Tap to remove from Verlune favourites'
                          : 'Keeps a shortcut inside Verlune'}
                      </span>
                    </div>
                  </button>
                )}

                {((actionTrack.spotifyAlbumId && onOpenAlbum) ||
                  (actionTrack.spotifyArtistId && onOpenArtist)) && (
                  <div className="my-1.5 border-t border-white/10" />
                )}

                {actionTrack.spotifyAlbumId && onOpenAlbum && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = actionTrack;
                      setActionTrack(null);
                      onOpenAlbum(
                        target.spotifyAlbumId!,
                        target.album,
                        target.artist,
                        target.coverUrl
                      );
                    }}
                    className="w-full min-h-[48px] flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl text-left text-sm font-medium text-white hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors"
                  >
                    <Disc3 className="h-5 w-5 text-white/75 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <span className="block truncate">Go to Album</span>
                      {actionTrack.album && (
                        <span className="block text-xs font-normal text-[#9CA3AF] truncate">
                          {actionTrack.album}
                        </span>
                      )}
                    </div>
                  </button>
                )}

                {actionTrack.spotifyArtistId && onOpenArtist && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = actionTrack;
                      setActionTrack(null);
                      onOpenArtist(target.spotifyArtistId!, target.artist);
                    }}
                    className="w-full min-h-[48px] flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl text-left text-sm font-medium text-white hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors"
                  >
                    <User className="h-5 w-5 text-white/75 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <span className="block truncate">Go to Artist</span>
                      <span className="block text-xs font-normal text-[#9CA3AF] truncate">
                        {actionTrack.artist}
                      </span>
                    </div>
                  </button>
                )}

                {onRemoveFromPlaylist && actionTrack.spotifyUri && (
                  <>
                    <div className="my-1.5 border-t border-white/10" />
                    <button
                      type="button"
                      onClick={() => {
                        const target = actionTrack;
                        setActionTrack(null);
                        onRemoveFromPlaylist(target);
                      }}
                      className="w-full min-h-[48px] flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl text-left text-sm font-medium text-rose-400 hover:bg-rose-500/10 active:bg-rose-500/15 transition-colors"
                    >
                      <Trash2 className="h-5 w-5 shrink-0" />
                      <span className="truncate">Remove from Playlist</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
