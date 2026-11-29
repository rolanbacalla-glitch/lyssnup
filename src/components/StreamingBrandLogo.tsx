import React from 'react';

export type StreamingBrandId =
  | 'spotify'
  | 'apple-music'
  | 'deezer'
  | 'amazon-music'
  | 'youtube-music'
  | 'airplay'
  | 'tidal'
  | 'soundcloud'
  | 'qobuz';

export interface StreamingBrandMeta {
  id: StreamingBrandId;
  name: string;
  accentColor: string;
  bgStyle: string;
  subtitle: string;
}

export const STREAMING_BRAND_CATALOG: StreamingBrandMeta[] = [
  {
    id: 'spotify',
    name: 'Spotify',
    accentColor: '#1DB954',
    bgStyle: 'rgba(29, 185, 84, 0.16)',
    subtitle: 'Spotify Connect & Web Playback',
  },
  {
    id: 'apple-music',
    name: 'Apple Music',
    accentColor: '#FA243C',
    bgStyle: 'rgba(250, 36, 60, 0.16)',
    subtitle: 'MusicKit JS & Lossless ALAC',
  },
  {
    id: 'airplay',
    name: 'AirPlay',
    accentColor: '#38BDF8',
    bgStyle: 'rgba(56, 189, 248, 0.16)',
    subtitle: 'Apple AirPlay 2 Spatial Casting',
  },
  {
    id: 'deezer',
    name: 'Deezer',
    accentColor: '#A238FF',
    bgStyle: 'rgba(162, 56, 255, 0.16)',
    subtitle: 'Deezer HiFi FLAC Connect',
  },
  {
    id: 'amazon-music',
    name: 'Amazon Music',
    accentColor: '#00A8E1',
    bgStyle: 'rgba(0, 168, 225, 0.16)',
    subtitle: 'Amazon Music Ultra HD',
  },
  {
    id: 'youtube-music',
    name: 'YouTube Music',
    accentColor: '#FF0033',
    bgStyle: 'rgba(255, 0, 51, 0.16)',
    subtitle: 'YouTube Music & Audio Cast',
  },
  {
    id: 'tidal',
    name: 'TIDAL',
    accentColor: '#F3F4F6',
    bgStyle: 'rgba(255, 255, 255, 0.12)',
    subtitle: 'TIDAL Connect & HiRes FLAC',
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    accentColor: '#FF5500',
    bgStyle: 'rgba(255, 85, 0, 0.16)',
    subtitle: 'SoundCloud Go+ Discovery',
  },
];

interface StreamingBrandLogoProps {
  brand: StreamingBrandId;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function StreamingBrandLogo({
  brand,
  size = 'md',
  className = '',
}: StreamingBrandLogoProps): React.ReactElement {
  const iconDims =
    size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-6 w-6' : 'h-5 w-5';

  switch (brand) {
    case 'spotify':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={`${iconDims} text-[#1DB954] ${className}`}
        >
          <path d="M12 1.5C6.201 1.5 1.5 6.201 1.5 12S6.201 22.5 12 22.5 22.5 17.799 22.5 12 17.799 1.5 12 1.5zm4.815 15.161a.654.654 0 0 1-.899.217c-2.463-1.505-5.564-1.845-9.216-1.01a.655.655 0 0 1-.292-1.277c3.997-.913 7.425-.52 10.19 1.17.309.189.406.592.217.9zm1.285-2.859a.819.819 0 0 1-1.125.27c-2.819-1.733-7.116-2.235-10.45-1.223a.82.82 0 1 1-.476-1.568c3.809-1.156 8.545-.596 11.781 1.394a.82.82 0 0 1 .27 1.127zm.111-2.978C14.832 8.818 9.257 8.634 6.03 9.613a.983.983 0 1 1-.571-1.881c3.704-1.124 9.862-.908 13.757 1.404a.983.983 0 0 1-1.005 1.688z" />
        </svg>
      );

    case 'apple-music':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={`${iconDims} text-[#FA243C] ${className}`}
        >
          <path d="M19.5 3.25a.75.75 0 0 0-.69-.18l-9.5 2.38a.75.75 0 0 0-.56.73v9.78a3.25 3.25 0 1 0 1.5 2.74V10.1l8-2v6.13a3.25 3.25 0 1 0 1.5 2.74V3.9a.75.75 0 0 0-.25-.65z" />
        </svg>
      );

    case 'airplay':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`${iconDims} text-[#38BDF8] ${className}`}
        >
          <path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1" />
          <polygon
            points="12 15 17 21 7 21 12 15"
            fill="currentColor"
            stroke="currentColor"
          />
        </svg>
      );

    case 'deezer':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={`${iconDims} text-[#A238FF] ${className}`}
        >
          {/* Iconic Deezer Equalizer / Heart Waveform Bars */}
          <rect x="1.5" y="16.5" width="3.6" height="3.2" rx="0.6" />
          <rect x="6.3" y="16.5" width="3.6" height="3.2" rx="0.6" />
          <rect x="11.1" y="16.5" width="3.6" height="3.2" rx="0.6" />
          <rect x="15.9" y="16.5" width="3.6" height="3.2" rx="0.6" />
          <rect x="18.9" y="16.5" width="3.6" height="3.2" rx="0.6" />
          <rect x="6.3" y="12.2" width="3.6" height="3.2" rx="0.6" />
          <rect x="11.1" y="12.2" width="3.6" height="3.2" rx="0.6" />
          <rect x="15.9" y="12.2" width="3.6" height="3.2" rx="0.6" />
          <rect x="18.9" y="12.2" width="3.6" height="3.2" rx="0.6" />
          <rect x="11.1" y="7.9" width="3.6" height="3.2" rx="0.6" />
          <rect x="18.9" y="7.9" width="3.6" height="3.2" rx="0.6" />
          <rect x="18.9" y="3.6" width="3.6" height="3.2" rx="0.6" />
        </svg>
      );

    case 'amazon-music':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`${iconDims} text-[#00A8E1] ${className}`}
        >
          {/* Amazon Music note + signature smile arrow */}
          <path
            d="M14.5 3.5v8.25a2.75 2.75 0 1 1-1.6-2.49V5.4l4.6-1.15v2.1l-3 .75z"
            fill="currentColor"
          />
          <path
            d="M3.2 16.4c4.5 3.1 11.4 3.4 16.5.6"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M17.8 14.8c1.5-.1 2.7.5 2.9 1.9.2 1.2-.5 2.6-1.4 3.4"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'youtube-music':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`${iconDims} text-[#FF0033] ${className}`}
        >
          <circle cx="12" cy="12" r="10" fill="currentColor" />
          <circle
            cx="12"
            cy="12"
            r="6.1"
            stroke="#070709"
            strokeWidth="1.5"
            fill="none"
          />
          <polygon points="10.3,9.1 15.4,12 10.3,14.9" fill="#FFFFFF" />
        </svg>
      );

    case 'tidal':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={`${iconDims} text-white ${className}`}
        >
          <polygon points="12,5 15.2,8.2 12,11.4 8.8,8.2" />
          <polygon points="5.6,8.2 8.8,11.4 5.6,14.6 2.4,11.4" />
          <polygon points="18.4,8.2 21.6,11.4 18.4,14.6 15.2,11.4" />
          <polygon points="12,11.4 15.2,14.6 12,17.8 8.8,14.6" />
        </svg>
      );

    case 'soundcloud':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={`${iconDims} text-[#FF5500] ${className}`}
        >
          <path d="M11.5 7.2c.8-.5 1.8-.7 2.8-.7 2.7 0 4.9 2.1 5.1 4.7.3-.1.6-.1.9-.1 1.8 0 3.2 1.4 3.2 3.2S22.1 17.5 20.3 17.5h-8.8V7.2z" />
          <rect x="8.6" y="8.6" width="1.5" height="8.9" rx="0.75" />
          <rect x="6.1" y="10.2" width="1.5" height="7.3" rx="0.75" />
          <rect x="3.6" y="11.4" width="1.5" height="6.1" rx="0.75" />
          <rect x="1.2" y="12.8" width="1.4" height="4.7" rx="0.7" />
        </svg>
      );

    case 'qobuz':
    default:
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
          className={`${iconDims} text-[#60A5FA] ${className}`}
        >
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="3" />
          <path d="M15.5 15.5L20 20" strokeLinecap="round" />
        </svg>
      );
  }
}

interface DecorativeStreamingBrandsStripProps {
  compact?: boolean;
}

export function DecorativeStreamingBrandsStrip({
  compact = false,
}: DecorativeStreamingBrandsStripProps): React.ReactElement {
  return (
    <div
      aria-label="Supported and upcoming streaming services"
      className="flex flex-wrap items-center gap-2"
    >
      {STREAMING_BRAND_CATALOG.map((service) => (
        <div
          key={service.id}
          title={`${service.name} · ${service.subtitle}`}
          className={`group inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] hover:border-white/20 transition-all cursor-default select-none ${
            compact ? 'px-2.5 py-1' : 'px-3 py-1.5'
          }`}
        >
          <StreamingBrandLogo brand={service.id} size="sm" />
          <span
            className={`font-medium text-white/80 group-hover:text-white transition-colors whitespace-nowrap ${
              compact ? 'text-[11px]' : 'text-xs'
            }`}
          >
            {service.name}
          </span>
        </div>
      ))}
    </div>
  );
}
