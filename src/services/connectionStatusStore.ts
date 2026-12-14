import { useSyncExternalStore } from 'react';
import type { AudioSourceType } from '../types/media';

export type ConnectionPhase =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'buffering'
  | 'retrying'
  | 'lost-connection'
  | 'no-credentials'
  | 'auth-expired'
  | 'no-device'
  | 'audio-blocked'
  | 'error';

export type ConnectionActionKind =
  | 'retry'
  | 'sign-in-spotify'
  | 'unlock-audio'
  | 'select-output'
  | 'open-source';

export interface ConnectionAction {
  kind: ConnectionActionKind;
  label: string;
}

export type ManagedSourceBucket =
  | 'radio'
  | 'spotify'
  | 'local'
  | 'mixcloud'
  | 'soundcloud'
  | 'youtube-music'
  | 'upnp';

export interface SourceHealthSnapshot {
  source: ManagedSourceBucket;
  title: string;
  phase: ConnectionPhase;
  label: string;
  detail: string;
  outputTarget?: string;
  isRemoteOutput?: boolean;
  attempt?: number;
  maxAttempts?: number;
  action?: ConnectionAction;
  updatedAt: number;
}

export interface AppConnectionSnapshot {
  networkOnline: boolean;
  networkType?: string;
  activeSource: AudioSourceType;
  activeBucket: ManagedSourceBucket;
  activePhase: ConnectionPhase;
  headline: string;
  detail: string;
  outputTarget: string;
  isRemoteOutput: boolean;
  attempt?: number;
  maxAttempts?: number;
  action?: ConnectionAction;
  sources: Record<ManagedSourceBucket, SourceHealthSnapshot>;
  updatedAt: number;
}

export function toManagedSourceBucket(source: AudioSourceType): ManagedSourceBucket {
  switch (source) {
    case 'radio':
      return 'radio';
    case 'spotify':
      return 'spotify';
    case 'mixcloud':
      return 'mixcloud';
    case 'soundcloud':
      return 'soundcloud';
    case 'youtube-music':
      return 'youtube-music';
    case 'upnp':
      return 'upnp';
    case 'local':
    case 'podcast':
    case 'audiobook':
    case 'apple-music':
    case 'deezer':
    case 'amazon-music':
    default:
      return 'local';
  }
}

const SOURCE_TITLES: Record<ManagedSourceBucket, string> = {
  radio: 'Live Radio',
  spotify: 'Spotify',
  local: 'Local & Podcasts',
  mixcloud: 'Mixcloud',
  soundcloud: 'SoundCloud',
  'youtube-music': 'YouTube Music',
  upnp: 'UPnP Network',
};

function makeInitialSource(source: ManagedSourceBucket): SourceHealthSnapshot {
  if (source === 'spotify') {
    return {
      source,
      title: SOURCE_TITLES[source],
      phase: 'no-credentials',
      label: 'No credentials',
      detail: 'Sign in with Spotify Premium to stream tracks or control Spotify Connect.',
      action: { kind: 'sign-in-spotify', label: 'Sign in to Spotify' },
      updatedAt: Date.now(),
    };
  }
  return {
    source,
    title: SOURCE_TITLES[source],
    phase: 'idle',
    label: 'Ready',
    detail:
      source === 'radio'
        ? 'Select any live radio station to connect.'
        : source === 'upnp'
          ? 'Local folder or network UPnP bridge ready.'
          : 'Ready to play.',
    updatedAt: Date.now(),
  };
}

function readNetworkOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

function readNetworkType(): string | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const conn = (navigator as Navigator & { connection?: { effectiveType?: string; type?: string } })
    .connection;
  return conn?.effectiveType || conn?.type || undefined;
}

function defaultPhaseHeadline(
  phase: ConnectionPhase,
  attempt?: number,
  maxAttempts?: number
): string {
  switch (phase) {
    case 'connected':
      return 'Connected';
    case 'connecting':
      return 'Connecting…';
    case 'buffering':
      return 'Buffering…';
    case 'retrying':
      return attempt && maxAttempts
        ? `Retrying (${attempt}/${maxAttempts})`
        : attempt
          ? `Retrying (#${attempt})`
          : 'Retrying…';
    case 'lost-connection':
      return 'Lost connection';
    case 'no-credentials':
      return 'No credentials';
    case 'auth-expired':
      return 'Session expired';
    case 'no-device':
      return 'No active device';
    case 'audio-blocked':
      return 'Tap for sound';
    case 'error':
      return 'Playback error';
    case 'idle':
    default:
      return 'Ready';
  }
}

type Listener = () => void;

class ConnectionStatusStore {
  private listeners = new Set<Listener>();
  private networkOnline = readNetworkOnline();
  private networkType = readNetworkType();
  private activeSource: AudioSourceType = 'radio';
  private globalOutputTarget = 'This Device';
  private globalIsRemoteOutput = false;
  private sources: Record<ManagedSourceBucket, SourceHealthSnapshot> = {
    radio: makeInitialSource('radio'),
    spotify: makeInitialSource('spotify'),
    local: makeInitialSource('local'),
    mixcloud: makeInitialSource('mixcloud'),
    soundcloud: makeInitialSource('soundcloud'),
    'youtube-music': makeInitialSource('youtube-music'),
    upnp: makeInitialSource('upnp'),
  };
  private snapshot: AppConnectionSnapshot;
  private networkBound = false;

  constructor() {
    this.snapshot = this.buildSnapshot();
    this.bindNetworkListeners();
  }

  private bindNetworkListeners(): void {
    if (this.networkBound || typeof window === 'undefined') return;
    this.networkBound = true;

    const handleOnline = () => {
      this.setNetworkState(true, readNetworkType());
    };
    const handleOffline = () => {
      this.setNetworkState(false, readNetworkType());
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const conn = (
      navigator as Navigator & {
        connection?: { addEventListener?: (t: string, cb: () => void) => void };
      }
    ).connection;
    conn?.addEventListener?.('change', () => {
      this.setNetworkState(readNetworkOnline(), readNetworkType());
    });
  }

  private buildSnapshot(): AppConnectionSnapshot {
    const activeBucket = toManagedSourceBucket(this.activeSource);
    const activeEntry = this.sources[activeBucket];
    const now = Date.now();
    const isNetworkDependent = this.activeSource !== 'local';

    const outputTarget = activeEntry.outputTarget || this.globalOutputTarget;
    const isRemoteOutput =
      typeof activeEntry.isRemoteOutput === 'boolean'
        ? activeEntry.isRemoteOutput
        : this.globalIsRemoteOutput;

    if (!this.networkOnline && isNetworkDependent) {
      return {
        networkOnline: false,
        networkType: this.networkType,
        activeSource: this.activeSource,
        activeBucket,
        activePhase: 'lost-connection',
        headline: 'Lost connection',
        detail: 'Your device is offline — playback will resume automatically when network returns.',
        outputTarget,
        isRemoteOutput,
        action: { kind: 'retry', label: 'Retry now' },
        sources: { ...this.sources },
        updatedAt: now,
      };
    }

    let headline = activeEntry.label || defaultPhaseHeadline(activeEntry.phase, activeEntry.attempt, activeEntry.maxAttempts);
    if (activeEntry.phase === 'connected' && isRemoteOutput && outputTarget) {
      headline = `Playing on ${outputTarget}`;
    }

    return {
      networkOnline: this.networkOnline,
      networkType: this.networkType,
      activeSource: this.activeSource,
      activeBucket,
      activePhase: activeEntry.phase,
      headline,
      detail: activeEntry.detail,
      outputTarget,
      isRemoteOutput,
      attempt: activeEntry.attempt,
      maxAttempts: activeEntry.maxAttempts,
      action: activeEntry.action,
      sources: { ...this.sources },
      updatedAt: now,
    };
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    this.listeners.forEach((listener) => listener());
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): AppConnectionSnapshot => this.snapshot;

  setNetworkState(online: boolean, networkType?: string): void {
    if (this.networkOnline === online && this.networkType === networkType) return;
    this.networkOnline = online;
    this.networkType = networkType;
    this.emit();
  }

  setActiveSource(source: AudioSourceType): void {
    if (this.activeSource === source) return;
    this.activeSource = source;
    this.emit();
  }

  setOutputTarget(targetName: string, isRemoteOutput: boolean): void {
    const cleanName = targetName.trim() || 'This Device';
    if (this.globalOutputTarget === cleanName && this.globalIsRemoteOutput === isRemoteOutput) {
      return;
    }
    this.globalOutputTarget = cleanName;
    this.globalIsRemoteOutput = isRemoteOutput;
    this.emit();
  }

  reportSource(
    source: AudioSourceType | ManagedSourceBucket,
    update: {
      phase: ConnectionPhase;
      label?: string;
      detail: string;
      outputTarget?: string;
      isRemoteOutput?: boolean;
      attempt?: number;
      maxAttempts?: number;
      action?: ConnectionAction;
    }
  ): void {
    const bucket: ManagedSourceBucket =
      source in SOURCE_TITLES
        ? (source as ManagedSourceBucket)
        : toManagedSourceBucket(source as AudioSourceType);
    const nextLabel =
      update.label || defaultPhaseHeadline(update.phase, update.attempt, update.maxAttempts);
    const prev = this.sources[bucket];
    if (
      prev.phase === update.phase &&
      prev.label === nextLabel &&
      prev.detail === update.detail &&
      prev.outputTarget === update.outputTarget &&
      prev.isRemoteOutput === update.isRemoteOutput &&
      prev.attempt === update.attempt &&
      prev.maxAttempts === update.maxAttempts &&
      prev.action?.kind === update.action?.kind &&
      prev.action?.label === update.action?.label
    ) {
      return;
    }
    this.sources = {
      ...this.sources,
      [bucket]: {
        source: bucket,
        title: SOURCE_TITLES[bucket],
        phase: update.phase,
        label: nextLabel,
        detail: update.detail,
        outputTarget: update.outputTarget,
        isRemoteOutput: update.isRemoteOutput,
        attempt: update.attempt,
        maxAttempts: update.maxAttempts,
        action: update.action,
        updatedAt: Date.now(),
      },
    };
    this.emit();
  }

  resetForTesting(): void {
    this.networkOnline = true;
    this.networkType = undefined;
    this.activeSource = 'radio';
    this.globalOutputTarget = 'This Device';
    this.globalIsRemoteOutput = false;
    this.sources = {
      radio: makeInitialSource('radio'),
      spotify: makeInitialSource('spotify'),
      local: makeInitialSource('local'),
      mixcloud: makeInitialSource('mixcloud'),
      soundcloud: makeInitialSource('soundcloud'),
      'youtube-music': makeInitialSource('youtube-music'),
      upnp: makeInitialSource('upnp'),
    };
    this.emit();
  }
}

export const connectionStatusStore = new ConnectionStatusStore();

export function useConnectionStatus(): AppConnectionSnapshot {
  return useSyncExternalStore(
    connectionStatusStore.subscribe,
    connectionStatusStore.getSnapshot,
    connectionStatusStore.getSnapshot
  );
}
