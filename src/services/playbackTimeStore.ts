import { useSyncExternalStore } from 'react';

type Listener = () => void;

let currentPlaybackTime = 0;
const listeners = new Set<Listener>();

export const playbackTimeStore = {
  getSnapshot(): number {
    return currentPlaybackTime;
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  set(nextSeconds: number): void {
    const safe = Number.isFinite(nextSeconds) ? Math.max(0, nextSeconds) : 0;
    if (Math.abs(safe - currentPlaybackTime) < 0.08 && !(safe === 0 && currentPlaybackTime !== 0)) {
      return;
    }
    currentPlaybackTime = safe;
    listeners.forEach((listener) => listener());
  },
  reset(seconds = 0): void {
    currentPlaybackTime = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    listeners.forEach((listener) => listener());
  },
};

export function usePlaybackTime(): number {
  return useSyncExternalStore(
    playbackTimeStore.subscribe,
    playbackTimeStore.getSnapshot,
    playbackTimeStore.getSnapshot
  );
}
