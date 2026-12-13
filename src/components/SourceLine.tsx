import { memo, useMemo } from 'react';
import {
  formatSourceAttributionLine,
  getSourceAttribution,
  type SourceAttributionInput,
} from '../utils/sourceAttribution';

export interface SourceLineProps {
  track: SourceAttributionInput;
  isPlaying?: boolean;
  spotifyProduct?: string | null;
  isSpotifyFreeAccount?: boolean;
  /** 'default' for full Now Playing views, 'compact' for mini player / BottomControlDock */
  variant?: 'default' | 'compact';
  /** Include secondary detail (e.g. podcast show or audiobook provider) when not already in sourceLabel */
  showDetail?: boolean;
  className?: string;
}

export const SourceLine = memo(function SourceLine({
  track,
  isPlaying = false,
  spotifyProduct,
  isSpotifyFreeAccount,
  variant = 'default',
  showDetail = false,
  className = '',
}: SourceLineProps) {
  const attribution = useMemo(
    () =>
      getSourceAttribution(track, {
        spotifyProduct,
        isSpotifyFreeAccount,
      }),
    [track, spotifyProduct, isSpotifyFreeAccount]
  );

  if (track.id === 'verlune-idle-empty' || track.id === 'verlune-idle') {
    return null;
  }

  const includeDetail =
    showDetail &&
    Boolean(attribution.detail) &&
    !attribution.sourceLabel
      .toLowerCase()
      .includes((attribution.detail ?? '').toLowerCase());

  const accessibleLine = formatSourceAttributionLine(attribution, {
    includeDetail,
  });

  const textSizeClass =
    variant === 'compact'
      ? 'text-[11px] leading-tight'
      : 'text-xs leading-snug';

  return (
    <p
      data-testid="source-line"
      aria-label={`Source: ${accessibleLine}`}
      title={accessibleLine}
      className={`inline-flex max-w-full min-w-0 items-center gap-1.5 truncate ${textSizeClass} text-[#9CA3AF] ${className}`.trim()}
    >
      {attribution.isLive && (
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 shrink-0 rounded-full motion-reduce:animate-none transition-colors ${
            isPlaying ? 'bg-rose-500' : 'bg-white/40'
          }`}
        />
      )}

      {attribution.isLive ? (
        <span className="truncate">
          <span className={isPlaying ? 'font-semibold text-white/90' : 'font-medium text-white/75'}>
            Live
          </span>
          {attribution.sourceLabel &&
            attribution.sourceLabel.toLowerCase() !== 'live radio' && (
              <>
                <span aria-hidden="true" className="mx-1.5 text-white/30">
                  ·
                </span>
                <span className="text-white/85">{attribution.sourceLabel}</span>
              </>
            )}
          {attribution.qualityLabel && (
            <>
              <span aria-hidden="true" className="mx-1.5 text-white/30">
                ·
              </span>
              <span className="font-mono-tabular text-[#9CA3AF]">
                {attribution.qualityLabel}
              </span>
            </>
          )}
        </span>
      ) : attribution.limitation ? (
        <span className="truncate">
          <span className="font-medium text-white/85">{attribution.sourceLabel}</span>
          <span aria-hidden="true" className="mx-1.5 text-white/30">
            ·
          </span>
          <span className="text-amber-300/95">{attribution.limitation}</span>
        </span>
      ) : (
        <span className="truncate">
          <span className="font-medium text-white/85">{attribution.sourceLabel}</span>
          {includeDetail && attribution.detail && (
            <>
              <span aria-hidden="true" className="mx-1.5 text-white/30">
                ·
              </span>
              <span className="text-white/75">{attribution.detail}</span>
            </>
          )}
          {attribution.qualityLabel && (
            <>
              <span aria-hidden="true" className="mx-1.5 text-white/30">
                ·
              </span>
              <span className="font-mono-tabular text-[#9CA3AF]">
                {attribution.qualityLabel}
              </span>
            </>
          )}
        </span>
      )}
    </p>
  );
});
