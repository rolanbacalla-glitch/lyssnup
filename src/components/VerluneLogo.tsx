export const VERLUNE_BRAND_WORDMARK_SRC =
  '/assets/aistudio/file_00000000eb7c81f49bfbcf0f3230bb04_04a8e3b7.png';
export const VERLUNE_BRAND_MARK_SRC = '/verlune-mark.svg';
export const VERLUNE_SPLASH_SVG_SRC = '/splash-screen.svg';

interface VerluneLogoProps {
  variant?: 'wordmark' | 'mark';
  className?: string;
  alt?: string;
}

export function VerluneLogo({
  variant = 'mark',
  className = variant === 'wordmark' ? 'h-8' : 'h-8 w-8',
  alt = 'Verlune',
}: VerluneLogoProps) {
  if (variant === 'wordmark') {
    return (
      <span
        className={`verlune-logo relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#991B1B] px-2.5 py-1 ring-1 ring-red-400/50 shadow-[0_6px_18px_rgba(185,28,28,0.5)] ${className}`}
      >
        <img
          src={VERLUNE_BRAND_WORDMARK_SRC}
          alt={alt}
          width={315}
          height={107}
          decoding="async"
          draggable={false}
          className="h-full w-auto max-w-full object-contain object-center select-none"
        />
      </span>
    );
  }

  return (
    <span
      className={`verlune-logo relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#991B1B] ring-1 ring-red-400/50 shadow-[0_6px_16px_rgba(185,28,28,0.5)] ${className}`}
    >
      <img
        src={VERLUNE_BRAND_MARK_SRC}
        alt={alt}
        width={192}
        height={192}
        decoding="async"
        draggable={false}
        className="h-full w-full object-cover object-center select-none"
      />
    </span>
  );
}
