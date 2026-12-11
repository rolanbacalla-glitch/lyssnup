import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import cobaltHorizonCover from './assets/images/album_cobalt_horizon_1795936405558.webp';
import { PlaybackManager } from './audio/PlaybackManager';
import type { SpotifyAdapterStatus } from './audio/SpotifyAdapter';
import type { UPnPBridgeMode, UPnPSocketStatus } from './audio/UPnPBridgeAdapter';
import { AmbientMeshBackground } from './components/AmbientMeshBackground';
import { BottomControlDock } from './components/BottomControlDock';
import { getInitialVisualizerMode, type VisualizerMode } from './components/FrequencyVisualizer';
import { GlobalDropOverlay } from './components/GlobalDropOverlay';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { LiquidGlassFilter } from './components/LiquidGlassFilter';
import type { RadioBrowserFilters } from './components/LiveRadioView';
import { MobileBottomDock, MobileTopBar } from './components/MobileBottomDock';
import { MobileHomeView } from './components/MobileHomeView';
import { MobilePortraitLock } from './components/MobilePortraitLock';
import { NowPlayingStage } from './components/NowPlayingStage';
import { MobileNowPlayingView } from './components/MobileNowPlayingView';
import { SidebarNav } from './components/SidebarNav';

const CommandPaletteModal = lazyWithRetry(() =>
  import('./components/CommandPaletteModal').then((m) => ({
    default: m.CommandPaletteModal,
  }))
);
const DesktopAppInstallView = lazyWithRetry(() =>
  import('./components/DesktopAppInstallView').then((m) => ({
    default: m.DesktopAppInstallView,
  }))
);
const DiagnosticsModal = lazyWithRetry(() =>
  import('./components/DiagnosticsModal').then((m) => ({
    default: m.DiagnosticsModal,
  }))
);
const KioskStageModal = lazyWithRetry(() =>
  import('./components/KioskStageModal').then((m) => ({
    default: m.KioskStageModal,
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
const StreamingView = lazyWithRetry(() =>
  import('./components/StreamingView').then((m) => ({ default: m.StreamingView }))
);
const UPnPNetworkView = lazyWithRetry(() =>
  import('./components/UPnPNetworkView').then((m) => ({
    default: m.UPnPNetworkView,
  }))
);
import { useMobileWakeLock } from './hooks/useMobileWakeLock';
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
import { detectPreferredCountryCode, getCountryName } from './services/localeService';
import {
  enrichTrackMetadata,
  ensureAcceptableAlbumArtwork,
  fetchLiveRadioMetadata,
  probeImageResolution,
  subscribeToLiveRadioMetadata,
  type LiveRadioMetadataPayload,
} from './services/metadataEnrichmentService';
import { playbackTimeStore } from './services/playbackTimeStore';
import { scrobbleTrack } from './services/scrobbleService';
import {
  createCustomNetworkOutputEndpoint,
  discoverAttachedHardwareOutputs,
  loadSavedCustomOutputEndpoints,
  saveCustomOutputEndpoints,
} from './services/outputDeviceDiscoveryService';
import { PocketBaseRepository } from './services/pocketbaseService';
import {
  fetchRandomRadioStation,
  searchRadioStations,
  stationToTrack,
  type RadioStationWithQualities,
} from './services/radioBrowserService';
import {
  GoogleCastManager,
  type GoogleCastStatus,
} from './services/googleCastService';
import { airPlayController } from './services/airPlayService';
import { debugLogger } from './services/debugLogger';
import { isDiagnosticsOwnerEmail } from './services/diagnosticsAccess';
import {
  getActiveSpotifySessionTokens,
  getSavedSpotifyClientId,
  restoreSpotifySession,
  savePublicSpotifyClientId,
  spotifyService,
  type SpotifyConfigInfo,
} from './services/spotifyService';
import {
  networkVolumeSyncService,
  type DiscoveredLanOutputDevice,
} from './services/networkVolumeSyncService';
import {
  fetchTrackAudioProfile,
  getTrackAudioProfileKey,
} from './services/trackAudioProfileService';
import type {
  AudioSettings,
  ColorPalette,
  FolderImportSummary,
  ListeningHistoryEntry,
  NavTab,
  OutputDevice,
  OutputProtocolType,
  PersistedPlaybackState,
  RadioStation,
  RecentPlaybackItem,
  SavedPlaylist,
  ScreenWakeLockMode,
  SkippedAudioFileReport,
  SpotifyDevice,
  SpotifyUserProfile,
  StreamingProviderId,
  StreamingProviderState,
  StreamingQualityTier,
  Track,
  UPnPContainer,
  UPnPServer,
} from './types/media';
import { groupTracksIntoAlbums } from './utils/albumGrouping';
import {
  attachCollectionToTracks,
  isSamePlaybackCollection,
  resolveTrackCollection,
} from './utils/playbackCollection';
import {
  analyzeLocalAudioFile,
  checkUnsupportedAudioReason,
  extractFilesFromDataTransfer,
  isFolderCoverImageFilename,
  isSupportedAudioFilename,
  probeAndVerifyAudioPlayable,
  scoreCoverImageCandidate,
  type FileWithRelativePath,
} from './utils/audioFileAnalyzer';
import { extractArtworkVisuals } from './utils/colorExtractor';
import {
  generateStationBrandArtwork,
  resolveStationArtworkUrl,
} from './utils/stationArtwork';
import {
  attemptUniversalAudioTranscode,
  createCanonicalAudioObjectUrl,
  isPlaylistOrSidecarFile,
  parseM3uTrackOrderMap,
} from './utils/universalAudioTranscoder';

const FIRST_RUN_RADIO_INIT_KEY = 'lyssnup_first_run_radio_init';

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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef(0);

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname;
      const viewParam = new URLSearchParams(window.location.search).get('view');
      if (p === '/install' || p === '/install/' || viewParam === 'install') {
        return 'install';
      }
    }
    return 'listen-now';
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isInstallPath = window.location.pathname === '/install' || window.location.pathname === '/install/';
    if (activeTab === 'install' && !isInstallPath) {
      window.history.pushState(null, '', '/install');
    } else if (activeTab !== 'install' && isInstallPath) {
      window.history.pushState(null, '', '/');
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [activeTab]);

  useEffect(() => {
    const onPopState = () => {
      const p = window.location.pathname;
      if (p === '/install' || p === '/install/') {
        setActiveTab('install');
      } else {
        setActiveTab((prev) => (prev === 'install' ? 'listen-now' : prev));
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const [catalogTracks, setCatalogTracks] = useState<Track[]>([]);
  const [queue, setQueue] = useState<Track[]>(restoredQueue);
  const [currentIndex, setCurrentIndex] = useState<number>(restoredIndex);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState<boolean>(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(false);
  const [hasOpenedCommandPalette, setHasOpenedCommandPalette] = useState<boolean>(false);
  const [isKioskOpen, setIsKioskOpen] = useState<boolean>(false);
  const [hasOpenedKiosk, setHasOpenedKiosk] = useState<boolean>(false);
  const scrobbledTrackIdRef = useRef<string | null>(null);
  const [isLeadInPending, setIsLeadInPending] = useState<boolean>(false);
  const [duration, setDuration] = useState<number>(restoredTrack.duration);
  const [volume, setVolume] = useState<number>(initialPlayback?.volume ?? 0.8);
  const [muted, setMuted] = useState<boolean>(initialPlayback?.muted ?? false);
  const [shuffle, setShuffle] = useState<boolean>(false);
  const [repeat, setRepeat] = useState<'off' | 'all' | 'one'>('off');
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
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

  useEffect(() => {
    if (isCommandPaletteOpen) setHasOpenedCommandPalette(true);
  }, [isCommandPaletteOpen]);

  useEffect(() => {
    if (isKioskOpen) setHasOpenedKiosk(true);
  }, [isKioskOpen]);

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

  const [activeOutputId, setActiveOutputId] = useState<string>(OUTPUT_DEVICES[0].id);
  const [hardwareOutputs, setHardwareOutputs] = useState<OutputDevice[]>([]);
  const [lanCastDevices, setLanCastDevices] = useState<
    Array<{ id: string; name: string; model: string; host: string; port: number }>
  >([]);
  const [lanNetworkDevices, setLanNetworkDevices] = useState<DiscoveredLanOutputDevice[]>([]);
  const applyingRemoteSyncRef = useRef<boolean>(false);
  const activeOutputIdRef = useRef<string>(OUTPUT_DEVICES[0].id);
  const allOutputDevicesRef = useRef<OutputDevice[]>(OUTPUT_DEVICES);
  const activeSpotifyDeviceIdRef = useRef<string | null>(null);
  const spotifySdkDeviceIdRef = useRef<string | null>(null);
  const lastDirectCastVolAtRef = useRef<number>(0);
  const [customOutputs, setCustomOutputs] = useState<OutputDevice[]>(() =>
    loadSavedCustomOutputEndpoints()
  );
  const [isScanningOutputs, setIsScanningOutputs] = useState<boolean>(false);
  const castManagerRef = useRef<GoogleCastManager | null>(null);
  const [castStatus, setCastStatus] = useState<GoogleCastStatus>({
    sdkLoaded: false,
    isAvailable: false,
    isConnected: false,
    castState: 'NO_DEVICES_AVAILABLE',
    deviceName: '',
    sessionId: '',
    receiverAppId: 'CC1AD845',
    isMediaLoaded: false,
    isRemotePaused: true,
    remoteCurrentTime: 0,
    remoteDuration: 0,
    remoteVolume: 0.8,
    remoteMuted: false,
    activeCastTrackId: null,
    statusMessage: 'Initializing Google Cast SDK...',
  });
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
  const [libraryInitialFilter, setLibraryInitialFilter] = useState<
    'local' | 'upnp' | 'streaming' | 'spotify' | 'apple-music' | 'deezer' | 'amazon-music'
  >('local');

  const [upnpMode, setUpnpMode] = useState<UPnPBridgeMode>('demo');
  const [upnpServers, setUpnpServers] = useState<UPnPServer[]>(INITIAL_UPNP_SERVERS);
  const [upnpSocketStatus, setUpnpSocketStatus] = useState<UPnPSocketStatus>('demo-ready');
  const [upnpStatusMessage, setUpnpStatusMessage] = useState<string>(
    'Mount a local music folder or switch to Live Node Bridge to discover real UPnP/DLNA servers on your network.'
  );
  const [folderImportSummary, setFolderImportSummary] = useState<FolderImportSummary | null>(
    null
  );
  const [isImportingFolder, setIsImportingFolder] = useState<boolean>(false);

  // Locale-Aware Live Radio State (Restored or Defaults to detected locale / GB)
  const [countryCode, setCountryCode] = useState<string>(
    () => initialPlayback?.countryCode || detectPreferredCountryCode()
  );
  const [radioFilters, setRadioFilters] = useState<RadioBrowserFilters>({
    query: '',
    tag: 'All',
    minBitrate: 0,
    codec: 'ALL',
    sortBy: 'clickcount',
  });
  const [radioStations, setRadioStations] = useState<RadioStationWithQualities[]>([]);
  const [radioOffset, setRadioOffset] = useState<number>(0);
  const [hasMoreRadio, setHasMoreRadio] = useState<boolean>(false);
  const [isLoadingRadio, setIsLoadingRadio] = useState<boolean>(false);
  const [isLoadingMoreRadio, setIsLoadingMoreRadio] = useState<boolean>(false);
  const [isSurprisingRadio, setIsSurprisingRadio] = useState<boolean>(false);
  const [isEnrichingMetadata, setIsEnrichingMetadata] = useState<boolean>(false);

  // PocketBase Persistence State
  const [pocketbaseOnline, setPocketbaseOnline] = useState<boolean>(false);
  const [authUser, setAuthUser] = useState<{
    id: string;
    email: string;
    name?: string;
    avatarUrl?: string;
  } | null>(() => pbRef.current?.getAuthenticatedUser() ?? null);
  const canAccessDiagnostics = isDiagnosticsOwnerEmail(authUser?.email);
  const [isOwnerPublicPreview, setIsOwnerPublicPreview] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!canAccessDiagnostics) {
      setIsDiagnosticsOpen(false);
      setHasOpenedDiagnostics(false);
      setIsOwnerPublicPreview(false);
    }
  }, [canAccessDiagnostics]);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);
  const [favoriteStations, setFavoriteStations] = useState<RadioStation[]>(
    () => pbRef.current?.getCachedFavoriteStations() ?? []
  );
  const [savedPlaylists, setSavedPlaylists] = useState<SavedPlaylist[]>([]);
  const [listeningHistory, setListeningHistory] = useState<ListeningHistoryEntry[]>([]);
  const [recentItems, setRecentItems] = useState<RecentPlaybackItem[]>(
    () => pbRef.current?.getCachedRecentPlayback() ?? []
  );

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
      if (storedSurface === 'strip-cinema') {
        savedSurface = 'strip-standard';
      } else if (
        storedSurface === 'strip-compact' ||
        storedSurface === 'strip-standard' ||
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
    } else if (savedSurface !== 'strip-compact' && activeVisualizerModeRef.current === 'linear-vu-optical') {
      activeVisualizerModeRef.current = 'analog-vu';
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
      upnpBridgeUrl: 'ws://localhost:8080/upnp',
      pocketbaseUrl: import.meta.env.VITE_POCKETBASE_URL || 'https://pb.rolanbacalla.online',
    };
  });

  useMobileWakeLock({
    mode: settings.keepScreenAwake ?? 'always',
    isPlaying,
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
  const [ambientPalette, setAmbientPalette] = useState<ColorPalette>(currentTrack.palette);
  const [ambientLuminance, setAmbientLuminance] = useState<number>(0.32);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false
  );
  const [isMobileNowPlayingOpen, setIsMobileNowPlayingOpen] = useState<boolean>(false);
  const prevMobileTabRef = useRef<NavTab>('listen-now');
  const [hasLoadedRadioOnce, setHasLoadedRadioOnce] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [, setAudioGraphVersion] = useState<number>(0);

  useEffect(() => {
    if (activeTab !== 'settings' && activeTab !== 'install') {
      prevMobileTabRef.current = activeTab;
    }
  }, [activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = (e: MediaQueryListEvent) => {
      setIsMobileViewport(e.matches);
      if (!e.matches) {
        setIsMobileNowPlayingOpen(false);
      }
    };
    setIsMobileViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const radioSearchSeqRef = useRef(0);

  const loadStations = useCallback(
    async (code: string, activeFilters: RadioBrowserFilters) => {
      const seq = ++radioSearchSeqRef.current;
      setIsLoadingRadio(true);
      const res = await searchRadioStations({
        countryCode: code,
        query: activeFilters.query,
        tag: activeFilters.tag,
        minBitrate: activeFilters.minBitrate,
        codec: activeFilters.codec,
        sortBy: activeFilters.sortBy,
        offset: 0,
        limit: 24,
      });
      if (radioSearchSeqRef.current !== seq) return;
      setRadioStations(res.stations);
      setHasMoreRadio(res.hasMore);
      setRadioOffset(res.nextOffset);
      setIsLoadingRadio(false);
      setHasLoadedRadioOnce(true);
    },
    []
  );

  const handleLoadMoreStations = useCallback(async () => {
    if (isLoadingMoreRadio || !hasMoreRadio) return;
    setIsLoadingMoreRadio(true);
    const res = await searchRadioStations({
      countryCode,
      query: radioFilters.query,
      tag: radioFilters.tag,
      minBitrate: radioFilters.minBitrate,
      codec: radioFilters.codec,
      sortBy: radioFilters.sortBy,
      offset: radioOffset,
      limit: 24,
    });
    setRadioStations((prev) => {
      const seen = new Set(prev.map((s) => s.stationuuid));
      const additions = res.stations.filter((s) => !seen.has(s.stationuuid));
      return [...prev, ...additions];
    });
    setHasMoreRadio(res.hasMore);
    setRadioOffset(res.nextOffset);
    setIsLoadingMoreRadio(false);
  }, [countryCode, hasMoreRadio, isLoadingMoreRadio, radioFilters, radioOffset]);

  useEffect(() => {
    void loadStations(countryCode, radioFilters);
  }, [countryCode, radioFilters, loadStations]);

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
      setSpotifyUser(user);
      managerRef.current?.spotifyAdapter.configureSession(Boolean(user));
      const sdkReadyNow = Boolean(managerRef.current?.spotifyAdapter.getStatus().sdkReady);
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
                        : user.product === 'free'
                          ? 'Free'
                          : 'Connected'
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
    async (clientId?: string) => {
      setIsSpotifyLoggingIn(true);
      setSpotifyAuthError(null);
      try {
        const trimmedClientId = clientId?.trim();
        if (trimmedClientId) {
          savePublicSpotifyClientId(trimmedClientId);
          setStreamingProviders((prev) =>
            prev.map((p) => (p.id === 'spotify' ? { ...p, clientId: trimmedClientId } : p))
          );
        }
        const user = await spotifyService.loginWithPopup(trimmedClientId || undefined);
        applySpotifyConnectedUser(user);
        if (pbRef.current?.getAuthenticatedUser()) {
          void getActiveSpotifySessionTokens().then((tokens) => {
            if (tokens) {
              return pbRef.current?.saveSpotifySession(tokens);
            }
          });
        }
        debugLogger.implementation('SpotifyAuth', `Signed in to Spotify (${user.product})`);
        showToast(`Signed in to Spotify as ${user.displayName}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Spotify login failed';
        debugLogger.error('integration', 'SpotifyAuth', msg, err);
        setSpotifyAuthError(msg);
        showToast(msg);
      } finally {
        setIsSpotifyLoggingIn(false);
      }
    },
    [applySpotifyConnectedUser, showToast]
  );

  const handleSpotifyLogout = useCallback(async () => {
    await spotifyService.logout();
    setSpotifyAuthError(null);
    applySpotifyConnectedUser(null);
    void pbRef.current?.clearSpotifySession();
    showToast('Signed out of Spotify');
  }, [applySpotifyConnectedUser, showToast]);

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
      if (pbRef.current?.getAuthenticatedUser()) {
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

  const handleScanOutputDevices = useCallback(
    async (requestBrowserPrompt = false) => {
      setIsScanningOutputs(true);
      try {
        const [discovered, castRes, lanNetRes] = await Promise.all([
          discoverAttachedHardwareOutputs(requestBrowserPrompt),
          fetch('/api/cast/devices')
            .then((r) => (r.ok ? r.json() : { devices: [] }))
            .catch(() => ({ devices: [] })),
          networkVolumeSyncService.discoverNetworkDevices(),
          spotifyUser ? handleRefreshSpotifyDevices() : Promise.resolve(),
        ]);
        setHardwareOutputs(discovered);
        if (Array.isArray(castRes?.devices)) {
          setLanCastDevices(castRes.devices);
        }
        if (Array.isArray(lanNetRes)) {
          setLanNetworkDevices(lanNetRes);
        }
        if (requestBrowserPrompt) {
          showToast(
            discovered.length > 0
              ? `Discovered ${discovered.length} hardware DAC / audio output sink${discovered.length === 1 ? '' : 's'}`
              : 'Hardware & network audio scan complete'
          );
        }
      } finally {
        setIsScanningOutputs(false);
      }
    },
    [handleRefreshSpotifyDevices, showToast, spotifyUser]
  );

  useEffect(() => {
    void handleScanOutputDevices(false);
    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.addEventListener === 'function'
    ) {
      const onDeviceChange = () => {
        void handleScanOutputDevices(false);
      };
      navigator.mediaDevices.addEventListener('devicechange', onDeviceChange);
      return () => {
        navigator.mediaDevices.removeEventListener('devicechange', onDeviceChange);
      };
    }
    return undefined;
  }, [handleScanOutputDevices]);

  const allOutputDevices = useMemo<OutputDevice[]>(() => {
    const merged: OutputDevice[] = [];
    const seen = new Set<string>();
    const pushUnique = (dev: OutputDevice) => {
      if (!seen.has(dev.id)) {
        seen.add(dev.id);
        merged.push(dev);
      }
    };

    // 1. Default Web Audio Core + Attached Physical Hardware DACs & Sinks
    pushUnique(OUTPUT_DEVICES[0]);
    for (const hw of hardwareOutputs) {
      pushUnique(hw);
    }

    // 1b. Live Connected Google Cast Hardware Receiver (if a Cast session is active)
    if (castStatus.isConnected) {
      pushUnique({
        id: 'google-cast-active-session',
        name: `${castStatus.deviceName || 'Google Cast Receiver'} (Live Cast)`,
        category: 'chromecast',
        protocol: 'Chromecast Built-in',
        detail: `Connected Google Cast Session · App ${castStatus.receiverAppId}`,
        manufacturer: 'Google Cast Hardware Receiver',
        model: castStatus.deviceName || 'Chromecast / Nest Audio',
        maxResolution: '24-bit / 96 kHz Lossless Cast',
        signalPathQuality: 'lossless',
        signalPathSummary: `Source → Google Cast CAF Receiver (${castStatus.deviceName || 'Cast'}) → Hardware DAC`,
        isNetworkDiscovered: true,
        exclusiveMode: true,
      });
    }

    // 2. User-registered Custom Network / USB DAC Endpoints
    for (const custom of customOutputs) {
      pushUnique(custom);
    }

    // 3. Live-Discovered UPnP / DLNA Network Media Renderers (never include simulated demo servers)
    if (upnpSocketStatus === 'connected') {
      for (const srv of upnpServers) {
        if (srv.id === 'upnp-local-drive') continue;
        pushUnique({
          id: `upnp-renderer-${srv.id}`,
          name: srv.name,
          category: 'upnp-dlna',
          protocol: 'UPnP / DLNA Renderer',
          detail: `${srv.model} · AVTransport Renderer`,
          manufacturer: srv.manufacturer,
          model: srv.model,
          ipAddress: srv.ipAddress,
          maxResolution: '24-bit / 192 kHz',
          signalPathQuality: 'lossless',
          signalPathSummary: `FLAC / PCM Source → UPnP AVTransport 2.0 → ${srv.name} (${srv.ipAddress})`,
          isNetworkDiscovered: true,
        });
      }
    }

    // 3b. Live Spotify Connect Network Players
    for (const dev of spotifyDevices) {
      if (!dev.id || dev.id === spotifySdkStatus.sdkDeviceId) continue;
      const metaParts = [
        dev.type || 'Network Player',
        dev.is_active ? 'Active' : null,
        dev.is_restricted ? 'Restricted' : null,
        typeof dev.volume_percent === 'number' ? `${dev.volume_percent}%` : null,
      ].filter(Boolean);
      pushUnique({
        id: `spotify-connect-${dev.id}`,
        spotifyDeviceId: dev.id,
        name: dev.name,
        category: 'spotify-connect',
        protocol: 'Spotify Connect',
        detail: metaParts.join(' · '),
        manufacturer: 'Spotify Connect',
        model: dev.type || 'Spotify Connect Player',
        maxResolution: 'Up to 24-bit / 44.1 kHz (Device Native)',
        signalPathQuality: 'high-quality',
        signalPathSummary: `Spotify Connect → ${dev.name} (${dev.type || 'Network Player'})`,
        isNetworkDiscovered: true,
      });
    }

    // 3c. Server-discovered LAN Chromecast / Google Cast Receivers (mDNS)
    const seenCastHosts = new Set<string>();
    for (const dev of lanCastDevices) {
      seenCastHosts.add(`${dev.host}:${dev.port}`);
      pushUnique({
        id: `lan-cast-${dev.id}`,
        name: dev.name,
        category: 'chromecast',
        protocol: 'Chromecast Built-in',
        detail: `${dev.model} · ${dev.host}:${dev.port}`,
        manufacturer: 'Google Cast',
        model: dev.model,
        ipAddress: dev.host,
        port: dev.port,
        maxResolution: '24-bit / 96 kHz Lossless Cast',
        signalPathQuality: 'lossless',
        signalPathSummary: `Source → Server CastV2 (${dev.host}:${dev.port}) → ${dev.name}`,
        isNetworkDiscovered: true,
      });
    }

    // 3d. Server-discovered LAN UPnP/OpenHome, AirPlay 2 & Roon Network Receivers
    for (const dev of lanNetworkDevices) {
      if (dev.category === 'chromecast' && seenCastHosts.has(`${dev.host}:${dev.port}`)) {
        continue;
      }
      pushUnique({
        id: dev.id,
        name: dev.name,
        category: dev.category,
        protocol: dev.protocol,
        detail: `${dev.model} · ${dev.host}:${dev.port}`,
        manufacturer: dev.manufacturer,
        model: dev.model,
        ipAddress: dev.host,
        port: dev.port,
        locationUrl: dev.locationUrl,
        maxResolution:
          dev.category === 'airplay' ? '24-bit / 48 kHz ALAC' : '24-bit / 192 kHz',
        signalPathQuality: dev.category === 'airplay' ? 'high-quality' : 'lossless',
        signalPathSummary: `Source → ${dev.protocol} (${dev.host}:${dev.port}) → ${dev.name}`,
        isNetworkDiscovered: true,
      });
    }

    return merged;
  }, [
    castStatus.deviceName,
    castStatus.isConnected,
    castStatus.receiverAppId,
    customOutputs,
    hardwareOutputs,
    lanCastDevices,
    lanNetworkDevices,
    spotifyDevices,
    spotifySdkStatus.sdkDeviceId,
    upnpServers,
    upnpSocketStatus,
  ]);

  useEffect(() => {
    activeOutputIdRef.current = activeOutputId;
  }, [activeOutputId]);

  useEffect(() => {
    allOutputDevicesRef.current = allOutputDevices;
  }, [allOutputDevices]);

  useEffect(() => {
    activeSpotifyDeviceIdRef.current = activeSpotifyDeviceId;
  }, [activeSpotifyDeviceId]);

  useEffect(() => {
    spotifySdkDeviceIdRef.current = spotifySdkStatus.sdkDeviceId;
  }, [spotifySdkStatus.sdkDeviceId]);

  const getLanCastDevice = useCallback(
    (outputId: string, devices: OutputDevice[]): OutputDevice | null => {
      if (outputId === 'google-cast-active-session') return null;
      const dev = devices.find((d) => d.id === outputId);
      if (!dev) return null;
      if (
        outputId.startsWith('lan-cast-') ||
        dev.category === 'chromecast' ||
        dev.protocol === 'Chromecast Built-in'
      ) {
        return dev;
      }
      return null;
    },
    []
  );

  const handleDisconnectGoogleCast = useCallback(() => {
    castManagerRef.current?.disconnectSession(true);
    managerRef.current?.setVolume(
      latestAudioVolRef.current.volume,
      latestAudioVolRef.current.muted
    );
    setActiveOutputId(OUTPUT_DEVICES[0].id);
    showToast('Disconnected from Google Cast device');
  }, [showToast]);

  const handleTriggerGoogleCast = useCallback(async () => {
    const castMgr = castManagerRef.current;
    if (!castMgr) return;

    // Tapping the Cast icon while already casting stops/disconnects the active Cast session
    if (castMgr.getStatus().isConnected) {
      handleDisconnectGoogleCast();
      return;
    }

    if (currentTrack.source === 'spotify') {
      showToast(
        'Spotify uses DRM — select a Spotify Connect speaker in Audio Zones or use Chrome Cast Tab.'
      );
      return;
    }

    const mediaEl = managerRef.current?.getActiveMediaElement() ?? null;
    const res = await castMgr.requestSession(mediaEl);
    if (!res.connected) {
      if (res.message && res.message !== 'Cast device picker closed') {
        showToast(res.message);
      }
      return;
    }

    setActiveOutputId('google-cast-active-session');
    // Mute local computer speakers while casting to the remote Google Cast device
    managerRef.current?.setVolume(latestAudioVolRef.current.volume, true);
    showToast(`Casting "${currentTrack.title}" to ${res.deviceName}`);

    const casted = await castMgr.loadAndCastTrack(currentTrack, {
      startTime: currentTrack.isLiveRadio ? 0 : playbackTimeStore.getSnapshot(),
      autoPlay: isPlaying,
    });
    if (casted && isPlaying) {
      setIsPlaying(true);
    } else if (!casted) {
      if (castMgr.getStatus().isConnected) {
        castMgr.disconnectSession(true);
      }
      managerRef.current?.setVolume(
        latestAudioVolRef.current.volume,
        latestAudioVolRef.current.muted
      );
      setActiveOutputId(OUTPUT_DEVICES[0].id);
    }
  }, [currentTrack, handleDisconnectGoogleCast, isPlaying, showToast]);

  const handleSelectOutput = useCallback(
    (id: string) => {
      const device = allOutputDevices.find((d) => d.id === id);
      if (!device) return;

      const isCastZone =
        id === 'google-cast-active-session' ||
        id.startsWith('lan-cast-') ||
        device.category === 'chromecast' ||
        device.protocol === 'Chromecast Built-in';

      // Never connect/mute when selecting a Cast receiver during Spotify DRM playback
      if (isCastZone && currentTrack.source === 'spotify') {
        if (
          id === 'google-cast-active-session' &&
          castManagerRef.current?.getStatus().isConnected
        ) {
          handleDisconnectGoogleCast();
          return;
        }
        showToast(
          `Use Spotify Connect or Chrome Cast Tab for ${device.name} during Spotify playback.`
        );
        return;
      }

      // If user clicked a server-discovered LAN Chromecast, route to it and only start casting if already playing
      if (id.startsWith('lan-cast-') && device.ipAddress) {
        const streamUrl = currentTrack.streamUrl;
        if (streamUrl && (streamUrl.startsWith('http://') || streamUrl.startsWith('https://'))) {
          setActiveOutputId(id);
          void networkVolumeSyncService.attachDevice(device);
          managerRef.current?.setVolume(latestAudioVolRef.current.volume, true);
          if (!isPlaying) {
            showToast(`Output routed to ${device.name}`);
            return;
          }
          showToast(`Casting "${currentTrack.title}" to ${device.name}...`);
          void fetch('/api/cast/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              host: device.ipAddress,
              port: device.port || 8009,
              contentUrl: streamUrl,
              title: currentTrack.title,
              artist: currentTrack.artist,
              album: currentTrack.album,
              coverUrl: currentTrack.coverUrl,
              streamType: currentTrack.isLiveRadio ? 'LIVE' : 'BUFFERED',
              currentTime: currentTrack.isLiveRadio ? 0 : playbackTimeStore.getSnapshot(),
            }),
          })
            .then(async (r) => {
              if (!r.ok) {
                const errData = (await r.json().catch(() => ({}))) as { error?: string };
                throw new Error(errData.error || 'CastV2 playback failed');
              }
              setIsPlaying(true);
              showToast(`Casting to ${device.name} via LAN CastV2`);
            })
            .catch((err) => {
              debugLogger.error('integration', 'GoogleCast:CastV2', 'Failed to cast to LAN device', err, {
                device: device.name,
              });
              managerRef.current?.setVolume(
                latestAudioVolRef.current.volume,
                latestAudioVolRef.current.muted
              );
              setActiveOutputId(OUTPUT_DEVICES[0].id);
              showToast(err instanceof Error ? err.message : 'Failed to cast to device');
            });
          return;
        }
      }

      // If user clicked a Google Cast / Chromecast zone and no Cast session is connected yet, launch the Google Cast picker
      // (Do not switch activeOutputId prematurely before the user completes the Cast picker)
      if (isCastZone && !castManagerRef.current?.getStatus().isConnected) {
        void handleTriggerGoogleCast();
        return;
      }

      // If switching away from an active LAN CastV2 device back to local/USB DAC
      if (!isCastZone && activeOutputId.startsWith('lan-cast-')) {
        void fetch('/api/cast/stop', { method: 'POST' }).catch(() => undefined);
        managerRef.current?.setVolume(
          latestAudioVolRef.current.volume,
          latestAudioVolRef.current.muted
        );
      }

      // If switching away from an active Google Cast session back to local/USB DAC
      if (!isCastZone && castManagerRef.current?.getStatus().isConnected) {
        castManagerRef.current.disconnectSession(true);
        managerRef.current?.setVolume(
          latestAudioVolRef.current.volume,
          latestAudioVolRef.current.muted
        );
      }

      // If user clicked a Spotify Connect network player, transfer Spotify Connect playback
      if (device.category === 'spotify-connect' && device.spotifyDeviceId) {
        if (activeOutputId.startsWith('lan-cast-')) {
          void fetch('/api/cast/stop', { method: 'POST' }).catch(() => undefined);
        }
        if (castManagerRef.current?.getStatus().isConnected) {
          castManagerRef.current.disconnectSession(true);
          managerRef.current?.setVolume(
            latestAudioVolRef.current.volume,
            latestAudioVolRef.current.muted
          );
        }
        void handleSelectSpotifyDevice(device.spotifyDeviceId);
        return;
      }

      // If switching away from an active Spotify Connect player back to local/USB DAC,
      // ALWAYS clear preferredDeviceId even if local SDK hasn't initialized yet so no
      // external network speaker stays silently targeted.
      if (activeOutputId.startsWith('spotify-connect-')) {
        void handleSelectSpotifyDevice(spotifySdkStatus.sdkDeviceId || null);
      }

      setActiveOutputId(id);

      // Route real browser audio sink if this is a physical computer / USB DAC sink
      if (device.sinkId !== undefined) {
        const sinkTarget = device.sinkId === 'default' ? '' : device.sinkId;
        void managerRef.current?.setOutputSinkId(sinkTarget);
      } else if (id === 'browser-webaudio') {
        void managerRef.current?.setOutputSinkId('');
      }

      const qualityTag =
        device.signalPathQuality === 'lossless'
          ? 'Lossless Bit-Perfect'
          : device.signalPathQuality === 'enhanced'
            ? 'Enhanced 64-bit DSP'
            : 'High-Quality Wireless';
      showToast(`Routed audio to ${device.name} (${qualityTag})`);
    },
    [
      activeOutputId,
      allOutputDevices,
      currentTrack.album,
      currentTrack.artist,
      currentTrack.coverUrl,
      currentTrack.isLiveRadio,
      currentTrack.source,
      currentTrack.streamUrl,
      currentTrack.title,
      handleDisconnectGoogleCast,
      handleSelectSpotifyDevice,
      handleTriggerGoogleCast,
      isPlaying,
      showToast,
      spotifySdkStatus.sdkDeviceId,
    ]
  );

  const handleAddCustomOutput = useCallback(
    (params: {
      name: string;
      protocol: OutputProtocolType;
      ipAddress: string;
      port?: number;
      maxResolution?: string;
    }) => {
      const created = createCustomNetworkOutputEndpoint(params);
      setCustomOutputs((prev) => {
        const next = [created, ...prev];
        saveCustomOutputEndpoints(next);
        return next;
      });
      setActiveOutputId(created.id);
      showToast(`Added & activated ${created.name} (${created.protocol})`);
    },
    [showToast]
  );

  const handleRemoveCustomOutput = useCallback(
    (id: string) => {
      setCustomOutputs((prev) => {
        const next = prev.filter((item) => item.id !== id);
        saveCustomOutputEndpoints(next);
        return next;
      });
      if (activeOutputId === id) {
        setActiveOutputId(OUTPUT_DEVICES[0].id);
      }
      showToast('Removed custom output zone');
    },
    [activeOutputId, showToast]
  );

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
  const currentTrackRef = useRef(currentTrack);
  currentTrackRef.current = currentTrack;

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

  useEffect(() => {
    scrobbledTrackIdRef.current = null;
  }, [currentTrack.id]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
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
  const countryCodeRef = useRef(countryCode);
  countryCodeRef.current = countryCode;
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

  // --- AirPlay (Safari / iOS): hand playback to a dedicated native <audio> element ---
  const airPlayLiveRef = useRef({ isPlaying, track: currentTrack });
  useEffect(() => {
    airPlayLiveRef.current = { isPlaying, track: currentTrack };
  }, [isPlaying, currentTrack]);

  useEffect(() => {
    airPlayController.setVolume(latestAudioVolRef.current.volume, latestAudioVolRef.current.muted);
    airPlayController.setHandoff({
      getLocalPosition: () => playbackTimeStore.getSnapshot(),
      onActivated: () => {
        // Keep local playback running (silently) so UI/progress stay in sync
        managerRef.current?.setVolume(latestAudioVolRef.current.volume, true);
        setActiveOutputId('airplay-active-session');
        showToast('Playing via AirPlay');
        airPlayController.loadTrack(airPlayLiveRef.current.track, airPlayLiveRef.current.isPlaying);
      },
      onDeactivated: () => {
        managerRef.current?.setVolume(
          latestAudioVolRef.current.volume,
          latestAudioVolRef.current.muted
        );
        setActiveOutputId((prev) =>
          prev === 'airplay-active-session' ? OUTPUT_DEVICES[0].id : prev
        );
        showToast('AirPlay disconnected');
      },
      onVolumeChange: (airPlayVol, airPlayMuted) => {
        const clamped = Math.max(0, Math.min(1, Math.round(airPlayVol * 100) / 100));
        setVolume((prev) => (Math.abs(prev - clamped) > 0.004 ? clamped : prev));
        setMuted(airPlayMuted);
        if (!applyingRemoteSyncRef.current) {
          networkVolumeSyncService.publishVolume(clamped, airPlayMuted, 'airplay', true);
        }
      },
    });
    return () => airPlayController.setHandoff(null);
  }, [showToast]);

  // Network Hardware & Multi-Client Volume Synchronization Bus (SSE + CastV2/UPnP/OpenHome/Roon)
  useEffect(() => {
    networkVolumeSyncService.setCallbacks({
      onRemoteVolumeUpdate: (syncState) => {
        const clamped = Math.max(0, Math.min(1, Math.round(syncState.volume * 100) / 100));
        applyingRemoteSyncRef.current = true;
        setVolume((prev) => (Math.abs(prev - clamped) > 0.004 ? clamped : prev));
        setMuted(syncState.muted);

        airPlayController.setVolume(clamped, syncState.muted);
        const castMgr = castManagerRef.current;
        const lanCastDev = getLanCastDevice(
          activeOutputIdRef.current,
          allOutputDevicesRef.current
        );
        if (castMgr?.getStatus().isConnected) {
          if (
            syncState.source !== 'google-cast-sdk' &&
            syncState.originClientId !== networkVolumeSyncService.clientId
          ) {
            castMgr.setRemoteVolume(clamped, syncState.muted);
          }
          managerRef.current?.setVolume(
            clamped,
            castMgr.isUsingFallbackRemotePlayback() ? syncState.muted : true
          );
        } else if (airPlayController.getStatus().isActive || lanCastDev) {
          managerRef.current?.setVolume(clamped, true);
        } else {
          managerRef.current?.setVolume(clamped, syncState.muted);
        }

        window.setTimeout(() => {
          applyingRemoteSyncRef.current = false;
        }, 120);
      },
    });
    networkVolumeSyncService.connect();
    return () => {
      networkVolumeSyncService.disconnect();
    };
  }, [getLanCastDevice]);

  useEffect(() => {
    const activeDevice = allOutputDevices.find((d) => d.id === activeOutputId);
    if (activeDevice) {
      void networkVolumeSyncService.attachDevice(activeDevice);
    }
  }, [activeOutputId, allOutputDevices]);

  // Mirror transport + track changes onto the AirPlay element while it is active
  useEffect(() => {
    if (!airPlayController.getStatus().isActive) return;
    airPlayController.loadTrack(currentTrack, isPlaying);
    if (isPlaying) airPlayController.play();
    else airPlayController.pause();
  }, [currentTrack, isPlaying]);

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
        manager.prepareForUserGesture(track.source);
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

      await manager.loadTrack(track, {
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

      const wasCasting = Boolean(castManagerRef.current?.getStatus().isConnected);
      if (wasCasting && track.source === 'spotify' && castManagerRef.current) {
        castManagerRef.current.disconnectSession(true);
        setActiveOutputId((prev) =>
          prev === 'google-cast-active-session' ? OUTPUT_DEVICES[0].id : prev
        );
        showToast(
          'Stopped Google Cast for Spotify DRM — use Spotify Connect or Chrome Cast Tab'
        );
      }
      const castMgr = castManagerRef.current;
      const isCasting =
        track.source !== 'spotify' && Boolean(castMgr?.getStatus().isConnected);
      const isFallbackRemoteCast =
        isCasting && Boolean(castMgr?.isUsingFallbackRemotePlayback());
      const lanCastDev =
        track.source !== 'spotify'
          ? getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)
          : null;
      const shouldMuteLocalOutput =
        (isCasting && !isFallbackRemoteCast) ||
        Boolean(lanCastDev) ||
        airPlayController.getStatus().isActive;
      manager.setVolume(
        latestAudioVolRef.current.volume,
        shouldMuteLocalOutput ? true : latestAudioVolRef.current.muted
      );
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
              manager.prepareForUserGesture(track.source);
            }
            setIsPlaying(true);
            setLeadInPendingSync(true);
            const usesLocalFileMedia = Boolean(!track.isLiveRadio && (track.objectUrl || track.streamUrl));
            if (track.isLiveRadio) {
              // Play live radio directly at target volume so initial audio is never trapped muted during buffering
              manager.setVolume(
                latestAudioVolRef.current.volume,
                shouldMuteLocalOutput ? true : latestAudioVolRef.current.muted
              );
              await manager.play();
              if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
                setLeadInPendingSync(false);
                manager.pause();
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
            } else if (usesLocalFileMedia) {
              // Start buffering/playing immediately under user gesture while muted, then unmute 0.7s after animation starts
              const leadInStart = performance.now();
              manager.setVolume(latestAudioVolRef.current.volume, true);
              await manager.play();
              if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
                setLeadInPendingSync(false);
                manager.pause();
                return;
              }
              const remainingMs = Math.max(0, 700 - (performance.now() - leadInStart));
              if (remainingMs > 0) {
                await new Promise((resolve) => setTimeout(resolve, remainingMs));
              }
              if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
                setLeadInPendingSync(false);
                manager.pause();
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
            } else if (track.source === 'spotify') {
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
          setIsPlaying(true);
          const updatedRecent = pbRef.current?.recordRecentPlayback(track, seekStart, nextQueue);
          if (updatedRecent) setRecentItems(updatedRecent);
          const updatedHist = await pbRef.current?.recordHistory(track);
          if (updatedHist) setListeningHistory(updatedHist);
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
    [getLanCastDevice, patchTrackInQueue, setLeadInPendingSync, showToast]
  );

  // Initialize Google Cast Web Sender SDK & sync remote Cast player events
  useEffect(() => {
    const castMgr = new GoogleCastManager({
      onStatusChange: (nextStatus) => {
        setCastStatus(nextStatus);
        if (!nextStatus.isConnected) {
          managerRef.current?.setVolume(
            latestAudioVolRef.current.volume,
            latestAudioVolRef.current.muted
          );
        }
      },
      onRemoteTimeUpdate: (remoteSec) => {
        playbackTimeStore.set(remoteSec);
      },
      onRemoteDurationChange: (remoteDur) => {
        if (remoteDur > 0) setDuration(remoteDur);
      },
      onRemotePlayStateChange: (remotePlaying) => {
        const status = castMgr.getStatus();
        if (!status.isConnected || !status.isMediaLoaded) return;
        setIsPlaying(remotePlaying);
        if (remotePlaying) {
          void managerRef.current?.play().catch(() => undefined);
        } else {
          managerRef.current?.pause();
        }
      },
      onRemoteVolumeChange: (remoteVol, remoteMuted) => {
        const clamped = Math.max(0, Math.min(1, Math.round(remoteVol * 100) / 100));
        setVolume((prev) => (Math.abs(prev - clamped) > 0.004 ? clamped : prev));
        setMuted(remoteMuted);
        managerRef.current?.setVolume(
          clamped,
          castMgr.isUsingFallbackRemotePlayback() ? remoteMuted : true
        );
        if (!applyingRemoteSyncRef.current) {
          networkVolumeSyncService.publishVolume(clamped, remoteMuted, 'google-cast-sdk', true);
        }
      },
      onRemoteTrackEnded: () => {
        maybeScrobbleTrack(currentTrackRef.current);
        handleNextRef.current();
      },
      onError: (msg) => {
        debugLogger.error('integration', 'GoogleCast', msg);
        showToast(msg);
      },
    });
    castManagerRef.current = castMgr;
    setCastStatus(castMgr.getStatus());
    return () => {
      castMgr.dispose();
      if (castManagerRef.current === castMgr) {
        castManagerRef.current = null;
      }
    };
  }, [showToast]);

  const hasCompletedRemoteRestoreRef = useRef(false);
  const pocketbaseSyncSeqRef = useRef(0);
  const lastAutoSyncedAuthKeyRef = useRef<string | null>(null);

  const syncPocketBase = useCallback(
    async (customUrl?: string, options?: { skipHealthCheck?: boolean }) => {
      const repo = pbRef.current;
      if (!repo) return;
      const syncSeq = ++pocketbaseSyncSeqRef.current;
      if (customUrl) {
        repo.setUrl(customUrl);
      }
      const startReqId = playbackRequestIdRef.current;
      const hadAuthBeforeSync = Boolean(repo.getAuthenticatedUser());
      const online =
        options?.skipHealthCheck && repo.getOnlineStatus()
          ? true
          : await repo.checkHealth();
      if (pocketbaseSyncSeqRef.current !== syncSeq) return;
      setPocketbaseOnline(online);

      const isAuthedNow = Boolean(repo.getAuthenticatedUser());
      const [favs, pls, hist, remotePlayback] = await Promise.all([
        repo.getFavoriteStations({ forceRemote: isAuthedNow }),
        repo.getPlaylists(),
        repo.getListeningHistory(),
        repo.getPlaybackState(),
      ]);
      if (pocketbaseSyncSeqRef.current !== syncSeq) return;

      const resolvedOnline = repo.getOnlineStatus();
      setPocketbaseOnline(resolvedOnline);
      setFavoriteStations(favs);
      setSavedPlaylists(pls);
      setListeningHistory(hist);

      const latestAuthUser = repo.getAuthenticatedUser();
      if (hadAuthBeforeSync && !latestAuthUser) {
        setAuthUser(null);
      }

      if (resolvedOnline && latestAuthUser) {
        const restoreTask = (async () => {
          try {
            const activeTokens = await getActiveSpotifySessionTokens();
            if (!activeTokens) {
              const savedSpotify = await repo.loadSpotifySession();
              if (savedSpotify) {
                if (savedSpotify.clientId) {
                  savePublicSpotifyClientId(savedSpotify.clientId);
                  setStreamingProviders((prev) =>
                    prev.map((p) =>
                      p.id === 'spotify' && !p.clientId
                        ? { ...p, clientId: savedSpotify.clientId }
                        : p
                    )
                  );
                }
                const restored = await restoreSpotifySession(savedSpotify);
                if (restored) {
                  const restoredUser = await spotifyService.checkSession();
                  if (restoredUser) {
                    setSpotifyAuthError(null);
                    applySpotifyConnectedUser(restoredUser);
                  }
                }
              }
            } else {
              await repo.saveSpotifySession(activeTokens);
            }
          } finally {
            initialPocketBaseSpotifyCheckedRef.current = true;
            if (initialLocalSpotifyCheckedRef.current) {
              setIsSpotifyRestoring(false);
            }
          }
        })();
        spotifyRestorePromiseRef.current = restoreTask;
        await restoreTask;
      } else {
        initialPocketBaseSpotifyCheckedRef.current = true;
        if (initialLocalSpotifyCheckedRef.current) {
          setIsSpotifyRestoring(false);
        }
      }

      if (pocketbaseSyncSeqRef.current !== syncSeq) return;

      // Only restore remote playback state ONCE during initial startup before the user starts playing.
      // Never reload or restart an active track when syncing PocketBase later (e.g. volume, login, or settings).
      if (
        !hasCompletedRemoteRestoreRef.current &&
        !hasCompletedFirstRunRadioRef.current &&
        resolvedOnline &&
        !hasUserInitiatedPlaybackRef.current &&
        playbackRequestIdRef.current === startReqId &&
        !latestSnapshotRef.current.wasPlaying &&
        remotePlayback &&
        (!initialPlaybackRef.current ||
          new Date(remotePlayback.updatedAt).getTime() >
            new Date(initialPlaybackRef.current.updatedAt).getTime())
      ) {
        hasCompletedRemoteRestoreRef.current = true;
        const sanitizedRemoteQueue = sanitizeRestoredQueue(remotePlayback.queue);
        const sanitizedRemoteIndex =
          sanitizedRemoteQueue.length > 0
            ? Math.min(Math.max(0, remotePlayback.currentIndex), sanitizedRemoteQueue.length - 1)
            : 0;
        initialPlaybackRef.current = {
          ...remotePlayback,
          queue: sanitizedRemoteQueue,
          currentIndex: sanitizedRemoteIndex,
        };
        latestAudioVolRef.current = {
          volume: remotePlayback.volume,
          muted: remotePlayback.muted,
        };
        setQueue(sanitizedRemoteQueue);
        setVolume(remotePlayback.volume);
        setMuted(remotePlayback.muted);
        if (remotePlayback.countryCode) {
          setCountryCode(remotePlayback.countryCode);
        }
        if (sanitizedRemoteQueue.length > 0) {
          void loadAndPlayIndex(
            sanitizedRemoteIndex,
            sanitizedRemoteQueue,
            false,
            remotePlayback.currentTime,
            { isInitialRestore: true }
          );
        }
      } else if (resolvedOnline) {
        hasCompletedRemoteRestoreRef.current = true;
      }
    },
    [applySpotifyConnectedUser, loadAndPlayIndex]
  );

  // Sync once on startup and whenever the signed-in account changes (without firing duplicate overlapping syncs)
  useEffect(() => {
    const authKey = authUser?.id ?? '__guest__';
    if (lastAutoSyncedAuthKeyRef.current === authKey) return;
    lastAutoSyncedAuthKeyRef.current = authKey;
    void syncPocketBase();
  }, [authUser?.id, syncPocketBase]);

  // If the user opens the Live Radio tab while signed in and remote favorites haven't synced yet, retry cleanly
  useEffect(() => {
    if (
      activeTab === 'live-radio' &&
      authUser?.id &&
      pbRef.current &&
      !pbRef.current.hasSyncedRemoteFavoritesForCurrentUser()
    ) {
      void syncPocketBase();
    }
  }, [activeTab, authUser?.id, syncPocketBase]);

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

  // First-time load: automatically play the #1 most popular radio station for the user's detected locale
  useEffect(() => {
    if (
      !hasLoadedRadioOnce ||
      !isFirstRunRadioCandidateRef.current ||
      hasCompletedFirstRunRadioRef.current ||
      hasUserInitiatedPlaybackRef.current ||
      queue.length > 0
    ) {
      return;
    }
    let cancelled = false;
    const launchTopLocaleStation = async () => {
      let targetStations = radioStations;
      if (targetStations.length === 0 && countryCodeRef.current !== 'ALL') {
        const fallback = await searchRadioStations({
          countryCode: 'ALL',
          query: '',
          tag: 'All',
          minBitrate: 0,
          codec: 'ALL',
          sortBy: 'clickcount',
          offset: 0,
          limit: 24,
        });
        if (cancelled) return;
        if (fallback.stations.length > 0) {
          setRadioStations(fallback.stations);
          setHasMoreRadio(fallback.hasMore);
          setRadioOffset(fallback.nextOffset);
          targetStations = fallback.stations;
        }
      }
      const topStation = targetStations[0];
      if (!topStation || cancelled || hasUserInitiatedPlaybackRef.current) return;
      isFirstRunRadioCandidateRef.current = false;
      hasCompletedFirstRunRadioRef.current = true;
      try {
        window.localStorage.setItem(FIRST_RUN_RADIO_INIT_KEY, '1');
      } catch {
        // Ignore storage errors
      }
      const topTrack = stationToTrack(topStation, settings.preferredStreamingQuality);
      setQueue([topTrack]);
      void loadAndPlayIndex(0, [topTrack], true, 0, { isInitialAutoplay: true });
    };
    void launchTopLocaleStation();
    return () => {
      cancelled = true;
    };
  }, [
    hasLoadedRadioOnce,
    loadAndPlayIndex,
    queue.length,
    radioStations,
    settings.preferredStreamingQuality,
  ]);

  // If browser autoplay policy blocked first-load audio, unlock immediately on the first user interaction
  useEffect(() => {
    const unlockPendingAutoplay = () => {
      const pending = pendingAutoplayUnlockRef.current;
      if (!pending) return;
      pendingAutoplayUnlockRef.current = null;
      if (hasUserInitiatedPlaybackRef.current) return;
      const snap = latestSnapshotRef.current;
      if (snap.wasPlaying) return;
      const active = snap.queue[snap.currentIndex];
      if (!active || active.id !== pending.id) return;
      managerRef.current?.prepareForUserGesture(active.source);
      void loadAndPlayIndex(snap.currentIndex, snap.queue, true, 0);
    };
    window.addEventListener('pointerdown', unlockPendingAutoplay, { passive: true });
    window.addEventListener('keydown', unlockPendingAutoplay);
    return () => {
      window.removeEventListener('pointerdown', unlockPendingAutoplay);
      window.removeEventListener('keydown', unlockPendingAutoplay);
    };
  }, [loadAndPlayIndex]);

  // Keep latest playback snapshot ready for shutdown/close persistence & periodic saves
  const latestSnapshotRef = useRef<PersistedPlaybackState>({
    queue: restoredQueue,
    currentIndex: restoredIndex,
    currentTime: initialPlayback?.currentTime ?? 0,
    volume: initialPlayback?.volume ?? 0.8,
    muted: initialPlayback?.muted ?? false,
    wasPlaying: false,
    countryCode,
    updatedAt: new Date().toISOString(),
  });

  useEffect(() => {
    latestSnapshotRef.current = {
      queue,
      currentIndex,
      currentTime: playbackTimeStore.getSnapshot(),
      volume,
      muted,
      wasPlaying: isPlaying,
      countryCode,
      updatedAt: new Date().toISOString(),
    };
  }, [queue, currentIndex, volume, muted, isPlaying, countryCode]);

  // Persist structural playback changes immediately (track switch, play/pause, quality, volume, country)
  const initialStructKey = `${restoredQueue.map((t) => `${t.id}:${t.selectedQualityId ?? ''}`).join(',')}|${restoredIndex}|false|${initialPlayback?.volume ?? 0.8}|${initialPlayback?.muted ?? false}|${initialPlayback?.countryCode || detectPreferredCountryCode()}`;
  const lastSavedStructKeyRef = useRef<string>(initialStructKey);
  useEffect(() => {
    const structKey = `${queue.map((t) => `${t.id}:${t.selectedQualityId ?? ''}`).join(',')}|${currentIndex}|${isPlaying}|${volume}|${muted}|${countryCode}`;
    if (structKey === lastSavedStructKeyRef.current) return;
    lastSavedStructKeyRef.current = structKey;
    const snapshot: PersistedPlaybackState = {
      queue,
      currentIndex,
      currentTime: playbackTimeStore.getSnapshot(),
      volume,
      muted,
      wasPlaying: isPlaying,
      countryCode,
      updatedAt: new Date().toISOString(),
    };
    initialPlaybackRef.current = snapshot;
    void pbRef.current?.savePlaybackState(snapshot);
  }, [queue, currentIndex, isPlaying, volume, muted, countryCode]);

  // Throttled progress persistence while playing without forcing 60fps App re-renders
  useEffect(() => {
    if (!isPlaying) return undefined;
    const timer = window.setInterval(() => {
      const active = currentTrackRef.current;
      const pos = playbackTimeStore.getSnapshot();
      pbRef.current?.savePlaybackStateLocal({
        ...latestSnapshotRef.current,
        currentTime: pos,
        updatedAt: new Date().toISOString(),
      });
      pbRef.current?.updateRecentProgress(active.id, pos, active);
      if (!active.isLiveRadio) {
        const activeCollection = resolveTrackCollection(active);
        setRecentItems((prev) =>
          prev.map((item) => {
            const matches =
              (activeCollection &&
                (item.collectionKey || resolveTrackCollection(item.track, item)?.key) ===
                  activeCollection.key) ||
              item.track.id === active.id;
            return matches
              ? {
                  ...item,
                  track: active,
                  progressSeconds: pos,
                }
              : item;
          })
        );
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  // Flush final playback source & position synchronously on shutdown / close / hide
  useEffect(() => {
    const flushState = () => {
      const pos = playbackTimeStore.getSnapshot();
      const snap = {
        ...latestSnapshotRef.current,
        currentTime: pos,
        updatedAt: new Date().toISOString(),
      };
      pbRef.current?.savePlaybackStateLocal(snap);
      const active = snap.queue[snap.currentIndex];
      if (active) {
        pbRef.current?.updateRecentProgress(active.id, pos, active);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushState();
      }
    };

    window.addEventListener('pagehide', flushState);
    window.addEventListener('beforeunload', flushState);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      flushState();
      window.removeEventListener('pagehide', flushState);
      window.removeEventListener('beforeunload', flushState);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const handleNext = useCallback(() => {
    if (queue.length === 0 || currentTrack.isLiveRadio) return;

    if (currentTrack.source === 'spotify' && currentTrack.spotifyContextUri && queue.length === 1) {
      void managerRef.current?.spotifyAdapter.nextTrack().catch((err) => {
        showToast(err instanceof Error ? err.message : 'Unable to skip to next Spotify track');
      });
      return;
    }

    if (repeat === 'one' && !currentTrack.isLiveRadio) {
      void loadAndPlayIndex(currentIndex, queue, true);
      return;
    }

    if (shuffle && queue.length > 1) {
      let randIdx = currentIndex;
      while (randIdx === currentIndex) {
        randIdx = Math.floor(Math.random() * queue.length);
      }
      void loadAndPlayIndex(randIdx, queue, true);
      return;
    }

    if (currentIndex + 1 < queue.length) {
      void loadAndPlayIndex(currentIndex + 1, queue, true);
    } else if (repeat === 'all') {
      void loadAndPlayIndex(0, queue, true);
    } else {
      setIsPlaying(false);
    }
  }, [currentIndex, currentTrack.isLiveRadio, currentTrack.source, currentTrack.spotifyContextUri, loadAndPlayIndex, queue, repeat, showToast, shuffle]);

  useEffect(() => {
    handleNextRef.current = handleNext;
  }, [handleNext]);

  const handlePrev = useCallback(() => {
    if (currentTrack.isLiveRadio) return;
    if (playbackTimeStore.getSnapshot() > 3) {
      managerRef.current?.seek(0);
      playbackTimeStore.reset(0);
      return;
    }
    if (currentTrack.source === 'spotify' && currentTrack.spotifyContextUri && queue.length === 1) {
      void managerRef.current?.spotifyAdapter.previousTrack().catch((err) => {
        showToast(err instanceof Error ? err.message : 'Unable to return to previous Spotify track');
      });
      return;
    }
    const prevIdx = currentIndex > 0 ? currentIndex - 1 : queue.length - 1;
    void loadAndPlayIndex(prevIdx, queue, isPlaying);
  }, [
    currentIndex,
    currentTrack.isLiveRadio,
    currentTrack.source,
    currentTrack.spotifyContextUri,
    isPlaying,
    loadAndPlayIndex,
    queue,
    showToast,
  ]);

  const handleTogglePlay = useCallback(async () => {
    const manager = managerRef.current;
    if (!manager) return;
    const castMgr = castManagerRef.current;
    const rawCasting = Boolean(castMgr?.getStatus().isConnected);
    if (rawCasting && currentTrack.source === 'spotify' && castMgr) {
      castMgr.disconnectSession(true);
      setActiveOutputId((prev) =>
        prev === 'google-cast-active-session' ? OUTPUT_DEVICES[0].id : prev
      );
      manager.setVolume(
        latestAudioVolRef.current.volume,
        latestAudioVolRef.current.muted
      );
    }
    const isCasting =
      currentTrack.source !== 'spotify' && Boolean(castMgr?.getStatus().isConnected);
    const lanCastDev =
      currentTrack.source !== 'spotify'
        ? getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)
        : null;
    const shouldMuteLocal =
      (isCasting && !castMgr?.isUsingFallbackRemotePlayback()) ||
      Boolean(lanCastDev) ||
      airPlayController.getStatus().isActive;

    if (isPlaying) {
      playbackRequestIdRef.current += 1;
      manager.pause();
      if (isCasting) {
        castMgr?.pauseRemote();
      }
      if (lanCastDev?.ipAddress) {
        void fetch('/api/cast/stop', { method: 'POST' }).catch(() => undefined);
      }
      manager.setVolume(
        latestAudioVolRef.current.volume,
        shouldMuteLocal ? true : latestAudioVolRef.current.muted
      );
      setLeadInPendingSync(false);
      setIsPlaying(false);
    } else {
      if (queue.length === 0 || currentTrack.id === IDLE_EMPTY_TRACK_ID) {
        showToast('Choose a radio station, Spotify track, or local file to start listening');
        return;
      }
      hasUserInitiatedPlaybackRef.current = true;
      pendingAutoplayUnlockRef.current = null;
      // Unlock Web Audio synchronously within the user click gesture before any async work
      manager.prepareForUserGesture(currentTrack.source);
      const startPos = playbackTimeStore.getSnapshot();
      // If the active adapter has not finished loading this restored track yet (e.g. first load),
      // load and play cleanly via loadAndPlayIndex instead of calling play() on an empty adapter.
      if (!manager.isTrackLoaded(currentTrack)) {
        await loadAndPlayIndex(currentIndex, queue, true, currentTrack.isLiveRadio ? 0 : startPos);
        return;
      }
      const requestId = ++playbackRequestIdRef.current;
      try {
        if (isCasting && castMgr) {
          if (castMgr.getStatus().activeCastTrackId !== currentTrack.id) {
            void castMgr.loadAndCastTrack(currentTrack, {
              startTime: currentTrack.isLiveRadio ? 0 : startPos,
              autoPlay: true,
            });
          } else {
            castMgr.playRemote();
          }
        } else if (
          lanCastDev?.ipAddress &&
          currentTrack.streamUrl &&
          (currentTrack.streamUrl.startsWith('http://') ||
            currentTrack.streamUrl.startsWith('https://'))
        ) {
          void fetch('/api/cast/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              host: lanCastDev.ipAddress,
              port: lanCastDev.port || 8009,
              contentUrl: currentTrack.streamUrl,
              title: currentTrack.title,
              artist: currentTrack.artist,
              album: currentTrack.album,
              coverUrl: currentTrack.coverUrl,
              streamType: currentTrack.isLiveRadio ? 'LIVE' : 'BUFFERED',
              currentTime: currentTrack.isLiveRadio ? 0 : startPos,
            }),
          }).catch(() => undefined);
        }
        setIsPlaying(true);
        setLeadInPendingSync(true);
        const usesLocalFileMedia = Boolean(
          !currentTrack.isLiveRadio && (currentTrack.objectUrl || currentTrack.streamUrl)
        );
        if (currentTrack.isLiveRadio) {
          manager.setVolume(
            latestAudioVolRef.current.volume,
            shouldMuteLocal ? true : latestAudioVolRef.current.muted
          );
          await manager.play();
          if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
            setLeadInPendingSync(false);
            manager.pause();
            return;
          }
          const liveCastMgr = castManagerRef.current;
          const muteAfterPlay =
            (Boolean(liveCastMgr?.getStatus().isConnected) &&
              !liveCastMgr?.isUsingFallbackRemotePlayback()) ||
            Boolean(getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)) ||
            airPlayController.getStatus().isActive;
          manager.setVolume(
            latestAudioVolRef.current.volume,
            muteAfterPlay ? true : latestAudioVolRef.current.muted
          );
          setLeadInPendingSync(false);
        } else if (usesLocalFileMedia) {
          const leadInStart = performance.now();
          manager.setVolume(latestAudioVolRef.current.volume, true);
          await manager.play();
          if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
            setLeadInPendingSync(false);
            manager.pause();
            return;
          }
          const remainingMs = Math.max(0, 700 - (performance.now() - leadInStart));
          if (remainingMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, remainingMs));
          }
          if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
            setLeadInPendingSync(false);
            manager.pause();
            return;
          }
          const liveCastMgr = castManagerRef.current;
          const muteAfterLeadIn =
            (Boolean(liveCastMgr?.getStatus().isConnected) &&
              !liveCastMgr?.isUsingFallbackRemotePlayback()) ||
            Boolean(getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)) ||
            airPlayController.getStatus().isActive;
          manager.setVolume(
            latestAudioVolRef.current.volume,
            muteAfterLeadIn ? true : latestAudioVolRef.current.muted
          );
          setLeadInPendingSync(false);
        } else if (currentTrack.source === 'spotify') {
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
        if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) return;
        setLeadInPendingSync(false);
        setIsPlaying(true);
        const updatedRecent = pbRef.current?.recordRecentPlayback(
          currentTrack,
          playbackTimeStore.getSnapshot(),
          queue
        );
        if (updatedRecent) setRecentItems(updatedRecent);
        const updatedHist = await pbRef.current?.recordHistory(currentTrack);
        if (updatedHist) setListeningHistory(updatedHist);
      } catch (err) {
        if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) return;
        const liveCastMgr = castManagerRef.current;
        const muteOnErr =
          (Boolean(liveCastMgr?.getStatus().isConnected) &&
            !liveCastMgr?.isUsingFallbackRemotePlayback()) ||
          Boolean(getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)) ||
          airPlayController.getStatus().isActive;
        manager.setVolume(
          latestAudioVolRef.current.volume,
          muteOnErr ? true : latestAudioVolRef.current.muted
        );
        setLeadInPendingSync(false);
        setIsPlaying(false);
        showToast(
          err instanceof Error && err.message
            ? err.message
            : 'Click Play again to unlock browser audio playback.'
        );
      }
    }
  }, [
    currentIndex,
    currentTrack,
    getLanCastDevice,
    isPlaying,
    loadAndPlayIndex,
    queue,
    setLeadInPendingSync,
    showToast,
  ]);

  const handleSeek = useCallback((seconds: number) => {
    managerRef.current?.seek(seconds);
    if (castManagerRef.current?.getStatus().isConnected) {
      castManagerRef.current.seekRemote(seconds);
    }
    playbackTimeStore.reset(seconds);
  }, []);

  const applyOutputVolume = useCallback(
    (targetVol: number, targetMuted: boolean, immediateNetwork = false) => {
      const clamped = Math.max(0, Math.min(1, targetVol));
      latestAudioVolRef.current = { volume: clamped, muted: targetMuted };
      setVolume(clamped);
      setMuted(targetMuted);
      airPlayController.setVolume(clamped, targetMuted);

      const castMgr = castManagerRef.current;
      const castConnected = Boolean(castMgr?.getStatus().isConnected);
      const lanCastDev = getLanCastDevice(
        activeOutputIdRef.current,
        allOutputDevicesRef.current
      );

      if (castConnected && castMgr) {
        castMgr.setRemoteVolume(clamped, targetMuted);
        managerRef.current?.setVolume(
          clamped,
          castMgr.isUsingFallbackRemotePlayback() ? targetMuted : true
        );
      } else if (lanCastDev) {
        managerRef.current?.setVolume(clamped, true);
        if (lanCastDev.ipAddress) {
          const syncLatest = networkVolumeSyncService.getLatestState();
          const hubAlreadyAttached =
            syncLatest?.zoneId === lanCastDev.id && syncLatest?.hardwareConnected;
          const now = Date.now();
          if (!hubAlreadyAttached && (immediateNetwork || now - lastDirectCastVolAtRef.current >= 90)) {
            lastDirectCastVolAtRef.current = now;
            void fetch('/api/cast/volume', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                host: lanCastDev.ipAddress,
                port: lanCastDev.port || 8009,
                volume: clamped,
                muted: targetMuted,
                originClientId: networkVolumeSyncService.clientId,
              }),
            }).catch(() => undefined);
          }
        }
      } else if (airPlayController.getStatus().isActive) {
        managerRef.current?.setVolume(clamped, true);
      } else {
        managerRef.current?.setVolume(clamped, targetMuted);
      }

      const activeSpotifyId = activeSpotifyDeviceIdRef.current;
      const isRemoteSpotifyZone =
        activeOutputIdRef.current.startsWith('spotify-connect-') ||
        Boolean(
          activeSpotifyId &&
            spotifySdkDeviceIdRef.current &&
            activeSpotifyId !== spotifySdkDeviceIdRef.current
        );
      if (isRemoteSpotifyZone && !castConnected && !lanCastDev && currentTrackRef.current.source !== 'spotify') {
        managerRef.current?.spotifyAdapter.setRemoteConnectVolume(clamped, targetMuted);
      }

      if (!applyingRemoteSyncRef.current) {
        networkVolumeSyncService.publishVolume(clamped, targetMuted, 'ui', immediateNetwork);
      }
    },
    [getLanCastDevice]
  );

  const handleVolumeChange = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, nextVol));
      applyOutputVolume(clamped, clamped === 0, false);
    },
    [applyOutputVolume]
  );

  const handleToggleMute = useCallback(() => {
    const nextMuted = !muted;
    const nextVol = !nextMuted && volume <= 0.005 ? 0.15 : volume;
    applyOutputVolume(nextVol, nextMuted, true);
  }, [applyOutputVolume, muted, volume]);

  const handlePlayTrack = useCallback(
    (track: Track, seekStart = 0) => {
      managerRef.current?.prepareForUserGesture(track.source);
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

  const handleRemoveRecentItem = useCallback((collectionKeyOrTrackId: string) => {
    const updated = pbRef.current?.removeRecentPlayback(collectionKeyOrTrackId);
    if (updated) setRecentItems(updated);
  }, []);

  const handleSurpriseStation = useCallback(async () => {
    managerRef.current?.prepareForUserGesture('radio');
    setIsSurprisingRadio(true);
    try {
      const randomStation = await fetchRandomRadioStation(countryCode, radioFilters.tag);
      if (randomStation) {
        const track = stationToTrack(randomStation, settings.preferredStreamingQuality);
        handlePlayTrack(track);
        showToast(`Tuned into ${randomStation.name} (${randomStation.countrycode})`);
      }
    } finally {
      setIsSurprisingRadio(false);
    }
  }, [countryCode, handlePlayTrack, radioFilters.tag, settings.preferredStreamingQuality, showToast]);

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
      const preparedTracks = albumTracks.map((t) =>
        applyQualityToTrack(t, t.selectedQualityId ?? settings.preferredStreamingQuality)
      );
      const safeStart = Math.max(0, Math.min(startIndex, preparedTracks.length - 1));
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
              ? `${chosen.bitDepth} / ${chosen.sampleRate} ${chosen.format} · ${chosen.label}`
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
      if (patch.visualizerSurface !== undefined && patch.visualizerMode === undefined) {
        const curMode = activeVisualizerModeRef.current;
        if (
          patch.visualizerSurface === 'deck-frame' &&
          (curMode === 'analog-vu' || curMode === 'linear-vu-optical')
        ) {
          normalizedPatch = { ...patch, visualizerMode: 'ferrofluid' };
        } else if (
          patch.visualizerSurface !== 'strip-compact' &&
          curMode === 'linear-vu-optical'
        ) {
          normalizedPatch = { ...patch, visualizerMode: 'analog-vu' };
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
                ? `${chosen.bitDepth} / ${chosen.sampleRate} ${chosen.format} · ${chosen.label}`
                : p.qualitySpec,
            };
          })
        );
        setQueue((prev) => prev.map((t) => applyQualityToTrack(t, nextTier)));
        setCatalogTracks((prev) => prev.map((t) => applyQualityToTrack(t, nextTier)));
      }
    },
    []
  );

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

  const handleToggleFavoriteStation = useCallback(
    async (station: RadioStation) => {
      if (!pbRef.current) return;
      const updated = await pbRef.current.toggleFavoriteStation(station);
      setFavoriteStations(updated);
      const savedNow = updated.some((s) => s.stationuuid === station.stationuuid);
      showToast(
        savedNow ? `Saved "${station.name}" to favorites` : `Removed "${station.name}"`
      );
    },
    [showToast]
  );

  const handleSaveQueueAsPlaylist = useCallback(
    async (name: string) => {
      if (!pbRef.current) return;
      const updated = await pbRef.current.savePlaylist(name, queue);
      setSavedPlaylists(updated);
      showToast(`Saved playlist "${name}" (${queue.length} tracks)`);
    },
    [queue, showToast]
  );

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

  const handleDeletePlaylist = useCallback(
    async (id: string) => {
      if (!pbRef.current) return;
      const updated = await pbRef.current.deletePlaylist(id);
      setSavedPlaylists(updated);
      showToast('Playlist deleted');
    },
    [showToast]
  );

  const handleIngestAudioFiles = useCallback(
    async (
      rawInput: FileList | File[] | FileWithRelativePath[],
      options?: { isFolderMount?: boolean; switchToLibraryOrUpnp?: boolean }
    ) => {
      const normalizedEntries: FileWithRelativePath[] = Array.from(
        rawInput as ArrayLike<File | FileWithRelativePath>
      ).map((item) => {
        if ('file' in item && item.file instanceof File) {
          return item;
        }
        const f = item as File & { webkitRelativePath?: string };
        return {
          file: f,
          relativePath: f.webkitRelativePath || f.name,
        };
      });

      if (normalizedEntries.length === 0) return;

      setIsImportingFolder(true);

      try {
        // Discover local folder cover images per directory, ranking by resolution/size
        // and rejecting tiny Windows Media Player thumbnails (<14 KB, AlbumArtSmall.jpg, etc.)
        const folderCoverBest = new Map<string, { score: number; file: File }>();
        for (const entry of normalizedEntries) {
          if (isFolderCoverImageFilename(entry.file.name)) {
            const score = scoreCoverImageCandidate(entry.file.name, entry.file.size);
            if (score < 0) continue;
            const parts = entry.relativePath.split('/').filter(Boolean);
            const dirKey = parts.length > 1 ? parts.slice(0, -1).join('/') : '__root__';
            const existing = folderCoverBest.get(dirKey);
            if (!existing || score > existing.score) {
              folderCoverBest.set(dirKey, { score, file: entry.file });
            }
          }
        }

        const folderCovers = new Map<string, string>();
        for (const [dirKey, best] of folderCoverBest.entries()) {
          folderCovers.set(dirKey, URL.createObjectURL(best.file));
        }

        // First pass: Parse any .m3u / .m3u8 playlist files in album folders to extract fallback 1-based track ordering
        // while ensuring .m3u / .pls / .cue sidecars are NEVER misclassified as unsupported audio codecs!
        const m3uTrackOrderByDir = new Map<string, Map<string, number>>();
        for (const entry of normalizedEntries) {
          const lower = entry.file.name.trim().toLowerCase();
          if (lower.endsWith('.m3u') || lower.endsWith('.m3u8')) {
            const parts = entry.relativePath.split('/').filter(Boolean);
            const dirKey = parts.length > 1 ? parts.slice(0, -1).join('/') : '__root__';
            const parsedOrder = await parseM3uTrackOrderMap(entry.file);
            if (parsedOrder.size > 0) {
              const existing = m3uTrackOrderByDir.get(dirKey) ?? new Map<string, number>();
              for (const [k, v] of parsedOrder.entries()) {
                if (!existing.has(k)) {
                  existing.set(k, v);
                }
              }
              m3uTrackOrderByDir.set(dirKey, existing);
            }
          }
        }

        const skippedFiles: SkippedAudioFileReport[] = [];
        const candidateAudioEntries: FileWithRelativePath[] = [];

        for (const entry of normalizedEntries) {
          const fname = entry.file.name.trim();
          if (!fname || fname.startsWith('.')) {
            continue;
          }

          // Silently ignore all playlist & folder sidecar files (.m3u, .m3u8, .pls, .cue, .accurip, .log, .sfv, etc.)
          // even when the OS reports .m3u with file.type = "audio/x-mpegurl"
          if (isPlaylistOrSidecarFile(fname, entry.file.type)) {
            continue;
          }

          // Check if it's a supported or transcodable audio file (.flac, .wav, .mp3, .m4a, .alac, .aac, .ogg, .opus, .aiff, .dsf, .dff, .au, etc.)
          if (isSupportedAudioFilename(fname, entry.file.type)) {
            candidateAudioEntries.push(entry);
            continue;
          }

          // Check if it's an explicitly known proprietary codec (.wma, .ape, .wv, etc.) — still attempt universal transcode/rescue
          const unsupportedReason = checkUnsupportedAudioReason(fname);
          if (unsupportedReason) {
            candidateAudioEntries.push(entry);
          }
        }

        if (candidateAudioEntries.length === 0) {
          if (skippedFiles.length > 0) {
            showToast(
              `Skipped ${skippedFiles.length} unsupported audio file${skippedFiles.length === 1 ? '' : 's'} (${skippedFiles[0].ext}).`
            );
          } else {
            showToast(
              'No supported audio files found. Supported: FLAC, WAV, MP3, M4A/ALAC, AAC, OGG, OPUS, AIFF, DSF/DFF.'
            );
          }
          return;
        }

        const newTracks: Track[] = [];
        const formatTotals = new Map<string, { count: number; bitrateSum: number }>();
        let losslessCount = 0;
        let lossyCount = 0;
        let totalBitrateSum = 0;
        let detectedRootFolder = '';

        for (const entry of candidateAudioEntries) {
          const { file, relativePath } = entry;
          const lowerName = file.name.toLowerCase();
          let objectUrl: string | undefined = createCanonicalAudioObjectUrl(file);

          // 1. Parse binary headers first (FLAC STREAMINFO + Vorbis Comments + Picture, WAV fmt, ID3v2 + MPEG frame, Ogg, MP4)
          const analysis = await analyzeLocalAudioFile(file, relativePath, 0);

          let finalDuration = analysis.durationSeconds;
          let finalQualityBadge = analysis.qualityBadge;
          let finalSampleRate = analysis.sampleRateLabel;
          let finalBitDepth = analysis.bitDepth;

          const requiresDirectTranscode =
            lowerName.endsWith('.aiff') ||
            lowerName.endsWith('.aif') ||
            lowerName.endsWith('.aifc') ||
            lowerName.endsWith('.dsf') ||
            lowerName.endsWith('.dff') ||
            lowerName.endsWith('.au') ||
            lowerName.endsWith('.snd');

          // 2. If format is non-browser-native (AIFF, DSD, AU) or binary header didn't confirm direct playability,
          // probe with <audio> and automatically run the in-browser Universal Audio Transcoder to 16-bit Stereo WAV PCM!
          if (requiresDirectTranscode || !analysis.hasValidBinaryHeader || finalDuration <= 0) {
            const playability = requiresDirectTranscode
              ? { playable: false, duration: 0 }
              : await probeAndVerifyAudioPlayable(objectUrl);

            if (!playability.playable) {
              const transcoded = await attemptUniversalAudioTranscode(file);
              if (transcoded) {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                objectUrl = transcoded.objectUrl;
                if (transcoded.durationSeconds > 0) {
                  finalDuration = transcoded.durationSeconds;
                }
                const rateKhz = Number((transcoded.sampleRateHz / 1000).toFixed(1));
                finalQualityBadge = `${transcoded.transcodedFrom} · ${transcoded.bitDepthNum}-bit/${rateKhz}kHz PCM`;
                finalSampleRate = `${rateKhz} kHz`;
                finalBitDepth = `${transcoded.bitDepthNum}-bit`;
              } else {
                // Even if a proprietary container (.wma, .ape, .wv) cannot be raw-decoded by the browser,
                // rescue it with our Web Audio DSP engine fallback so it never blocks album import
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                objectUrl = undefined;
                if (finalDuration <= 0) {
                  finalDuration = 210;
                }
              }
            } else if (playability.duration > 0) {
              finalDuration = playability.duration;
            }
          }

          const pathParts = (relativePath || file.name).split('/').filter(Boolean);
          if (!detectedRootFolder && pathParts.length > 1) {
            detectedRootFolder = pathParts[0];
          }
          const dirKey = pathParts.length > 1 ? pathParts.slice(0, -1).join('/') : '__root__';
          const parentDirKey =
            pathParts.length > 2 ? pathParts.slice(0, -2).join('/') : '';

          // Resolve track number from binary tags, filename prefix, or .m3u playlist order in the same folder
          const m3uOrderMap = m3uTrackOrderByDir.get(dirKey);
          const resolvedTrackNumber =
            analysis.trackNumber ?? m3uOrderMap?.get(file.name.trim().toLowerCase());

          // Priority: 1. Embedded high-res FLAC/ID3 cover (>18KB), 2. Album folder cover, 3. Parent album cover (above CD 1/CD 2), 4. Root cover
          const folderCover =
            analysis.embeddedCoverUrl ||
            folderCovers.get(dirKey) ||
            (parentDirKey ? folderCovers.get(parentDirKey) : undefined) ||
            folderCovers.get(pathParts[0] || '') ||
            cobaltHorizonCover;

          const prevFmt = formatTotals.get(analysis.format) ?? { count: 0, bitrateSum: 0 };
          formatTotals.set(analysis.format, {
            count: prevFmt.count + 1,
            bitrateSum: prevFmt.bitrateSum + analysis.bitrateKbps,
          });

          if (analysis.isLossless) {
            losslessCount += 1;
          } else {
            lossyCount += 1;
          }
          totalBitrateSum += analysis.bitrateKbps;

          const sourceType = options?.isFolderMount || pathParts.length > 1 ? 'upnp' : 'local';

          newTracks.push({
            id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            title: analysis.title,
            artist: analysis.artist,
            album: analysis.album,
            duration: finalDuration,
            coverUrl: folderCover,
            palette: {
              primary: analysis.isLossless ? '#10b981' : '#1d4ed8',
              secondary: '#0f172a',
              tertiary: '#f59e0b',
              glow: analysis.isLossless
                ? 'rgba(16, 185, 129, 0.42)'
                : 'rgba(29, 78, 216, 0.45)',
            },
            source: sourceType,
            qualityBadge: finalQualityBadge,
            sampleRate: finalSampleRate,
            bitDepth: finalBitDepth,
            format: analysis.format,
            bitrateKbps: analysis.bitrateKbps,
            bitrateMode: analysis.bitrateMode,
            isLossless: analysis.isLossless,
            qualityTierLabel: analysis.qualityTierLabel,
            fileSizeLabel: analysis.fileSizeLabel,
            folderName: analysis.folderName,
            relativePath: analysis.relativePath,
            trackNumber: resolvedTrackNumber,
            discNumber: analysis.discNumber,
            lrcLyrics: '',
            objectUrl,
          });
        }

        if (newTracks.length === 0) {
          showToast(
            `None of the selected files could be decoded by the browser (${skippedFiles.length} unsupported).`
          );
          return;
        }

        const rootFolderName =
          detectedRootFolder ||
          newTracks[0]?.album ||
          newTracks[0]?.folderName ||
          'Local Computer Music Drive';

        const groupedNewAlbums = groupTracksIntoAlbums(newTracks);

        const formatBreakdown = Array.from(formatTotals.entries()).map(
          ([format, stats]) => ({
            format,
            count: stats.count,
            avgBitrateKbps: Math.round(stats.bitrateSum / Math.max(1, stats.count)),
          })
        );

        // Update FolderImportSummary immediately
        setFolderImportSummary({
          rootFolderName,
          importedAt: new Date().toISOString(),
          totalFilesScanned: normalizedEntries.length,
          playableTracksImported: newTracks.length,
          albumsDetected: groupedNewAlbums.length,
          artworkFilesMatched: folderCovers.size,
          highResCoversUpgraded: 0,
          losslessCount,
          lossyCount,
          averageBitrateKbps: Math.round(totalBitrateSum / newTracks.length),
          formatBreakdown,
          skippedAudioFiles: skippedFiles,
        });

        // Add all verified tracks (sorted by Album -> Disc -> Track#) to Unified Library catalog
        const sortedAlbumTracks = groupedNewAlbums.flatMap((a) => a.tracks);
        setCatalogTracks((prev) => [...sortedAlbumTracks, ...prev]);

        // Mount/update the Local Computer Drive server inside UPnP Media Servers grouped by Album
        setUpnpServers((prev) => {
          const existingLocalServer = prev.find((s) => s.id === 'upnp-local-drive');
          const combinedLocalTracks = existingLocalServer
            ? [
                ...sortedAlbumTracks,
                ...existingLocalServer.containers.flatMap((c) => c.tracks),
              ]
            : sortedAlbumTracks;

          const allLocalAlbums = groupTracksIntoAlbums(combinedLocalTracks);

          const containers: UPnPContainer[] = allLocalAlbums.map((alb, idx) => ({
            id: `local-album-container-${idx}-${alb.key.replace(/[^a-z0-9]+/g, '-')}`,
            title: `${alb.artist} — ${alb.album}`,
            itemCount: alb.tracks.length,
            tracks: alb.tracks,
          }));

          const localDriveServer: UPnPServer = {
            id: 'upnp-local-drive',
            name: `Local Drive · ${rootFolderName}`,
            manufacturer: 'Computer Local File System Bridge',
            model: `${allLocalAlbums.length} Albums · Direct Lossless & Bitrate Mount`,
            ipAddress: '127.0.0.1 (Local Drive)',
            status: 'online',
            containers,
          };

          const others = prev.filter((s) => s.id !== 'upnp-local-drive');
          return [localDriveServer, ...others];
        });

        // Add ordered album tracks to playback queue
        const nextQueue = [...queue, ...sortedAlbumTracks];
        const firstNewIndex = queue.length;
        setQueue(nextQueue);

        debugLogger.implementation('LibraryImport', `Imported ${sortedAlbumTracks.length} track(s) across ${groupedNewAlbums.length} album(s)`, {
          rootFolderName,
          losslessCount,
          lossyCount,
          skippedCount: skippedFiles.length,
        });

        showToast(
          groupedNewAlbums.length === 1 && sortedAlbumTracks.length === 1
            ? `Mounted "${sortedAlbumTracks[0].title}" · ${sortedAlbumTracks[0].bitrateKbps} kbps ${sortedAlbumTracks[0].format}`
            : `Mounted ${groupedNewAlbums.length} ${groupedNewAlbums.length === 1 ? 'Album' : 'Albums'} (${sortedAlbumTracks.length} tracks) from "${rootFolderName}"`
        );

        if (!isPlaying) {
          await loadAndPlayIndex(firstNewIndex, nextQueue, true);
        }
        void enrichActiveRadioOrTrack(sortedAlbumTracks[0]);

        // Background High-Resolution Cover Art Verification & 1000x1000 HD Upgrade Pipeline
        // Checks every imported Album against the >=500x500px minimum resolution acceptance criteria
        // and downloads 1000x1000+ HD covers for any album with missing or low-res (<500x500) artwork.
        void (async () => {
          let upgradedAlbumsCount = 0;
          for (const alb of groupedNewAlbums) {
            const artResult = await ensureAcceptableAlbumArtwork({
              artist: alb.artist,
              album: alb.album,
              title: alb.tracks[0]?.title,
              candidateCoverUrl: alb.coverUrl,
              fallbackCoverUrl: cobaltHorizonCover,
            });

            const ids = new Set(alb.tracks.map((t) => t.id));
            patchTracksByIds(ids, {
              coverUrl: artResult.coverUrl,
              coverResolution: artResult.resolutionLabel,
              coverSource: artResult.source,
              artworkUpgraded: artResult.wasUpgraded,
            });

            if (artResult.wasUpgraded) {
              upgradedAlbumsCount += 1;
              setFolderImportSummary((prev) =>
                prev
                  ? {
                      ...prev,
                      highResCoversUpgraded: upgradedAlbumsCount,
                    }
                  : prev
              );
            }
          }
        })();
      } finally {
        setIsImportingFolder(false);
      }
    },
    [
      enrichActiveRadioOrTrack,
      isPlaying,
      loadAndPlayIndex,
      patchTracksByIds,
      queue,
      showToast,
    ]
  );

  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        dragCounterRef.current += 1;
        setIsDraggingFile(true);
      }
    };

    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };

    const onDragLeave = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
        if (dragCounterRef.current === 0) {
          setIsDraggingFile(false);
        }
      }
    };

    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDraggingFile(false);
      if (e.dataTransfer) {
        const extracted = await extractFilesFromDataTransfer(e.dataTransfer);
        if (extracted.length > 0) {
          const isFolder = extracted.some((item) => item.relativePath.includes('/'));
          void handleIngestAudioFiles(extracted, { isFolderMount: isFolder });
        }
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);

    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleIngestAudioFiles]);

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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        if (!canAccessDiagnostics) return;
        e.preventDefault();
        setIsDiagnosticsOpen((prev) => !prev);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsShortcutsOpen(false);
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setIsSidebarExpanded((prev) => {
          const next = !prev;
          try {
            window.localStorage.setItem('lyssnup_sidebar_expanded', String(next));
          } catch {
            // Ignore storage errors
          }
          return next;
        });
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        void handleTogglePlay();
      } else if (e.code === 'ArrowRight' && !currentTrack.isLiveRadio) {
        e.preventDefault();
        handleSeek(Math.min(duration, playbackTimeStore.getSnapshot() + 5));
      } else if (e.code === 'ArrowLeft' && !currentTrack.isLiveRadio) {
        e.preventDefault();
        handleSeek(Math.max(0, playbackTimeStore.getSnapshot() - 5));
      } else if (e.code === 'ArrowUp' || e.key === 'AudioVolumeUp' || e.key === 'VolumeUp') {
        e.preventDefault();
        handleVolumeChange(Math.min(1, Number((volume + 0.06).toFixed(2))));
      } else if (e.code === 'ArrowDown' || e.key === 'AudioVolumeDown' || e.key === 'VolumeDown') {
        e.preventDefault();
        handleVolumeChange(Math.max(0, Number((volume - 0.06).toFixed(2))));
      } else if (e.key === 'AudioVolumeMute' || e.key === 'VolumeMute') {
        e.preventDefault();
        handleToggleMute();
      } else if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'm'
      ) {
        e.preventDefault();
        handleToggleMute();
      } else if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'n' &&
        !currentTrack.isLiveRadio
      ) {
        e.preventDefault();
        handleNext();
      } else if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'p' &&
        !currentTrack.isLiveRadio
      ) {
        e.preventDefault();
        handlePrev();
      } else if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'f'
      ) {
        e.preventDefault();
        setIsKioskOpen((prev) => !prev);
      } else if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'q' &&
        !currentTrack.isLiveRadio &&
        currentTrack.source !== 'radio'
      ) {
        setIsQueueOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canAccessDiagnostics,
    currentTrack.isLiveRadio,
    currentTrack.source,
    duration,
    handleNext,
    handlePrev,
    handleSeek,
    handleToggleMute,
    handleTogglePlay,
    handleVolumeChange,
    volume,
  ]);

  // OS MediaSession Song-First Synchronization (Lockscreen, CarPlay, macOS Control Center)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const stationName = currentTrack.radioStation?.name || currentTrack.title;
    const title = currentTrack.isLiveRadio
      ? currentTrack.liveTrackTitle || currentTrack.liveShowName || stationName
      : currentTrack.title;
    const artist = currentTrack.isLiveRadio
      ? currentTrack.liveTrackArtist || currentTrack.livePresenter || stationName
      : currentTrack.artist;
    const album = currentTrack.isLiveRadio
      ? currentTrack.liveTrackTitle || currentTrack.liveShowName
        ? currentTrack.liveTrackAlbum
          ? `${stationName} · ${currentTrack.liveTrackAlbum}`
          : stationName
        : 'Live Radio'
      : currentTrack.album;

    if (typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata({
        title,
        artist,
        album,
        artwork: currentTrack.coverUrl ? [{ src: currentTrack.coverUrl }] : [],
      });
    }
    ms.playbackState = isPlaying ? 'playing' : 'paused';
  }, [
    currentTrack.album,
    currentTrack.artist,
    currentTrack.coverUrl,
    currentTrack.isLiveRadio,
    currentTrack.livePresenter,
    currentTrack.liveShowName,
    currentTrack.liveTrackAlbum,
    currentTrack.liveTrackArtist,
    currentTrack.liveTrackTitle,
    currentTrack.radioStation?.name,
    currentTrack.title,
    isPlaying,
  ]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const trySetHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported MediaSessionAction in this browser
      }
    };
    trySetHandler('play', () => {
      if (!isPlaying) void handleTogglePlay();
    });
    trySetHandler('pause', () => {
      if (isPlaying) void handleTogglePlay();
    });
    trySetHandler('previoustrack', currentTrack.isLiveRadio ? null : handlePrev);
    trySetHandler('nexttrack', currentTrack.isLiveRadio ? null : handleNext);
    trySetHandler(
      'seekto',
      currentTrack.isLiveRadio
        ? null
        : (details) => {
            if (typeof details.seekTime === 'number') {
              handleSeek(details.seekTime);
            }
          }
    );
    return () => {
      trySetHandler('play', null);
      trySetHandler('pause', null);
      trySetHandler('previoustrack', null);
      trySetHandler('nexttrack', null);
      trySetHandler('seekto', null);
    };
  }, [currentTrack.isLiveRadio, handleNext, handlePrev, handleSeek, handleTogglePlay, isPlaying]);

  const handleUpdateProvider = useCallback(
    (id: StreamingProviderId, patch: Partial<StreamingProviderState>) => {
      setStreamingProviders((prev) =>
        prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
      );
      const adapter = managerRef.current?.getAdapterForSource(id);
      if (adapter && 'configureSession' in adapter) {
        (adapter as { configureSession: (v: boolean) => void }).configureSession(
          patch.status === 'connected'
        );
      }
    },
    []
  );

  const handleUpnpModeChange = useCallback(
    (mode: UPnPBridgeMode) => {
      setUpnpMode(mode);
      managerRef.current?.upnpAdapter.setBridgeMode(mode, settings.upnpBridgeUrl);
    },
    [settings.upnpBridgeUrl]
  );

  const handleUpnpWsUrlChange = useCallback((url: string) => {
    setSettings((prev) => ({ ...prev, upnpBridgeUrl: url }));
  }, []);

  const handleUpnpRefresh = useCallback(() => {
    managerRef.current?.upnpAdapter.refreshDiscovery();
  }, []);

  const triggerFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const triggerFolderPicker = useCallback(() => {
    const input = folderInputRef.current;
    if (!input) return;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.click();
  }, []);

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
      <MobilePortraitLock theme={settings.theme} />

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

      <div className="relative z-10 flex flex-1 flex-col sm:flex-row">
        <SidebarNav
          activeTab={activeTab}
          isExpanded={isSidebarExpanded}
          isMobileOpen={isMobileSidebarOpen}
          isQueueOpen={isQueueOpen}
          hideQueue={isCurrentSourceRadio}
          hideMobileQueue={isCurrentSourceRadio}
          queueCount={queue.length}
          onSelectTab={(tab) => {
            setActiveTab(tab);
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
          onToggleQueue={() => setIsQueueOpen((prev) => !prev)}
          onOpenShortcuts={() => setIsShortcutsOpen(true)}
          onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
          onOpenKiosk={() => setIsKioskOpen(true)}
          onTriggerFilePicker={triggerFilePicker}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <MobileTopBar
            activeTab={activeTab}
            onSelectTab={(tab) => setActiveTab(tab)}
            onBackFromSettings={() => setActiveTab(prevMobileTabRef.current)}
          />

          <main className={`flex-1 ${activeTab === 'listen-now' ? 'pb-4' : 'pb-6'}`}>
            {isMobileViewport && (activeTab === 'streaming' || activeTab === 'upnp') && (
              <div className="sm:hidden px-4 pt-3">
                <div className="grid grid-cols-2 gap-1 rounded-full bg-white/[0.06] border border-white/10 p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('streaming')}
                    className={`rounded-full py-2 text-xs font-semibold transition-all ${
                      activeTab === 'streaming'
                        ? 'bg-white text-[#070709] shadow'
                        : 'text-[#D1D5DB] hover:text-white'
                    }`}
                  >
                    Streaming Services
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('upnp')}
                    className={`rounded-full py-2 text-xs font-semibold transition-all ${
                      activeTab === 'upnp'
                        ? 'bg-white text-[#070709] shadow'
                        : 'text-[#D1D5DB] hover:text-white'
                    }`}
                  >
                    UPnP &amp; Local
                  </button>
                </div>
              </div>
            )}

            <div key={activeTab} className="verlune-tab-enter">
              {activeTab === 'listen-now' && (
                isMobileViewport ? (
                  <MobileHomeView
                    currentTrack={currentTrack}
                    isPlaying={isPlaying}
                    palette={ambientPalette}
                    recentItems={recentItems}
                    favoriteStations={favoriteStations}
                    localStations={radioStations}
                    countryCode={countryCode}
                    preferredStreamingQuality={settings.preferredStreamingQuality}
                    onTogglePlay={() => void handleTogglePlay()}
                    onOpenNowPlaying={() => setIsMobileNowPlayingOpen(true)}
                    onResumeRecentItem={handleResumeRecentItem}
                    onRemoveRecentItem={handleRemoveRecentItem}
                    onPlayStation={handlePlayTrack}
                    onToggleFavoriteStation={(station) => void handleToggleFavoriteStation(station)}
                    onNavigateTab={(tab) => setActiveTab(tab)}
                  />
                ) : (
                <NowPlayingStage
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
                    onRefreshRadioMetadata={() => void enrichActiveRadioOrTrack(currentTrack)}
                    onSelectTrackQuality={handleSelectTrackQuality}
                    onExploreRadioTag={(tag) => {
                      const formatted =
                        tag === 'All'
                          ? 'All'
                          : tag.replace(/\b\w/g, (ch) => ch.toUpperCase());
                      setRadioFilters((prev) => ({ ...prev, tag: formatted }));
                      setActiveTab('live-radio');
                    }}
                    onOpenSourceView={(source) => {
                      if (source === 'radio') setActiveTab('live-radio');
                      else if (source === 'upnp') setActiveTab('upnp');
                      else if (source === 'spotify') {
                        setLibraryInitialFilter('spotify');
                        setActiveTab('library');
                      } else if (
                        source === 'apple-music' ||
                        source === 'deezer' ||
                        source === 'amazon-music'
                      ) {
                        setActiveTab('streaming');
                      } else {
                        setLibraryInitialFilter('local');
                        setActiveTab('library');
                      }
                    }}
                    onOpenKiosk={() => setIsKioskOpen(true)}
                  />
                )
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
                  />
                )}

                {activeTab === 'upnp' && (
                  <UPnPNetworkView
                    mode={upnpMode}
                    wsUrl={settings.upnpBridgeUrl}
                    socketStatus={upnpSocketStatus}
                    statusMessage={upnpStatusMessage}
                    servers={upnpServers}
                    currentTrackId={currentTrack.id}
                    folderImportSummary={folderImportSummary}
                    isImportingFolder={isImportingFolder}
                    onModeChange={handleUpnpModeChange}
                    onWsUrlChange={handleUpnpWsUrlChange}
                    onRefresh={handleUpnpRefresh}
                    onPlayTrack={handlePlayTrack}
                    onPlayAlbum={handlePlayAlbum}
                    onAddToQueue={handleAddToQueue}
                    onQueueAlbum={handleQueueAlbum}
                    onTriggerFolderPicker={triggerFolderPicker}
                    onOpenLibrary={() => setActiveTab('library')}
                  />
                )}

                {activeTab === 'streaming' && (
                  <StreamingView
                    providers={streamingProviders}
                    spotifyUser={spotifyUser}
                    spotifyConfig={spotifyConfig}
                    spotifySdkStatus={spotifySdkStatus}
                    isSpotifyLoggingIn={isSpotifyLoggingIn}
                    isSpotifyRestoring={isSpotifyRestoring}
                    spotifyAuthError={spotifyAuthError}
                    onSpotifyLogin={handleSpotifyLogin}
                    onSpotifyLogout={handleSpotifyLogout}
                    onBrowseSpotifyLibrary={() => {
                      setLibraryInitialFilter('spotify');
                      setActiveTab('library');
                    }}
                    onOpenUpnpSetup={() => setActiveTab('upnp')}
                    onOpenBridgeInstall={() => setActiveTab('install')}
                    onOpenOutputSettings={() => setActiveTab('settings')}
                    onShowToast={showToast}
                    onUpdateProvider={handleUpdateProvider}
                    onChangeProviderQuality={handleChangeProviderQuality}
                    showOtherStreamingServices={canAccessDiagnostics && !isOwnerPublicPreview}
                  />
                )}

                {activeTab === 'library' && (
                  <LibraryView
                    tracks={catalogTracks}
                    playlists={savedPlaylists}
                    history={listeningHistory}
                    currentTrackId={currentTrack.id}
                    folderImportSummary={folderImportSummary}
                    isImportingFolder={isImportingFolder}
                    initialSourceFilter={libraryInitialFilter}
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
                    onAddToQueue={handleAddToQueue}
                    onQueueAlbum={handleQueueAlbum}
                    onLoadPlaylist={handleLoadPlaylist}
                    onDeletePlaylist={(id) => void handleDeletePlaylist(id)}
                    onTriggerFilePicker={triggerFilePicker}
                    onTriggerFolderPicker={triggerFolderPicker}
                  />
                )}

                {activeTab === 'install' && (
                  <DesktopAppInstallView
                    onOpenPlayer={() => setActiveTab('listen-now')}
                    onShowToast={showToast}
                  />
                )}

                {activeTab === 'settings' && (
                  <SettingsView
                    settings={settings}
                    outputDevices={allOutputDevices}
                    activeOutputId={activeOutputId}
                    pocketbaseOnline={pocketbaseOnline}
                    authUser={authUser}
                    authError={authError}
                    isSigningIn={isSigningIn}
                    onGoogleSignIn={() => {
                      if (!pbRef.current) return;
                      pbRef.current.setUrl(settings.pocketbaseUrl);
                      setAuthError(null);
                      setIsSigningIn(true);
                      void pbRef.current
                        .signInWithGoogle()
                        .then(async (user) => {
                          lastAutoSyncedAuthKeyRef.current = user.id;
                          setPocketbaseOnline(true);
                          setAuthUser(user);
                          showToast('Signed in with Google');
                          await syncPocketBase(undefined, { skipHealthCheck: true });
                        })
                        .catch((err: unknown) => {
                          setAuthError(
                            err instanceof Error
                              ? err.message
                              : 'Unable to sign in with Google.'
                          );
                        })
                        .finally(() => {
                          setIsSigningIn(false);
                        });
                    }}
                    onSignOut={() => {
                      pbRef.current?.signOut();
                      lastAutoSyncedAuthKeyRef.current = '__guest__';
                      setAuthUser(null);
                      setAuthError(null);
                      showToast('Signed out');
                    }}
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
                    onTestPocketbase={() => {
                      void syncPocketBase(settings.pocketbaseUrl).then(() => {
                        showToast('PocketBase sync check completed');
                      });
                    }}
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
                            setActiveTab('streaming');
                          }
                        : undefined
                    }
                    onOpenShortcuts={() => setIsShortcutsOpen(true)}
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
          <MobileNowPlayingView
            isOpen={isMobileNowPlayingOpen}
            onClose={() => setIsMobileNowPlayingOpen(false)}
            track={currentTrack}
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
            isFavourite={isCurrentRadioSaved}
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
              currentTrack.radioStation
                ? () => void handleToggleFavoriteStation(currentTrack.radioStation!)
                : undefined
            }
            onOpenQueue={() => setIsQueueOpen(true)}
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
          />
          <MobileBottomDock
            activeTab={activeTab}
            currentTrack={currentTrack}
            palette={ambientPalette}
            isPlaying={isPlaying}
            duration={duration}
            hasTrack={queue.length > 0 && currentTrack.id !== IDLE_EMPTY_TRACK_ID}
            hideMiniPlayer={isMobileNowPlayingOpen}
            onSelectTab={(tab) => setActiveTab(tab)}
            onTogglePlay={() => void handleTogglePlay()}
            onNext={handleMobileNext}
            onPrev={handleMobilePrev}
            onOpenNowPlaying={() => setIsMobileNowPlayingOpen(true)}
          />
        </>
      )}

      {activeTab !== 'listen-now' && queue.length > 0 && currentTrack.id !== IDLE_EMPTY_TRACK_ID && (
        <BottomControlDock
          currentTrack={currentTrack}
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
            setActiveTab('listen-now');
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
            activeTab={activeTab}
            settings={settings}
            preferredStreamingQuality={settings.preferredStreamingQuality}
            catalogTracks={catalogTracks}
            favoriteStations={favoriteStations}
            radioStations={radioStations}
            outputDevices={allOutputDevices}
            activeOutputId={activeOutputId}
            onSelectTab={(tab) => setActiveTab(tab)}
            onTogglePlay={() => void handleTogglePlay()}
            onToggleQueue={() => setIsQueueOpen((prev) => !prev)}
            onOpenShortcuts={() => setIsShortcutsOpen(true)}
            onToggleKiosk={() => setIsKioskOpen((prev) => !prev)}
            onSurpriseStation={() => void handleSurpriseStation()}
            onSearchLiveRadio={(q) => {
              setRadioFilters((prev) => ({ ...prev, query: q, tag: 'All' }));
              setActiveTab('live-radio');
            }}
            onTriggerFilePicker={triggerFilePicker}
            onPlayTrack={handlePlayTrack}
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
      <Analytics />
    </div>
  );
}
