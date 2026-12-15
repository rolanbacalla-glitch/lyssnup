import { memo, useCallback, useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  MessageSquarePlus,
  Pause,
  Play,
} from 'lucide-react';
import { VerluneLogo } from './VerluneLogo';
import scenarioAlbumImg from '../assets/images/listening_scenario_album_1797318311401.jpg';
import scenarioRadioImg from '../assets/images/listening_scenario_radio_1797318313249.jpg';
import scenarioFocusImg from '../assets/images/listening_scenario_focus_1797318315111.jpg';
import scenarioCommuteImg from '../assets/images/listening_scenario_commute_1797318317067.jpg';

export const SPLASH_HIDE_STORAGE_KEY = 'verlune_hide_splash_v1';
export const SPLASH_SESSION_SEEN_KEY = 'verlune_splash_seen_session_v1';
export const SPLASH_LAST_SEEN_AT_KEY = 'verlune_splash_last_seen_at_v1';
export const SPLASH_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const SPLASH_DEV_MODE_STORAGE_KEY = 'verlune_dev_splash_v1';

const CAROUSEL_INTERVAL_MS = 6500;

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
  onOpenFeedback?: () => void;
}

export interface ListeningScenario {
  id: string;
  moment: string;
  title: string;
  caption: string;
  imageUrl: string;
  imageAlt: string;
}

export const LISTENING_SCENARIOS: ListeningScenario[] = [
  {
    id: 'evening-albums',
    moment: 'Evening Session',
    title: 'Unhurried album listening',
    caption:
      'Play lossless FLAC, ALAC, and WAV from local folders or UPnP/DLNA servers with gapless flow and uncluttered artwork.',
    imageUrl: scenarioAlbumImg,
    imageAlt:
      'Warm architectural living room at twilight with hi-fi bookshelf speakers for an evening album listening session',
  },
  {
    id: 'morning-radio',
    moment: 'Morning Broadcast',
    title: 'Global radio without the noise',
    caption:
      'Tune into 40,000+ live stations worldwide with high-res station art, regional shelves, and live track identification.',
    imageUrl: scenarioRadioImg,
    imageAlt:
      'Sunlit kitchen counter with a minimalist speaker and morning coffee during a live global radio broadcast',
  },
  {
    id: 'deep-focus',
    moment: 'Deep Focus',
    title: 'Every catalogue in one calm room',
    caption:
      'Browse your Spotify playlists, saved tracks, YouTube streams, and Mixcloud shows from a single distraction-free workspace.',
    imageUrl: scenarioFocusImg,
    imageAlt:
      'Open-back studio headphones on a dark oak desk under a warm lamp at dusk for focused listening',
  },
  {
    id: 'evening-drive',
    moment: 'On the Move',
    title: 'Podcasts, audiobooks & Car Mode',
    caption:
      'Pick up RSS episodes, chaptered M4B books, and Audiobookshelf right where you left off—at home or on the road.',
    imageUrl: scenarioCommuteImg,
    imageAlt:
      'Quiet evening drive at twilight inside a dark minimalist car cabin listening to spoken word and podcasts',
  },
];

const CAPABILITY_PILLARS: {
  index: string;
  title: string;
  description: string;
}[] = [
  {
    index: '01.',
    title: 'Listening Comes First',
    description:
      'Calm, artwork-first browsing on every screen, unified cross-source search, synced lyrics, 10-band EQ, and optional studio stages when you want them.',
  },
  {
    index: '02.',
    title: 'Lossless Local & Home NAS',
    description:
      'Mount FLAC, WAV, ALAC, and MP3 folders or connect to UPnP/DLNA servers with secure, account-attached bridge credentials.',
  },
  {
    index: '03.',
    title: 'Spotify, Shows & Mixes',
    description:
      'Browse your Spotify library, playlists, albums, and catalogue alongside YouTube, Mixcloud public profiles, and SoundCloud streams.',
  },
  {
    index: '04.',
    title: 'Radio, Spoken Word & Any Screen',
    description:
      'Move effortlessly between 40,000+ live radio stations, RSS podcasts, chaptered M4B audiobooks, Audiobookshelf, Living-Room Kiosk, and Car Mode.',
  },
];

export const SplashScreenOverlay = memo(function SplashScreenOverlay({
  isOpen,
  onContinue,
  onExploreTour,
  onOpenFeedback,
}: SplashScreenOverlayProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const continueBtnRef = useRef<HTMLButtonElement | null>(null);
  const onContinueRef = useRef(onContinue);
  onContinueRef.current = onContinue;
  const desktopCheckboxId = useId();
  const mobileCheckboxId = useId();
  const touchStartXRef = useRef<number | null>(null);

  const [dontShowAgain, setDontShowAgain] = useState<boolean>(() =>
    readSplashHiddenPreference()
  );
  const [slideState, setSlideState] = useState<{ index: number; seq: number }>({
    index: 0,
    seq: 0,
  });
  const [isUserPaused, setIsUserPaused] = useState<boolean>(false);
  const [isHoverOrFocusPaused, setIsHoverOrFocusPaused] = useState<boolean>(false);

  const activeSlide = slideState.index;
  const scenarioCount = LISTENING_SCENARIOS.length;
  const currentScenario = LISTENING_SCENARIOS[activeSlide] ?? LISTENING_SCENARIOS[0];
  const isAutoAdvancing = isOpen && !reduceMotion && !isUserPaused && !isHoverOrFocusPaused;

  const selectSlide = useCallback(
    (nextIndex: number) => {
      setSlideState((prev) => {
        const normalized = ((nextIndex % scenarioCount) + scenarioCount) % scenarioCount;
        if (normalized === prev.index) return prev;
        return { index: normalized, seq: prev.seq + 1 };
      });
    },
    [scenarioCount]
  );

  const goToNextSlide = useCallback(() => {
    setSlideState((prev) => ({
      index: (prev.index + 1) % scenarioCount,
      seq: prev.seq + 1,
    }));
  }, [scenarioCount]);

  const goToPrevSlide = useCallback(() => {
    setSlideState((prev) => ({
      index: (prev.index - 1 + scenarioCount) % scenarioCount,
      seq: prev.seq + 1,
    }));
  }, [scenarioCount]);

  useEffect(() => {
    if (!isOpen) return;
    setDontShowAgain(readSplashHiddenPreference());
    // Preload and decode all scenario frames so every crossfade is instant with zero jank
    LISTENING_SCENARIOS.forEach((scenario) => {
      const preloadImg = new Image();
      preloadImg.decoding = 'async';
      preloadImg.src = scenario.imageUrl;
    });
  }, [isOpen]);

  useEffect(() => {
    if (!isAutoAdvancing) return;
    const timer = window.setInterval(() => {
      setSlideState((prev) => ({
        index: (prev.index + 1) % scenarioCount,
        seq: prev.seq + 1,
      }));
    }, CAROUSEL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isAutoAdvancing, scenarioCount]);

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
      if (document.querySelector('[data-verlune-feedback-modal="true"]')) return;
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
          <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-5 pt-5 pb-4 sm:px-8 sm:py-8 lg:px-12">
            {/* Clean Top Bar: Brand Wordmark + Feedback Shortcut */}
            <header className="mb-6 flex items-center justify-between gap-4 sm:mb-8">
              <div className="flex items-center">
                <VerluneLogo variant="wordmark" className="h-7 sm:h-8" />
              </div>

              {onOpenFeedback && (
                <button
                  type="button"
                  onClick={onOpenFeedback}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-[#D1D5DB] hover:border-white/30 hover:bg-white/[0.09] hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5 text-white/80" aria-hidden="true" />
                  <span className="hidden sm:inline">Report Bug / Request Feature</span>
                  <span className="sm:hidden">Feedback</span>
                </button>
              )}
            </header>

            {/* Editorial Two-Column Listening-First Hero */}
            <div className="grid grid-cols-1 items-center gap-7 lg:grid-cols-[0.95fr_1.05fr] lg:gap-11">
              {/* Listening Scenarios Hero Carousel */}
              <section
                aria-roledescription="carousel"
                aria-label="Listening scenarios"
                data-verlune-splash-carousel="listening-scenarios"
                onMouseEnter={() => setIsHoverOrFocusPaused(true)}
                onMouseLeave={() => setIsHoverOrFocusPaused(false)}
                onFocusCapture={() => setIsHoverOrFocusPaused(true)}
                onBlurCapture={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setIsHoverOrFocusPaused(false);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    goToNextSlide();
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    goToPrevSlide();
                  }
                }}
                onTouchStart={(e) => {
                  touchStartXRef.current = e.touches[0]?.clientX ?? null;
                }}
                onTouchEnd={(e) => {
                  const startX = touchStartXRef.current;
                  touchStartXRef.current = null;
                  if (startX === null) return;
                  const endX = e.changedTouches[0]?.clientX ?? startX;
                  const delta = endX - startX;
                  if (Math.abs(delta) > 42) {
                    if (delta < 0) goToNextSlide();
                    else goToPrevSlide();
                  }
                }}
                className="lg:order-2 flex flex-col gap-3.5 min-w-0"
              >
                {/* 16:9 Editorial Stage — Zero-Flash Stacked Crossfade with Fixed Scrim */}
                <figure className="relative w-full aspect-[16/10] sm:aspect-[16/9] overflow-hidden rounded-2xl border border-white/15 bg-[#121317] shadow-[0_28px_72px_-18px_rgba(0,0,0,0.88)]">
                  {/* Stacked Image Dissolve Layer: outgoing frame holds opacity 1 underneath while incoming frame smoothly dissolves 0 -> 1 on top */}
                  <div className="absolute inset-0 z-0">
                    <AnimatePresence initial={false} mode="sync">
                      <motion.div
                        key={`${currentScenario.id}-${slideState.seq}`}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{
                          opacity: 1,
                          transition: { duration: reduceMotion ? 0.18 : 0.95 },
                        }}
                        transition={{
                          opacity: {
                            duration: reduceMotion ? 0.18 : 0.95,
                            ease: [0.22, 1, 0.36, 1],
                          },
                        }}
                        className="absolute inset-0 h-full w-full will-change-[opacity]"
                      >
                        <motion.div
                          initial={reduceMotion ? false : { scale: 1.0 }}
                          animate={reduceMotion ? undefined : { scale: 1.055 }}
                          transition={{
                            duration: CAROUSEL_INTERVAL_MS / 1000 + 1.2,
                            ease: 'linear',
                          }}
                          className="h-full w-full will-change-transform"
                        >
                          <img
                            src={currentScenario.imageUrl}
                            alt={currentScenario.imageAlt}
                            decoding="async"
                            className="h-full w-full object-cover object-center"
                          />
                        </motion.div>
                      </motion.div>
                    </AnimatePresence>
                  </div>

                  {/* Continuous Static Scrim (never flickers or doubles during dissolve) */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-t from-[#070709]/95 via-[#070709]/40 to-black/15"
                  />

                  {/* Decoupled Editorial Caption Dissolve */}
                  <figcaption className="absolute inset-x-0 bottom-0 z-20 p-4 sm:p-6">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={currentScenario.id}
                        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                        transition={
                          reduceMotion
                            ? { duration: 0.14 }
                            : { duration: 0.36, ease: [0.22, 1, 0.36, 1] }
                        }
                      >
                        <p className="font-mono-tabular text-[11px] font-medium tracking-[0.08em] uppercase text-[#D1D5DB]">
                          {String(activeSlide + 1).padStart(2, '0')} / {String(scenarioCount).padStart(2, '0')} · {currentScenario.moment}
                        </p>
                        <h2 className="mt-1 font-display text-lg sm:text-xl font-semibold tracking-[-0.02em] text-white">
                          {currentScenario.title}
                        </h2>
                        <p className="mt-1 max-w-[50ch] text-xs sm:text-[13px] leading-relaxed text-[#D1D5DB]">
                          {currentScenario.caption}
                        </p>
                      </motion.div>
                    </AnimatePresence>
                  </figcaption>
                </figure>

                {/* Segmented Progress Tabs & Subtle Carousel Controls Underneath */}
                <div className="flex items-center justify-between gap-3">
                  <div
                    role="tablist"
                    aria-label="Choose a listening scenario"
                    className="grid flex-1 grid-cols-4 gap-2"
                  >
                    {LISTENING_SCENARIOS.map((scenario, idx) => {
                      const isActive = idx === activeSlide;
                      return (
                        <button
                          key={scenario.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          aria-label={`${scenario.moment}: ${scenario.title}`}
                          onClick={() => selectSlide(idx)}
                          className="group flex min-h-[36px] flex-col justify-center gap-1.5 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded"
                        >
                          <span className="relative block h-[2px] w-full overflow-hidden rounded-full bg-white/15">
                            {isActive && (
                              <motion.span
                                key={`${scenario.id}-${isAutoAdvancing ? 'run' : 'hold'}`}
                                initial={{ scaleX: isAutoAdvancing ? 0 : 1 }}
                                animate={{ scaleX: 1 }}
                                transition={
                                  isAutoAdvancing
                                    ? { duration: CAROUSEL_INTERVAL_MS / 1000, ease: 'linear' }
                                    : { duration: 0.2 }
                                }
                                style={{ transformOrigin: 'left center' }}
                                className="absolute inset-0 bg-white"
                              />
                            )}
                          </span>
                          <span
                            className={`hidden sm:block truncate text-[11px] font-medium transition-colors ${
                              isActive
                                ? 'text-white'
                                : 'text-[#9CA3AF] group-hover:text-[#D1D5DB]'
                            }`}
                          >
                            {scenario.moment}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={goToPrevSlide}
                      aria-label="Previous listening scenario"
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-white/80 hover:border-white/30 hover:bg-white/[0.1] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    {!reduceMotion && (
                      <button
                        type="button"
                        onClick={() => setIsUserPaused((prev) => !prev)}
                        aria-label={isUserPaused ? 'Resume scenario slideshow' : 'Pause scenario slideshow'}
                        aria-pressed={isUserPaused}
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-white/80 hover:border-white/30 hover:bg-white/[0.1] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      >
                        {isUserPaused ? (
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={goToNextSlide}
                      aria-label="Next listening scenario"
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-white/80 hover:border-white/30 hover:bg-white/[0.1] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </section>

              {/* Listening-First Positioning & Primary Actions */}
              <div className="space-y-5 lg:order-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[#CBD5E1]">
                  <span>Unified Listening Room</span>
                  <span aria-hidden="true" className="text-white/35">·</span>
                  <span>Lossless Local &amp; NAS</span>
                  <span aria-hidden="true" className="text-white/35">·</span>
                  <span>Spotify &amp; Streams</span>
                  <span aria-hidden="true" className="text-white/35">·</span>
                  <span>Global Radio</span>
                </div>

                <h1
                  id="verlune-splash-title"
                  className="font-display text-[clamp(1.95rem,3.8vw,3.25rem)] font-bold tracking-[-0.03em] leading-[1.08] text-white text-balance"
                >
                  Built for whatever comes next. Just listen.
                </h1>

                <p
                  id="verlune-splash-intro"
                  className="max-w-[56ch] text-sm sm:text-[15px] leading-relaxed text-[#D1D5DB]"
                >
                  Verlune brings your lossless local folders, UPnP/DLNA servers, Spotify library
                  and catalogue, YouTube, Mixcloud and SoundCloud shows, 40,000+ live global radio
                  stations, RSS podcasts, and chaptered audiobooks into one calm, distraction-free
                  room—built around uninterrupted listening on every screen.
                </p>

                {/* Desktop & Tablet Actions */}
                <div className="hidden sm:flex flex-wrap items-center gap-2.5 pt-1">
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
                    Unlocks Web Audio studio routing and opens your listening room right away.
                  </p>
                  {renderDontShowCheckbox(desktopCheckboxId)}
                </div>
              </div>
            </div>

            {/* 4-Pillar Architectural Overview (Unboxed Hairline Strip) */}
            <div className="mt-8 border-t border-white/10 pt-6 lg:mt-10 lg:pt-7">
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
          <div className="sm:hidden sticky bottom-0 left-0 right-0 z-20 px-5 pt-4 pb-[calc(env(safe-area-inset-bottom)+0.85rem)] bg-gradient-to-t from-[#08080a] via-[#111114]/95 to-transparent">
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={onContinue}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#070709] shadow-xl active:scale-[0.98] transition-transform whitespace-nowrap"
              >
                <span>Continue</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              {(onExploreTour || onOpenFeedback) && (
                <div className="flex items-center justify-center gap-3">
                  {onExploreTour && (
                    <button
                      type="button"
                      onClick={onExploreTour}
                      className="flex min-h-[44px] items-center justify-center gap-1.5 px-2 text-xs font-medium text-[#CBD5E1] hover:text-white active:opacity-80"
                    >
                      <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Feature Tour</span>
                    </button>
                  )}
                  {onExploreTour && onOpenFeedback && (
                    <span aria-hidden="true" className="text-white/25">·</span>
                  )}
                  {onOpenFeedback && (
                    <button
                      type="button"
                      onClick={onOpenFeedback}
                      className="flex min-h-[44px] items-center justify-center gap-1.5 px-2 text-xs font-medium text-[#CBD5E1] hover:text-white active:opacity-80"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Report Bug / Idea</span>
                    </button>
                  )}
                </div>
              )}

              <div className="flex justify-center">
                {renderDontShowCheckbox(mobileCheckboxId, true)}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
