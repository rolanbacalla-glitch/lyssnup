import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { PlaybackManager } from '../audio/PlaybackManager';
import type { SpotifyAdapterStatus } from '../audio/SpotifyAdapter';
import type { UPnPSocketStatus } from '../audio/UPnPBridgeAdapter';
import { OUTPUT_DEVICES } from '../data/demoLibrary';
import { airPlayController } from '../services/airPlayService';
import { debugLogger } from '../services/debugLogger';
import { GoogleCastManager, type GoogleCastStatus } from '../services/googleCastService';
import {
  networkVolumeSyncService,
  type DiscoveredLanOutputDevice,
} from '../services/networkVolumeSyncService';
import {
  createCustomNetworkOutputEndpoint,
  discoverAttachedHardwareOutputs,
  loadSavedCustomOutputEndpoints,
  saveCustomOutputEndpoints,
} from '../services/outputDeviceDiscoveryService';
import { playbackTimeStore } from '../services/playbackTimeStore';
import {
  buildWasapiOutputDevices,
  canTrackUseWasapi,
  wasapiEngineService,
  type WasapiEngineStatus,
} from '../services/wasapiEngineService';
import type {
  OutputDevice,
  OutputProtocolType,
  SpotifyDevice,
  SpotifyUserProfile,
  Track,
  UPnPServer,
} from '../types/media';

export interface UseOutputRoutingOptions {
  managerRef: MutableRefObject<PlaybackManager | null>;
  currentTrack: Track;
  currentTrackRef: MutableRefObject<Track>;
  isPlaying: boolean;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  setDuration: Dispatch<SetStateAction<number>>;
  setVolume: Dispatch<SetStateAction<number>>;
  setMuted: Dispatch<SetStateAction<boolean>>;
  latestAudioVolRef: MutableRefObject<{ volume: number; muted: boolean }>;
  spotifyUser: SpotifyUserProfile | null;
  spotifyDevices: SpotifyDevice[];
  spotifySdkStatus: SpotifyAdapterStatus;
  activeSpotifyDeviceId: string | null;
  upnpServers: UPnPServer[];
  upnpSocketStatus: UPnPSocketStatus;
  handleRefreshSpotifyDevices: () => Promise<void>;
  handleSelectSpotifyDeviceRef: MutableRefObject<(deviceId: string | null) => Promise<void>>;
  maybeScrobbleTrackRef: MutableRefObject<(track: Track | undefined | null) => void>;
  handleNextRef: MutableRefObject<() => void>;
  showToast: (msg: string) => void;
}

export function useOutputRouting({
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
}: UseOutputRoutingOptions) {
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
  const [wasapiStatus, setWasapiStatus] = useState<WasapiEngineStatus>(() =>
    wasapiEngineService.getStatus()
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

  const handleScanOutputDevices = useCallback(
    async (requestBrowserPrompt = false) => {
      setIsScanningOutputs(true);
      try {
        const currentWasapi = wasapiEngineService.getStatus();
        const [discovered, castRes, lanNetRes, wasapiRes] = await Promise.all([
          discoverAttachedHardwareOutputs(requestBrowserPrompt),
          fetch('/api/cast/devices')
            .then((r) => (r.ok ? r.json() : { devices: [] }))
            .catch(() => ({ devices: [] })),
          networkVolumeSyncService.discoverNetworkDevices(),
          currentWasapi.isWindowsClient && currentWasapi.enabled
            ? wasapiEngineService.discoverAndConnect()
            : Promise.resolve(null),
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
          const totalHardware = discovered.length + (wasapiRes?.endpoints.length ?? 0);
          showToast(
            totalHardware > 0
              ? `Discovered ${totalHardware} hardware DAC / audio output sink${totalHardware === 1 ? '' : 's'}${
                  wasapiRes?.connected ? ' (including native Windows WASAPI)' : ''
                }`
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
    const unsubscribe = wasapiEngineService.subscribeStatus((next) => {
      setWasapiStatus(next);
      if (!next.connected && activeOutputIdRef.current.startsWith('wasapi-')) {
        managerRef.current?.setWasapiOutput(null);
        setActiveOutputId(OUTPUT_DEVICES[0].id);
        return;
      }
      const activeTarget = managerRef.current?.getWasapiOutput();
      if (next.connected && activeTarget && activeTarget.mode !== next.preferredMode) {
        managerRef.current?.setWasapiOutput({
          ...activeTarget,
          mode: next.preferredMode,
        });
      }
    });
    return unsubscribe;
  }, [managerRef]);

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

    pushUnique(OUTPUT_DEVICES[0]);
    if (
      wasapiStatus.isWindowsClient &&
      wasapiStatus.enabled &&
      wasapiStatus.connected &&
      wasapiStatus.endpoints.length > 0
    ) {
      const wasapiDevices = buildWasapiOutputDevices(
        wasapiStatus.endpoints,
        wasapiStatus.preferredMode
      );
      for (const wd of wasapiDevices) {
        pushUnique(wd);
      }
    }
    for (const hw of hardwareOutputs) {
      pushUnique(hw);
    }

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

    for (const custom of customOutputs) {
      pushUnique(custom);
    }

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
    wasapiStatus.connected,
    wasapiStatus.endpoints,
    wasapiStatus.preferredMode,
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

  // AirPlay (Safari / iOS) handoff
  const airPlayLiveRef = useRef({ isPlaying, track: currentTrack });
  useEffect(() => {
    airPlayLiveRef.current = { isPlaying, track: currentTrack };
  }, [isPlaying, currentTrack]);

  useEffect(() => {
    airPlayController.setVolume(
      latestAudioVolRef.current.volume,
      latestAudioVolRef.current.muted
    );
    airPlayController.setHandoff({
      getLocalPosition: () => playbackTimeStore.getSnapshot(),
      onActivated: () => {
        managerRef.current?.setWasapiOutput(null);
        managerRef.current?.setVolume(latestAudioVolRef.current.volume, true);
        setActiveOutputId('airplay-active-session');
        showToast('Playing via AirPlay');
        airPlayController.loadTrack(
          airPlayLiveRef.current.track,
          airPlayLiveRef.current.isPlaying
        );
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
  }, [latestAudioVolRef, managerRef, setMuted, setVolume, showToast]);

  // Network Hardware & Multi-Client Volume Synchronization Bus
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
  }, [getLanCastDevice, managerRef, setMuted, setVolume]);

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
        maybeScrobbleTrackRef.current(currentTrackRef.current);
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
  }, [
    currentTrackRef,
    handleNextRef,
    latestAudioVolRef,
    managerRef,
    maybeScrobbleTrackRef,
    setDuration,
    setIsPlaying,
    setMuted,
    setVolume,
    showToast,
  ]);

  const handleDisconnectGoogleCast = useCallback(() => {
    castManagerRef.current?.disconnectSession(true);
    managerRef.current?.setVolume(
      latestAudioVolRef.current.volume,
      latestAudioVolRef.current.muted
    );
    setActiveOutputId(OUTPUT_DEVICES[0].id);
    showToast('Disconnected from Google Cast device');
  }, [latestAudioVolRef, managerRef, showToast]);

  const handleTriggerGoogleCast = useCallback(async () => {
    const castMgr = castManagerRef.current;
    if (!castMgr) return;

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

    managerRef.current?.setWasapiOutput(null);
    setActiveOutputId('google-cast-active-session');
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
  }, [
    currentTrack,
    handleDisconnectGoogleCast,
    isPlaying,
    latestAudioVolRef,
    managerRef,
    setIsPlaying,
    showToast,
  ]);

  const handleSelectOutput = useCallback(
    (id: string) => {
      const device = allOutputDevices.find((d) => d.id === id);
      if (!device) return;

      const isCastZone =
        id === 'google-cast-active-session' ||
        id.startsWith('lan-cast-') ||
        device.category === 'chromecast' ||
        device.protocol === 'Chromecast Built-in';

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

      if (id.startsWith('lan-cast-') && device.ipAddress) {
        const streamUrl = currentTrack.streamUrl;
        if (streamUrl && (streamUrl.startsWith('http://') || streamUrl.startsWith('https://'))) {
          managerRef.current?.setWasapiOutput(null);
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
              debugLogger.error(
                'integration',
                'GoogleCast:CastV2',
                'Failed to cast to LAN device',
                err,
                { device: device.name }
              );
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

      if (isCastZone && !castManagerRef.current?.getStatus().isConnected) {
        void handleTriggerGoogleCast();
        return;
      }

      if (!isCastZone && activeOutputId.startsWith('lan-cast-')) {
        void fetch('/api/cast/stop', { method: 'POST' }).catch(() => undefined);
        managerRef.current?.setVolume(
          latestAudioVolRef.current.volume,
          latestAudioVolRef.current.muted
        );
      }

      if (!isCastZone && castManagerRef.current?.getStatus().isConnected) {
        castManagerRef.current.disconnectSession(true);
        managerRef.current?.setVolume(
          latestAudioVolRef.current.volume,
          latestAudioVolRef.current.muted
        );
      }

      if (device.category === 'spotify-connect' && device.spotifyDeviceId) {
        managerRef.current?.setWasapiOutput(null);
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
        void handleSelectSpotifyDeviceRef.current(device.spotifyDeviceId);
        return;
      }

      if (activeOutputId.startsWith('spotify-connect-')) {
        void handleSelectSpotifyDeviceRef.current(spotifySdkStatus.sdkDeviceId || null);
      }

      const wasWasapiActive = Boolean(managerRef.current?.getWasapiOutput());
      setActiveOutputId(id);

      if (device.isNativeWasapi && device.wasapiDeviceId) {
        const chosenMode = device.wasapiMode ?? wasapiStatus.preferredMode;
        managerRef.current?.setWasapiOutput({
          deviceId: device.wasapiDeviceId,
          deviceName: device.name,
          mode: chosenMode,
        });
        if (wasWasapiActive && managerRef.current?.isWasapiActiveForCurrentTrack()) {
          void wasapiEngineService.setMode(chosenMode, device.wasapiDeviceId).catch(() => undefined);
        } else if (canTrackUseWasapi(currentTrack)) {
          const resumePos = currentTrack.isLiveRadio ? 0 : playbackTimeStore.getSnapshot();
          void managerRef.current
            ?.rerouteCurrentTrack(resumePos, isPlaying)
            .catch(() => undefined);
        }
        const modeLabel =
          chosenMode === 'exclusive' ? 'WASAPI Exclusive (Bit-Perfect)' : 'WASAPI Shared';
        showToast(
          canTrackUseWasapi(currentTrack)
            ? `Routed audio to ${device.name} (${modeLabel})`
            : `Selected ${device.name} (${modeLabel}) — DRM/embed sources stay in browser audio`
        );
        return;
      }

      // Leaving native WASAPI output: release exclusive hardware lock immediately
      if (wasWasapiActive) {
        managerRef.current?.setWasapiOutput(null);
        const resumePos = currentTrack.isLiveRadio ? 0 : playbackTimeStore.getSnapshot();
        void managerRef.current
          ?.rerouteCurrentTrack(resumePos, isPlaying)
          .catch(() => undefined);
      }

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
      currentTrack,
      handleDisconnectGoogleCast,
      handleSelectSpotifyDeviceRef,
      handleTriggerGoogleCast,
      isPlaying,
      latestAudioVolRef,
      managerRef,
      setIsPlaying,
      showToast,
      spotifySdkStatus.sdkDeviceId,
      wasapiStatus.preferredMode,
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
          if (
            !hubAlreadyAttached &&
            (immediateNetwork || now - lastDirectCastVolAtRef.current >= 90)
          ) {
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
      if (
        isRemoteSpotifyZone &&
        !castConnected &&
        !lanCastDev &&
        currentTrackRef.current.source !== 'spotify'
      ) {
        managerRef.current?.spotifyAdapter.setRemoteConnectVolume(clamped, targetMuted);
      }

      if (!applyingRemoteSyncRef.current) {
        networkVolumeSyncService.publishVolume(clamped, targetMuted, 'ui', immediateNetwork);
      }
    },
    [currentTrackRef, getLanCastDevice, latestAudioVolRef, managerRef, setMuted, setVolume]
  );

  return {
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
  };
}
