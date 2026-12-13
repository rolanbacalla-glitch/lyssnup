import { memo, useRef } from 'react';
import {
  ArrowLeft,
  Disc3,
  Library,
  Pause,
  Play,
  Podcast,
  Radio,
  Settings,
  SkipForward,
  VolumeX,
} from 'lucide-react';
import { IDLE_EMPTY_TRACK_ID } from '../data/demoLibrary';
import { usePlaybackTime } from '../services/playbackTimeStore';
import type { ColorPalette, NavTab, Track } from '../types/media';
import { generateStationBrandArtwork } from '../utils/stationArtwork';
import { ConnectionStatusBadge } from './ConnectionStatusBadge';
import type { ConnectionActionKind, ManagedSourceBucket } from '../services/connectionStatusStore';
import { VerluneLogo } from './VerluneLogo';

interface MobileTopBarProps {
  activeTab: NavTab;
  volume?: number;
  muted?: boolean;
  onUnmute?: () => void;
  onSelectTab: (tab: NavTab) => void;
  onBackFromSettings: () => void;
  onConnectionAction?: (kind: ConnectionActionKind, source?: ManagedSourceBucket) => void;
}

const MOBILE_PAGE_TITLES: Record<NavTab, string> = {
  'listen-now': 'Verlune',
  'live-radio': 'Live Radio',
  podcasts: 'Podcasts & Books',
  library: 'Library',
  streaming: 'Sources',
  upnp: 'Sources',
  install: 'Install App',
  settings: 'Settings',
};

export const MobileTopBar = memo(function MobileTopBar({
  activeTab,
  volume = 0.8,
  muted = false,
  onUnmute,
  onSelectTab,
  onBackFromSettings,
  onConnectionAction,
}: MobileTopBarProps) {
  const isSettingsOrInstall = activeTab === 'settings' || activeTab === 'install';
  const title = MOBILE_PAGE_TITLES[activeTab] || 'Verlune';
  const isAppSilent = muted || volume <= 0.01;

  return (
    <header
      className="verlune-mobile-topbar sm:hidden sticky top-0 z-40 flex items-center justify-between gap-2 border-b border-white/10 bg-[#070709]/95 px-4 backdrop-blur-2xl"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        minHeight: 'calc(52px + env(safe-area-inset-top, 0px))',
      }}
    >
      <div className="flex min-w-0 items-center gap-2.5 h-[52px]">
        {isSettingsOrInstall ? (
          <button
            type="button"
            onClick={onBackFromSettings}
            aria-label="Go back"
            className="-ml-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-white/90 active:scale-95 transition-transform"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        ) : title === 'Verlune' ? (
          <>
            <VerluneLogo variant="wordmark" className="h-8 shrink-0" />
            <span className="sr-only">Verlune</span>
          </>
        ) : (
          <>
            <VerluneLogo variant="mark" className="h-7 w-7 shrink-0" />
            <span className="font-display text-base font-bold tracking-[-0.02em] text-white truncate">
              {title}
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {isAppSilent && onUnmute && (
          <button
            type="button"
            onClick={onUnmute}
            aria-label="App is muted — tap to unmute"
            className="inline-flex h-8 items-center gap-1 rounded-full border border-amber-400/45 bg-amber-500/20 px-2.5 text-[11px] font-semibold text-amber-200 active:scale-95 transition-transform"
          >
            <VolumeX className="h-3.5 w-3.5 shrink-0" />
            <span>Unmute</span>
          </button>
        )}
        <ConnectionStatusBadge
          variant="mobile-bar"
          volume={volume}
          muted={muted}
          onUnmute={onUnmute}
          onAction={onConnectionAction}
        />

        <button
          type="button"
          onClick={() => (activeTab === 'settings' ? onBackFromSettings() : onSelectTab('settings'))}
          aria-label={activeTab === 'settings' ? 'Close Settings' : 'Open Settings'}
          aria-pressed={activeTab === 'settings'}
          className={`-mr-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors active:scale-95 ${
            activeTab === 'settings'
              ? 'bg-white text-[#070709]'
              : 'text-white/85 hover:text-white'
          }`}
        >
          <Settings className="h-5 w-5 stroke-[1.85]" />
        </button>
      </div>
    </header>
  );
});

const MobileMiniProgressLine = memo(function MobileMiniProgressLine({
  duration,
  fallbackDuration,
  accentColor,
}: {
  duration: number;
  fallbackDuration: number;
  accentColor: string;
}) {
  const currentTime = usePlaybackTime();
  const safeDuration = Math.max(1, duration || fallbackDuration);
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));

  return (
    <div
      aria-hidden="true"
      className="verlune-scrub-track pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white/10 overflow-hidden"
    >
      <div
        className="verlune-scrub-fill h-full transition-[width] duration-150"
        style={{
          width: `${progressPct}%`,
          backgroundColor: accentColor,
        }}
      />
    </div>
  );
});

interface MobileBottomDockProps {
  activeTab: NavTab;
  currentTrack: Track;
  palette?: ColorPalette;
  isPlaying: boolean;
  duration: number;
  hasTrack: boolean;
  hideMiniPlayer?: boolean;
  onSelectTab: (tab: NavTab) => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onOpenNowPlaying: () => void;
}

const MOBILE_TABS: {
  id: 'listen-now' | 'live-radio' | 'podcasts' | 'library';
  label: string;
  icon: typeof Disc3;
  matchTabs: NavTab[];
}[] = [
  { id: 'listen-now', label: 'Home', icon: Disc3, matchTabs: ['listen-now'] },
  { id: 'live-radio', label: 'Radio', icon: Radio, matchTabs: ['live-radio'] },
  { id: 'podcasts', label: 'Podcasts', icon: Podcast, matchTabs: ['podcasts'] },
  { id: 'library', label: 'Library', icon: Library, matchTabs: ['library'] },
];

export const MobileBottomDock = memo(function MobileBottomDock({
  activeTab,
  currentTrack,
  palette,
  isPlaying,
  duration,
  hasTrack,
  hideMiniPlayer = false,
  onSelectTab,
  onTogglePlay,
  onNext,
  onPrev,
  onOpenNowPlaying,
}: MobileBottomDockProps) {
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const showMiniPlayer =
    !hideMiniPlayer && hasTrack && currentTrack.id !== IDLE_EMPTY_TRACK_ID;

  const isLiveRadio = Boolean(currentTrack.isLiveRadio || currentTrack.source === 'radio');
  const stationName = currentTrack.radioStation?.name || currentTrack.title;
  const displayTitle = isLiveRadio
    ? currentTrack.liveTrackTitle || currentTrack.liveShowName || stationName
    : currentTrack.title;
  const displaySubtitle = isLiveRadio
    ? currentTrack.liveTrackArtist
      ? `${currentTrack.liveTrackArtist} · ${stationName}`
      : stationName
    : currentTrack.artist;

  const accentHex = palette?.primary || currentTrack.palette?.primary || '#ffffff';

  return (
    <div
      className="verlune-mobile-bottom-dock sm:hidden fixed inset-x-0 bottom-0 z-40 border-t border-white/12 bg-[#070709]/92 backdrop-blur-3xl shadow-[0_-12px_36px_rgba(0,0,0,0.6)]"
      style={{
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Docked Ambient Mini-Player */}
      {showMiniPlayer && (
        <div
          className="relative flex items-center gap-2.5 border-b border-white/10 px-3 py-2"
          style={{
            borderTopColor: `${accentHex}55`,
            backgroundImage: `linear-gradient(90deg, ${accentHex}18 0%, transparent 55%)`,
          }}
        >
          <button
            type="button"
            onClick={onOpenNowPlaying}
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (t) swipeStartRef.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchEnd={(e) => {
              const start = swipeStartRef.current;
              swipeStartRef.current = null;
              const t = e.changedTouches[0];
              if (!start || !t) return;
              const dx = t.clientX - start.x;
              const dy = t.clientY - start.y;
              if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                if (dx < 0) onNext();
                else onPrev();
              } else if (dy < -42 && Math.abs(dy) > Math.abs(dx) * 1.3) {
                onOpenNowPlaying();
              }
            }}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left active:opacity-80 focus-visible:outline-none"
          >
            <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-black/30">
              <img
                key={currentTrack.coverUrl}
                src={currentTrack.coverUrl}
                alt={displayTitle}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  if (!isLiveRadio || e.currentTarget.dataset.fallbackApplied) return;
                  e.currentTarget.dataset.fallbackApplied = '1';
                  e.currentTarget.src = generateStationBrandArtwork(
                    stationName,
                    currentTrack.radioStation?.countrycode || currentTrack.countryCode,
                    currentTrack.radioStation?.tags
                  );
                }}
                className="h-full w-full object-cover"
              />
              {isPlaying && (
                <span
                  aria-hidden="true"
                  className="verlune-cover-overlay absolute inset-x-0 bottom-0 flex h-3.5 items-end justify-center gap-[2px] bg-gradient-to-t from-black/80 to-transparent pb-0.5"
                >
                  <span className="verlune-eq-bar w-[2px] rounded-full bg-white" style={{ animationDelay: '0ms' }} />
                  <span className="verlune-eq-bar w-[2px] rounded-full bg-white" style={{ animationDelay: '150ms' }} />
                  <span className="verlune-eq-bar w-[2px] rounded-full bg-white" style={{ animationDelay: '300ms' }} />
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="font-display text-[13px] font-semibold text-white truncate leading-tight">
                {displayTitle}
              </p>
              <p className="mt-0.5 text-[11px] text-[#9CA3AF] truncate leading-tight">
                {isLiveRadio
                  ? `${isPlaying ? 'LIVE' : 'PAUSED'} · ${displaySubtitle}`
                  : displaySubtitle}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? (isLiveRadio ? 'Stop radio' : 'Pause') : 'Play'}
              className="flex h-11 w-11 items-center justify-center rounded-full text-white active:scale-90 transition-transform"
            >
              {isPlaying ? (
                <Pause className="h-5 w-5 fill-current" />
              ) : (
                <Play className="h-5 w-5 translate-x-[1px] fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label={isLiveRadio ? 'Next station' : 'Next track'}
              className="flex h-11 w-11 items-center justify-center rounded-full text-white/80 active:scale-90 transition-transform"
            >
              <SkipForward className="h-5 w-5 fill-current" />
            </button>
          </div>

          {!isLiveRadio && (
            <MobileMiniProgressLine
              duration={duration}
              fallbackDuration={currentTrack.duration}
              accentColor={accentHex}
            />
          )}
        </div>
      )}

      {/* Clean 4-Tab Thumb Navigation Bar */}
      <nav aria-label="Mobile navigation" className="grid grid-cols-4 items-center h-[60px] px-2">
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.matchTabs.includes(activeTab);
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`verlune-mobile-nav-btn relative flex h-full flex-col items-center justify-center gap-0.5 rounded-xl transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80 ${
                isActive ? 'verlune-mobile-nav-btn-active text-white' : 'text-[#A3ABB8]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="verlune-mobile-nav-indicator pointer-events-none absolute top-0 left-1/2 h-[2.5px] w-7 -translate-x-1/2 rounded-full"
                />
              )}
              <span
                className={`verlune-mobile-nav-pill inline-flex h-7 w-12 items-center justify-center rounded-full transition-all ${
                  isActive ? 'verlune-mobile-nav-pill-active' : ''
                }`}
              >
                <Icon
                  className={`h-[19px] w-[19px] shrink-0 ${isActive ? 'stroke-[2.25]' : 'stroke-[1.7]'}`}
                />
              </span>
              <span
                className={`text-[11px] leading-none tracking-[-0.01em] ${
                  isActive ? 'font-semibold' : 'font-medium'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
});
