import { useCallback, useRef, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface HorizontalShelfProps {
  id?: string;
  title: string;
  subtitle?: string;
  badgeText?: string;
  actionSlot?: ReactNode;
  ariaLabel?: string;
  children: ReactNode;
}

export function HorizontalShelf({
  id,
  title,
  subtitle,
  badgeText,
  actionSlot,
  ariaLabel,
  children,
}: HorizontalShelfProps) {
  const railRef = useRef<HTMLDivElement>(null);

  const scrollRail = useCallback((direction: 'prev' | 'next') => {
    const el = railRef.current;
    if (!el) return;
    const distance = Math.max(260, Math.round(el.clientWidth * 0.78));
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    el.scrollBy({
      left: direction === 'next' ? distance : -distance,
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
  }, []);

  return (
    <section
      id={id}
      aria-label={ariaLabel || title}
      className="space-y-3 sm:space-y-3.5"
    >
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-[-0.02em] text-white truncate">
              {title}
            </h2>
            {badgeText && (
              <span className="font-mono-tabular text-xs text-[#9CA3AF] whitespace-nowrap shrink-0">
                {badgeText}
              </span>
            )}
          </div>
          {subtitle && (
            <p className="text-xs sm:text-sm text-[#9CA3AF] line-clamp-1">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {actionSlot}
          <div className="hidden sm:flex items-center gap-1">
            <button
              type="button"
              onClick={() => scrollRail('prev')}
              aria-label={`Scroll ${title} left`}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-white/80 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => scrollRail('next')}
              aria-label={`Scroll ${title} right`}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-white/80 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={railRef}
        className="-mx-4 px-4 sm:-mx-1 sm:px-1 flex flex-nowrap gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1"
      >
        {children}
      </div>
    </section>
  );
}
