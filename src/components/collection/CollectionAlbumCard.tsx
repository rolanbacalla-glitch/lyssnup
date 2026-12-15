import { memo } from 'react';
import { Play, Plus } from 'lucide-react';
import type { Track } from '../../types/media';
import type { AlbumGroup } from '../../utils/albumGrouping';
import { formatTime } from '../../utils/lrcParser';
import { attachCollectionToTracks } from '../../utils/playbackCollection';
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
          <div className="hidden [@media(hover:hover)_and_(pointer:fine)]:block absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
        </button>

        {/* Desktop mouse-hover quick Play button only — artwork stays completely unobstructed on mobile & tablet */}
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
          className="hidden [@media(hover:hover)_and_(pointer:fine)]:flex absolute bottom-3 right-3 h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 focus-visible:opacity-100 transition-all hover:scale-105"
        >
          <Play className="h-4 w-4 fill-current translate-x-[1px]" />
        </button>
      </div>

      {/* Album Title, Artist, Clean Unboxed Metadata & Queue Action */}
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
            <span className={qualityTier === 'hi-res' ? 'text-amber-300' : qualityTier === 'lossless' ? 'text-sky-300' : 'text-white/75'}>
              {qualityBadge}
            </span>
            {sourceBadge ? ` · ${sourceBadge.label}` : ''}
            {' · '}
            {album.tracks.length} {album.tracks.length === 1 ? 'track' : 'tracks'}
            {album.discNumbers.length > 1 ? ` · ${album.discNumbers.length} CDs` : ''}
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
