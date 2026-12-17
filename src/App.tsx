import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { detectDeviceFormFactor } from './utils/deviceFormFactor';
import {
  resolveInitialNavigationFromLocation,
  resolveNavigationChrome,
  resolveNavigationTarget,
  type ActiveSectionId,
  type AnyNavTab,
  type LibraryLocationFilter,
  type LibrarySectionTab,
  type SettingsSectionId,
  type SpokenWordSectionTab,
} from './navigation/sections';
import cobaltHorizonCover from './assets/images/album_cobalt_horizon_1795936405558.webp';
import { PlaybackManager } from './audio/PlaybackManager';
import { preloadSpotifySdk, type SpotifyAdapterStatus } from './audio/SpotifyAdapter';
import type { UPnPBridgeMode, UPnPSocketStatus } from './audio/UPnPBridgeAdapter';
import {
  connectionStatusStore,
  type ConnectionActionKind,
  type ManagedSourceBucket,
} from './services/connectionStatusStore';
import {
  loadStoredBridgeUrl,
  mergeSyncedUserBridgeCredentials,
  resolveAndAttachBridgeConnection,
  rotateUserBridgeToken,
  setManualBridgeToken,
  stripBridgeTokenFromUrl,
  urlContainsEmbeddedToken,
  type UserBridgeCredential,
} from './services/upnpBridgeCredentials';
import { AmbientMeshBackground } from './components/AmbientMeshBackground';
import { BottomControlDock } from './components/BottomControlDock';
import { getInitialVisualizerMode, type VisualizerMode } from './components/FrequencyVisualizer';
import { GlobalDropOverlay } from './components/GlobalDropOverlay';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { LiquidGlassFilter } from './components/LiquidGlassFilter';
import { MobileBottomDock, MobileTopBar } from './components/MobileBottomDock';
import { MobileHomeView } from './components/MobileHomeView';
import { MobilePortraitLock } from './components/MobilePortraitLock';
import { NowPlayingStage } from './components/NowPlayingStage';
import { MobileNowPlayingView } from './components/MobileNowPlayingView';
import { SidebarNav } from './components/SidebarNav';
import { LandingHomePage } from './components/LandingHomePage';
import { SpokenWordControlBar } from './components/SpokenWordControlBar';
import {
  HOMEPAGE_ROOT_PATH,
  isHomepageLocation,
  PLAYER_ROOT_PATH,
  resolveHomepageTarget,
  resolvePlayerEntryTarget,
} from './navigation/homepageRoute';

const CarModeView = lazyWithRetry(() =>
  import('./components/CarModeView').then((m) => ({
    default: m.CarModeView,
  }))
);
const CommandPaletteModal = lazyWithRetry(() =>
  import('./components/CommandPaletteModal').then((m) => ({
    default: m.CommandPaletteModal,
  }))
);
const DiagnosticsModal = lazyWithRetry(() =>
  import('./components/DiagnosticsModal').then((m) => ({
    default: m.DiagnosticsModal,
  }))
);
const FeedbackModal = lazyWithRetry(() =>
  import('./components/FeedbackModal').then((m) => ({
    default: m.FeedbackModal,
  }))
);
const KioskStageModal = lazyWithRetry(() =>
  import('./components/KioskStageModal').then((m) => ({
    default: m.KioskStageModal,
  }))
);
const LaunchWalkthroughModal = lazyWithRetry(() =>
  import('./components/LaunchWalkthroughModal').then((m) => ({
    default: m.LaunchWalkthroughModal,
  }))
);
const LibraryView = lazyWithRetry(() =>
  import('./components/LibraryView').then((m) => ({ default: m.LibraryView }))
);
const LiveRadioView = lazyWithRetry(() =>
  import('./components/LiveRadioView').then((m) => ({ default: m.LiveRadioView }))
);
const QueueDrawer = lazyWithRetry(() =>
  import('./components/QueueDrawer').then((m) => ({ default: m.QueueDrawer }))
);
const SettingsView = lazyWithRetry(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const SpokenWordHubView = lazyWithRetry(() =>
  import('./components/SpokenWordHubView').then((m) => ({
    default: m.SpokenWordHubView,
  }))
);
const UPnPNetworkView = lazyWithRetry(() =>
  import('./components/UPnPNetworkView').then((m) => ({
    default: m.UPnPNetworkView,
  }))
);

type LooseComponent = ComponentType<Record<string, unknown>>;
type OptionalModuleLoader = () => Promise<Record<string, unknown>>;

const optionalSiblingModules = import.meta.glob<Record<string, unknown>>([
  './components/SearchView.tsx',
  './components/ShowsAndMixesView.tsx',
  './components/home/HomeView.tsx',
  './components/SourceLine.tsx',
]) as Record<string, OptionalModuleLoader>;

function createOptionalLazyView(
  modulePath: string,
  exportName: string
): ComponentType<Record<string, unknown>> | null {
  const loader = optionalSiblingModules[modulePath];
  if (!loader) return null;
  return lazy(async () => {
    const mod = await loader();
    const Comp = (mod[exportName] ?? mod.default) as LooseComponent | undefined;
    if (!Comp) {
      throw new Error(`Expected export ${exportName} from ${modulePath}`);
    }
    return { default: Comp };
  });
}

const OptionalSearchView = createOptionalLazyView('./components/SearchView.tsx', 'SearchView');
const OptionalShowsAndMixesView = createOptionalLazyView(
  './components/ShowsAndMixesView.tsx',
  'ShowsAndMixesView'
);
const OptionalHomeView = createOptionalLazyView('./components/home/HomeView.tsx', 'HomeView');
const OptionalSourceLine = createOptionalLazyView('./components/SourceLine.tsx', 'SourceLine');

type LibraryViewContractProps = ComponentProps<typeof LibraryView> & {
  initialTab?: LibrarySectionTab;
  onActiveTabChange?: (tab: LibrarySectionTab) => void;
  initialLocation?: LibraryLocationFilter;
  upnpPanel?: ReactNode;
  mixesPanel?: ReactNode;
};
const LibraryViewWithSlots = LibraryView as ComponentType<LibraryViewContractProps>;

type UPnPNetworkViewContractProps = ComponentProps<typeof UPnPNetworkView> & {
  embedded?: boolean;
};
const UPnPNetworkViewWithSlots = UPnPNetworkView as ComponentType<UPnPNetworkViewContractProps>;

type SpokenWordHubViewContractProps = ComponentProps<typeof SpokenWordHubView> & {
  initialTab?: SpokenWordSectionTab;
};
const SpokenWordHubViewWithSlots =
  SpokenWordHubView as ComponentType<SpokenWordHubViewContractProps>;

type SettingsViewContractProps = ComponentProps<typeof SettingsView> & {
  initialSection?: SettingsSectionId;
  streamingProviders?: StreamingProviderState[];
  spotifyUser?: SpotifyUserProfile | null;
  spotifyConfig?: SpotifyConfigInfo | null;
  spotifySdkStatus?: SpotifyAdapterStatus;
  isSpotifyLoggingIn?: boolean;
  isSpotifyRestoring?: boolean;
  spotifyAuthError?: string | null;
  onSpotifyLogin?: (clientId?: string) => Promise<boolean | void>;
  onSpotifyLogout?: () => Promise<void>;
  onBrowseSpotifyLibrary?: () => void;
  onUpdateProvider?: (id: StreamingProviderId, patch: Partial<StreamingProviderState>) => void;
  onChangeProviderQuality?: (id: StreamingProviderId, tier: StreamingQualityTier) => void;
  upnpMode?: UPnPBridgeMode;
  upnpSocketStatus?: UPnPSocketStatus;
  upnpServerCount?: number;
  onOpenUpnpSetup?: () => void;
  onRefreshUpnp?: () => void;
  bridgeCredentialVersion?: number;
  isUpnpServerManaged?: boolean;
  onUpdateUpnpBridgeUrl?: (url: string) => void;
  onCommitUpnpBridgeUrl?: (url: string, options?: { reconnect?: boolean }) => void;
  onSetUpnpBridgeToken?: (endpointUrl: string, token: string) => void;
  onRotateUpnpBridgeToken?: (endpointUrl: string) => void;
  localFolderCount?: number;
  savedLocalFolderCount?: number;
  localTrackCount?: number;
  onTriggerFolderPicker?: () => void;
  onTriggerFilePicker?: () => void;
  onOpenLocalLibrary?: () => void;
  onOpenPlayer?: () => void;
};
const SettingsViewWithSlots = SettingsView as ComponentType<SettingsViewContractProps>;

type MobileHomeViewContractProps = Omit<ComponentProps<typeof MobileHomeView>, 'onNavigateTab'> & {
  onNavigateTab: (tab: AnyNavTab) => void;
  onOpenSettings?: () => void;
  onOpenSourcesSettings?: () => void;
  onOpenSearch?: () => void;
  onOpenMixes?: () => void;
  onOpenSpotify?: () => void;
  onPlayTrack?: (track: Track) => void;
  onPlayAlbum?: (tracks: Track[], startIndex?: number) => void;
};
const MobileHomeViewWithSlots = MobileHomeView as ComponentType<MobileHomeViewContractProps>;

type NowPlayingStageContractProps = ComponentProps<typeof NowPlayingStage> & {
  spotifyProduct?: string | null;
};
const NowPlayingStageWithSlots = NowPlayingStage as ComponentType<NowPlayingStageContractProps>;

type MobileNowPlayingViewContractProps = ComponentProps<typeof MobileNowPlayingView> & {
  spotifyProduct?: string | null;
  queue?: Track[];
  currentQueueIndex?: number;
};
const MobileNowPlayingViewWithSlots =
  MobileNowPlayingView as ComponentType<MobileNowPlayingViewContractProps>;

type BottomControlDockContractProps = ComponentProps<typeof BottomControlDock> & {
  spotifyProduct?: string | null;
};
const BottomControlDockWithSlots =
  BottomControlDock as ComponentType<BottomControlDockContractProps>;
import { isMobileOrTabletDevice, useMobileWakeLock } from './hooks/useMobileWakeLock';
import { FIRST_RUN_RADIO_INIT_KEY, useRadioDiscovery } from './hooks/useRadioDiscovery';
import { useCloudSync } from './hooks/useCloudSync';
import { useOutputRouting } from './hooks/useOutputRouting';
import { usePlaybackEngine } from './hooks/usePlaybackEngine';
import { useLibraryImport } from './hooks/useLibraryImport';
import { LocalScanProgressPill } from './components/LocalScanProgressPill';
import { useOfflineLibrary } from './hooks/useOfflineLibrary';
import { useSleepTimer } from './hooks/useSleepTimer';
import {
  IDLE_EMPTY_TRACK,
  IDLE_EMPTY_TRACK_ID,
  INITIAL_STREAMING_PROVIDERS,
  INITIAL_UPNP_SERVERS,
  OUTPUT_DEVICES,
  PROVIDER_QUALITY_OPTIONS,
  pickQualityOption,
  sanitizeRestoredQueue,
} from './data/demoLibrary';
import { fetchArtistAndTrackContext } from './services/contextualInfoService';
import {
  type FavoriteTrackEntry,
  getFavoritePlayability,
  isTrackFavorited,
  loadFavoriteTracks,
  relinkFavoriteTrack,
  saveFavoriteTracks,
  toggleFavoriteTrackInList,
} from './services/favoritesService';
import { getCountryName } from './services/localeService';
import {
  enrichTrackMetadata,
  fetchLiveRadioMetadata,
  probeImageResolution,
  subscribeToLiveRadioMetadata,
  type LiveRadioMetadataPayload,
} from './services/metadataEnrichmentService';
import { playbackTimeStore } from './services/playbackTimeStore';
import { scrobbleTrack } from './services/scrobbleService';
import { PocketBaseRepository } from './services/pocketbaseService';
import { stationToTrack } from './services/radioBrowserService';
import { airPlayController } from './services/airPlayService';
import { debugLogger } from './services/debugLogger';
import {
  getSavedSpotifyClientId,
  savePublicSpotifyClientId,
  spotifyService,
  type SpotifyConfigInfo,
} from './services/spotifyService';
import { networkVolumeSyncService } from './services/networkVolumeSyncService';
import {
  PLAYBACK_SPEED_STEPS,
  readSavedPlaybackSpeed,
  savePlaybackSpeed,
  saveSpokenResumeProgress,
  syncAudiobookshelfProgress,
  type AudiobookshelfSession,
} from './services/spokenWordService';
import {
  subscribeDesktopMediaCommands,
  syncDesktopNowPlaying,
} from './services/desktopBridgeService';
import { CURATED_RADIO_PACKS } from './data/curatedRadioPacks';
import {
  buildShareableCurrentSetupUrl,
  CURATED_DECK_PRESETS,
  parsePresetFromUrl,
} from './utils/presetSharing';
import {
  fetchTrackAudioProfile,
  getTrackAudioProfileKey,
} from './services/trackAudioProfileService';
import type {
  AudioSettings,
  ColorPalette,
  PersistedPlaybackState,
  RadioStation,
  RecentPlaybackItem,
  SavedPlaylist,
  ScreenWakeLockMode,
  SpotifyDevice,
  SpotifyUserProfile,
  StreamingProviderId,
  StreamingProviderState,
  StreamingQualityTier,
  Track,
  UPnPServer,
} from './types/media';
import {
  attachCollectionToTracks,
  isSamePlaybackCollection,
  resolveTrackCollection,
} from './utils/playbackCollection';
import { extractArtworkVisuals } from './utils/colorExtractor';
import {
  generateStationBrandArtwork,
  resolveStationArtworkUrl,
} from './utils/stationArtwork';
import { formatQualityOptionSpec } from './utils/audioSpecFormatter';

function applyQualityToTrack(track: Track, tier: StreamingQualityTier): Track {
  const chosen = pickQualityOption(track.availableQualities, tier);
  if (!chosen) return track;
  return {
    ...track,
    selectedQualityId: chosen.id,
    qualityBadge: chosen.badge,
    sampleRate: chosen.sampleRate,
    bitDepth: chosen.bitDepth,
    format: chosen.format,
    ...(typeof chosen.bitrateKbps === 'number' && chosen.bitrateKbps > 0
      ? { bitrateKbps: chosen.bitrateKbps }
      : {}),
    ...(chosen.streamUrl ? { streamUrl: chosen.streamUrl } : {}),
  };
}

export default function App() {
  const managerRef = useRef<PlaybackManager | null>(null);
  if (!managerRef.current) {
    managerRef.current = new PlaybackManager();
  }

  const pbRef = useRef<PocketBaseRepository | null>(null);
  if (!pbRef.current) {
    pbRef.current = new PocketBaseRepository();
  }

  const initialPlaybackRef = useRef<PersistedPlaybackState | null | undefined>(undefined);
  if (initialPlaybackRef.current === undefined) {
    initialPlaybackRef.current = pbRef.current.getCachedPlaybackState();
    playbackTimeStore.reset(initialPlaybackRef.current?.currentTime ?? 0);
  }
  const initialPlayback = initialPlaybackRef.current;
  const restoredQueue = sanitizeRestoredQueue(initialPlayback?.queue);
  const restoredIndex =
    restoredQueue.length > 0
      ? Math.min(Math.max(0, initialPlayback?.currentIndex ?? 0), restoredQueue.length - 1)
      : 0;
  const restoredTrack = restoredQueue[restoredIndex] ?? IDLE_EMPTY_TRACK;

  const initialNavRef = useRef(
    typeof window !== 'undefined'
      ? resolveInitialNavigationFromLocation(window.location.pathname, window.location.search)
      : { tab: 'listen-now' as ActiveSectionId }
  );

  const [activeTab, setActiveTab] = useState<ActiveSectionId>(() => initialNavRef.current.tab);
  const [libraryInitialTab, setLibraryInitialTab] = useState<LibrarySectionTab | undefined>(
    () => initialNavRef.current.libraryTab
  );
  const [activeLibraryTab, setActiveLibraryTab] = useState<LibrarySectionTab>(
    () => initialNavRef.current.libraryTab ?? 'albums'
  );
  const [libraryInitialLocation, setLibraryInitialLocation] = useState<
    LibraryLocationFilter | undefined
  >(() => initialNavRef.current.libraryLocation);
  const [spokenInitialTab, setSpokenInitialTab] = useState<SpokenWordSectionTab | undefined>(
    () => initialNavRef.current.spokenTab
  );
  const [settingsInitialSection, setSettingsInitialSection] = useState<
    SettingsSectionId | undefined
  >(() => initialNavRef.current.settingsSection);

  const navigateToTab = useCallback(
    (
      tab: AnyNavTab,
      options?: {
        libraryTab?: LibrarySectionTab;
        libraryLocation?: LibraryLocationFilter;
        spokenTab?: SpokenWordSectionTab;
        settingsSection?: SettingsSectionId;
      }
    ) => {
      const resolved = resolveNavigationTarget(tab);
      const nextLibraryTab =
        options?.libraryTab ??
        resolved.libraryTab ??
        (tab === 'library' && !options?.libraryLocation ? 'albums' : undefined);
      const nextLibraryLocation = options?.libraryLocation ?? resolved.libraryLocation;
      const nextSpokenTab = options?.spokenTab ?? resolved.spokenTab;
      const nextSettingsSection = options?.settingsSection ?? resolved.settingsSection;

      if (resolved.tab === 'library') {
        setLibraryInitialTab(nextLibraryTab);
        if (nextLibraryTab) {
          setActiveLibraryTab(nextLibraryTab);
        }
        setLibraryInitialLocation(nextLibraryLocation);
      } else if (resolved.tab === 'podcasts') {
        setSpokenInitialTab(nextSpokenTab);
      } else if (resolved.tab === 'settings') {
        setSettingsInitialSection(nextSettingsSection);
      } else {
        setSettingsInitialSection(undefined);
      }

      setActiveTab(resolved.tab);
    },
    []
  );

  const [isHomepageView, setIsHomepageView] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return isHomepageLocation(
      window.location.pathname,
      window.location.search,
      window.location.hostname
    );
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isHomepageView) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      return;
    }
    const isInstallPath =
      window.location.pathname === '/install' || window.location.pathname === '/install/';
    const isInstallView = activeTab === 'settings' && settingsInitialSection === 'install';
    if (isInstallView && !isInstallPath) {
      window.history.pushState(null, '', '/install');
    } else if (!isInstallView && isInstallPath) {
      window.history.pushState(null, '', PLAYER_ROOT_PATH);
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [activeTab, settingsInitialSection, isHomepageView]);

  useEffect(() => {
    const syncFromLocation = () => {
      const nextIsHome = isHomepageLocation(
        window.location.pathname,
        window.location.search,
        window.location.hostname
      );
      setIsHomepageView(nextIsHome);
      if (nextIsHome) return;
      const resolved = resolveInitialNavigationFromLocation(
        window.location.pathname,
        window.location.search
      );
      if (resolved.redirectedFrom === 'install') {
        navigateToTab('install');
      } else {
        setSettingsInitialSection((prevSection) => {
          if (prevSection === 'install') {
            setActiveTab('listen-now');
            return undefined;
          }
          return prevSection;
        });
      }
    };
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener('verlune:navigate', syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener('verlune:navigate', syncFromLocation);
    };
  }, [navigateToTab]);
  const [catalogTracks, setCatalogTracks] = useState<Track[]>([]);
  const [queue, setQueue] = useState<Track[]>(restoredQueue);
  const [currentIndex, setCurrentIndex] = useState<number>(restoredIndex);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState<boolean>(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(false);
  const [hasOpenedCommandPalette, setHasOpenedCommandPalette] = useState<boolean>(false);
  const [isKioskOpen, setIsKioskOpen] = useState<boolean>(false);
  const [hasOpenedKiosk, setHasOpenedKiosk] = useState<boolean>(false);
  const [isCarModeOpen, setIsCarModeOpen] = useState<boolean>(false);
  const [hasOpenedCarMode, setHasOpenedCarMode] = useState<boolean>(false);
  const [isWalkthroughOpen, setIsWalkthroughOpen] = useState<boolean>(false);
  const [hasOpenedWalkthrough, setHasOpenedWalkthrough] = useState<boolean>(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState<boolean>(false);
  const [hasOpenedFeedback, setHasOpenedFeedback] = useState<boolean>(false);
  const [feedbackRefreshSignal, setFeedbackRefreshSignal] = useState<number>(0);
  const scrobbledTrackIdRef = useRef<string | null>(null);
  const [isLeadInPending, setIsLeadInPending] = useState<boolean>(false);
  const [duration, setDuration] = useState<number>(restoredTrack.duration);
  const [volume, setVolume] = useState<number>(() => {
    const saved = initialPlayback?.volume;
    return typeof saved === 'number' && Number.isFinite(saved) && saved > 0.05 ? saved : 0.8;
  });
  const [muted, setMuted] = useState<boolean>(false);
  const [shuffle, setShuffle] = useState<boolean>(false);
  const [repeat, setRepeat] = useState<'off' | 'all' | 'one'>('off');
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(() => readSavedPlaybackSpeed());
  const playbackSpeedRef = useRef<number>(playbackSpeed);
  playbackSpeedRef.current = playbackSpeed;
  const [absSession, setAbsSession] = useState<AudiobookshelfSession | null>(null);
  const absSessionRef = useRef<AudiobookshelfSession | null>(null);
  absSessionRef.current = absSession;
  const [isQueueOpen, setIsQueueOpen] = useState<boolean>(false);
  const [isQueuePinned, setIsQueuePinned] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('verlune_queue_pinned') === 'true';
    } catch {
      return false;
    }
  });
  const [isWideDesktop, setIsWideDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : false
  );
  const [hasOpenedQueue, setHasOpenedQueue] = useState<boolean>(false);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState<boolean>(false);
  const [hasOpenedDiagnostics, setHasOpenedDiagnostics] = useState<boolean>(false);

  useEffect(() => {
    if (isCommandPaletteOpen) setHasOpenedCommandPalette(true);
  }, [isCommandPaletteOpen]);

  useEffect(() => {
    if (isKioskOpen) setHasOpenedKiosk(true);
  }, [isKioskOpen]);

  useEffect(() => {
    if (isCarModeOpen) setHasOpenedCarMode(true);
  }, [isCarModeOpen]);

  useEffect(() => {
    if (isWalkthroughOpen) setHasOpenedWalkthrough(true);
  }, [isWalkthroughOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1280px)');
    const update = () => setIsWideDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (isQueueOpen) setHasOpenedQueue(true);
  }, [isQueueOpen]);

  useEffect(() => {
    if (isDiagnosticsOpen) setHasOpenedDiagnostics(true);
  }, [isDiagnosticsOpen]);
  const [isSidebarExpanded, setIsSidebarExpanded] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        return false;
      }
      return window.localStorage.getItem('lyssnup_sidebar_expanded') === 'true';
    } catch {
      return false;
    }
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState<boolean>(false);

  // Keep sidebar & drawer state synchronized cleanly across window resizes & orientation changes
  useEffect(() => {
    const handleViewportResize = () => {
      const w = window.innerWidth;
      if (w >= 768) {
        setIsMobileSidebarOpen(false);
      }
      if (w >= 768 && w < 1024) {
        setIsSidebarExpanded(false);
      }
    };
    window.addEventListener('resize', handleViewportResize, { passive: true });
    window.addEventListener('orientationchange', handleViewportResize, { passive: true });
    return () => {
      window.removeEventListener('resize', handleViewportResize);
      window.removeEventListener('orientationchange', handleViewportResize);
    };
  }, []);

  const [streamingProviders, setStreamingProviders] = useState<StreamingProviderState[]>(() => {
    const savedClientId = getSavedSpotifyClientId();
    if (!savedClientId) return INITIAL_STREAMING_PROVIDERS;
    return INITIAL_STREAMING_PROVIDERS.map((p) =>
      p.id === 'spotify' ? { ...p, clientId: savedClientId } : p
    );
  });

  // Spotify Live OAuth & Web Playback SDK State
  const [spotifyUser, setSpotifyUser] = useState<SpotifyUserProfile | null>(null);
  const [spotifyConfig, setSpotifyConfig] = useState<SpotifyConfigInfo | null>(null);
  const [spotifySdkStatus, setSpotifySdkStatus] = useState<SpotifyAdapterStatus>({
    sdkReady: false,
    sdkDeviceId: null,
    sdkError: null,
    preferredDeviceId: null,
    tabCaptureActive: false,
    tabCaptureSupported:
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function',
  });
  const [spotifyDevices, setSpotifyDevices] = useState<SpotifyDevice[]>([]);
  const [activeSpotifyDeviceId, setActiveSpotifyDeviceId] = useState<string | null>(null);
  const [isSpotifyLoggingIn, setIsSpotifyLoggingIn] = useState<boolean>(false);
  const [isSpotifyRestoring, setIsSpotifyRestoring] = useState<boolean>(true);
  const spotifyRestorePromiseRef = useRef<Promise<void> | null>(null);
  const initialLocalSpotifyCheckedRef = useRef<boolean>(false);
  const initialPocketBaseSpotifyCheckedRef = useRef<boolean>(false);
  const [spotifyAuthError, setSpotifyAuthError] = useState<string | null>(null);
  const [favoriteTracks, setFavoriteTracks] = useState<FavoriteTrackEntry[]>(() =>
    loadFavoriteTracks()
  );
  const [libraryInitialFilter, setLibraryInitialFilter] = useState<
    | 'all'
    | 'favourites'
    | 'local'
    | 'offline'
    | 'upnp'
    | 'streaming'
    | 'spotify'
    | 'apple-music'
    | 'deezer'
    | 'amazon-music'
  >('all');

  const handleOpenSpotify = useCallback(() => {
    setLibraryInitialFilter('spotify');
    navigateToTab('library', { libraryTab: 'spotify', libraryLocation: 'all' });
  }, [navigateToTab]);

  const [upnpMode, setUpnpMode] = useState<UPnPBridgeMode>('demo');
  const [upnpServers, setUpnpServers] = useState<UPnPServer[]>(INITIAL_UPNP_SERVERS);
  const [upnpSocketStatus, setUpnpSocketStatus] = useState<UPnPSocketStatus>('demo-ready');
  const [upnpStatusMessage, setUpnpStatusMessage] = useState<string>(
    'Mount a local music folder or switch to Live Node Bridge to discover real UPnP/DLNA servers on your network.'
  );
  const [isEnrichingMetadata, setIsEnrichingMetadata] = useState<boolean>(false);

  const activeVisualizerModeRef = useRef<VisualizerMode>(getInitialVisualizerMode());
  const sensitivityByTypeRef = useRef<{ vu: number; eq: number }>({ vu: 0.5, eq: 1.1 });

  const [settings, setSettings] = useState<AudioSettings>(() => {
    let savedTheme: AudioSettings['theme'] = 'default';
    let savedDeckModel: AudioSettings['deckModel'] = 'direct-drive';
    let savedDeckFinish: AudioSettings['deckFinish'] | undefined;
    let savedTonearmMovement = true;
    let savedSurface: AudioSettings['visualizerSurface'] = 'strip-compact';
    let savedColorMode: AudioSettings['visualizerColorMode'] = 'album';
    let savedKeepScreenAwake: ScreenWakeLockMode = 'always';
    try {
      const stored = window.localStorage.getItem('lyssnup_theme');
      if (stored) savedTheme = stored as AudioSettings['theme'];
      const storedDeckModel = window.localStorage.getItem('lyssnup_deck_model');
      if (storedDeckModel === 'studio' || storedDeckModel === 'direct-drive') {
        savedDeckModel = storedDeckModel;
      }
      const storedDeckFinish = window.localStorage.getItem('lyssnup_deck_finish');
      if (storedDeckFinish === 'black' || storedDeckFinish === 'silver') {
        savedDeckFinish = storedDeckFinish;
      }
      const storedTonearmMovement = window.localStorage.getItem('lyssnup_tonearm_movement');
      if (storedTonearmMovement === 'false') {
        savedTonearmMovement = false;
      }
      const storedSurface = window.localStorage.getItem('lyssnup_visualizer_surface');
      if (storedSurface === 'strip-cinema' || storedSurface === 'strip-standard') {
        savedSurface = 'strip-compact';
      } else if (
        storedSurface === 'strip-compact' ||
        storedSurface === 'deck-frame'
      ) {
        savedSurface = storedSurface;
      }
      const storedColor = window.localStorage.getItem('lyssnup_visualizer_color_mode');
      if (storedColor === 'album' || storedColor === 'hardware') {
        savedColorMode = storedColor;
      }
      const storedWakeLock = window.localStorage.getItem('lyssnup_keep_screen_awake');
      if (
        storedWakeLock === 'always' ||
        storedWakeLock === 'playing' ||
        storedWakeLock === 'off'
      ) {
        savedKeepScreenAwake = storedWakeLock;
      }
    } catch {
      // Ignore storage errors
    }
    if (savedSurface === 'deck-frame' && (activeVisualizerModeRef.current === 'analog-vu' || activeVisualizerModeRef.current === 'linear-vu-optical')) {
      activeVisualizerModeRef.current = 'ferrofluid';
    }
    return {
      theme: savedTheme,
      deckModel: savedDeckModel,
      deckFinish: savedDeckFinish ?? (savedTheme === 'silver-hifi' ? 'silver' : 'black'),
      tonearmMovementEnabled: savedTonearmMovement,
      visualizerMode: activeVisualizerModeRef.current,
      visualizerSurface: savedSurface,
      visualizerColorMode: savedColorMode,
      keepScreenAwake: savedKeepScreenAwake,
      crossfadeSeconds: 4,
      loudnessNormalization: true,
      preferredStreamingQuality: 'best',
      visualizerBars: 44,
      visualizerSensitivity:
        activeVisualizerModeRef.current === 'analog-vu' ||
        activeVisualizerModeRef.current === 'linear-vu-optical'
          ? 0.5
          : 1.1,
      targetSampleRate: '96 kHz',
      upnpBridgeUrl: loadStoredBridgeUrl(),
      pocketbaseUrl: import.meta.env.VITE_POCKETBASE_URL || 'https://pb.verlune.stream',
    };
  });
  const [bridgeCredentialVersion, setBridgeCredentialVersion] = useState(0);
  const [serverManagedUpnpSession, setServerManagedUpnpSession] = useState<{
    managed: boolean;
    cleanUrl: string;
    socketUrl: string;
  } | null>(null);

  useMobileWakeLock({
    mode: settings.keepScreenAwake ?? 'always',
    isPlaying,
    forceAwake: isCarModeOpen,
  });

  useEffect(() => {
    const theme = settings.theme ?? 'default';
    document.documentElement.setAttribute('data-theme', theme);
    const themeColorMap: Record<string, string> = {
      default: '#09090b',
      glassmorphism: '#08080a',
      'ambient-dark': '#0a0a0c',
      'iridescent-glass': '#0e0e10',
      'silver-hifi': '#d6d9df',
      'studio-waveform': '#111111',
    };
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', themeColorMap[theme] ?? '#070709');
    }
    const metaAppleStatus = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (metaAppleStatus) {
      metaAppleStatus.setAttribute('content', theme === 'silver-hifi' ? 'default' : 'black-translucent');
    }
    try {
      window.localStorage.setItem('lyssnup_theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [settings.theme]);

  const currentTrack = queue[currentIndex] ?? IDLE_EMPTY_TRACK;
  const currentTrackRef = useRef(currentTrack);
  currentTrackRef.current = currentTrack;
  const [ambientPalette, setAmbientPalette] = useState<ColorPalette>(currentTrack.palette);
  const [ambientLuminance, setAmbientLuminance] = useState<number>(0.32);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return resolveNavigationChrome(detectDeviceFormFactor(), window.innerWidth) === 'dock';
  });
  const [isMobileNowPlayingOpen, setIsMobileNowPlayingOpen] = useState<boolean>(false);
  const prevMobileTabRef = useRef<ActiveSectionId>('listen-now');
  const miniYouTubeDockAnchorRef = useRef<HTMLDivElement | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [, setAudioGraphVersion] = useState<number>(0);

  useEffect(() => {
    if (activeTab !== 'settings') {
      prevMobileTabRef.current = activeTab;
    }
  }, [activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const syncChromeLayout = () => {
      const nextIsDock =
        resolveNavigationChrome(detectDeviceFormFactor(), window.innerWidth) === 'dock';
      setIsMobileViewport(nextIsDock);
      if (!nextIsDock) {
        setIsMobileNowPlayingOpen(false);
      }
    };
    syncChromeLayout();
    mq.addEventListener('change', syncChromeLayout);
    window.addEventListener('resize', syncChromeLayout, { passive: true });
    window.addEventListener('orientationchange', syncChromeLayout, { passive: true });
    return () => {
      mq.removeEventListener('change', syncChromeLayout);
      window.removeEventListener('resize', syncChromeLayout);
      window.removeEventListener('orientationchange', syncChromeLayout);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  const {
    pinnedRecords,
    pinnedTrackIds,
    pinningTrackIds,
    storageOverview: offlineStorageOverview,
    isOnline,
    handleTogglePinTrack,
    handlePinAlbum,
    handleClearOfflineCache,
    resolvePlayableOfflineTrack,
  } = useOfflineLibrary({ showToast });

  const pinnedTrackIdsRef = useRef<Set<string>>(pinnedTrackIds);
  pinnedTrackIdsRef.current = pinnedTrackIds;

  // Hydrate pinned offline tracks into the catalog so they remain browsable and playable after reload
  useEffect(() => {
    if (pinnedRecords.length === 0) return;
    setCatalogTracks((prev) => {
      const existingIds = new Set(prev.map((t) => t.id));
      const missingPinned = pinnedRecords
        .map((rec) => ({
          ...rec.track,
          coverUrl: rec.track.coverUrl || cobaltHorizonCover,
        }))
        .filter((t) => !existingIds.has(t.id));
      if (missingPinned.length === 0) return prev;
      return [...missingPinned, ...prev];
    });
  }, [pinnedRecords]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  // Cross-hook coordination refs
  const handleNextRef = useRef<() => void>(() => {});
  const trackLoadIdRef = useRef(0);
  const playbackRequestIdRef = useRef(0);
  const hasUserInitiatedPlaybackRef = useRef(false);
  const isFirstRunRadioCandidateRef = useRef<boolean>(
    !initialPlayback &&
      restoredQueue.length === 0 &&
      (typeof window === 'undefined' || !window.localStorage.getItem(FIRST_RUN_RADIO_INIT_KEY))
  );
  const hasCompletedFirstRunRadioRef = useRef(false);
  const pendingAutoplayUnlockRef = useRef<Track | null>(null);
  const isLeadInPendingRef = useRef(false);
  const setLeadInPendingSync = useCallback((pending: boolean) => {
    isLeadInPendingRef.current = pending;
    setIsLeadInPending(pending);
  }, []);
  useEffect(() => {
    isLeadInPendingRef.current = isLeadInPending;
  }, [isLeadInPending]);

  const latestAudioVolRef = useRef({ volume, muted });
  useEffect(() => {
    latestAudioVolRef.current = { volume, muted };
  }, [volume, muted]);

  const loadAndPlayIndexRef = useRef<
    (
      nextIndex: number,
      nextQueue: Track[],
      autoPlay: boolean,
      seekStart?: number,
      options?: { isInitialRestore?: boolean; isInitialAutoplay?: boolean }
    ) => Promise<void>
  >(async () => {});
  const handlePlayTrackRef = useRef<(track: Track, seekStart?: number) => void>(() => {});
  const handleSelectSpotifyDeviceRef = useRef<(deviceId: string | null) => Promise<void>>(
    async () => {}
  );
  const maybeScrobbleTrackRef = useRef<(track: Track | undefined | null) => void>(() => {});

  useEffect(() => {
    let cancelled = false;
    setAmbientPalette(currentTrack.palette);
    void extractArtworkVisuals(currentTrack.coverUrl, currentTrack.palette).then(
      (visuals) => {
        if (!cancelled) {
          setAmbientPalette(visuals.palette);
          setAmbientLuminance(visuals.luminance);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [currentTrack.id, currentTrack.coverUrl, currentTrack.palette]);

  const handleRefreshSpotifyDevices = useCallback(async () => {
    try {
      const devices = await spotifyService.getDevices();
      setSpotifyDevices(devices);
    } catch {
      // Ignore device refresh failures when unauthenticated or offline
    }
  }, []);

  const lastLocalSdkDeviceIdRef = useRef<string | null>(null);

  const applySpotifyConnectedUser = useCallback(
    (user: SpotifyUserProfile | null) => {
      if (user) {
        setIsSpotifyRestoring(false);
      }
      setSpotifyUser(user);
      managerRef.current?.spotifyAdapter.configureSession(Boolean(user));
      const adapterStatus = managerRef.current?.spotifyAdapter.getStatus();
      const sdkReadyNow = Boolean(adapterStatus?.sdkReady);
      const isFreeSdk = Boolean(
        !sdkReadyNow && /premium account required/i.test(adapterStatus?.sdkError || '')
      );
      setStreamingProviders((prev) =>
        prev.map((p) =>
          p.id === 'spotify'
            ? {
                ...p,
                status: user ? 'connected' : 'disconnected',
                accountLabel: user
                  ? `${user.displayName} (${
                      user.product === 'premium' || sdkReadyNow
                        ? 'Premium'
                        : user.product === 'free' || isFreeSdk
                          ? 'Free'
                          : 'Spotify Connect'
                    })`
                  : 'Not Signed In',
              }
            : p
        )
      );
      if (user) {
        void handleRefreshSpotifyDevices();
      } else {
        setSpotifyDevices([]);
        setActiveSpotifyDeviceId(null);
      }
    },
    [handleRefreshSpotifyDevices]
  );

  const handleSpotifyLogin = useCallback(
    async (clientId?: string): Promise<boolean> => {
      preloadSpotifySdk();
      setIsSpotifyLoggingIn(true);
      setSpotifyAuthError(null);
      const epochBefore = spotifyService.getAuthEpoch();
      try {
        const trimmedClientId = clientId?.trim();
        if (trimmedClientId) {
          savePublicSpotifyClientId(trimmedClientId);
          setStreamingProviders((prev) =>
            prev.map((p) => (p.id === 'spotify' ? { ...p, clientId: trimmedClientId } : p))
          );
        }
        const user = await spotifyService.loginWithPopup(trimmedClientId || undefined);
        if (spotifyService.getAuthEpoch() !== epochBefore) {
          return false;
        }
        applySpotifyConnectedUser(user);
        debugLogger.implementation('SpotifyAuth', `Signed in to Spotify (${user.product})`);
        showToast(`Signed in to Spotify as ${user.displayName}`);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Spotify login failed';
        debugLogger.error('integration', 'SpotifyAuth', msg, err);
        setSpotifyAuthError(msg);
        showToast(msg);
        return false;
      } finally {
        setIsSpotifyLoggingIn(false);
      }
    },
    [applySpotifyConnectedUser, showToast]
  );

  const handleSpotifyLogout = useCallback(async () => {
    setSpotifyAuthError(null);
    applySpotifyConnectedUser(null);
    await Promise.all([
      spotifyService.logout(),
      pbRef.current?.clearSpotifySession().catch(() => undefined),
    ]);
    showToast('Signed out of Spotify');
  }, [applySpotifyConnectedUser, showToast]);

  const {
    countryCode,
    setCountryCode,
    countryCodeRef,
    radioFilters,
    setRadioFilters,
    radioStations,
    hasMoreRadio,
    isLoadingRadio,
    isLoadingMoreRadio,
    isSurprisingRadio,
    loadStations,
    handleLoadMoreStations,
    handleSurpriseStation,
  } = useRadioDiscovery({
    initialCountryCode: initialPlayback?.countryCode,
    managerRef,
    preferredStreamingQuality: settings.preferredStreamingQuality,
    queueLength: queue.length,
    hasUserInitiatedPlaybackRef,
    isFirstRunRadioCandidateRef,
    hasCompletedFirstRunRadioRef,
    setQueue,
    loadAndPlayIndexRef,
    handlePlayTrackRef,
    showToast,
  });

  const {
    pocketbaseOnline,
    authUser,
    canAccessDiagnostics,
    isOwnerPublicPreview,
    setIsOwnerPublicPreview,
    authError,
    isSigningIn,
    favoriteStations,
    savedPlaylists,
    listeningHistory,
    setListeningHistory,
    recentItems,
    setRecentItems,
    latestSnapshotRef,
    handleGoogleSignIn,
    handleSignOut,
    handleToggleFavoriteStation,
    handleSaveQueueAsPlaylist,
    handleDeletePlaylist,
    handleRemoveRecentItem,
    handleTestPocketbase,
  } = useCloudSync({
    pbRef,
    initialPlaybackRef,
    restoredQueue,
    restoredIndex,
    activeTab: activeTab === 'mixes' || activeTab === 'search' ? 'listen-now' : activeTab,
    queue,
    currentIndex,
    isPlaying,
    volume,
    muted,
    countryCode,
    currentTrackRef,
    playbackRequestIdRef,
    hasUserInitiatedPlaybackRef,
    hasCompletedFirstRunRadioRef,
    latestAudioVolRef,
    initialLocalSpotifyCheckedRef,
    initialPocketBaseSpotifyCheckedRef,
    spotifyRestorePromiseRef,
    setQueue,
    setVolume,
    setMuted,
    setCountryCode,
    setStreamingProviders,
    setSpotifyAuthError,
    setIsSpotifyRestoring,
    setIsDiagnosticsOpen,
    setHasOpenedDiagnostics,
    applySpotifyConnectedUser,
    loadAndPlayIndexRef,
    pocketbaseUrl: settings.pocketbaseUrl,
    showToast,
  });

  const {
    activeOutputId,
    setActiveOutputId,
    activeOutputIdRef,
    allOutputDevices,
    allOutputDevicesRef,
    applyingRemoteSyncRef,
    isScanningOutputs,
    castManagerRef,
    castStatus,
    getLanCastDevice,
    handleScanOutputDevices,
    handleDisconnectGoogleCast,
    handleTriggerGoogleCast,
    handleSelectOutput,
    handleAddCustomOutput,
    handleRemoveCustomOutput,
    applyOutputVolume,
  } = useOutputRouting({
    managerRef,
    currentTrack,
    currentTrackRef,
    isPlaying,
    setIsPlaying,
    setDuration,
    setVolume,
    setMuted,
    latestAudioVolRef,
    spotifyUser,
    spotifyDevices,
    spotifySdkStatus,
    activeSpotifyDeviceId,
    upnpServers,
    upnpSocketStatus,
    handleRefreshSpotifyDevices,
    handleSelectSpotifyDeviceRef,
    maybeScrobbleTrackRef,
    handleNextRef,
    showToast,
  });

  const handleSelectSpotifyDevice = useCallback(
    async (deviceId: string | null) => {
      setActiveSpotifyDeviceId(deviceId);
      managerRef.current?.spotifyAdapter.setPreferredDeviceId(deviceId);
      if (!deviceId) {
        managerRef.current?.spotifyAdapter.notifyDeviceTransferred(true);
        if (activeOutputId.startsWith('spotify-connect-')) {
          setActiveOutputId(OUTPUT_DEVICES[0].id);
        }
        return;
      }

      const dev = spotifyDevices.find((d) => d.id === deviceId);
      const isLocalSdk = deviceId === spotifySdkStatus.sdkDeviceId;

      if (dev?.is_restricted) {
        showToast(`${dev.name} is restricted by Spotify Connect and cannot be controlled remotely`);
        return;
      }

      if (isLocalSdk) {
        if (activeOutputId.startsWith('spotify-connect-')) {
          setActiveOutputId(OUTPUT_DEVICES[0].id);
        }
      } else if (dev) {
        setActiveOutputId(`spotify-connect-${deviceId}`);
        if (typeof dev.volume_percent === 'number' && Number.isFinite(dev.volume_percent)) {
          const devVol = Math.max(0, Math.min(1, Math.round(dev.volume_percent) / 100));
          const devMuted = devVol === 0;
          setVolume(devVol);
          setMuted(devMuted);
          managerRef.current?.spotifyAdapter.syncExternalVolumeState(devVol, devMuted);
        }
      }

      if (spotifyUser && currentTrack.source === 'spotify') {
        try {
          const shouldPlay = isPlaying;
          await spotifyService.transferPlayback(deviceId, shouldPlay);
          managerRef.current?.spotifyAdapter.notifyDeviceTransferred(isLocalSdk);
          window.setTimeout(() => {
            void handleRefreshSpotifyDevices();
          }, 450);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Could not transfer Spotify playback';
          debugLogger.error('integration', 'SpotifyConnect', msg, err, { deviceId });
          showToast(`Spotify Connect: ${msg}`);
          return;
        }
      } else {
        managerRef.current?.spotifyAdapter.notifyDeviceTransferred(isLocalSdk);
      }

      if (dev) {
        showToast(`Spotify Connect routed to ${dev.name}`);
      } else if (isLocalSdk) {
        showToast('Spotify playback routed to Verlune Spatial Player');
      }
    },
    [
      activeOutputId,
      currentTrack.source,
      handleRefreshSpotifyDevices,
      isPlaying,
      showToast,
      spotifyDevices,
      spotifySdkStatus.sdkDeviceId,
      spotifyUser,
    ]
  );
  handleSelectSpotifyDeviceRef.current = handleSelectSpotifyDevice;

  const handleToggleSpotifyLiveEq = useCallback(async () => {
    const manager = managerRef.current;
    if (!manager) return;
    try {
      const active = await manager.toggleSpotifyLiveAudioSync();
      showToast(
        active
          ? 'Live audio connected to VU & FFT'
          : 'Switched back to track-synced EQ'
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        showToast('Tab audio sync cancelled');
        return;
      }
      showToast(
        err instanceof Error && err.message
          ? err.message
          : 'Could not capture tab audio for Live FFT'
      );
    }
  }, [showToast]);

  useEffect(() => {
    const manager = managerRef.current ?? (managerRef.current = new PlaybackManager());
    manager.setAudioGraphListener(() => {
      setAudioGraphVersion((v) => v + 1);
    });
    manager.setExternalVolumeListener((extVol, extMuted) => {
      if (isLeadInPendingRef.current) return;
      const clamped = Math.max(0, Math.min(1, Math.round(extVol * 100) / 100));
      latestAudioVolRef.current = { volume: clamped, muted: extMuted };
      setVolume((prev) => (Math.abs(prev - clamped) > 0.004 ? clamped : prev));
      setMuted(extMuted);
      if (!applyingRemoteSyncRef.current) {
        networkVolumeSyncService.publishVolume(clamped, extMuted, 'device', true);
      }
    });
    manager.upnpAdapter.setVolumeListener((upnpVol, upnpMuted) => {
      const clamped = Math.max(0, Math.min(1, Math.round(upnpVol * 100) / 100));
      setVolume((prev) => (Math.abs(prev - clamped) > 0.004 ? clamped : prev));
      setMuted(upnpMuted);
      if (!applyingRemoteSyncRef.current) {
        networkVolumeSyncService.publishVolume(clamped, upnpMuted, 'upnp-ws', true);
      }
    });
    manager.spotifyAdapter.setVolumeErrorListener((msg) => {
      showToast(msg);
    });
    manager.spotifyAdapter.setStatusListener((status) => {
      setSpotifySdkStatus(status);
      if (status.sdkReady && status.sdkDeviceId) {
        const prevSdkId = lastLocalSdkDeviceIdRef.current;
        lastLocalSdkDeviceIdRef.current = status.sdkDeviceId;
        setActiveSpotifyDeviceId((prev) =>
          prev === null || prev === prevSdkId ? status.sdkDeviceId : prev
        );
        setStreamingProviders((prev) =>
          prev.map((p) =>
            p.id === 'spotify' && p.status === 'connected' && !p.accountLabel.includes('(Premium)')
              ? {
                  ...p,
                  accountLabel: p.accountLabel.replace(/\s*\([^)]*\)$/, '') + ' (Premium)',
                }
              : p
          )
        );
        void handleRefreshSpotifyDevices();
      } else if (!status.sdkReady && /premium account required/i.test(status.sdkError || '')) {
        setStreamingProviders((prev) =>
          prev.map((p) =>
            p.id === 'spotify' && p.status === 'connected' && !p.accountLabel.includes('(Free)')
              ? {
                  ...p,
                  accountLabel: p.accountLabel.replace(/\s*\([^)]*\)$/, '') + ' (Free)',
                }
              : p
          )
        );
      }
    });
    manager.upnpAdapter.setDiscoveryListener((servers, status, message) => {
      // Preserve any mounted local computer drive ('upnp-local-drive') so pressing Scan
      // never wipes out the user's loaded local folder!
      setUpnpServers((prev) => {
        const mountedLocalDrive = prev.find((s) => s.id === 'upnp-local-drive');
        const networkServers = servers.filter((s) => s.id !== 'upnp-local-drive');
        return mountedLocalDrive ? [mountedLocalDrive, ...networkServers] : networkServers;
      });
      setUpnpSocketStatus(status);
      if (message) setUpnpStatusMessage(message);
      void pbRef.current?.syncUpnpDevices(servers);
    });
    void spotifyService.getConfig().then(setSpotifyConfig).catch(() => undefined);
    void spotifyService
      .checkSession()
      .then((user) => {
        if (user) {
          applySpotifyConnectedUser(user);
          setIsSpotifyRestoring(false);
        } else {
          const authErr = spotifyService.consumeLastAuthError();
          if (authErr) {
            setSpotifyAuthError(authErr);
            showToast(authErr);
          }
        }
      })
      .finally(() => {
        initialLocalSpotifyCheckedRef.current = true;
        if (initialPocketBaseSpotifyCheckedRef.current) {
          setIsSpotifyRestoring(false);
        }
      });
    return () => {
      trackLoadIdRef.current += 1;
      playbackRequestIdRef.current += 1;
      manager.setAudioGraphListener(null);
      manager.setExternalVolumeListener(null);
      manager.upnpAdapter.setVolumeListener(undefined);
      manager.spotifyAdapter.setVolumeErrorListener(null);
      manager.spotifyAdapter.setStatusListener(null);
      manager.dispose();
      if (managerRef.current === manager) {
        managerRef.current = null;
      }
    };
  }, [applySpotifyConnectedUser, handleRefreshSpotifyDevices, showToast]);

  useEffect(() => {
    const unsubTokens = spotifyService.subscribeBrowserTokensUpdated((tokens) => {
      if (pbRef.current?.getAuthenticatedUser() && spotifyService.hasSession()) {
        void pbRef.current.saveSpotifySession(tokens);
      }
    });
    const unsubAuthExpired = spotifyService.subscribeAuthExpired((reason) => {
      if (currentTrackRef.current.source === 'spotify') {
        playbackRequestIdRef.current += 1;
        managerRef.current?.pause();
        setIsLeadInPending(false);
        setIsPlaying(false);
      }
      setSpotifyAuthError(reason);
      applySpotifyConnectedUser(null);
      debugLogger.warn('integration', 'SpotifyAuth', reason);
      showToast(reason);
    });
    return () => {
      unsubTokens();
      unsubAuthExpired();
    };
  }, [applySpotifyConnectedUser, showToast]);

  const patchTrackInQueue = useCallback((trackId: string, patch: Partial<Track>) => {
    setQueue((prev) =>
      prev.map((item) => (item.id === trackId ? { ...item, ...patch } : item))
    );
    setCatalogTracks((prev) =>
      prev.map((item) => (item.id === trackId ? { ...item, ...patch } : item))
    );
    setRecentItems((prev) =>
      prev.map((entry) =>
        entry.track.id === trackId
          ? { ...entry, track: { ...entry.track, ...patch } }
          : entry
      )
    );
  }, []);

  const patchTracksByIds = useCallback((trackIds: Set<string>, patch: Partial<Track>) => {
    if (trackIds.size === 0) return;
    setCatalogTracks((prev) =>
      prev.map((t) => (trackIds.has(t.id) ? { ...t, ...patch } : t))
    );
    setQueue((prev) =>
      prev.map((t) => (trackIds.has(t.id) ? { ...t, ...patch } : t))
    );
    setUpnpServers((prev) =>
      prev.map((srv) => ({
        ...srv,
        containers: srv.containers.map((c) => ({
          ...c,
          tracks: c.tracks.map((t) => (trackIds.has(t.id) ? { ...t, ...patch } : t)),
        })),
      }))
    );
    setRecentItems((prev) =>
      prev.map((entry) =>
        trackIds.has(entry.track.id)
          ? { ...entry, track: { ...entry.track, ...patch } }
          : entry
      )
    );
  }, []);

  const stationBaseCoverRef = useRef<Map<string, string>>(new Map());
  const liveMetaDebounceRef = useRef<number | null>(null);
  const liveMetaTokenRef = useRef(0);
  const lastAppliedLiveSignatureRef = useRef('');

  const resolveStationBaseArtwork = useCallback((track: Track): string => {
    const cached = stationBaseCoverRef.current.get(track.id);
    if (cached) return cached;
    const baseCover = track.radioStation
      ? resolveStationArtworkUrl({
          favicon: track.radioStation.favicon,
          homepage: track.radioStation.homepage,
          name: track.radioStation.name,
          countrycode: track.radioStation.countrycode,
          tags: track.radioStation.tags,
          stationuuid: track.radioStation.stationuuid,
        })
      : track.coverUrl || generateStationBrandArtwork(track.title, track.countryCode);
    stationBaseCoverRef.current.set(track.id, baseCover);
    return baseCover;
  }, []);

  const applyRadioMetadataPayload = useCallback(
    (
      track: Track,
      payload: LiveRadioMetadataPayload,
      options?: { immediate?: boolean }
    ) => {
      if (!track?.isLiveRadio) return;
      const sig = `${track.id}|${payload.kind}|${payload.title ?? ''}|${payload.artist ?? ''}|${payload.showName ?? ''}|${payload.presenter ?? ''}|${payload.source}`;
      if (sig === lastAppliedLiveSignatureRef.current && !options?.immediate) {
        return;
      }

      const commitPayload = () => {
        const activeTrack =
          currentTrackRef.current.id === track.id ? currentTrackRef.current : track;
        if (currentTrackRef.current.id !== track.id) return;

        lastAppliedLiveSignatureRef.current = sig;
        const token = ++liveMetaTokenRef.current;
        const baseStationCover = resolveStationBaseArtwork(activeTrack);

        if (payload.kind === 'track' && payload.title) {
          const prevRecent = activeTrack.liveRecentTracks ?? [];
          const normalizedKey = `${(payload.artist || '').trim().toLowerCase()}::${payload.title
            .trim()
            .toLowerCase()}`;
          const dedupedRecent = prevRecent.filter(
            (entry) =>
              `${(entry.artist || '').trim().toLowerCase()}::${entry.title
                .trim()
                .toLowerCase()}` !== normalizedKey
          );
          const nextRecent = [
            {
              title: payload.title,
              artist: payload.artist || '',
              detectedAt: payload.updatedAt || new Date().toISOString(),
            },
            ...dedupedRecent,
          ].slice(0, 5);

          patchTrackInQueue(activeTrack.id, {
            liveMetadataKind: 'track',
            liveTrackTitle: payload.title,
            liveTrackArtist: payload.artist || '',
            liveShowName: undefined,
            livePresenter: undefined,
            liveMetadataSource: payload.source,
            liveMetadataUpdatedAt: payload.updatedAt,
            liveTrackAlbum: undefined,
            liveTrackYear: undefined,
            liveRecentTracks: nextRecent,
            lrcLyrics: '',
          });

          const artistName = (payload.artist || '').trim();
          const songTitle = payload.title.trim();
          void Promise.allSettled([
            enrichTrackMetadata(artistName, songTitle, true),
            artistName
              ? fetchArtistAndTrackContext({
                  ...activeTrack,
                  artist: artistName,
                  title: songTitle,
                  liveTrackArtist: artistName,
                  liveTrackTitle: songTitle,
                })
              : Promise.resolve(null),
          ]).then(([enrichmentRes, contextRes]) => {
            if (
              liveMetaTokenRef.current !== token ||
              currentTrackRef.current.id !== activeTrack.id
            ) {
              return;
            }
            const enriched =
              enrichmentRes.status === 'fulfilled' ? enrichmentRes.value : null;
            const ctx =
              contextRes.status === 'fulfilled' ? contextRes.value : null;

            patchTrackInQueue(activeTrack.id, {
              ...(enriched?.coverUrl
                ? {
                    coverUrl: enriched.coverUrl,
                    coverResolution: enriched.coverResolution || '1000×1000',
                    coverSource: enriched.coverSource,
                  }
                : {}),
              lrcLyrics: enriched?.lrcLyrics || '',
              ...(ctx?.releaseAlbum ? { liveTrackAlbum: ctx.releaseAlbum } : {}),
              ...(ctx?.releaseYear ? { liveTrackYear: ctx.releaseYear } : {}),
            });
          });
        } else if (payload.kind === 'show' && (payload.showName || payload.title)) {
          patchTrackInQueue(activeTrack.id, {
            liveMetadataKind: 'show',
            liveShowName: payload.showName || payload.title,
            livePresenter: payload.presenter,
            liveTrackTitle: undefined,
            liveTrackArtist: undefined,
            liveTrackAlbum: undefined,
            liveTrackYear: undefined,
            liveMetadataSource: payload.source,
            liveMetadataUpdatedAt: payload.updatedAt,
            coverUrl: baseStationCover,
            lrcLyrics: '',
          });
        } else {
          patchTrackInQueue(activeTrack.id, {
            liveMetadataKind: 'station',
            liveTrackTitle: undefined,
            liveTrackArtist: undefined,
            liveShowName: undefined,
            livePresenter: undefined,
            liveTrackAlbum: undefined,
            liveTrackYear: undefined,
            liveMetadataSource: payload.source,
            liveMetadataUpdatedAt: payload.updatedAt,
            coverUrl: baseStationCover,
            lrcLyrics: '',
          });
        }
      };

      if (liveMetaDebounceRef.current !== null) {
        window.clearTimeout(liveMetaDebounceRef.current);
        liveMetaDebounceRef.current = null;
      }

      if (options?.immediate) {
        commitPayload();
      } else {
        liveMetaDebounceRef.current = window.setTimeout(() => {
          liveMetaDebounceRef.current = null;
          commitPayload();
        }, 400);
      }
    },
    [patchTrackInQueue, resolveStationBaseArtwork]
  );

  const enrichActiveRadioOrTrack = useCallback(
    async (track: Track) => {
      setIsEnrichingMetadata(true);
      try {
        if (track.isLiveRadio) {
          const payload = await fetchLiveRadioMetadata({
            streamUrl: track.streamUrl,
            stationName: track.radioStation?.name || track.title,
            bbcServiceId: track.radioStation?.bbcServiceId,
            forceProbe: true,
          });
          if (payload) {
            applyRadioMetadataPayload(track, payload, { immediate: true });
          }
          return;
        }

        // Verify whether current cover meets the 500x500px minimum resolution acceptance criteria
        let needsHighResCover =
          !track.coverUrl || track.coverUrl === cobaltHorizonCover;
        if (!needsHighResCover && track.coverUrl) {
          const probed = await probeImageResolution(track.coverUrl);
          if (!probed.meetsCriteria) {
            needsHighResCover = true;
          } else if (!track.coverResolution && probed.width > 0) {
            patchTrackInQueue(track.id, {
              coverResolution: `${probed.width}×${probed.height}`,
            });
          }
        }

        if (!track.lrcLyrics || needsHighResCover) {
          const targetTrackId = track.id;
          const targetSpotifyUri = track.spotifyUri;
          const targetTitle = track.title;
          const enriched = await enrichTrackMetadata(
            track.artist,
            track.title,
            needsHighResCover,
            track.album
          );
          const activeNow = currentTrackRef.current;
          const isStillSameTrack =
            activeNow.id === targetTrackId &&
            activeNow.spotifyUri === targetSpotifyUri &&
            activeNow.title === targetTitle;
          if (isStillSameTrack && (enriched.coverUrl || enriched.lrcLyrics)) {
            patchTrackInQueue(track.id, {
              ...(enriched.coverUrl
                ? {
                    coverUrl: enriched.coverUrl,
                    coverResolution: enriched.coverResolution || '1000×1000',
                    coverSource: enriched.coverSource,
                    artworkUpgraded: true,
                  }
                : {}),
              ...(enriched.lrcLyrics ? { lrcLyrics: enriched.lrcLyrics } : {}),
            });
          }
        }
      } finally {
        setIsEnrichingMetadata(false);
      }
    },
    [applyRadioMetadataPayload, patchTrackInQueue]
  );

  useEffect(() => {
    lastAppliedLiveSignatureRef.current = '';
    if (liveMetaDebounceRef.current !== null) {
      window.clearTimeout(liveMetaDebounceRef.current);
      liveMetaDebounceRef.current = null;
    }

    if (!isPlaying) return undefined;

    if (currentTrack.isLiveRadio) {
      const targetTrack = currentTrack;
      resolveStationBaseArtwork(targetTrack);

      void fetchLiveRadioMetadata({
        streamUrl: targetTrack.streamUrl,
        stationName: targetTrack.radioStation?.name || targetTrack.title,
        bbcServiceId: targetTrack.radioStation?.bbcServiceId,
        forceProbe: true,
      }).then((payload) => {
        if (payload && currentTrackRef.current.id === targetTrack.id) {
          applyRadioMetadataPayload(currentTrackRef.current, payload, {
            immediate: true,
          });
        }
      });

      const unsubscribe = subscribeToLiveRadioMetadata(
        {
          streamUrl: targetTrack.streamUrl,
          stationName: targetTrack.radioStation?.name || targetTrack.title,
          bbcServiceId: targetTrack.radioStation?.bbcServiceId,
        },
        (payload) => {
          if (currentTrackRef.current.id === targetTrack.id) {
            applyRadioMetadataPayload(currentTrackRef.current, payload);
          }
        }
      );

      const fallbackInterval = window.setInterval(() => {
        if (document.visibilityState === 'hidden') return;
        const active = currentTrackRef.current;
        if (active.id !== targetTrack.id || !active.isLiveRadio) return;
        void fetchLiveRadioMetadata({
          streamUrl: active.streamUrl,
          stationName: active.radioStation?.name || active.title,
          bbcServiceId: active.radioStation?.bbcServiceId,
          forceProbe: true,
        }).then((payload) => {
          if (payload && currentTrackRef.current.id === targetTrack.id) {
            applyRadioMetadataPayload(currentTrackRef.current, payload);
          }
        });
      }, 30000);

      return () => {
        unsubscribe();
        window.clearInterval(fallbackInterval);
        if (liveMetaDebounceRef.current !== null) {
          window.clearTimeout(liveMetaDebounceRef.current);
          liveMetaDebounceRef.current = null;
        }
      };
    }

    if (
      currentTrack.id !== IDLE_EMPTY_TRACK_ID &&
      !currentTrack.isLiveRadio &&
      (currentTrack.source === 'local' ||
        currentTrack.source === 'upnp' ||
        currentTrack.source === 'spotify')
    ) {
      void enrichActiveRadioOrTrack(currentTrack);
    }

    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack.id, currentTrack.spotifyUri, currentTrack.radioStation?.bbcServiceId, isPlaying]);

  // Fetch calibrated track audio profile (tempo, loudnessDb, acousticness, optional Spotify timeline)
  // for all streaming sources so VU meters & visualizers accurately match the track when DRM/CORS blocks PCM.
  useEffect(() => {
    const isStreamingSource =
      currentTrack.source === 'spotify' ||
      currentTrack.source === 'mixcloud' ||
      currentTrack.source === 'soundcloud' ||
      currentTrack.source === 'youtube-music' ||
      currentTrack.source === 'apple-music' ||
      currentTrack.source === 'deezer' ||
      currentTrack.source === 'amazon-music' ||
      currentTrack.source === 'radio' ||
      Boolean(currentTrack.isLiveRadio);

    if (!isStreamingSource) return;

    const resolvedKey = getTrackAudioProfileKey(currentTrack);

    if (currentTrack.audioProfile?.trackKey === resolvedKey) {
      return;
    }

    let cancelled = false;
    const targetTrackId = currentTrack.id;
    const trackSnapshot = currentTrack;

    void fetchTrackAudioProfile(trackSnapshot, (enrichedProfile) => {
      if (cancelled) return;
      if (currentTrackRef.current.id !== targetTrackId) return;
      patchTrackInQueue(targetTrackId, { audioProfile: enrichedProfile });
    }).then((audioProfile) => {
      if (cancelled) return;
      if (currentTrackRef.current.id !== targetTrackId) return;
      patchTrackInQueue(targetTrackId, { audioProfile });
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentTrack.id,
    currentTrack.source,
    currentTrack.isLiveRadio,
    currentTrack.spotifyId,
    currentTrack.spotifyUri,
    currentTrack.liveTrackTitle,
    currentTrack.liveTrackArtist,
    currentTrack.title,
    currentTrack.artist,
  ]);

  const maybeScrobbleTrack = useCallback((track: Track | undefined | null) => {
    if (!track || !track.id || track.id === IDLE_EMPTY_TRACK.id || track.isLiveRadio) {
      return;
    }
    if (scrobbledTrackIdRef.current === track.id) {
      return;
    }
    scrobbledTrackIdRef.current = track.id;
    void scrobbleTrack({
      title: track.title,
      artist: track.artist,
      album: track.album,
      durationSeconds: track.duration > 0 ? Math.round(track.duration) : undefined,
    });
  }, []);
  maybeScrobbleTrackRef.current = maybeScrobbleTrack;

  useEffect(() => {
    scrobbledTrackIdRef.current = null;
  }, [currentTrack.id]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('[data-verlune-homepage="true"]')) {
        return;
      }
      if (event.key !== '?' || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      setIsShortcutsOpen((prev) => !prev);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const loadAndPlayIndex = useCallback(
    async (
      nextIndex: number,
      nextQueue: Track[],
      autoPlay: boolean,
      seekStart = 0,
      options?: { isInitialRestore?: boolean; isInitialAutoplay?: boolean }
    ) => {
      const manager = managerRef.current;
      const track = nextQueue[nextIndex];
      if (!manager || !track) return;

      if (autoPlay && !options?.isInitialRestore && !options?.isInitialAutoplay) {
        hasUserInitiatedPlaybackRef.current = true;
        pendingAutoplayUnlockRef.current = null;
        // Unlock Web Audio synchronously within the user click gesture before any await
        const needsWebAudio = Boolean(
          !track.isLiveRadio && !track.objectUrl && !track.streamUrl && track.source === 'local'
        );
        manager.prepareForUserGesture(track.source, needsWebAudio);
      }

      const loadId = ++trackLoadIdRef.current;
      const requestId = ++playbackRequestIdRef.current;

      setCurrentIndex(nextIndex);
      playbackTimeStore.reset(seekStart);
      setDuration(track.duration);

      if (track.source === 'spotify' && autoPlay && spotifyRestorePromiseRef.current) {
        try {
          await spotifyRestorePromiseRef.current;
        } catch {
          // Proceed even if background restore did not find a session
        }
        if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) return;
      }

      const needsOfflineResolution =
        !track.isLiveRadio &&
        track.source !== 'spotify' &&
        track.source !== 'mixcloud' &&
        track.source !== 'soundcloud' &&
        track.source !== 'youtube-music' &&
        pinnedTrackIdsRef.current.has(track.id);
      const playableTrack = needsOfflineResolution
        ? await resolvePlayableOfflineTrack(track)
        : track;
      if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) return;

      await manager.loadTrack(playableTrack, {
        onTimeUpdate: (time) => {
          if (trackLoadIdRef.current === loadId) {
            playbackTimeStore.set(time);
            if (track.duration > 0 && time >= track.duration * 0.5) {
              maybeScrobbleTrack(track);
            }
          }
        },
        onDurationChange: (dur) => {
          if (trackLoadIdRef.current === loadId) {
            setDuration(dur);
          }
        },
        onEnded: () => {
          if (trackLoadIdRef.current === loadId) {
            maybeScrobbleTrack(track);
            handleNextRef.current();
          }
        },
        onError: (msg) => {
          if (trackLoadIdRef.current === loadId) {
            setIsPlaying(false);
            debugLogger.error('playback', `Playback:${track.source}`, msg, undefined, {
              trackTitle: track.title,
              artist: track.artist,
              source: track.source,
            });
            showToast(msg);
          }
        },
        onPlayStateChange: (playing) => {
          if (trackLoadIdRef.current === loadId && !isLeadInPendingRef.current) {
            setIsPlaying(playing);
          }
        },
        onMetadataUpdate: (patch) => {
          if (trackLoadIdRef.current === loadId) {
            if (track.isLiveRadio && (patch.liveTrackTitle || patch.liveMetadataKind)) {
              applyRadioMetadataPayload(currentTrackRef.current, {
                kind: patch.liveMetadataKind || 'track',
                title: patch.liveTrackTitle,
                artist: patch.liveTrackArtist,
                showName: patch.liveShowName,
                presenter: patch.livePresenter,
                source:
                  (patch.liveMetadataSource as LiveRadioMetadataPayload['source']) ||
                  'hls-id3',
                updatedAt: patch.liveMetadataUpdatedAt || new Date().toISOString(),
              });
            } else {
              patchTrackInQueue(track.id, patch);
            }
            if (typeof patch.duration === 'number' && patch.duration > 0) {
              setDuration(patch.duration);
            }
          }
        },
      });

      if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) return;

      const isWidgetOrDrmSource =
        track.source === 'spotify' ||
        track.source === 'mixcloud' ||
        track.source === 'soundcloud' ||
        track.source === 'youtube-music';
      const wasCasting = Boolean(castManagerRef.current?.getStatus().isConnected);
      if (wasCasting && isWidgetOrDrmSource && castManagerRef.current) {
        castManagerRef.current.disconnectSession(true);
        setActiveOutputId((prev) =>
          prev === 'google-cast-active-session' ? OUTPUT_DEVICES[0].id : prev
        );
        showToast(
          track.source === 'spotify'
            ? 'Stopped Google Cast for Spotify DRM — use Spotify Connect or Chrome Cast Tab'
            : 'Stopped Google Cast — Mixcloud, SoundCloud & YouTube widgets play in browser or via Chrome Cast Tab'
        );
      }
      const castMgr = castManagerRef.current;
      const isCasting =
        !isWidgetOrDrmSource && Boolean(castMgr?.getStatus().isConnected);
      const isFallbackRemoteCast =
        isCasting && Boolean(castMgr?.isUsingFallbackRemotePlayback());
      const lanCastDev = !isWidgetOrDrmSource
        ? getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)
        : null;
      const shouldMuteLocalOutput =
        (isCasting && !isFallbackRemoteCast) ||
        Boolean(lanCastDev) ||
        airPlayController.getStatus().isActive;
      const isWasapiActive = manager.isWasapiActiveForCurrentTrack();
      if (
        autoPlay &&
        !options?.isInitialRestore &&
        !options?.isInitialAutoplay &&
        !shouldMuteLocalOutput &&
        !isWasapiActive &&
        (latestAudioVolRef.current.muted || latestAudioVolRef.current.volume <= 0.01)
      ) {
        const audibleVol =
          latestAudioVolRef.current.volume > 0.05 ? latestAudioVolRef.current.volume : 0.8;
        latestAudioVolRef.current = { volume: audibleVol, muted: false };
        setVolume(audibleVol);
        setMuted(false);
      }
      if (!isWasapiActive || shouldMuteLocalOutput) {
        manager.setVolume(
          latestAudioVolRef.current.volume,
          shouldMuteLocalOutput ? true : latestAudioVolRef.current.muted
        );
      }
      const trackIsSpoken =
        track.source === 'podcast' || track.source === 'audiobook' || Boolean(track.isSpokenWord);
      manager.setPlaybackRate(trackIsSpoken ? playbackSpeedRef.current : 1.0);
      if (seekStart > 0 && !track.isLiveRadio) {
        manager.seek(seekStart);
      }

      if (isCasting && castMgr) {
        void castMgr.loadAndCastTrack(track, {
          startTime: track.isLiveRadio ? 0 : seekStart,
          autoPlay,
        });
      } else if (
        autoPlay &&
        lanCastDev?.ipAddress &&
        track.streamUrl &&
        (track.streamUrl.startsWith('http://') || track.streamUrl.startsWith('https://'))
      ) {
        void fetch('/api/cast/play', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host: lanCastDev.ipAddress,
            port: lanCastDev.port || 8009,
            contentUrl: track.streamUrl,
            title: track.title,
            artist: track.artist,
            album: track.album,
            coverUrl: track.coverUrl,
            streamType: track.isLiveRadio ? 'LIVE' : 'BUFFERED',
            currentTime: track.isLiveRadio ? 0 : seekStart,
          }),
        }).catch(() => undefined);
      }

      if (autoPlay) {
        try {
          if (!options?.isInitialRestore) {
            if (!options?.isInitialAutoplay) {
              const needsWebAudio = Boolean(
                !playableTrack.isLiveRadio &&
                  !playableTrack.objectUrl &&
                  !playableTrack.streamUrl &&
                  playableTrack.source === 'local'
              );
              manager.prepareForUserGesture(track.source, needsWebAudio);
            }
            setIsPlaying(true);
            setLeadInPendingSync(true);
            const usesLocalFileMedia = Boolean(
              !playableTrack.isLiveRadio && (playableTrack.objectUrl || playableTrack.streamUrl)
            );
            const isWidgetOrDrm =
              track.source === 'spotify' ||
              track.source === 'mixcloud' ||
              track.source === 'soundcloud' ||
              track.source === 'youtube-music';
            const skipMutedLeadIn =
              track.isLiveRadio ||
              isWasapiActive ||
              (!isWidgetOrDrm && isMobileOrTabletDevice());
            if (skipMutedLeadIn) {
              // Play live radio, native WASAPI, and mobile native audio directly so sound is never trapped muted
              // and Windows system volume is never flashed muted on track start.
              if (!isWasapiActive || shouldMuteLocalOutput) {
                manager.setVolume(
                  latestAudioVolRef.current.volume,
                  shouldMuteLocalOutput ? true : latestAudioVolRef.current.muted
                );
              }
              await manager.play();
              if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
                if (trackLoadIdRef.current === loadId && managerRef.current === manager) {
                  setLeadInPendingSync(false);
                  manager.pause();
                }
                return;
              }
              const liveCastMgr = castManagerRef.current;
              const muteNow =
                (Boolean(liveCastMgr?.getStatus().isConnected) &&
                  !liveCastMgr?.isUsingFallbackRemotePlayback()) ||
                Boolean(getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)) ||
                airPlayController.getStatus().isActive;
              if (!isWasapiActive || muteNow) {
                manager.setVolume(
                  latestAudioVolRef.current.volume,
                  muteNow ? true : latestAudioVolRef.current.muted
                );
              }
              setLeadInPendingSync(false);
            } else if (usesLocalFileMedia) {
              // Start buffering/playing immediately under user gesture while muted, then unmute 0.7s after animation starts
              const leadInStart = performance.now();
              manager.setVolume(latestAudioVolRef.current.volume, true);
              await manager.play();
              if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
                if (trackLoadIdRef.current === loadId && managerRef.current === manager) {
                  setLeadInPendingSync(false);
                  manager.pause();
                }
                return;
              }
              const remainingMs = Math.max(0, 700 - (performance.now() - leadInStart));
              if (remainingMs > 0) {
                await new Promise((resolve) => setTimeout(resolve, remainingMs));
              }
              if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
                if (trackLoadIdRef.current === loadId && managerRef.current === manager) {
                  setLeadInPendingSync(false);
                  manager.pause();
                }
                return;
              }
              const liveCastMgr = castManagerRef.current;
              const muteNow =
                (Boolean(liveCastMgr?.getStatus().isConnected) &&
                  !liveCastMgr?.isUsingFallbackRemotePlayback()) ||
                Boolean(getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)) ||
                airPlayController.getStatus().isActive;
              manager.setVolume(
                latestAudioVolRef.current.volume,
                muteNow ? true : latestAudioVolRef.current.muted
              );
              setLeadInPendingSync(false);
            } else if (
              track.source === 'spotify' ||
              track.source === 'mixcloud' ||
              track.source === 'soundcloud' ||
              track.source === 'youtube-music'
            ) {
              await manager.play();
              setLeadInPendingSync(false);
            } else {
              await new Promise((resolve) => setTimeout(resolve, 700));
              if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
                setLeadInPendingSync(false);
                return;
              }
              await manager.play();
              setLeadInPendingSync(false);
            }
          } else {
            setLeadInPendingSync(false);
            await manager.play();
          }
          if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) return;
          pendingAutoplayUnlockRef.current = null;
          setLeadInPendingSync(false);
          const phaseAfterPlay = connectionStatusStore.getSnapshot().activePhase;
          const isPlaybackBlockedOrFailed =
            phaseAfterPlay === 'audio-blocked' ||
            phaseAfterPlay === 'error' ||
            phaseAfterPlay === 'no-credentials' ||
            phaseAfterPlay === 'auth-expired' ||
            phaseAfterPlay === 'no-device';
          setIsPlaying(!isPlaybackBlockedOrFailed);
          if (!isPlaybackBlockedOrFailed) {
            const updatedRecent = pbRef.current?.recordRecentPlayback(track, seekStart, nextQueue);
            if (updatedRecent) setRecentItems(updatedRecent);
            const updatedHist = await pbRef.current?.recordHistory(track);
            if (updatedHist) setListeningHistory(updatedHist);
          }
        } catch (err) {
          if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) return;
          const liveCastMgr = castManagerRef.current;
          const muteNow =
            (Boolean(liveCastMgr?.getStatus().isConnected) &&
              !liveCastMgr?.isUsingFallbackRemotePlayback()) ||
            Boolean(getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)) ||
            airPlayController.getStatus().isActive;
          manager.setVolume(
            latestAudioVolRef.current.volume,
            muteNow ? true : latestAudioVolRef.current.muted
          );
          setLeadInPendingSync(false);
          setIsPlaying(false);
          if (options?.isInitialRestore) {
            showToast(`Restored "${track.title}" — press Play to resume`);
          } else if (options?.isInitialAutoplay) {
            pendingAutoplayUnlockRef.current = track;
            showToast(
              `Top ${getCountryName(countryCodeRef.current)} station "${track.title}" ready — tap anywhere to play`
            );
          } else if (err instanceof Error && err.message) {
            debugLogger.error('playback', `Playback:${track.source}`, err.message, err, {
              trackTitle: track.title,
              source: track.source,
            });
            showToast(err.message);
          }
        }
      } else {
        setLeadInPendingSync(false);
        setIsPlaying(false);
      }
    },
    [getLanCastDevice, patchTrackInQueue, resolvePlayableOfflineTrack, setLeadInPendingSync, showToast]
  );
  loadAndPlayIndexRef.current = loadAndPlayIndex;

  useEffect(() => {
    const startQueue = sanitizeRestoredQueue(initialPlayback?.queue);
    if (startQueue.length === 0) return;
    const startIndex = Math.min(
      Math.max(0, initialPlayback?.currentIndex ?? 0),
      startQueue.length - 1
    );
    const startSeek = initialPlayback?.currentTime ?? 0;
    const shouldAutoResume = false;

    void loadAndPlayIndex(startIndex, startQueue, shouldAutoResume, startSeek, {
      isInitialRestore: Boolean(initialPlayback),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const {
    handleNext,
    handlePrev,
    handleTogglePlay,
    handleSeek,
    handleSkipBackward,
    handleSkipForward,
    handleVolumeChange,
    handleToggleMute,
  } = usePlaybackEngine({
    managerRef,
    pbRef,
    castManagerRef,
    playbackRequestIdRef,
    hasUserInitiatedPlaybackRef,
    pendingAutoplayUnlockRef,
    latestAudioVolRef,
    latestSnapshotRef,
    activeOutputIdRef,
    allOutputDevicesRef,
    handleNextRef,
    queue,
    currentIndex,
    currentTrack,
    isPlaying,
    duration,
    volume,
    muted,
    shuffle,
    repeat,
    canAccessDiagnostics,
    setIsPlaying,
    setActiveOutputId,
    setLeadInPendingSync,
    setRecentItems,
    setListeningHistory,
    setIsDiagnosticsOpen,
    setIsShortcutsOpen,
    setIsCommandPaletteOpen,
    setIsSidebarExpanded,
    setIsKioskOpen,
    setIsQueueOpen,
    getLanCastDevice,
    applyOutputVolume,
    loadAndPlayIndex,
    showToast,
  });

  const isCurrentTrackSpokenWord =
    currentTrack.source === 'podcast' ||
    currentTrack.source === 'audiobook' ||
    Boolean(currentTrack.isSpokenWord);

  const handleChangePlaybackSpeed = useCallback(
    (rate: number) => {
      const clamped = Math.max(0.8, Math.min(2.0, Number(rate.toFixed(2))));
      savePlaybackSpeed(clamped);
      setPlaybackSpeed(clamped);
      if (isCurrentTrackSpokenWord) {
        managerRef.current?.setPlaybackRate(clamped);
      }
      showToast(
        `Playback speed set to ${clamped.toFixed(clamped % 1 === 0 ? 1 : 2).replace(/0$/, '')}×`
      );
    },
    [isCurrentTrackSpokenWord, showToast]
  );

  const handleCyclePlaybackSpeed = useCallback(() => {
    const idx = PLAYBACK_SPEED_STEPS.findIndex(
      (step) => Math.abs(step - playbackSpeedRef.current) < 0.02
    );
    const nextIdx = idx >= 0 ? (idx + 1) % PLAYBACK_SPEED_STEPS.length : 1;
    handleChangePlaybackSpeed(PLAYBACK_SPEED_STEPS[nextIdx]);
  }, [handleChangePlaybackSpeed]);

  // Keep audio playbackRate matched to spoken-word speed (1.0x for music tracks)
  useEffect(() => {
    managerRef.current?.setPlaybackRate(isCurrentTrackSpokenWord ? playbackSpeed : 1.0);
  }, [currentTrack.id, isCurrentTrackSpokenWord, playbackSpeed]);

  const handleSleepTimerExpire = useCallback(() => {
    if (isPlaying) {
      void handleTogglePlay();
    }
  }, [handleTogglePlay, isPlaying]);

  const {
    sleepTimerMode,
    sleepTimerLabel,
    setSleepTimerMinutes,
    setSleepTimerEndOfTrack,
    cancelSleepTimer,
  } = useSleepTimer({
    isPlaying,
    currentTrackId: currentTrack.id,
    onExpire: handleSleepTimerExpire,
    showToast,
  });

  // Persist per-episode / audiobook resume position & sync Audiobookshelf progress
  useEffect(() => {
    if (!isCurrentTrackSpokenWord || currentTrack.id === IDLE_EMPTY_TRACK_ID) return;

    const persistNow = (syncRemote: boolean) => {
      const pos = playbackTimeStore.getSnapshot();
      const total = Math.max(duration || 0, currentTrack.duration || 0);
      if (pos > 1) {
        saveSpokenResumeProgress(currentTrack.id, pos, total);
      }
      if (
        syncRemote &&
        currentTrack.audiobookshelfItemId &&
        absSessionRef.current &&
        pos > 1
      ) {
        void syncAudiobookshelfProgress(
          absSessionRef.current.sessionId,
          currentTrack.audiobookshelfItemId,
          pos,
          total
        ).catch(() => undefined);
      }
    };

    if (!isPlaying) {
      persistNow(true);
      return;
    }

    let ticks = 0;
    const interval = window.setInterval(() => {
      ticks += 1;
      persistNow(ticks % 3 === 0);
    }, 5000);

    return () => {
      window.clearInterval(interval);
      persistNow(true);
    };
  }, [
    currentTrack.audiobookshelfItemId,
    currentTrack.duration,
    currentTrack.id,
    duration,
    isCurrentTrackSpokenWord,
    isPlaying,
  ]);

  const handleSelectCuratedRadioPack = useCallback(
    (packId: string) => {
      const pack = CURATED_RADIO_PACKS.find((p) => p.id === packId);
      if (!pack) return;
      setCountryCode(pack.countryCode);
      setRadioFilters({
        query: pack.query,
        tag: pack.tag,
        minBitrate: pack.minBitrate,
        codec: 'ALL',
        sortBy: pack.sortBy,
      });
      navigateToTab('live-radio');
      showToast(`Loaded "${pack.title}" curated radio pack`);
    },
    [navigateToTab, setCountryCode, setRadioFilters, showToast]
  );

  // Bridge native Electron desktop global media keys & system tray mini-player
  useEffect(() => {
    return subscribeDesktopMediaCommands((command) => {
      if (command === 'toggle-play') {
        void handleTogglePlay();
      } else if (command === 'pause') {
        if (isPlaying) void handleTogglePlay();
      } else if (command === 'next') {
        handleNext();
      } else if (command === 'previous') {
        handlePrev();
      } else if (command === 'toggle-kiosk') {
        setIsKioskOpen((prev) => !prev);
      } else if (command === 'volume-up') {
        handleVolumeChange(Math.min(1, Number((volume + 0.05).toFixed(2))));
      } else if (command === 'volume-down') {
        handleVolumeChange(Math.max(0, Number((volume - 0.05).toFixed(2))));
      } else if (command === 'toggle-mute') {
        handleToggleMute();
      }
    });
  }, [handleNext, handlePrev, handleToggleMute, handleTogglePlay, handleVolumeChange, isPlaying, volume]);

  useEffect(() => {
    const isLive = Boolean(currentTrack.isLiveRadio || currentTrack.source === 'radio');
    const title = isLive
      ? currentTrack.liveTrackTitle || currentTrack.liveShowName || currentTrack.title
      : currentTrack.title;
    const artist = isLive
      ? currentTrack.liveTrackArtist || currentTrack.radioStation?.name || currentTrack.artist
      : currentTrack.artist;
    syncDesktopNowPlaying({
      title: currentTrack.id === IDLE_EMPTY_TRACK_ID ? 'Verlune' : title,
      artist: currentTrack.id === IDLE_EMPTY_TRACK_ID ? 'Ready to play' : artist,
      isPlaying,
    });
  }, [
    currentTrack.artist,
    currentTrack.id,
    currentTrack.isLiveRadio,
    currentTrack.liveShowName,
    currentTrack.liveTrackArtist,
    currentTrack.liveTrackTitle,
    currentTrack.radioStation?.name,
    currentTrack.source,
    currentTrack.title,
    isPlaying,
  ]);

  const handlePlayTrack = useCallback(
    (track: Track, seekStart = 0) => {
      const needsWebAudio = Boolean(
        !track.isLiveRadio && !track.objectUrl && !track.streamUrl && track.source === 'local'
      );
      managerRef.current?.prepareForUserGesture(track.source, needsWebAudio);
      const prepared = applyQualityToTrack(
        track,
        track.selectedQualityId ?? settings.preferredStreamingQuality
      );
      const existingIdx = queue.findIndex((item) => item.id === prepared.id);
      if (existingIdx >= 0) {
        const updatedQueue = queue.map((item, idx) => (idx === existingIdx ? prepared : item));
        setQueue(updatedQueue);
        void loadAndPlayIndex(existingIdx, updatedQueue, true, seekStart);
      } else {
        const nextQueue = [...queue];
        const insertAt = currentIndex + 1;
        nextQueue.splice(insertAt, 0, prepared);
        setQueue(nextQueue);
        void loadAndPlayIndex(insertAt, nextQueue, true, seekStart);
      }
    },
    [currentIndex, loadAndPlayIndex, queue, settings.preferredStreamingQuality]
  );
  handlePlayTrackRef.current = handlePlayTrack;

  const handleMobileNext = useCallback(() => {
    if (currentTrack.isLiveRadio) {
      const currentUuid = currentTrack.radioStation?.stationuuid;
      const inFavorites = Boolean(
        currentUuid && favoriteStations.some((s) => s.stationuuid === currentUuid)
      );
      const pool: RadioStation[] =
        inFavorites && favoriteStations.length > 1
          ? favoriteStations
          : radioStations.length > 0
            ? radioStations
            : favoriteStations;
      if (pool.length === 0) return;
      const idx = currentUuid ? pool.findIndex((s) => s.stationuuid === currentUuid) : -1;
      const nextStation = pool[(idx + 1) % pool.length];
      if (nextStation) {
        handlePlayTrack(stationToTrack(nextStation, settings.preferredStreamingQuality));
      }
      return;
    }
    handleNext();
  }, [
    currentTrack.isLiveRadio,
    currentTrack.radioStation?.stationuuid,
    favoriteStations,
    handleNext,
    handlePlayTrack,
    radioStations,
    settings.preferredStreamingQuality,
  ]);

  const handleMobilePrev = useCallback(() => {
    if (currentTrack.isLiveRadio) {
      const currentUuid = currentTrack.radioStation?.stationuuid;
      const inFavorites = Boolean(
        currentUuid && favoriteStations.some((s) => s.stationuuid === currentUuid)
      );
      const pool: RadioStation[] =
        inFavorites && favoriteStations.length > 1
          ? favoriteStations
          : radioStations.length > 0
            ? radioStations
            : favoriteStations;
      if (pool.length === 0) return;
      const idx = currentUuid ? pool.findIndex((s) => s.stationuuid === currentUuid) : 0;
      const prevStation = pool[(idx - 1 + pool.length) % pool.length];
      if (prevStation) {
        handlePlayTrack(stationToTrack(prevStation, settings.preferredStreamingQuality));
      }
      return;
    }
    handlePrev();
  }, [
    currentTrack.isLiveRadio,
    currentTrack.radioStation?.stationuuid,
    favoriteStations,
    handlePlayTrack,
    handlePrev,
    radioStations,
    settings.preferredStreamingQuality,
  ]);

  const handleAddToQueue = useCallback(
    (track: Track) => {
      const prepared = applyQualityToTrack(track, track.selectedQualityId ?? settings.preferredStreamingQuality);
      setQueue((prev) => [...prev, prepared]);
      showToast(`Added "${prepared.title}" to Up Next`);
    },
    [settings.preferredStreamingQuality, showToast]
  );

  const handlePlayAlbum = useCallback(
    (albumTracks: Track[], startIndex = 0) => {
      if (albumTracks.length === 0) return;
      const safeStart = Math.max(0, Math.min(startIndex, albumTracks.length - 1));
      managerRef.current?.prepareForUserGesture(albumTracks[safeStart]?.source);
      const preparedTracks = albumTracks.map((t) =>
        applyQualityToTrack(t, t.selectedQualityId ?? settings.preferredStreamingQuality)
      );
      setQueue(preparedTracks);
      void loadAndPlayIndex(safeStart, preparedTracks, true, 0);
      const collectionLabel =
        preparedTracks[0].collectionTitle || preparedTracks[0].album || preparedTracks[0].title;
      showToast(
        `Playing "${collectionLabel}" (${preparedTracks.length} tracks)`
      );
    },
    [loadAndPlayIndex, settings.preferredStreamingQuality, showToast]
  );

  const handlePlaySpotifyContext = useCallback(
    (context: {
      uri: string;
      title: string;
      subtitle: string;
      coverUrl: string;
      type: 'playlist' | 'album' | 'artist';
      startOffsetUri?: string;
    }) => {
      managerRef.current?.prepareForUserGesture('spotify');
      const bestOption = PROVIDER_QUALITY_OPTIONS.spotify[0];
      const contextTrack: Track = applyQualityToTrack(
        {
          id: `spotify-context-${context.uri}-${Date.now()}`,
          title: context.title,
          artist: context.subtitle || 'Spotify',
          album: context.title,
          duration: 210,
          coverUrl: context.coverUrl,
          coverResolution: context.coverUrl ? '640×640' : undefined,
          coverSource: 'Spotify Catalog',
          palette: {
            primary: '#1DB954',
            secondary: '#062c18',
            tertiary: '#4ade80',
            glow: 'rgba(29, 185, 84, 0.44)',
          },
          source: 'spotify',
          qualityBadge: bestOption.badge,
          sampleRate: bestOption.sampleRate,
          bitDepth: bestOption.bitDepth,
          format: bestOption.format,
          bitrateKbps: bestOption.bitrateKbps,
          selectedQualityId: 'best',
          availableQualities: PROVIDER_QUALITY_OPTIONS.spotify,
          lrcLyrics: '',
          spotifyContextUri: context.uri,
          spotifyContextTitle: context.title,
          spotifyContextType: context.type,
          collectionKey: `spotify:${context.uri}`,
          collectionType: context.type,
          collectionTitle: context.title,
          collectionSubtitle: context.subtitle || 'Spotify',
          collectionCoverUrl: context.coverUrl,
          spotifyUri: context.startOffsetUri,
        },
        settings.preferredStreamingQuality
      );
      setQueue([contextTrack]);
      void loadAndPlayIndex(0, [contextTrack], true, 0);
      showToast(`Streaming ${context.type} "${context.title}" on Spotify`);
    },
    [loadAndPlayIndex, settings.preferredStreamingQuality, showToast]
  );

  const handleResumeRecentItem = useCallback(
    async (item: RecentPlaybackItem) => {
      // Unlock audio synchronously within the tap gesture BEFORE any async Spotify/network lookup
      managerRef.current?.prepareForUserGesture(item.track.source);
      const resolved = resolveTrackCollection(item.track, item);

      if (isSamePlaybackCollection(currentTrack, item.track, undefined, item)) {
        if (!isPlaying) {
          void handleTogglePlay();
        }
        return;
      }

      if (item.track.isLiveRadio) {
        handlePlayTrack(item.track, 0);
        return;
      }

      if (item.collectionTracks && item.collectionTracks.length > 0) {
        const startIdx = Math.max(
          0,
          item.collectionTracks.findIndex((t) => t.id === item.track.id)
        );
        handlePlayAlbum(item.collectionTracks, startIdx);
        return;
      }

      if (item.track.spotifyContextUri) {
        handlePlaySpotifyContext({
          uri: item.track.spotifyContextUri,
          title: resolved?.title || item.track.spotifyContextTitle || item.track.album,
          subtitle: resolved?.subtitle || item.track.artist || 'Spotify',
          coverUrl: resolved?.coverUrl || item.track.coverUrl,
          type: item.track.spotifyContextType || 'playlist',
        });
        return;
      }

      if (item.track.source === 'spotify' && item.track.spotifyAlbumId) {
        const albumId = item.track.spotifyAlbumId;
        try {
          const full = await spotifyService.getAlbumTracks(albumId);
          if (full.tracks.length > 0) {
            const tagged = attachCollectionToTracks(full.tracks, {
              key: `spotify-album:${albumId}`,
              type: 'album',
              title: resolved?.title || item.track.album,
              subtitle: resolved?.subtitle || item.track.artist,
              coverUrl: resolved?.coverUrl || item.track.coverUrl,
              trackCount: full.tracks.length,
            });
            const startIdx = Math.max(
              0,
              tagged.findIndex(
                (t) => t.id === item.track.id || t.spotifyId === item.track.spotifyId
              )
            );
            handlePlayAlbum(tagged, startIdx);
            return;
          }
        } catch {
          // Fall back to direct Spotify album context playback
        }
        handlePlaySpotifyContext({
          uri: `spotify:album:${albumId}`,
          title: resolved?.title || item.track.album,
          subtitle: resolved?.subtitle || item.track.artist || 'Spotify',
          coverUrl: resolved?.coverUrl || item.track.coverUrl,
          type: 'album',
        });
        return;
      }

      if (resolved) {
        if (resolved.key.startsWith('saved-playlist:')) {
          const playlistId = resolved.key.slice('saved-playlist:'.length);
          const matchedPlaylist = savedPlaylists.find((p) => p.id === playlistId);
          if (matchedPlaylist && matchedPlaylist.tracks.length > 0) {
            const tagged = attachCollectionToTracks(matchedPlaylist.tracks, {
              key: resolved.key,
              type: 'playlist',
              title: matchedPlaylist.name,
              subtitle: 'Saved Playlist',
              coverUrl: matchedPlaylist.tracks[0]?.coverUrl,
              trackCount: matchedPlaylist.tracks.length,
            });
            const startIdx = Math.max(0, tagged.findIndex((t) => t.id === item.track.id));
            handlePlayAlbum(tagged, startIdx);
            return;
          }
        }

        const upnpAllTracks = upnpServers.flatMap((srv) =>
          srv.containers.flatMap((c) => c.tracks)
        );
        const candidatePool =
          item.track.source === 'upnp'
            ? upnpAllTracks
            : [...catalogTracks, ...upnpAllTracks];
        const matchedTracks = candidatePool.filter(
          (candidate) => resolveTrackCollection(candidate)?.key === resolved.key
        );
        if (matchedTracks.length > 0) {
          const startIdx = Math.max(
            0,
            matchedTracks.findIndex((t) => t.id === item.track.id)
          );
          handlePlayAlbum(matchedTracks, startIdx);
          return;
        }
      }

      handlePlayTrack(item.track, 0);
    },
    [
      catalogTracks,
      currentTrack,
      handlePlayAlbum,
      handlePlaySpotifyContext,
      handlePlayTrack,
      handleTogglePlay,
      isPlaying,
      savedPlaylists,
      upnpServers,
    ]
  );

  const handleQueueAlbum = useCallback(
    (albumTracks: Track[]) => {
      if (albumTracks.length === 0) return;
      const preparedTracks = albumTracks.map((t) =>
        applyQualityToTrack(t, t.selectedQualityId ?? settings.preferredStreamingQuality)
      );
      setQueue((prev) => [...prev, ...preparedTracks]);
      showToast(
        `Added album "${preparedTracks[0].album}" (${preparedTracks.length} tracks) to Up Next`
      );
    },
    [settings.preferredStreamingQuality, showToast]
  );

  const handleSelectTrackQuality = useCallback(
    (trackId: string, tier: StreamingQualityTier) => {
      const target = queue.find((t) => t.id === trackId);
      if (!target) return;
      const updated = applyQualityToTrack(target, tier);
      const streamChanged = updated.streamUrl !== target.streamUrl;
      const nextQueue = queue.map((t) => (t.id === trackId ? updated : t));
      setQueue(nextQueue);
      setCatalogTracks((prev) =>
        prev.map((t) => (t.id === trackId ? applyQualityToTrack(t, tier) : t))
      );

      const chosen = pickQualityOption(updated.availableQualities, tier);
      if (chosen) {
        showToast(`Quality set to ${chosen.label}`);
      }

      // Reload active stream seamlessly if quality points to a different stream URL or synth bandwidth
      if (target.id === currentTrack.id && (streamChanged || !target.objectUrl)) {
        const resumeAt = target.isLiveRadio ? 0 : playbackTimeStore.getSnapshot();
        void loadAndPlayIndex(currentIndex, nextQueue, isPlaying, resumeAt);
      }
    },
    [currentIndex, currentTrack.id, isPlaying, loadAndPlayIndex, queue, showToast]
  );

  const handleChangeProviderQuality = useCallback(
    (providerId: StreamingProviderId, tier: StreamingQualityTier) => {
      setStreamingProviders((prev) =>
        prev.map((p) => {
          if (p.id !== providerId) return p;
          const chosen = pickQualityOption(p.availableQualities, tier);
          return {
            ...p,
            selectedQuality: tier,
            qualitySpec: chosen
              ? `${formatQualityOptionSpec(chosen)} · ${chosen.label}`
              : p.qualitySpec,
          };
        })
      );
      setQueue((prev) =>
        prev.map((t) => (t.source === providerId ? applyQualityToTrack(t, tier) : t))
      );
      setCatalogTracks((prev) =>
        prev.map((t) => (t.source === providerId ? applyQualityToTrack(t, tier) : t))
      );
      showToast(`Updated ${providerId.replace('-', ' ')} quality to ${tier}`);
    },
    [showToast]
  );

  const handleUpdateSettings = useCallback(
    (patch: Partial<AudioSettings>) => {
      let normalizedPatch = patch;
      if (patch.theme !== undefined && patch.deckFinish === undefined) {
        normalizedPatch = {
          ...normalizedPatch,
          deckFinish: patch.theme === 'silver-hifi' ? 'silver' : 'black',
        };
      }
      if (normalizedPatch.visualizerSurface === 'strip-standard' || normalizedPatch.visualizerSurface === 'strip-cinema') {
        normalizedPatch = {
          ...normalizedPatch,
          visualizerSurface: 'strip-compact',
        };
      }
      if (normalizedPatch.visualizerSurface !== undefined && normalizedPatch.visualizerMode === undefined) {
        const curMode = activeVisualizerModeRef.current;
        if (
          normalizedPatch.visualizerSurface === 'deck-frame' &&
          (curMode === 'analog-vu' || curMode === 'linear-vu-optical')
        ) {
          normalizedPatch = { ...normalizedPatch, visualizerMode: 'ferrofluid' };
        }
      }

      if (normalizedPatch.visualizerSensitivity !== undefined) {
        const targetMode = normalizedPatch.visualizerMode ?? activeVisualizerModeRef.current;
        const key =
          targetMode === 'analog-vu' || targetMode === 'linear-vu-optical'
            ? 'vu'
            : 'eq';
        sensitivityByTypeRef.current[key] = normalizedPatch.visualizerSensitivity;
      }

      let nextSensitivityPatch: Partial<AudioSettings> = {};
      if (normalizedPatch.visualizerMode !== undefined) {
        activeVisualizerModeRef.current = normalizedPatch.visualizerMode;
        try {
          window.localStorage.setItem('lyssnup_visualizer_mode', normalizedPatch.visualizerMode);
        } catch {
          // Ignore storage errors
        }
        if (normalizedPatch.visualizerSensitivity === undefined) {
          nextSensitivityPatch = {
            visualizerSensitivity:
              normalizedPatch.visualizerMode === 'analog-vu' ||
              normalizedPatch.visualizerMode === 'linear-vu-optical'
                ? sensitivityByTypeRef.current.vu
                : sensitivityByTypeRef.current.eq,
          };
        }
      }

      if (normalizedPatch.visualizerSurface !== undefined) {
        try {
          window.localStorage.setItem(
            'lyssnup_visualizer_surface',
            normalizedPatch.visualizerSurface
          );
        } catch {
          // Ignore storage errors
        }
      }

      if (normalizedPatch.visualizerColorMode !== undefined) {
        try {
          window.localStorage.setItem(
            'lyssnup_visualizer_color_mode',
            normalizedPatch.visualizerColorMode
          );
        } catch {
          // Ignore storage errors
        }
      }

      if (normalizedPatch.keepScreenAwake !== undefined) {
        try {
          window.localStorage.setItem(
            'lyssnup_keep_screen_awake',
            normalizedPatch.keepScreenAwake
          );
        } catch {
          // Ignore storage errors
        }
      }

      if (normalizedPatch.deckModel !== undefined) {
        try {
          window.localStorage.setItem('lyssnup_deck_model', normalizedPatch.deckModel);
        } catch {
          // Ignore storage errors
        }
      }

      if (normalizedPatch.deckFinish !== undefined) {
        try {
          window.localStorage.setItem('lyssnup_deck_finish', normalizedPatch.deckFinish);
        } catch {
          // Ignore storage errors
        }
      }

      if (normalizedPatch.tonearmMovementEnabled !== undefined) {
        try {
          window.localStorage.setItem(
            'lyssnup_tonearm_movement',
            String(normalizedPatch.tonearmMovementEnabled)
          );
        } catch {
          // Ignore storage errors
        }
      }

      if (normalizedPatch.upnpBridgeUrl !== undefined) {
        const rawUrl = normalizedPatch.upnpBridgeUrl;
        if (urlContainsEmbeddedToken(rawUrl)) {
          const resolved = resolveAndAttachBridgeConnection(authUser?.id ?? null, rawUrl, {
            autoCreate: true,
          });
          normalizedPatch = {
            ...normalizedPatch,
            upnpBridgeUrl: resolved.isValid
              ? resolved.cleanUrl
              : stripBridgeTokenFromUrl(rawUrl),
          };
          managerRef.current?.upnpAdapter.updateBridgeUrl(normalizedPatch.upnpBridgeUrl!);
          setBridgeCredentialVersion((v) => v + 1);
          if (authUser?.id && resolved.credential) {
            void pbRef.current?.saveBridgeCredential(resolved.credential);
          }
        }
      }

      setSettings((prev) => ({ ...prev, ...normalizedPatch, ...nextSensitivityPatch }));
      if (patch.preferredStreamingQuality) {
        const nextTier = patch.preferredStreamingQuality;
        setStreamingProviders((prev) =>
          prev.map((p) => {
            const chosen = pickQualityOption(p.availableQualities, nextTier);
            return {
              ...p,
              selectedQuality: nextTier,
              qualitySpec: chosen
                ? `${formatQualityOptionSpec(chosen)} · ${chosen.label}`
                : p.qualitySpec,
            };
          })
        );
        setQueue((prev) => prev.map((t) => applyQualityToTrack(t, nextTier)));
        setCatalogTracks((prev) => prev.map((t) => applyQualityToTrack(t, nextTier)));
      }
    },
    [authUser?.id]
  );

  const handleApplyFeaturedPreset = useCallback(
    (presetId: string) => {
      const rig = CURATED_DECK_PRESETS.find((p) => p.id === presetId);
      if (!rig) return;
      handleUpdateSettings(rig.settings);
      showToast(`Applied "${rig.name}" rig preset`);
    },
    [handleUpdateSettings, showToast]
  );

  const handleCopyCurrentPresetUrl = useCallback(() => {
    const shareUrl = buildShareableCurrentSetupUrl(settings);
    void navigator.clipboard
      .writeText(shareUrl)
      .then(() => {
        showToast('Copied shareable link for your current deck & theme setup');
      })
      .catch(() => {
        showToast('Unable to access clipboard');
      });
  }, [settings, showToast]);

  // Apply shareable theme/deck preset from URL query string on first load
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const parsed = parsePresetFromUrl(window.location.search);
    if (!parsed) return;
    handleUpdateSettings(parsed.patch);
    showToast(`Applied shared preset "${parsed.name}"`);
    try {
      const cleanUrl = new URL(window.location.href);
      ['preset', 'theme', 'deck', 'finish', 'viz', 'surface', 'vcolor', 'presetName'].forEach(
        (key) => cleanUrl.searchParams.delete(key)
      );
      window.history.replaceState(null, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
    } catch {
      // Ignore history errors
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleVisualizerModeChange = useCallback((mode: VisualizerMode) => {
    activeVisualizerModeRef.current = mode;
    const nextSensitivity =
      mode === 'analog-vu' || mode === 'linear-vu-optical'
        ? sensitivityByTypeRef.current.vu
        : sensitivityByTypeRef.current.eq;
    setSettings((prev) =>
      prev.visualizerMode === mode && prev.visualizerSensitivity === nextSensitivity
        ? prev
        : { ...prev, visualizerMode: mode, visualizerSensitivity: nextSensitivity }
    );
  }, []);

  const handleUpdateTrackLrc = useCallback((trackId: string, lrc: string) => {
    setQueue((prev) =>
      prev.map((t) => (t.id === trackId ? { ...t, lrcLyrics: lrc } : t))
    );
    setCatalogTracks((prev) =>
      prev.map((t) => (t.id === trackId ? { ...t, lrcLyrics: lrc } : t))
    );
  }, []);

  const handleMoveQueueItem = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (
        fromIndex <= currentIndex ||
        toIndex <= currentIndex ||
        fromIndex < 0 ||
        toIndex >= queue.length
      ) {
        return;
      }
      setQueue((prev) => {
        const copy = [...prev];
        const [moved] = copy.splice(fromIndex, 1);
        copy.splice(toIndex, 0, moved);
        return copy;
      });
    },
    [currentIndex, queue.length]
  );

  const handleRemoveQueueItem = useCallback(
    (index: number) => {
      if (index === currentIndex) return;
      setQueue((prev) => prev.filter((_, i) => i !== index));
      if (index < currentIndex) {
        setCurrentIndex((prev) => Math.max(0, prev - 1));
      }
    },
    [currentIndex]
  );

  const handleClearUpcoming = useCallback(() => {
    setQueue((prev) => prev.slice(0, currentIndex + 1));
  }, [currentIndex]);

  const handleLoadPlaylist = useCallback(
    (playlist: SavedPlaylist) => {
      if (playlist.tracks.length === 0) return;
      const taggedTracks = attachCollectionToTracks(playlist.tracks, {
        key: `saved-playlist:${playlist.id}`,
        type: 'playlist',
        title: playlist.name,
        subtitle: 'Saved Playlist',
        coverUrl: playlist.tracks[0]?.coverUrl,
        trackCount: playlist.tracks.length,
      });
      setQueue(taggedTracks);
      void loadAndPlayIndex(0, taggedTracks, true);
      showToast(`Loaded "${playlist.name}"`);
    },
    [loadAndPlayIndex, showToast]
  );

  const {
    fileInputRef,
    folderInputRef,
    isDraggingFile,
    folderImportSummary,
    isImportingFolder,
    scanProgress,
    pauseScan,
    resumeScan,
    cancelScan,
    savedFolderHandles,
    connectedFolderIds,
    reconnectingFolderId,
    handleIngestAudioFiles,
    triggerFilePicker,
    handleMountPersistentFolder,
    handleReconnectSavedFolder,
    handleRemoveSavedFolder,
  } = useLibraryImport({
    queue,
    isPlaying,
    setQueue,
    setCatalogTracks,
    setUpnpServers,
    patchTracksByIds,
    loadAndPlayIndex,
    enrichActiveRadioOrTrack,
    showToast,
  });

  useEffect(() => {
    debugLogger.setContextProvider(() => {
      const activeOutput = allOutputDevices.find((d) => d.id === activeOutputId);
      return {
        theme: settings.theme ?? 'default',
        activeTrackSummary: `${currentTrack.title} — ${currentTrack.artist} (${currentTrack.source})`,
        activeOutputSummary: activeOutput ? `${activeOutput.name} (${activeOutput.protocol})` : activeOutputId,
        pocketbaseOnline,
        spotifyConnected: Boolean(spotifyUser),
        castConnected: castStatus.isConnected,
        upnpStatus: upnpSocketStatus,
      };
    });
    return () => debugLogger.setContextProvider(null);
  }, [
    activeOutputId,
    allOutputDevices,
    castStatus.isConnected,
    currentTrack.artist,
    currentTrack.source,
    currentTrack.title,
    pocketbaseOnline,
    settings.theme,
    spotifyUser,
    upnpSocketStatus,
  ]);

  // Sync active source, output routing target, and Spotify authentication state into connectionStatusStore
  useEffect(() => {
    connectionStatusStore.setActiveSource(currentTrack.source);
  }, [currentTrack.source]);

  useEffect(() => {
    if (castStatus.isConnected) {
      connectionStatusStore.setOutputTarget(castStatus.deviceName || 'Chromecast', true);
      return;
    }
    if (airPlayController.getStatus().isActive) {
      connectionStatusStore.setOutputTarget('AirPlay Speaker', true);
      return;
    }
    const activeOutput = allOutputDevices.find((d) => d.id === activeOutputId);
    if (activeOutput && activeOutput.id !== 'browser-webaudio') {
      const isRemote =
        activeOutput.protocol !== 'Web Audio' &&
        activeOutput.id !== 'browser-webaudio';
      connectionStatusStore.setOutputTarget(activeOutput.name, isRemote);
      return;
    }
    connectionStatusStore.setOutputTarget('This Device', false);
  }, [activeOutputId, allOutputDevices, castStatus.deviceName, castStatus.isConnected]);

  useEffect(() => {
    const currentSpotify = connectionStatusStore.getSnapshot().sources.spotify;
    if (isSpotifyRestoring) {
      connectionStatusStore.reportSource('spotify', {
        phase: 'connecting',
        label: 'Checking session…',
        detail: 'Restoring your Spotify session…',
      });
      return;
    }
    if (!spotifyUser) {
      if (currentSpotify.phase !== 'auth-expired') {
        connectionStatusStore.reportSource('spotify', {
          phase: 'no-credentials',
          label: 'No credentials',
          detail: 'Sign in with Spotify Premium to stream tracks or control Spotify Connect.',
          action: { kind: 'sign-in-spotify', label: 'Sign in to Spotify' },
        });
      }
      return;
    }
    if (
      currentSpotify.phase === 'no-credentials' ||
      currentSpotify.phase === 'auth-expired' ||
      (currentSpotify.phase === 'connecting' && /restoring/i.test(currentSpotify.detail))
    ) {
      connectionStatusStore.reportSource('spotify', {
        phase: 'idle',
        label: 'Signed in',
        detail: `Signed in as ${spotifyUser.displayName}. Select a track or Spotify Connect speaker to play.`,
      });
    }
  }, [isSpotifyRestoring, spotifyUser]);

  const handleConnectionAction = useCallback(
    (kind: ConnectionActionKind, source?: ManagedSourceBucket) => {
      if (kind === 'sign-in-spotify') {
        setIsMobileNowPlayingOpen(false);
        navigateToTab('streaming');
        return;
      }

      if (kind === 'select-output') {
        if (spotifyUser) {
          void handleRefreshSpotifyDevices();
        }
        setIsMobileNowPlayingOpen(false);
        navigateToTab(source === 'spotify' ? 'streaming' : 'settings');
        showToast('Choose your playback speaker or open Spotify on a target device.');
        return;
      }

      if (kind === 'open-source') {
        setIsMobileNowPlayingOpen(false);
        if (source === 'radio') navigateToTab('live-radio');
        else if (source === 'spotify') {
          handleOpenSpotify();
        } else if (
          source === 'mixcloud' ||
          source === 'soundcloud' ||
          source === 'youtube-music'
        ) {
          navigateToTab('streaming');
        } else if (source === 'upnp') navigateToTab('upnp');
        else navigateToTab('library');
        return;
      }

      if (kind === 'retry' || kind === 'unlock-audio') {
        if (source === 'upnp' && upnpMode === 'live') {
          managerRef.current?.upnpAdapter.refreshDiscovery();
          return;
        }
        const manager = managerRef.current;
        if (!manager || currentTrack.id === IDLE_EMPTY_TRACK_ID) {
          showToast('Select a station or track to begin playback.');
          return;
        }
        const needsWebAudio = Boolean(
          !currentTrack.isLiveRadio &&
            !currentTrack.objectUrl &&
            !currentTrack.streamUrl &&
            currentTrack.source === 'local'
        );
        manager.prepareForUserGesture(currentTrack.source, needsWebAudio);
        const resumeAt = currentTrack.isLiveRadio ? 0 : playbackTimeStore.getSnapshot();
        void loadAndPlayIndex(currentIndex, queue, true, resumeAt);
      }
    },
    [
      currentIndex,
      currentTrack,
      handleOpenSpotify,
      handleRefreshSpotifyDevices,
      loadAndPlayIndex,
      navigateToTab,
      queue,
      showToast,
      spotifyUser,
      upnpMode,
    ]
  );

  const handleUpdateProvider = useCallback(
    (id: StreamingProviderId, patch: Partial<StreamingProviderState>) => {
      setStreamingProviders((prev) =>
        prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
      );
      if (patch.status !== undefined) {
        const adapter = managerRef.current?.getAdapterForSource(id);
        if (adapter && 'configureSession' in adapter) {
          (adapter as { configureSession: (v: boolean) => void }).configureSession(
            patch.status === 'connected'
          );
        }
      }
    },
    []
  );

  const collectLocalAccountPreferences = useCallback(
    (override?: { upnpBridgeUrl?: string; upnpBridgeMode?: UPnPBridgeMode }) => {
      let mixcloudUsername = '';
      let absServerUrl = '';
      let scrobbleConfig: Record<string, unknown> | null = null;
      let customEndpoints: unknown[] | undefined;
      try {
        mixcloudUsername = (window.localStorage.getItem('lyssnup_mixcloud_public_username') || '').trim();
        absServerUrl = (window.localStorage.getItem('verlune_abs_server_hint') || '').trim();
        const scrobbleRaw = window.localStorage.getItem('verlune_scrobble_settings_v1');
        if (scrobbleRaw) scrobbleConfig = JSON.parse(scrobbleRaw) as Record<string, unknown>;
        const endpointsRaw = window.localStorage.getItem('verlune_custom_output_endpoints_v1');
        if (endpointsRaw) customEndpoints = JSON.parse(endpointsRaw) as unknown[];
      } catch {
        // Ignore storage read errors
      }
      return {
        upnpBridgeUrl: override?.upnpBridgeUrl ?? settings.upnpBridgeUrl,
        upnpBridgeMode: override?.upnpBridgeMode ?? upnpMode,
        mixcloudUsername,
        absServerUrl,
        scrobbleConfig,
        customEndpoints,
      };
    },
    [settings.upnpBridgeUrl, upnpMode]
  );

  useEffect(() => {
    if (!authUser?.id || !pocketbaseOnline) return;
    let cancelled = false;
    void (async () => {
      const remote = await pbRef.current?.loadUserPreferences();
      if (cancelled) return;
      if (remote) {
        try {
          if (remote.mixcloudUsername) {
            window.localStorage.setItem('lyssnup_mixcloud_public_username', remote.mixcloudUsername);
          }
          if (remote.absServerUrl) {
            window.localStorage.setItem('verlune_abs_server_hint', remote.absServerUrl);
          }
          if (remote.scrobbleConfig) {
            window.localStorage.setItem('verlune_scrobble_settings_v1', JSON.stringify(remote.scrobbleConfig));
          }
          if (remote.customEndpoints) {
            window.localStorage.setItem('verlune_custom_output_endpoints_v1', JSON.stringify(remote.customEndpoints));
          }
        } catch {
          // Ignore storage write errors
        }
        const resolvedUrl = remote.upnpBridgeUrl || settings.upnpBridgeUrl;
        if (remote.upnpBridgeUrl && remote.upnpBridgeUrl !== settings.upnpBridgeUrl) {
          setSettings((prev) => ({ ...prev, upnpBridgeUrl: remote.upnpBridgeUrl! }));
        }
        if (remote.upnpBridgeMode) {
          setUpnpMode(remote.upnpBridgeMode);
          managerRef.current?.upnpAdapter.setBridgeMode(remote.upnpBridgeMode, resolvedUrl);
        }
      } else if (settings.upnpBridgeUrl && settings.upnpBridgeUrl !== 'ws://localhost:8080/upnp') {
        void pbRef.current?.saveUserPreferences(collectLocalAccountPreferences());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authUser?.id, pocketbaseOnline]);

  const syncBridgeCredentialToCloud = useCallback(
    (credential: UserBridgeCredential | null) => {
      if (!authUser?.id || !credential) return;
      void pbRef.current?.saveBridgeCredential(credential);
    },
    [authUser?.id]
  );

  // Keep UPnP bridge adapter bound to the signed-in user and sync saved bridge tokens from PocketBase
  useEffect(() => {
    const userId = authUser?.id ?? null;
    managerRef.current?.upnpAdapter.setActiveUser(userId);
    const storedCleanUrl = loadStoredBridgeUrl(userId);
    setSettings((prev) =>
      prev.upnpBridgeUrl === storedCleanUrl ? prev : { ...prev, upnpBridgeUrl: storedCleanUrl }
    );
    managerRef.current?.upnpAdapter.updateBridgeUrl(storedCleanUrl);

    let cancelled = false;
    const hydrateCredentials = async () => {
      if (userId && pbRef.current) {
        const remote = await pbRef.current.loadBridgeCredentials();
        if (cancelled) return;
        if (remote.length > 0) {
          mergeSyncedUserBridgeCredentials(userId, remote);
        }
      }
      const resolved = resolveAndAttachBridgeConnection(userId, storedCleanUrl, {
        autoCreate: true,
      });
      if (cancelled) return;
      if (userId && resolved.credential && resolved.resolutionAction !== 'attached') {
        void pbRef.current?.saveBridgeCredential(resolved.credential);
      }
      setBridgeCredentialVersion((v) => v + 1);
    };

    void hydrateCredentials();
    return () => {
      cancelled = true;
    };
  }, [authUser?.id]);

  // Option A: Fetch server-managed zero-touch UPnP bridge session when signed in (kept strictly in-memory)
  useEffect(() => {
    if (!authUser?.id) {
      setServerManagedUpnpSession(null);
      return;
    }

    const token = pbRef.current?.getAuthToken();
    if (!token) {
      setServerManagedUpnpSession(null);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    const fetchServerManagedUpnpSession = async () => {
      try {
        const res = await fetch('/api/upnp/session', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          signal: controller.signal,
        });
        if (!res.ok) {
          if (!cancelled) setServerManagedUpnpSession(null);
          return;
        }
        const data = (await res.json()) as {
          managed?: boolean;
          cleanUrl?: string;
          socketUrl?: string;
        };
        if (cancelled) return;

        if (data?.managed && typeof data.socketUrl === 'string' && data.socketUrl.trim()) {
          const displayCleanUrl = stripBridgeTokenFromUrl(data.cleanUrl || data.socketUrl).trim();
          setServerManagedUpnpSession({
            managed: true,
            cleanUrl: displayCleanUrl,
            socketUrl: data.socketUrl,
          });
          if (displayCleanUrl) {
            setSettings((prev) =>
              prev.upnpBridgeUrl === displayCleanUrl
                ? prev
                : { ...prev, upnpBridgeUrl: displayCleanUrl }
            );
          }
          setUpnpMode('live');
          managerRef.current?.upnpAdapter.setBridgeMode('live', data.socketUrl, {
            serverManaged: true,
          });
        } else {
          setServerManagedUpnpSession(null);
        }
      } catch {
        // Silent fallback to existing client-managed credential flow on network/401/abort errors
        if (!cancelled) setServerManagedUpnpSession(null);
      }
    };

    void fetchServerManagedUpnpSession();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [authUser?.id]);

  const handleUpnpModeChange = useCallback(
    (mode: UPnPBridgeMode) => {
      setUpnpMode(mode);
      if (mode === 'live' && serverManagedUpnpSession?.managed && serverManagedUpnpSession.socketUrl) {
        managerRef.current?.upnpAdapter.setBridgeMode('live', serverManagedUpnpSession.socketUrl, {
          serverManaged: true,
        });
        return;
      }
      const resolved = resolveAndAttachBridgeConnection(
        authUser?.id ?? null,
        settings.upnpBridgeUrl,
        { autoCreate: true }
      );
      const targetUrl = resolved.isValid
        ? resolved.cleanUrl
        : stripBridgeTokenFromUrl(settings.upnpBridgeUrl);
      if (resolved.isValid && resolved.cleanUrl !== settings.upnpBridgeUrl) {
        setSettings((prev) => ({ ...prev, upnpBridgeUrl: resolved.cleanUrl }));
      }
      if (resolved.credential) {
        setBridgeCredentialVersion((v) => v + 1);
        syncBridgeCredentialToCloud(resolved.credential);
      }
      managerRef.current?.upnpAdapter.setBridgeMode(mode, targetUrl);
      if (authUser?.id) {
        void pbRef.current?.saveUserPreferences(
          collectLocalAccountPreferences({ upnpBridgeUrl: targetUrl, upnpBridgeMode: mode })
        );
      }
    },
    [
      authUser?.id,
      collectLocalAccountPreferences,
      serverManagedUpnpSession,
      settings.upnpBridgeUrl,
      syncBridgeCredentialToCloud,
    ]
  );

  const handleUpnpWsUrlChange = useCallback(
    (rawUrl: string) => {
      if (urlContainsEmbeddedToken(rawUrl)) {
        const resolved = resolveAndAttachBridgeConnection(authUser?.id ?? null, rawUrl, {
          autoCreate: true,
        });
        const clean = resolved.isValid ? resolved.cleanUrl : stripBridgeTokenFromUrl(rawUrl);
        setSettings((prev) => ({ ...prev, upnpBridgeUrl: clean }));
        managerRef.current?.upnpAdapter.updateBridgeUrl(clean);
        setBridgeCredentialVersion((v) => v + 1);
        syncBridgeCredentialToCloud(resolved.credential);
        showToast('Bridge token moved out of the URL and attached to your account');
        return;
      }
      setSettings((prev) => ({ ...prev, upnpBridgeUrl: rawUrl }));
    },
    [authUser?.id, showToast, syncBridgeCredentialToCloud]
  );

  const handleUpnpWsUrlCommit = useCallback(
    (rawUrl: string, options?: { reconnect?: boolean }) => {
      if (serverManagedUpnpSession?.managed && serverManagedUpnpSession.socketUrl) {
        if (options?.reconnect) {
          if (upnpMode !== 'live') {
            setUpnpMode('live');
            managerRef.current?.upnpAdapter.setBridgeMode('live', serverManagedUpnpSession.socketUrl, {
              serverManaged: true,
            });
          } else {
            managerRef.current?.upnpAdapter.refreshDiscovery(serverManagedUpnpSession.socketUrl, {
              serverManaged: true,
            });
          }
        }
        return;
      }
      const resolved = resolveAndAttachBridgeConnection(authUser?.id ?? null, rawUrl, {
        autoCreate: true,
      });
      if (!resolved.isValid) {
        if (options?.reconnect) {
          showToast('Enter a valid ws:// or wss:// bridge address');
        }
        return;
      }

      setSettings((prev) =>
        prev.upnpBridgeUrl === resolved.cleanUrl
          ? prev
          : { ...prev, upnpBridgeUrl: resolved.cleanUrl }
      );
      managerRef.current?.upnpAdapter.updateBridgeUrl(resolved.cleanUrl);
      setBridgeCredentialVersion((v) => v + 1);
      syncBridgeCredentialToCloud(resolved.credential);

      if (resolved.resolutionAction === 'extracted') {
        showToast('Bridge token extracted from URL and attached to your account');
      } else if (resolved.resolutionAction === 'created') {
        showToast('Created and attached a bridge token for this address');
      }

      if (options?.reconnect) {
        if (upnpMode !== 'live') {
          setUpnpMode('live');
          managerRef.current?.upnpAdapter.setBridgeMode('live', resolved.cleanUrl);
        } else {
          managerRef.current?.upnpAdapter.refreshDiscovery(resolved.cleanUrl);
        }
      }
    },
    [authUser?.id, serverManagedUpnpSession, showToast, syncBridgeCredentialToCloud, upnpMode]
  );

  const handleSetUpnpBridgeToken = useCallback(
    (endpointUrl: string, token: string) => {
      const saved = setManualBridgeToken(authUser?.id ?? null, endpointUrl, token);
      if (!saved) {
        showToast('Enter a valid bridge address and token');
        return;
      }
      setBridgeCredentialVersion((v) => v + 1);
      syncBridgeCredentialToCloud(saved);
      showToast('Saved custom bridge token to your account');
      if (upnpMode === 'live') {
        managerRef.current?.upnpAdapter.refreshDiscovery(saved.cleanUrl);
      }
    },
    [authUser?.id, serverManagedUpnpSession, showToast, syncBridgeCredentialToCloud, upnpMode]
  );

  const handleRotateUpnpBridgeToken = useCallback(
    (endpointUrl: string) => {
      const rotated = rotateUserBridgeToken(authUser?.id ?? null, endpointUrl);
      if (!rotated) {
        showToast('Enter a valid bridge address first');
        return;
      }
      setBridgeCredentialVersion((v) => v + 1);
      syncBridgeCredentialToCloud(rotated);
      showToast('Generated a new bridge token for your account');
      if (upnpMode === 'live') {
        managerRef.current?.upnpAdapter.refreshDiscovery(rotated.cleanUrl);
      }
    },
    [authUser?.id, serverManagedUpnpSession, showToast, syncBridgeCredentialToCloud, upnpMode]
  );

  const handleUpnpRefresh = useCallback(() => {
    setUpnpMode('live');
    if (serverManagedUpnpSession?.managed && serverManagedUpnpSession.socketUrl) {
      managerRef.current?.upnpAdapter.refreshDiscovery(serverManagedUpnpSession.socketUrl, {
        serverManaged: true,
      });
      return;
    }
    const resolved = resolveAndAttachBridgeConnection(
      authUser?.id ?? null,
      settings.upnpBridgeUrl,
      { autoCreate: true }
    );
    const targetUrl = resolved.isValid
      ? resolved.cleanUrl
      : stripBridgeTokenFromUrl(settings.upnpBridgeUrl);
    if (resolved.isValid && resolved.cleanUrl !== settings.upnpBridgeUrl) {
      setSettings((prev) => ({ ...prev, upnpBridgeUrl: resolved.cleanUrl }));
    }
    if (resolved.credential) {
      setBridgeCredentialVersion((v) => v + 1);
      syncBridgeCredentialToCloud(resolved.credential);
    }
    managerRef.current?.upnpAdapter.refreshDiscovery(targetUrl);
    if (authUser?.id) {
      void pbRef.current?.saveUserPreferences(
        collectLocalAccountPreferences({ upnpBridgeUrl: targetUrl, upnpBridgeMode: 'live' })
      );
    }
  }, [
    authUser?.id,
    collectLocalAccountPreferences,
    serverManagedUpnpSession,
    settings.upnpBridgeUrl,
    syncBridgeCredentialToCloud,
  ]);

  const isCurrentSourceRadio = Boolean(
    currentTrack.isLiveRadio || currentTrack.source === 'radio'
  );

  useEffect(() => {
    if (isCurrentSourceRadio) {
      setIsQueueOpen(false);
    }
  }, [isCurrentSourceRadio]);

  const isCurrentRadioSaved = Boolean(
    currentTrack.radioStation &&
      favoriteStations.some(
        (s) => s.stationuuid === currentTrack.radioStation?.stationuuid
      )
  );

  const isTrackSaved = useCallback(
    (track: Track | null | undefined) =>
      isTrackFavorited(track, favoriteTracks, favoriteStations),
    [favoriteStations, favoriteTracks]
  );

  const isCurrentTrackFavorited = isTrackSaved(currentTrack);

  const handleToggleFavoriteTrack = useCallback(
    (targetTrack?: Track) => {
      const target = targetTrack ?? currentTrack;
      if (!target || target.id === IDLE_EMPTY_TRACK_ID) return;

      if (target.isLiveRadio || target.source === 'radio') {
        const station: RadioStation = target.radioStation ?? {
          stationuuid: target.id.startsWith('radio-')
            ? target.id.slice('radio-'.length)
            : target.id,
          name: target.title,
          url: target.streamUrl || '',
          urlResolved: target.streamUrl || '',
          homepage: '',
          favicon: target.coverUrl || '',
          countrycode: target.countryCode || 'GB',
          country: '',
          tags: [],
          codec: target.format || 'MP3',
          bitrate: target.bitrateKbps || 128,
          votes: 0,
        };
        void handleToggleFavoriteStation(station);
        return;
      }

      setFavoriteTracks((prev) => {
        const { entries, added } = toggleFavoriteTrackInList(prev, target);
        saveFavoriteTracks(entries);
        showToast(
          added
            ? `Added "${target.title}" to favourites`
            : `Removed "${target.title}" from favourites`
        );
        return entries;
      });
    },
    [currentTrack, handleToggleFavoriteStation, showToast]
  );

  const handlePlayFavoriteEntry = useCallback(
    (entry: FavoriteTrackEntry) => {
      const relinked = relinkFavoriteTrack(
        entry,
        catalogTracks,
        upnpServers,
        cobaltHorizonCover
      );
      const status = getFavoritePlayability(relinked, pinnedTrackIds, {
        spotifyConnected: Boolean(spotifyUser),
        absConnected: Boolean(absSession),
      });

      if (status === 'needs-folder-reconnect') {
        if (savedFolderHandles.length > 0) {
          showToast('Reconnect your saved music folder to play this local track');
          void handleReconnectSavedFolder(savedFolderHandles[0].id);
        } else {
          showToast('Import this local audio file again to play it');
          triggerFilePicker();
        }
        return;
      }

      if (status === 'needs-spotify-auth') {
        showToast('Connect your Spotify account to play saved Spotify tracks');
        setLibraryInitialFilter('spotify');
        navigateToTab('streaming');
        return;
      }

      if (status === 'needs-abs-auth') {
        showToast('Connect Audiobookshelf in Spoken word to play this item');
        navigateToTab('podcasts', { spokenTab: 'books' });
        return;
      }

      handlePlayTrack(relinked);
    },
    [
      absSession,
      catalogTracks,
      handlePlayTrack,
      handleReconnectSavedFolder,
      pinnedTrackIds,
      savedFolderHandles,
      showToast,
      spotifyUser,
      triggerFilePicker,
      upnpServers,
    ]
  );

  const shouldShowMiniYouTubeMonitor =
    currentTrack.source === 'youtube-music' &&
    (activeTab !== 'listen-now' || isMobileViewport);

  useEffect(() => {
    if (!shouldShowMiniYouTubeMonitor) return;
    const manager = managerRef.current;
    if (!manager) return;
    manager.attachYouTubeStageHost(miniYouTubeDockAnchorRef.current);
    return () => {
      manager.attachYouTubeStageHost(null);
    };
  }, [shouldShowMiniYouTubeMonitor, currentTrack.id]);

  const handleEnterPlayer = useCallback(
    (options?: { openTour?: boolean; openInstall?: boolean }) => {
      if (typeof window !== 'undefined') {
        const target = resolvePlayerEntryTarget(window.location, options);
        if (target.externalUrl) {
          window.location.assign(target.externalUrl);
          return;
        }
        const targetPath = target.internalPath ?? (options?.openInstall ? '/install' : PLAYER_ROOT_PATH);
        if (window.location.pathname !== targetPath) {
          window.history.pushState(null, '', targetPath);
        }
      }
      setIsHomepageView(false);
      if (options?.openInstall) {
        navigateToTab('install');
      }
      if (options?.openTour) {
        setHasOpenedWalkthrough(true);
        setIsWalkthroughOpen(true);
      }

      const pending = pendingAutoplayUnlockRef.current;
      if (pending && !hasUserInitiatedPlaybackRef.current) {
        pendingAutoplayUnlockRef.current = null;
        const snap = latestSnapshotRef.current;
        const active = snap.queue[snap.currentIndex];
        if (active && active.id === pending.id && !snap.wasPlaying) {
          const needsWebAudio = Boolean(
            !active.isLiveRadio &&
              !active.objectUrl &&
              !active.streamUrl &&
              active.source === 'local'
          );
          managerRef.current?.prepareForUserGesture(active.source, needsWebAudio);
          void loadAndPlayIndex(snap.currentIndex, snap.queue, true, 0);
        }
      }
    },
    [loadAndPlayIndex, navigateToTab]
  );

  const handleVisitHomepage = useCallback(() => {
    if (typeof window !== 'undefined') {
      const target = resolveHomepageTarget(window.location);
      if (target.externalUrl) {
        window.location.assign(target.externalUrl);
        return;
      }
      const targetPath = target.internalPath ?? HOMEPAGE_ROOT_PATH;
      if (window.location.pathname !== targetPath) {
        window.history.pushState(null, '', targetPath);
      }
    }
    setIsHomepageView(true);
  }, []);

  const feedbackModalElement = hasOpenedFeedback ? (
    <Suspense fallback={null}>
      <FeedbackModal
        isOpen={isFeedbackOpen}
        defaultEmail={authUser?.email ?? ''}
        onClose={() => setIsFeedbackOpen(false)}
        onSubmitRemote={async (submission) => {
          if (!pbRef.current) return false;
          return pbRef.current.submitFeedback({
            referenceId: submission.referenceId,
            kind: submission.kind,
            title: submission.title,
            details: submission.details,
            area: submission.area,
            severity: submission.severity,
            contactEmail: submission.contactEmail,
            context: submission.context ? { ...submission.context } : undefined,
            createdAt: submission.createdAt,
          });
        }}
        onSubmitted={(submission) => {
          setFeedbackRefreshSignal((prev) => prev + 1);
          showToast(
            `${submission.kind === 'bug' ? 'Bug report' : 'Feature request'} recorded (${submission.referenceId})`
          );
        }}
      />
    </Suspense>
  ) : null;

  if (isHomepageView) {
    return (
      <>
        <LandingHomePage
          onStartListening={() => handleEnterPlayer()}
          onExploreTour={() => handleEnterPlayer({ openTour: true })}
          onOpenInstall={() => handleEnterPlayer({ openInstall: true })}
          onOpenFeedback={() => {
            setHasOpenedFeedback(true);
            setIsFeedbackOpen(true);
          }}
          onNavigateLegal={(path) => {
            window.history.pushState(null, '', path);
            window.dispatchEvent(new Event('verlune:navigate'));
          }}
          isAudioPlaying={isPlaying && currentTrack.id !== IDLE_EMPTY_TRACK_ID}
          activeTrackLabel={
            currentTrack.id !== IDLE_EMPTY_TRACK_ID
              ? `${currentTrack.liveTrackTitle || currentTrack.title}${
                  currentTrack.artist ? ` — ${currentTrack.artist}` : ''
                }`
              : undefined
          }
        />
        {feedbackModalElement}
      </>
    );
  }

  return (
    <div className="relative min-h-screen flex flex-col bg-[var(--lyssn-bg,#070709)] text-[var(--lyssn-fg,#ffffff)] selection:bg-white/25">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,.mp3,.flac,.wav,.m4a,.alac,.aac,.ogg,.opus,.oga,.caf,.aiff,.aif,.aifc,.dsf,.dff,.au,.snd,.wma,.ape,.wv,.webm"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleIngestAudioFiles(e.target.files, { isFolderMount: false });
            e.target.value = '';
          }
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleIngestAudioFiles(e.target.files, { isFolderMount: true });
            e.target.value = '';
          }
        }}
      />

      <LiquidGlassFilter enabled={(settings.theme ?? 'default') === 'glassmorphism'} />
      <MobilePortraitLock
        theme={settings.theme}
        allowLandscape={isCarModeOpen || isKioskOpen}
      />

      <AmbientMeshBackground
        coverUrl={currentTrack.coverUrl}
        palette={ambientPalette}
        luminance={ambientLuminance}
        theme={settings.theme}
        isPlaying={isPlaying}
        suspended={isMobileViewport && isMobileNowPlayingOpen}
      />

      <GlobalDropOverlay visible={isDraggingFile} />

      {toastMessage && (
        <div
          className={`pointer-events-none fixed top-[calc(env(safe-area-inset-top)+3.75rem)] left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:top-6 z-50 max-w-[calc(100vw-2rem)] sm:max-w-md transition-[right] duration-300 ${
            isQueueOpen && isQueuePinned && isWideDesktop && !isCurrentSourceRadio
              ? 'sm:right-6 xl:right-[384px]'
              : 'sm:right-6'
          }`}
        >
          <div className="tvos-glass-elevated rounded-full px-4 py-2 text-xs font-medium text-white shadow-xl truncate">
            {toastMessage}
          </div>
        </div>
      )}

      <div className={`relative z-10 flex flex-1 ${isMobileViewport ? 'flex-col' : 'flex-row'}`}>
        {!isMobileViewport && (
          <SidebarNav
            activeTab={activeTab}
            isExpanded={isSidebarExpanded}
            isMobileOpen={isMobileSidebarOpen}
            onSelectTab={(tab) => {
              if (tab === 'library') {
                setLibraryInitialFilter('all');
              }
              navigateToTab(tab);
            }}
            onToggleExpand={() => {
              setIsSidebarExpanded((prev) => {
                const next = !prev;
                try {
                  window.localStorage.setItem('lyssnup_sidebar_expanded', String(next));
                } catch {
                  // Ignore storage errors
                }
                return next;
              });
            }}
            onOpenMobile={() => setIsMobileSidebarOpen(true)}
            onCloseMobile={() => setIsMobileSidebarOpen(false)}
            onOpenShortcuts={() => setIsShortcutsOpen(true)}
            onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
            onVisitHomepage={handleVisitHomepage}
            onOpenSpotify={handleOpenSpotify}
            isSpotifyActive={activeTab === 'library' && activeLibraryTab === 'spotify'}
            spotifyConnected={Boolean(spotifyUser)}
            onTriggerFilePicker={triggerFilePicker}
          />
        )}

        <div className={`flex min-w-0 flex-1 flex-col ${isMobileViewport ? '' : 'pt-[env(safe-area-inset-top,0px)]'}`}>
          {isMobileViewport && (
            <MobileTopBar
              activeTab={activeTab}
              volume={volume}
              muted={muted}
              onUnmute={() => {
                const audibleVol = volume > 0.05 ? volume : 0.8;
                applyOutputVolume(audibleVol, false, true);
                showToast(`Audio unmuted (${Math.round(audibleVol * 100)}%)`);
              }}
              onSelectTab={(tab) => navigateToTab(tab)}
              onBackFromSettings={() => navigateToTab(prevMobileTabRef.current)}
              onConnectionAction={handleConnectionAction}
            />
          )}

          <main className={`flex-1 ${activeTab === 'listen-now' ? 'pb-4' : 'pb-6'}`}>
            <div key={activeTab} className="verlune-tab-enter">
              {activeTab === 'listen-now' && (
                isMobileViewport ? (
                  <MobileHomeViewWithSlots
                    currentTrack={currentTrack}
                    isPlaying={isPlaying}
                    palette={ambientPalette}
                    recentItems={recentItems}
                    favoriteStations={favoriteStations}
                    favoriteTracks={favoriteTracks}
                    catalogTracks={catalogTracks}
                    upnpServers={upnpServers}
                    pinnedTrackIds={pinnedTrackIds}
                    spotifyConnected={Boolean(spotifyUser)}
                    absConnected={Boolean(absSession)}
                    localStations={radioStations}
                    countryCode={countryCode}
                    preferredStreamingQuality={settings.preferredStreamingQuality}
                    onTogglePlay={() => void handleTogglePlay()}
                    onOpenNowPlaying={() => setIsMobileNowPlayingOpen(true)}
                    onResumeRecentItem={handleResumeRecentItem}
                    onRemoveRecentItem={handleRemoveRecentItem}
                    onPlayStation={handlePlayTrack}
                    onPlayTrack={handlePlayTrack}
                    onPlayAlbum={handlePlayAlbum}
                    onPlayFavoriteEntry={handlePlayFavoriteEntry}
                    onToggleFavoriteStation={(station) => void handleToggleFavoriteStation(station)}
                    onNavigateToFavourites={() => {
                      setLibraryInitialFilter('favourites');
                      navigateToTab('library');
                    }}
                    onNavigateTab={(tab) => navigateToTab(tab)}
                    onOpenSettings={() => navigateToTab('settings')}
                    onOpenInstallGuide={() => navigateToTab('install')}
                    onOpenSourcesSettings={() => navigateToTab('streaming')}
                    onOpenSearch={() => navigateToTab('search')}
                    onOpenMixes={() => navigateToTab('library', { libraryTab: 'mixes' })}
                    onOpenSpotify={handleOpenSpotify}
                  />
                ) : (() => {
                  const nowPlayingStageElement = (
                    <NowPlayingStageWithSlots
                      currentTrack={currentTrack}
                      isPlaying={isPlaying}
                      isAudioActive={isPlaying && !isLeadInPending}
                      duration={duration}
                      volume={volume}
                      muted={muted}
                      shuffle={shuffle}
                      repeat={repeat}
                      queueCount={queue.length}
                      isQueueOpen={isQueueOpen}
                      outputDevices={allOutputDevices}
                      activeOutputId={activeOutputId}
                      isScanningOutputs={isScanningOutputs}
                      castStatus={castStatus}
                      spotifyProduct={spotifyUser?.product ?? null}
                      onTriggerGoogleCast={() => void handleTriggerGoogleCast()}
                      onDisconnectGoogleCast={handleDisconnectGoogleCast}
                      analyser={managerRef.current?.getAnalyserNode() ?? null}
                      useOrganicWaveFallback={managerRef.current?.isCorsWaveFallback() ?? false}
                      canSyncLiveAudio={false}
                      isLiveAudioSynced={spotifySdkStatus.tabCaptureActive}
                      onToggleLiveAudioSync={() => void handleToggleSpotifyLiveEq()}
                      visualizerBars={settings.visualizerBars}
                      visualizerSensitivity={settings.visualizerSensitivity}
                      visualizerMode={settings.visualizerMode}
                      visualizerSurface={settings.visualizerSurface}
                      visualizerColorMode={settings.visualizerColorMode}
                      isLightSurface={(settings.theme ?? 'default') === 'silver-hifi'}
                      onVisualizerModeChange={handleVisualizerModeChange}
                      catalogTracks={catalogTracks}
                      recentItems={recentItems}
                      isFavoriteStation={isCurrentRadioSaved}
                      isFavoriteTrack={isCurrentTrackFavorited}
                      isEnrichingMetadata={isEnrichingMetadata}
                      preferredStreamingQuality={settings.preferredStreamingQuality}
                      deckModel={settings.deckModel ?? 'direct-drive'}
                      deckFinish={settings.deckFinish ?? 'black'}
                      tonearmMovementEnabled={settings.tonearmMovementEnabled ?? true}
                      onTogglePlay={() => void handleTogglePlay()}
                      onPrev={handlePrev}
                      onNext={handleNext}
                      onVolumeChange={handleVolumeChange}
                      onToggleMute={handleToggleMute}
                      onToggleShuffle={() => setShuffle((prev) => !prev)}
                      onCycleRepeat={() =>
                        setRepeat((prev) =>
                          prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'
                        )
                      }
                      onToggleQueue={() => setIsQueueOpen((prev) => !prev)}
                      onSelectOutput={handleSelectOutput}
                      onScanOutputs={(prompt) => void handleScanOutputDevices(prompt)}
                      onRefreshSpotifyDevices={spotifyUser ? handleRefreshSpotifyDevices : undefined}
                      onAddCustomOutput={handleAddCustomOutput}
                      onRemoveCustomOutput={handleRemoveCustomOutput}
                      onPlayTrack={handlePlayTrack}
                      onResumeRecentItem={handleResumeRecentItem}
                      onRemoveRecentItem={handleRemoveRecentItem}
                      onAddToQueue={handleAddToQueue}
                      onSeek={handleSeek}
                      onUpdateTrackLrc={handleUpdateTrackLrc}
                      onToggleFavoriteStation={() => {
                        if (currentTrack.radioStation) {
                          void handleToggleFavoriteStation(currentTrack.radioStation);
                        }
                      }}
                      onToggleFavoriteTrack={() => handleToggleFavoriteTrack(currentTrack)}
                      onRefreshRadioMetadata={() => void enrichActiveRadioOrTrack(currentTrack)}
                      onSelectTrackQuality={handleSelectTrackQuality}
                      onExploreRadioTag={(tag) => {
                        const formatted =
                          tag === 'All'
                            ? 'All'
                            : tag.replace(/\b\w/g, (ch) => ch.toUpperCase());
                        setRadioFilters((prev) => ({ ...prev, tag: formatted }));
                        navigateToTab('live-radio');
                      }}
                      onOpenSourceView={(source) => {
                        if (source === 'radio') navigateToTab('live-radio');
                        else if (source === 'podcast') navigateToTab('podcasts', { spokenTab: 'podcasts' });
                        else if (source === 'audiobook') navigateToTab('podcasts', { spokenTab: 'books' });
                        else if (source === 'upnp') navigateToTab('upnp');
                        else if (source === 'spotify') {
                          handleOpenSpotify();
                        } else if (
                          source === 'mixcloud' ||
                          source === 'soundcloud' ||
                          source === 'youtube-music' ||
                          source === 'apple-music' ||
                          source === 'deezer' ||
                          source === 'amazon-music'
                        ) {
                          navigateToTab('streaming');
                        } else {
                          setLibraryInitialFilter('local');
                          navigateToTab('library', { libraryLocation: 'local' });
                        }
                      }}
                      onOpenKiosk={() => setIsKioskOpen(true)}
                      onOpenCarMode={() => setIsCarModeOpen(true)}
                      onConnectionAction={handleConnectionAction}
                      onAttachYouTubeStage={(el) => {
                        managerRef.current?.attachYouTubeStageHost(el);
                      }}
                      hideRecentShelf={Boolean(OptionalHomeView)}
                    />
                  );
                  if (OptionalHomeView) {
                    return (
                      <Suspense fallback={nowPlayingStageElement}>
                        <OptionalHomeView
                          currentTrack={currentTrack}
                          isPlaying={isPlaying}
                          palette={ambientPalette}
                          recentItems={recentItems}
                          catalogTracks={catalogTracks}
                          upnpServers={upnpServers}
                          favoriteStations={favoriteStations}
                          localStations={radioStations}
                          countryCode={countryCode}
                          preferredStreamingQuality={settings.preferredStreamingQuality}
                          nowPlayingSlot={nowPlayingStageElement}
                          onTogglePlay={() => void handleTogglePlay()}
                          onPlayTrack={handlePlayTrack}
                          onPlayAlbum={handlePlayAlbum}
                          onAddToQueue={handleAddToQueue}
                          onResumeRecentItem={handleResumeRecentItem}
                          onRemoveRecentItem={handleRemoveRecentItem}
                          onNavigateTab={(tab: AnyNavTab) => navigateToTab(tab)}
                          onOpenSourcesSettings={() => navigateToTab('streaming')}
                        />
                      </Suspense>
                    );
                  }
                  return nowPlayingStageElement;
                })()
              )}

              {activeTab === 'listen-now' &&
                (isCurrentTrackSpokenWord || sleepTimerMode !== 'off') && (
                  <div className="mx-auto mt-3 max-w-[960px] px-4 sm:px-6">
                    <SpokenWordControlBar
                      currentTrack={currentTrack}
                      playbackSpeed={playbackSpeed}
                      onChangePlaybackSpeed={handleChangePlaybackSpeed}
                      onSkipBackward={handleSkipBackward}
                      onSkipForward={handleSkipForward}
                      onSeek={handleSeek}
                      sleepTimerMode={sleepTimerMode}
                      sleepTimerLabel={sleepTimerLabel}
                      onSetSleepTimerMinutes={setSleepTimerMinutes}
                      onSetSleepTimerEndOfTrack={setSleepTimerEndOfTrack}
                      onCancelSleepTimer={() => cancelSleepTimer(false)}
                    />
                  </div>
                )}

                {activeTab !== 'listen-now' && (
                  <Suspense
                    fallback={
                      <div className="mx-auto max-w-[1320px] px-4 sm:px-6 pt-8 text-xs text-[#9CA3AF]">
                        Loading view…
                      </div>
                    }
                  >
                    {activeTab === 'live-radio' && (
                  <LiveRadioView
                    countryCode={countryCode}
                    stations={radioStations}
                    favoriteStations={favoriteStations}
                    filters={radioFilters}
                    isLoading={isLoadingRadio}
                    isLoadingMore={isLoadingMoreRadio}
                    hasMore={hasMoreRadio}
                    isSurprising={isSurprisingRadio}
                    currentTrackId={currentTrack.id}
                    preferredStreamingQuality={settings.preferredStreamingQuality}
                    onCountryChange={(code) => setCountryCode(code)}
                    onFiltersChange={(next) => setRadioFilters(next)}
                    onRefreshStations={() => void loadStations(countryCode, radioFilters)}
                    onLoadMoreStations={() => void handleLoadMoreStations()}
                    onSurpriseStation={() => void handleSurpriseStation()}
                    onPlayStation={handlePlayTrack}
                    onAddToQueue={handleAddToQueue}
                    onToggleFavorite={(station) => void handleToggleFavoriteStation(station)}
                    onShowToast={showToast}
                  />
                )}

                {activeTab === 'podcasts' && (
                  <SpokenWordHubViewWithSlots
                    initialTab={spokenInitialTab}
                    currentTrack={currentTrack}
                    catalogTracks={catalogTracks}
                    playbackSpeed={playbackSpeed}
                    sleepTimerMode={sleepTimerMode}
                    sleepTimerLabel={sleepTimerLabel}
                    absSession={absSession}
                    isFavoriteTrack={isTrackSaved}
                    onToggleFavoriteTrack={handleToggleFavoriteTrack}
                    onAbsSessionChange={setAbsSession}
                    onChangePlaybackSpeed={handleChangePlaybackSpeed}
                    onSkipBackward={handleSkipBackward}
                    onSkipForward={handleSkipForward}
                    onSeek={handleSeek}
                    onSetSleepTimerMinutes={setSleepTimerMinutes}
                    onSetSleepTimerEndOfTrack={setSleepTimerEndOfTrack}
                    onCancelSleepTimer={() => cancelSleepTimer(false)}
                    onPlayTrack={handlePlayTrack}
                    onPlayAlbum={handlePlayAlbum}
                    onAddToQueue={handleAddToQueue}
                    onTriggerFilePicker={triggerFilePicker}
                    showToast={showToast}
                  />
                )}

                {activeTab === 'library' && (
                  <LibraryViewWithSlots
                    initialTab={libraryInitialTab}
                    onActiveTabChange={setActiveLibraryTab}
                    initialLocation={libraryInitialLocation}
                    showUnconfiguredSources={canAccessDiagnostics && !isOwnerPublicPreview}
                    upnpPanel={
                      <UPnPNetworkViewWithSlots
                        embedded={true}
                        mode={upnpMode}
                        wsUrl={settings.upnpBridgeUrl}
                        socketStatus={upnpSocketStatus}
                        statusMessage={upnpStatusMessage}
                        servers={upnpServers}
                        currentTrackId={currentTrack.id}
                        folderImportSummary={folderImportSummary}
                        isImportingFolder={isImportingFolder}
                        isFavoriteTrack={isTrackSaved}
                        onToggleFavoriteTrack={handleToggleFavoriteTrack}
                        onModeChange={handleUpnpModeChange}
                        onWsUrlChange={handleUpnpWsUrlChange}
                        onWsUrlCommit={handleUpnpWsUrlCommit}
                        onSetBridgeToken={handleSetUpnpBridgeToken}
                        onRotateBridgeToken={handleRotateUpnpBridgeToken}
                        authUser={authUser}
                        bridgeCredentialVersion={bridgeCredentialVersion}
                        isServerManaged={Boolean(serverManagedUpnpSession?.managed)}
                        onRefresh={handleUpnpRefresh}
                        onPlayTrack={handlePlayTrack}
                        onPlayAlbum={handlePlayAlbum}
                        onAddToQueue={handleAddToQueue}
                        onQueueAlbum={handleQueueAlbum}
                        onTriggerFolderPicker={() => void handleMountPersistentFolder()}
                        onOpenLibrary={() => navigateToTab('library', { libraryLocation: 'all' })}
                      />
                    }
                    mixesPanel={
                      OptionalShowsAndMixesView ? (
                        <OptionalShowsAndMixesView
                          variant="embedded"
                          currentTrackId={currentTrack.id}
                          isPlaying={isPlaying}
                          recentItems={recentItems}
                          onPlayTrack={handlePlayTrack}
                          onAddToQueue={handleAddToQueue}
                          isFavoriteTrack={isTrackSaved}
                          onToggleFavoriteTrack={handleToggleFavoriteTrack}
                          onOpenSourcesSettings={() => navigateToTab('streaming')}
                          onShowToast={showToast}
                        />
                      ) : (
                        <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-6 text-center">
                          <h3 className="font-display text-base font-semibold text-white">
                            Shows &amp; Mixes
                          </h3>
                          <p className="mt-1.5 text-sm text-[#9CA3AF]">
                            Connect Mixcloud or SoundCloud in Settings to browse shows and DJ mixes.
                          </p>
                          <button
                            type="button"
                            onClick={() => navigateToTab('streaming')}
                            className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-full bg-white px-5 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                          >
                            Manage sources
                          </button>
                        </div>
                      )
                    }
                    tracks={catalogTracks}
                    playlists={savedPlaylists}
                    history={listeningHistory}
                    currentTrackId={currentTrack.id}
                    folderImportSummary={folderImportSummary}
                    isImportingFolder={isImportingFolder}
                    initialSourceFilter={libraryInitialFilter}
                    favoriteTracks={favoriteTracks}
                    favoriteStations={favoriteStations}
                    isFavoriteTrack={isTrackSaved}
                    onToggleFavoriteTrack={handleToggleFavoriteTrack}
                    onToggleFavoriteStation={(station) => void handleToggleFavoriteStation(station)}
                    onPlayFavoriteEntry={handlePlayFavoriteEntry}
                    upnpServers={upnpServers}
                    absConnected={Boolean(absSession)}
                    preferredStreamingQuality={settings.preferredStreamingQuality}
                    onOpenPodcastsTab={() => navigateToTab('podcasts')}
                    spotifyUser={spotifyUser}
                    spotifyConfig={spotifyConfig}
                    spotifySdkStatus={spotifySdkStatus}
                    spotifyDevices={spotifyDevices}
                    activeSpotifyDeviceId={activeSpotifyDeviceId}
                    isSpotifyLoggingIn={isSpotifyLoggingIn}
                    isSpotifyRestoring={isSpotifyRestoring}
                    spotifyAuthError={spotifyAuthError}
                    spotifySavedClientId={
                      streamingProviders.find((p) => p.id === 'spotify')?.clientId
                    }
                    onSpotifyLogin={handleSpotifyLogin}
                    onSpotifyLogout={handleSpotifyLogout}
                    onRefreshSpotifyDevices={handleRefreshSpotifyDevices}
                    onSelectSpotifyDevice={handleSelectSpotifyDevice}
                    onPlayTrack={handlePlayTrack}
                    onPlayAlbum={handlePlayAlbum}
                    onPlaySpotifyContext={handlePlaySpotifyContext}
                    onPrepareSpotifyGesture={() => managerRef.current?.prepareForUserGesture('spotify')}
                    onAddToQueue={handleAddToQueue}
                    onQueueAlbum={handleQueueAlbum}
                    onLoadPlaylist={handleLoadPlaylist}
                    onDeletePlaylist={(id) => void handleDeletePlaylist(id)}
                    onTriggerFilePicker={triggerFilePicker}
                    onTriggerFolderPicker={() => void handleMountPersistentFolder()}
                    savedFolderHandles={savedFolderHandles}
                    connectedFolderIds={connectedFolderIds}
                    reconnectingFolderId={reconnectingFolderId}
                    onReconnectSavedFolder={(id) => void handleReconnectSavedFolder(id)}
                    onRemoveSavedFolder={(id) => void handleRemoveSavedFolder(id)}
                    pinnedTrackIds={pinnedTrackIds}
                    pinningTrackIds={pinningTrackIds}
                    offlineStorage={offlineStorageOverview}
                    isOnline={isOnline}
                    onTogglePinTrack={(track) => void handleTogglePinTrack(track)}
                    onPinAlbum={(albumTracks) => void handlePinAlbum(albumTracks)}
                    onClearOfflineCache={() => void handleClearOfflineCache()}
                  />
                )}

                {activeTab === 'mixes' && (
                  OptionalShowsAndMixesView ? (
                    <OptionalShowsAndMixesView
                      variant="standalone"
                      currentTrackId={currentTrack.id}
                      isPlaying={isPlaying}
                      recentItems={recentItems}
                      onPlayTrack={handlePlayTrack}
                      onAddToQueue={handleAddToQueue}
                      isFavoriteTrack={isTrackSaved}
                      onToggleFavoriteTrack={handleToggleFavoriteTrack}
                      onOpenSourcesSettings={() => navigateToTab('streaming')}
                      onShowToast={showToast}
                    />
                  ) : (
                    <section className="mx-auto max-w-[1120px] px-4 sm:px-6 pt-6 sm:pt-8">
                      <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
                        Shows &amp; Mixes
                      </h1>
                      <p className="mt-2 text-sm text-[#9CA3AF]">
                        Connect Mixcloud or SoundCloud in Settings → Sources to browse followed shows and DJ mixes.
                      </p>
                      <button
                        type="button"
                        onClick={() => navigateToTab('streaming')}
                        className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-full bg-white px-5 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                      >
                        Open Sources in Settings
                      </button>
                    </section>
                  )
                )}

                {activeTab === 'search' && (
                  OptionalSearchView ? (
                    <OptionalSearchView
                      catalogTracks={catalogTracks}
                      upnpServers={upnpServers}
                      favoriteStations={favoriteStations}
                      countryCode={countryCode}
                      preferredStreamingQuality={settings.preferredStreamingQuality}
                      spotifyConnected={Boolean(spotifyUser)}
                      currentTrackId={currentTrack.id}
                      onPlayTrack={handlePlayTrack}
                      onPlayAlbum={handlePlayAlbum}
                      onAddToQueue={handleAddToQueue}
                      onToggleFavoriteStation={(station: RadioStation) =>
                        void handleToggleFavoriteStation(station)
                      }
                      onOpenSourcesSettings={() => navigateToTab('streaming')}
                      onNavigateTab={(tab: AnyNavTab) => navigateToTab(tab)}
                    />
                  ) : (
                    <section className="mx-auto max-w-[1120px] px-4 sm:px-6 pt-6 sm:pt-8">
                      <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
                        Search
                      </h1>
                      <p className="mt-2 text-sm text-[#9CA3AF]">
                        Search across your collection, live radio, spoken word, and connected sources.
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsCommandPaletteOpen(true)}
                        className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-full bg-white px-5 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                      >
                        Open Quick Jump
                      </button>
                    </section>
                  )
                )}

                {activeTab === 'settings' && (
                  <SettingsViewWithSlots
                    initialSection={settingsInitialSection}
                    streamingProviders={streamingProviders}
                    spotifyUser={spotifyUser}
                    spotifyConfig={spotifyConfig}
                    spotifySdkStatus={spotifySdkStatus}
                    isSpotifyLoggingIn={isSpotifyLoggingIn}
                    isSpotifyRestoring={isSpotifyRestoring}
                    spotifyAuthError={spotifyAuthError}
                    onSpotifyLogin={handleSpotifyLogin}
                    onSpotifyLogout={handleSpotifyLogout}
                    onBrowseSpotifyLibrary={handleOpenSpotify}
                    onUpdateProvider={handleUpdateProvider}
                    onChangeProviderQuality={handleChangeProviderQuality}
                    upnpMode={upnpMode}
                    upnpSocketStatus={upnpSocketStatus}
                    upnpServerCount={upnpServers.length}
                    onOpenUpnpSetup={() => navigateToTab('upnp')}
                    onRefreshUpnp={handleUpnpRefresh}
                    bridgeCredentialVersion={bridgeCredentialVersion}
                    isUpnpServerManaged={Boolean(serverManagedUpnpSession?.managed)}
                    onUpdateUpnpBridgeUrl={handleUpnpWsUrlChange}
                    onCommitUpnpBridgeUrl={handleUpnpWsUrlCommit}
                    onSetUpnpBridgeToken={handleSetUpnpBridgeToken}
                    onRotateUpnpBridgeToken={handleRotateUpnpBridgeToken}
                    localFolderCount={connectedFolderIds.length}
                    savedLocalFolderCount={savedFolderHandles.length}
                    localTrackCount={
                      catalogTracks.filter((t) => !t.isLiveRadio && t.source === 'local').length
                    }
                    onTriggerFolderPicker={() => void handleMountPersistentFolder()}
                    onTriggerFilePicker={triggerFilePicker}
                    onOpenLocalLibrary={() => {
                      setLibraryInitialFilter('local');
                      navigateToTab('library', { libraryLocation: 'local' });
                    }}
                    onOpenPlayer={() => navigateToTab('listen-now')}
                    settings={settings}
                    outputDevices={allOutputDevices}
                    activeOutputId={activeOutputId}
                    pocketbaseOnline={pocketbaseOnline}
                    authUser={authUser}
                    authError={authError}
                    isSigningIn={isSigningIn}
                    onGoogleSignIn={handleGoogleSignIn}
                    onSignOut={handleSignOut}
                    isScanningOutputs={isScanningOutputs}
                    currentTrack={currentTrack}
                    castStatus={castStatus}
                    onTriggerGoogleCast={() => void handleTriggerGoogleCast()}
                    onDisconnectGoogleCast={handleDisconnectGoogleCast}
                    onUpdateSettings={handleUpdateSettings}
                    onSelectOutput={handleSelectOutput}
                    onScanOutputs={(prompt) => void handleScanOutputDevices(prompt)}
                    onRefreshSpotifyDevices={spotifyUser ? handleRefreshSpotifyDevices : undefined}
                    onRemoveCustomOutput={handleRemoveCustomOutput}
                    onTestPocketbase={handleTestPocketbase}
                    onOpenVisualizerLab={() => {
                      if (isPlaying) {
                        playbackRequestIdRef.current += 1;
                        managerRef.current?.pause();
                        if (castManagerRef.current?.getStatus().isConnected) {
                          castManagerRef.current.pauseRemote();
                        }
                        setIsLeadInPending(false);
                        setIsPlaying(false);
                      }
                      window.history.pushState(null, '', '/visualizer-lab');
                      window.dispatchEvent(new Event('verlune:navigate'));
                    }}
                    canAccessDiagnostics={canAccessDiagnostics}
                    onOpenDiagnostics={
                      canAccessDiagnostics ? () => setIsDiagnosticsOpen(true) : undefined
                    }
                    isOwnerPublicPreview={isOwnerPublicPreview}
                    onToggleOwnerPublicPreview={
                      canAccessDiagnostics
                        ? () => {
                            setIsOwnerPublicPreview((prev) => {
                              const next = !prev;
                              showToast(
                                next
                                  ? 'Public preview enabled — owner-only streaming setup hidden'
                                  : 'Public preview disabled — owner-only streaming setup visible'
                              );
                              return next;
                            });
                          }
                        : undefined
                    }
                    onOpenOtherStreamingServices={
                      canAccessDiagnostics
                        ? () => {
                            setIsOwnerPublicPreview(false);
                            navigateToTab('streaming');
                          }
                        : undefined
                    }
                    onSelectTab={(tab) => navigateToTab(tab)}
                    onOpenShortcuts={() => setIsShortcutsOpen(true)}
                    onOpenWalkthrough={() => setIsWalkthroughOpen(true)}
                    onOpenFeedback={() => {
                      setHasOpenedFeedback(true);
                      setIsFeedbackOpen(true);
                    }}
                    feedbackRefreshSignal={feedbackRefreshSignal}
                    onLoadOwnerFeedback={
                      canAccessDiagnostics
                        ? async () =>
                            pbRef.current
                              ? pbRef.current.listOwnerFeedback()
                              : { items: [], available: false }
                        : undefined
                    }
                    onUpdateOwnerFeedback={
                      canAccessDiagnostics
                        ? async (recordId, patch) =>
                            pbRef.current
                              ? pbRef.current.updateOwnerFeedback(recordId, patch)
                              : false
                        : undefined
                    }
                    onDeleteOwnerFeedback={
                      canAccessDiagnostics
                        ? async (recordId) =>
                            pbRef.current
                              ? pbRef.current.deleteOwnerFeedback(recordId)
                              : false
                        : undefined
                    }
                    onShowToast={showToast}
                  />
                )}
                  </Suspense>
                )}
            </div>
          </main>

          <footer
            className={`px-6 pt-4 text-center ${
              activeTab === 'listen-now' || queue.length === 0
                ? 'pb-36 sm:pb-10'
                : 'pb-40 sm:pb-36 md:pb-40'
            }`}
          >
            <p className="text-xs text-[#9CA3AF]">
              Verlune is strictly for personal, non-commercial use only. All third-party streams, trademarks, and metadata belong to their respective owners.
            </p>
          </footer>
        </div>

        {/* Right-hand layout spacer when Up Next Queue Rail is pinned on wide desktops (>= 1280px) */}
        <div
          aria-hidden="true"
          className={`hidden xl:block shrink-0 transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            isQueueOpen && isQueuePinned && isWideDesktop && !isCurrentSourceRadio
              ? 'w-[360px]'
              : 'w-0'
          }`}
        />
      </div>

      {isMobileViewport && (
        <>
          <MobileNowPlayingViewWithSlots
            isOpen={isMobileNowPlayingOpen}
            onClose={() => setIsMobileNowPlayingOpen(false)}
            track={currentTrack}
            queue={queue}
            currentQueueIndex={currentIndex}
            spotifyProduct={spotifyUser?.product ?? null}
            palette={ambientPalette}
            luminance={ambientLuminance}
            theme={settings.theme}
            deckModel={settings.deckModel ?? 'direct-drive'}
            deckFinish={settings.deckFinish ?? 'black'}
            tonearmMovementEnabled={settings.tonearmMovementEnabled ?? true}
            analyser={managerRef.current?.getAnalyserNode() ?? null}
            useOrganicWaveFallback={managerRef.current?.isCorsWaveFallback() ?? false}
            preferredStreamingQuality={settings.preferredStreamingQuality}
            isPlaying={isPlaying}
            duration={duration}
            volume={volume}
            muted={muted}
            shuffle={shuffle}
            repeat={repeat}
            isFavourite={isCurrentTrackFavorited}
            outputDevices={allOutputDevices}
            activeOutputId={activeOutputId}
            isScanningOutputs={isScanningOutputs}
            castStatus={castStatus}
            onTogglePlay={() => void handleTogglePlay()}
            onNext={handleMobileNext}
            onPrev={handleMobilePrev}
            onSeek={handleSeek}
            onVolumeChange={handleVolumeChange}
            onToggleMute={handleToggleMute}
            onToggleShuffle={() => setShuffle((prev) => !prev)}
            onCycleRepeat={() =>
              setRepeat((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'))
            }
            onToggleFavourite={
              currentTrack.id !== IDLE_EMPTY_TRACK_ID
                ? () => handleToggleFavoriteTrack(currentTrack)
                : undefined
            }
            onOpenQueue={() => setIsQueueOpen(true)}
            onOpenCarMode={() => {
              setIsMobileNowPlayingOpen(false);
              setIsCarModeOpen(true);
            }}
            playbackSpeed={playbackSpeed}
            onChangePlaybackSpeed={handleChangePlaybackSpeed}
            onSkipBackward={handleSkipBackward}
            onSkipForward={handleSkipForward}
            sleepTimerMode={sleepTimerMode}
            sleepTimerLabel={sleepTimerLabel}
            onSetSleepTimerMinutes={setSleepTimerMinutes}
            onSetSleepTimerEndOfTrack={setSleepTimerEndOfTrack}
            onCancelSleepTimer={() => cancelSleepTimer(false)}
            onPlayTrack={handlePlayTrack}
            onSelectTrackQuality={handleSelectTrackQuality}
            onUpdateTrackLrc={handleUpdateTrackLrc}
            onTriggerGoogleCast={() => void handleTriggerGoogleCast()}
            onDisconnectGoogleCast={handleDisconnectGoogleCast}
            onSelectOutput={handleSelectOutput}
            onScanOutputs={(prompt) => void handleScanOutputDevices(prompt)}
            onRefreshSpotifyDevices={spotifyUser ? handleRefreshSpotifyDevices : undefined}
            onAddCustomOutput={handleAddCustomOutput}
            onRemoveCustomOutput={handleRemoveCustomOutput}
            onConnectionAction={handleConnectionAction}
          />
          <MobileBottomDock
            activeTab={activeTab}
            currentTrack={currentTrack}
            palette={ambientPalette}
            isPlaying={isPlaying}
            duration={duration}
            hasTrack={queue.length > 0 && currentTrack.id !== IDLE_EMPTY_TRACK_ID}
            hideMiniPlayer={isMobileNowPlayingOpen}
            sourceLine={
              OptionalSourceLine ? (
                <Suspense fallback={null}>
                  <OptionalSourceLine
                    track={currentTrack}
                    isPlaying={isPlaying}
                    spotifyProduct={spotifyUser?.product ?? null}
                    variant="compact"
                  />
                </Suspense>
              ) : undefined
            }
            onSelectTab={(tab) => navigateToTab(tab)}
            onTogglePlay={() => void handleTogglePlay()}
            onNext={handleMobileNext}
            onPrev={handleMobilePrev}
            onOpenNowPlaying={() => setIsMobileNowPlayingOpen(true)}
          />
        </>
      )}

      <LocalScanProgressPill
        isScanning={scanProgress.isScanning}
        isPaused={scanProgress.isPaused}
        scanned={scanProgress.scanned}
        total={scanProgress.total}
        currentFolder={scanProgress.currentFolder}
        onPause={pauseScan}
        onResume={resumeScan}
        onCancel={cancelScan}
      />

      {shouldShowMiniYouTubeMonitor && (
        <aside
          aria-label="YouTube Music Mini Video Monitor"
          className={`fixed bottom-32 sm:bottom-28 z-30 w-[300px] overflow-hidden rounded-2xl border border-white/15 bg-[#0C0D11]/95 shadow-2xl backdrop-blur-xl transition-[right] duration-300 ${
            isQueueOpen && isQueuePinned && isWideDesktop && !isCurrentSourceRadio
              ? 'right-4 sm:right-[384px]'
              : 'right-3 sm:right-6'
          }`}
        >
          <div className="flex h-7 items-center justify-between border-b border-white/10 px-3 text-[11px] font-medium text-white/85">
            <span className="truncate pr-2">YouTube Music · {currentTrack.title}</span>
            {!isMobileViewport && (
              <button
                type="button"
                onClick={() => {
                  navigateToTab('listen-now');
                  window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
                }}
                className="shrink-0 text-[10px] font-semibold text-[#FF4E45] hover:text-white transition-colors"
              >
                Stage
              </button>
            )}
          </div>
          <div
            ref={miniYouTubeDockAnchorRef}
            data-testid="youtube-mini-dock-anchor"
            className="h-[200px] w-[300px] bg-black"
          />
        </aside>
      )}

      {activeTab !== 'listen-now' && queue.length > 0 && currentTrack.id !== IDLE_EMPTY_TRACK_ID && (
        <BottomControlDockWithSlots
          currentTrack={currentTrack}
          spotifyProduct={spotifyUser?.product ?? null}
          isPlaying={isPlaying}
          duration={duration}
          volume={volume}
          muted={muted}
          shuffle={shuffle}
          repeat={repeat}
          queueCount={queue.length}
          isQueueOpen={isQueueOpen}
          isQueueDocked={Boolean(
            isQueueOpen && isQueuePinned && isWideDesktop && !isCurrentSourceRadio
          )}
          isSidebarExpanded={isSidebarExpanded}
          outputDevices={allOutputDevices}
          activeOutputId={activeOutputId}
          isScanningOutputs={isScanningOutputs}
          castStatus={castStatus}
          onTriggerGoogleCast={() => void handleTriggerGoogleCast()}
          onDisconnectGoogleCast={handleDisconnectGoogleCast}
          onTogglePlay={() => void handleTogglePlay()}
          onPrev={handlePrev}
          onNext={handleNext}
          onSeek={handleSeek}
          onVolumeChange={handleVolumeChange}
          onToggleMute={handleToggleMute}
          onToggleShuffle={() => setShuffle((prev) => !prev)}
          onCycleRepeat={() =>
            setRepeat((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'))
          }
          onToggleQueue={() => setIsQueueOpen((prev) => !prev)}
          onSelectOutput={handleSelectOutput}
          onScanOutputs={(prompt) => void handleScanOutputDevices(prompt)}
          onRefreshSpotifyDevices={spotifyUser ? handleRefreshSpotifyDevices : undefined}
          onAddCustomOutput={handleAddCustomOutput}
          onRemoveCustomOutput={handleRemoveCustomOutput}
          onSelectTrackQuality={handleSelectTrackQuality}
          onOpenNowPlaying={() => {
            navigateToTab('listen-now');
            window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
          }}
        />
      )}

      {hasOpenedQueue && !isCurrentSourceRadio && (
        <Suspense fallback={null}>
          <QueueDrawer
            isOpen={isQueueOpen}
            isPinned={isQueuePinned}
            isDocked={Boolean(isQueuePinned && isWideDesktop)}
            queue={queue}
            currentIndex={currentIndex}
            onClose={() => setIsQueueOpen(false)}
            onTogglePin={() => {
              setIsQueuePinned((prev) => {
                const next = !prev;
                try {
                  window.localStorage.setItem('verlune_queue_pinned', String(next));
                } catch {
                  // Ignore storage errors
                }
                return next;
              });
            }}
            onSelectIndex={(idx) => void loadAndPlayIndex(idx, queue, true)}
            onMoveItem={handleMoveQueueItem}
            onRemoveItem={handleRemoveQueueItem}
            onClearUpcoming={handleClearUpcoming}
            onSaveQueueAsPlaylist={(name) => void handleSaveQueueAsPlaylist(name)}
          />
        </Suspense>
      )}
      {canAccessDiagnostics && hasOpenedDiagnostics && (
        <Suspense fallback={null}>
          <DiagnosticsModal
            isOpen={isDiagnosticsOpen}
            pocketbaseUrl={settings.pocketbaseUrl}
            onClose={() => setIsDiagnosticsOpen(false)}
          />
        </Suspense>
      )}
      <KeyboardShortcutsModal
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
        isLightTheme={(settings.theme ?? 'default') === 'silver-hifi'}
        canAccessDiagnostics={canAccessDiagnostics}
      />
      {hasOpenedCommandPalette && (
        <Suspense fallback={null}>
          <CommandPaletteModal
            isOpen={isCommandPaletteOpen}
            onClose={() => setIsCommandPaletteOpen(false)}
            isLightTheme={(settings.theme ?? 'default') === 'silver-hifi'}
            isPlaying={isPlaying}
            isCurrentSourceRadio={isCurrentSourceRadio}
            isKioskOpen={isKioskOpen}
            isCarModeOpen={isCarModeOpen}
            activeTab={activeTab}
            settings={settings}
            preferredStreamingQuality={settings.preferredStreamingQuality}
            catalogTracks={catalogTracks}
            favoriteStations={favoriteStations}
            favoriteTracks={favoriteTracks}
            radioStations={radioStations}
            outputDevices={allOutputDevices}
            activeOutputId={activeOutputId}
            onSelectTab={(tab) => navigateToTab(tab)}
            onOpenSpotify={handleOpenSpotify}
            onTogglePlay={() => void handleTogglePlay()}
            onToggleQueue={() => setIsQueueOpen((prev) => !prev)}
            onOpenShortcuts={() => setIsShortcutsOpen(true)}
            onToggleKiosk={() => setIsKioskOpen((prev) => !prev)}
            onToggleCarMode={() => setIsCarModeOpen((prev) => !prev)}
            onOpenWalkthrough={() => setIsWalkthroughOpen(true)}
            onOpenHomepage={handleVisitHomepage}
            onSelectCuratedRadioPack={handleSelectCuratedRadioPack}
            onCopySharePresetUrl={handleCopyCurrentPresetUrl}
            onSurpriseStation={() => void handleSurpriseStation()}
            onSearchLiveRadio={(q) => {
              setRadioFilters((prev) => ({ ...prev, query: q, tag: 'All' }));
              navigateToTab('live-radio');
            }}
            onTriggerFilePicker={triggerFilePicker}
            onPlayTrack={handlePlayTrack}
            onPlayFavoriteEntry={handlePlayFavoriteEntry}
            onPlayAlbum={handlePlayAlbum}
            onSelectOutput={handleSelectOutput}
            onUpdateSettings={handleUpdateSettings}
          />
        </Suspense>
      )}
      {hasOpenedKiosk && (
        <Suspense fallback={null}>
          <KioskStageModal
            isOpen={isKioskOpen}
            onClose={() => setIsKioskOpen(false)}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            isAudioActive={isPlaying && !isLeadInPending}
            duration={duration}
            volume={volume}
            muted={muted}
            analyser={managerRef.current?.getAnalyserNode() ?? null}
            useOrganicWaveFallback={managerRef.current?.isCorsWaveFallback() ?? false}
            visualizerBars={settings.visualizerBars}
            visualizerSensitivity={settings.visualizerSensitivity}
            visualizerColorMode={settings.visualizerColorMode}
            deckModel={settings.deckModel ?? 'direct-drive'}
            deckFinish={settings.deckFinish ?? 'black'}
            tonearmMovementEnabled={settings.tonearmMovementEnabled ?? true}
            onTogglePlay={() => void handleTogglePlay()}
            onPrev={handlePrev}
            onNext={handleNext}
            onSeek={handleSeek}
            onVolumeChange={handleVolumeChange}
            onToggleMute={handleToggleMute}
            onUpdateTrackLrc={handleUpdateTrackLrc}
          />
        </Suspense>
      )}
      {hasOpenedWalkthrough && (
        <Suspense fallback={null}>
          <LaunchWalkthroughModal
            isOpen={isWalkthroughOpen}
            onClose={() => setIsWalkthroughOpen(false)}
            onSelectTab={(tab) => navigateToTab(tab)}
            onOpenKiosk={() => setIsKioskOpen(true)}
            onOpenCarMode={() => setIsCarModeOpen(true)}
            onApplyFeaturedPreset={handleApplyFeaturedPreset}
            onSelectCuratedRadioPack={handleSelectCuratedRadioPack}
            onCopyCurrentPresetUrl={handleCopyCurrentPresetUrl}
          />
        </Suspense>
      )}
      {hasOpenedCarMode && (
        <Suspense fallback={null}>
          <CarModeView
            isOpen={isCarModeOpen}
            onClose={() => setIsCarModeOpen(false)}
            track={currentTrack}
            theme={settings.theme}
            isPlaying={isPlaying}
            duration={duration}
            muted={muted}
            isFavourite={isCurrentTrackFavorited}
            canSkipTracks={queue.length > 1 || Boolean(currentTrack.spotifyContextUri)}
            playbackSpeed={playbackSpeed}
            onCyclePlaybackSpeed={handleCyclePlaybackSpeed}
            onTogglePlay={() => void handleTogglePlay()}
            onPrev={handlePrev}
            onNext={handleNext}
            onSkipBackward={handleSkipBackward}
            onSkipForward={handleSkipForward}
            onSeek={handleSeek}
            onToggleMute={handleToggleMute}
            onToggleFavourite={
              currentTrack.id !== IDLE_EMPTY_TRACK_ID
                ? () => handleToggleFavoriteTrack(currentTrack)
                : undefined
            }
            onSurpriseStation={() => void handleSurpriseStation()}
          />
        </Suspense>
      )}
      {feedbackModalElement}
    </div>
  );
}
