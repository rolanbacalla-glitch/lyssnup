import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Clock,
  FolderPlus,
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
  ListeningHistoryEntry,
  SavedPlaylist,
  Track,
} from '../types/media';
import { formatTime } from '../utils/lrcParser';

interface LibraryViewProps {
  tracks: Track[];
  playlists: SavedPlaylist[];
  history: ListeningHistoryEntry[];
  currentTrackId: string;
  onPlayTrack: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onLoadPlaylist: (playlist: SavedPlaylist) => void;
  onDeletePlaylist: (id: string) => void;
  onTriggerFilePicker: () => void;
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
  onPlayTrack,
  onAddToQueue,
  onLoadPlaylist,
  onDeletePlaylist,
  onTriggerFilePicker,
}: LibraryViewProps) {
  const [filter, setFilter] = useState<SourceFilter>('all');
  const [query, setQuery] = useState('');

  const filteredTracks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tracks.filter((track) => {
      const matchesSource =
        filter === 'all'
          ? true
          : filter === 'streaming'
            ? STREAMING_SOURCES.includes(track.source)
            : track.source === filter;

      const matchesQuery =
        !q ||
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q) ||
        track.album.toLowerCase().includes(q);

      return matchesSource && matchesQuery;
    });
  }, [tracks, filter, query]);

  return (
    <div className="mx-auto max-w-[1320px] px-6 pt-6 pb-16 space-y-10">
      {/* Header + Filter Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
            Unified Library
          </h1>
          <p className="mt-1 text-sm text-[#9CA3AF]">
            Local masters, UPnP rips, saved mixed playlists, and listening history persisted via PocketBase.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter tracks, artists..."
              className="w-56 sm:w-64 rounded-full bg-white/[0.06] border border-white/15 pl-10 pr-4 py-2 text-sm text-white placeholder-[#9CA3AF]/70 focus:border-white/35 focus:outline-none"
            />
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onTriggerFilePicker}
            className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Import Files</span>
          </motion.button>
        </div>
      </div>

      {/* Source Filter Segmented Control */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar rounded-full bg-white/[0.04] border border-white/10 p-1 w-fit max-w-full">
        {(
          [
            { id: 'all', label: 'All Sources' },
            { id: 'local', label: 'Local Files' },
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

      {/* Local Audio Drop Callout */}
      <motion.button
        type="button"
        whileHover={{ scale: 1.01 }}
        whileTap={{ scale: 0.99 }}
        onClick={onTriggerFilePicker}
        className="tvos-glass flex w-full flex-col sm:flex-row items-center justify-between gap-4 rounded-3xl border-dashed border-white/20 p-5 text-left hover:bg-white/[0.06] transition-colors"
      >
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/[0.08] border border-white/15">
            <UploadCloud className="h-5 w-5 text-white" />
          </div>
          <div>
            <p className="font-display text-base font-semibold text-white">
              Drop MP3, FLAC, WAV, M4A, or OGG files anywhere
            </p>
            <p className="text-xs text-[#9CA3AF]">
              Decoded locally via Web Audio API and automatically enriched with cover art &amp; synced lyrics
            </p>
          </div>
        </div>
        <span className="rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0">
          Browse Computer
        </span>
      </motion.button>

      {/* Spatial Album / Track Grid */}
      {filteredTracks.length === 0 ? (
        <div className="tvos-glass rounded-3xl p-12 text-center space-y-3">
          <Music2 className="mx-auto h-10 w-10 text-[#9CA3AF]" />
          <h2 className="font-display text-xl font-semibold text-white">
            No Matching Tracks
          </h2>
          <p className="text-sm text-[#9CA3AF]">
            Try clearing your search filter or drop local audio files directly onto this window.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredTracks.map((track) => {
            const isActive = track.id === currentTrackId;
            return (
              <motion.div
                key={track.id}
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.98 }}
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
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-60 group-hover:opacity-90 transition-opacity" />
                  <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between">
                    <span className="font-mono-tabular text-[11px] font-medium text-white/90 bg-black/50 backdrop-blur-md px-2.5 py-1 rounded-full border border-white/15">
                      {track.qualityBadge}
                    </span>
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg opacity-0 group-hover:opacity-100 transition-opacity">
                      <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                    </span>
                  </div>
                </button>

                <div className="mt-4 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="font-display text-lg font-bold text-white truncate">
                      {track.title}
                    </p>
                    <p className="text-sm text-[#9CA3AF] truncate">
                      {track.artist} · {track.isLiveRadio ? 'LIVE' : formatTime(track.duration)}
                    </p>
                  </button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.88 }}
                    onClick={() => onAddToQueue(track)}
                    aria-label={`Add ${track.title} to queue`}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] border border-white/10 text-white/80 hover:bg-white/20 hover:text-white transition-colors"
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
