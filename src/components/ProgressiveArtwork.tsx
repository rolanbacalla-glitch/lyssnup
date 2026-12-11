import { memo, useEffect, useState } from 'react';

export interface ProgressiveArtworkProps {
  /** Primary high-resolution artwork URL (e.g. /assets/stations/<slug>.png or 1000x1000 iTunes cover) */
  src?: string | null;
  /** Optional low-resolution preview / thumbnail URL for the blur-up effect */
  lowResSrc?: string | null;
  /** Studio-grade deterministic SVG data URI fallback if network resources fail */
  fallbackSvg?: string;
  /** Accessible alt description */
  alt: string;
  /** Container CSS classes */
  className?: string;
  /** Inner image CSS classes */
  imgClassName?: string;
  /** Optional geometry wrapper */
  shape?: 'square' | 'circle' | 'rounded' | 'none';
  /** Optional loading strategy */
  loading?: 'lazy' | 'eager';
  /** Optional callback fired when high-resolution image decodes successfully */
  onLoad?: () => void;
  /** Optional callback fired if image fails */
  onError?: () => void;
}

/**
 * Studio-Grade Progressive Artwork Component
 *
 * Implements smooth progressive blur-up rendering:
 * 1. Displays low-res preview or SVG fallback immediately with subtle gaussian blur.
 * 2. Preloads and decodes high-resolution asset in parallel.
 * 3. Cross-fades to crisp high-res master with zero layout shifts.
 * 4. Gracefully degrades to low-res favicon or studio-grade SVG monogram if unresolvable.
 */
export const ProgressiveArtwork = memo(function ProgressiveArtwork({
  src,
  lowResSrc,
  fallbackSvg,
  alt,
  className = '',
  imgClassName = '',
  shape = 'rounded',
  loading = 'lazy',
  onLoad,
  onError,
}: ProgressiveArtworkProps) {
  const [highResLoaded, setHighResLoaded] = useState(false);
  const [highResError, setHighResError] = useState(false);
  const [lowResError, setLowResError] = useState(false);

  // Reset state whenever primary source changes
  useEffect(() => {
    setHighResLoaded(false);
    setHighResError(false);
    setLowResError(false);
  }, [src, lowResSrc]);

  const primaryTarget = (!highResError && src ? src.trim() : '') || '';
  const previewTarget = (!lowResError && lowResSrc ? lowResSrc.trim() : '') || '';
  const ultimateFallback = fallbackSvg || '';

  const shapeClass =
    shape === 'circle'
      ? 'rounded-full'
      : shape === 'square'
        ? 'rounded-none'
        : shape === 'rounded'
          ? 'rounded-2xl'
          : '';

  return (
    <div
      className={`relative overflow-hidden select-none bg-[#070709] ${shapeClass} ${className}`}
      data-testid="progressive-artwork-container"
    >
      {/* 1. Underlying Low-Res / SVG Blur-up Placeholder */}
      {(!highResLoaded || highResError) && (previewTarget || ultimateFallback) && (
        <img
          src={previewTarget || ultimateFallback}
          alt=""
          aria-hidden="true"
          loading={loading}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setLowResError(true)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${
            previewTarget && !highResLoaded ? 'scale-105 blur-md' : ''
          } ${highResLoaded ? 'opacity-0 pointer-events-none' : 'opacity-100'} ${imgClassName}`}
        />
      )}

      {/* 2. Crisp High-Resolution Primary Image */}
      {primaryTarget && !highResError && (
        <img
          key={primaryTarget}
          src={primaryTarget}
          alt={alt}
          loading={loading}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => {
            setHighResLoaded(true);
            onLoad?.();
          }}
          onError={() => {
            setHighResError(true);
            onError?.();
          }}
          className={`h-full w-full object-cover transition-opacity duration-300 ${
            highResLoaded ? 'opacity-100' : 'opacity-0'
          } ${imgClassName}`}
        />
      )}

      {/* 3. Final Fallback if Both Primary and Preview Failed */}
      {highResError && (!previewTarget || lowResError) && ultimateFallback && (
        <img
          src={ultimateFallback}
          alt={alt}
          loading="eager"
          decoding="async"
          className={`h-full w-full object-cover ${imgClassName}`}
        />
      )}
    </div>
  );
});
