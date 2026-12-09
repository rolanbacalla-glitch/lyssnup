import { useCallback, useEffect, useRef, useState } from 'react';

export type SleepTimerMode = 'off' | '15m' | '30m' | '45m' | '60m' | 'end-of-track';

export interface UseSleepTimerOptions {
  isPlaying: boolean;
  onFadeVolume: (volume: number) => void;
  onPause: () => void;
}

export interface UseSleepTimerReturn {
  mode: SleepTimerMode;
  setMode: (mode: SleepTimerMode) => void;
  remainingSeconds: number | null;
  notifyTrackEnded: () => void;
}

const TIMED_MODE_SECONDS: Record<Exclude<SleepTimerMode, 'off' | 'end-of-track'>, number> = {
  '15m': 15 * 60,
  '30m': 30 * 60,
  '45m': 45 * 60,
  '60m': 60 * 60,
};

const FADE_DURATION_SECONDS = 5;
const FADE_STEP_MS = 100;

export function useSleepTimer({
  isPlaying,
  onFadeVolume,
  onPause,
}: UseSleepTimerOptions): UseSleepTimerReturn {
  const [mode, setModeState] = useState<SleepTimerMode>('off');
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  const onFadeVolumeRef = useRef(onFadeVolume);
  const onPauseRef = useRef(onPause);
  onFadeVolumeRef.current = onFadeVolume;
  onPauseRef.current = onPause;

  const isFadingRef = useRef(false);

  const setMode = useCallback((nextMode: SleepTimerMode) => {
    if (isFadingRef.current) {
      isFadingRef.current = false;
      onFadeVolumeRef.current(1);
    }

    setModeState(nextMode);
    if (nextMode === 'off' || nextMode === 'end-of-track') {
      setRemainingSeconds(null);
    } else {
      setRemainingSeconds(TIMED_MODE_SECONDS[nextMode]);
    }
  }, []);

  const notifyTrackEnded = useCallback(() => {
    if (mode === 'end-of-track') {
      onPauseRef.current();
      setModeState('off');
      setRemainingSeconds(null);
    }
  }, [mode]);

  // Countdown tick (1s) while playing in a timed mode
  useEffect(() => {
    if (!isPlaying || mode === 'off' || mode === 'end-of-track') {
      return;
    }

    const intervalId = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [isPlaying, mode]);

  // Smooth volume fade during the final 5 seconds, then pause and reset
  useEffect(() => {
    if (mode === 'off' || mode === 'end-of-track' || remainingSeconds === null) {
      return;
    }

    if (remainingSeconds === 0) {
      isFadingRef.current = false;
      onFadeVolumeRef.current(0);
      onPauseRef.current();
      setModeState('off');
      setRemainingSeconds(null);
      return;
    }

    if (!isPlaying || remainingSeconds > FADE_DURATION_SECONDS) {
      return;
    }

    isFadingRef.current = true;
    const startVolume = remainingSeconds / FADE_DURATION_SECONDS;
    const endVolume = Math.max(0, (remainingSeconds - 1) / FADE_DURATION_SECONDS);
    const totalSteps = 1000 / FADE_STEP_MS;
    let step = 0;

    onFadeVolumeRef.current(startVolume);

    const fadeId = window.setInterval(() => {
      step += 1;
      const progress = Math.min(1, step / totalSteps);
      const volume = startVolume + (endVolume - startVolume) * progress;
      onFadeVolumeRef.current(Math.max(0, Math.min(1, volume)));
      if (step >= totalSteps) {
        window.clearInterval(fadeId);
      }
    }, FADE_STEP_MS);

    return () => window.clearInterval(fadeId);
  }, [isPlaying, mode, remainingSeconds]);

  return {
    mode,
    setMode,
    remainingSeconds,
    notifyTrackEnded,
  };
}
