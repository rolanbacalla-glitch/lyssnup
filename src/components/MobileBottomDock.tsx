import { memo, useRef, type ReactNode } from 'react';
import {
  ArrowLeft,
  Pause,
  Play,
  Settings,
  SkipBack,
  SkipForward,
  VolumeX,
} from 'lucide-react';
import { IDLE_EMPTY_TRACK_ID } from '../data/demoLibrary';
import {
  getMobilePageTitle,
  MOBILE_DOCK_SECTIONS,
  type ActiveSectionId,
  type AnyNavTab,
} from '../navigation/sections';
import { usePlaybackTime } from '../services/playbackTimeStore';
import type { ColorPalette, Track } from '../types/media';
import { generateStationBrandArtwork } from '../utils/stationArtwork';
import { ConnectionStatusBadge } from './ConnectionStatusBadge';
import type { ConnectionActionKind, ManagedSourceBucket } from '../services/connectionStatusStore';
import { VerluneLogo } from './VerluneLogo';

interface MobileTopBarProps {
  activeTab: ActiveSectionId;
  volume?: number;
  muted?: boolean;
  onUnmute?: () => void;
  onSelectTab: (tab: AnyNavTab) => void;
  onBackFromSettings: () => void;
  onConnectionAction?: (kind: ConnectionActionKind, source?: ManagedSourceBucket) => void;
}

export const MobileTopBar = memo(function MobileTopBar({
  activeTab,
  volume = 0.8,
  muted = false,
  onUnmute,
  onSelectTab,
  onBackFromSettings,
  onConnectionAction,
}: MobileTopBarProps) {
  const isSettings = activeTab === 'settings';
  const title = getMobilePageTitle(activeTab);
  const isAppSilent = muted || volume <= 0.01;

  return (
    <header
      className="verlune-mobile-topbar sticky top-0 z-40 flex items-center justify-between gap-2 border-b border-white/10 bg-[#070709]/95 px-4 backdrop-blur-2xl"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        minHeight: 'calc(52px + env(safe-area-inset-top, 0px))',
      }}
    >
      <div className="flex min-w-0 items-center gap-2.5 h-[52px]">
        {isSettings ? (
          <button
            type="button"
            onClick={onBackFromSettings}
            aria-label="Go back"
            className="-ml-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-white/90 active:scale-95 transition-transform motion-reduce:transition-none"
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
            className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-amber-400/45 bg-amber-500/20 px-3 text-[11px] font-semibold text-amber-200 active:scale-95 transition-transform motion-reduce:transition-none"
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
          onClick={() => (isSettings ? onBackFromSettings() : onSelectTab('settings'))}
          aria-label={isSettings ? 'Close Settings' : 'Open Settings'}
          aria-pressed={isSettings}
          className={`-mr-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors active:scale-95 motion-reduce:transition-none ${
            isSettings ? 'bg-white text-[#070709]' : 'text-white/85 hover:text-white'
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
        className="verlune-scrub-fill h-full transition-[width] duration-150 motion-reduce:transition-none"
        style={{
          width: `${progressPct}%`,
          backgroundColor: accentColor,
        }}
      />
    </div>
  );
});

interface MobileBottomDockProps {
  activeTab: ActiveSectionId;
  currentTrack: Track;
  palette?: ColorPalette;
  isPlaying: boolean;
  duration: number;
  hasTrack: boolean;
  hideMiniPlayer?: boolean;
  sourceLine?: ReactNode;
  onSelectTab: (tab: AnyNavTab) => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onOpenNowPlaying: () => void;
}

export const MobileBottomDock = memo(function MobileBottomDock({
  activeTab,
  currentTrack,
  palette,
  isPlaying,
  duration,
  hasTrack,
  hideMiniPlayer = false,
  sourceLine,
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
      className="verlune-mobile-bottom-dock fixed inset-x-0 bottom-0 z-40 border-t border-white/12 bg-[#070709]/92 backdrop-blur-3xl shadow-[0_-12px_36px_rgba(0,0,0,0.6)]"
      style={{
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Docked Ambient Mini-Player */}
      {showMiniPlayer && (
        <div
          className="relative flex items-center gap-2 border-b border-white/10 px-3 py-2"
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
            aria-label={`Open Now Playing: ${displayTitle}`}
            className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 text-left active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded-xl"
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
                  <span
                    className="verlune-eq-bar w-[2px] rounded-full bg-white motion-reduce:animate-none"
                    style={{ animationDelay: '0ms' }}
                  />
                  <span
                    className="verlune-eq-bar w-[2px] rounded-full bg-white motion-reduce:animate-none"
                    style={{ animationDelay: '150ms' }}
                  />
                  <span
                    className="verlune-eq-bar w-[2px] rounded-full bg-white motion-reduce:animate-none"
                    style={{ animationDelay: '300ms' }}
                  />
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
              {sourceLine && <div className="mt-0.5 min-w-0 truncate">{sourceLine}</div>}
            </div>
          </button>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onPrev}
              aria-label={isLiveRadio ? 'Previous station' : 'Previous track'}
              className="flex h-11 w-11 items-center justify-center rounded-full text-white/80 active:scale-90 transition-transform motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <SkipBack className="h-[18px] w-[18px] fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? (isLiveRadio ? 'Stop radio' : 'Pause') : 'Play'}
              className="flex h-11 w-11 items-center justify-center rounded-full text-white active:scale-90 transition-transform motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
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
              className="flex h-11 w-11 items-center justify-center rounded-full text-white/80 active:scale-90 transition-transform motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <SkipForward className="h-[18px] w-[18px] fill-current" />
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

      {/* 5-Tab Thumb Navigation Bar: Home, Collection, Radio, Spoken word, Search */}
      <nav
        aria-label="Mobile navigation"
        className="grid grid-cols-5 items-center min-h-[60px] px-1"
      >
        {MOBILE_DOCK_SECTIONS.map((tab) => {
          const Icon = tab.icon;
          const isActive =
            activeTab === tab.id || (activeTab === 'mixes' && tab.id === 'library');
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`verlune-mobile-nav-btn relative flex min-h-[44px] min-w-[44px] h-[60px] flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 transition-colors active:scale-95 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80 ${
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
                className={`verlune-mobile-nav-pill inline-flex h-7 w-11 items-center justify-center rounded-full transition-all motion-reduce:transition-none ${
                  isActive ? 'verlune-mobile-nav-pill-active' : ''
                }`}
              >
                <Icon
                  className={`h-[19px] w-[19px] shrink-0 ${isActive ? 'stroke-[2.25]' : 'stroke-[1.7]'}`}
                />
              </span>
              <span
                className={`max-w-full truncate text-[10.5px] leading-tight tracking-[-0.01em] ${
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
