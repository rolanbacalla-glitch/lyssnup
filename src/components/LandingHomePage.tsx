import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Compass,
  MessageSquarePlus,
  MonitorDown,
  Pause,
  Play,
  Volume2,
} from 'lucide-react';
import { VerluneLogo } from './VerluneLogo';
import { SiteFooter, type GovernanceRoutePath } from './SiteFooter';

const CAROUSEL_PAUSE_MS = 7500;
const SCAN_TRANSITION_MS = 1100;
const CAPTION_SWAP_PROGRESS = 0.2;

// Exact cubic-bezier(0.65, 0, 0.35, 1) ease-in-out curve for the 1.1s scanner sweep
function evaluateCubicBezier(x: number, p1x: number, p1y: number, p2x: number, p2y: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const cx = 3 * p1x;
  const bx = 3 * (p2x - p1x) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * p1y;
  const by = 3 * (p2y - p1y) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleXDeriv = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;

  let t = x;
  for (let i = 0; i < 6; i++) {
    const err = sampleX(t) - x;
    if (Math.abs(err) < 1e-5) break;
    const d = sampleXDeriv(t);
    if (Math.abs(d) < 1e-6) break;
    t -= err / d;
  }
  return sampleY(Math.min(Math.max(t, 0), 1));
}

export interface LandingHomePageProps {
  onStartListening: () => void;
  onExploreTour?: () => void;
  onOpenInstall?: () => void;
  onOpenFeedback?: () => void;
  onNavigateLegal?: (path: GovernanceRoutePath) => void;
  isAudioPlaying?: boolean;
  activeTrackLabel?: string;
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
    imageUrl:
      'https://images.pexels.com/photos/5764285/pexels-photo-5764285.jpeg?auto=compress&cs=tinysrgb&w=1920',
    imageAlt:
      'Warm-lit close-up of a stylus tracking a spinning black vinyl record in a dark evening listening room',
  },
  {
    id: 'morning-radio',
    moment: 'Morning Broadcast',
    title: 'Global radio without the noise',
    caption:
      'Tune into 40,000+ live stations worldwide with high-res station art, regional shelves, and live track identification.',
    imageUrl:
      'https://images.pexels.com/photos/37558145/pexels-photo-37558145.jpeg?auto=compress&cs=tinysrgb&w=1920',
    imageAlt:
      'Classic cream tabletop radio with tuning dials behind a cup of morning coffee and book in warm diffused sunlight',
  },
  {
    id: 'deep-focus',
    moment: 'Deep Focus',
    title: 'Every catalogue in one calm room',
    caption:
      'Browse your Spotify playlists, saved tracks, YouTube streams, and Mixcloud shows from a single distraction-free workspace.',
    imageUrl:
      'https://images.pexels.com/photos/8414344/pexels-photo-8414344.jpeg?auto=compress&cs=tinysrgb&w=1920',
    imageAlt:
      'Matte black over-ear headphones resting on a dark wooden desk in moody dusk studio lighting for focused listening',
  },
  {
    id: 'evening-drive',
    moment: 'On the Move',
    title: 'Podcasts, audiobooks & Car Mode',
    caption:
      'Pick up RSS episodes, chaptered M4B books, and Audiobookshelf right where you left off—at home or on the road.',
    imageUrl:
      'https://images.pexels.com/photos/25820130/pexels-photo-25820130.jpeg?auto=compress&cs=tinysrgb&w=1920',
    imageAlt:
      'Rainy evening drive inside a dark car cabin looking past the steering wheel through city bokeh lights on the windshield',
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
      'Calm, artwork-first browsing on every screen, unified cross-source search, synced lyrics, multi-band EQ, and optional studio stages when you want them.',
  },
  {
    index: '02.',
    title: 'Lossless Local, NAS & WASAPI',
    description:
      'Mount FLAC, WAV, ALAC, and MP3 folders or connect UPnP/DLNA servers—with optional Windows WASAPI Exclusive bit-perfect DAC output and auto sample-rate switching.',
  },
  {
    index: '03.',
    title: 'Spotify, Shows & Mixes',
    description:
      'Browse your Spotify library, playlists, albums, and catalogue alongside YouTube streams and one-click Mixcloud shows & mixes.',
  },
  {
    index: '04.',
    title: 'Radio, Spoken Word & Any Screen',
    description:
      'Move effortlessly between 40,000+ live radio stations, RSS podcasts, chaptered M4B audiobooks, Audiobookshelf, Living-Room Kiosk, and Car Mode.',
  },
];

const SUPPORTED_MEDIA_FORMATS: {
  format: string;
  category: string;
  resolution: string;
  bitrate: string;
}[] = [
  {
    format: 'FLAC',
    category: 'Lossless Hi-Res',
    resolution: '24-bit / 192 kHz · 384 kHz WASAPI',
    bitrate: '700 – 4,600 kbps VBR',
  },
  {
    format: 'WAV · AIFF',
    category: 'Uncompressed PCM',
    resolution: '32-bit / 384 kHz',
    bitrate: '1,411 – 18,432 kbps',
  },
  {
    format: 'ALAC · M4A',
    category: 'Apple Lossless / MPEG-4',
    resolution: '24-bit / 192 kHz',
    bitrate: '256 – 3,200 kbps',
  },
  {
    format: 'OPUS · OGG',
    category: 'High-Efficiency Lossy',
    resolution: '24-bit / 48 kHz',
    bitrate: '96 – 510 kbps VBR',
  },
  {
    format: 'MP3 · AAC',
    category: 'Universal Stereo',
    resolution: '16-bit / 48 kHz',
    bitrate: '128 – 320 kbps CBR/VBR',
  },
  {
    format: 'M4B · RSS',
    category: 'Chaptered Spoken Word',
    resolution: 'Chapters & Bookmark Sync',
    bitrate: 'MP3 / AAC / M4B feeds',
  },
];

const SUPPORTED_PROTOCOLS: {
  group: string;
  specs: string;
}[] = [
  {
    group: 'Live Broadcast & Streams',
    specs: 'HLS (.m3u8) · ICY / Shoutcast · Icecast · Direct HTTPS MP3 & AAC radio',
  },
  {
    group: 'Libraries & Spoken Word',
    specs: 'UPnP / DLNA Bridge · Local Folders (File System Access) · RSS · Audiobookshelf · LibriVox',
  },
  {
    group: 'Connected Platforms & Tags',
    specs: 'Spotify Web API & SDK · YouTube · Mixcloud OAuth · LRC Lyrics · ID3 / Vorbis / MP4',
  },
  {
    group: 'Audio Engine & Output',
    specs: 'Windows WASAPI Exclusive & Shared · Web Audio API DSP · Multi-Band EQ · 0–8s Crossfade · Google Cast · AirPlay',
  },
];

const SCREEN_HIGHLIGHTS: {
  label: string;
  title: string;
  description: string;
}[] = [
  {
    label: 'Desktop & Living Room',
    title: 'Bit-perfect DAC output, or step back into Kiosk Mode',
    description:
      'Pair 10-band parametric EQ and cross-source search with optional Windows WASAPI Exclusive DAC routing, synced Fn volume keys, and a full-screen Living-Room Kiosk view.',
  },
  {
    label: 'Phone, Tablet & Car',
    title: 'Uncluttered artwork and effortless touch flow',
    description:
      'Browse cleanly on mobile and tablet with zero buttons covering album art, then switch into high-contrast Car Mode for podcasts, books, and radio on the road.',
  },
  {
    label: 'Web & Desktop App',
    title: 'Install once and open straight into the player',
    description:
      'Add Verlune to your Dock, taskbar, or home screen—or run Verlune Desktop on Windows with native WASAPI Exclusive audio built in.',
  },
];

export const LandingHomePage = memo(function LandingHomePage({
  onStartListening,
  onExploreTour,
  onOpenInstall,
  onOpenFeedback,
  onNavigateLegal,
  isAudioPlaying = false,
  activeTrackLabel,
}: LandingHomePageProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const touchStartXRef = useRef<number | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const isTransitioningRef = useRef<boolean>(false);
  const pendingResetWipeRef = useRef<boolean>(false);
  const currentIndexRef = useRef<number>(0);

  const scenarioCount = LISTENING_SCENARIOS.length;

  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [nextIndex, setNextIndex] = useState<number>(1 % scenarioCount);
  const [displayIndex, setDisplayIndex] = useState<number>(0);
  const [isTransitioning, setIsTransitioning] = useState<boolean>(false);
  const [isUserPaused, setIsUserPaused] = useState<boolean>(false);
  const [isReadingPaused, setIsReadingPaused] = useState<boolean>(false);
  const [isHeaderScrolled, setIsHeaderScrolled] = useState<boolean>(false);
  const [isTabHidden, setIsTabHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );

  const currentScenario = LISTENING_SCENARIOS[currentIndex] ?? LISTENING_SCENARIOS[0];
  const nextScenario = LISTENING_SCENARIOS[nextIndex] ?? LISTENING_SCENARIOS[0];
  const displayScenario = LISTENING_SCENARIOS[displayIndex] ?? currentScenario;
  const isAutoAdvancing =
    !reduceMotion && !isUserPaused && !isReadingPaused && !isTabHidden;

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  // Synchronously reset --wipe to 0% right after React commits the swapped current image, preventing any flash
  useLayoutEffect(() => {
    if (!pendingResetWipeRef.current) return;
    pendingResetWipeRef.current = false;
    if (stageRef.current) {
      stageRef.current.style.setProperty('--wipe', '0%');
    }
    isTransitioningRef.current = false;
  }, [currentIndex]);

  const cancelActiveSweep = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const triggerScanTo = useCallback(
    (rawTargetIndex: number) => {
      const targetIndex = ((rawTargetIndex % scenarioCount) + scenarioCount) % scenarioCount;
      if (isTransitioningRef.current || targetIndex === currentIndexRef.current) {
        return;
      }

      if (reduceMotion) {
        setCurrentIndex(targetIndex);
        setNextIndex((targetIndex + 1) % scenarioCount);
        setDisplayIndex(targetIndex);
        return;
      }

      // Engage animation lock so transitions never overlap
      isTransitioningRef.current = true;
      setNextIndex(targetIndex);
      setIsTransitioning(true);

      // Wait one frame after React commits the updated bottom-layer target image before sweeping --wipe
      cancelActiveSweep();
      rafRef.current = window.requestAnimationFrame(() => {
        if (stageRef.current) {
          stageRef.current.style.setProperty('--wipe', '0%');
        }
        const startTime = performance.now();
        let hasSwappedCaption = false;

        const step = (now: number) => {
          const elapsed = now - startTime;
          const linearProgress = Math.min(elapsed / SCAN_TRANSITION_MS, 1);
          const eased = evaluateCubicBezier(linearProgress, 0.65, 0, 0.35, 1);

          if (stageRef.current) {
            stageRef.current.style.setProperty('--wipe', `${(eased * 100).toFixed(3)}%`);
          }

          // Dissolve the caption right as the upward scanner beam sweeps across the bottom text band
          if (!hasSwappedCaption && eased >= CAPTION_SWAP_PROGRESS) {
            hasSwappedCaption = true;
            setDisplayIndex(targetIndex);
          }

          if (linearProgress < 1) {
            rafRef.current = window.requestAnimationFrame(step);
            return;
          }

          rafRef.current = null;
          if (!hasSwappedCaption) {
            setDisplayIndex(targetIndex);
          }
          pendingResetWipeRef.current = true;
          setIsTransitioning(false);
          setCurrentIndex(targetIndex);
          setNextIndex((targetIndex + 1) % scenarioCount);
        };

        rafRef.current = window.requestAnimationFrame(step);
      });
    },
    [cancelActiveSweep, reduceMotion, scenarioCount]
  );

  const selectSlide = useCallback(
    (targetIdx: number) => {
      triggerScanTo(targetIdx);
    },
    [triggerScanTo]
  );

  const goToNextSlide = useCallback(() => {
    triggerScanTo(currentIndexRef.current + 1);
  }, [triggerScanTo]);

  const goToPrevSlide = useCallback(() => {
    triggerScanTo(currentIndexRef.current - 1);
  }, [triggerScanTo]);

  // Preload all listening-scenario images upfront so scanner sweeps never flicker
  useEffect(() => {
    LISTENING_SCENARIOS.forEach((scenario) => {
      const preloadImg = new Image();
      preloadImg.decoding = 'async';
      preloadImg.src = scenario.imageUrl;
    });
  }, []);

  // Pause auto-advance cleanly when the browser tab is hidden and resume when visible
  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsTabHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Transition the floating overlay header from completely borderless/transparent at top to frosted glass + hairline border on scroll
  useEffect(() => {
    const handleScroll = () => {
      setIsHeaderScrolled(window.scrollY > 8);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  // Cleanup any in-flight rAF on unmount
  useEffect(() => {
    return () => {
      cancelActiveSweep();
      isTransitioningRef.current = false;
    };
  }, [cancelActiveSweep]);

  // Automated continuous loop: 7.5-second reading dwell between slides, 1.1-second scanner sweep
  useEffect(() => {
    if (!isAutoAdvancing || isTransitioning) return;
    const timer = window.setTimeout(() => {
      triggerScanTo(currentIndexRef.current + 1);
    }, CAROUSEL_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [isAutoAdvancing, isTransitioning, currentIndex, triggerScanTo]);

  const primaryCtaLabel = isAudioPlaying ? 'Return to Player' : 'Start Listening';

  return (
    <div
      data-verlune-homepage="true"
      className="min-h-screen flex flex-col text-white"
      style={{
        background:
          'radial-gradient(125% 95% at 50% 0%, #1c1c20 0%, #111114 48%, #08080a 100%)',
      }}
    >
      {/* Fixed Floating Top Navigation — completely borderless at top, frosted with bottom border once scrolling starts */}
      <header
        className={`fixed top-0 left-0 right-0 z-40 pt-[env(safe-area-inset-top,0px)] transition-[background-color,box-shadow,backdrop-filter] duration-300 ${
          isHeaderScrolled
            ? 'bg-[#0d0d10]/86 backdrop-blur-md shadow-[0_10px_32px_rgba(0,0,0,0.45)]'
            : 'bg-transparent shadow-none'
        }`}
      >
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8 lg:px-12">
          <div className="flex items-center gap-6 min-w-0">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              aria-label="Verlune homepage"
              className="flex items-center shrink-0"
            >
              <VerluneLogo variant="wordmark" className="h-7 sm:h-8 drop-shadow-[0_2px_10px_rgba(0,0,0,0.55)]" />
            </a>

            <nav aria-label="Homepage sections" className="hidden md:flex items-center gap-5 text-xs font-medium text-white/90">
              <a href="#capabilities" className="hover:text-white transition-colors drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]">
                Capabilities
              </a>
              <a href="#every-screen" className="hover:text-white transition-colors drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]">
                Every Screen
              </a>
              {onOpenInstall && (
                <button
                  type="button"
                  onClick={onOpenInstall}
                  className="hover:text-white transition-colors drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]"
                >
                  Install App
                </button>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {onOpenFeedback && (
              <button
                type="button"
                onClick={onOpenFeedback}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full border border-white/20 bg-black/35 backdrop-blur-sm px-3.5 py-2 text-xs font-medium text-white/90 hover:border-white/35 hover:bg-black/55 hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 text-white/85" aria-hidden="true" />
                <span className="hidden sm:inline">Report Bug / Request Feature</span>
                <span className="sm:hidden">Feedback</span>
              </button>
            )}

            <button
              type="button"
              onClick={onStartListening}
              className="hidden sm:inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full bg-white px-4.5 py-2 text-xs font-semibold text-[#070709] shadow-[0_8px_24px_rgba(0,0,0,0.35)] hover:bg-white/92 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {isAudioPlaying && <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{primaryCtaLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Live Audio Return Strip (docked cleanly under navbar when audio is playing) */}
        {isAudioPlaying && activeTrackLabel && (
          <div className="border-t border-white/10 bg-[#0d0d10]/82 backdrop-blur-md">
            <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 py-2 sm:px-8 lg:px-12 text-xs">
              <div className="flex items-center gap-2 min-w-0 text-[#D1D5DB]">
                <Volume2 className="h-3.5 w-3.5 shrink-0 text-white" aria-hidden="true" />
                <span className="truncate">
                  Playing now: <strong className="font-medium text-white">{activeTrackLabel}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={onStartListening}
                className="shrink-0 font-semibold text-white hover:underline underline-offset-4"
              >
                Return to Player
              </button>
            </div>
          </div>
        )}
        {/* Scrolled-state hairline bottom divider (hidden at top, fades in smoothly once scrolling starts) */}
        <div
          aria-hidden="true"
          className={`pointer-events-none h-px w-full bg-white/10 transition-opacity duration-300 ${
            isHeaderScrolled ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </header>

      {/* Section 1: Full-Bleed Edge-to-Edge Listening Scenarios Hero (0px top, left, right) */}
      <section
        id="listening-scenarios"
        aria-roledescription="carousel"
        aria-label="Listening scenarios"
        data-verlune-home-carousel="listening-scenarios"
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
        className="w-full"
      >
        {/* Edge-to-Edge Panoramic Editorial Stage — Upward Glowing Scanner Beam & Scanline Grid Wipe */}
        <figure
          ref={stageRef}
          className={`verlune-scanner-stage relative w-full min-h-[420px] h-[56svh] max-h-[540px] sm:min-h-[480px] sm:h-[58svh] sm:max-h-[580px] lg:min-h-[520px] lg:h-[62svh] lg:max-h-[640px] overflow-hidden border-b border-white/10 bg-[#121317] ${
            isTransitioning ? 'is-transitioning' : ''
          }`}
        >
          {/* Bottom Layer: Incoming Next Image */}
          <img
            src={nextScenario.imageUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
            className="absolute inset-0 z-[1] h-full w-full object-cover object-center"
          />

          {/* Middle Layer: Current Image clipped upward via clip-path: inset(0 0 var(--wipe, 0%) 0) */}
          <img
            src={currentScenario.imageUrl}
            alt={displayScenario.imageAlt}
            decoding="async"
            className="verlune-scanner-current absolute inset-0 z-[2] h-full w-full object-cover object-center"
          />

          {/* Dual Contrast Scrim: top vignette for floating navbar legibility + bottom gradient for caption legibility */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[3] bg-gradient-to-b from-[#070709]/65 via-transparent to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[3] bg-gradient-to-t from-[#08080a] via-[#08080a]/38 to-transparent"
          />

          {/* Dynamic Translucent Cyan Scanline & Grid Overlay (fades in only while scanning) */}
          <div aria-hidden="true" className="scanline-grid" />

          {/* Top Visual Layer: Glowing Upward Scanner Beam synced to bottom: var(--wipe, 0%) */}
          <div aria-hidden="true" className="scanner-beam" />

          {/* Decoupled Editorial Caption Dissolve — aligned to max-w-6xl content grid */}
          <figcaption
            onMouseEnter={() => setIsReadingPaused(true)}
            onMouseLeave={() => setIsReadingPaused(false)}
            className="absolute inset-x-0 bottom-0 z-20"
          >
            <div className="mx-auto w-full max-w-6xl px-5 pt-24 pb-6 sm:px-8 sm:pb-8 lg:px-12 lg:pb-10">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={displayScenario.id}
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
                    {String(displayIndex + 1).padStart(2, '0')} / {String(scenarioCount).padStart(2, '0')} · {displayScenario.moment}
                  </p>
                  <h2 className="mt-1 font-display text-xl sm:text-3xl font-semibold tracking-[-0.025em] text-white">
                    {displayScenario.title}
                  </h2>
                  <p className="mt-1.5 max-w-[58ch] text-xs sm:text-sm leading-relaxed text-[#E2E8F0]">
                    {displayScenario.caption}
                  </p>
                </motion.div>
              </AnimatePresence>
            </div>
          </figcaption>
        </figure>

        {/* Full-Width Segmented Progress Tabs & Carousel Controls aligned to content grid */}
        <div
          onFocusCapture={() => setIsReadingPaused(true)}
          onBlurCapture={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setIsReadingPaused(false);
            }
          }}
          className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 pt-4 sm:px-8 lg:px-12"
        >
            <div
              role="tablist"
              aria-label="Choose a listening scenario"
              className="grid flex-1 grid-cols-4 gap-3 sm:gap-4"
            >
              {LISTENING_SCENARIOS.map((scenario, idx) => {
                const isActive = idx === displayIndex;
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
                          key={`${scenario.id}-${isAutoAdvancing && !isTransitioning ? 'run' : 'hold'}`}
                          initial={{ scaleX: isAutoAdvancing && !isTransitioning ? 0 : 1 }}
                          animate={{ scaleX: 1 }}
                          transition={
                            isAutoAdvancing && !isTransitioning
                              ? { duration: CAROUSEL_PAUSE_MS / 1000, ease: 'linear' }
                              : { duration: 0.2 }
                          }
                          style={{ transformOrigin: 'left center' }}
                          className="absolute inset-0 bg-white"
                        />
                      )}
                    </span>
                    <span
                      className={`hidden sm:block truncate text-xs font-medium transition-colors ${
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

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={goToPrevSlide}
                aria-label="Previous listening scenario"
                className="flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-white/80 hover:border-white/30 hover:bg-white/[0.1] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              {!reduceMotion && (
                <button
                  type="button"
                  onClick={() => setIsUserPaused((prev) => !prev)}
                  aria-label={isUserPaused ? 'Resume scenario slideshow' : 'Pause scenario slideshow'}
                  aria-pressed={isUserPaused}
                  className="flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-white/80 hover:border-white/30 hover:bg-white/[0.1] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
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
                className="flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-white/80 hover:border-white/30 hover:bg-white/[0.1] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
          </div>
        </div>
      </section>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 pt-8 pb-12 sm:px-8 sm:pt-11 sm:pb-16 lg:px-12">
        {/* Section 2: Slogan, Positioning & Primary Actions (Below Hero) */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-[1.08fr_0.92fr] lg:items-start lg:gap-12">
          <div className="space-y-3.5 min-w-0">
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
              id="verlune-home-title"
              className="font-display text-[clamp(2rem,4.1vw,3.4rem)] font-bold tracking-[-0.03em] leading-[1.06] text-white text-balance"
            >
              Built for whatever comes next. Just listen.
            </h1>
          </div>

          <div className="space-y-5 min-w-0 lg:pt-1">
            <p
              id="verlune-home-intro"
              className="max-w-[56ch] text-sm sm:text-[15px] leading-relaxed text-[#D1D5DB]"
            >
              Verlune brings your lossless local folders, UPnP/DLNA servers, Spotify library
              and catalogue, YouTube and Mixcloud shows, 40,000+ live global radio stations,
              RSS podcasts, and chaptered audiobooks into one calm, distraction-free room—with
              optional Windows WASAPI bit-perfect DAC output on every screen.
            </p>

            {/* Secondary Mobile Action (Explore Tour inline so sticky bar stays single-row) */}
            {onExploreTour && (
              <div className="flex sm:hidden items-center gap-2.5">
                <button
                  type="button"
                  onClick={onExploreTour}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-5 py-2.5 text-sm font-medium text-white/90 active:bg-white/[0.1] transition-colors whitespace-nowrap"
                >
                  <Compass className="h-4 w-4 text-white/75" aria-hidden="true" />
                  <span>Explore Feature Tour</span>
                </button>
              </div>
            )}

            {/* Desktop & Tablet Actions */}
            <div className="hidden sm:flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onStartListening}
                className="inline-flex min-h-[48px] items-center justify-center gap-2.5 rounded-full bg-white px-7 py-3 text-sm font-semibold text-[#070709] shadow-[0_14px_34px_-10px_rgba(255,255,255,0.45)] hover:bg-white/92 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#111114]"
              >
                <span>{primaryCtaLabel}</span>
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

            <p className="hidden sm:block text-xs text-[#9CA3AF]">
              Unlocks Web Audio studio routing and opens your listening room immediately.
            </p>
          </div>
        </section>

        {/* Section 3: 4-Pillar Architectural Overview & Supported Media Specs */}
        <section
          id="capabilities"
          aria-label="Core capabilities and supported media specifications"
          className="mt-10 border-t border-white/10 pt-8 sm:mt-14 sm:pt-10 scroll-mt-24"
        >
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4 lg:gap-7">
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

          {/* Supported Media & Audio Specifications Matrix */}
          <div className="mt-10 border-t border-white/10 pt-8 sm:mt-12 sm:pt-9">
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="font-mono-tabular text-[11px] uppercase tracking-[0.1em] text-[#9CA3AF]">
                  Media Specifications
                </p>
                <h3 className="mt-1 font-display text-lg sm:text-xl font-semibold tracking-[-0.02em] text-white">
                  Supported audio formats, resolutions &amp; protocols
                </h3>
              </div>
              <p className="text-xs text-[#9CA3AF]">
                Decoded locally via Web Audio API or optional Windows WASAPI Exclusive (up to 384 kHz) · Actual ceiling depends on browser &amp; DAC hardware
              </p>
            </div>

            {/* Mobile Stacked Codec & Resolution List (zero horizontal scroll on phones) */}
            <div className="mt-5 sm:hidden divide-y divide-white/[0.08] border-y border-white/10">
              {SUPPORTED_MEDIA_FORMATS.map((row) => (
                <div key={row.format} className="py-3 space-y-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-mono-tabular text-xs font-semibold text-white">
                      {row.format}
                    </span>
                    <span className="font-mono-tabular text-xs text-white/90 text-right">
                      {row.resolution}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 text-[11px]">
                    <span className="text-[#CBD5E1]">{row.category}</span>
                    <span className="font-mono-tabular text-[#9CA3AF] text-right">
                      {row.bitrate}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Tablet & Desktop Codec & Resolution Table */}
            <div className="mt-5 hidden sm:block overflow-x-auto border-y border-white/10">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] text-[#9CA3AF]">
                    <th scope="col" className="py-2.5 pr-4 font-medium">Format</th>
                    <th scope="col" className="py-2.5 px-4 font-medium">Class</th>
                    <th scope="col" className="py-2.5 px-4 font-medium">Max Resolution</th>
                    <th scope="col" className="py-2.5 pl-4 text-right font-medium">Typical Bitrate / Spec</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.07]">
                  {SUPPORTED_MEDIA_FORMATS.map((row) => (
                    <tr key={row.format} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3 pr-4 font-mono-tabular font-semibold text-white whitespace-nowrap">
                        {row.format}
                      </td>
                      <td className="py-3 px-4 text-[#CBD5E1] whitespace-nowrap">
                        {row.category}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-white/90 whitespace-nowrap">
                        {row.resolution}
                      </td>
                      <td className="py-3 pl-4 text-right font-mono-tabular text-[#9CA3AF] whitespace-nowrap">
                        {row.bitrate}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Protocols, Sources & Engine Specs */}
            <dl className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-7">
              {SUPPORTED_PROTOCOLS.map((item) => (
                <div key={item.group} className="space-y-1 min-w-0">
                  <dt className="font-display text-xs font-semibold text-white">
                    {item.group}
                  </dt>
                  <dd className="text-xs leading-relaxed text-[#9CA3AF]">
                    {item.specs}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Section 4: Designed for Every Screen */}
        <section
          id="every-screen"
          aria-label="Listening on every screen"
          className="mt-12 border-t border-white/10 pt-8 sm:mt-16 sm:pt-10 scroll-mt-20"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="font-mono-tabular text-[11px] uppercase tracking-[0.1em] text-[#9CA3AF]">
                Every Screen
              </p>
              <h2 className="mt-1 font-display text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-white">
                One listening room, wherever you press play
              </h2>
            </div>

            {onOpenInstall && (
              <button
                type="button"
                onClick={onOpenInstall}
                className="inline-flex min-h-[44px] self-start sm:self-auto items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-[#D1D5DB] hover:border-white/30 hover:bg-white/[0.09] hover:text-white transition-colors"
              >
                <MonitorDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Install Desktop or Mobile App</span>
              </button>
            )}
          </div>

          <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-3 lg:gap-7">
            {SCREEN_HIGHLIGHTS.map((item) => (
              <article
                key={item.label}
                className="rounded-2xl border border-white/10 bg-white/[0.025] p-5 sm:p-6 space-y-2"
              >
                <p className="font-mono-tabular text-[11px] uppercase tracking-[0.08em] text-[#9CA3AF]">
                  {item.label}
                </p>
                <h3 className="font-display text-base font-semibold tracking-[-0.015em] text-white">
                  {item.title}
                </h3>
                <p className="text-xs leading-relaxed text-[#9CA3AF]">
                  {item.description}
                </p>
              </article>
            ))}
          </div>
        </section>

      </main>

      {/* Full Website Footer with Real Governance, Legal & Attribution Disclosures */}
      <SiteFooter
        primaryCtaLabel={primaryCtaLabel}
        onStartListening={onStartListening}
        onExploreTour={onExploreTour}
        onOpenInstall={onOpenInstall}
        onOpenFeedback={onOpenFeedback}
        onNavigateLegal={onNavigateLegal}
        isOnHomepage
      />

      {/* Compact Single-Row Mobile Sticky Thumb-Zone CTA Bar (stays within 15% mobile sticky cap) */}
      <div className="sm:hidden sticky bottom-0 left-0 right-0 z-20 px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] bg-gradient-to-t from-[#08080a] via-[#0d0d10]/95 to-transparent">
        <button
          type="button"
          onClick={onStartListening}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#070709] shadow-xl active:scale-[0.98] transition-transform whitespace-nowrap"
        >
          <span>{primaryCtaLabel}</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
});
