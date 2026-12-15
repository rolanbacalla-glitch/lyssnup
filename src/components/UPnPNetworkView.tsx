import { memo, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Cpu,
  Disc3,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Heart,
  LayoutGrid,
  List,
  ListMusic,
  Play,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Wifi,
} from 'lucide-react';
import {
  NODE_UPNP_BRIDGE_SCRIPT,
  type UPnPBridgeMode,
  type UPnPSocketStatus,
} from '../audio/UPnPBridgeAdapter';
import { MIN_ACCEPTABLE_ARTWORK_PX, TARGET_HD_ARTWORK_PX } from '../services/metadataEnrichmentService';
import { stripBridgeTokenFromUrl } from '../services/upnpBridgeCredentials';
import type { FolderImportSummary, Track, UPnPServer } from '../types/media';
import { groupTracksIntoAlbums, type AlbumGroup } from '../utils/albumGrouping';
import { getSupportedAudioFormatsMatrix } from '../utils/audioFileAnalyzer';
import { formatDepthAndSampleRate } from '../utils/audioSpecFormatter';
import { formatTime } from '../utils/lrcParser';
import { attachCollectionToTracks } from '../utils/playbackCollection';
import { BridgeEndpointControl } from './settings/BridgeEndpointControl';

interface UPnPNetworkViewProps {
  mode: UPnPBridgeMode;
  wsUrl: string;
  socketStatus: UPnPSocketStatus;
  statusMessage: string;
  servers: UPnPServer[];
  currentTrackId: string;
  folderImportSummary: FolderImportSummary | null;
  isImportingFolder: boolean;
  onModeChange: (mode: UPnPBridgeMode) => void;
  onWsUrlChange: (url: string) => void;
  onWsUrlCommit?: (url: string, options?: { reconnect?: boolean }) => void;
  onSetBridgeToken?: (endpointUrl: string, token: string) => void;
  onRotateBridgeToken?: (endpointUrl: string) => void;
  authUser?: { id: string; email: string; name?: string } | null;
  bridgeCredentialVersion?: number;
  isServerManaged?: boolean;
  onRefresh: () => void;
  onPlayTrack: (track: Track) => void;
  onPlayAlbum: (albumTracks: Track[], startIndex?: number) => void;
  onAddToQueue: (track: Track) => void;
  onQueueAlbum: (albumTracks: Track[]) => void;
  onTriggerFolderPicker: () => void;
  onOpenLibrary: () => void;
  isFavoriteTrack?: (track: Track) => boolean;
  onToggleFavoriteTrack?: (track: Track) => void;
  /** When true, omits the outer page padding and top-level page heading so it embeds cleanly inside Collection. */
  embedded?: boolean;
}

export const UPnPNetworkView = memo(function UPnPNetworkView({
  mode,
  wsUrl,
  socketStatus,
  statusMessage,
  servers,
  currentTrackId,
  folderImportSummary,
  isImportingFolder,
  onModeChange,
  onWsUrlChange,
  onWsUrlCommit,
  onSetBridgeToken,
  onRotateBridgeToken,
  authUser = null,
  bridgeCredentialVersion = 0,
  isServerManaged = false,
  onRefresh,
  onPlayTrack,
  onPlayAlbum,
  onAddToQueue,
  onQueueAlbum,
  onTriggerFolderPicker,
  onOpenLibrary,
  isFavoriteTrack,
  onToggleFavoriteTrack,
  embedded = false,
}: UPnPNetworkViewProps) {
  const [selectedServerId, setSelectedServerId] = useState<string>(
    servers[0]?.id ?? ''
  );
  const [browserViewMode, setBrowserViewMode] = useState<'albums' | 'folders'>('albums');
  const [albumDisplayMode, setAlbumDisplayMode] = useState<'grid' | 'list'>('grid');
  const [selectedAlbumKey, setSelectedAlbumKey] = useState<string | null>(null);
  const [showBridgeScript, setShowBridgeScript] = useState(false);
  const [showFormatAnalyzer, setShowFormatAnalyzer] = useState(false);
  const [showMobileAdvanced, setShowMobileAdvanced] = useState(false);
  const [copied, setCopied] = useState(false);

  const supportedFormats = useMemo(() => getSupportedAudioFormatsMatrix(), []);

  useEffect(() => {
    const localMounted = servers.find((s) => s.id === 'upnp-local-drive');
    if (localMounted && folderImportSummary) {
      setSelectedServerId('upnp-local-drive');
    } else if (!servers.some((s) => s.id === selectedServerId) && servers[0]) {
      setSelectedServerId(servers[0].id);
    }
  }, [servers, folderImportSummary, selectedServerId]);

  const activeServer =
    servers.find((s) => s.id === selectedServerId) ?? servers[0] ?? null;

  const activeServerTracks = useMemo(() => {
    if (!activeServer) return [];
    const seen = new Set<string>();
    const list: Track[] = [];
    for (const c of activeServer.containers) {
      for (const t of c.tracks) {
        if (!seen.has(t.id)) {
          seen.add(t.id);
          list.push(t);
        }
      }
    }
    return list;
  }, [activeServer]);

  const activeServerAlbums = useMemo(
    () => groupTracksIntoAlbums(activeServerTracks),
    [activeServerTracks]
  );

  const activeAlbum: AlbumGroup | null = useMemo(() => {
    if (!selectedAlbumKey) return null;
    return activeServerAlbums.find((a) => a.key === selectedAlbumKey) ?? null;
  }, [activeServerAlbums, selectedAlbumKey]);

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(NODE_UPNP_BRIDGE_SCRIPT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div
      className={
        embedded
          ? 'space-y-6'
          : 'mx-auto max-w-[1320px] px-4 sm:px-6 pt-5 sm:pt-6 pb-28 sm:pb-32 space-y-6'
      }
    >
      {/* Header & Local Drive Folder Mount / Bridge Controls */}
      <div className="tvos-glass flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6 rounded-2xl sm:rounded-3xl p-4 sm:p-6">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            {embedded ? (
              <h2 className="font-display text-lg sm:text-xl font-bold tracking-[-0.02em] text-white">
                Network servers
              </h2>
            ) : (
              <h1 className="font-display text-xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
                Network servers &amp; local drives
              </h1>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3 py-1 text-xs font-medium text-white/90">
              <Wifi className="h-3.5 w-3.5" />
              <span>
                {mode === 'demo'
                  ? 'Local drive mode'
                  : socketStatus === 'connected'
                    ? 'Bridge connected'
                    : socketStatus === 'connecting'
                      ? 'Connecting'
                      : 'Bridge offline'}
              </span>
            </span>
          </div>
          <p className="hidden sm:block text-sm text-[#9CA3AF]">
            {statusMessage ||
              'Mount a local music folder or connect a Live Node Bridge to browse network media servers on your LAN.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={onTriggerFolderPicker}
            disabled={isImportingFolder}
            className="hidden sm:inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <FolderPlus className="h-4 w-4" />
            <span>
              {isImportingFolder ? 'Scanning folder…' : 'Mount local folder'}
            </span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white text-[#070709] sm:bg-white/[0.08] sm:border sm:border-white/15 px-4 py-2 text-xs font-semibold sm:font-medium sm:text-white hover:bg-white/90 sm:hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Scan network</span>
          </button>

          {/* Mobile-Only toggle for Desktop/Developer Bridge Tools */}
          <button
            type="button"
            onClick={() => setShowMobileAdvanced((prev) => !prev)}
            className={`sm:hidden inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showMobileAdvanced
                ? 'bg-white text-[#070709] border-white'
                : 'bg-white/[0.08] border-white/15 text-white'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>{showMobileAdvanced ? 'Hide bridge tools' : 'Bridge & formats'}</span>
          </button>

          <div
            className={`${
              showMobileAdvanced ? 'flex' : 'hidden sm:flex'
            } flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto pt-1 sm:pt-0`}
          >
            {/* Segmented Mode Switch: Local Drive vs Live Node.js Bridge */}
            <div className="flex items-center gap-1 rounded-full bg-black/40 border border-white/10 p-1">
              <button
                type="button"
                onClick={() => onModeChange('demo')}
                className={`min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'demo'
                    ? 'bg-white text-[#070709]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                Local drive
              </button>
              <button
                type="button"
                onClick={() => onModeChange('live')}
                className={`min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'live'
                    ? 'bg-white text-[#070709]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                Live Node Bridge
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowFormatAnalyzer((prev) => !prev)}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showFormatAnalyzer
                  ? 'bg-white text-[#070709] border-white'
                  : 'bg-white/[0.08] border-white/15 text-white hover:bg-white/15'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>Formats &amp; bitrates</span>
            </button>

            <button
              type="button"
              onClick={() => setShowBridgeScript((prev) => !prev)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/10 px-3.5 py-2 text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Bridge script</span>
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Playable Format & Bitrate Analyzer */}
      {showFormatAnalyzer && (
        <div className="tvos-glass rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Supported Music Formats &amp; High-Res Cover Criteria (≥{MIN_ACCEPTABLE_ARTWORK_PX}×{MIN_ACCEPTABLE_ARTWORK_PX} px)
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                Binary header inspection reads FLAC STREAMINFO &amp; Vorbis Comments, WAV fmt chunks, Ogg Vorbis headers, MP4/ALAC atoms, and MPEG Layer III frames to verify playability, exact kbps bitrate, and {TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX} HD album artwork.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
            {supportedFormats.map((spec) => (
              <div
                key={spec.ext}
                className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono-tabular text-sm font-bold text-white">
                    .{spec.ext}
                  </span>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-white/85">
                    {spec.category}
                  </span>
                </div>
                <p className="text-xs text-white/85 truncate">{spec.name}</p>
                <p className="font-mono-tabular text-[11px] text-[#9CA3AF]">
                  {spec.typicalBitrate} · {spec.maxResolution}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mounted Computer Drive Folder Banner */}
      {folderImportSummary && (
        <div className="tvos-glass rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4 border border-emerald-400/30">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 border border-emerald-400/35">
              <HardDrive className="h-5 w-5 text-emerald-300" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display text-base font-bold text-white">
                  Mounted Local Folder: {folderImportSummary.rootFolderName}
                </p>
                <span className="rounded-full bg-emerald-500/20 border border-emerald-400/35 px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-emerald-200">
                  {folderImportSummary.albumsDetected ?? activeServerAlbums.length} Albums ·{' '}
                  {folderImportSummary.playableTracksImported} Tracks
                </span>
                {(folderImportSummary.highResCoversUpgraded ?? 0) > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 border border-sky-400/35 px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-sky-200">
                    <Sparkles className="h-3 w-3" />
                    <span>
                      {folderImportSummary.highResCoversUpgraded} HD Covers ({TARGET_HD_ARTWORK_PX}×{TARGET_HD_ARTWORK_PX})
                    </span>
                  </span>
                )}
              </div>
              <p className="text-xs text-[#9CA3AF]">
                Average bitrate:{' '}
                <span className="font-mono-tabular text-white">
                  {folderImportSummary.averageBitrateKbps.toLocaleString()} kbps
                </span>{' '}
                · {folderImportSummary.losslessCount} Lossless ·{' '}
                {folderImportSummary.lossyCount} Lossy · Organised by album
              </p>
            </div>
          </div>

          {!embedded && (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="min-h-[44px] rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
            >
              View in Collection
            </button>
          )}
        </div>
      )}

      {/* Live WebSocket URL Bar when in Live Mode */}
      {mode === 'live' && (
        <div className="tvos-glass rounded-2xl p-4">
          <BridgeEndpointControl
            id="upnp-ws-url"
            label="Bridge WebSocket Endpoint"
            wsUrl={wsUrl}
            authUser={authUser}
            credentialVersion={bridgeCredentialVersion}
            isServerManaged={isServerManaged}
            onUrlInput={onWsUrlChange}
            onUrlCommit={(url, opts) => {
              if (onWsUrlCommit) {
                onWsUrlCommit(url, opts);
              } else {
                onWsUrlChange(url);
                if (opts?.reconnect) onRefresh();
              }
            }}
            onSetCustomToken={onSetBridgeToken}
            onRotateToken={onRotateBridgeToken}
          />
        </div>
      )}

      {/* Optional Node.js Network Server Bridge Script Drawer */}
      {showBridgeScript && (
        <div className="tvos-glass rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                Local Node.js network server bridge (`ws://localhost:8080/upnp`)
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                Run this lightweight bridge on your LAN machine so Verlune discovers NAS and network media servers automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyScript}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white text-[#070709] px-4 py-2 text-xs font-semibold hover:bg-white/90"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy script'}</span>
            </button>
          </div>
          <pre className="overflow-x-auto rounded-2xl bg-black/60 border border-white/10 p-4 font-mono-tabular text-xs text-white/85 leading-relaxed">
            {NODE_UPNP_BRIDGE_SCRIPT}
          </pre>
        </div>
      )}

      {/* Discovered Servers + Album-First Media Browser */}
      {servers.length === 0 ? (
        <div className="tvos-glass rounded-3xl p-12 text-center space-y-4">
          <Server className="mx-auto h-10 w-10 text-[#9CA3AF]" />
          <h2 className="font-display text-xl font-semibold text-white">
            No network servers discovered
          </h2>
          <p className="mx-auto max-w-md text-sm text-[#9CA3AF]">
            Mount a local music folder from this device or connect a Live Node Bridge at{' '}
            <span className="font-mono-tabular text-white">{stripBridgeTokenFromUrl(wsUrl)}</span> to discover network media servers on your LAN.
          </p>
          <button
            type="button"
            onClick={onTriggerFolderPicker}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-[#070709] hover:bg-white/90"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Mount local music folder</span>
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Compact Horizontal Server Switcher (Full-Width Content Below) */}
          <div className="space-y-2.5">
            <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-[#9CA3AF] px-1">
              Network servers &amp; mounted drives ({servers.length})
            </h2>
            <div className="flex flex-wrap items-stretch gap-3">
              {servers.map((server) => {
                const selected = server.id === activeServer?.id;
                const isLocalDrive = server.id === 'upnp-local-drive';
                const countLabel = selected
                  ? `${activeServerAlbums.length} ${activeServerAlbums.length === 1 ? 'album' : 'albums'}`
                  : `${server.containers.length} ${server.containers.length === 1 ? 'folder' : 'folders'}`;
                return (
                  <button
                    key={server.id}
                    type="button"
                    onClick={() => {
                      setSelectedServerId(server.id);
                      setSelectedAlbumKey(null);
                    }}
                    className={`tvos-card tvos-glass flex items-center gap-3.5 rounded-2xl px-4 py-3 text-left transition-colors ${
                      selected
                        ? 'border-white/30 bg-white/[0.10]'
                        : 'hover:border-white/20'
                    }`}
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                        isLocalDrive
                          ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-300'
                          : 'bg-white/[0.08] border-white/10 text-white'
                      }`}
                    >
                      <HardDrive className="h-4.5 w-4.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-sm font-semibold text-white truncate">
                        {server.name}
                      </p>
                      <p className="text-[11px] text-[#9CA3AF] truncate">
                        {server.model} · {server.ipAddress} · {countLabel}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Full-Width Server Browser: Albums (Grid / List) -> Album Tracklist */}
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  {activeServer?.name ?? 'Media Server'}
                </h2>
                <p className="text-xs text-[#9CA3AF]">
                  {activeServerAlbums.length}{' '}
                  {activeServerAlbums.length === 1 ? 'Album' : 'Albums'} ·{' '}
                  {activeServerTracks.length} Tracks
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {browserViewMode === 'albums' && !activeAlbum && (
                  <div
                    role="group"
                    aria-label="Album layout view"
                    className="flex items-center gap-1 rounded-full bg-white/[0.04] border border-white/10 p-1"
                  >
                    <button
                      type="button"
                      onClick={() => setAlbumDisplayMode('grid')}
                      aria-pressed={albumDisplayMode === 'grid'}
                      title="Card grid view"
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                        albumDisplayMode === 'grid'
                          ? 'bg-white text-[#070709]'
                          : 'text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Grid</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAlbumDisplayMode('list')}
                      aria-pressed={albumDisplayMode === 'list'}
                      title="Compact list view"
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                        albumDisplayMode === 'list'
                          ? 'bg-white text-[#070709]'
                          : 'text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      <List className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">List</span>
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-1 rounded-full bg-white/[0.04] border border-white/10 p-1">
                  <button
                    type="button"
                    onClick={() => setBrowserViewMode('albums')}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      browserViewMode === 'albums'
                        ? 'bg-white text-[#070709]'
                        : 'text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span>Albums ({activeServerAlbums.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBrowserViewMode('folders');
                      setSelectedAlbumKey(null);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      browserViewMode === 'folders'
                        ? 'bg-white text-[#070709]'
                        : 'text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    <ListMusic className="h-3.5 w-3.5" />
                    <span>All Tracks ({activeServerTracks.length})</span>
                  </button>
                </div>
              </div>
            </div>

            {browserViewMode === 'albums' ? (
              activeAlbum ? (
                /* Selected Album Detail & Ordered Tracklist */
                <div className="tvos-glass rounded-3xl p-6 space-y-6 border border-white/15">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                    <button
                      type="button"
                      onClick={() => setSelectedAlbumKey(null)}
                      className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Back to Albums ({activeServerAlbums.length})</span>
                    </button>

                    {activeAlbum.coverResolution && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 font-mono-tabular text-xs text-emerald-200">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Cover: {activeAlbum.coverResolution} px</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
                    <img
                      src={activeAlbum.coverUrl}
                      alt={activeAlbum.album}
                      referrerPolicy="no-referrer"
                      className="h-40 w-40 sm:h-44 sm:w-44 shrink-0 rounded-2xl object-cover border border-white/20 shadow-xl"
                    />
                    <div className="flex-1 min-w-0 space-y-2.5 text-center sm:text-left">
                      <span className="inline-block rounded-full bg-white/[0.08] border border-white/15 px-3 py-1 font-mono-tabular text-[11px] text-white">
                        {activeAlbum.primaryFormat} · {activeAlbum.bitDepth} /{' '}
                        {activeAlbum.sampleRate}
                        {activeAlbum.avgBitrateKbps > 0
                          ? ` · ${activeAlbum.avgBitrateKbps.toLocaleString()} kbps avg`
                          : ''}
                      </span>
                      <h3 className="font-display text-2xl font-bold text-white">
                        {activeAlbum.album}
                      </h3>
                      <p className="text-sm font-medium text-white/80">
                        {activeAlbum.artist &&
                        activeAlbum.artist.trim().toLowerCase() !==
                          activeAlbum.album.trim().toLowerCase()
                          ? `${activeAlbum.artist} · `
                          : ''}
                        {activeAlbum.tracks.length}{' '}
                        {activeAlbum.tracks.length === 1 ? 'track' : 'tracks'}
                        {activeAlbum.totalDuration > 0
                          ? ` · ${formatTime(activeAlbum.totalDuration)}`
                          : ''}
                      </p>
                      <div className="pt-1 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            onPlayAlbum(
                              attachCollectionToTracks(activeAlbum.tracks, {
                                key: `upnp:${(activeServer?.name || 'server').trim().toLowerCase()}::${activeAlbum.key}`,
                                type: 'upnp',
                                title: activeAlbum.album,
                                subtitle: activeAlbum.artist || activeServer?.name || 'Network server album',
                                coverUrl: activeAlbum.coverUrl,
                                trackCount: activeAlbum.tracks.length,
                              }),
                              0
                            )
                          }
                          className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90"
                        >
                          <Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />
                          <span>Play Album</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onQueueAlbum(activeAlbum.tracks)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Queue Album</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Multi-Disc Ordered Tracklist */}
                  <div className="space-y-5">
                    {activeAlbum.discNumbers.map((discNum) => {
                      const discTracks = activeAlbum.tracks.filter(
                        (t) => (t.discNumber ?? 1) === discNum
                      );
                      return (
                        <div key={discNum} className="space-y-2">
                          {activeAlbum.discNumbers.length > 1 && (
                            <div className="flex items-center gap-2 px-2 py-1 text-xs font-semibold uppercase tracking-wider text-white/80">
                              <Disc3 className="h-3.5 w-3.5 text-white/70" />
                              <span>Disc {discNum}</span>
                            </div>
                          )}

                          <div className="space-y-1.5">
                            {discTracks.map((track, idxInDisc) => {
                              const isPlayingNow = track.id === currentTrackId;
                              const overallIndex = activeAlbum.tracks.findIndex(
                                (t) => t.id === track.id
                              );
                              const trackNumDisplay =
                                track.trackNumber ?? idxInDisc + 1;
                              const bitrateText = track.bitrateKbps
                                ? `${track.bitrateKbps.toLocaleString()} kbps${
                                    track.bitrateMode ? ` ${track.bitrateMode}` : ''
                                  }`
                                : '';

                              return (
                                <div
                                  key={track.id}
                                  className={`flex items-center gap-3.5 rounded-2xl p-2.5 transition-colors ${
                                    isPlayingNow
                                      ? 'bg-white/[0.11] border border-white/20'
                                      : 'hover:bg-white/[0.05]'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onPlayAlbum(
                                        attachCollectionToTracks(activeAlbum.tracks, {
                                          key: `upnp:${(activeServer?.name || 'server').trim().toLowerCase()}::${activeAlbum.key}`,
                                          type: 'upnp',
                                          title: activeAlbum.album,
                                          subtitle: activeAlbum.artist || activeServer?.name || 'Network server album',
                                          coverUrl: activeAlbum.coverUrl,
                                          trackCount: activeAlbum.tracks.length,
                                        }),
                                        overallIndex >= 0 ? overallIndex : 0
                                      )
                                    }
                                    className="flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] hover:bg-white hover:text-[#070709] font-mono-tabular text-xs text-[#9CA3AF] transition-colors"
                                  >
                                    {String(trackNumDisplay).padStart(2, '0')}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      onPlayAlbum(
                                        attachCollectionToTracks(activeAlbum.tracks, {
                                          key: `upnp:${(activeServer?.name || 'server').trim().toLowerCase()}::${activeAlbum.key}`,
                                          type: 'upnp',
                                          title: activeAlbum.album,
                                          subtitle: activeAlbum.artist || activeServer?.name || 'Network server album',
                                          coverUrl: activeAlbum.coverUrl,
                                          trackCount: activeAlbum.tracks.length,
                                        }),
                                        overallIndex >= 0 ? overallIndex : 0
                                      )
                                    }
                                    className="min-w-0 flex-1 text-left"
                                  >
                                    <p className="font-display text-sm font-semibold text-white truncate">
                                      {track.title}
                                    </p>
                                    {track.artist &&
                                      track.artist.trim().toLowerCase() !==
                                        activeAlbum.artist.trim().toLowerCase() &&
                                      track.artist.trim().toLowerCase() !==
                                        activeAlbum.album.trim().toLowerCase() && (
                                        <p className="text-xs text-[#9CA3AF] truncate">
                                          {track.artist}
                                        </p>
                                      )}
                                  </button>

                                  {(track.format !== activeAlbum.primaryFormat ||
                                    track.bitDepth !== activeAlbum.bitDepth ||
                                    track.sampleRate !== activeAlbum.sampleRate) && (
                                    <div className="hidden sm:flex flex-col items-end font-mono-tabular text-xs">
                                      <span className="text-white font-medium">
                                        {track.format}
                                        {bitrateText ? ` · ${bitrateText}` : ''}
                                      </span>
                                      {formatDepthAndSampleRate(track.bitDepth, track.sampleRate) && (
                                        <span className="text-[11px] text-[#9CA3AF]">
                                          {formatDepthAndSampleRate(track.bitDepth, track.sampleRate)}
                                        </span>
                                      )}
                                    </div>
                                  )}

                                  <span className="font-mono-tabular text-xs text-[#9CA3AF] w-11 text-right shrink-0">
                                    {track.duration > 0 ? formatTime(track.duration) : '—'}
                                  </span>

                                  {onToggleFavoriteTrack && (() => {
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
                                        <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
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
                </div>
              ) : albumDisplayMode === 'list' ? (
                /* Compact Album List View */
                <div className="tvos-glass rounded-3xl p-3 sm:p-4 border border-white/15 divide-y divide-white/[0.06]">
                  {activeServerAlbums.map((album) => {
                    const hasActiveTrack = album.tracks.some(
                      (t) => t.id === currentTrackId
                    );
                    return (
                      <div
                        key={album.key}
                        className={`flex items-center gap-3.5 rounded-2xl px-2.5 py-2.5 transition-colors ${
                          hasActiveTrack
                            ? 'bg-white/[0.09]'
                            : 'hover:bg-white/[0.05]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedAlbumKey(album.key)}
                          className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-black/40 border border-white/15"
                        >
                          <img
                            src={album.coverUrl}
                            alt={album.album}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => setSelectedAlbumKey(album.key)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="font-display text-sm font-semibold text-white truncate">
                            {album.album}
                          </p>
                          <p className="text-xs text-[#9CA3AF] truncate">
                            {album.artist &&
                            album.artist.trim().toLowerCase() !==
                              album.album.trim().toLowerCase()
                              ? `${album.artist} · `
                              : ''}
                            {album.tracks.length}{' '}
                            {album.tracks.length === 1 ? 'track' : 'tracks'}
                            {album.totalDuration > 0
                              ? ` · ${formatTime(album.totalDuration)}`
                              : ''}
                          </p>
                        </button>

                        <span className="hidden md:inline-block rounded-full bg-white/[0.06] border border-white/10 px-2.5 py-1 font-mono-tabular text-[11px] text-white/80 shrink-0">
                          {album.primaryFormat}
                        </span>

                        <button
                          type="button"
                          onClick={() =>
                            onPlayAlbum(
                              attachCollectionToTracks(album.tracks, {
                                key: `upnp:${(activeServer?.name || 'server').trim().toLowerCase()}::${album.key}`,
                                type: 'upnp',
                                title: album.album,
                                subtitle: album.artist || activeServer?.name || 'Network server album',
                                coverUrl: album.coverUrl,
                                trackCount: album.tracks.length,
                              }),
                              0
                            )
                          }
                          aria-label={`Play album ${album.album}`}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] hover:bg-white/90 transition-colors"
                        >
                          <Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onQueueAlbum(album.tracks)}
                          aria-label={`Queue album ${album.album}`}
                          className="verlune-dock-plain-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white transition-colors"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* Server Album Grid (Click Any Album to View Tracks) */
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-5">
                  {activeServerAlbums.map((album) => {
                    const hasActiveTrack = album.tracks.some(
                      (t) => t.id === currentTrackId
                    );
                    return (
                      <div
                        key={album.key}
                        className={`tvos-glass verlune-browse-card group relative flex flex-col overflow-hidden rounded-2xl sm:rounded-3xl p-2.5 sm:p-4 transition-[transform,border-color,background-color] duration-200 hover:scale-[1.015] active:scale-[0.985] ${
                          hasActiveTrack
                            ? 'border-white/30 bg-white/[0.08]'
                            : 'hover:border-white/20'
                        }`}
                      >
                        <div className="relative aspect-square w-full overflow-hidden rounded-xl sm:rounded-2xl bg-black/40">
                          <button
                            type="button"
                            onClick={() => setSelectedAlbumKey(album.key)}
                            className="verlune-artwork-trigger block h-full w-full text-left"
                          >
                            <img
                              src={album.coverUrl}
                              alt={album.album}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                            <div className="hidden [@media(hover:hover)_and_(pointer:fine)]:block absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPlayAlbum(
                                attachCollectionToTracks(album.tracks, {
                                  key: `upnp:${(activeServer?.name || 'server').trim().toLowerCase()}::${album.key}`,
                                  type: 'upnp',
                                  title: album.album,
                                  subtitle: album.artist || activeServer?.name || 'Network server album',
                                  coverUrl: album.coverUrl,
                                  trackCount: album.tracks.length,
                                }),
                                0
                              );
                            }}
                            aria-label={`Play album ${album.album}`}
                            className="hidden [@media(hover:hover)_and_(pointer:fine)]:flex absolute bottom-3 right-3 h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 focus-visible:opacity-100 transition-all hover:scale-105"
                          >
                            <Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />
                          </button>
                        </div>

                        <div className="mt-2.5 sm:mt-3.5 flex items-start justify-between gap-1.5 sm:gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedAlbumKey(album.key)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <p className="font-display text-sm sm:text-base font-bold text-white truncate">
                              {album.album}
                            </p>
                            <p className="text-xs text-[#9CA3AF] truncate">
                              {album.artist}
                            </p>
                            <p className="font-mono-tabular text-[10px] sm:text-[11px] text-[#9CA3AF] truncate pt-0.5">
                              {album.primaryFormat}
                              {album.avgBitrateKbps > 0
                                ? ` · ${album.avgBitrateKbps.toLocaleString()} kbps`
                                : ''}
                              {' · '}
                              {album.tracks.length}{' '}
                              {album.tracks.length === 1 ? 'track' : 'tracks'}
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => onQueueAlbum(album.tracks)}
                            aria-label={`Add ${album.album} to queue`}
                            className="verlune-dock-plain-icon flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white transition-colors"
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
              /* Container / Track List View */
              activeServer?.containers.map((container) => (
                <div
                  key={container.id}
                  className="tvos-glass rounded-3xl p-6 space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <FolderOpen className="h-5 w-5 shrink-0 text-white/75" />
                      <h3 className="font-display text-lg font-semibold text-white truncate">
                        {container.title}
                      </h3>
                    </div>
                    <span className="font-mono-tabular text-xs text-[#9CA3AF] shrink-0">
                      {container.tracks.length}{' '}
                      {container.tracks.length === 1 ? 'track' : 'tracks'}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {container.tracks.map((track) => {
                      const isPlayingNow = track.id === currentTrackId;
                      const bitrateText = track.bitrateKbps
                        ? `${track.bitrateKbps.toLocaleString()} kbps${
                            track.bitrateMode ? ` ${track.bitrateMode}` : ''
                          }`
                        : '';

                      return (
                        <div
                          key={track.id}
                          className={`flex items-center gap-4 rounded-2xl p-2.5 transition-colors ${
                            isPlayingNow
                              ? 'bg-white/[0.10] border border-white/20'
                              : 'hover:bg-white/[0.05]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onPlayTrack(track)}
                            className="verlune-artwork-trigger group relative h-12 w-12 shrink-0 overflow-hidden rounded-xl"
                          >
                            <img
                              src={track.coverUrl}
                              alt={track.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity">
                              <Play className="h-4 w-4 fill-white text-white" />
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => onPlayTrack(track)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <p className="font-display text-sm font-semibold text-white truncate">
                              {track.title}
                            </p>
                            <p className="text-xs text-[#9CA3AF] truncate">
                              {track.artist} · {track.album}
                            </p>
                          </button>

                          <div className="hidden sm:flex flex-col items-end font-mono-tabular text-xs">
                            <span className="text-white font-medium">
                              {track.format}
                              {bitrateText ? ` · ${bitrateText}` : ''}
                            </span>
                            {formatDepthAndSampleRate(track.bitDepth, track.sampleRate) && (
                              <span className="text-[11px] text-[#9CA3AF]">
                                {formatDepthAndSampleRate(track.bitDepth, track.sampleRate)}
                              </span>
                            )}
                          </div>

                          <span className="font-mono-tabular text-xs text-[#9CA3AF] w-11 text-right shrink-0">
                            {formatTime(track.duration)}
                          </span>

                          {onToggleFavoriteTrack && (() => {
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
                                <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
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
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
});
