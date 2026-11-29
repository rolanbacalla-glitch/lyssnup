import { useCallback, useEffect, useRef, useState } from 'react';
import cobaltHorizonCover from './assets/images/album_cobalt_horizon_1795936405558.jpg';
import { PlaybackManager } from './audio/PlaybackManager';
import type { UPnPBridgeMode, UPnPSocketStatus } from './audio/UPnPBridgeAdapter';
import { AmbientMeshBackground } from './components/AmbientMeshBackground';
import { BottomControlDock } from './components/BottomControlDock';
import { GlobalDropOverlay } from './components/GlobalDropOverlay';
import { LibraryView } from './components/LibraryView';
import { LiveRadioView } from './components/LiveRadioView';
import { NowPlayingStage } from './components/NowPlayingStage';
import { QueueDrawer } from './components/QueueDrawer';
import { SettingsView } from './components/SettingsView';
import { StreamingView } from './components/StreamingView';
import { TopNavPill } from './components/TopNavPill';
import { UPnPNetworkView } from './components/UPnPNetworkView';
import {
  ALL_CATALOG_TRACKS,
  DEMO_TRACKS,
  INITIAL_STREAMING_PROVIDERS,
  INITIAL_UPNP_SERVERS,
  OUTPUT_DEVICES,
} from './data/demoLibrary';
import { detectPreferredCountryCode } from './services/localeService';
import {
  enrichTrackMetadata,
  fetchBbcLatestSegment,
} from './services/metadataEnrichmentService';
import { PocketBaseRepository } from './services/pocketbaseService';
import { fetchStationsByCountry } from './services/radioBrowserService';
import type {
  AudioSettings,
  ColorPalette,
  ListeningHistoryEntry,
  NavTab,
  RadioStation,
  SavedPlaylist,
  StreamingProviderId,
  StreamingProviderState,
  Track,
  UPnPServer,
} from './types/media';
import { extractPaletteFromImage } from './utils/colorExtractor';

function parseAudioFilename(filename: string): { title: string; artist: string; ext: string } {
  const dotIdx = filename.lastIndexOf('.');
  const ext = dotIdx > 0 ? filename.slice(dotIdx + 1).toUpperCase() : 'AUDIO';
  const base = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
  const parts = base.split(' - ');
  if (parts.length >= 2) {
    return {
      artist: parts[0].trim(),
      title: parts.slice(1).join(' - ').trim(),
      ext,
    };
  }
  return {
    title: base.trim() || 'Untitled Local Track',
    artist: 'Local Audio File',
    ext,
  };
}

function probeAudioDuration(objectUrl: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 180;
      resolve(d);
    };
    audio.onerror = () => resolve(180);
    audio.src = objectUrl;
  });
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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef(0);

  const [activeTab, setActiveTab] = useState<NavTab>('listen-now');
  const [catalogTracks, setCatalogTracks] = useState<Track[]>(ALL_CATALOG_TRACKS);
  const [queue, setQueue] = useState<Track[]>(DEMO_TRACKS);
  const [currentIndex, setCurrentIndex] = useState<number>(0);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(DEMO_TRACKS[0].duration);
  const [volume, setVolume] = useState<number>(0.8);
  const [muted, setMuted] = useState<boolean>(false);
  const [shuffle, setShuffle] = useState<boolean>(false);
  const [repeat, setRepeat] = useState<'off' | 'all' | 'one'>('all');
  const [isQueueOpen, setIsQueueOpen] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

  const [activeOutputId, setActiveOutputId] = useState<string>(OUTPUT_DEVICES[0].id);
  const [streamingProviders, setStreamingProviders] = useState<StreamingProviderState[]>(
    INITIAL_STREAMING_PROVIDERS
  );

  const [upnpMode, setUpnpMode] = useState<UPnPBridgeMode>('demo');
  const [upnpServers, setUpnpServers] = useState<UPnPServer[]>(INITIAL_UPNP_SERVERS);
  const [upnpSocketStatus, setUpnpSocketStatus] = useState<UPnPSocketStatus>('demo-ready');
  const [upnpStatusMessage, setUpnpStatusMessage] = useState<string>(
    'Simulated local DLNA/UPnP media servers active.'
  );

  // Locale-Aware Live Radio State (Defaults to detected locale / GB)
  const [countryCode, setCountryCode] = useState<string>(() => detectPreferredCountryCode());
  const [radioStations, setRadioStations] = useState<RadioStation[]>([]);
  const [isLoadingRadio, setIsLoadingRadio] = useState<boolean>(false);
  const [isEnrichingMetadata, setIsEnrichingMetadata] = useState<boolean>(false);

  // PocketBase Persistence State
  const [pocketbaseOnline, setPocketbaseOnline] = useState<boolean>(false);
  const [favoriteStations, setFavoriteStations] = useState<RadioStation[]>([]);
  const [savedPlaylists, setSavedPlaylists] = useState<SavedPlaylist[]>([]);
  const [listeningHistory, setListeningHistory] = useState<ListeningHistoryEntry[]>([]);

  const [settings, setSettings] = useState<AudioSettings>({
    crossfadeSeconds: 4,
    loudnessNormalization: true,
    visualizerBars: 44,
    visualizerSensitivity: 1.1,
    targetSampleRate: '96 kHz',
    upnpBridgeUrl: 'ws://localhost:8080/upnp',
    pocketbaseUrl: import.meta.env.VITE_POCKETBASE_URL || 'http://127.0.0.1:8090',
  });

  const currentTrack = queue[currentIndex] ?? DEMO_TRACKS[0];
  const [ambientPalette, setAmbientPalette] = useState<ColorPalette>(currentTrack.palette);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  // Initialize PocketBase health check & load persisted collections
  const syncPocketBase = useCallback(async (customUrl?: string) => {
    const repo = pbRef.current;
    if (!repo) return;
    if (customUrl) {
      repo.setUrl(customUrl);
    }
    const online = await repo.checkHealth();
    setPocketbaseOnline(online);
    const [favs, pls, hist] = await Promise.all([
      repo.getFavoriteStations(),
      repo.getPlaylists(),
      repo.getListeningHistory(),
    ]);
    setFavoriteStations(favs);
    setSavedPlaylists(pls);
    setListeningHistory(hist);
  }, []);

  useEffect(() => {
    void syncPocketBase();
  }, [syncPocketBase]);

  // Load Radio Browser stations when country changes
  const loadStations = useCallback(async (code: string) => {
    setIsLoadingRadio(true);
    const list = await fetchStationsByCountry(code);
    setRadioStations(list);
    setIsLoadingRadio(false);
  }, []);

  useEffect(() => {
    void loadStations(countryCode);
  }, [countryCode, loadStations]);

  // Extract 3-4 dominant colors dynamically from active artwork
  useEffect(() => {
    let cancelled = false;
    setAmbientPalette(currentTrack.palette);
    void extractPaletteFromImage(currentTrack.coverUrl, currentTrack.palette).then(
      (extracted) => {
        if (!cancelled) {
          setAmbientPalette(extracted);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [currentTrack.id, currentTrack.coverUrl, currentTrack.palette]);

  // Subscribe to UPnP bridge discovery updates & persist to PocketBase
  useEffect(() => {
    const manager = managerRef.current;
    if (!manager) return;
    manager.upnpAdapter.setDiscoveryListener((servers, status, message) => {
      setUpnpServers(servers);
      setUpnpSocketStatus(status);
      if (message) setUpnpStatusMessage(message);
      void pbRef.current?.syncUpnpDevices(servers);
    });
    void pbRef.current?.syncUpnpDevices(INITIAL_UPNP_SERVERS);
    return () => {
      manager.dispose();
    };
  }, []);

  // Patch active track metadata cleanly in queue
  const patchTrackInQueue = useCallback((trackId: string, patch: Partial<Track>) => {
    setQueue((prev) =>
      prev.map((item) => (item.id === trackId ? { ...item, ...patch } : item))
    );
  }, []);

  // BBC Live Segment Polling + MusicBrainz / iTunes / LRCLIB Enrichment
  const enrichActiveRadioOrTrack = useCallback(
    async (track: Track) => {
      setIsEnrichingMetadata(true);
      try {
        if (track.isLiveRadio && track.radioStation?.bbcServiceId) {
          const bbc = await fetchBbcLatestSegment(track.radioStation.bbcServiceId);
          if (bbc) {
            const enriched = await enrichTrackMetadata(bbc.artist, bbc.title, !bbc.imageUrl);
            patchTrackInQueue(track.id, {
              liveTrackArtist: bbc.artist,
              liveTrackTitle: bbc.title,
              coverUrl: bbc.imageUrl || enriched.coverUrl || track.coverUrl,
              lrcLyrics: enriched.lrcLyrics || '',
            });
            return;
          }
        }

        // For local or UPnP tracks without lyrics or cover art, enrich automatically
        if (!track.isLiveRadio && (!track.lrcLyrics || track.album === 'Local File Drop')) {
          const enriched = await enrichTrackMetadata(
            track.artist,
            track.title,
            track.album === 'Local File Drop'
          );
          if (enriched.coverUrl || enriched.lrcLyrics) {
            patchTrackInQueue(track.id, {
              ...(enriched.coverUrl ? { coverUrl: enriched.coverUrl } : {}),
              ...(enriched.lrcLyrics ? { lrcLyrics: enriched.lrcLyrics } : {}),
            });
          }
        }
      } finally {
        setIsEnrichingMetadata(false);
      }
    },
    [patchTrackInQueue]
  );

  // Poll BBC live segments every 30 seconds when a BBC UK station is playing
  useEffect(() => {
    if (!currentTrack.isLiveRadio || !currentTrack.radioStation?.bbcServiceId) {
      return;
    }

    void enrichActiveRadioOrTrack(currentTrack);
    const interval = window.setInterval(() => {
      void enrichActiveRadioOrTrack(currentTrack);
    }, 30000);

    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack.id, currentTrack.radioStation?.bbcServiceId]);

  const handleNextRef = useRef<() => void>(() => {});

  const loadAndPlayIndex = useCallback(
    async (nextIndex: number, nextQueue: Track[], autoPlay: boolean) => {
      const manager = managerRef.current;
      const track = nextQueue[nextIndex];
      if (!manager || !track) return;

      setCurrentIndex(nextIndex);
      setCurrentTime(0);
      setDuration(track.duration);

      await manager.loadTrack(track, {
        onTimeUpdate: (time) => setCurrentTime(time),
        onDurationChange: (dur) => setDuration(dur),
        onEnded: () => handleNextRef.current(),
        onError: (msg) => {
          setIsPlaying(false);
          showToast(msg);
        },
      });

      manager.setVolume(volume, muted);

      if (autoPlay) {
        try {
          await manager.play();
          setIsPlaying(true);
          const updatedHist = await pbRef.current?.recordHistory(track);
          if (updatedHist) setListeningHistory(updatedHist);
        } catch {
          setIsPlaying(false);
        }
      } else {
        setIsPlaying(false);
      }
    },
    [muted, showToast, volume]
  );

  // Initialize first demo track on mount
  useEffect(() => {
    void loadAndPlayIndex(0, DEMO_TRACKS, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNext = useCallback(() => {
    if (queue.length === 0) return;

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
  }, [currentIndex, currentTrack.isLiveRadio, loadAndPlayIndex, queue, repeat, shuffle]);

  useEffect(() => {
    handleNextRef.current = handleNext;
  }, [handleNext]);

  const handlePrev = useCallback(() => {
    if (!currentTrack.isLiveRadio && currentTime > 3) {
      managerRef.current?.seek(0);
      setCurrentTime(0);
      return;
    }
    const prevIdx = currentIndex > 0 ? currentIndex - 1 : queue.length - 1;
    void loadAndPlayIndex(prevIdx, queue, isPlaying);
  }, [
    currentIndex,
    currentTime,
    currentTrack.isLiveRadio,
    isPlaying,
    loadAndPlayIndex,
    queue,
  ]);

  const handleTogglePlay = useCallback(async () => {
    const manager = managerRef.current;
    if (!manager) return;
    if (isPlaying) {
      manager.pause();
      setIsPlaying(false);
    } else {
      try {
        await manager.play();
        setIsPlaying(true);
        const updatedHist = await pbRef.current?.recordHistory(currentTrack);
        if (updatedHist) setListeningHistory(updatedHist);
      } catch {
        showToast('Click Play again to unlock browser audio playback.');
      }
    }
  }, [currentTrack, isPlaying, showToast]);

  const handleSeek = useCallback((seconds: number) => {
    managerRef.current?.seek(seconds);
    setCurrentTime(seconds);
  }, []);

  const handleVolumeChange = useCallback((nextVol: number) => {
    setVolume(nextVol);
    const nextMuted = nextVol === 0;
    setMuted(nextMuted);
    managerRef.current?.setVolume(nextVol, nextMuted);
  }, []);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    managerRef.current?.setVolume(volume, nextMuted);
  }, [muted, volume]);

  const handlePlayTrack = useCallback(
    (track: Track) => {
      const existingIdx = queue.findIndex((item) => item.id === track.id);
      if (existingIdx >= 0) {
        void loadAndPlayIndex(existingIdx, queue, true);
      } else {
        const nextQueue = [...queue];
        const insertAt = currentIndex + 1;
        nextQueue.splice(insertAt, 0, track);
        setQueue(nextQueue);
        void loadAndPlayIndex(insertAt, nextQueue, true);
      }
      if (track.isLiveRadio) {
        setActiveTab('listen-now');
      }
    },
    [currentIndex, loadAndPlayIndex, queue]
  );

  const handleAddToQueue = useCallback(
    (track: Track) => {
      setQueue((prev) => [...prev, track]);
      showToast(`Added "${track.title}" to Up Next`);
    },
    [showToast]
  );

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
      setQueue(playlist.tracks);
      void loadAndPlayIndex(0, playlist.tracks, true);
      setActiveTab('listen-now');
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
    async (files: FileList | File[]) => {
      const audioFiles = Array.from(files).filter(
        (f) =>
          f.type.startsWith('audio/') ||
          /\.(mp3|flac|wav|m4a|ogg|aac|alac)$/i.test(f.name)
      );

      if (audioFiles.length === 0) {
        showToast('Please drop supported audio files (MP3, FLAC, WAV, M4A, OGG).');
        return;
      }

      const newTracks: Track[] = [];
      for (const file of audioFiles) {
        const objectUrl = URL.createObjectURL(file);
        const parsed = parseAudioFilename(file.name);
        const probedDuration = await probeAudioDuration(objectUrl);

        newTracks.push({
          id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: parsed.title,
          artist: parsed.artist,
          album: 'Local File Drop',
          duration: probedDuration,
          coverUrl: cobaltHorizonCover,
          palette: {
            primary: '#1d4ed8',
            secondary: '#0f172a',
            tertiary: '#f59e0b',
            glow: 'rgba(29, 78, 216, 0.45)',
          },
          source: 'local',
          qualityBadge: `${parsed.ext} · LOCAL FILE`,
          sampleRate: '48 kHz',
          bitDepth: parsed.ext === 'FLAC' || parsed.ext === 'WAV' ? '24-bit' : '16-bit',
          format: parsed.ext,
          lrcLyrics: '',
          objectUrl,
        });
      }

      setCatalogTracks((prev) => [...newTracks, ...prev]);
      const nextQueue = [...queue, ...newTracks];
      const firstNewIndex = queue.length;
      setQueue(nextQueue);
      showToast(
        newTracks.length === 1
          ? `Playing "${newTracks[0].title}"`
          : `Added ${newTracks.length} local tracks to Up Next`
      );
      await loadAndPlayIndex(firstNewIndex, nextQueue, true);
      void enrichActiveRadioOrTrack(newTracks[0]);
    },
    [enrichActiveRadioOrTrack, loadAndPlayIndex, queue, showToast]
  );

  // Window-wide Drag & Drop support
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

    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDraggingFile(false);
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        void handleIngestAudioFiles(e.dataTransfer.files);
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

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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
        handleSeek(Math.min(duration, currentTime + 5));
      } else if (e.code === 'ArrowLeft' && !currentTrack.isLiveRadio) {
        e.preventDefault();
        handleSeek(Math.max(0, currentTime - 5));
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        handleVolumeChange(Math.min(1, Number((volume + 0.08).toFixed(2))));
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        handleVolumeChange(Math.max(0, Number((volume - 0.08).toFixed(2))));
      } else if (e.key.toLowerCase() === 'q') {
        setIsQueueOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentTime,
    currentTrack.isLiveRadio,
    duration,
    handleSeek,
    handleTogglePlay,
    handleVolumeChange,
    volume,
  ]);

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

  const isCurrentRadioSaved = Boolean(
    currentTrack.radioStation &&
      favoriteStations.some(
        (s) => s.stationuuid === currentTrack.radioStation?.stationuuid
      )
  );

  return (
    <div className="relative min-h-screen flex flex-col bg-[#070709] text-white selection:bg-white/25">
      {/* Hidden File Input for Local Audio Selection */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,.mp3,.flac,.wav,.m4a,.ogg"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleIngestAudioFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* 60fps Flowing Album-Art Mesh Background */}
      <AmbientMeshBackground
        coverUrl={currentTrack.coverUrl}
        palette={ambientPalette}
      />

      {/* Global Drag-and-Drop Overlay */}
      <GlobalDropOverlay visible={isDraggingFile} />

      {/* Floating tvOS Top Pill Navigation */}
      <TopNavPill
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onTriggerFilePicker={triggerFilePicker}
      />

      {/* Action Feedback Toast */}
      {toastMessage && (
        <div className="pointer-events-none fixed top-20 right-6 z-50">
          <div className="tvos-glass-elevated rounded-full px-4 py-2 text-xs font-medium text-white shadow-xl">
            {toastMessage}
          </div>
        </div>
      )}

      {/* Main Content Stage */}
      <main className="relative z-10 flex-1 pb-24">
        {activeTab === 'listen-now' && (
          <NowPlayingStage
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            currentTime={currentTime}
            analyser={managerRef.current?.getAnalyserNode() ?? null}
            useOrganicWaveFallback={managerRef.current?.isCorsWaveFallback() ?? false}
            visualizerBars={settings.visualizerBars}
            visualizerSensitivity={settings.visualizerSensitivity}
            catalogTracks={catalogTracks}
            isFavoriteStation={isCurrentRadioSaved}
            isEnrichingMetadata={isEnrichingMetadata}
            onPlayTrack={handlePlayTrack}
            onAddToQueue={handleAddToQueue}
            onSeek={handleSeek}
            onUpdateTrackLrc={handleUpdateTrackLrc}
            onToggleFavoriteStation={() => {
              if (currentTrack.radioStation) {
                void handleToggleFavoriteStation(currentTrack.radioStation);
              }
            }}
            onRefreshRadioMetadata={() => void enrichActiveRadioOrTrack(currentTrack)}
          />
        )}

        {activeTab === 'live-radio' && (
          <LiveRadioView
            countryCode={countryCode}
            stations={radioStations}
            favoriteStations={favoriteStations}
            isLoading={isLoadingRadio}
            currentTrackId={currentTrack.id}
            onCountryChange={(code) => setCountryCode(code)}
            onRefreshStations={() => void loadStations(countryCode)}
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
            onModeChange={handleUpnpModeChange}
            onWsUrlChange={handleUpnpWsUrlChange}
            onRefresh={handleUpnpRefresh}
            onPlayTrack={handlePlayTrack}
            onAddToQueue={handleAddToQueue}
          />
        )}

        {activeTab === 'streaming' && (
          <StreamingView
            providers={streamingProviders}
            catalogTracks={catalogTracks}
            currentTrackId={currentTrack.id}
            onUpdateProvider={handleUpdateProvider}
            onPlayTrack={handlePlayTrack}
            onAddToQueue={handleAddToQueue}
          />
        )}

        {activeTab === 'library' && (
          <LibraryView
            tracks={catalogTracks}
            playlists={savedPlaylists}
            history={listeningHistory}
            currentTrackId={currentTrack.id}
            onPlayTrack={handlePlayTrack}
            onAddToQueue={handleAddToQueue}
            onLoadPlaylist={handleLoadPlaylist}
            onDeletePlaylist={(id) => void handleDeletePlaylist(id)}
            onTriggerFilePicker={triggerFilePicker}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            outputDevices={OUTPUT_DEVICES}
            activeOutputId={activeOutputId}
            pocketbaseOnline={pocketbaseOnline}
            onUpdateSettings={(patch) =>
              setSettings((prev) => ({ ...prev, ...patch }))
            }
            onSelectOutput={(id) => {
              setActiveOutputId(id);
              const device = OUTPUT_DEVICES.find((d) => d.id === id);
              if (device) showToast(`Switched output to ${device.name}`);
            }}
            onTestPocketbase={() => {
              void syncPocketBase(settings.pocketbaseUrl).then(() => {
                showToast('PocketBase sync check completed');
              });
            }}
          />
        )}
      </main>

      {/* Personal Use Disclaimer Footer */}
      <footer className="relative z-10 px-6 pb-32 pt-4 text-center">
        <p className="text-xs text-white/40">
          Lyssnup is strictly for personal, non-commercial use only. All third-party streams, trademarks, and metadata belong to their respective owners.
        </p>
      </footer>

      {/* Detached Bottom Floating Control Dock */}
      <BottomControlDock
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        muted={muted}
        shuffle={shuffle}
        repeat={repeat}
        queueCount={queue.length}
        isQueueOpen={isQueueOpen}
        outputDevices={OUTPUT_DEVICES}
        activeOutputId={activeOutputId}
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
        onSelectOutput={(id) => {
          setActiveOutputId(id);
          const device = OUTPUT_DEVICES.find((d) => d.id === id);
          if (device) showToast(`Routed audio to ${device.name}`);
        }}
        onOpenNowPlaying={() => setActiveTab('listen-now')}
      />

      {/* Slide-Over Up Next Unified Queue Drawer */}
      <QueueDrawer
        isOpen={isQueueOpen}
        queue={queue}
        currentIndex={currentIndex}
        onClose={() => setIsQueueOpen(false)}
        onSelectIndex={(idx) => void loadAndPlayIndex(idx, queue, true)}
        onMoveItem={handleMoveQueueItem}
        onRemoveItem={handleRemoveQueueItem}
        onClearUpcoming={handleClearUpcoming}
        onSaveQueueAsPlaylist={(name) => void handleSaveQueueAsPlaylist(name)}
      />
    </div>
  );
}
