import { memo, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  CarFront,
  Check,
  Disc3,
  Maximize2,
  MonitorDown,
  Palette,
  Podcast,
  Radio,
  Share2,
  X,
} from 'lucide-react';
import type { NavTab } from '../types/media';

export interface LaunchWalkthroughModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTab: (tab: NavTab) => void;
  onOpenKiosk: () => void;
  onOpenCarMode: () => void;
  onApplyFeaturedPreset: (presetId: string) => void;
  onSelectCuratedRadioPack: (packId: string) => void;
  onCopyCurrentPresetUrl: () => void;
}

interface WalkthroughStep {
  number: string;
  kicker: string;
  title: string;
  summary: string;
  highlights: string[];
  actionLabel: string;
  secondaryLabel?: string;
  icon: typeof Disc3;
}

const WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    number: '01',
    kicker: 'Spatial Vinyl & Hi-Res Audio',
    title: 'Tactile turntables with live sonic metering.',
    summary:
      'Spin lossless FLAC, WAV, ALAC, and MP3 folders directly through Web Audio DSP with zero browser clutter. Switch between Direct-Drive and Studio plinths, 10-band parametric EQ, synced lyrics, and calibrated analog VU needles.',
    highlights: [
      'Local library folders reconnect in one tap via persistent folder handles',
      'Pin favorite albums offline with a live storage meter in your Library',
      'Direct USB DAC output selection, AirPlay 2, Chromecast, and UPnP/DLNA',
    ],
    actionLabel: 'Open Now Playing Stage',
    secondaryLabel: 'Try Tokyo Listening Bar Rig',
    icon: Disc3,
  },
  {
    number: '02',
    kicker: 'Curated Global Radio',
    title: '40,000+ live stations and editorial starter packs.',
    summary:
      'Tune straight into high-bitrate broadcasts across the world with real-time now-playing track enrichment. Start instantly with curated collections like Late Night Jazz, Ambient Focus, and Tokyo FM.',
    highlights: [
      'Filter by country, bitrate, codec, and trending stations',
      'One-click Curated Radio Packs for jazz, ambient focus, Tokyo FM, and classical',
      'Press ⌘K anytime to search stations, albums, and audio outputs instantly',
    ],
    actionLabel: 'Tune Late Night Jazz Pack',
    secondaryLabel: 'Browse All Radio',
    icon: Radio,
  },
  {
    number: '03',
    kicker: 'Spoken Word & Self-Hosted Books',
    title: 'Podcasts, chaptered M4B audiobooks, and Audiobookshelf.',
    summary:
      'Expand beyond music with RSS podcast subscriptions, free LibriVox and Internet Archive audiobooks, native local .m4b chapter markers, and direct Audiobookshelf REST API sync.',
    highlights: [
      'Variable speed (0.8× to 2.0×) automatically scoped to spoken word only',
      'Per-episode resume positions, -15s / +30s skip, and Sleep Timer countdown',
      'Audiobookshelf API tokens stay strictly in server memory during your session',
    ],
    actionLabel: 'Open Podcasts & Books',
    icon: Podcast,
  },
  {
    number: '04',
    kicker: 'Second-Screen & Driving Modes',
    title: 'Living-Room Kiosk and high-contrast Car Mode.',
    summary:
      'Turn any desk monitor or TV into an ambient Hi-Fi stage with Living-Room Kiosk Mode (press F), or switch to oversized high-contrast Car Mode with screen wake lock and steering-wheel skip controls.',
    highlights: [
      'Kiosk Mode pairs spinning vinyl, analog VU meters, and synced lyrics full-screen',
      'Car Mode keeps controls effortless to tap with -15s / +30s and MediaSession sync',
      'Full keyboard shortcut overlay available anytime via the ? key',
    ],
    actionLabel: 'Preview Living-Room Kiosk',
    secondaryLabel: 'Preview Car Mode',
    icon: Maximize2,
  },
  {
    number: '05',
    kicker: 'Shareable Rigs & Desktop App',
    title: 'Share your exact deck setup or install natively.',
    summary:
      'Every combination of theme, turntable model, plinth finish, and visualizer generates a clean shareable link. Install Verlune as a standalone PWA or build the signed Electron desktop app with global media keys and tray mini-player.',
    highlights: [
      'Copy a single URL to share your custom theme, vinyl deck, and visualizer rig',
      'Signed Electron wrapper supports global media keys, tray controls & local bridge',
      'PWA install works on macOS, Windows, Linux, iOS, and Android with offline shell',
    ],
    actionLabel: 'Copy My Rig Share Link',
    secondaryLabel: 'Open Install & Desktop Hub',
    icon: Share2,
  },
];

export const LaunchWalkthroughModal = memo(function LaunchWalkthroughModal({
  isOpen,
  onClose,
  onSelectTab,
  onOpenKiosk,
  onOpenCarMode,
  onApplyFeaturedPreset,
  onSelectCuratedRadioPack,
  onCopyCurrentPresetUrl,
}: LaunchWalkthroughModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (isOpen) {
      setStepIndex(0);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
      } else if (e.key === 'ArrowRight') {
        setStepIndex((prev) => Math.min(WALKTHROUGH_STEPS.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const step = WALKTHROUGH_STEPS[stepIndex];
  const StepIcon = step.icon;

  const handlePrimaryAction = () => {
    if (stepIndex === 0) {
      onSelectTab('listen-now');
      onClose();
    } else if (stepIndex === 1) {
      onSelectCuratedRadioPack('late-night-jazz');
      onClose();
    } else if (stepIndex === 2) {
      onSelectTab('podcasts');
      onClose();
    } else if (stepIndex === 3) {
      onClose();
      onOpenKiosk();
    } else if (stepIndex === 4) {
      onCopyCurrentPresetUrl();
    }
  };

  const handleSecondaryAction = () => {
    if (stepIndex === 0) {
      onApplyFeaturedPreset('tokyo-listening-bar');
    } else if (stepIndex === 1) {
      onSelectTab('live-radio');
      onClose();
    } else if (stepIndex === 3) {
      onClose();
      onOpenCarMode();
    } else if (stepIndex === 4) {
      onSelectTab('install');
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-[75] flex items-center justify-center p-4 sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <div
            className="verlune-modal-backdrop absolute inset-0 bg-black/75 backdrop-blur-md"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="verlune-walkthrough-title"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="tvos-glass-elevated relative z-10 w-full max-w-2xl overflow-hidden rounded-3xl border border-white/15 bg-[#0b0c10]/95 text-white shadow-2xl"
          >
            {/* Header Strip */}
            <div className="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
              <div className="flex items-center gap-2.5 text-xs text-[#9CA3AF]">
                <span className="font-mono-tabular text-white font-semibold">
                  {step.number} / 0{WALKTHROUGH_STEPS.length}
                </span>
                <span aria-hidden="true">·</span>
                <span>Interactive Product Walkthrough</span>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close walkthrough"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-white/80 hover:bg-white/15 hover:text-white transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Step Navigation Rail */}
            <div className="grid grid-cols-5 gap-1.5 border-b border-white/10 px-6 py-3 bg-white/[0.02]">
              {WALKTHROUGH_STEPS.map((s, idx) => {
                const active = idx === stepIndex;
                return (
                  <button
                    key={s.number}
                    type="button"
                    onClick={() => setStepIndex(idx)}
                    className={`rounded-lg px-2 py-1.5 text-left transition-colors ${
                      active
                        ? 'bg-white text-[#070709]'
                        : 'bg-white/[0.04] text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <div className="font-mono-tabular text-[11px] font-semibold leading-none">
                      {s.number}
                    </div>
                    <div className="mt-1 truncate text-[11px] font-medium leading-tight">
                      {s.kicker.split(' ')[0]}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Step Body */}
            <div className="p-6 sm:p-7 space-y-6">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-medium text-[#9CA3AF]">
                  <StepIcon className="h-4 w-4 text-white/85" aria-hidden="true" />
                  <span>{step.kicker}</span>
                </div>

                <h2
                  id="verlune-walkthrough-title"
                  className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white text-balance leading-tight"
                >
                  {step.title}
                </h2>

                <p className="text-sm leading-relaxed text-[#D1D5DB] max-w-[62ch]">
                  {step.summary}
                </p>
              </div>

              <ul className="space-y-2.5 border-t border-white/10 pt-5">
                {step.highlights.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2.5 text-sm text-[#E5E7EB] leading-relaxed"
                  >
                    <Check className="h-4 w-4 shrink-0 text-white/75 mt-0.5" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              {/* Interactive Live Try Buttons */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handlePrimaryAction}
                  className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{step.actionLabel}</span>
                </button>

                {step.secondaryLabel && (
                  <button
                    type="button"
                    onClick={handleSecondaryAction}
                    className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2.5 text-xs sm:text-sm font-medium text-white hover:bg-white/[0.12] transition-colors whitespace-nowrap shrink-0"
                  >
                    {stepIndex === 0 && <Palette className="h-3.5 w-3.5" aria-hidden="true" />}
                    {stepIndex === 3 && <CarFront className="h-3.5 w-3.5" aria-hidden="true" />}
                    {stepIndex === 4 && <MonitorDown className="h-3.5 w-3.5" aria-hidden="true" />}
                    <span>{step.secondaryLabel}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Footer Controls */}
            <div className="flex items-center justify-between gap-3 border-t border-white/10 px-6 py-4 bg-black/25">
              <button
                type="button"
                disabled={stepIndex === 0}
                onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-medium text-white hover:bg-white/12 disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </button>

              {stepIndex < WALKTHROUGH_STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    setStepIndex((prev) => Math.min(WALKTHROUGH_STEPS.length - 1, prev + 1))
                  }
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
                >
                  <span>Next Step</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Start Listening</span>
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
