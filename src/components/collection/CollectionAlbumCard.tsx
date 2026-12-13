import { memo } from 'react';
import { Play, Plus, Server } from 'lucide-react';
import type { Track } from '../../types/media';
import type { AlbumGroup } from '../../utils/albumGrouping';
import { formatTime } from '../../utils/lrcParser';
import { attachCollectionToTracks } from '../../utils/playbackCollection';
import { StreamingBrandLogo } from '../StreamingBrandLogo';
import {
  classifyAlbumQuality,
  formatAlbumQualityBadge,
  getAlbumSourceBadge,
  getAlphabetBucket,
} from './collectionFilters';

interface CollectionAlbumCardProps {
  album: AlbumGroup;
  isActive: boolean;
  isOffline: boolean;
  onSelectAlbum: (albumKey: string) => void;
  onPlayAlbum: (albumTracks: Track[], startIndex?: number) => void;
  onQueueAlbum: (albumTracks: Track[]) => void;
}

export const CollectionAlbumCard = memo(function CollectionAlbumCard({
  album,
  isActive,
  isOffline,
  onSelectAlbum,
  onPlayAlbum,
  onQueueAlbum,
}: CollectionAlbumCardProps) {
  const qualityTier = classifyAlbumQuality(album);
  const qualityBadge = formatAlbumQualityBadge(album);
  const sourceBadge = getAlbumSourceBadge(album);
  const letter = getAlphabetBucket(album.album);

  const qualityBadgeStyle =
    qualityTier === 'hi-res'
      ? 'bg-amber-950/90 text-amber-200 border-amber-400/45'
      : qualityTier === 'lossless'
        ? 'bg-sky-950/85 text-sky-200 border-sky-400/35'
        : 'bg-black/75 text-white/85 border-white/15';

  return (
    <div
      data-letter={letter}
      className={`tvos-glass verlune-browse-card group relative flex flex-col overflow-hidden rounded-2xl sm:rounded-3xl p-2.5 sm:p-4 transition-[transform,border-color,background-color] duration-200 hover:scale-[1.015] active:scale-[0.985] ${
        isActive ? 'border-white/30 bg-white/[0.08]' : 'hover:border-white/20'
      }`}
      style={{
        boxShadow: isActive
          ? `0 24px 52px -14px ${album.palette?.glow ?? 'rgba(255,255,255,0.25)'}`
          : undefined,
      }}
    >
      {/* Clickable Album Cover -> Opens Album Tracklist */}
      <div className="relative aspect-square w-full overflow-hidden rounded-xl sm:rounded-2xl bg-black/40">
        <button
          type="button"
          onClick={() => onSelectAlbum(album.key)}
          aria-label={`Open album ${album.album} by ${album.artist}`}
          className="verlune-artwork-trigger block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <img
            src={album.coverUrl}
            alt={`${album.album} cover`}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 sm:from-black/85 via-black/10 sm:via-black/15 to-transparent opacity-70 sm:opacity-80 group-hover:opacity-95 transition-opacity" />
        </button>

        {/* Top-Left Quality Badge (e.g. "24/96 FLAC") — visible on mobile and desktop */}
        <span
          className={`pointer-events-none absolute top-2 left-2 sm:top-3 sm:left-3 rounded-full px-2 sm:px-2.5 py-0.5 font-mono-tabular text-[10px] font-semibold tracking-tight border backdrop-blur-md ${qualityBadgeStyle}`}
        >
          {qualityBadge}
        </span>

        {/* Top-Right Source Badge for Streaming Services or Network Servers */}
        {sourceBadge && (
          <span
            className="pointer-events-none absolute top-2 right-2 sm:top-3 sm:right-3 inline-flex max-w-[55%] items-center gap-1 rounded-full bg-black/80 border border-white/15 px-2 py-0.5 text-[10px] font-medium text-white/95 backdrop-blur-md"
            title={sourceBadge.label}
          >
            {sourceBadge.brand ? (
              <StreamingBrandLogo brand={sourceBadge.brand} size="sm" />
            ) : sourceBadge.isNetwork ? (
              <Server className="h-3 w-3 shrink-0 text-white/80" />
            ) : null}
            <span className="truncate">{sourceBadge.label}</span>
          </span>
        )}

        {/* Bottom Track Count Pill (desktop/tablet) & Play Album Button (>=44pt on mobile) */}
        <div className="absolute bottom-2 sm:bottom-3 left-2 sm:left-3 right-2 sm:right-3 flex items-center justify-end sm:justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectAlbum(album.key)}
            className="hidden sm:inline-block font-mono-tabular text-[11px] font-medium text-white/95 bg-black/75 px-3 py-1 rounded-full border border-white/15 truncate hover:bg-black/90"
          >
            {album.tracks.length} {album.tracks.length === 1 ? 'track' : 'tracks'}
            {album.discNumbers.length > 1 ? ` · ${album.discNumbers.length} CDs` : ''}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPlayAlbum(
                attachCollectionToTracks(album.tracks, {
                  key: `local-album:${album.key}`,
                  type: 'album',
                  title: album.album,
                  subtitle: album.artist,
                  coverUrl: album.coverUrl,
                  trackCount: album.tracks.length,
                }),
                0
              );
            }}
            title={`Play album ${album.album}`}
            aria-label={`Play album ${album.album}`}
            className="flex h-11 w-11 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg hover:scale-105 transition-transform"
          >
            <Play className="h-4 w-4 fill-current translate-x-[1px]" />
          </button>
        </div>
      </div>

      {/* Album Title, Artist & Queue Action */}
      <div className="mt-2.5 sm:mt-3.5 flex items-start justify-between gap-1 sm:gap-2">
        <button
          type="button"
          onClick={() => onSelectAlbum(album.key)}
          className="min-w-0 flex-1 text-left space-y-0.5 py-0.5"
        >
          <p className="font-display text-sm sm:text-base font-bold text-white truncate">
            {album.album}
          </p>
          <p className="text-xs sm:text-sm text-[#9CA3AF] truncate">{album.artist}</p>
          <p className="font-mono-tabular text-[10px] sm:text-[11px] text-[#9CA3AF] truncate pt-0.5">
            {album.tracks.length} {album.tracks.length === 1 ? 'track' : 'tracks'}
            {album.totalDuration > 0 ? ` · ${formatTime(album.totalDuration)}` : ''}
            {isOffline ? (
              <span className="text-emerald-300 font-medium"> · Offline</span>
            ) : null}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onQueueAlbum(album.tracks)}
          title={`Add ${album.album} to queue`}
          aria-label={`Add ${album.album} to queue`}
          className="verlune-dock-plain-icon flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-white/80 hover:text-white transition-colors"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
});
