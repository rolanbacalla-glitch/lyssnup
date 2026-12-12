import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  renderPopupCallbackHtml,
  SPOTIFY_CALLBACK_BRIDGE_JS,
} from '../../server/spotifyAuth';
import { LocalWebAudioAdapter } from '../../src/audio/LocalWebAudioAdapter';
import { RadioAdapter } from '../../src/audio/RadioAdapter';
import type { Track } from '../../src/types/media';

describe('Spotify OAuth callback CSP & mobile redirect resilience', () => {
  it('renders callback HTML with zero inline executable scripts so production CSP never blocks redirect', () => {
    const html = renderPopupCallbackHtml(
      {
        type: 'SPOTIFY_AUTH_SUCCESS',
        sessionToken: 'sess_123',
        user: { id: 'u1', displayName: 'Alice <script>alert(1)</script>' },
      },
      'Signed in as Alice <script>alert(1)</script>. Returning to Verlune...',
      'https://example.com'
    );

    // Must load external same-origin bridge script (allowed by production script-src 'self')
    expect(html).toContain('<script src="/api/spotify/callback-bridge.js" defer></script>');
    // Must include zero-JS meta refresh fallback and visible Return button
    expect(html).toContain('<meta http-equiv="refresh" content="2;url=/" />');
    expect(html).toContain('href="/"');
    expect(html).toContain('Return to Verlune');

    // Every <script> tag in the HTML must either have a same-origin src or type="application/json"
    const scriptTags = html.match(/<script\b[^>]*>/gi) ?? [];
    expect(scriptTags.length).toBe(2);
    for (const tag of scriptTags) {
      const isExternalBridge = /src="\/api\/spotify\/callback-bridge\.js"/i.test(tag);
      const isJsonDataBlock = /type="application\/json"/i.test(tag);
      expect(isExternalBridge || isJsonDataBlock).toBe(true);
    }

    // Embedded JSON and message must escape '<' to prevent XSS breakout
    expect(html).not.toContain('alert(1)</script>');
    expect(html).toContain('\\u003cscript>');
  });

  it('includes opener postMessage, BroadcastChannel, window.close, and replace("/") fallback in bridge JS', () => {
    expect(SPOTIFY_CALLBACK_BRIDGE_JS).toContain("getElementById('verlune-oauth-payload')");
    expect(SPOTIFY_CALLBACK_BRIDGE_JS).toContain('window.opener.postMessage');
    expect(SPOTIFY_CALLBACK_BRIDGE_JS).toContain("new BroadcastChannel('lyssnup_spotify_oauth')");
    expect(SPOTIFY_CALLBACK_BRIDGE_JS).toContain('window.close()');
    expect(SPOTIFY_CALLBACK_BRIDGE_JS).toContain("window.location.replace('/')");
  });
});

class MockMobileAudioElement {
  src = '';
  muted = false;
  volume = 1;
  paused = true;
  preload = '';
  crossOrigin: string | null = null;
  currentTime = 0;
  duration = 180;
  defaultPlaybackRate = 1;
  playbackRate = 1;
  readyState = 4;
  error: MediaError | null = null;
  attributes: Record<string, string> = {};
  playCalls = 0;
  pauseCalls = 0;
  private listeners = new Map<string, Array<() => void>>();

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  removeAttribute(name: string): void {
    delete this.attributes[name];
    if (name === 'src') {
      this.src = '';
    }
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

  load(): void {
    // no-op
  }

  play(): Promise<void> {
    this.playCalls += 1;
    this.paused = false;
    return Promise.resolve();
  }

  pause(): void {
    this.pauseCalls += 1;
    this.paused = true;
  }
}

describe('Mobile phone audio gesture unlock & persistent element reuse', () => {
  const originalAudio = globalThis.Audio;
  const originalNavigator = globalThis.navigator;
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  let createdAudioElements: MockMobileAudioElement[] = [];
  let audioCtxConstructed = 0;

  beforeEach(() => {
    createdAudioElements = [];
    audioCtxConstructed = 0;

    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: 5,
      onLine: true,
    });

    const mockWindow = {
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
      AudioContext: class {
        constructor() {
          audioCtxConstructed += 1;
        }
      },
    };
    vi.stubGlobal('window', mockWindow);
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal(
      'Audio',
      class extends MockMobileAudioElement {
        constructor() {
          super();
          createdAudioElements.push(this);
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

  it('LocalWebAudioAdapter unlocks native HTMLAudioElement on mobile without creating AudioContext', async () => {
    const adapter = new LocalWebAudioAdapter();
    adapter.prepareForUserGesture();

    expect(audioCtxConstructed).toBe(0);
    expect(createdAudioElements.length).toBe(1);
    const unlockedEl = createdAudioElements[0];
    expect(unlockedEl.attributes.playsinline).toBe('');
    expect(unlockedEl.muted).toBe(false);
    expect(unlockedEl.playCalls).toBe(1);

    const track: Track = {
      id: 'local-mobile-1',
      title: 'Mobile Test Track',
      artist: 'Test Artist',
      album: 'Test Album',
      duration: 120,
      coverUrl: '',
      palette: { primary: '#fff', secondary: '#000', tertiary: '#888', glow: 'rgba(255,255,255,0.2)' },
      source: 'local',
      qualityBadge: 'FLAC',
      sampleRate: '44.1 kHz',
      bitDepth: '16-bit',
      format: 'FLAC',
      lrcLyrics: '',
      streamUrl: 'https://example.com/audio.mp3',
    };

    await adapter.load(track, {
      onTimeUpdate: vi.fn(),
      onDurationChange: vi.fn(),
      onEnded: vi.fn(),
      onError: vi.fn(),
    });
    await adapter.play();

    expect(audioCtxConstructed).toBe(0);
    expect(createdAudioElements.length).toBe(1);
    expect(unlockedEl.src).toBe('https://example.com/audio.mp3');
    expect(unlockedEl.muted).toBe(false);
    expect(unlockedEl.volume).toBeGreaterThan(0);
    adapter.dispose();
  });

  it('RadioAdapter preserves the gesture-unlocked HTMLAudioElement on mobile across load and play', async () => {
    const adapter = new RadioAdapter();
    adapter.prepareForUserGesture();

    expect(audioCtxConstructed).toBe(0);
    expect(createdAudioElements.length).toBe(1);
    const unlockedEl = createdAudioElements[0];
    expect(unlockedEl.attributes.playsinline).toBe('');
    expect(unlockedEl.playCalls).toBe(1);

    const radioTrack: Track = {
      id: 'radio-mobile-1',
      title: 'Test FM',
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
      streamUrl: 'https://stream.example.com/live.mp3',
    };

    await adapter.load(radioTrack, {
      onTimeUpdate: vi.fn(),
      onDurationChange: vi.fn(),
      onEnded: vi.fn(),
      onError: vi.fn(),
    });
    await adapter.play();

    // Must reuse the exact same unlocked element instead of discarding it with new Audio()
    expect(createdAudioElements.length).toBe(1);
    expect(adapter.getMediaElement()).toBe(unlockedEl);
    expect(unlockedEl.src).toBe('https://stream.example.com/live.mp3');
    expect(unlockedEl.muted).toBe(false);
    expect(unlockedEl.volume).toBeGreaterThan(0);
    adapter.dispose();
  });
});
