import { memo, useCallback, useEffect, useState } from 'react';
import { BookOpen, Headphones, Podcast } from 'lucide-react';
import type { SleepTimerMode } from '../hooks/useSleepTimer';
import {
  getPinnedOfflineRecords,
  pinTrackOffline,
  unpinTrackOffline,
} from '../services/offlineCacheService';
import {
  loadSpokenResumeMap,
  setSpokenItemCompleted,
  type AudiobookshelfSession,
  type SpokenResumeEntry,
} from '../services/spokenWordService';
import type { Track } from '../types/media';
import { SpokenWordControlBar } from './SpokenWordControlBar';
import { BooksTabView } from './spoken/BooksTabView';
import { PodcastsTabView } from './spoken/PodcastsTabView';

export type SpokenWordTab = 'podcasts' | 'books';

export interface SpokenWordHubViewProps {
  currentTrack: Track;
  catalogTracks: Track[];
  playbackSpeed: number;
  sleepTimerMode: SleepTimerMode;
  sleepTimerLabel: string | null;
  absSession: AudiobookshelfSession | null;
  onAbsSessionChange: (session: AudiobookshelfSession | null) => void;
  onChangePlaybackSpeed: (rate: number) => void;
  onSkipBackward: (seconds?: number) => void;
  onSkipForward: (seconds?: number) => void;
  onSeek: (seconds: number) => void;
  onSetSleepTimerMinutes: (minutes: number) => void;
  onSetSleepTimerEndOfTrack: () => void;
  onCancelSleepTimer: () => void;
  onPlayTrack: (track: Track, seekStart?: number) => void;
  onPlayAlbum: (tracks: Track[], startIndex?: number) => void;
  onAddToQueue: (track: Track) => void;
  onTriggerFilePicker: () => void;
  showToast: (msg: string) => void;
  isFavoriteTrack?: (track: Track) => boolean;
  onToggleFavoriteTrack?: (track: Track) => void;
  /** Optional starting tab inside Spoken word ('podcasts' | 'books') */
  initialTab?: SpokenWordTab;
}

export const SpokenWordHubView = memo(function SpokenWordHubView({
  currentTrack,
  catalogTracks,
  playbackSpeed,
  sleepTimerMode,
  sleepTimerLabel,
  absSession,
  onAbsSessionChange,
  onChangePlaybackSpeed,
  onSkipBackward,
  onSkipForward,
  onSeek,
  onSetSleepTimerMinutes,
  onSetSleepTimerEndOfTrack,
  onCancelSleepTimer,
  onPlayTrack,
  onPlayAlbum,
  onAddToQueue,
  onTriggerFilePicker,
  showToast,
  isFavoriteTrack,
  onToggleFavoriteTrack,
  initialTab = 'podcasts',
}: SpokenWordHubViewProps) {
  const [activeTab, setActiveTab] = useState<SpokenWordTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Resume map refreshed on mount, track changes & tab switches
  const [resumeMap, setResumeMap] = useState<Record<string, SpokenResumeEntry>>(() =>
    loadSpokenResumeMap()
  );

  useEffect(() => {
    setResumeMap(loadSpokenResumeMap());
  }, [currentTrack.id, activeTab]);

  // Offline download state (backed by Cache Storage via offlineCacheService)
  const [downloadedIds, setDownloadedIds] = useState<Set<string>>(
    () => new Set(getPinnedOfflineRecords().map((r) => r.trackId))
  );
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(() => new Set());

  const handleToggleDownloadTrack = useCallback(
    async (track: Track) => {
      if (downloadedIds.has(track.id)) {
        const removed = await unpinTrackOffline(track.id);
        if (removed) {
          setDownloadedIds((prev) => {
            const next = new Set(prev);
            next.delete(track.id);
            return next;
          });
          showToast(`Removed download for "${track.title}".`);
        }
        return;
      }

      setDownloadingIds((prev) => new Set(prev).add(track.id));
      try {
        const res = await pinTrackOffline(track);
        if (res.ok) {
          setDownloadedIds((prev) => new Set(prev).add(track.id));
          showToast(`Downloaded "${track.title}" for offline listening.`);
        } else {
          showToast(res.error || 'Unable to download episode for offline listening.');
        }
      } finally {
        setDownloadingIds((prev) => {
          const next = new Set(prev);
          next.delete(track.id);
          return next;
        });
      }
    },
    [downloadedIds, showToast]
  );

  const handleTogglePlayedItem = useCallback(
    (trackId: string, duration: number, currentlyCompleted: boolean) => {
      const updated = setSpokenItemCompleted(trackId, !currentlyCompleted, duration);
      setResumeMap(updated);
      showToast(currentlyCompleted ? 'Marked as unplayed.' : 'Marked as played.');
    },
    [showToast]
  );

  const isPlayingSpokenWord =
    currentTrack.source === 'podcast' ||
    currentTrack.source === 'audiobook' ||
    Boolean(currentTrack.isSpokenWord);

  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6 pt-5 sm:pt-6 pb-10 sm:pb-12 space-y-6">
      {/* Header + Two-Tab Switcher (Podcasts · Books) */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-3xl font-bold tracking-[-0.02em] text-white text-balance">
            Spoken word
          </h1>
          <p className="hidden sm:block mt-1 max-w-2xl text-sm text-[#9CA3AF]">
            Catch up on new podcast episodes from shows you follow, or pick up your current audiobook right where you left off.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Spoken word sections"
          className="flex items-center gap-1.5 rounded-full bg-white/[0.05] border border-white/12 p-1 w-fit max-w-full"
        >
          {(
            [
              { id: 'podcasts', label: 'Podcasts', icon: Podcast },
              { id: 'books', label: 'Books', icon: BookOpen },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-[#070709]'
                    : 'text-[#D1D5DB] hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Spoken Word Controls Strip (Speed, -15s/+30s, Sleep Timer, Chapters) */}
      <div className="relative z-20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 tvos-glass rounded-2xl border border-white/15 px-4 py-3">
        <div className="min-w-0 flex items-center gap-3">
          <Headphones className="h-4 w-4 shrink-0 text-white/80" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">
              {isPlayingSpokenWord ? currentTrack.title : 'Spoken word playback'}
            </p>
            <p className="text-[11px] text-[#9CA3AF] truncate">
              {isPlayingSpokenWord
                ? `${currentTrack.album} · ${currentTrack.artist}`
                : 'Speed applies to podcasts and books · Sleep timer works everywhere'}
            </p>
          </div>
        </div>

        <SpokenWordControlBar
          compact
          alwaysShowSpeed
          menuDirection="down"
          currentTrack={currentTrack}
          playbackSpeed={playbackSpeed}
          onChangePlaybackSpeed={onChangePlaybackSpeed}
          onSkipBackward={onSkipBackward}
          onSkipForward={onSkipForward}
          onSeek={onSeek}
          sleepTimerMode={sleepTimerMode}
          sleepTimerLabel={sleepTimerLabel}
          onSetSleepTimerMinutes={onSetSleepTimerMinutes}
          onSetSleepTimerEndOfTrack={onSetSleepTimerEndOfTrack}
          onCancelSleepTimer={onCancelSleepTimer}
        />
      </div>

      {/* Active Tab Content */}
      {activeTab === 'podcasts' ? (
        <PodcastsTabView
          currentTrack={currentTrack}
          resumeMap={resumeMap}
          downloadedIds={downloadedIds}
          downloadingIds={downloadingIds}
          onPlayTrack={onPlayTrack}
          onAddToQueue={onAddToQueue}
          onToggleDownloadTrack={(track) => void handleToggleDownloadTrack(track)}
          onTogglePlayedItem={handleTogglePlayedItem}
          showToast={showToast}
          isFavoriteTrack={isFavoriteTrack}
          onToggleFavoriteTrack={onToggleFavoriteTrack}
        />
      ) : (
        <BooksTabView
          currentTrack={currentTrack}
          catalogTracks={catalogTracks}
          resumeMap={resumeMap}
          downloadedIds={downloadedIds}
          absSession={absSession}
          onAbsSessionChange={onAbsSessionChange}
          onPlayTrack={onPlayTrack}
          onPlayAlbum={onPlayAlbum}
          onTriggerFilePicker={onTriggerFilePicker}
          showToast={showToast}
          isFavoriteTrack={isFavoriteTrack}
          onToggleFavoriteTrack={onToggleFavoriteTrack}
        />
      )}
    </div>
  );
});
