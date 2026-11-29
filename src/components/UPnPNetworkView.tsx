import { useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  FolderOpen,
  HardDrive,
  Play,
  Plus,
  RefreshCw,
  Server,
  Wifi,
} from 'lucide-react';
import { NODE_UPNP_BRIDGE_SCRIPT, type UPnPBridgeMode, type UPnPSocketStatus } from '../audio/UPnPBridgeAdapter';
import type { Track, UPnPServer } from '../types/media';
import { formatTime } from '../utils/lrcParser';

interface UPnPNetworkViewProps {
  mode: UPnPBridgeMode;
  wsUrl: string;
  socketStatus: UPnPSocketStatus;
  statusMessage: string;
  servers: UPnPServer[];
  currentTrackId: string;
  onModeChange: (mode: UPnPBridgeMode) => void;
  onWsUrlChange: (url: string) => void;
  onRefresh: () => void;
  onPlayTrack: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
}

export function UPnPNetworkView({
  mode,
  wsUrl,
  socketStatus,
  statusMessage,
  servers,
  currentTrackId,
  onModeChange,
  onWsUrlChange,
  onRefresh,
  onPlayTrack,
  onAddToQueue,
}: UPnPNetworkViewProps) {
  const [selectedServerId, setSelectedServerId] = useState<string>(
    servers[0]?.id ?? ''
  );
  const [showBridgeScript, setShowBridgeScript] = useState(false);
  const [copied, setCopied] = useState(false);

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
      {/* Header & Bridge Mode Toggle */}
      <div className="tvos-glass flex flex-col lg:flex-row lg:items-center justify-between gap-6 rounded-3xl p-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
              UPnP &amp; DLNA Network
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3 py-1 text-xs font-medium text-white/90">
              <Wifi className="h-3.5 w-3.5" />
              <span>
                {mode === 'demo'
                  ? 'Demo Mode'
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
              'Discover local DLNA media servers and stream lossless FLAC/WAV masters through Lyssnup.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented Mode Switch: Demo Mode vs Live Node.js Bridge */}
          <div className="flex items-center gap-1 rounded-full bg-black/40 border border-white/10 p-1">
            <button
              type="button"
              onClick={() => onModeChange('demo')}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'demo'
                  ? 'bg-white text-[#070709]'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              Demo Mode
            </button>
            <button
              type="button"
              onClick={() => onModeChange('live')}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'live'
                  ? 'bg-white text-[#070709]'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              Live Node.js Bridge
            </button>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Scan Network</span>
          </button>

          <button
            type="button"
            onClick={() => setShowBridgeScript((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-full bg-white/[0.06] border border-white/10 px-4 py-2 text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>Bridge Script</span>
          </button>
        </div>
      </div>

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
        <div className="tvos-glass rounded-3xl p-12 text-center space-y-3">
          <Server className="mx-auto h-10 w-10 text-[#9CA3AF]" />
          <h2 className="font-display text-xl font-semibold text-white">
            No UPnP Media Servers Discovered
          </h2>
          <p className="mx-auto max-w-md text-sm text-[#9CA3AF]">
            Start the local Node.js bridge at <span className="font-mono-tabular text-white">{wsUrl}</span> or switch back to Demo Mode to browse simulated home servers.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Column: Discovered DLNA Servers */}
          <div className="lg:col-span-4 space-y-4">
            <h2 className="font-display text-sm font-semibold text-[#9CA3AF] px-1">
              Discovered Servers ({servers.length})
            </h2>
            <div className="space-y-3">
              {servers.map((server) => {
                const selected = server.id === activeServer?.id;
                return (
                  <button
                    key={server.id}
                    type="button"
                    onClick={() => setSelectedServerId(server.id)}
                    className={`tvos-card tvos-glass flex w-full items-start gap-4 rounded-2xl p-4 text-left ${
                      selected ? 'border-white/30 bg-white/[0.09]' : 'hover:border-white/20'
                    }`}
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] border border-white/10">
                      <HardDrive className="h-5 w-5 text-white" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-base font-semibold text-white truncate">
                        {server.name}
                      </p>
                      <p className="text-xs text-[#9CA3AF] truncate">{server.model}</p>
                      <p className="mt-1.5 font-mono-tabular text-[11px] text-white/65">
                        {server.ipAddress} · {server.containers.length} folders
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Selected Server Containers & Lossless Tracks */}
          <div className="lg:col-span-8 space-y-6">
            {activeServer?.containers.map((container) => (
              <div
                key={container.id}
                className="tvos-glass rounded-3xl p-6 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div className="flex items-center gap-3">
                    <FolderOpen className="h-5 w-5 text-white/75" />
                    <h3 className="font-display text-lg font-semibold text-white">
                      {container.title}
                    </h3>
                  </div>
                  <span className="font-mono-tabular text-xs text-[#9CA3AF]">
                    {container.tracks.length} tracks
                  </span>
                </div>

                <div className="space-y-2">
                  {container.tracks.map((track) => {
                    const isPlayingNow = track.id === currentTrackId;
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
                        </button>

                        <span className="hidden sm:inline font-mono-tabular text-xs text-[#9CA3AF]">
                          {track.bitDepth} / {track.sampleRate} {track.format}
                        </span>
                        <span className="font-mono-tabular text-xs text-[#9CA3AF] w-11 text-right">
                          {formatTime(track.duration)}
                        </span>

                        <button
                          type="button"
                          onClick={() => onAddToQueue(track)}
                          aria-label={`Add ${track.title} to queue`}
                          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.07] text-[#9CA3AF] hover:bg-white/15 hover:text-white transition-colors"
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
