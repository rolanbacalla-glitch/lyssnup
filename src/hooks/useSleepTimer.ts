import { useCallback, useEffect, useState } from 'react';

export type SleepTimerMode = 'off' | 'countdown' | 'end-of-track';

export interface UseSleepTimerOptions {
  isPlaying: boolean;
  currentTrackId: string;
  onExpire: () => void;
  showToast: (msg: string) => void;
}

export const SLEEP_TIMER_PRESET_MINUTES = [10, 15, 30, 45, 60] as const;

export function formatSleepCountdown(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function useSleepTimer({
  isPlaying,
  currentTrackId,
  onExpire,
  showToast,
}: UseSleepTimerOptions) {
  const [mode, setMode] = useState<SleepTimerMode>('off');
  const [endTimestampMs, setEndTimestampMs] = useState<number | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [boundTrackId, setBoundTrackId] = useState<string | null>(null);

  const cancelSleepTimer = useCallback(
    (silent = false) => {
      setMode('off');
      setEndTimestampMs(null);
      setRemainingSeconds(0);
      setBoundTrackId(null);
      if (!silent) {
        showToast('Sleep timer cancelled.');
      }
    },
    [showToast]
  );

  const setSleepTimerMinutes = useCallback(
    (minutes: number) => {
      if (!Number.isFinite(minutes) || minutes <= 0) {
        cancelSleepTimer(false);
        return;
      }
      const targetMs = Date.now() + minutes * 60 * 1000;
      setMode('countdown');
      setEndTimestampMs(targetMs);
      setRemainingSeconds(minutes * 60);
      setBoundTrackId(null);
      showToast(`Sleep timer set for ${minutes} min.`);
    },
    [cancelSleepTimer, showToast]
  );

  const setSleepTimerEndOfTrack = useCallback(() => {
    setMode('end-of-track');
    setEndTimestampMs(null);
    setRemainingSeconds(0);
    setBoundTrackId(currentTrackId);
    showToast('Sleep timer set for end of current episode/track.');
  }, [currentTrackId, showToast]);

  // Countdown tick
  useEffect(() => {
    if (mode !== 'countdown' || !endTimestampMs) return;

    const tick = () => {
      const diffSec = Math.ceil((endTimestampMs - Date.now()) / 1000);
      if (diffSec <= 0) {
        setMode('off');
        setEndTimestampMs(null);
        setRemainingSeconds(0);
        onExpire();
        showToast('Sleep timer finished — playback paused.');
      } else {
        setRemainingSeconds(diffSec);
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [endTimestampMs, mode, onExpire, showToast]);

  // End-of-track watcher: pause when track changes after finishing
  useEffect(() => {
    if (mode !== 'end-of-track' || !boundTrackId) return;
    if (currentTrackId && currentTrackId !== boundTrackId && isPlaying) {
      setMode('off');
      setBoundTrackId(null);
      onExpire();
      showToast('Sleep timer finished at end of episode.');
    }
  }, [boundTrackId, currentTrackId, isPlaying, mode, onExpire, showToast]);

  const activeLabel =
    mode === 'countdown'
      ? formatSleepCountdown(remainingSeconds)
      : mode === 'end-of-track'
        ? 'End of track'
        : null;

  return {
    sleepTimerMode: mode,
    sleepRemainingSeconds: remainingSeconds,
    sleepTimerLabel: activeLabel,
    setSleepTimerMinutes,
    setSleepTimerEndOfTrack,
    cancelSleepTimer,
  };
}
