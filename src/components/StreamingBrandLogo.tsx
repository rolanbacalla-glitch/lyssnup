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
  | 'mixcloud'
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
    id: 'tidal',
    name: 'TIDAL',
    accentColor: '#F3F4F6',
    bgStyle: 'rgba(255, 255, 255, 0.12)',
    subtitle: 'TIDAL Connect & HiRes FLAC',
  },
  {
    id: 'apple-music',
    name: 'Apple Music',
    accentColor: '#FA233B',
    bgStyle: 'rgba(250, 35, 59, 0.16)',
    subtitle: 'MusicKit JS & Lossless ALAC',
  },
  {
    id: 'qobuz',
    name: 'Qobuz',
    accentColor: '#E5E7EB',
    bgStyle: 'rgba(255, 255, 255, 0.12)',
    subtitle: 'Qobuz Hi-Res Studio FLAC',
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
    accentColor: '#25D1DA',
    bgStyle: 'rgba(37, 209, 218, 0.16)',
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
    id: 'soundcloud',
    name: 'SoundCloud',
    accentColor: '#FF5500',
    bgStyle: 'rgba(255, 85, 0, 0.16)',
    subtitle: 'SoundCloud Widget & URL Streaming',
  },
  {
    id: 'mixcloud',
    name: 'Mixcloud',
    accentColor: '#5000FF',
    bgStyle: 'rgba(80, 0, 255, 0.18)',
    subtitle: 'DJ Mixes & Radio Archives',
  },
  {
    id: 'airplay',
    name: 'AirPlay',
    accentColor: '#38BDF8',
    bgStyle: 'rgba(56, 189, 248, 0.16)',
    subtitle: 'Apple AirPlay 2 Spatial Casting',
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
          <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.72 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
        </svg>
      );

    case 'apple-music':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={`${iconDims} text-[#FA233B] ${className}`}
        >
          {/* Official Apple Music rounded squircle & double-beamed note mark */}
          <path d="M23.997 6.124c0-.738-.065-1.47-.24-2.19-.317-1.31-1.062-2.31-2.18-3.043C21.003.517 20.373.285 19.7.164c-.517-.093-1.038-.135-1.564-.15-.04-.003-.083-.01-.124-.013H5.988c-.152.01-.303.017-.455.026C4.786.07 4.043.15 3.34.428 2.004.958 1.04 1.88.475 3.208c-.192.448-.292.925-.363 1.408-.056.392-.088.785-.1 1.18 0 .032-.007.062-.01.093v12.223c.01.14.017.283.027.424.05.815.154 1.624.497 2.373.65 1.42 1.738 2.353 3.234 2.802.42.127.856.187 1.293.228.555.053 1.11.06 1.667.06h11.03c.525 0 1.048-.034 1.57-.1.823-.106 1.597-.35 2.296-.81.84-.553 1.472-1.287 1.88-2.208.186-.42.293-.87.37-1.324.113-.675.138-1.358.137-2.04-.002-3.8 0-7.595-.003-11.393zm-6.423 3.99v5.712c0 .417-.058.827-.244 1.206-.29.59-.76.962-1.388 1.14-.35.1-.706.157-1.07.173-.95.045-1.773-.6-1.943-1.536-.142-.773.227-1.624 1.038-2.022.323-.16.67-.25 1.018-.324.378-.082.758-.153 1.134-.24.274-.063.457-.23.51-.516.014-.063.02-.13.02-.193 0-1.815 0-3.63-.002-5.443 0-.062-.01-.125-.026-.185-.04-.15-.15-.243-.304-.234-.16.01-.318.035-.475.066-.76.15-1.52.303-2.28.456l-2.326.47-1.374.278c-.016.003-.032.01-.048.013-.277.077-.377.203-.39.49-.002.042 0 .086 0 .13-.002 2.602 0 5.204-.003 7.805 0 .42-.047.836-.215 1.227-.278.64-.77 1.04-1.434 1.233-.35.1-.71.16-1.075.172-.96.036-1.755-.6-1.92-1.544-.14-.812.23-1.685 1.154-2.075.357-.15.73-.232 1.108-.31.287-.06.575-.116.86-.177.383-.083.583-.323.6-.714v-.15c0-2.96 0-5.922.002-8.882 0-.123.013-.25.042-.37.07-.285.273-.448.546-.518.255-.066.515-.112.774-.165.733-.15 1.466-.296 2.2-.444l2.27-.46c.67-.134 1.34-.27 2.01-.403.22-.043.443-.088.664-.106.31-.025.523.17.554.482.008.073.012.148.012.223.002 1.91.002 3.822 0 5.732z" />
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
          {/* Official Deezer Purple Beating Heart mark */}
          <path d="M.693 10.024c.381 0 .693-1.256.693-2.807 0-1.55-.312-2.807-.693-2.807C.312 4.41 0 5.666 0 7.217s.312 2.808.693 2.808ZM21.038 1.56c-.364 0-.684.805-.91 2.096C19.765 1.446 19.184 0 18.526 0c-.78 0-1.464 2.036-1.784 5-.312-2.158-.788-3.536-1.325-3.536-.745 0-1.386 2.704-1.62 6.472-.442-1.932-1.083-3.145-1.793-3.145s-1.35 1.213-1.793 3.145c-.242-3.76-.874-6.463-1.628-6.463-.537 0-1.013 1.378-1.325 3.535C6.938 2.036 6.262 0 5.474 0c-.658 0-1.247 1.447-1.602 3.665-.217-1.291-.546-2.105-.91-2.105-.675 0-1.221 2.807-1.221 6.272 0 3.466.546 6.273 1.221 6.273.277 0 .537-.476.736-1.273.32 2.928.996 4.938 1.776 4.938.606 0 1.143-1.204 1.507-3.11.251 3.622.875 6.195 1.602 6.195.46 0 .875-1.023 1.187-2.677C10.142 21.6 11 24 12.004 24c1.005 0 1.863-2.4 2.235-5.822.312 1.654.727 2.677 1.186 2.677.728 0 1.352-2.573 1.603-6.195.364 1.906.9 3.11 1.507 3.11.78 0 1.455-2.01 1.775-4.938.208.797.46 1.273.737 1.273.675 0 1.22-2.807 1.22-6.273-.008-3.457-.553-6.272-1.23-6.272ZM23.307 10.024c.381 0 .693-1.256.693-2.807 0-1.55-.312-2.807-.693-2.807-.381 0-.693 1.256-.693 2.807s.312 2.808.693 2.808Z" />
        </svg>
      );

    case 'amazon-music':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`${iconDims} text-[#25D1DA] ${className}`}
        >
          {/* Official Amazon Music cyan (#25D1DA) geometric 'music' + tapered smile arrow */}
          <path
            d="M2.1 10.6V6.9M2.1 8.1c0-1.4 2.6-1.4 2.6 0v2.5m0-2.5c0-1.4 2.6-1.4 2.6 0v2.5M9.4 6.9v2.5c0 1.4 2.7 1.4 2.7 0V6.9v3.7M16.1 7.4c-.4-.7-2.1-.7-2.1.2 0 .9 2.2.9 2.2 2.1 0 1.1-1.9 1.1-2.4.4M18.1 7.1v3.5M22.3 7.4c-.7-.8-2.2-.5-2.2 1.35s1.5 2.15 2.2 1.35"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="18.1" cy="5.05" r="0.72" fill="currentColor" />
          <path
            d="M2.3 14.35c4.1 3.3 11 4 16.95 1 .4-.2.7.25.3.6-5.85 3.9-13.35 3.25-17.7-.95-.3-.3.1-.9.45-.65Z"
            fill="currentColor"
          />
          <path
            d="M17.75 14.15c1.7-.2 3.6-.45 4.35.1.35.25-.15 2.3-1.25 3.9-.25.35-.75.15-.6-.3.45-1.3.7-2.5.5-2.75-.25-.3-1.6-.25-2.9-.25-.45 0-.55-.65-.1-.7Z"
            fill="currentColor"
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
          {/* Official YouTube Music red disc with white inner ring & play triangle */}
          <circle cx="12" cy="12" r="11" fill="currentColor" />
          <circle
            cx="12"
            cy="12"
            r="6.75"
            stroke="#FFFFFF"
            strokeWidth="1.35"
            fill="none"
          />
          <polygon points="9.9,8.7 15.65,12 9.9,15.3" fill="#FFFFFF" />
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
          {/* Official TIDAL 4-diamond mark */}
          <path d="M12.012 3.992L8.008 7.996 4.004 3.992 0 7.996 4.004 12l4.004-4.004L12.012 12l-4.004 4.004 4.004 4.004 4.004-4.004L12.012 12l4.004-4.004-4.004-4.004zM16.042 7.996l3.979-3.979L24 7.996l-3.979 3.979z" />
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
          {/* Official SoundCloud waveform + cloud mark */}
          <path d="M1.175 12.225c-.051 0-.094.046-.101.1l-.233 2.154.233 2.105c.007.058.05.098.101.098.05 0 .09-.04.099-.098l.255-2.105-.27-2.154c0-.057-.045-.1-.09-.1m-.899.828c-.06 0-.091.037-.104.094L0 14.479l.165 1.308c0 .055.045.094.09.094s.089-.045.104-.104l.21-1.319-.21-1.334c0-.061-.044-.09-.09-.09m1.83-1.229c-.061 0-.12.045-.12.104l-.21 2.563.225 2.458c0 .06.045.12.119.12.061 0 .105-.061.121-.12l.254-2.474-.254-2.548c-.016-.06-.061-.12-.121-.12m.945-.089c-.075 0-.135.06-.15.135l-.193 2.64.21 2.544c.016.077.075.138.149.138.075 0 .135-.061.15-.15l.24-2.532-.24-2.623c0-.075-.06-.135-.135-.135l-.031-.017zm1.155.36c-.005-.09-.075-.149-.159-.149-.09 0-.158.06-.164.149l-.217 2.43.2 2.563c0 .09.075.157.159.157.074 0 .148-.068.148-.158l.227-2.563-.227-2.444.033.015zm.809-1.709c-.101 0-.18.09-.18.181l-.21 3.957.187 2.563c0 .09.08.164.18.164.094 0 .174-.09.18-.18l.209-2.563-.209-3.972c-.008-.104-.088-.18-.18-.18m.959-.914c-.105 0-.195.09-.203.194l-.18 4.872.165 2.548c0 .12.09.209.195.209.104 0 .194-.089.21-.209l.193-2.548-.192-4.856c-.016-.12-.105-.21-.21-.21m.989-.449c-.121 0-.211.089-.225.209l-.165 5.275.165 2.52c.014.119.104.225.225.225.119 0 .225-.105.225-.225l.195-2.52-.196-5.275c0-.12-.105-.225-.225-.225m1.245.045c0-.135-.105-.24-.24-.24-.119 0-.24.105-.24.24l-.149 5.441.149 2.503c.016.135.121.24.256.24s.24-.105.24-.24l.164-2.503-.164-5.456-.016.015zm.749-.134c-.135 0-.255.119-.255.254l-.15 5.322.15 2.473c0 .15.12.255.255.255s.255-.12.255-.27l.15-2.474-.165-5.307c0-.148-.12-.27-.271-.27m1.005.166c-.164 0-.284.135-.284.285l-.103 5.143.135 2.474c0 .149.119.277.284.277.149 0 .271-.12.284-.285l.121-2.443-.135-5.112c-.012-.164-.135-.285-.285-.285m1.184-.945c-.045-.029-.105-.044-.165-.044s-.119.015-.165.044c-.09.054-.149.15-.149.255v.061l-.104 6.048.115 2.449v.008c.008.06.03.135.074.18.058.061.142.104.234.104.08 0 .149-.043.209-.104.045-.045.068-.12.075-.18v-.008l.135-2.449-.12-6.048c0-.105-.06-.201-.15-.255m1.066.3c-.09 0-.179.06-.195.15l-.06 6.09.075 2.419c.015.09.09.15.18.15.09 0 .165-.06.18-.15l.09-2.419-.075-6.09c-.016-.09-.09-.15-.195-.15m1.112-.195c-.105 0-.195.074-.21.18l-.03 5.94.045 2.434c.015.105.105.18.21.18.105 0 .195-.075.21-.18l.06-2.434-.045-5.94c-.015-.106-.105-.18-.21-.18m1.187-.03c-.12 0-.225.09-.24.21l-.015 5.76.015 2.449c.015.12.12.21.24.21s.225-.09.24-.21l.03-2.449-.03-5.76c-.015-.12-.12-.21-.24-.21m3.049 1.155a4.34 4.34 0 0 0-3.376 1.488 4.54 4.54 0 0 0-3.315-1.488 4.585 4.585 0 0 0-4.321 4.757c0 .12 0 .225.015.345l.075 1.545h9.349l.075-1.545c.015-.12.015-.225.015-.345a4.585 4.585 0 0 0-4.323-4.757z" />
        </svg>
      );

    case 'mixcloud':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`${iconDims} text-[#7C5CFF] ${className}`}
        >
          {/* Mixcloud stylized MX/cloud geometric monogram */}
          <path
            d="M2.2 16.5V7.5L5.9 12.6L9.6 7.5V16.5"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M14.2 8.2L21.4 15.8M21.4 8.2L14.2 15.8"
            stroke="#27C5FF"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'qobuz':
    default:
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`${iconDims} text-white ${className}`}
        >
          {/* Official Qobuz vinyl-disc 'Q' emblem with concentric grooves, spindle cutout, and bold Q-tail */}
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            fill="currentColor"
            d="M11.2 2a9.2 9.2 0 1 0 0 18.4 9.2 9.2 0 0 0 0-18.4Zm0 6.7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Zm-6.09.87a6.3 6.3 0 0 1 5.54-4.65l.09 1a5.3 5.3 0 0 0-4.66 3.91l-.97-.26Zm12.18 3.26a6.3 6.3 0 0 1-5.54 4.65l-.09-1a5.3 5.3 0 0 0 4.66-3.91l.97.26Z"
          />
          <path
            d="M16.9 16.9L21.35 21.35"
            stroke="currentColor"
            strokeWidth="2.75"
            strokeLinecap="round"
          />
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
