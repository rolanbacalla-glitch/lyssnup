import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Disc3 } from 'lucide-react';
import type { RadioStation, Track } from '../types/media';
import { generateStationBrandArtwork } from '../utils/stationArtwork';

type ArtworkFraming = 'square' | 'landscape' | 'portrait';

interface VinylPictureDiscArtworkProps {
  track: Track;
  station: RadioStation | null;
  isPlaying: boolean;
  /** Retained for API compatibility with both decks */
  labelRingDiameterPct?: number;
  /** Optional inset padding inside the outer LP rim (default '0%') */
  outerBevelInset?: string;
}

/**
 * Photorealistic Full-Vinyl Picture-Disc Renderer.
 *
 * Uses two real photographic material maps extracted directly from the reference
 * studio turntable photograph (zero synthetic CSS corduroy stripes):
 *  1. `vinyl-groove-shadow-map.webp` (`mix-blend-multiply`): etches real photographic
 *     razor-sharp LP track-break dividers, fine organic micro-groove valleys, raised
 *     center-label step crease, and recessed inner spindle ring shadow into light and
 *     dark artwork alike while leaving 95%+ of pixels pure white (zero color muddying).
 *  2. `vinyl-specular-map.webp` (`mix-blend-screen`): transfers the authentic diagonal
 *     10:40 <-> 4:40 studio bow-tie specular sheen, sub-pixel brushed-silk concentric
 *     micro-groove catchlights, per-track differential gloss, and crisp center-label /
 *     inner-spindle highlight arcs while clamping off-specular zones cleanly to pure black.
 *
 * Adaptive Non-Square Framing:
 *  - Near-square artwork (0.86..1.16) renders full-bleed `object-cover`.
 *  - Landscape (> 1.16) or portrait (< 0.86) artwork fills the circular disc with a
 *    color-matched blurred vinyl backdrop and softly feathers the sharp centered subject
 *    along its short-axis edges so logos and faces remain intact with zero black bars.
 */
export const VinylPictureDiscArtwork: React.FC<VinylPictureDiscArtworkProps> = memo(
  ({ track, station, isPlaying, outerBevelInset = '0%' }) => {
    const [activeSrc, setActiveSrc] = useState<string | undefined>(track.coverUrl);
    const [framing, setFraming] = useState<ArtworkFraming>('square');
    const imgRef = useRef<HTMLImageElement | null>(null);

    const detectFraming = useCallback((img: HTMLImageElement | null) => {
      if (!img || !img.naturalWidth || !img.naturalHeight) return;
      const ratio = img.naturalWidth / img.naturalHeight;
      if (ratio > 1.16) {
        setFraming('landscape');
      } else if (ratio < 0.86) {
        setFraming('portrait');
      } else {
        setFraming('square');
      }
    }, []);

    useEffect(() => {
      setActiveSrc(track.coverUrl);
      setFraming('square');
    }, [track.coverUrl]);

    useEffect(() => {
      const img = imgRef.current;
      if (img && img.complete && img.naturalWidth > 0) {
        detectFraming(img);
      }
    }, [activeSrc, detectFraming]);

    const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
      detectFraming(e.currentTarget);
    };

    const handleImageError = () => {
      if (!track.isLiveRadio) return;
      const fallback = generateStationBrandArtwork(
        station?.name || track.title,
        station?.countrycode || track.countryCode,
        station?.tags
      );
      if (activeSrc !== fallback) {
        setActiveSrc(fallback);
        setFraming('square');
      }
    };

    const spinState = isPlaying ? 'running' : 'paused';

    const foregroundClass =
      framing === 'landscape'
        ? 'verlune-feather-landscape relative z-10 h-auto max-h-[94%] w-[96%] select-none object-contain'
        : framing === 'portrait'
          ? 'verlune-feather-portrait relative z-10 h-[96%] max-w-[94%] w-auto select-none object-contain'
          : 'relative z-10 h-full w-full select-none object-cover';

    return (
      <div className="relative isolate h-full w-full overflow-hidden rounded-full bg-[#090A0C]">
        {/* Layer 1: Spinning Full-Bleed Artwork Layer (Flush to Inner Silver Platter Rim) */}
        <div
          className="lyssnup-disc-spin relative h-full w-full overflow-hidden rounded-full"
          style={{ animationPlayState: spinState }}
        >
          <div
            className="absolute flex items-center justify-center overflow-hidden rounded-full bg-[#0E0F12]"
            style={{ inset: outerBevelInset }}
          >
            {activeSrc ? (
              <>
                {framing !== 'square' && (
                  <img
                    src={activeSrc}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="pointer-events-none absolute inset-0 h-full w-full scale-[1.3] select-none object-cover blur-[18px] brightness-[0.76] saturate-[1.2]"
                  />
                )}

                <img
                  ref={imgRef}
                  src={activeSrc}
                  alt={`${track.title} vinyl picture disc`}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  onLoad={handleImageLoad}
                  onError={handleImageError}
                  className={foregroundClass}
                />
              </>
            ) : (
              <div
                className="flex h-full w-full items-center justify-center"
                style={{
                  background: `linear-gradient(135deg, ${track.palette?.primary ?? '#3f3f46'}, ${track.palette?.secondary ?? '#18181b'})`,
                }}
              >
                <Disc3 className="h-[28%] w-[28%] text-white/30" />
              </div>
            )}
          </div>
        </div>

        {/* Layer 2: Stationary Real Photographic Etched Groove & Track-Divider Shadow Map */}
        <img
          src="/assets/deck2/vinyl-groove-shadow-map.webp"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="pointer-events-none absolute inset-0 z-20 h-full w-full select-none rounded-full object-contain opacity-[0.86] mix-blend-multiply"
        />

        {/* Layer 3: Stationary Real Photographic Studio Bow-Tie Specular & Micro-Groove Silk Sheen */}
        <img
          src="/assets/deck2/vinyl-specular-map.webp"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="pointer-events-none absolute inset-0 z-30 h-full w-full select-none rounded-full object-contain opacity-[0.84] mix-blend-screen"
        />

        {/* Layer 4: Subtle Crisp Physical Rim Contact Shadow Against Inner Platter Lip */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-30 rounded-full shadow-[inset_0_0_5px_rgba(0,0,0,0.52)] ring-1 ring-inset ring-black/40"
        />
      </div>
    );
  }
);
