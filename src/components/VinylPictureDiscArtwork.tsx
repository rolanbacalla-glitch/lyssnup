import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Disc3 } from 'lucide-react';
import type { RadioStation, Track } from '../types/media';
import { generateStationBrandArtwork } from '../utils/stationArtwork';

type ArtworkFraming = 'square' | 'landscape' | 'portrait';

interface VinylPictureDiscArtworkProps {
  track: Track;
  station: RadioStation | null;
  isPlaying: boolean;
  /** Diameter percentage of the pressed center label indentation ring (default 33.6% IEC 12" LP proportion) */
  labelRingDiameterPct?: number;
  /** Optional inset padding inside the outer black LP bevel rim (default '1.15%') */
  outerBevelInset?: string;
}

/**
 * Full-Vinyl Picture-Disc Artwork Renderer with Visible Pressed Micro-Grooves
 * and Adaptive Non-Square Framing.
 *
 * - Near-square covers (aspect 0.86..1.16) fill the entire 12" vinyl disc edge-to-edge (`object-cover`).
 * - Wide landscape (> 1.16, e.g. 16:9) or tall portrait (< 0.86) artwork uses a two-layer
 *   circular-canvas technique: a color-matched, GPU-blurred full-bleed vinyl fill eliminates
 *   black bars, while the sharp centered artwork softly feathers along its short-axis borders
 *   so logos, faces, and titles remain intact without harsh rectangular edges.
 * - Multi-pass groove rendering (multiply dark valleys + screen specular ridges + track-break bands
 *   + stationary photographic studio bow-tie specular sheen) ensures vinyl grooves read crisply
 *   over pitch-black, vibrant, and pure-white album artwork alike.
 */
export const VinylPictureDiscArtwork: React.FC<VinylPictureDiscArtworkProps> = memo(
  ({
    track,
    station,
    isPlaying,
    labelRingDiameterPct = 33.6,
    outerBevelInset = '1.15%',
  }) => {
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
      <div className="relative isolate h-full w-full overflow-hidden rounded-full bg-[#090A0C] shadow-[0_8px_24px_rgba(0,0,0,0.88)]">
        {/* Spinning Full-Disc Pressed Artwork + Micro-Grooves Assembly */}
        <div
          className="lyssnup-disc-spin relative h-full w-full overflow-hidden rounded-full"
          style={{ animationPlayState: spinState }}
        >
          {/* Base Full-Bleed Artwork Layer (Inset Slightly Inside Thin Black Outer LP Bevel Rim) */}
          <div
            className="absolute flex items-center justify-center overflow-hidden rounded-full bg-[#0E0F12]"
            style={{ inset: outerBevelInset }}
          >
            {activeSrc ? (
              <>
                {/* Layer A: Full-Bleed Color-Matched Blurred Vinyl Backdrop for Non-Square Artwork */}
                {framing !== 'square' && (
                  <img
                    src={activeSrc}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="pointer-events-none absolute inset-0 h-full w-full scale-[1.3] select-none object-cover blur-[18px] brightness-[0.74] saturate-[1.2]"
                  />
                )}

                {/* Layer B: Single Stable Foreground Image (Full-Bleed for Square, Feathered for Non-Square) */}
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

          {/* Pass 1: Spinning Pressed Dark Groove Valleys (Clearly Visible Even on White Artwork) */}
          <div
            aria-hidden="true"
            className="verlune-vinyl-groove-dark pointer-events-none absolute inset-0 z-20 rounded-full opacity-[0.88]"
          />

          {/* Pass 2: Spinning Pressed Specular Groove Ridges (Clearly Visible Even on Black Artwork) */}
          <div
            aria-hidden="true"
            className="verlune-vinyl-groove-light pointer-events-none absolute inset-0 z-20 rounded-full opacity-[0.82]"
          />

          {/* Pass 3: Spinning Concentric LP Track-Break Silence Bands & Run-Out Dead-Wax Rings */}
          <div
            aria-hidden="true"
            className="verlune-vinyl-track-bands pointer-events-none absolute inset-0 z-20 rounded-full opacity-[0.86]"
          />

          {/* Subtle Transparent Embossed Center-Label Indentation Rings (Keeps Full Artwork Unobstructed) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 z-20 aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/18 shadow-[inset_0_0_10px_rgba(0,0,0,0.38),0_0_8px_rgba(0,0,0,0.34)]"
            style={{ width: `${labelRingDiameterPct}%` }}
          >
            <div className="absolute inset-[11%] rounded-full border border-white/[0.11]" />
            <div className="absolute inset-[36%] rounded-full border border-black/25" />
          </div>
        </div>

        {/* Pass 4: Stationary Real Photographic LP Groove Sheen (Anchored to Overhead Studio Light) */}
        <img
          src="/assets/deck2/vinyl-disc.webp"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="pointer-events-none absolute inset-0 z-30 h-full w-full select-none rounded-full object-contain opacity-[0.5] mix-blend-screen"
        />

        {/* Pass 5: Stationary Anisotropic Bow-Tie Light & Opposing Shadow Wedges */}
        <div
          aria-hidden="true"
          className="verlune-vinyl-anisotropic-light pointer-events-none absolute inset-0 z-30 rounded-full opacity-[0.78]"
        />
        <div
          aria-hidden="true"
          className="verlune-vinyl-anisotropic-shade pointer-events-none absolute inset-0 z-30 rounded-full opacity-[0.65]"
        />

        {/* Physical Outer Lead-In Bevel Shadow & Crisp Vinyl Edge Rim */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-30 rounded-full shadow-[inset_0_0_16px_rgba(0,0,0,0.62)] ring-1 ring-inset ring-white/[0.14]"
        />
      </div>
    );
  }
);
