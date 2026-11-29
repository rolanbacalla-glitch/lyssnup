import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  FileAudio,
  FolderOpen,
  FolderPlus,
  HardDrive,
  ListMusic,
  Music2,
  Play,
  Plus,
  Search,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type {
  AudioSourceType,
  FolderImportSummary,
  ListeningHistoryEntry,
  SavedPlaylist,
  Track,
} from '../types/media';
import { getSupportedAudioFormatsMatrix } from '../utils/audioFileAnalyzer';
import { formatTime } from '../utils/lrcParser';

interface LibraryViewProps {
  tracks: Track[];
  playlists: SavedPlaylist[];
  history: ListeningHistoryEntry[];
  currentTrackId: string;
  folderImportSummary: FolderImportSummary | null;
  isImportingFolder: boolean;
  onPlayTrack: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onLoadPlaylist: (playlist: SavedPlaylist) => void;
  onDeletePlaylist: (id: string) => void;
  onTriggerFilePicker: () => void;
  onTriggerFolderPicker: () => void;
}

type SourceFilter = 'all' | 'local' | 'upnp' | 'radio' | 'streaming';

const STREAMING_SOURCES: AudioSourceType[] = [
  'spotify',
  'apple-music',
  'deezer',
  'amazon-music',
];

export function LibraryView({
  tracks,
  playlists,
  history,
  currentTrackId,
  folderImportSummary,
  isImportingFolder,
  onPlayTrack,
  onAddToQueue,
  onLoadPlaylist,
  onDeletePlaylist,
  onTriggerFilePicker,
  onTriggerFolderPicker,
}: LibraryViewProps) {
  const [filter, setFilter] = useState<SourceFilter>('all');
  const [selectedFolder, setSelectedFolder] = useState<string>('ALL');
  const [query, setQuery] = useState('');
  const [showFormatMatrix, setShowFormatMatrix] = useState(false);

  const supportedFormats = useMemo(() => getSupportedAudioFormatsMatrix(), []);

  // Discover all mounted local/UPnP folders in the library
  const mountedFolders = useMemo(() => {
    const counts = new Map<string, number>();
    tracks.forEach((t) => {
      if (t.folderName) {
        counts.set(t.folderName, (counts.get(t.folderName) ?? 0) + 1);
      }
    });
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [tracks]);

  const filteredTracks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tracks.filter((track) => {
      const matchesSource =
        filter === 'all'
          ? true
          : filter === 'streaming'
            ? STREAMING_SOURCES.includes(track.source)
            : track.source === filter;

      const matchesFolder =
        selectedFolder === 'ALL' || track.folderName === selectedFolder;

      const matchesQuery =
        !q ||
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q) ||
        track.album.toLowerCase().includes(q) ||
        (track.format && track.format.toLowerCase().includes(q)) ||
        (track.folderName && track.folderName.toLowerCase().includes(q));

      return matchesSource && matchesFolder && matchesQuery;
    });
  }, [tracks, filter, selectedFolder, query]);

  return (
    <div className="mx-auto max-w-[1320px] px-6 pt-6 pb-16 space-y-10">
      {/* Header + Folder / File Import Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
            Unified Library &amp; Local Drive Folders
          </h1>
          <p className="mt-1 text-sm text-[#9CA3AF]">
            Mount your computer music collection folders, inspect true track bitrates &amp; sample rates, and stream via Web Audio &amp; UPnP.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter tracks, folders, formats..."
              className="w-52 sm:w-64 rounded-full bg-white/[0.06] border border-white/15 pl-10 pr-4 py-2 text-sm text-white placeholder-[#9CA3AF]/70 focus:border-white/35 focus:outline-none"
            />
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onTriggerFolderPicker}
            disabled={isImportingFolder}
            className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <FolderPlus className="h-4 w-4" />
            <span>
              {isImportingFolder ? 'Scanning Folder...' : 'Mount Music Folder'}
            </span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onTriggerFilePicker}
            className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
          >
            <FileAudio className="h-4 w-4" />
            <span>Import Files</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setShowFormatMatrix((prev) => !prev)}
            className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              showFormatMatrix
                ? 'bg-white text-[#070709] border-white'
                : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
            }`}
          >
            <Cpu className="h-4 w-4" />
            <span>Playable Formats &amp; Bitrates</span>
          </motion.button>
        </div>
      </div>

      {/* Collapsible Playable Audio Format & Bitrate Analyzer Matrix */}
      {showFormatMatrix && (
        <section
          aria-label="Playable Audio Formats and Bitrate Compatibility"
          className="tvos-glass rounded-3xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Web Audio &amp; Local Drive Format Compatibility Matrix
              </h2>
              <p className="mt-0.5 text-xs text-[#9CA3AF]">
                Every imported file is inspected for binary header magic bytes (`fLaC`, `RIFF/WAVE`, `ID3/MPEG`, `OggS`, `ftyp`) and verified by the browser audio decoder before adding to your library.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 font-mono-tabular text-xs font-medium text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Binary Bitrate &amp; Decoder Verification Active</span>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {supportedFormats.map((spec) => (
              <div
                key={spec.ext}
                className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-sm font-bold text-white">
                    .{spec.ext}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      spec.category === 'Lossless Hi-Res' ||
                      spec.category === 'Uncompressed PCM'
                        ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                        : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                    }`}
                  >
                    {spec.category}
                  </span>
                </div>
                <p className="text-xs font-medium text-white/85 truncate">
                  {spec.name}
                </p>
                <div className="pt-1 border-t border-white/10 space-y-0.5 font-mono-tabular text-[11px] text-[#9CA3AF]">
                  <p>Bitrate: {spec.typicalBitrate}</p>
                  <p>Max Res: {spec.maxResolution}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-amber-500/10 border border-amber-400/25 p-3.5 text-xs text-amber-200/90 flex items-start gap-3">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" />
            <div>
              <span className="font-semibold text-white">
                Unsupported Legacy Formats Automatically Filtered:{' '}
              </span>
              Proprietary desktop codecs such as Windows Media (`.wma`), Monkey&apos;s Audio (`.ape`), 1-bit DSD (`.dsf`/`.dff`), WavPack (`.wv`), and MIDI (`.mid`) cannot be natively decoded by Web Audio and are automatically flagged and skipped during folder import.
            </div>
          </div>
        </section>
      )}

      {/* Latest Mounted Computer Folder & Bitrate Analysis Report */}
      {folderImportSummary && (
        <section
          aria-label="Mounted Folder Bitrate Summary"
          className="tvos-glass rounded-3xl p-6 space-y-5 border border-white/15"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/[0.09] border border-white/15">
                <HardDrive className="h-5 w-5 text-white" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="font-display text-lg font-bold text-white">
                    Mounted Drive Folder: {folderImportSummary.rootFolderName}
                  </h2>
                  <span className="rounded-full bg-emerald-500/20 border border-emerald-400/35 px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-emerald-200">
                    {folderImportSummary.playableTracksImported} Playable Tracks Verified
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[#9CA3AF]">
                  Synced to Unified Library &amp; UPnP Local Drive Server · Average Bitrate:{' '}
                  <span className="font-mono-tabular text-white font-medium">
                    {folderImportSummary.averageBitrateKbps.toLocaleString()} kbps
                  </span>{' '}
                  · {folderImportSummary.losslessCount} Lossless / {folderImportSummary.lossyCount} Lossy
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {folderImportSummary.formatBreakdown.map((fb) => (
                <span
                  key={fb.format}
                  className="rounded-full bg-white/[0.07] border border-white/15 px-3 py-1 font-mono-tabular text-xs text-white"
                >
                  {fb.format}: {fb.count} ({fb.avgBitrateKbps.toLocaleString()} kbps avg)
                </span>
              ))}
            </div>
          </div>

          {folderImportSummary.skippedAudioFiles.length > 0 && (
            <div className="rounded-2xl bg-rose-500/10 border border-rose-400/25 p-4 space-y-2">
              <p className="text-xs font-semibold text-rose-200 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-300" />
                <span>
                  Skipped {folderImportSummary.skippedAudioFiles.length} unsupported or unplayable audio{' '}
                  {folderImportSummary.skippedAudioFiles.length === 1 ? 'file' : 'files'}:
                </span>
              </p>
              <div className="max-h-28 overflow-y-auto space-y-1 pr-2 font-mono-tabular text-[11px] text-rose-100/85">
                {folderImportSummary.skippedAudioFiles.map((sk, idx) => (
                  <p key={`${sk.fileName}-${idx}`} className="truncate">
                    • {sk.fileName} — {sk.reason}
                  </p>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Source Filter & Mounted Subfolder Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar rounded-full bg-white/[0.04] border border-white/10 p-1 w-fit max-w-full">
          {(
            [
              { id: 'all', label: 'All Sources' },
              { id: 'local', label: 'Local Drive Files' },
              { id: 'upnp', label: 'UPnP Network' },
              { id: 'radio', label: 'Radio' },
              { id: 'streaming', label: 'Streaming' },
            ] as { id: SourceFilter; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`whitespace-nowrap shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                filter === item.id
                  ? 'bg-white text-[#070709]'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {mountedFolders.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <span className="text-xs text-[#9CA3AF] whitespace-nowrap">Folder:</span>
            <button
              type="button"
              onClick={() => setSelectedFolder('ALL')}
              className={`rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap border transition-colors ${
                selectedFolder === 'ALL'
                  ? 'bg-white text-[#070709] border-white'
                  : 'bg-white/[0.05] text-[#9CA3AF] border-white/10 hover:text-white'
              }`}
            >
              All Folders
            </button>
            {mountedFolders.map((f) => (
              <button
                key={f.name}
                type="button"
                onClick={() => setSelectedFolder(f.name)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap border transition-colors ${
                  selectedFolder === f.name
                    ? 'bg-white text-[#070709] border-white'
                    : 'bg-white/[0.05] text-[#9CA3AF] border-white/10 hover:text-white'
                }`}
              >
                <FolderOpen className="h-3 w-3" />
                <span className="max-w-[180px] truncate">{f.name}</span>
                <span className="font-mono-tabular opacity-75">({f.count})</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Saved Mixed Playlists (PocketBase playlists) */}
      {playlists.length > 0 && (
        <section aria-label="Saved Playlists" className="space-y-4">
          <div className="flex items-center gap-2.5">
            <ListMusic className="h-5 w-5 text-white/80" />
            <h2 className="font-display text-xl font-bold text-white">
              Saved Mixed Playlists
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {playlists.map((pl) => (
              <motion.div
                key={pl.id}
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.98 }}
                transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                className="tvos-glass flex items-center justify-between gap-4 rounded-2xl p-4"
              >
                <button
                  type="button"
                  onClick={() => onLoadPlaylist(pl)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="font-display text-base font-semibold text-white truncate">
                    {pl.name}
                  </p>
                  <p className="mt-0.5 text-xs text-[#9CA3AF] font-mono-tabular">
                    {pl.tracks.length} tracks · Mixed Sources
                  </p>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onLoadPlaylist(pl)}
                    aria-label={`Play ${pl.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#070709]"
                  >
                    <Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePlaylist(pl.id)}
                    aria-label={`Delete ${pl.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-[#9CA3AF] hover:bg-red-500/20 hover:text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        </section>
      )}

      {/* Dual Action Callout: Mount Entire Computer Music Folder OR Drop Individual Audio Files */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <motion.button
          type="button"
          whileHover={{ scale: 1.01 }}
          whileTap={{ scale: 0.99 }}
          onClick={onTriggerFolderPicker}
          className="tvos-glass flex items-center justify-between gap-4 rounded-3xl border-dashed border-white/25 p-5 text-left hover:bg-white/[0.06] transition-colors"
        >
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/[0.1] border border-white/20">
              <FolderPlus className="h-5 w-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-base font-semibold text-white truncate">
                Mount Local Computer Music Folder
              </p>
              <p className="text-xs text-[#9CA3AF]">
                Recursively imports subfolders, album art &amp; analyses track bitrates (FLAC, WAV, M4A/ALAC, MP3, OGG, OPUS)
              </p>
            </div>
          </div>
          <span className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] whitespace-nowrap shrink-0">
            Select Folder
          </span>
        </motion.button>

        <motion.button
          type="button"
          whileHover={{ scale: 1.01 }}
          whileTap={{ scale: 0.99 }}
          onClick={onTriggerFilePicker}
          className="tvos-glass flex items-center justify-between gap-4 rounded-3xl border-dashed border-white/20 p-5 text-left hover:bg-white/[0.06] transition-colors"
        >
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/[0.08] border border-white/15">
              <UploadCloud className="h-5 w-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-base font-semibold text-white truncate">
                Drop Folder or Audio Files Anywhere
              </p>
              <p className="text-xs text-[#9CA3AF]">
                Drag a music directory from Finder / Explorer to verify codec support &amp; inspect true kbps bitrate
              </p>
            </div>
          </div>
          <span className="rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0">
            Select Files
          </span>
        </motion.button>
      </div>

      {/* Spatial Album / Track Grid with Full Bitrate & Format Telemetry */}
      {filteredTracks.length === 0 ? (
        <div className="tvos-glass rounded-3xl p-12 text-center space-y-3">
          <Music2 className="mx-auto h-10 w-10 text-[#9CA3AF]" />
          <h2 className="font-display text-xl font-semibold text-white">
            No Matching Tracks
          </h2>
          <p className="text-sm text-[#9CA3AF]">
            Click &ldquo;Mount Music Folder&rdquo; above or drag a music folder from your computer drive onto this window.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredTracks.map((track) => {
            const isActive = track.id === currentTrackId;
            const bitrateDisplay = track.bitrateKbps
              ? `${track.bitrateKbps.toLocaleString()} kbps${
                  track.bitrateMode ? ` ${track.bitrateMode}` : ''
                }`
              : track.bitDepth;

            return (
              <motion.div
                key={track.id}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.985 }}
                transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                className={`tvos-glass group relative flex flex-col overflow-hidden rounded-3xl p-4 transition-colors ${
                  isActive ? 'border-white/30 bg-white/[0.08]' : 'hover:border-white/20'
                }`}
                style={{
                  boxShadow: isActive
                    ? `0 24px 52px -14px ${track.palette.glow}`
                    : undefined,
                }}
              >
                <button
                  type="button"
                  onClick={() => onPlayTrack(track)}
                  className="relative aspect-square w-full overflow-hidden rounded-2xl border border-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <img
                    src={track.coverUrl}
                    alt={`${track.album} cover`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-70 group-hover:opacity-95 transition-opacity" />

                  {track.qualityTierLabel && (
                    <span
                      className={`absolute top-3 left-3 rounded-full px-2.5 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase tracking-wider backdrop-blur-md border ${
                        track.isLossless
                          ? 'bg-sky-500/25 text-sky-200 border-sky-400/35'
                          : 'bg-emerald-500/25 text-emerald-200 border-emerald-400/35'
                      }`}
                    >
                      {track.qualityTierLabel}
                    </span>
                  )}

                  <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
                    <span className="font-mono-tabular text-[11px] font-medium text-white/95 bg-black/60 backdrop-blur-md px-2.5 py-1 rounded-full border border-white/15 truncate">
                      {track.qualityBadge}
                    </span>
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg opacity-0 group-hover:opacity-100 transition-opacity">
                      <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                    </span>
                  </div>
                </button>

                <div className="mt-4 flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track)}
                    className="min-w-0 flex-1 text-left space-y-1"
                  >
                    <p className="font-display text-lg font-bold text-white truncate">
                      {track.title}
                    </p>
                    <p className="text-sm text-[#9CA3AF] truncate">
                      {track.artist} · {track.album}
                    </p>

                    {/* Detailed Audio Format, Bitrate, Sample Rate & Bit Depth Telemetry */}
                    <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-tabular text-[11px] text-white/75">
                      <span className="font-semibold text-white">{track.format}</span>
                      <span aria-hidden="true" className="text-white/30">
                        ·
                      </span>
                      <span>{bitrateDisplay}</span>
                      <span aria-hidden="true" className="text-white/30">
                        ·
                      </span>
                      <span>{track.sampleRate}</span>
                      {track.bitDepth && (
                        <>
                          <span aria-hidden="true" className="text-white/30">
                            ·
                          </span>
                          <span>{track.bitDepth}</span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-white/30">
                        ·
                      </span>
                      <span>{track.isLiveRadio ? 'LIVE' : formatTime(track.duration)}</span>
                    </div>

                    {(track.folderName || track.fileSizeLabel) && (
                      <p className="text-[11px] text-[#9CA3AF] truncate pt-0.5">
                        {track.folderName ? `Folder: ${track.folderName}` : ''}
                        {track.folderName && track.fileSizeLabel ? ' · ' : ''}
                        {track.fileSizeLabel ?? ''}
                      </p>
                    )}
                  </button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.88 }}
                    onClick={() => onAddToQueue(track)}
                    aria-label={`Add ${track.title} to queue`}
                    className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] border border-white/10 text-white/80 hover:bg-white/20 hover:text-white transition-colors"
                  >
                    <Plus className="h-4 w-4" />
                  </motion.button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Listening History (PocketBase listening_history) */}
      {history.length > 0 && (
        <section aria-label="Recent Listening History" className="space-y-4 pt-2">
          <div className="flex items-center gap-2.5">
            <Clock className="h-5 w-5 text-white/80" />
            <h2 className="font-display text-xl font-bold text-white">
              Recent Listening History
            </h2>
          </div>
          <div className="tvos-glass rounded-3xl p-4 divide-y divide-white/[0.07]">
            {history.slice(0, 8).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-4 py-2.5 first:pt-1 last:pb-1"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={item.coverUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 shrink-0 rounded-xl object-cover border border-white/10"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {item.title}
                    </p>
                    <p className="text-xs text-[#9CA3AF] truncate">
                      {item.artist} · {item.source.toUpperCase()}
                    </p>
                  </div>
                </div>
                <span className="font-mono-tabular text-xs text-[#9CA3AF] shrink-0">
                  {new Date(item.playedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
