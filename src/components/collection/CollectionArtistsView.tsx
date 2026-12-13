import { memo } from 'react';
import { ArrowLeft, Play, Users } from 'lucide-react';
import type { Track } from '../../types/media';
import { attachCollectionToTracks } from '../../utils/playbackCollection';
import { CollectionAlbumCard } from './CollectionAlbumCard';
import { getAlphabetBucket, type ArtistGroup } from './collectionFilters';

interface CollectionArtistsViewProps {
  artists: ArtistGroup[];
  selectedArtistKey: string | null;
  currentTrackId: string;
  pinnedIds: Set<string>;
  onSelectArtist: (artistKey: string | null) => void;
  onSelectAlbum: (albumKey: string) => void;
  onPlayAlbum: (albumTracks: Track[], startIndex?: number) => void;
  onQueueAlbum: (albumTracks: Track[]) => void;
}

export const CollectionArtistsView = memo(function CollectionArtistsView({
  artists,
  selectedArtistKey,
  currentTrackId,
  pinnedIds,
  onSelectArtist,
  onSelectAlbum,
  onPlayAlbum,
  onQueueAlbum,
}: CollectionArtistsViewProps) {
  const activeArtist = selectedArtistKey
    ? artists.find((a) => a.key === selectedArtistKey) ?? null
    : null;

  if (artists.length === 0) {
    return (
      <div className="tvos-glass rounded-3xl p-10 sm:p-12 text-center space-y-3 border border-white/15">
        <Users className="mx-auto h-10 w-10 text-[#9CA3AF]" />
        <h2 className="font-display text-xl font-semibold text-white">No matching artists</h2>
        <p className="text-sm text-[#9CA3AF] max-w-md mx-auto">
          Try clearing your active filters or mount a local music folder to populate your artists.
        </p>
      </div>
    );
  }

  if (activeArtist) {
    const allArtistTracks = activeArtist.albums.flatMap((a) => a.tracks);
    return (
      <section aria-label={`Artist ${activeArtist.name}`} className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onSelectArtist(null)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to artists ({artists.length})</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onPlayAlbum(
                attachCollectionToTracks(allArtistTracks, {
                  key: `artist:${activeArtist.key}`,
                  type: 'album',
                  title: activeArtist.name,
                  subtitle: `${activeArtist.albums.length} ${activeArtist.albums.length === 1 ? 'album' : 'albums'}`,
                  coverUrl: activeArtist.coverUrl,
                  trackCount: allArtistTracks.length,
                }),
                0
              )
            }
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 py-2 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors"
          >
            <Play className="h-4 w-4 fill-current translate-x-[1px]" />
            <span>Play all ({allArtistTracks.length})</span>
          </button>
        </div>

        <div className="tvos-glass flex flex-col sm:flex-row items-center sm:items-end gap-5 rounded-3xl p-5 sm:p-6 border border-white/15">
          <img
            src={activeArtist.coverUrl}
            alt={activeArtist.name}
            referrerPolicy="no-referrer"
            className="h-28 w-28 sm:h-32 sm:w-32 shrink-0 rounded-full object-cover border border-white/20 shadow-xl"
          />
          <div className="min-w-0 flex-1 text-center sm:text-left space-y-1">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white truncate">
              {activeArtist.name}
            </h2>
            <p className="font-mono-tabular text-xs sm:text-sm text-[#9CA3AF]">
              {activeArtist.albums.length}{' '}
              {activeArtist.albums.length === 1 ? 'album' : 'albums'} · {activeArtist.trackCount}{' '}
              {activeArtist.trackCount === 1 ? 'track' : 'tracks'}
              {activeArtist.highestQualityTier === 'hi-res'
                ? ' · Hi-Res'
                : activeArtist.highestQualityTier === 'lossless'
                  ? ' · Lossless'
                  : ''}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5">
          {activeArtist.albums.map((album) => (
            <CollectionAlbumCard
              key={album.key}
              album={album}
              isActive={album.tracks.some((t) => t.id === currentTrackId)}
              isOffline={
                album.tracks.length > 0 && album.tracks.every((t) => pinnedIds.has(t.id))
              }
              onSelectAlbum={onSelectAlbum}
              onPlayAlbum={onPlayAlbum}
              onQueueAlbum={onQueueAlbum}
            />
          ))}
        </div>
      </section>
    );
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-5">
      {artists.map((artist) => {
        const letter = getAlphabetBucket(artist.name);
        return (
          <button
            key={artist.key}
            type="button"
            data-letter={letter}
            onClick={() => onSelectArtist(artist.key)}
            className="tvos-glass verlune-browse-card group flex flex-col items-center rounded-2xl sm:rounded-3xl p-4 text-center transition-[transform,border-color,background-color] duration-200 hover:scale-[1.015] hover:border-white/25 active:scale-[0.985]"
          >
            <div className="relative mb-3 aspect-square w-24 sm:w-28 overflow-hidden rounded-full border border-white/15 bg-black/40 shadow-lg">
              <img
                src={artist.coverUrl}
                alt={artist.name}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
            </div>
            <p className="w-full font-display text-sm sm:text-base font-bold text-white truncate">
              {artist.name}
            </p>
            <p className="mt-0.5 font-mono-tabular text-[11px] text-[#9CA3AF] truncate">
              {artist.albums.length} {artist.albums.length === 1 ? 'album' : 'albums'} ·{' '}
              {artist.trackCount} {artist.trackCount === 1 ? 'track' : 'tracks'}
            </p>
            {artist.highestQualityTier !== 'lossy' && (
              <span
                className={`mt-2 rounded-full border px-2 py-0.5 font-mono-tabular text-[10px] font-semibold ${
                  artist.highestQualityTier === 'hi-res'
                    ? 'bg-amber-950/75 text-amber-200 border-amber-400/35'
                    : 'bg-sky-950/75 text-sky-200 border-sky-400/30'
                }`}
              >
                {artist.highestQualityTier === 'hi-res' ? 'Hi-Res' : 'Lossless'}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
});
