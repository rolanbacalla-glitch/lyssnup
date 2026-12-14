import { memo, useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Check, Compass } from 'lucide-react';
import { DirectDriveVinylDeck } from './DirectDriveVinylDeck';
import { VerluneLogo } from './VerluneLogo';
import verluneSplashAlbumCover from '../assets/images/verlune_splash_album_1797105493171.jpg';
import type { Track } from '../types/media';

export const SPLASH_HIDE_STORAGE_KEY = 'verlune_hide_splash_v1';
export const SPLASH_SESSION_SEEN_KEY = 'verlune_splash_seen_session_v1';
export const SPLASH_LAST_SEEN_AT_KEY = 'verlune_splash_last_seen_at_v1';
export const SPLASH_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const SPLASH_DEV_MODE_STORAGE_KEY = 'verlune_dev_splash_v1';

export function readSplashHiddenPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SPLASH_HIDE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function writeSplashHiddenPreference(hidden: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (hidden) {
      window.localStorage.setItem(SPLASH_HIDE_STORAGE_KEY, 'true');
    } else {
      window.localStorage.removeItem(SPLASH_HIDE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
}

function isPageReloadNavigation(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const entries = window.performance?.getEntriesByType?.('navigation');
    const navEntry = entries?.[0] as PerformanceNavigationTiming | undefined;
    if (navEntry?.type === 'reload') return true;
    const legacyNav = (
      window.performance as Performance & { navigation?: { type?: number } }
    )?.navigation;
    if (legacyNav?.type === 1) return true;
  } catch {
    // ignore unsupported performance APIs
  }
  return false;
}

export function hasSeenSplashThisSession(): boolean {
  if (typeof window === 'undefined') return false;
  if (isPageReloadNavigation()) return true;
  try {
    return window.sessionStorage.getItem(SPLASH_SESSION_SEEN_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markSplashSeenThisSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SPLASH_SESSION_SEEN_KEY, 'true');
  } catch {
    // ignore storage errors in restricted contexts
  }
}

/** Returns true if this browser has already displayed the splash screen within the last 24 hours. */
export function hasSeenSplashWithinCooldown(now: number = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(SPLASH_LAST_SEEN_AT_KEY);
    if (!raw) return false;
    const lastSeen = Number.parseInt(raw, 10);
    return Number.isFinite(lastSeen) && lastSeen > 0 && now >= lastSeen && now - lastSeen < SPLASH_COOLDOWN_MS;
  } catch {
    return false;
  }
}

/** Records the current timestamp so regular users won't see the splash screen again for 24 hours. */
export function markSplashSeen(now: number = Date.now()): void {
  markSplashSeenThisSession();
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SPLASH_LAST_SEEN_AT_KEY, String(now));
  } catch {
    // ignore storage errors in restricted contexts
  }
}

/**
 * Returns true when running in a developer context (Vite dev server, localhost,
 * or persistent `?devSplash=1` opt-in stored in localStorage) so the developer
 * sees the splash screen frequently whilst regular users only see it once.
 */
export function isDeveloperSplashMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (import.meta.env.DEV) return true;
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    return window.localStorage.getItem(SPLASH_DEV_MODE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Synchronises persistent developer splash mode from `?devSplash=1` / `?devSplash=0`. */
export function syncDeveloperSplashFlagFromUrl(search: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const devSplash = new URLSearchParams(search).get('devSplash');
    if (devSplash === '1') {
      window.localStorage.setItem(SPLASH_DEV_MODE_STORAGE_KEY, 'true');
      return true;
    }
    if (devSplash === '0') {
      window.localStorage.removeItem(SPLASH_DEV_MODE_STORAGE_KEY);
      return false;
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
  return isDeveloperSplashMode();
}

/**
 * Determines whether the welcome splash screen should open on initial load:
 * - Regular users: displayed at most once every 24 hours unless they tick
 *   "Do not display this message again" (permanent opt-out).
 * - Developer mode (`localhost`, `vite dev`, or `?devSplash=1`): displayed on every visit/reload
 *   unless explicitly muted via "Do not display this message again" or `?skipSplash=1`.
 * - `?showSplash=1`: always forces the splash screen open for a one-off preview.
 */
export function shouldOpenSplashOnLoad(pathname: string, search: string): boolean {
  if (typeof window === 'undefined') return false;
  if (pathname === '/install' || pathname === '/install/') return false;
  const params = new URLSearchParams(search);
  if (params.get('view') === 'install') return false;
  if (params.get('skipSplash') === '1') return false;
  if (params.get('showSplash') === '1') return true;

  syncDeveloperSplashFlagFromUrl(search);

  if (readSplashHiddenPreference()) return false;
  if (isDeveloperSplashMode()) return true;
  if (hasSeenSplashWithinCooldown() || hasSeenSplashThisSession()) return false;

  markSplashSeen();
  return true;
}

export interface SplashScreenOverlayProps {
  isOpen: boolean;
  onContinue: () => void;
  onExploreTour?: () => void;
}

const SPLASH_SAMPLE_TRACK: Track = {
  id: 'splash-demo-track',
  title: 'Harmonic Prism',
  artist: 'Verlune Studio Pressing',
  album: 'Harmonic Prism (Picture Disc Edition)',
  duration: 210,
  coverUrl: verluneSplashAlbumCover,
  palette: {
    primary: '#d97706',
    secondary: '#0f172a',
    tertiary: '#2563eb',
    glow: 'rgba(217, 119, 6, 0.42)',
  },
  source: 'local',
  qualityBadge: 'HI-RES FLAC',
  sampleRate: '96 kHz',
  bitDepth: '24-bit',
  format: 'FLAC',
  lrcLyrics: '',
};

const CAPABILITY_PILLARS: {
  index: string;
  title: string;
  description: string;
}[] = [
  {
    index: '01.',
    title: 'Tactile Hi-Fi Stage',
    description:
      'Switch between Direct-Drive and Studio vinyl plinths, 16 real-time visualisers, synced LRC lyrics, adaptive brand palettes, and hearing-safe rotary metering.',
  },
  {
    index: '02.',
    title: 'Local, NAS & Streaming',
    description:
      'Mount lossless FLAC, WAV, and ALAC folders, browse UPnP/DLNA servers, or tune straight into YouTube, Spotify quick access, and Mixcloud public profile sync.',
  },
  {
    index: '03.',
    title: 'Global Radio & Spoken Word',
    description:
      'Explore 40,000+ live stations with high-res progressive artwork and track identification, alongside RSS podcasts, chaptered M4B books, and Audiobookshelf.',
  },
  {
    index: '04.',
    title: 'Unified Search & Every Screen',
    description:
      'Find anything with top-level cross-source Search and move effortlessly between the desktop studio, Living-Room Kiosk, Car Mode, Google Cast, and AirPlay 2.',
  },
];

export const SplashScreenOverlay = memo(function SplashScreenOverlay({
  isOpen,
  onContinue,
  onExploreTour,
}: SplashScreenOverlayProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const continueBtnRef = useRef<HTMLButtonElement | null>(null);
  const onContinueRef = useRef(onContinue);
  onContinueRef.current = onContinue;
  const desktopCheckboxId = useId();
  const mobileCheckboxId = useId();
  const [dontShowAgain, setDontShowAgain] = useState<boolean>(() =>
    readSplashHiddenPreference()
  );

  useEffect(() => {
    if (isOpen) {
      setDontShowAgain(readSplashHiddenPreference());
    }
  }, [isOpen]);

  const handleToggleDontShowAgain = (checked: boolean) => {
    setDontShowAgain(checked);
    writeSplashHiddenPreference(checked);
  };

  useEffect(() => {
    if (!isOpen) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    const raf = window.requestAnimationFrame(() => {
      continueBtnRef.current?.focus({ preventScroll: true });
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || (e.key === 'Enter' && e.target === document.body)) {
        e.preventDefault();
        onContinueRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', handleKeyDown);
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [isOpen]);

  const renderDontShowCheckbox = (id: string, compact = false) => (
    <label
      htmlFor={id}
      className={`group inline-flex cursor-pointer select-none items-center gap-2.5 text-xs text-[#CBD5E1] hover:text-white transition-colors ${
        compact ? 'min-h-[36px] justify-center' : 'min-h-[36px]'
      }`}
    >
      <span className="relative flex h-[18px] w-[18px] shrink-0 items-center justify-center">
        <input
          id={id}
          type="checkbox"
          checked={dontShowAgain}
          onChange={(e) => handleToggleDontShowAgain(e.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className="flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border border-white/30 bg-white/[0.06] transition-all peer-checked:border-white peer-checked:bg-white peer-focus-visible:ring-2 peer-focus-visible:ring-white peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[#111114] group-hover:border-white/55"
        >
          {dontShowAgain && (
            <Check className="h-3.5 w-3.5 stroke-[3] text-[#070709]" />
          )}
        </span>
      </span>
      <span>Do not display this message again</span>
    </label>
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="verlune-splash-title"
          aria-describedby="verlune-splash-intro"
          data-verlune-splash-open="true"
          initial={reduceMotion ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
          transition={
            reduceMotion
              ? { duration: 0.12 }
              : { duration: 0.28, ease: [0.16, 1, 0.3, 1] }
          }
          className="fixed inset-0 z-[90] flex flex-col overflow-y-auto overscroll-contain text-white"
          style={{
            background:
              'radial-gradient(125% 95% at 50% 0%, #1c1c20 0%, #111114 54%, #08080a 100%)',
          }}
        >
          <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-5 pt-6 pb-4 sm:px-8 sm:py-10 lg:px-12">
            {/* Editorial Two-Column Hero Split */}
            <div className="grid grid-cols-1 items-center gap-7 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12">
              {/* Deck 2 Focal Centerpiece & Verlune Name Brand Underneath */}
              <div className="lg:order-2 flex flex-col items-center space-y-3.5">
                <div
                  data-verlune-splash-deck="direct-drive"
                  className="lyssn-vinyl-deck @container/deck relative w-full max-w-[520px] aspect-[1689/1325] overflow-hidden rounded-[6px] border border-white/15 bg-[#16171A] shadow-[0_28px_72px_-18px_rgba(0,0,0,0.88)]"
                >
                  <DirectDriveVinylDeck
                    track={SPLASH_SAMPLE_TRACK}
                    isPlaying={true}
                    duration={210}
                    deckFinish="black"
                    tonearmMovementEnabled={true}
                  />
                </div>
                {/* Verlune Name Brand Underneath */}
                <div className="flex items-center justify-center pt-0.5">
                  <VerluneLogo variant="wordmark" className="h-8 sm:h-9" />
                </div>
              </div>

              {/* Researched Marketing Introduction & Continue Action */}
              <div className="space-y-5 lg:order-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[#CBD5E1]">
                  <span>Spatial Listening Studio</span>
                  <span aria-hidden="true" className="text-white/35">·</span>
                  <span>Lossless Local</span>
                  <span aria-hidden="true" className="text-white/35">·</span>
                  <span>Streaming &amp; Video</span>
                  <span aria-hidden="true" className="text-white/35">·</span>
                  <span>Global Radio</span>
                </div>

                <h1
                  id="verlune-splash-title"
                  className="font-display text-[clamp(1.95rem,3.9vw,3.35rem)] font-bold tracking-[-0.03em] leading-[1.08] text-white text-balance"
                >
                  Built for whatever comes next. Just listen.
                </h1>

                <p
                  id="verlune-splash-intro"
                  className="max-w-[58ch] text-sm sm:text-[15px] leading-relaxed text-[#D1D5DB]"
                >
                  Verlune unites your high-resolution local FLAC and ALAC folders, 40,000+ live
                  global broadcasts with high-res station artwork, YouTube, Spotify, Mixcloud
                  public profiles, SoundCloud streams, RSS podcasts, and chaptered audiobooks into
                  one tactile room—complete with calibrated analogue VU metering, 10-band
                  parametric EQ, and bit-perfect network routing.
                </p>

                {/* Desktop & Tablet Actions */}
                <div className="hidden sm:flex flex-wrap items-center gap-3 pt-1">
                  <button
                    ref={continueBtnRef}
                    type="button"
                    onClick={onContinue}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2.5 rounded-full bg-white px-7 py-3 text-sm font-semibold text-[#070709] shadow-[0_14px_34px_-10px_rgba(255,255,255,0.45)] hover:bg-white/92 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#111114]"
                  >
                    <span>Continue</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>

                  {onExploreTour && (
                    <button
                      type="button"
                      onClick={onExploreTour}
                      className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-5 py-3 text-sm font-medium text-white/85 hover:bg-white/[0.1] hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <Compass className="h-4 w-4 text-white/75" aria-hidden="true" />
                      <span>Explore Feature Tour</span>
                    </button>
                  )}
                </div>

                <div className="hidden sm:flex flex-col items-start gap-2">
                  <p className="text-xs text-[#9CA3AF]">
                    Unlocks Web Audio studio routing and enters your listening room immediately.
                  </p>
                  {renderDontShowCheckbox(desktopCheckboxId)}
                </div>
              </div>
            </div>

            {/* 4-Pillar Architectural Overview (Unboxed Hairline Strip) */}
            <div className="mt-8 border-t border-white/10 pt-6 lg:mt-11 lg:pt-8">
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-7">
                {CAPABILITY_PILLARS.map((pillar) => (
                  <div key={pillar.index} className="space-y-1.5 min-w-0">
                    <h2 className="font-display text-sm font-semibold tracking-[-0.01em] text-white">
                      <span className="mr-1.5 font-mono-tabular text-xs font-medium text-[#9CA3AF]">
                        {pillar.index}
                      </span>
                      {pillar.title}
                    </h2>
                    <p className="text-xs leading-relaxed text-[#9CA3AF]">
                      {pillar.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Mobile Sticky Thumb-Zone CTA Bar */}
          <div className="sm:hidden sticky bottom-0 left-0 right-0 z-20 px-5 pt-5 pb-[calc(env(safe-area-inset-bottom)+1rem)] bg-gradient-to-t from-[#08080a] via-[#111114]/95 to-transparent">
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={onContinue}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#070709] shadow-xl active:scale-[0.98] transition-transform whitespace-nowrap"
              >
                <span>Continue</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              {onExploreTour && (
                <button
                  type="button"
                  onClick={onExploreTour}
                  className="flex min-h-[44px] w-full items-center justify-center gap-1.5 text-xs font-medium text-[#CBD5E1] hover:text-white active:opacity-80"
                >
                  <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Explore Interactive Feature Tour</span>
                </button>
              )}

              <div className="flex justify-center pt-0.5">
                {renderDontShowCheckbox(mobileCheckboxId, true)}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
