import { memo, useMemo } from 'react';
import { Heart, Music2, Play } from 'lucide-react';
import { ProgressiveArtwork } from '../ProgressiveArtwork';
import { stationToTrack } from '../../services/radioBrowserService';
import { resolveStationProgressiveArtwork } from '../../utils/stationArtwork';
import type { RadioStation, StreamingQualityTier, Track } from '../../types/media';
import {
  formatStationBitrateCodec,
  getStationNowPlayingText,
  getStationPrimaryGenre,
} from './radioShelves';

export interface RadioStationTileProps {
  station: RadioStation;
  isPlayingNow: boolean;
  isFavourite: boolean;
  preferredStreamingQuality: StreamingQualityTier;
  currentTrack?: Track | null;
  onPlayStation: (track: Track) => void;
  onToggleFavourite: (station: RadioStation) => void;
  layout?: 'shelf' | 'grid';
}

export const RadioStationTile = memo(function RadioStationTile({
  station,
  isPlayingNow,
  isFavourite,
  preferredStreamingQuality,
  currentTrack,
  onPlayStation,
  onToggleFavourite,
  layout = 'shelf',
}: RadioStationTileProps) {
  const track = useMemo(
    () => stationToTrack(station, preferredStreamingQuality),
    [station, preferredStreamingQuality]
  );

  const artwork = useMemo(
    () =>
      resolveStationProgressiveArtwork({
        name: station.name,
        stationuuid: station.stationuuid,
        favicon: station.favicon,
        homepage: station.homepage,
        countrycode: station.countrycode,
        tags: station.tags,
      }),
    [
      station.name,
      station.stationuuid,
      station.favicon,
      station.homepage,
      station.countrycode,
      station.tags,
    ]
  );

  const primaryGenre = useMemo(() => getStationPrimaryGenre(station), [station]);
  const bitrateCodec = useMemo(() => formatStationBitrateCodec(station), [station]);
  const nowPlayingText = useMemo(
    () => getStationNowPlayingText(station, currentTrack),
    [station, currentTrack]
  );

  const containerWidthClass =
    layout === 'shelf'
      ? 'w-[176px] sm:w-[204px] shrink-0 snap-start'
      : 'w-full';

  return (
    <div
      className={`tvos-glass verlune-browse-card group relative flex flex-col overflow-hidden rounded-2xl border transition-[transform,border-color,background-color] duration-200 motion-reduce:transition-none hover:-translate-y-0.5 active:scale-[0.985] ${containerWidthClass} ${
        isPlayingNow
          ? 'border-rose-400/60 bg-white/[0.11] z-10'
          : 'border-white/12 hover:border-white/25'
      }`}
      style={{
        boxShadow: isPlayingNow
          ? '0 20px 44px -14px rgba(225, 29, 72, 0.5)'
          : undefined,
      }}
    >
      {/* One-tap play surface covering logo + metadata */}
      <button
        type="button"
        onClick={() => onPlayStation(track)}
        aria-label={`Play ${station.name}`}
        className="flex flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80"
      >
        {/* High-res station logo */}
        <div className="relative aspect-square w-full overflow-hidden bg-black/40">
          <ProgressiveArtwork
            src={artwork.highResUrl}
            lowResSrc={artwork.lowResUrl}
            fallbackSvg={artwork.fallbackSvg}
            alt={station.name}
            shape="none"
            className="h-full w-full"
            imgClassName={`transition-transform duration-300 motion-reduce:transition-none ${
              isPlayingNow ? 'scale-105' : 'group-hover:scale-105'
            }`}
          />

          {/* Subtle gradient scrim for top badges & bottom play indicator */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/35"
          />

          {/* Live / On Air indicator */}
          <span
            className={`absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono-tabular text-[10px] font-bold uppercase tracking-wider backdrop-blur-md ${
              isPlayingNow
                ? 'bg-rose-600/90 text-white'
                : 'bg-black/60 text-white/95 border border-white/15'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isPlayingNow
                  ? 'bg-white animate-pulse motion-reduce:animate-none'
                  : 'bg-rose-500'
              }`}
            />
            <span>{isPlayingNow ? 'On Air' : 'Live'}</span>
          </span>

          {/* Play badge on hover / active */}
          <span
            aria-hidden="true"
            className={`absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full shadow-lg transition-opacity duration-200 motion-reduce:transition-none ${
              isPlayingNow
                ? 'bg-rose-500 text-white opacity-100'
                : 'bg-white text-[#070709] opacity-90 sm:opacity-0 sm:group-hover:opacity-100'
            }`}
          >
            <Play className="h-4 w-4 fill-current translate-x-[1px]" />
          </span>
        </div>

        {/* Station metadata */}
        <div className="flex flex-1 flex-col justify-between gap-2 p-3 sm:p-3.5">
          <div className="space-y-1 min-w-0">
            <p className="font-display text-sm sm:text-[15px] font-semibold leading-snug text-white truncate">
              {station.name}
            </p>
            <p className="text-xs text-[#D1D5DB] truncate">
              {primaryGenre}
              {station.countrycode && station.countrycode !== 'ALL'
                ? ` · ${station.countrycode}`
                : ''}
            </p>
            {nowPlayingText && (
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-rose-200 truncate">
                <Music2 className="h-3 w-3 shrink-0 text-rose-300" />
                <span className="truncate">{nowPlayingText}</span>
              </p>
            )}
          </div>

          <p className="font-mono-tabular text-[11px] font-medium text-[#9CA3AF] truncate">
            {bitrateCodec}
          </p>
        </div>
      </button>

      {/* Sibling Favourite toggle button (>= 44x44pt tap target) */}
      <button
        type="button"
        onClick={() => onToggleFavourite(station)}
        aria-label={
          isFavourite
            ? `Remove ${station.name} from favourites`
            : `Save ${station.name} to favourites`
        }
        aria-pressed={isFavourite}
        className={`absolute right-1.5 top-1.5 z-10 flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-md transition-transform duration-150 motion-reduce:transition-none active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
          isFavourite
            ? 'bg-black/65 text-rose-400'
            : 'bg-black/45 text-white/80 hover:bg-black/65 hover:text-white'
        }`}
      >
        <Heart
          className={`h-[18px] w-[18px] ${
            isFavourite ? 'fill-rose-400 text-rose-400' : ''
          }`}
        />
      </button>
    </div>
  );
});
