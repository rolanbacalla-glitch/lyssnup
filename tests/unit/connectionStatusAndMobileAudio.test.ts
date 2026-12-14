import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectionStatusStore } from '../../src/services/connectionStatusStore';
import { PlaybackManager } from '../../src/audio/PlaybackManager';
import { RadioAdapter } from '../../src/audio/RadioAdapter';
import { SpotifyAdapter } from '../../src/audio/SpotifyAdapter';
import { MixcloudAdapter } from '../../src/audio/MixcloudAdapter';
import { SoundCloudAdapter } from '../../src/audio/SoundCloudAdapter';
import type { Track } from '../../src/types/media';

class EventMockAudio {
  src = '';
  muted = false;
  volume = 1;
  paused = true;
  preload = '';
  crossOrigin: string | null = null;
  currentTime = 0;
  duration = Infinity;
  defaultPlaybackRate = 1;
  playbackRate = 1;
  readyState = 1;
  error: MediaError | null = null;
  style: Record<string, string> = {};
  attributes: Record<string, string> = {};
  parentNode: { removeChild?: (node: unknown) => void } | null = null;
  playCalls = 0;
  pauseCalls = 0;
  loadCalls = 0;
  nextPlayError: Error | null = null;
  private listeners = new Map<string, Array<() => void>>();

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  removeAttribute(name: string): void {
    delete this.attributes[name];
    if (name === 'src') this.src = '';
  }

  addEventListener(event: string, fn: () => void): void {
    const list = this.listeners.get(event) ?? [];
    list.push(fn);
    this.listeners.set(event, list);
  }

  removeEventListener(event: string, fn: () => void): void {
    const list = this.listeners.get(event) ?? [];
    this.listeners.set(
      event,
      list.filter((cb) => cb !== fn)
    );
  }

  emit(event: string): void {
    for (const fn of [...(this.listeners.get(event) ?? [])]) {
      fn();
    }
  }

  load(): void {
    this.loadCalls += 1;
  }

  play(): Promise<void> {
    this.playCalls += 1;
    if (this.nextPlayError) {
      const err = this.nextPlayError;
      this.nextPlayError = null;
      return Promise.reject(err);
    }
    this.paused = false;
    this.emit('play');
    return Promise.resolve();
  }

  pause(): void {
    this.pauseCalls += 1;
    this.paused = true;
    this.emit('pause');
  }

  remove(): void {
    this.parentNode = null;
  }
}

const SAMPLE_RADIO_TRACK: Track = {
  id: 'radio-qa-1',
  title: 'Verlune Jazz FM',
  artist: 'Live Radio',
  album: 'Radio',
  duration: 0,
  coverUrl: '',
  palette: { primary: '#fff', secondary: '#000', tertiary: '#888', glow: 'rgba(255,255,255,0.2)' },
  source: 'radio',
  isLiveRadio: true,
  qualityBadge: 'AAC',
  sampleRate: '48 kHz',
  bitDepth: 'Live',
  format: 'AAC',
  lrcLyrics: '',
  streamUrl: 'https://stream.example.com/jazz.aac',
};

describe('connectionStatusStore state machine', () => {
  beforeEach(() => {
    connectionStatusStore.resetForTesting();
  });

  it('tracks live phases including connecting, connected, buffering, retrying, and remote output', () => {
    connectionStatusStore.setActiveSource('radio');
    expect(connectionStatusStore.getSnapshot().activePhase).toBe('idle');
    expect(connectionStatusStore.getSnapshot().headline).toBe('Ready');

    connectionStatusStore.reportSource('radio', {
      phase: 'connecting',
      detail: 'Connecting to Jazz FM…',
    });
    expect(connectionStatusStore.getSnapshot().activePhase).toBe('connecting');
    expect(connectionStatusStore.getSnapshot().headline).toBe('Connecting…');

    connectionStatusStore.reportSource('radio', {
      phase: 'retrying',
      detail: 'Signal dropped — reconnecting…',
      attempt: 2,
      maxAttempts: 10,
    });
    expect(connectionStatusStore.getSnapshot().headline).toBe('Retrying (2/10)');

    connectionStatusStore.reportSource('radio', {
      phase: 'connected',
      detail: 'Live stream active.',
      outputTarget: 'This Device',
      isRemoteOutput: false,
    });
    expect(connectionStatusStore.getSnapshot().activePhase).toBe('connected');
    expect(connectionStatusStore.getSnapshot().headline).toBe('Connected');

    connectionStatusStore.setActiveSource('spotify');
    connectionStatusStore.reportSource('spotify', {
      phase: 'connected',
      detail: 'Playing on Living Room Speaker.',
      outputTarget: 'Living Room Speaker',
      isRemoteOutput: true,
    });
    expect(connectionStatusStore.getSnapshot().headline).toBe('Playing on Living Room Speaker');
    expect(connectionStatusStore.getSnapshot().isRemoteOutput).toBe(true);
  });

  it('switches network-dependent sources to lost-connection when offline and restores when back online', () => {
    connectionStatusStore.setActiveSource('radio');
    connectionStatusStore.reportSource('radio', {
      phase: 'connected',
      detail: 'Streaming live.',
    });

    connectionStatusStore.setNetworkState(false);
    expect(connectionStatusStore.getSnapshot().networkOnline).toBe(false);
    expect(connectionStatusStore.getSnapshot().activePhase).toBe('lost-connection');
    expect(connectionStatusStore.getSnapshot().headline).toBe('Lost connection');
    expect(connectionStatusStore.getSnapshot().action?.kind).toBe('retry');

    // Local audio should remain playable offline
    connectionStatusStore.setActiveSource('local');
    connectionStatusStore.reportSource('local', {
      phase: 'connected',
      detail: 'Playing offline local file.',
    });
    expect(connectionStatusStore.getSnapshot().activePhase).toBe('connected');

    // Network returns
    connectionStatusStore.setActiveSource('radio');
    connectionStatusStore.setNetworkState(true, '4g');
    expect(connectionStatusStore.getSnapshot().networkOnline).toBe(true);
    expect(connectionStatusStore.getSnapshot().activePhase).toBe('connected');
    expect(connectionStatusStore.getSnapshot().networkType).toBe('4g');
  });

  it('reports no-credentials for Spotify by default and supports auth-expired & audio-blocked phases', () => {
    connectionStatusStore.setActiveSource('spotify');
    const initial = connectionStatusStore.getSnapshot();
    expect(initial.activePhase).toBe('no-credentials');
    expect(initial.headline).toBe('No credentials');
    expect(initial.action?.kind).toBe('sign-in-spotify');

    connectionStatusStore.reportSource('spotify', {
      phase: 'auth-expired',
      detail: 'Spotify session expired.',
      action: { kind: 'sign-in-spotify', label: 'Sign in again' },
    });
    expect(connectionStatusStore.getSnapshot().headline).toBe('Session expired');

    connectionStatusStore.setActiveSource('radio');
    connectionStatusStore.reportSource('radio', {
      phase: 'audio-blocked',
      detail: 'Tap to enable sound.',
      action: { kind: 'unlock-audio', label: 'Tap to Enable Sound' },
    });
    expect(connectionStatusStore.getSnapshot().headline).toBe('Tap for sound');
    expect(connectionStatusStore.getSnapshot().action?.kind).toBe('unlock-audio');
  });
});

describe('Mobile persistent <audio> reuse & truthful connection reporting', () => {
  const originalAudio = globalThis.Audio;
  const originalNavigator = globalThis.navigator;
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  let createdAudios: EventMockAudio[] = [];

  beforeEach(() => {
    connectionStatusStore.resetForTesting();
    createdAudios = [];

    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
      onLine: true,
    });

    const appendedNodes: unknown[] = [];
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      querySelector: vi.fn(() => null),
      head: {
        appendChild: vi.fn((node: { onerror?: () => void }) => {
          // Immediately trigger script load error in Node test env so load() settles without hanging
          setTimeout(() => node.onerror?.(), 0);
          return node;
        }),
      },
      createElement: vi.fn((tag: string) => {
        if (tag === 'audio') {
          const a = new EventMockAudio();
          createdAudios.push(a);
          return a;
        }
        return {
          tagName: tag.toUpperCase(),
          style: {},
          setAttribute: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          remove: vi.fn(),
        };
      }),
      body: {
        appendChild: vi.fn((node: EventMockAudio) => {
          node.parentNode = { removeChild: vi.fn() };
          appendedNodes.push(node);
          return node;
        }),
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    vi.stubGlobal('window', {
      location: { href: 'https://verlune.example/' },
      innerWidth: 390,
      innerHeight: 844,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
      localStorage: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
      },
      matchMedia: vi.fn((query: string) => ({
        matches: query.includes('coarse'),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    vi.stubGlobal(
      'Audio',
      class extends EventMockAudio {
        constructor() {
          super();
          createdAudios.push(this);
        }
      }
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    globalThis.Audio = originalAudio;
    Object.defineProperty(globalThis, 'navigator', { value: originalNavigator, configurable: true });
    Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    Object.defineProperty(globalThis, 'document', { value: originalDocument, configurable: true });
  });

  it('RadioAdapter uses clean detached Audio + same-origin proxy on mobile and reports connected on playing', async () => {
    const adapter = new RadioAdapter();
    const playStateCalls: boolean[] = [];

    // 1. User tap must NOT create an empty DOM-attached <audio> or call el.load() on empty src
    adapter.prepareForUserGesture();
    expect(createdAudios.length).toBe(0);

    // 2. Load station 1 -> constructs one clean detached <audio> with muted=false
    await adapter.load(SAMPLE_RADIO_TRACK, {
      onTimeUpdate: vi.fn(),
      onDurationChange: vi.fn(),
      onEnded: vi.fn(),
      onError: vi.fn(),
      onPlayStateChange: (p) => playStateCalls.push(p),
    });
    expect(createdAudios.length).toBe(1);
    const el1 = createdAudios[0];
    expect(adapter.getMediaElement()).toBe(el1 as unknown as HTMLAudioElement);
    expect(el1.muted).toBe(false);

    // 3. Play starts via same-origin /api/radio-stream relay; readyState < 3 reports 'connecting'
    el1.readyState = 1;
    await adapter.play();
    expect(el1.src).toBe(
      `/api/radio-stream?url=${encodeURIComponent(SAMPLE_RADIO_TRACK.streamUrl!)}`
    );
    expect(connectionStatusStore.getSnapshot().sources.radio.phase).toBe('connecting');

    // 4. Audio data arrives -> 'playing' fires -> now Connected and onPlayStateChange(true)
    el1.readyState = 4;
    el1.emit('playing');
    expect(connectionStatusStore.getSnapshot().sources.radio.phase).toBe('connected');
    expect(playStateCalls).toContain(true);

    // 5. Switch to a second station WHILE a slow play() promise on station 1 is still pending ->
    //    the stale promise settling must NEVER pause the newly tapped station 2 on mobile!
    let resolveSlowPlay1: (() => void) | null = null;
    el1.play = () => {
      el1.playCalls += 1;
      el1.paused = false;
      return new Promise<void>((res) => {
        resolveSlowPlay1 = res;
      });
    };
    const pendingPlay1 = adapter.play();
    // Now user taps station 2 before station 1's play() resolves
    await adapter.load(
      { ...SAMPLE_RADIO_TRACK, id: 'radio-qa-2', streamUrl: 'https://stream.example.com/soul.mp3' },
      {
        onTimeUpdate: vi.fn(),
        onDurationChange: vi.fn(),
        onEnded: vi.fn(),
        onError: vi.fn(),
      }
    );
    await adapter.play();
    const el2 = adapter.getMediaElement() as unknown as EventMockAudio;
    // Settle station 1's stale play() promise AFTER station 2 has started playing
    resolveSlowPlay1?.();
    await pendingPlay1;

    expect(el2.src).toBe(
      `/api/radio-stream?url=${encodeURIComponent('https://stream.example.com/soul.mp3')}`
    );
    expect(el2.paused).toBe(false);
    expect(el2.muted).toBe(false);

    adapter.dispose();
  });

  it('RadioAdapter reports audio-blocked and stops pretending to play when mobile blocks autoplay', async () => {
    const adapter = new RadioAdapter();
    const playStateCalls: boolean[] = [];

    adapter.prepareForUserGesture();
    await adapter.load(SAMPLE_RADIO_TRACK, {
      onTimeUpdate: vi.fn(),
      onDurationChange: vi.fn(),
      onEnded: vi.fn(),
      onError: vi.fn(),
      onPlayStateChange: (p) => playStateCalls.push(p),
    });
    const el = adapter.getMediaElement() as unknown as EventMockAudio;

    const notAllowed = new Error('play() failed because the user did not interact');
    notAllowed.name = 'NotAllowedError';
    el.nextPlayError = notAllowed;

    await expect(adapter.play()).rejects.toThrow(/did not interact/i);

    expect(connectionStatusStore.getSnapshot().sources.radio.phase).toBe('audio-blocked');
    expect(connectionStatusStore.getSnapshot().sources.radio.label).toBe('Tap for sound');
    expect(playStateCalls[playStateCalls.length - 1]).toBe(false);

    adapter.dispose();
  });

  it('SpotifyAdapter reports no-credentials when unauthenticated and does not claim connected playback', async () => {
    const adapter = new SpotifyAdapter();
    const errors: string[] = [];
    const spotifyTrack: Track = {
      ...SAMPLE_RADIO_TRACK,
      id: 'spotify-qa-1',
      source: 'spotify',
      isLiveRadio: false,
      spotifyUri: 'spotify:track:123456',
      duration: 210,
    };

    await adapter.load(spotifyTrack, {
      onTimeUpdate: vi.fn(),
      onDurationChange: vi.fn(),
      onEnded: vi.fn(),
      onError: (msg) => errors.push(msg),
    });
    await expect(adapter.play()).rejects.toThrow(/Sign in to Spotify/i);

    expect(connectionStatusStore.getSnapshot().sources.spotify.phase).toBe('no-credentials');
    adapter.dispose();
  });

  it('MixcloudAdapter and SoundCloudAdapter never emit optimistic playing=true before widget confirms playback', async () => {
    let triggerMixPlay: (() => void) | null = null;
    const mockHostAppend = vi.fn();
    (document.createElement as unknown as ReturnType<typeof vi.fn>).mockImplementation((tag: string) => {
      if (tag === 'audio') {
        const a = new EventMockAudio();
        createdAudios.push(a);
        return a;
      }
      return {
        tagName: tag.toUpperCase(),
        style: {},
        dataset: {},
        innerHTML: '',
        setAttribute: vi.fn(),
        appendChild: mockHostAppend,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        remove: vi.fn(),
      };
    });

    (window as unknown as Record<string, unknown>).Mixcloud = {
      PlayerWidget: vi.fn(() => ({
        ready: Promise.resolve(),
        play: vi.fn(() => Promise.resolve()),
        pause: vi.fn(() => Promise.resolve()),
        seek: vi.fn(() => Promise.resolve()),
        getDuration: vi.fn(() => Promise.resolve(3600)),
        events: {
          play: { on: (cb: () => void) => { triggerMixPlay = cb; } },
          pause: { on: vi.fn() },
          ended: { on: vi.fn() },
          progress: { on: vi.fn() },
          error: { on: vi.fn() },
        },
      })),
    };

    const mixcloud = new MixcloudAdapter();
    const mixPlayStates: boolean[] = [];
    const mixTrack: Track = {
      ...SAMPLE_RADIO_TRACK,
      id: 'mix-qa-1',
      source: 'mixcloud',
      isLiveRadio: false,
      mixcloudKey: '/testuser/test-mix/',
      externalUrl: 'https://www.mixcloud.com/testuser/test-mix/',
      duration: 3600,
    };

    await mixcloud.load(mixTrack, {
      onTimeUpdate: vi.fn(),
      onDurationChange: vi.fn(),
      onEnded: vi.fn(),
      onError: vi.fn(),
      onPlayStateChange: (p) => mixPlayStates.push(p),
    });
    await mixcloud.play();
    // Before widget confirms playback, playing must NOT be forced to true
    expect(mixPlayStates).not.toContain(true);
    expect(connectionStatusStore.getSnapshot().sources.mixcloud.phase).toBe('connecting');

    // Once widget emits PLAY, status flips to connected and playing=true
    triggerMixPlay?.();
    expect(mixPlayStates).toContain(true);
    expect(connectionStatusStore.getSnapshot().sources.mixcloud.phase).toBe('connected');
    mixcloud.dispose();

    const scHandlers = new Map<string, () => void>();
    (window as unknown as Record<string, unknown>).SC = {
      Widget: Object.assign(
        vi.fn(() => ({
          bind: (ev: string, cb: () => void) => {
            scHandlers.set(ev, cb);
            if (ev === 'ready') setTimeout(cb, 0);
          },
          play: vi.fn(),
          pause: vi.fn(),
          seekTo: vi.fn(),
          setVolume: vi.fn(),
          getDuration: vi.fn((cb: (d: number) => void) => cb(240000)),
          getCurrentSound: vi.fn((cb: (s: null) => void) => cb(null)),
          getPosition: vi.fn((cb: (p: number) => void) => cb(0)),
        })),
        {
          Events: {
            READY: 'ready',
            PLAY: 'play',
            PAUSE: 'pause',
            FINISH: 'finish',
            PLAY_PROGRESS: 'playProgress',
            ERROR: 'error',
          },
        }
      ),
    };

    const sc = new SoundCloudAdapter();
    const scPlayStates: boolean[] = [];
    const scTrack: Track = {
      ...SAMPLE_RADIO_TRACK,
      id: 'sc-qa-1',
      source: 'soundcloud',
      isLiveRadio: false,
      externalUrl: 'https://soundcloud.com/test/track',
      duration: 240,
    };
    await sc.load(scTrack, {
      onTimeUpdate: vi.fn(),
      onDurationChange: vi.fn(),
      onEnded: vi.fn(),
      onError: vi.fn(),
      onPlayStateChange: (p) => scPlayStates.push(p),
    });
    await sc.play();
    expect(scPlayStates).not.toContain(true);
    expect(connectionStatusStore.getSnapshot().sources.soundcloud.phase).toBe('connecting');

    scHandlers.get('play')?.();
    expect(scPlayStates).toContain(true);
    expect(connectionStatusStore.getSnapshot().sources.soundcloud.phase).toBe('connected');
    sc.dispose();
  });

  it('PlaybackManager never kills station #2 when station #1 pending play() settles on the same adapter', async () => {
    const manager = new PlaybackManager();
    const callbacks = {
      onTimeUpdate: vi.fn(),
      onDurationChange: vi.fn(),
      onEnded: vi.fn(),
      onError: vi.fn(),
    };

    manager.prepareForUserGesture('radio', false);
    await manager.loadTrack(SAMPLE_RADIO_TRACK, callbacks);
    const el1 = manager.getActiveMediaElement() as unknown as EventMockAudio;

    let settleFirstPlay: (() => void) | null = null;
    el1.play = () => {
      el1.playCalls += 1;
      el1.paused = false;
      return new Promise<void>((resolve) => {
        settleFirstPlay = resolve;
      });
    };

    const firstPlayPromise = manager.play();

    // User taps Station #2 while Station #1 play() is still pending
    await manager.loadTrack(
      { ...SAMPLE_RADIO_TRACK, id: 'radio-qa-2', streamUrl: 'https://stream.example.com/station2.mp3' },
      callbacks
    );
    await manager.play();
    const el2 = manager.getActiveMediaElement() as unknown as EventMockAudio;

    // Station #1's stale play() resolves now — MUST NOT stop or clear Station #2!
    settleFirstPlay?.();
    await firstPlayPromise;

    expect(el2.src).toBe(
      `/api/radio-stream?url=${encodeURIComponent('https://stream.example.com/station2.mp3')}`
    );
    expect(el2.paused).toBe(false);
    expect(el2.muted).toBe(false);
    expect(el2.volume).toBeGreaterThan(0);

    manager.dispose();
  });
});
