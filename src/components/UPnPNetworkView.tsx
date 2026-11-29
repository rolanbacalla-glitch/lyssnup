import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Cpu,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Play,
  Plus,
  RefreshCw,
  Server,
  Wifi,
} from 'lucide-react';
import {
  NODE_UPNP_BRIDGE_SCRIPT,
  type UPnPBridgeMode,
  type UPnPSocketStatus,
} from '../audio/UPnPBridgeAdapter';
import type { FolderImportSummary, Track, UPnPServer } from '../types/media';
import { getSupportedAudioFormatsMatrix } from '../utils/audioFileAnalyzer';
import { formatTime } from '../utils/lrcParser';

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
  onRefresh: () => void;
  onPlayTrack: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onTriggerFolderPicker: () => void;
  onOpenLibrary: () => void;
}

export function UPnPNetworkView({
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
  onRefresh,
  onPlayTrack,
  onAddToQueue,
  onTriggerFolderPicker,
  onOpenLibrary,
}: UPnPNetworkViewProps) {
  const [selectedServerId, setSelectedServerId] = useState<string>(
    servers[0]?.id ?? ''
  );
  const [showBridgeScript, setShowBridgeScript] = useState(false);
  const [showFormatAnalyzer, setShowFormatAnalyzer] = useState(false);
  const [copied, setCopied] = useState(false);

  const supportedFormats = useMemo(() => getSupportedAudioFormatsMatrix(), []);

  // Automatically select newly mounted local computer drive server when added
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
    <div className="mx-auto max-w-[1320px] px-6 pt-6 pb-36 space-y-8">
      {/* Header & Local Drive Folder Mount / Bridge Controls */}
      <div className="tvos-glass flex flex-col lg:flex-row lg:items-center justify-between gap-6 rounded-3xl p-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
              UPnP &amp; Local Drive Media Servers
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3 py-1 text-xs font-medium text-white/90">
              <Wifi className="h-3.5 w-3.5" />
              <span>
                {mode === 'demo'
                  ? 'Local & DLNA Active'
                  : socketStatus === 'connected'
                    ? 'Bridge Connected'
                    : socketStatus === 'connecting'
                      ? 'Connecting'
                      : 'Bridge Offline'}
              </span>
            </span>
          </div>
          <p className="text-sm text-[#9CA3AF]">
            {statusMessage ||
              'Mount any music folder from your computer drive into your Unified Library & UPnP browser with real binary bitrate and codec analysis.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onTriggerFolderPicker}
            disabled={isImportingFolder}
            className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <FolderPlus className="h-4 w-4" />
            <span>
              {isImportingFolder ? 'Scanning Drive Folder...' : 'Mount Computer Folder'}
            </span>
          </button>

          {/* Segmented Mode Switch: Demo Mode vs Live Node.js Bridge */}
          <div className="flex items-center gap-1 rounded-full bg-black/40 border border-white/10 p-1">
            <button
              type="button"
              onClick={() => onModeChange('demo')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'demo'
                  ? 'bg-white text-[#070709]'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              Demo / Local
            </button>
            <button
              type="button"
              onClick={() => onModeChange('live')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showFormatAnalyzer
                ? 'bg-white text-[#070709] border-white'
                : 'bg-white/[0.08] border-white/15 text-white hover:bg-white/15'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>Formats &amp; Bitrates</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Scan</span>
          </button>

          <button
            type="button"
            onClick={() => setShowBridgeScript((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/10 px-3.5 py-2 text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>Bridge Script</span>
          </button>
        </div>
      </div>

      {/* Collapsible Playable Format & Bitrate Analyzer */}
      {showFormatAnalyzer && (
        <div className="tvos-glass rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Supported Music Formats &amp; Bitrate Decoder Analysis
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                Binary header inspection reads FLAC STREAMINFO, WAV fmt chunks, Ogg Vorbis headers, MP4/ALAC atoms, and MPEG Layer III frames to verify playability and exact kbps bitrate.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {supportedFormats.map((spec) => (
              <div
                key={spec.ext}
                className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 space-y-1.5"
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
              <p className="font-display text-base font-bold text-white">
                Mounted Computer Folder: {folderImportSummary.rootFolderName} (
                {folderImportSummary.playableTracksImported} playable tracks)
              </p>
              <p className="text-xs text-[#9CA3AF]">
                Average Bitrate:{' '}
                <span className="font-mono-tabular text-white">
                  {folderImportSummary.averageBitrateKbps.toLocaleString()} kbps
                </span>{' '}
                · {folderImportSummary.losslessCount} Lossless ·{' '}
                {folderImportSummary.lossyCount} Lossy · Added to Unified Library
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenLibrary}
            className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
          >
            View in Unified Library
          </button>
        </div>
      )}

      {/* Live WebSocket URL Bar when in Live Mode */}
      {mode === 'live' && (
        <div className="tvos-glass flex flex-col sm:flex-row items-stretch sm:items-center gap-3 rounded-2xl p-4">
          <label
            htmlFor="upnp-ws-url"
            className="text-xs font-medium text-[#9CA3AF] whitespace-nowrap"
          >
            Bridge WebSocket Endpoint
          </label>
          <input
            id="upnp-ws-url"
            type="text"
            value={wsUrl}
            onChange={(e) => onWsUrlChange(e.target.value)}
            className="flex-1 rounded-xl bg-black/45 border border-white/15 px-3.5 py-2 font-mono-tabular text-xs text-white focus:border-white/40 focus:outline-none"
          />
          <button
            type="button"
            onClick={onRefresh}
            className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 whitespace-nowrap shrink-0"
          >
            Reconnect
          </button>
        </div>
      )}

      {/* Optional Node.js UPnP Bridge Script Drawer */}
      {showBridgeScript && (
        <div className="tvos-glass rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                Local Node.js UPnP Bridge (`ws://localhost:8080/upnp`)
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                Run this lightweight SSDP/UPnP bridge on your LAN machine so Lyssnup discovers real NAS &amp; DLNA servers.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyScript}
              className="inline-flex items-center gap-1.5 rounded-full bg-white text-[#070709] px-4 py-2 text-xs font-semibold hover:bg-white/90"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Script'}</span>
            </button>
          </div>
          <pre className="overflow-x-auto rounded-2xl bg-black/60 border border-white/10 p-4 font-mono-tabular text-xs text-white/85 leading-relaxed">
            {NODE_UPNP_BRIDGE_SCRIPT}
          </pre>
        </div>
      )}

      {/* Discovered Servers + Media Browser */}
      {servers.length === 0 ? (
        <div className="tvos-glass rounded-3xl p-12 text-center space-y-4">
          <Server className="mx-auto h-10 w-10 text-[#9CA3AF]" />
          <h2 className="font-display text-xl font-semibold text-white">
            No UPnP Media Servers Discovered
          </h2>
          <p className="mx-auto max-w-md text-sm text-[#9CA3AF]">
            Mount a local music folder directly from your computer drive or connect a local Node.js bridge at{' '}
            <span className="font-mono-tabular text-white">{wsUrl}</span>.
          </p>
          <button
            type="button"
            onClick={onTriggerFolderPicker}
            className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-[#070709] hover:bg-white/90"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Mount Computer Music Folder</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Column: Discovered DLNA & Mounted Computer Drive Servers */}
          <div className="lg:col-span-4 space-y-4">
            <h2 className="font-display text-sm font-semibold text-[#9CA3AF] px-1">
              Media Servers &amp; Mounted Drives ({servers.length})
            </h2>
            <div className="space-y-3">
              {servers.map((server) => {
                const selected = server.id === activeServer?.id;
                const isLocalDrive = server.id === 'upnp-local-drive';
                return (
                  <button
                    key={server.id}
                    type="button"
                    onClick={() => setSelectedServerId(server.id)}
                    className={`tvos-card tvos-glass flex w-full items-start gap-4 rounded-2xl p-4 text-left ${
                      selected
                        ? 'border-white/30 bg-white/[0.09]'
                        : 'hover:border-white/20'
                    }`}
                  >
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                        isLocalDrive
                          ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-300'
                          : 'bg-white/[0.08] border-white/10 text-white'
                      }`}
                    >
                      <HardDrive className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-base font-semibold text-white truncate">
                        {server.name}
                      </p>
                      <p className="text-xs text-[#9CA3AF] truncate">{server.model}</p>
                      <p className="mt-1.5 font-mono-tabular text-[11px] text-white/65">
                        {server.ipAddress} · {server.containers.length}{' '}
                        {server.containers.length === 1 ? 'folder' : 'folders'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Selected Server Containers & Analyzed Tracks */}
          <div className="lg:col-span-8 space-y-6">
            {activeServer?.containers.map((container) => (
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
                          className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/10"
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
                          <p className="sm:hidden mt-0.5 font-mono-tabular text-[11px] text-white/75 truncate">
                            {track.format}
                            {bitrateText ? ` · ${bitrateText}` : ''} · {track.sampleRate}
                          </p>
                        </button>

                        <div className="hidden sm:flex flex-col items-end font-mono-tabular text-xs">
                          <span className="text-white font-medium">
                            {track.format}
                            {bitrateText ? ` · ${bitrateText}` : ''}
                          </span>
                          <span className="text-[11px] text-[#9CA3AF]">
                            {track.bitDepth} / {track.sampleRate}
                            {track.fileSizeLabel ? ` · ${track.fileSizeLabel}` : ''}
                          </span>
                        </div>

                        <span className="font-mono-tabular text-xs text-[#9CA3AF] w-11 text-right shrink-0">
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
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
