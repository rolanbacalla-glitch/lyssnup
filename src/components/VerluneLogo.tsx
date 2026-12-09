const VERLUNE_LOGO_SRC = '/verlune-logo.webp';

interface VerluneLogoProps {
  className?: string;
  alt?: string;
}

export function VerluneLogo({
  className = 'h-8 w-8',
  alt = 'Verlune logo',
}: VerluneLogoProps) {
  return (
    <span
      className={`verlune-logo relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-white/30 shadow-[0_4px_14px_rgba(255,255,255,0.22)] ${className}`}
    >
      <img
        src={VERLUNE_LOGO_SRC}
        alt={alt}
        width={40}
        height={40}
        decoding="async"
        draggable={false}
        className="h-full w-full object-cover object-center scale-[1.03] select-none"
      />
    </span>
  );
}
