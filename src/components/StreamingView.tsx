import { memo, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowUpRight,
  Cast,
  Check,
  ChevronRight,
  Copy,
  Disc3,
  ExternalLink,
  Film,
  FolderOpen,
  Heart,
  Library,
  Link2,
  ListPlus,
  Loader2,
  LogIn,
  LogOut,
  Play,
  Plus,
  Puzzle,
  Radio,
  RotateCcw,
  Search,
  Server,
  Settings2,
  X,
} from 'lucide-react';
import { preloadSpotifySdk, type SpotifyAdapterStatus } from '../audio/SpotifyAdapter';
import type { UPnPBridgeMode, UPnPSocketStatus } from '../audio/UPnPBridgeAdapter';
import {
  buildSourceRows,
  summarizeSourceStatuses,
  type SourceRowDescriptor,
} from './settings/sourceStatus';
import { BridgeEndpointControl } from './settings/BridgeEndpointControl';
import { SourceStatusBadge } from './settings/SourceStatusBadge';
import {
  ExternalAuthExpiredError,
  ExternalOAuthSetupRequiredError,
  fetchCuratedSoundCloud,
  fetchCuratedYouTube,
  fetchExternalAuthStatus,
  fetchMixcloudDiscover,
  fetchMixcloudUserLibrary,
  fetchSoundCloudUserLibrary,
  isLikelyMixcloudUrl,
  isLikelySoundCloudUrl,
  isLikelyYouTubeUrl,
  MIXCLOUD_FALLBACK_GENRES,
  mixcloudShowToTrack,
  resolveMixcloudUrl,
  resolveSoundCloudUrl,
  resolveYouTubeUrl,
  searchMixcloudShows,
  searchSoundCloudCatalog,
  searchYouTubeMusic,
  signInWithExternalProvider,
  signOutExternalProvider,
  SOUNDCLOUD_SOURCE_ENABLED,
  soundCloudItemToTrack,
  youtubeItemToTrack,
  type ExternalAuthProvider,
  type ExternalAuthStatusBundle,
  type MixcloudGenreOption,
  type MixcloudLibrarySection,
  type MixcloudShowItem,
  type MusicVideoLookupResult,
  type SoundCloudLibrarySection,
  type SoundCloudSourceItem,
  type YouTubeCuratedFeedMeta,
  type YouTubeSourceItem,
} from '../services/externalSourcesService';
import { liveAudioBridge } from '../services/liveAudioBridge';
import type { SpotifyConfigInfo } from '../services/spotifyService';
import {
  clearServiceSetup,
  loadSavedServiceSetups,
  OTHER_STREAMING_SERVICES,
  saveServiceSetup,
  type OtherStreamingServiceId,
  type SavedServiceSetup,
  type StreamingBridgeMethodId,
} from '../services/streamingSetupCatalog';
import type {
  SpotifyUserProfile,
  StreamingProviderId,
  StreamingProviderState,
  StreamingQualityTier,
  Track,
} from '../types/media';
import { formatTime } from '../utils/lrcParser';
import { StreamingBrandLogo } from './StreamingBrandLogo';

export interface StreamingViewProps {
  variant?: 'page' | 'settings';
  providers?: StreamingProviderState[];
  currentTrackId?: string;
  spotifyUser?: SpotifyUserProfile | null;
  spotifyConfig?: SpotifyConfigInfo | null;
  spotifySdkStatus?: SpotifyAdapterStatus;
  isSpotifyLoggingIn?: boolean;
  isSpotifyRestoring?: boolean;
  spotifyAuthError?: string | null;
  onSpotifyLogin?: (clientId?: string) => Promise<boolean | void>;
  onSpotifyLogout?: () => Promise<void>;
  onBrowseSpotifyLibrary?: () => void;
  onPlayTrack?: (track: Track) => void;
  onPlayAlbum?: (tracks: Track[], startIndex?: number) => void;
  onAddToQueue?: (track: Track) => void;
  onOpenLiveRadio?: () => void;
  onOpenLocalLibrary?: () => void;
  onTriggerFilePicker?: () => void;
  onTriggerFolderPicker?: () => void;
  onOpenUpnpSetup?: () => void;
  onOpenBridgeInstall?: () => void;
  onOpenOutputSettings?: () => void;
  onShowToast?: (message: string) => void;
  onUpdateProvider?: (
    id: StreamingProviderId,
    patch: Partial<StreamingProviderState>
  ) => void;
  onChangeProviderQuality?: (
    id: StreamingProviderId,
    tier: StreamingQualityTier
  ) => void;
  showOtherStreamingServices?: boolean;
  isFavoriteTrack?: (track: Track) => boolean;
  onToggleFavoriteTrack?: (track: Track) => void;
  upnpBridgeUrl?: string;
  onUpdateUpnpBridgeUrl?: (url: string) => void;
  onCommitUpnpBridgeUrl?: (url: string, options?: { reconnect?: boolean }) => void;
  onSetUpnpBridgeToken?: (endpointUrl: string, token: string) => void;
  onRotateUpnpBridgeToken?: (endpointUrl: string) => void;
  authUser?: { id: string; email: string; name?: string } | null;
  bridgeCredentialVersion?: number;
  isUpnpServerManaged?: boolean;
  upnpMode?: UPnPBridgeMode;
  upnpSocketStatus?: UPnPSocketStatus;
  upnpServerCount?: number;
  onRefreshUpnp?: () => void;
  localFolderCount?: number;
  savedLocalFolderCount?: number;
  localTrackCount?: number;
  onSourcesStatusSummaryChange?: (summary: string) => void;
}

const DEFAULT_SPOTIFY_SDK_STATUS: SpotifyAdapterStatus = {
  sdkReady: false,
  sdkDeviceId: null,
  sdkError: null,
  preferredDeviceId: null,
  tabCaptureActive: false,
  tabCaptureSupported: false,
};

const FALLBACK_SPOTIFY_PROVIDER: StreamingProviderState = {
  id: 'spotify',
  name: 'Spotify',
  sdkLabel: 'Web Playback SDK & Spotify Connect',
  qualitySpec: 'Ogg Vorbis 320 kbps',
  accentColor: '#1DB954',
  status: 'disconnected',
  accountLabel: 'Not signed in',
  selectedQuality: 'best',
  availableQualities: [],
};

export const StreamingView = memo(function StreamingView({
  variant = 'page',
  providers = [],
  currentTrackId,
  spotifyUser = null,
  spotifyConfig = null,
  spotifySdkStatus = DEFAULT_SPOTIFY_SDK_STATUS,
  isSpotifyLoggingIn = false,
  isSpotifyRestoring = false,
  spotifyAuthError = null,
  onSpotifyLogin,
  onSpotifyLogout,
  onBrowseSpotifyLibrary,
  onPlayTrack,
  onPlayAlbum,
  onAddToQueue,
  onOpenLiveRadio,
  onOpenLocalLibrary,
  onTriggerFilePicker,
  onTriggerFolderPicker,
  onOpenUpnpSetup,
  onOpenBridgeInstall,
  onOpenOutputSettings,
  onShowToast,
  onUpdateProvider,
  onChangeProviderQuality,
  showOtherStreamingServices = false,
  isFavoriteTrack,
  onToggleFavoriteTrack,
  upnpBridgeUrl = '',
  onUpdateUpnpBridgeUrl,
  onCommitUpnpBridgeUrl,
  onSetUpnpBridgeToken,
  onRotateUpnpBridgeToken,
  authUser = null,
  bridgeCredentialVersion = 0,
  isUpnpServerManaged = false,
  upnpMode,
  upnpSocketStatus,
  upnpServerCount = 0,
  onRefreshUpnp,
  localFolderCount = 0,
  savedLocalFolderCount = 0,
  localTrackCount = 0,
  onSourcesStatusSummaryChange,
}: StreamingViewProps) {
  const isSettingsEmbedded = variant === 'settings';
  const [expandedSourceConfig, setExpandedSourceConfig] = useState<
    'youtube-music' | 'network-servers' | null
  >(null);
  const [modalProvider, setModalProvider] = useState<StreamingProviderState | null>(null);
  const [clientIdDraft, setClientIdDraft] = useState('');
  const [copiedUri, setCopiedUri] = useState(false);

  // Mixcloud live discovery & search state
  const [mixcloudGenres, setMixcloudGenres] = useState<MixcloudGenreOption[]>(MIXCLOUD_FALLBACK_GENRES);
  const [activeMixcloudGenre, setActiveMixcloudGenre] = useState<string>('deep-house');
  const [mixcloudQuery, setMixcloudQuery] = useState('');
  const [mixcloudShows, setMixcloudShows] = useState<MixcloudShowItem[]>([]);
  const [mixcloudLoading, setMixcloudLoading] = useState(true);
  const [mixcloudError, setMixcloudError] = useState<string | null>(null);
  const [mixcloudModeLabel, setMixcloudModeLabel] = useState('Popular · Deep House');

  // SoundCloud URL resolver & curated state
  const [soundCloudInput, setSoundCloudInput] = useState('');
  const [soundCloudItems, setSoundCloudItems] = useState<SoundCloudSourceItem[]>([]);
  const [soundCloudLoading, setSoundCloudLoading] = useState(true);
  const [soundCloudResolving, setSoundCloudResolving] = useState(false);
  const [soundCloudError, setSoundCloudError] = useState<string | null>(null);
  const [soundCloudSearchEnabled, setSoundCloudSearchEnabled] = useState(false);

  // Mixcloud & SoundCloud OAuth session & personal library tabs
  const [externalAuth, setExternalAuth] = useState<ExternalAuthStatusBundle | null>(null);
  const [signingInExternal, setSigningInExternal] = useState<ExternalAuthProvider | null>(null);
  const [signingOutExternal, setSigningOutExternal] = useState<ExternalAuthProvider | null>(null);
  const [externalSetupModal, setExternalSetupModal] = useState<ExternalAuthProvider | null>(null);
  const [copiedExternalUri, setCopiedExternalUri] = useState(false);
  const [mixcloudTab, setMixcloudTab] = useState<'discover' | MixcloudLibrarySection>('discover');
  const [soundCloudTab, setSoundCloudTab] = useState<'curated' | SoundCloudLibrarySection>('curated');

  // YouTube Music & Official Music Videos state
  const [youtubeFeeds, setYoutubeFeeds] = useState<YouTubeCuratedFeedMeta[]>([
    { id: 'npr-tiny-desk', label: 'NPR Tiny Desk Sessions' },
    { id: 'kexp-live', label: 'KEXP Live Studio Sessions' },
  ]);
  const [activeYoutubeFeed, setActiveYoutubeFeed] = useState<string>('npr-tiny-desk');
  const [youtubeTab, setYoutubeTab] = useState<'curated' | 'music' | 'video'>('curated');
  const [youtubeInput, setYoutubeInput] = useState('');
  const [youtubeItems, setYoutubeItems] = useState<YouTubeSourceItem[]>([]);
  const [musicVideoPreviews, setMusicVideoPreviews] = useState<MusicVideoLookupResult[]>([]);
  const [youtubeLoading, setYoutubeLoading] = useState(true);
  const [youtubeError, setYoutubeError] = useState<string | null>(null);
  const [youtubeApiKeyConfigured, setYoutubeApiKeyConfigured] = useState(false);
  const [youtubeModeLabel, setYoutubeModeLabel] = useState('NPR Tiny Desk Sessions');
  const [youtubeResolvedPlaylist, setYoutubeResolvedPlaylist] = useState(false);

  // Other Streaming Services Guided Setup state
  const [savedSetups, setSavedSetups] = useState<
    Partial<Record<OtherStreamingServiceId, SavedServiceSetup>>
  >(() => loadSavedServiceSetups());
  const [setupServiceId, setSetupServiceId] = useState<OtherStreamingServiceId | null>(null);
  const [selectedMethodId, setSelectedMethodId] = useState<StreamingBridgeMethodId>('audio-bridge');
  const [copiedOtherUri, setCopiedOtherUri] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState(() => ({
    extensionInstalled: liveAudioBridge.isExtensionInstalled(),
    captureActive: liveAudioBridge.isBridgeCaptureActive(),
    desktopWrapper: liveAudioBridge.isDesktopWrapper(),
  }));

  useEffect(() => {
    const unsub = liveAudioBridge.subscribe(setBridgeStatus);
    liveAudioBridge.ping();
    return unsub;
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    void fetchExternalAuthStatus(controller.signal)
      .then((bundle) => {
        if (!controller.signal.aborted) {
          setExternalAuth(bundle);
        }
      })
      .catch(() => {
        // Non-fatal; public mode remains active
      });

    void fetchCuratedYouTube('npr-tiny-desk', controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setYoutubeApiKeyConfigured(res.youtubeApiKeyConfigured);
        if (!isSettingsEmbedded) {
          if (res.feeds.length > 0) setYoutubeFeeds(res.feeds);
          setActiveYoutubeFeed(res.feedId);
          setYoutubeItems(res.items);
          const feedLabel =
            res.feeds.find((f) => f.id === res.feedId)?.label ?? 'Live Sessions';
          setYoutubeModeLabel(feedLabel);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (!isSettingsEmbedded) {
          setYoutubeError(
            err instanceof Error ? err.message : 'Unable to load curated YouTube sessions'
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setYoutubeLoading(false);
      });

    if (isSettingsEmbedded) {
      setMixcloudLoading(false);
      setSoundCloudLoading(false);
      return () => controller.abort();
    }

    setMixcloudLoading(true);
    setMixcloudError(null);
    void fetchMixcloudDiscover('deep-house', 8, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setMixcloudShows(res.shows);
        if (res.genres.length > 0) setMixcloudGenres(res.genres);
        setMixcloudModeLabel('Popular · Deep House');
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setMixcloudError(err instanceof Error ? err.message : 'Unable to load Mixcloud shows');
      })
      .finally(() => {
        if (!controller.signal.aborted) setMixcloudLoading(false);
      });

    if (SOUNDCLOUD_SOURCE_ENABLED) {
      void fetchCuratedSoundCloud(controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setSoundCloudItems(res.items);
          setSoundCloudSearchEnabled(res.officialSearchEnabled);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setSoundCloudError(err instanceof Error ? err.message : 'Unable to load SoundCloud picks');
        })
        .finally(() => {
          if (!controller.signal.aborted) setSoundCloudLoading(false);
        });
    } else {
      setSoundCloudLoading(false);
    }

    return () => controller.abort();
  }, [isSettingsEmbedded]);

  useEffect(() => {
    if (!showOtherStreamingServices) {
      setSetupServiceId(null);
    }
  }, [showOtherStreamingServices]);

  useEffect(() => {
    if (!modalProvider && !setupServiceId && !externalSetupModal) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalProvider(null);
        setSetupServiceId(null);
        setExternalSetupModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [modalProvider, setupServiceId, externalSetupModal]);

  const redirectUri =
    spotifyConfig?.redirectUri || `${window.location.origin}/`;

  const openModal = (provider: StreamingProviderState) => {
    setModalProvider(provider);
    setClientIdDraft(provider.clientId ?? '');
  };

  const openOtherServiceSetup = (serviceId: OtherStreamingServiceId) => {
    const spec =
      OTHER_STREAMING_SERVICES.find((s) => s.id === serviceId) ?? OTHER_STREAMING_SERVICES[0];
    const saved = savedSetups[spec.id];
    const defaultMethod = saved?.method ?? spec.recommendedMethod;
    setSetupServiceId(spec.id);
    setSelectedMethodId(defaultMethod);
    setCopiedOtherUri(false);
  };

  const handleSelectSetupServiceTab = (serviceId: OtherStreamingServiceId) => {
    const spec = OTHER_STREAMING_SERVICES.find((s) => s.id === serviceId);
    if (!spec) return;
    setSetupServiceId(spec.id);
    setSelectedMethodId(savedSetups[spec.id]?.method ?? spec.recommendedMethod);
    setCopiedOtherUri(false);
  };

  const handleCopyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyCustomUri = async (uri: string) => {
    try {
      await navigator.clipboard.writeText(uri);
      setCopiedOtherUri(true);
      onShowToast?.('Redirect URI copied to clipboard');
      window.setTimeout(() => setCopiedOtherUri(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleMixcloudGenreSelect = async (genre: MixcloudGenreOption) => {
    setActiveMixcloudGenre(genre.slug);
    setMixcloudQuery('');
    setMixcloudLoading(true);
    setMixcloudError(null);
    try {
      const res = await fetchMixcloudDiscover(genre.slug, 8);
      setMixcloudShows(res.shows);
      setMixcloudModeLabel(`Popular · ${genre.label}`);
    } catch (err) {
      setMixcloudError(err instanceof Error ? err.message : 'Unable to load Mixcloud shows');
    } finally {
      setMixcloudLoading(false);
    }
  };

  const handleMixcloudSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = mixcloudQuery.trim();
    if (!q) return;
    setMixcloudLoading(true);
    setMixcloudError(null);
    try {
      if (isLikelyMixcloudUrl(q)) {
        const show = await resolveMixcloudUrl(q);
        setMixcloudShows((prev) => [show, ...prev.filter((s) => s.id !== show.id)].slice(0, 8));
        setMixcloudModeLabel('Resolved URL');
        if (onPlayTrack) {
          onPlayTrack(mixcloudShowToTrack(show));
          onShowToast?.(`Playing Mixcloud show: ${show.name}`);
        }
      } else {
        const res = await searchMixcloudShows(q, 8);
        setMixcloudShows(res.shows);
        setMixcloudModeLabel(`Results for “${q}”`);
      }
    } catch (err) {
      setMixcloudError(err instanceof Error ? err.message : 'Mixcloud search failed');
    } finally {
      setMixcloudLoading(false);
    }
  };

  const handleSoundCloudSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = soundCloudInput.trim();
    if (!raw) return;
    const canSearchCatalog =
      soundCloudSearchEnabled || Boolean(externalAuth?.soundcloud.connected);
    setSoundCloudResolving(true);
    setSoundCloudError(null);
    try {
      if (isLikelySoundCloudUrl(raw) || /^https?:\/\//i.test(raw)) {
        const resolved = await resolveSoundCloudUrl(raw);
        setSoundCloudItems((prev) => [
          resolved,
          ...prev.filter((item) => item.permalinkUrl !== resolved.permalinkUrl),
        ]);
        setSoundCloudInput('');
        if (onPlayTrack) {
          onPlayTrack(soundCloudItemToTrack(resolved));
          onShowToast?.(`Loaded SoundCloud: ${resolved.title}`);
        }
      } else if (canSearchCatalog) {
        const res = await searchSoundCloudCatalog(raw);
        if (res.items.length > 0) {
          setSoundCloudItems(res.items);
        } else {
          setSoundCloudError(`No SoundCloud tracks found for “${raw}”.`);
        }
      } else {
        setSoundCloudError(
          'Sign in to SoundCloud for catalog search, or paste any https://soundcloud.com/artist/track link.'
        );
      }
    } catch (err) {
      setSoundCloudError(err instanceof Error ? err.message : 'Unable to resolve SoundCloud link');
    } finally {
      setSoundCloudResolving(false);
    }
  };

  const handleMixcloudTabChange = async (tab: 'discover' | MixcloudLibrarySection) => {
    setMixcloudTab(tab);
    setMixcloudLoading(true);
    setMixcloudError(null);
    try {
      if (tab === 'discover') {
        const res = await fetchMixcloudDiscover(activeMixcloudGenre, 8);
        setMixcloudShows(res.shows);
        const label =
          mixcloudGenres.find((g) => g.slug === activeMixcloudGenre)?.label ?? 'Deep House';
        setMixcloudModeLabel(`Popular · ${label}`);
      } else {
        const shows = await fetchMixcloudUserLibrary(tab);
        setMixcloudShows(shows);
        const labels: Record<MixcloudLibrarySection, string> = {
          feed: 'My Feed',
          favorites: 'My Favorites',
          'listen-later': 'Listen Later',
          cloudcasts: 'My Mixes',
        };
        setMixcloudModeLabel(labels[tab]);
      }
    } catch (err) {
      if (err instanceof ExternalAuthExpiredError) {
        setExternalAuth((prev) =>
          prev
            ? { ...prev, mixcloud: { ...prev.mixcloud, connected: false, user: null } }
            : prev
        );
        setMixcloudTab('discover');
      }
      setMixcloudError(err instanceof Error ? err.message : 'Unable to load Mixcloud library');
    } finally {
      setMixcloudLoading(false);
    }
  };

  const handleSoundCloudTabChange = async (tab: 'curated' | SoundCloudLibrarySection) => {
    setSoundCloudTab(tab);
    setSoundCloudLoading(true);
    setSoundCloudError(null);
    try {
      if (tab === 'curated') {
        const res = await fetchCuratedSoundCloud();
        setSoundCloudItems(res.items);
      } else {
        const items = await fetchSoundCloudUserLibrary(tab);
        setSoundCloudItems(items);
      }
    } catch (err) {
      if (err instanceof ExternalAuthExpiredError) {
        setExternalAuth((prev) =>
          prev
            ? { ...prev, soundcloud: { ...prev.soundcloud, connected: false, user: null } }
            : prev
        );
        setSoundCloudTab('curated');
      }
      setSoundCloudError(err instanceof Error ? err.message : 'Unable to load SoundCloud library');
    } finally {
      setSoundCloudLoading(false);
    }
  };

  const handleExternalSignIn = async (provider: ExternalAuthProvider) => {
    const label = provider === 'mixcloud' ? 'Mixcloud' : 'SoundCloud';
    if (externalAuth && !externalAuth[provider].configured) {
      setCopiedExternalUri(false);
      setExternalSetupModal(provider);
      return;
    }

    setSigningInExternal(provider);
    if (provider === 'mixcloud') setMixcloudError(null);
    else setSoundCloudError(null);

    try {
      const user = await signInWithExternalProvider(provider);
      const refreshed = await fetchExternalAuthStatus().catch(() => null);
      if (refreshed) {
        setExternalAuth(refreshed);
      } else {
        setExternalAuth((prev) =>
          prev
            ? {
                ...prev,
                [provider]: { ...prev[provider], connected: true, user },
              }
            : prev
        );
      }
      onShowToast?.(`Signed in to ${label} as ${user.displayName}`);
      if (!isSettingsEmbedded) {
        if (provider === 'mixcloud') {
          await handleMixcloudTabChange('favorites');
        } else {
          await handleSoundCloudTabChange('likes');
        }
      }
    } catch (err) {
      if (err instanceof ExternalOAuthSetupRequiredError) {
        setCopiedExternalUri(false);
        setExternalSetupModal(provider);
      } else {
        const msg = err instanceof Error ? err.message : `${label} sign-in failed`;
        if (provider === 'mixcloud') setMixcloudError(msg);
        else setSoundCloudError(msg);
      }
    } finally {
      setSigningInExternal(null);
    }
  };

  const handleExternalSignOut = async (provider: ExternalAuthProvider) => {
    const label = provider === 'mixcloud' ? 'Mixcloud' : 'SoundCloud';
    setSigningOutExternal(provider);
    try {
      await signOutExternalProvider(provider);
      setExternalAuth((prev) =>
        prev
          ? {
              ...prev,
              [provider]: { ...prev[provider], connected: false, user: null },
            }
          : prev
      );
      onShowToast?.(`Signed out of ${label}`);
      if (!isSettingsEmbedded) {
        if (provider === 'mixcloud' && mixcloudTab !== 'discover') {
          await handleMixcloudTabChange('discover');
        }
        if (provider === 'soundcloud' && soundCloudTab !== 'curated') {
          await handleSoundCloudTabChange('curated');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Unable to sign out of ${label}`;
      if (provider === 'mixcloud') setMixcloudError(msg);
      else setSoundCloudError(msg);
    } finally {
      setSigningOutExternal(null);
    }
  };

  const handleCopyExternalUri = async (uri: string) => {
    try {
      await navigator.clipboard.writeText(uri);
      setCopiedExternalUri(true);
      onShowToast?.('Callback URL copied to clipboard');
      window.setTimeout(() => setCopiedExternalUri(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleYoutubeFeedSelect = async (feedId: string) => {
    setActiveYoutubeFeed(feedId);
    setYoutubeTab('curated');
    setYoutubeInput('');
    setYoutubeResolvedPlaylist(false);
    setMusicVideoPreviews([]);
    setYoutubeLoading(true);
    setYoutubeError(null);
    try {
      const res = await fetchCuratedYouTube(feedId);
      setYoutubeItems(res.items);
      setYoutubeApiKeyConfigured(res.youtubeApiKeyConfigured);
      const feedLabel =
        res.feeds.find((f) => f.id === feedId)?.label ?? 'Live Sessions';
      setYoutubeModeLabel(feedLabel);
    } catch (err) {
      setYoutubeError(
        err instanceof Error ? err.message : 'Unable to load curated YouTube feed'
      );
    } finally {
      setYoutubeLoading(false);
    }
  };

  const handleYoutubeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = youtubeInput.trim();
    if (!raw) return;
    setYoutubeLoading(true);
    setYoutubeError(null);
    setYoutubeResolvedPlaylist(false);
    try {
      if (isLikelyYouTubeUrl(raw) || /^https?:\/\//i.test(raw)) {
        const res = await resolveYouTubeUrl(raw);
        setYoutubeItems(res.items);
        setMusicVideoPreviews([]);
        setYoutubeResolvedPlaylist(res.isPlaylist);
        setYoutubeModeLabel(
          res.isPlaylist
            ? `Resolved Playlist (${res.items.length} tracks)`
            : 'Resolved YouTube Link'
        );
        if (res.items.length > 0) {
          if (res.isPlaylist && onPlayAlbum) {
            onPlayAlbum(res.items.map(youtubeItemToTrack), 0);
            onShowToast?.(`Playing YouTube Music playlist (${res.items.length} tracks)`);
          } else if (onPlayTrack) {
            onPlayTrack(youtubeItemToTrack(res.items[0]));
            onShowToast?.(`Playing on YouTube Music: ${res.items[0].title}`);
          }
        }
      } else {
        const searchMode = youtubeTab === 'video' ? 'video' : 'music';
        const res = await searchYouTubeMusic(raw, searchMode);
        setYoutubeApiKeyConfigured(res.configured);
        if (res.configured) {
          setYoutubeItems(res.items);
          setMusicVideoPreviews([]);
          setYoutubeModeLabel(
            searchMode === 'video'
              ? `Music Videos for “${raw}”`
              : `YouTube Music for “${raw}”`
          );
          if (res.items.length === 0) {
            setYoutubeError(`No embeddable YouTube results found for “${raw}”.`);
          }
        } else {
          setMusicVideoPreviews(res.videoItems);
          setYoutubeModeLabel(`Official Music Video Previews for “${raw}”`);
          if (res.videoItems.length === 0) {
            setYoutubeError(
              `No music video previews matched “${raw}” — paste any music.youtube.com or youtube.com link for full track/playlist playback.`
            );
          }
        }
      }
    } catch (err) {
      setYoutubeError(
        err instanceof Error ? err.message : 'Unable to resolve YouTube link or search'
      );
    } finally {
      setYoutubeLoading(false);
    }
  };

  const handlePlayMusicVideoPreview = (mv: MusicVideoLookupResult) => {
    if (!onPlayTrack) return;
    if (mv.youtubeVideoId) {
      onPlayTrack(
        youtubeItemToTrack({
          id: `youtube:${mv.youtubeVideoId}`,
          videoId: mv.youtubeVideoId,
          title: mv.title,
          artist: mv.artist,
          channelTitle: mv.sourceLabel,
          channelUrl: mv.externalUrl || `https://www.youtube.com/watch?v=${mv.youtubeVideoId}`,
          url: mv.externalUrl || `https://www.youtube.com/watch?v=${mv.youtubeVideoId}`,
          coverUrl: mv.coverUrl || `https://i.ytimg.com/vi/${mv.youtubeVideoId}/hqdefault.jpg`,
          durationSeconds: mv.durationSeconds ?? 0,
          isMusicVideo: true,
        })
      );
      return;
    }
    if (!mv.videoUrl) return;
    onPlayTrack({
      id: `itunes-mv:${encodeURIComponent(mv.videoUrl)}`,
      title: mv.title,
      artist: mv.artist,
      album: 'Official Music Video Preview',
      duration: mv.durationSeconds ?? 30,
      coverUrl: mv.coverUrl || '',
      palette: {
        primary: '#FA233B',
        secondary: '#FF4E6B',
        tertiary: '#26080E',
        glow: 'rgba(250, 35, 59, 0.4)',
      },
      source: 'apple-music',
      qualityBadge: 'MUSIC VIDEO · M4V',
      sampleRate: '48 kHz',
      bitDepth: 'AAC / H.264',
      format: 'M4V VIDEO',
      lrcLyrics: '',
      streamUrl: mv.videoUrl,
      videoUrl: mv.videoUrl,
      hasVideo: true,
      musicVideoSource: 'itunes',
      externalUrl: mv.externalUrl,
    });
    onShowToast?.(`Playing Music Video preview: ${mv.title} (tap Video icon on stage to watch)`);
  };

  const isSoundCloudSearchActive =
    soundCloudSearchEnabled || Boolean(externalAuth?.soundcloud.connected);

  const activeProviders = providers.filter((provider) => provider.id === 'spotify');
  const spotifyProvider = activeProviders[0] ?? FALLBACK_SPOTIFY_PROVIDER;
  const activeSetupSpec = setupServiceId
    ? OTHER_STREAMING_SERVICES.find((s) => s.id === setupServiceId) ?? null
    : null;
  const activeMethodSpec = activeSetupSpec
    ? activeSetupSpec.methods.find((m) => m.id === selectedMethodId) ?? activeSetupSpec.methods[0]
    : null;
  const configuredCount = Object.keys(savedSetups).length;

  const sourceRows: SourceRowDescriptor[] = buildSourceRows({
    spotifyUser,
    spotifySdkStatus,
    isSpotifyRestoring,
    youtubeApiKeyConfigured,
    externalAuth,
    soundCloudSearchEnabled,
    upnpMode,
    upnpSocketStatus,
    upnpServerCount,
    upnpBridgeUrl,
    localFolderCount,
    savedLocalFolderCount,
    localTrackCount,
  });

  const sourceSummary = summarizeSourceStatuses(sourceRows);

  useEffect(() => {
    onSourcesStatusSummaryChange?.(sourceSummary.summaryText);
  }, [onSourcesStatusSummaryChange, sourceSummary.summaryText]);

  const renderEmbeddedSourcesList = () => (
    <div className="space-y-5">
      <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-white/[0.02]">
        {sourceRows.map((row) => {
          const renderIcon = () => {
            switch (row.id) {
              case 'spotify':
                return (
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15"
                    style={{ backgroundColor: 'rgba(29, 185, 84, 0.16)' }}
                  >
                    <StreamingBrandLogo brand="spotify" size="md" />
                  </div>
                );
              case 'youtube-music':
                return (
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15"
                    style={{ backgroundColor: 'rgba(255, 0, 51, 0.16)' }}
                  >
                    <StreamingBrandLogo brand="youtube-music" size="md" />
                  </div>
                );
              case 'soundcloud':
                return (
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15"
                    style={{ backgroundColor: 'rgba(255, 85, 0, 0.16)' }}
                  >
                    <StreamingBrandLogo brand="soundcloud" size="md" />
                  </div>
                );
              case 'mixcloud':
                return (
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15"
                    style={{ backgroundColor: 'rgba(80, 0, 255, 0.18)' }}
                  >
                    <StreamingBrandLogo brand="mixcloud" size="md" />
                  </div>
                );
              case 'network-servers':
                return (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.07] text-white">
                    <Server className="h-5 w-5" />
                  </div>
                );
              case 'local-folders':
                return (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-400/25 bg-sky-500/15 text-sky-300">
                    <FolderOpen className="h-5 w-5" />
                  </div>
                );
            }
          };

          const renderActions = () => {
            switch (row.id) {
              case 'spotify':
                return (
                  <div className="flex flex-wrap items-center gap-2">
                    {spotifyUser ? (
                      <>
                        {onBrowseSpotifyLibrary && (
                          <button
                            type="button"
                            onClick={onBrowseSpotifyLibrary}
                            className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full bg-[#1DB954] px-4 py-2 sm:py-1.5 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] transition-colors whitespace-nowrap"
                          >
                            <Library className="h-3.5 w-3.5" />
                            <span>Browse</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openModal(spotifyProvider)}
                          className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-2 sm:py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
                        >
                          <Settings2 className="h-3.5 w-3.5" />
                          <span>Configure</span>
                        </button>
                        {onSpotifyLogout && (
                          <button
                            type="button"
                            onClick={() => void onSpotifyLogout()}
                            className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-2 sm:py-1.5 text-xs font-medium text-[#D1D5DB] hover:bg-white/15 hover:text-white transition-colors whitespace-nowrap"
                          >
                            <LogOut className="h-3.5 w-3.5" />
                            <span>Disconnect</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={isSpotifyLoggingIn}
                          onClick={() => openModal(spotifyProvider)}
                          className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full bg-[#1DB954] px-4 py-2 sm:py-1.5 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] disabled:opacity-60 transition-colors whitespace-nowrap"
                        >
                          <LogIn className="h-3.5 w-3.5" />
                          <span>{isSpotifyLoggingIn ? 'Connecting…' : 'Connect'}</span>
                        </button>
                        {onBrowseSpotifyLibrary && (
                          <button
                            type="button"
                            onClick={onBrowseSpotifyLibrary}
                            className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-2 sm:py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
                          >
                            <Library className="h-3.5 w-3.5" />
                            <span>Open Spotify</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                );

              case 'youtube-music':
                return (
                  <button
                    type="button"
                    aria-expanded={expandedSourceConfig === 'youtube-music'}
                    onClick={() =>
                      setExpandedSourceConfig((prev) =>
                        prev === 'youtube-music' ? null : 'youtube-music'
                      )
                    }
                    className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-2 sm:py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    <span>{expandedSourceConfig === 'youtube-music' ? 'Hide' : 'Configure'}</span>
                  </button>
                );

              case 'soundcloud':
                return externalAuth?.soundcloud.connected ? (
                  <button
                    type="button"
                    disabled={signingOutExternal === 'soundcloud'}
                    onClick={() => void handleExternalSignOut('soundcloud')}
                    className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-2 sm:py-1.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{signingOutExternal === 'soundcloud' ? 'Disconnecting…' : 'Disconnect'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={signingInExternal === 'soundcloud'}
                    onClick={() => void handleExternalSignIn('soundcloud')}
                    className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full bg-[#FF5500] px-4 py-2 sm:py-1.5 text-xs font-semibold text-white hover:bg-[#ff6a1f] disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {signingInExternal === 'soundcloud' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <LogIn className="h-3.5 w-3.5" />
                    )}
                    <span>{signingInExternal === 'soundcloud' ? 'Connecting…' : 'Connect'}</span>
                  </button>
                );

              case 'mixcloud':
                return externalAuth?.mixcloud.connected ? (
                  <button
                    type="button"
                    disabled={signingOutExternal === 'mixcloud'}
                    onClick={() => void handleExternalSignOut('mixcloud')}
                    className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-2 sm:py-1.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{signingOutExternal === 'mixcloud' ? 'Disconnecting…' : 'Disconnect'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={signingInExternal === 'mixcloud'}
                    onClick={() => void handleExternalSignIn('mixcloud')}
                    className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full bg-[#5000FF] px-4 py-2 sm:py-1.5 text-xs font-semibold text-white hover:bg-[#611aff] disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {signingInExternal === 'mixcloud' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <LogIn className="h-3.5 w-3.5" />
                    )}
                    <span>{signingInExternal === 'mixcloud' ? 'Connecting…' : 'Connect'}</span>
                  </button>
                );

              case 'network-servers':
                return (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-expanded={expandedSourceConfig === 'network-servers'}
                      onClick={() =>
                        setExpandedSourceConfig((prev) =>
                          prev === 'network-servers' ? null : 'network-servers'
                        )
                      }
                      className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-2 sm:py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                      <span>
                        {expandedSourceConfig === 'network-servers' ? 'Hide' : 'Configure'}
                      </span>
                    </button>
                  </div>
                );

              case 'local-folders':
                return (
                  <div className="flex flex-wrap items-center gap-2">
                    {(onTriggerFolderPicker || onTriggerFilePicker) && (
                      <button
                        type="button"
                        onClick={onTriggerFolderPicker ?? onTriggerFilePicker}
                        className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full bg-white px-4 py-2 sm:py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{row.status === 'connected' ? 'Add folder' : 'Connect folder'}</span>
                      </button>
                    )}
                    {onOpenLocalLibrary && (
                      <button
                        type="button"
                        onClick={onOpenLocalLibrary}
                        className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-2 sm:py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        <span>Manage</span>
                      </button>
                    )}
                  </div>
                );
            }
          };

          return (
            <div key={row.id} className="px-4 py-3.5 sm:px-5 sm:py-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                  {renderIcon()}
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-sm sm:text-base font-semibold text-white">
                        {row.name}
                      </h3>
                      <SourceStatusBadge status={row.status} label={row.statusLabel} />
                    </div>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed">{row.detail}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 sm:pl-2">{renderActions()}</div>
              </div>

              {row.id === 'youtube-music' && expandedSourceConfig === 'youtube-music' && (
                <div className="rounded-xl border border-white/10 bg-black/30 p-3.5 text-xs text-[#D1D5DB] space-y-2">
                  <p className="font-medium text-white">
                    {youtubeApiKeyConfigured
                      ? 'YouTube Data API v3 is configured on your server.'
                      : 'Zero-key mode is active.'}
                  </p>
                  <p className="text-[#9CA3AF] leading-relaxed">
                    {youtubeApiKeyConfigured
                      ? 'Full YouTube Music catalogue search, playlists, and music video lookups are available in Search and Collection.'
                      : 'You can play music.youtube.com links, playlists, and curated live sessions immediately. To unlock full catalogue search, configure YOUTUBE_API_KEY in your server environment.'}
                  </p>
                </div>
              )}

              {row.id === 'network-servers' && expandedSourceConfig === 'network-servers' && (
                <div className="rounded-xl border border-white/10 bg-black/30 p-3.5 space-y-3">
                  <BridgeEndpointControl
                    id="sources-network-bridge-url"
                    label="Network bridge WebSocket address"
                    wsUrl={upnpBridgeUrl}
                    authUser={authUser}
                    credentialVersion={bridgeCredentialVersion}
                    isServerManaged={isUpnpServerManaged}
                    placeholder="ws://localhost:8080/upnp"
                    disabled={!onUpdateUpnpBridgeUrl}
                    showReconnectButton={Boolean(onRefreshUpnp || onCommitUpnpBridgeUrl)}
                    onUrlInput={(url) => onUpdateUpnpBridgeUrl?.(url)}
                    onUrlCommit={(url, opts) => {
                      if (onCommitUpnpBridgeUrl) {
                        onCommitUpnpBridgeUrl(url, opts);
                      } else {
                        onUpdateUpnpBridgeUrl?.(url);
                        if (opts?.reconnect) onRefreshUpnp?.();
                      }
                    }}
                    onSetCustomToken={onSetUpnpBridgeToken}
                    onRotateToken={onRotateUpnpBridgeToken}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9CA3AF]">
                    <span>
                      Connect Synology, MinimServer, Plex DLNA, or local network drives via the bridge.
                    </span>
                    {onOpenUpnpSetup && (
                      <button
                        type="button"
                        onClick={onOpenUpnpSetup}
                        className="inline-flex min-h-[44px] sm:min-h-[32px] items-center gap-1 font-medium text-white hover:underline whitespace-nowrap"
                      >
                        <span>Open raw folder browser (troubleshooting)</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {row.id === 'soundcloud' && soundCloudError && (
                <div className="flex items-start gap-2 rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-100">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
                  <span>{soundCloudError}</span>
                </div>
              )}

              {row.id === 'mixcloud' && mixcloudError && (
                <div className="flex items-start gap-2 rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-100">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
                  <span>{mixcloudError}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Owner-only guided setup for additional streaming services */}
      {showOtherStreamingServices && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Other streaming services
              </h3>
              <p className="text-xs text-[#9CA3AF]">
                TIDAL · Apple Music · Qobuz · Deezer · Amazon Music ({configuredCount} of{' '}
                {OTHER_STREAMING_SERVICES.length} configured)
              </p>
            </div>
            <button
              type="button"
              onClick={() => openOtherServiceSetup('tidal')}
              className="inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Configure bridge</span>
            </button>
          </div>
          <div className="divide-y divide-white/10">
            {OTHER_STREAMING_SERVICES.map((service) => {
              const saved = savedSetups[service.id];
              const savedMethod = saved
                ? service.methods.find((m) => m.id === saved.method)
                : null;
              return (
                <button
                  key={service.id}
                  type="button"
                  onClick={() => openOtherServiceSetup(service.id)}
                  className="group w-full min-h-[48px] flex items-center justify-between gap-3 py-2.5 text-left transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-xl"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10"
                      style={{ backgroundColor: `${service.accentColor}1a` }}
                    >
                      <StreamingBrandLogo brand={service.brand} size="sm" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{service.name}</p>
                      <p className="text-xs text-[#9CA3AF] truncate">
                        {savedMethod ? savedMethod.label : `${service.maxQuality} · ${service.apiAccessLabel}`}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#D1D5DB] group-hover:text-white whitespace-nowrap shrink-0">
                    {saved ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Configured</span>
                      </>
                    ) : (
                      <>
                        <span>Set up</span>
                        <ChevronRight className="h-3.5 w-3.5 text-[#9CA3AF]" />
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      className={
        isSettingsEmbedded
          ? 'space-y-5'
          : 'mx-auto max-w-[1320px] px-4 sm:px-6 pt-5 sm:pt-6 pb-10 sm:pb-12 space-y-9'
      }
    >
      {isSettingsEmbedded ? (
        renderEmbeddedSourcesList()
      ) : (
        <>
      <div className="space-y-1.5">
        <h1 className="font-display text-xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
          Sources &amp; Integrations
        </h1>
        <p className="hidden sm:block text-sm text-[#9CA3AF]">
          Start listening immediately with built-in 1-click sources, or connect optional companion bridges for network libraries and external players.
        </p>
      </div>

      {/* Tier 1: Native 1-Click Sources */}
      <section aria-label="Native 1-Click Sources" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-400">
              Native · 1-Click Ready
            </p>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-white mt-0.5">
              Built-in Audio Sources
            </h2>
          </div>
          <span className="text-xs text-[#9CA3AF]">
            Works directly in your browser — no extra apps required
          </span>
        </div>

        {/* Native 1-Click Quick-Launch Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4">
          <button
            type="button"
            onClick={onOpenLiveRadio}
            className="tvos-glass group rounded-2xl p-4 sm:p-5 text-left flex flex-col justify-between gap-3 hover:border-white/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-400/25 text-emerald-300">
                <Radio className="h-5 w-5" />
              </div>
              <ChevronRight className="h-4 w-4 text-[#9CA3AF] group-hover:text-white group-hover:translate-x-0.5 transition-all" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">Live Radio</h3>
              <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                Thousands of global &amp; local broadcasters with live track art and lyrics.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenLocalLibrary ?? onTriggerFilePicker}
            className="tvos-glass group rounded-2xl p-4 sm:p-5 text-left flex flex-col justify-between gap-3 hover:border-white/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-400/25 text-sky-300">
                <FolderOpen className="h-5 w-5" />
              </div>
              <ChevronRight className="h-4 w-4 text-[#9CA3AF] group-hover:text-white group-hover:translate-x-0.5 transition-all" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">Local Hi-Res Files</h3>
              <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                Drop FLAC, WAV, ALAC, AIFF, DSD, or MP3 folders directly into the player.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenOutputSettings}
            className="tvos-glass group rounded-2xl p-4 sm:p-5 text-left flex flex-col justify-between gap-3 hover:border-white/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-400/25 text-amber-300">
                <Cast className="h-5 w-5" />
              </div>
              <ChevronRight className="h-4 w-4 text-[#9CA3AF] group-hover:text-white group-hover:translate-x-0.5 transition-all" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">Cast, AirPlay &amp; DACs</h3>
              <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                Route bit-perfect audio to USB DACs, Google Cast speakers, and AirPlay.
              </p>
            </div>
          </button>
        </div>

        {/* Mixcloud & SoundCloud — Public Zero-Key Streaming & Widget Playback */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start">
          {/* Mixcloud Explorer */}
          <section
            aria-label="Mixcloud DJ Mixes and Radio Shows"
            className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/15 shadow-inner"
                  style={{ backgroundColor: 'rgba(80, 0, 255, 0.18)' }}
                >
                  <StreamingBrandLogo brand="mixcloud" size="lg" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-xl font-bold text-white">Mixcloud</h3>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-emerald-400">
                      {externalAuth?.mixcloud.connected ? 'Signed In' : 'Instant · Zero Key'}
                    </span>
                  </div>
                  <p className="text-xs text-[#9CA3AF] truncate">
                    {externalAuth?.mixcloud.connected && externalAuth.mixcloud.user
                      ? `Signed in as ${externalAuth.mixcloud.user.displayName} (@${externalAuth.mixcloud.user.username})`
                      : 'Search DJ mixes, sign in for favorites & feed, or paste mixcloud.com URL'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {externalAuth?.mixcloud.connected ? (
                  <button
                    type="button"
                    disabled={signingOutExternal === 'mixcloud'}
                    onClick={() => void handleExternalSignOut('mixcloud')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{signingOutExternal === 'mixcloud' ? 'Signing out…' : 'Sign Out'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={signingInExternal === 'mixcloud'}
                    onClick={() => void handleExternalSignIn('mixcloud')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#5000FF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#611aff] disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {signingInExternal === 'mixcloud' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <LogIn className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {signingInExternal === 'mixcloud' ? 'Signing in…' : 'Sign In'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Mixcloud Account / Discover Tabs when signed in */}
            {externalAuth?.mixcloud.connected && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-white/10">
                {(
                  [
                    { id: 'discover', label: 'Discover' },
                    { id: 'favorites', label: 'My Favorites' },
                    { id: 'feed', label: 'My Feed' },
                    { id: 'listen-later', label: 'Listen Later' },
                    { id: 'cloudcasts', label: 'My Mixes' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => void handleMixcloudTabChange(t.id)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      mixcloudTab === t.id
                        ? 'bg-[#27C5FF] text-[#050816]'
                        : 'bg-white/[0.06] text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={(e) => void handleMixcloudSubmit(e)} className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                <input
                  type="text"
                  value={mixcloudQuery}
                  onChange={(e) => setMixcloudQuery(e.target.value)}
                  aria-label="Search Mixcloud shows or paste Mixcloud URL"
                  placeholder="Search DJ mixes or paste mixcloud.com URL…"
                  className="w-full rounded-xl bg-black/40 border border-white/15 pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder-[#9CA3AF] focus:border-[#7C5CFF] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={mixcloudLoading || !mixcloudQuery.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#5000FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#611aff] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {mixcloudLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                <span>Search</span>
              </button>
            </form>

            {/* Curated Genre Pills */}
            {mixcloudTab === 'discover' && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {mixcloudGenres.map((genre) => {
                  const isSelected = activeMixcloudGenre === genre.slug && !mixcloudQuery.trim();
                  return (
                    <button
                      key={genre.slug}
                      type="button"
                      onClick={() => void handleMixcloudGenreSelect(genre)}
                      className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors border whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'bg-white text-[#070709] border-white'
                          : 'bg-white/[0.05] text-[#D1D5DB] border-white/10 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      {genre.label}
                    </button>
                  );
                })}
              </div>
            )}

            {mixcloudError && (
              <div className="flex items-start gap-2 rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-100">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
                <span>{mixcloudError}</span>
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] font-medium text-[#9CA3AF]">
              <span>{mixcloudModeLabel}</span>
              <span>
                {mixcloudShows.length > 0 ? `${mixcloudShows.length} shows` : ''}
              </span>
            </div>

            <div className="divide-y divide-white/[0.08] max-h-[360px] overflow-y-auto pr-1">
              {mixcloudLoading && mixcloudShows.length === 0 ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Loading Mixcloud shows…</span>
                </div>
              ) : mixcloudShows.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#9CA3AF]">
                  No Mixcloud shows matched your search. Try another DJ or genre.
                </div>
              ) : (
                mixcloudShows.map((show) => {
                  const track = mixcloudShowToTrack(show);
                  const isActive = currentTrackId === track.id;
                  return (
                    <div
                      key={show.id}
                      className="group flex items-center justify-between gap-3 py-2.5 first:pt-0.5 last:pb-0.5"
                    >
                      <button
                        type="button"
                        onClick={() => onPlayTrack?.(track)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-xl"
                      >
                        <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-center">
                          {show.coverUrl ? (
                            <img
                              src={show.coverUrl}
                              alt=""
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Disc3 className="h-5 w-5 text-[#7C5CFF]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-xs sm:text-sm font-semibold truncate ${
                              isActive ? 'text-[#27C5FF]' : 'text-white group-hover:text-[#27C5FF]'
                            }`}
                          >
                            {show.name}
                          </p>
                          <p className="text-[11px] text-[#9CA3AF] truncate">
                            {show.artist}
                            {show.durationSeconds > 0 ? ` · ${formatTime(show.durationSeconds)}` : ''}
                            {show.tags[0] ? ` · ${show.tags[0]}` : ''}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onPlayTrack?.(track)}
                          aria-label={`Play Mixcloud show ${show.name}`}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                            isActive
                              ? 'bg-[#27C5FF] text-[#050816]'
                              : 'bg-white/10 text-white hover:bg-white/20'
                          }`}
                        >
                          <Play className="h-3 w-3 fill-current" />
                          <span>{isActive ? 'Playing' : 'Play'}</span>
                        </button>
                        {onToggleFavoriteTrack && (() => {
                          const isFav = isFavoriteTrack?.(track) ?? false;
                          return (
                            <button
                              type="button"
                              onClick={() => onToggleFavoriteTrack(track)}
                              title={isFav ? 'Remove from favourites' : 'Save to favourites'}
                              aria-label={
                                isFav
                                  ? `Remove ${show.name} from favourites`
                                  : `Save ${show.name} to favourites`
                              }
                              aria-pressed={isFav}
                              className={`flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-full border transition-colors ${
                                isFav
                                  ? 'bg-rose-500/20 border-rose-400/40 text-rose-400'
                                  : 'bg-white/[0.06] border-white/10 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                              }`}
                            >
                              <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                            </button>
                          );
                        })()}
                        {onAddToQueue && (
                          <button
                            type="button"
                            onClick={() => onAddToQueue(track)}
                            title="Add to queue"
                            aria-label={`Add ${show.name} to queue`}
                            className="flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-[#D1D5DB] hover:bg-white/15 hover:text-white"
                          >
                            <ListPlus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* SoundCloud Explorer & URL Resolver */}
          {SOUNDCLOUD_SOURCE_ENABLED && (
          <section
            aria-label="SoundCloud URL Resolver and Curated Streams"
            className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/15 shadow-inner"
                  style={{ backgroundColor: 'rgba(255, 85, 0, 0.16)' }}
                >
                  <StreamingBrandLogo brand="soundcloud" size="lg" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-xl font-bold text-white">SoundCloud</h3>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-emerald-400">
                      {externalAuth?.soundcloud.connected ? 'Signed In' : 'Instant · URL & Picks'}
                    </span>
                  </div>
                  <p className="text-xs text-[#9CA3AF] truncate">
                    {externalAuth?.soundcloud.connected && externalAuth.soundcloud.user
                      ? `Signed in as ${externalAuth.soundcloud.user.displayName} (@${externalAuth.soundcloud.user.username})`
                      : isSoundCloudSearchActive
                        ? 'Search SoundCloud catalog or paste any track / set URL'
                        : 'Paste any soundcloud.com link, stream picks, or sign in for likes'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {externalAuth?.soundcloud.connected ? (
                  <button
                    type="button"
                    disabled={signingOutExternal === 'soundcloud'}
                    onClick={() => void handleExternalSignOut('soundcloud')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{signingOutExternal === 'soundcloud' ? 'Signing out…' : 'Sign Out'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={signingInExternal === 'soundcloud'}
                    onClick={() => void handleExternalSignIn('soundcloud')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#FF5500] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#ff6a1f] disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {signingInExternal === 'soundcloud' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <LogIn className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {signingInExternal === 'soundcloud' ? 'Signing in…' : 'Sign In'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* SoundCloud Account / Curated Tabs when signed in */}
            {externalAuth?.soundcloud.connected && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-white/10">
                {(
                  [
                    { id: 'curated', label: 'Curated & URL' },
                    { id: 'likes', label: 'Liked Tracks' },
                    { id: 'playlists', label: 'My Playlists' },
                    { id: 'tracks', label: 'My Tracks' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => void handleSoundCloudTabChange(t.id)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      soundCloudTab === t.id
                        ? 'bg-[#FF5500] text-white'
                        : 'bg-white/[0.06] text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={(e) => void handleSoundCloudSubmit(e)} className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                <input
                  type="text"
                  value={soundCloudInput}
                  onChange={(e) => setSoundCloudInput(e.target.value)}
                  aria-label="Paste SoundCloud track or set URL"
                  placeholder={
                    isSoundCloudSearchActive
                      ? 'Search tracks or paste https://soundcloud.com/...'
                      : 'Paste https://soundcloud.com/artist/track or /sets/...'
                  }
                  className="w-full rounded-xl bg-black/40 border border-white/15 pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder-[#9CA3AF] focus:border-[#FF5500] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={soundCloudResolving || !soundCloudInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF5500] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#ff6a1f] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {soundCloudResolving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" />
                )}
                <span>{isSoundCloudSearchActive && !/^https?:\/\//i.test(soundCloudInput.trim()) ? 'Search' : 'Load URL'}</span>
              </button>
            </form>

            {soundCloudError && (
              <div className="flex items-start gap-2 rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-100">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
                <span>{soundCloudError}</span>
              </div>
            )}

            <div className="divide-y divide-white/[0.08] max-h-[360px] overflow-y-auto pr-1">
              {soundCloudLoading && soundCloudItems.length === 0 ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Loading SoundCloud picks…</span>
                </div>
              ) : (
                soundCloudItems.map((item) => {
                  const track = soundCloudItemToTrack(item);
                  const isActive = currentTrackId === track.id;
                  return (
                    <div
                      key={item.id}
                      className="group flex items-center justify-between gap-3 py-2.5 first:pt-0.5 last:pb-0.5"
                    >
                      <button
                        type="button"
                        onClick={() => onPlayTrack?.(track)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-xl"
                      >
                        <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-center">
                          {item.coverUrl ? (
                            <img
                              src={item.coverUrl}
                              alt=""
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <StreamingBrandLogo brand="soundcloud" size="md" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-xs sm:text-sm font-semibold truncate ${
                              isActive ? 'text-[#FF8800]' : 'text-white group-hover:text-[#FF8800]'
                            }`}
                          >
                            {item.title}
                          </p>
                          <p className="text-[11px] text-[#9CA3AF] truncate">
                            {item.artist} · {item.genre}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onPlayTrack?.(track)}
                          aria-label={`Play SoundCloud ${item.title}`}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                            isActive
                              ? 'bg-[#FF5500] text-white'
                              : 'bg-white/10 text-white hover:bg-white/20'
                          }`}
                        >
                          <Play className="h-3 w-3 fill-current" />
                          <span>{isActive ? 'Playing' : 'Play'}</span>
                        </button>
                        {onToggleFavoriteTrack && (() => {
                          const isFav = isFavoriteTrack?.(track) ?? false;
                          return (
                            <button
                              type="button"
                              onClick={() => onToggleFavoriteTrack(track)}
                              title={isFav ? 'Remove from favourites' : 'Save to favourites'}
                              aria-label={
                                isFav
                                  ? `Remove ${item.title} from favourites`
                                  : `Save ${item.title} to favourites`
                              }
                              aria-pressed={isFav}
                              className={`flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-full border transition-colors ${
                                isFav
                                  ? 'bg-rose-500/20 border-rose-400/40 text-rose-400'
                                  : 'bg-white/[0.06] border-white/10 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                              }`}
                            >
                              <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                            </button>
                          );
                        })()}
                        {onAddToQueue && (
                          <button
                            type="button"
                            onClick={() => onAddToQueue(track)}
                            title="Add to queue"
                            aria-label={`Add ${item.title} to queue`}
                            className="flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-[#D1D5DB] hover:bg-white/15 hover:text-white"
                          >
                            <ListPlus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
          )}
        </div>

        {/* YouTube Music & Official Music Videos Explorer */}
        <section
          aria-label="YouTube Music and Official Music Videos"
          className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/15 shadow-inner"
                style={{ backgroundColor: 'rgba(255, 0, 51, 0.16)' }}
              >
                <StreamingBrandLogo brand="youtube-music" size="lg" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-xl font-bold text-white">
                    YouTube Music &amp; Videos
                  </h3>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-emerald-400">
                    {youtubeApiKeyConfigured
                      ? 'YouTube API v3 Active'
                      : 'Instant · URL, Sessions & MV Previews'}
                  </span>
                </div>
                <p className="text-xs text-[#9CA3AF]">
                  Paste any music.youtube.com, youtube.com, or playlist link for visible ToS-compliant playback, stream Live Sessions, or search Official Music Videos
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {(
                [
                  { id: 'curated', label: 'Live Sessions' },
                  { id: 'music', label: 'YouTube Music' },
                  { id: 'video', label: 'Music Videos' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setYoutubeTab(tab.id);
                    if (tab.id === 'curated') {
                      void handleYoutubeFeedSelect(activeYoutubeFeed);
                    }
                  }}
                  className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    youtubeTab === tab.id
                      ? 'bg-[#FF0033] text-white'
                      : 'bg-white/[0.06] text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={(e) => void handleYoutubeSubmit(e)} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Link2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                type="text"
                value={youtubeInput}
                onChange={(e) => setYoutubeInput(e.target.value)}
                aria-label="Paste YouTube Music URL or search music videos"
                placeholder={
                  youtubeApiKeyConfigured
                    ? 'Search songs / official music videos, or paste music.youtube.com / playlist URL…'
                    : 'Paste https://music.youtube.com/watch?v=..., playlist URL, or search Music Video previews…'
                }
                className="w-full rounded-xl bg-black/40 border border-white/15 pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder-[#9CA3AF] focus:border-[#FF0033] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={youtubeLoading || !youtubeInput.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FF0033] px-4 py-2 text-xs font-semibold text-white hover:bg-[#ff1a47] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {youtubeLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : isLikelyYouTubeUrl(youtubeInput) || /^https?:\/\//i.test(youtubeInput.trim()) ? (
                <Play className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Film className="h-3.5 w-3.5" />
              )}
              <span>
                {isLikelyYouTubeUrl(youtubeInput) || /^https?:\/\//i.test(youtubeInput.trim())
                  ? 'Load URL'
                  : youtubeApiKeyConfigured
                    ? 'Search YouTube'
                    : 'Find Video'}
              </span>
            </button>
          </form>

          {/* Live Sessions Feed Selector */}
          {youtubeTab === 'curated' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {youtubeFeeds.map((feed) => {
                const isSelected = activeYoutubeFeed === feed.id && !youtubeInput.trim();
                return (
                  <button
                    key={feed.id}
                    type="button"
                    onClick={() => void handleYoutubeFeedSelect(feed.id)}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors border whitespace-nowrap ${
                      isSelected
                        ? 'bg-white text-[#070709] border-white'
                        : 'bg-white/[0.05] text-[#D1D5DB] border-white/10 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {feed.label}
                  </button>
                );
              })}
            </div>
          )}

          {!youtubeApiKeyConfigured && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#D1D5DB]">
              <strong className="text-white">Zero-key mode active:</strong> Paste any{' '}
              <code className="font-mono-tabular text-white/90">music.youtube.com</code>,{' '}
              <code className="font-mono-tabular text-white/90">youtube.com</code>, or playlist URL for full playback, browse curated Live Sessions, or search Official Music Video previews right away. Playing tracks also auto-discover official music videos via MusicBrainz &amp; iTunes. Add{' '}
              <code className="font-mono-tabular text-white/90">YOUTUBE_API_KEY</code> on the server to unlock full YouTube Music catalog search.
            </div>
          )}

          {youtubeError && (
            <div className="flex items-start gap-2 rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-100">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
              <span>{youtubeError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-[#9CA3AF]">
            <span>{youtubeModeLabel}</span>
            <div className="flex items-center gap-2">
              {youtubeResolvedPlaylist && youtubeItems.length > 1 && onPlayAlbum && (
                <button
                  type="button"
                  onClick={() => {
                    onPlayAlbum(youtubeItems.map(youtubeItemToTrack), 0);
                    onShowToast?.(`Queued playlist (${youtubeItems.length} tracks)`);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-[#FF0033]/20 border border-[#FF0033]/40 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-[#FF0033]/35 transition-colors"
                >
                  <Play className="h-3 w-3 fill-current" />
                  <span>Play All ({youtubeItems.length})</span>
                </button>
              )}
              <span>
                {musicVideoPreviews.length > 0
                  ? `${musicVideoPreviews.length} music videos`
                  : youtubeItems.length > 0
                    ? `${youtubeItems.length} videos`
                    : ''}
              </span>
            </div>
          </div>

          <div className="divide-y divide-white/[0.08] max-h-[380px] overflow-y-auto pr-1">
            {youtubeLoading && youtubeItems.length === 0 && musicVideoPreviews.length === 0 ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading YouTube Music &amp; Videos…</span>
              </div>
            ) : musicVideoPreviews.length > 0 ? (
              musicVideoPreviews.map((mv, idx) => (
                <div
                  key={`${mv.videoUrl || mv.title}-${idx}`}
                  className="group flex items-center justify-between gap-3 py-2.5 first:pt-0.5 last:pb-0.5"
                >
                  <button
                    type="button"
                    onClick={() => handlePlayMusicVideoPreview(mv)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-xl"
                  >
                    <div className="relative h-11 w-16 shrink-0 overflow-hidden rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-center">
                      {mv.coverUrl ? (
                        <img
                          src={mv.coverUrl}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Film className="h-4 w-4 text-[#FF4E45]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold text-white group-hover:text-[#FF4E45] truncate">
                        {mv.title}
                      </p>
                      <p className="text-[11px] text-[#9CA3AF] truncate">
                        {mv.artist} · {mv.sourceLabel}
                        {mv.durationSeconds ? ` · ${formatTime(mv.durationSeconds)}` : ''}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePlayMusicVideoPreview(mv)}
                      className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#FF0033] transition-colors whitespace-nowrap"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      <span>Watch Preview</span>
                    </button>
                    {mv.externalUrl && (
                      <a
                        href={mv.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${mv.title} externally`}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-[#D1D5DB] hover:bg-white/15 hover:text-white"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              ))
            ) : youtubeItems.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#9CA3AF]">
                Paste any music.youtube.com song, official music video, or playlist URL above to start streaming.
              </div>
            ) : (
              youtubeItems.map((item) => {
                const track = youtubeItemToTrack(item);
                const isActive = currentTrackId === track.id;
                return (
                  <div
                    key={item.id}
                    className="group flex items-center justify-between gap-3 py-2.5 first:pt-0.5 last:pb-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack?.(track)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-xl"
                    >
                      <div className="relative h-11 w-16 shrink-0 overflow-hidden rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-center">
                        {item.coverUrl ? (
                          <img
                            src={item.coverUrl}
                            alt=""
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <StreamingBrandLogo brand="youtube-music" size="md" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-xs sm:text-sm font-semibold truncate ${
                            isActive ? 'text-[#FF4E45]' : 'text-white group-hover:text-[#FF4E45]'
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="text-[11px] text-[#9CA3AF] truncate">
                          {item.artist}
                          {item.durationSeconds > 0 ? ` · ${formatTime(item.durationSeconds)}` : ''}
                          {item.isMusicVideo ? ' · Video' : ''}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPlayTrack?.(track)}
                        aria-label={`Play YouTube ${item.title}`}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          isActive
                            ? 'bg-[#FF0033] text-white'
                            : 'bg-white/10 text-white hover:bg-white/20'
                        }`}
                      >
                        <Play className="h-3 w-3 fill-current" />
                        <span>{isActive ? 'Playing' : 'Play'}</span>
                      </button>
                      {onToggleFavoriteTrack && (() => {
                        const isFav = isFavoriteTrack?.(track) ?? false;
                        return (
                          <button
                            type="button"
                            onClick={() => onToggleFavoriteTrack(track)}
                            title={isFav ? 'Remove from favourites' : 'Save to favourites'}
                            aria-label={
                              isFav
                                ? `Remove ${item.title} from favourites`
                                : `Save ${item.title} to favourites`
                            }
                            aria-pressed={isFav}
                            className={`flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-full border transition-colors ${
                              isFav
                                ? 'bg-rose-500/20 border-rose-400/40 text-rose-400'
                                : 'bg-white/[0.06] border-white/10 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                            }`}
                          >
                            <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                          </button>
                        );
                      })()}
                      {onAddToQueue && (
                        <button
                          type="button"
                          onClick={() => onAddToQueue(track)}
                          title="Add to queue"
                          aria-label={`Add ${item.title} to queue`}
                          className="flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-[#D1D5DB] hover:bg-white/15 hover:text-white"
                        >
                          <ListPlus className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Native Spotify Integration Card */}
        <div className="grid grid-cols-1 max-w-2xl gap-4 sm:gap-6 items-start">
          {activeProviders.map((provider) => {
            return (
              <section
                key={provider.id}
                className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col gap-4 sm:gap-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/15 shadow-inner"
                      style={{ backgroundColor: `${provider.accentColor}22` }}
                    >
                      <StreamingBrandLogo brand={provider.id} size="lg" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-xl font-bold text-white">
                          {provider.name}
                        </h3>
                        <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-emerald-400">
                          Native SDK
                        </span>
                      </div>
                      <p className="text-xs text-[#9CA3AF]">
                        {provider.sdkLabel}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {provider.id === 'spotify' && (
                      <button
                        type="button"
                        onClick={onBrowseSpotifyLibrary}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#1DB954] px-3.5 py-1.5 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] transition-colors whitespace-nowrap"
                      >
                        <Library className="h-3.5 w-3.5" />
                        <span>{spotifyUser ? 'Browse Library' : isSpotifyRestoring ? 'Restoring...' : 'Sign In'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openModal(provider)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                      <span>
                        {provider.status === 'disconnected' ? 'Connect' : 'Configure'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs border-y border-white/10 py-2.5">
                  <span className="text-[#9CA3AF]">Session Mode</span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-white">
                    {provider.id === 'spotify' ? (
                      spotifyUser ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#1DB954]" />
                          <span>
                            {spotifyUser.displayName} (
                            {spotifyUser.product === 'premium' || spotifySdkStatus.sdkReady
                              ? 'Premium'
                              : spotifyUser.product === 'free' ||
                                  /premium account required/i.test(spotifySdkStatus.sdkError || '')
                                ? 'Free'
                                : 'Spotify Connect'}
                            ){spotifySdkStatus.sdkReady ? ' · Web SDK Ready' : ''}
                          </span>
                        </>
                      ) : isSpotifyRestoring ? (
                        <span className="text-[#9CA3AF]">Restoring saved session…</span>
                      ) : (
                        <span>Not Signed In</span>
                      )
                    ) : (
                      <>
                        {provider.status !== 'disconnected' && (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        )}
                        {provider.accountLabel}
                      </>
                    )}
                  </span>
                </div>

                {/* Per-Provider Streaming Quality Selector */}
                {provider.availableQualities.length > 1 && (
                  <div className="space-y-2">
                    <span className="text-xs font-medium text-[#9CA3AF]">
                      Streaming Quality
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {provider.availableQualities.map((q) => {
                        const active = provider.selectedQuality === q.id;
                        return (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => onChangeProviderQuality?.(provider.id, q.id)}
                            className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors border ${
                              active
                                ? 'bg-white text-[#070709] border-white'
                                : 'bg-white/[0.05] text-[#9CA3AF] border-white/10 hover:text-white'
                            }`}
                          >
                            {q.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </section>

      {/* Tier 2: External Setup & Companion Bridges */}
      <section aria-label="External Setup and Companion Integrations" className="space-y-4 pt-2 border-t border-white/10">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#9CA3AF]">
              External Setup · Companion Tools
            </p>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-white mt-0.5">
              Network &amp; Companion Bridges
            </h2>
          </div>
          <span className="text-xs text-[#9CA3AF]">
            Optional add-ons for NAS drives, browser tab capture, and third-party services
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 items-start">
          {/* UPnP / DLNA Bridge Card */}
          <div className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/[0.07] border border-white/15 text-white">
                  <Server className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#9CA3AF]">
                    Local Companion Bridge
                  </p>
                  <h3 className="font-display text-lg font-bold text-white">
                    UPnP / DLNA Media Servers
                  </h3>
                </div>
              </div>
              {onOpenUpnpSetup && (
                <button
                  type="button"
                  onClick={onOpenUpnpSetup}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Configure</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Connect a local Node.js UPnP bridge to browse Synology, MinimServer, Plex DLNA, or local network drives over WebSockets.
            </p>
          </div>

          {/* Chrome Audio Bridge Extension Card */}
          <div className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/[0.07] border border-white/15 text-white">
                  <Puzzle className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#9CA3AF]">
                    Companion Chrome Extension
                  </p>
                  <h3 className="font-display text-lg font-bold text-white">
                    Verlune Audio Bridge
                  </h3>
                </div>
              </div>
              {onOpenBridgeInstall && (
                <button
                  type="button"
                  onClick={onOpenBridgeInstall}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{bridgeStatus.extensionInstalled ? 'Manage' : 'Install'}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              {bridgeStatus.captureActive
                ? 'Active — currently capturing live browser tab audio into Verlune’s DSP and visualizers.'
                : bridgeStatus.extensionInstalled
                  ? 'Installed — press Alt+Shift+V on any music tab to route live audio into Verlune.'
                  : 'Optional Chrome extension for visualizing and routing audio from external web players into Verlune.'}
            </p>
          </div>

          {/* Other Streaming Services Guided Setup Card (Owner-Only) */}
          {showOtherStreamingServices && (
            <section
              aria-label="Other Streaming Services Setup"
              className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col gap-4 sm:gap-5 md:col-span-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-xl font-bold text-white">
                      Other Streaming Services
                    </h3>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#9CA3AF]">
                      External Setup · Owner Only
                    </span>
                  </div>
                  <p className="text-xs text-[#9CA3AF]">
                    TIDAL · Apple Music · Qobuz · Deezer · Amazon Music
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => openOtherServiceSetup('tidal')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Set Up Service</span>
                </button>
              </div>

              <div className="flex items-center justify-between text-xs border-y border-white/10 py-2.5">
                <span className="text-[#9CA3AF]">Configured Bridges</span>
                <span className="font-mono-tabular font-medium text-white">
                  {configuredCount > 0
                    ? `${configuredCount} of ${OTHER_STREAMING_SERVICES.length} configured`
                    : bridgeStatus.extensionInstalled
                      ? 'Audio Bridge Extension Ready'
                      : 'Choose a service below'}
                </span>
              </div>

              <div className="divide-y divide-white/10 -my-2">
                {OTHER_STREAMING_SERVICES.map((service) => {
                  const saved = savedSetups[service.id];
                  const savedMethod = saved
                    ? service.methods.find((m) => m.id === saved.method)
                    : null;

                  return (
                    <button
                      key={service.id}
                      type="button"
                      onClick={() => openOtherServiceSetup(service.id)}
                      className="group w-full flex items-center justify-between gap-3 py-3 text-left transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-xl"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10"
                          style={{ backgroundColor: `${service.accentColor}1a` }}
                        >
                          <StreamingBrandLogo brand={service.brand} size="md" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {service.name}
                          </p>
                          <p className="text-xs text-[#9CA3AF] truncate">
                            {savedMethod
                              ? savedMethod.label
                              : `${service.maxQuality} · ${service.apiAccessLabel}`}
                          </p>
                        </div>
                      </div>

                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#D1D5DB] group-hover:text-white whitespace-nowrap shrink-0">
                        {saved ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            <span>Configured</span>
                          </>
                        ) : (
                          <>
                            <span>Set Up</span>
                            <ChevronRight className="h-3.5 w-3.5 text-[#9CA3AF] group-hover:translate-x-0.5 transition-transform" />
                          </>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </section>
        </>
      )}

      {/* Streaming SDK Connection Dialogue Pop-Out (Spotify) — Portaled above BottomControlDock */}
      {modalProvider &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="streaming-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setModalProvider(null);
            }}
            className="fixed inset-0 z-[100] overflow-y-auto overscroll-contain touch-pan-y bg-[#070709]/92 backdrop-blur-2xl"
          >
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setModalProvider(null);
              }}
              className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-start sm:justify-center px-5 sm:px-8 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]"
            >
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15"
                      style={{ backgroundColor: `${modalProvider.accentColor}22` }}
                    >
                      <StreamingBrandLogo brand={modalProvider.id} size="md" />
                    </div>
                    <div>
                      <h2
                        id="streaming-modal-title"
                        className="font-display text-xl font-bold text-white"
                      >
                        {modalProvider.name} Integration
                      </h2>
                      <p className="mt-0.5 text-xs text-[#9CA3AF]">
                        {modalProvider.sdkLabel}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalProvider(null)}
                    aria-label="Close modal"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {modalProvider.id === 'spotify' ? (
                  <div className="space-y-4">
                    {spotifyUser ? (
                      <div className="border-y border-[#1DB954]/30 py-4 space-y-2">
                        <p className="text-sm font-semibold text-white">
                          Signed in as {spotifyUser.displayName}
                        </p>
                        <p className="text-xs text-[#9CA3AF]">
                          Account tier:{' '}
                          {spotifyUser.product === 'premium' || spotifySdkStatus.sdkReady
                            ? 'Premium'
                            : spotifyUser.product === 'free' ||
                                /premium account required/i.test(spotifySdkStatus.sdkError || '')
                              ? 'Free (Premium required for playback)'
                              : 'Signed in · Spotify Connect'}{' '}
                          ·{' '}
                          {spotifySdkStatus.sdkReady
                            ? 'Web Playback SDK active in browser'
                            : spotifySdkStatus.sdkError
                              ? spotifySdkStatus.sdkError
                              : 'Spotify Connect ready'}
                        </p>
                      </div>
                    ) : (
                      <>
                        {!spotifyConfig?.hasEnvClientId && (
                          <div className="space-y-1.5">
                            <label className="block text-xs font-medium text-[#9CA3AF]">
                              Spotify Client ID
                            </label>
                            <input
                              type="text"
                              value={clientIdDraft}
                              onChange={(e) => setClientIdDraft(e.target.value)}
                              placeholder="Paste your 32-character Spotify Client ID"
                              className="w-full rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 font-mono-tabular text-xs sm:text-sm text-white placeholder-[#9CA3AF] focus:border-[#1DB954]/60 focus:outline-none"
                            />
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <span className="block text-xs font-medium text-[#9CA3AF]">
                            Redirect URI for Spotify Developer Dashboard
                          </span>
                          <div className="flex items-center gap-2">
                            <code className="flex-1 truncate rounded-xl bg-black/45 border border-white/15 px-3 py-2 font-mono-tabular text-[11px] text-emerald-300">
                              {redirectUri}
                            </code>
                            <button
                              type="button"
                              onClick={() => void handleCopyRedirectUri()}
                              className="inline-flex items-center gap-1 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-xs text-white hover:bg-white/20 shrink-0"
                            >
                              {copiedUri ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                              <span>{copiedUri ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        </div>
                      </>
                    )}

                    {spotifyAuthError && (
                      <div className="flex items-start gap-2 rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2.5 text-xs text-rose-100">
                        <AlertCircle className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
                        <span>{spotifyAuthError}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/10">
                      {spotifyUser ? (
                        <>
                          {onSpotifyLogout && (
                            <button
                              type="button"
                              onClick={() => {
                                void onSpotifyLogout();
                                setModalProvider(null);
                              }}
                              className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20"
                            >
                              <LogOut className="h-3.5 w-3.5" />
                              <span>Sign out</span>
                            </button>
                          )}
                          {onBrowseSpotifyLibrary ? (
                            <button
                              type="button"
                              onClick={() => {
                                setModalProvider(null);
                                onBrowseSpotifyLibrary();
                              }}
                              className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-full bg-[#1DB954] px-5 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760]"
                            >
                              <Library className="h-3.5 w-3.5" />
                              <span>Browse Spotify Library</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setModalProvider(null)}
                              className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90"
                            >
                              <span>Done</span>
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setModalProvider(null)}
                            className="rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isSpotifyLoggingIn || !onSpotifyLogin}
                            onClick={() => {
                              if (!onSpotifyLogin) return;
                              preloadSpotifySdk();
                              const trimmed = clientIdDraft.trim() || undefined;
                              onUpdateProvider?.('spotify', {
                                clientId: trimmed,
                              });
                              void onSpotifyLogin(trimmed).then((ok) => {
                                if (ok !== false) {
                                  setModalProvider(null);
                                }
                              });
                            }}
                            className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-full bg-[#1DB954] px-5 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] disabled:opacity-60"
                          >
                            <LogIn className="h-3.5 w-3.5" />
                            <span>
                              {isSpotifyLoggingIn ? 'Signing in...' : 'Sign in with Spotify'}
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Mixcloud & SoundCloud OAuth Setup Dialog (shown when server OAuth client credentials are not yet configured) */}
      {externalSetupModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="external-oauth-setup-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setExternalSetupModal(null);
            }}
            className="fixed inset-0 z-[100] overflow-y-auto overscroll-contain touch-pan-y bg-[#070709]/92 backdrop-blur-2xl"
          >
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setExternalSetupModal(null);
              }}
              className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-start sm:justify-center px-5 sm:px-8 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]"
            >
              <div className="space-y-5">
                {(() => {
                  const isMixcloud = externalSetupModal === 'mixcloud';
                  const title = isMixcloud ? 'Mixcloud' : 'SoundCloud';
                  const info = externalAuth?.[externalSetupModal];
                  const callbackUri =
                    info?.redirectUri ||
                    `${window.location.origin}/api/sources/auth/${externalSetupModal}/callback`;
                  const portalUrl =
                    info?.developerPortalUrl ||
                    (isMixcloud
                      ? 'https://www.mixcloud.com/developers/'
                      : 'https://soundcloud.com/you/apps');
                  const idEnv = isMixcloud ? 'MIXCLOUD_CLIENT_ID' : 'SOUNDCLOUD_CLIENT_ID';
                  const secretEnv = isMixcloud
                    ? 'MIXCLOUD_CLIENT_SECRET'
                    : 'SOUNDCLOUD_CLIENT_SECRET';

                  return (
                    <>
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <div
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15"
                            style={{
                              backgroundColor: isMixcloud
                                ? 'rgba(80, 0, 255, 0.22)'
                                : 'rgba(255, 85, 0, 0.2)',
                            }}
                          >
                            <StreamingBrandLogo brand={externalSetupModal} size="md" />
                          </div>
                          <div>
                            <h2
                              id="external-oauth-setup-title"
                              className="font-display text-xl font-bold text-white"
                            >
                              {title} Account Sign-In
                            </h2>
                            <p className="mt-0.5 text-xs text-[#9CA3AF]">
                              {isMixcloud
                                ? 'Unlock My Feed, Favorites, Listen Later & Uploads'
                                : 'Unlock Liked Tracks, Playlists, Uploads & Catalog Search'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setExternalSetupModal(null)}
                          aria-label="Close modal"
                          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 space-y-3 text-xs text-[#D1D5DB] leading-relaxed">
                        <p>
                          To enable 1-click OAuth sign-in with your personal {title} account, add your
                          developer app callback URL below and configure{' '}
                          <code className="font-mono-tabular text-white">{idEnv}</code> and{' '}
                          <code className="font-mono-tabular text-white">{secretEnv}</code> in{' '}
                          <strong className="text-white">Settings &gt; Secrets</strong>.
                        </p>
                        <p className="text-[#9CA3AF]">
                          Public streaming, genre discovery, search (Mixcloud), and pasting direct URLs remain active immediately without signing in.
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-[#9CA3AF]">
                          OAuth Redirect URI for {title} Developer App
                        </span>
                        <div className="flex items-center gap-2">
                          <code className="flex-1 truncate rounded-xl bg-black/45 border border-white/15 px-3 py-2 font-mono-tabular text-[11px] text-emerald-300">
                            {callbackUri}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyExternalUri(callbackUri)}
                            className="inline-flex items-center gap-1 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-xs text-white hover:bg-white/20 shrink-0"
                          >
                            {copiedExternalUri ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{copiedExternalUri ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/10">
                        <button
                          type="button"
                          onClick={() => setExternalSetupModal(null)}
                          className="rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20"
                        >
                          Close
                        </button>
                        <a
                          href={portalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90"
                        >
                          <span>Open {title} Developers</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Guided Multi-Service Setup Dialogue Pop-Out (TIDAL, Apple Music, Qobuz, Deezer, Amazon Music)
          Portaled to document.body above BottomControlDock; full-window scrollable with no nested card box */}
      {showOtherStreamingServices &&
        activeSetupSpec &&
        activeMethodSpec &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="other-streaming-setup-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSetupServiceId(null);
            }}
            className="fixed inset-0 z-[100] overflow-y-auto overscroll-contain touch-pan-y bg-[#070709]/92 backdrop-blur-2xl"
          >
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setSetupServiceId(null);
              }}
              className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-start sm:justify-center px-5 sm:px-8 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]"
            >
              <div className="space-y-5">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/15"
                  style={{ backgroundColor: `${activeSetupSpec.accentColor}22` }}
                >
                  <StreamingBrandLogo brand={activeSetupSpec.brand} size="md" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="other-streaming-setup-title"
                    className="font-display text-xl font-bold text-white truncate"
                  >
                    Set Up {activeSetupSpec.name}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#9CA3AF] truncate">
                    {activeSetupSpec.maxQuality} · {activeSetupSpec.apiAccessLabel}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSetupServiceId(null)}
                aria-label="Close setup modal"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Interactive Service Switcher Tabs */}
            <div
              role="tablist"
              aria-label="Select streaming service"
              className="flex items-center gap-1.5 overflow-x-auto pb-1"
            >
              {OTHER_STREAMING_SERVICES.map((service) => {
                const isSelected = service.id === activeSetupSpec.id;
                const isConfigured = Boolean(savedSetups[service.id]);
                return (
                  <button
                    key={service.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => handleSelectSetupServiceTab(service.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                      isSelected
                        ? 'bg-white text-[#070709] border-white'
                        : 'bg-white/[0.05] text-[#D1D5DB] border-white/10 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span>{service.name}</span>
                    {isConfigured && (
                      <Check
                        className={`h-3 w-3 ${isSelected ? 'text-[#04140A]' : 'text-emerald-400'}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Researched Platform Reality Note */}
            <p className="text-xs sm:text-sm leading-relaxed text-[#D1D5DB]">
              {activeSetupSpec.apiSummary}
            </p>

            {/* Playback Method Selector */}
            <div className="space-y-2.5">
              <span className="block text-xs font-medium text-[#9CA3AF]">
                Choose Connection Method
              </span>
              <div className="flex flex-wrap gap-2">
                {activeSetupSpec.methods.map((method) => {
                  const active = method.id === activeMethodSpec.id;
                  return (
                    <button
                      key={method.id}
                      type="button"
                      onClick={() => setSelectedMethodId(method.id)}
                      className={`rounded-xl px-3.5 py-2 text-left text-xs font-medium transition-colors border whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                        active
                          ? 'bg-white text-[#070709] border-white'
                          : 'bg-white/[0.05] text-[#D1D5DB] border-white/10 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {method.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Method Details & Steps */}
            <div className="border-y border-white/10 py-4 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">
                  {activeMethodSpec.label}
                </h3>
                <span className="font-mono-tabular text-xs text-[#9CA3AF]">
                  {activeMethodSpec.fidelityNote}
                </span>
              </div>
              <p className="text-xs text-[#9CA3AF]">
                {activeMethodSpec.summary}
              </p>

              {/* Live Bridge Detection Row when Audio Bridge is selected */}
              {activeMethodSpec.id === 'audio-bridge' && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs py-2 border-y border-white/10">
                  <span className="text-[#9CA3AF]">Verlune Audio Bridge Status</span>
                  <span className="font-medium text-white">
                    {bridgeStatus.captureActive
                      ? 'Active · Receiving live tab audio'
                      : bridgeStatus.extensionInstalled
                        ? 'Extension Installed · Ready for Alt+Shift+V'
                        : 'Extension not detected yet'}
                  </span>
                </div>
              )}

              {/* Copyable Callback URI & Server Env Checklist for Official Web SDKs */}
              {activeMethodSpec.id === 'web-sdk' && activeSetupSpec.redirectPath && (
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#9CA3AF]">
                    OAuth Redirect URI
                  </span>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded-xl bg-black/45 border border-white/15 px-3 py-2 font-mono-tabular text-[11px] text-emerald-300">
                      {`${window.location.origin}${activeSetupSpec.redirectPath}`}
                    </code>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyCustomUri(
                          `${window.location.origin}${activeSetupSpec.redirectPath}`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-xs text-white hover:bg-white/20 shrink-0 whitespace-nowrap"
                    >
                      {copiedOtherUri ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedOtherUri ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              )}

              {activeMethodSpec.id === 'web-sdk' && activeSetupSpec.envVars && (
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#9CA3AF]">
                    Required Server Environment Variables (.env)
                  </span>
                  <div className="rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 font-mono-tabular text-[11px] text-[#E5E7EB] space-y-1">
                    {activeSetupSpec.envVars.map((envName) => (
                      <div key={envName}>{envName}=</div>
                    ))}
                  </div>
                </div>
              )}

              {/* Numbered Editorial Setup Checklist */}
              <ol className="space-y-2 text-xs text-[#E5E7EB]">
                {activeMethodSpec.steps.map((step, index) => (
                  <li key={step} className="flex items-start gap-2.5">
                    <span className="font-mono-tabular text-[#9CA3AF] shrink-0">
                      0{index + 1}.
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>

              {/* Direct Working Action Row */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {activeMethodSpec.actionKind === 'upnp' && onOpenUpnpSetup && (
                  <button
                    type="button"
                    onClick={() => {
                      setSetupServiceId(null);
                      onOpenUpnpSetup();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                  >
                    <span>{activeMethodSpec.actionLabel}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                )}

                {activeMethodSpec.actionKind === 'install' && onOpenBridgeInstall && (
                  <button
                    type="button"
                    onClick={() => {
                      setSetupServiceId(null);
                      onOpenBridgeInstall();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                  >
                    <span>{activeMethodSpec.actionLabel}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                )}

                {activeMethodSpec.actionKind === 'settings' && onOpenOutputSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      setSetupServiceId(null);
                      onOpenOutputSettings();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                  >
                    <span>{activeMethodSpec.actionLabel}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                )}

                {activeMethodSpec.actionKind === 'developer-portal' &&
                  activeSetupSpec.developerPortalUrl && (
                    <a
                      href={activeSetupSpec.developerPortalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                    >
                      <span>{activeMethodSpec.actionLabel}</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}

                <a
                  href={activeSetupSpec.webPlayerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/15 px-4 py-2 text-xs font-medium text-[#E5E7EB] hover:bg-white/15 hover:text-white transition-colors whitespace-nowrap"
                >
                  <span>Open {activeSetupSpec.name} Web Player</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            {/* Footer Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSetupServiceId(null)}
                  className="rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 whitespace-nowrap"
                >
                  Close
                </button>
                {savedSetups[activeSetupSpec.id] && (
                  <button
                    type="button"
                    onClick={() => {
                      const updated = clearServiceSetup(activeSetupSpec.id);
                      setSavedSetups(updated);
                      onShowToast?.(`Cleared ${activeSetupSpec.name} setup preference`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.05] border border-white/10 px-3.5 py-2 text-xs font-medium text-[#9CA3AF] hover:text-white hover:bg-white/10 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  const updated = saveServiceSetup(activeSetupSpec.id, activeMethodSpec.id);
                  setSavedSetups(updated);
                  onShowToast?.(
                    `Saved ${activeSetupSpec.name} setup (${activeMethodSpec.label})`
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Save Setup Preference</span>
              </button>
            </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
});
