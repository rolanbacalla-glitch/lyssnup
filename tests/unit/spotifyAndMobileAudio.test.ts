import http from 'node:http';
import express, { type Request } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildCookieAttrs,
  createSpotifyRouter,
  renderPopupCallbackHtml,
  SPOTIFY_CALLBACK_BRIDGE_JS,
  SPOTIFY_SCOPES,
} from '../../server/spotifyAuth';
import { LocalWebAudioAdapter } from '../../src/audio/LocalWebAudioAdapter';
import { RadioAdapter } from '../../src/audio/RadioAdapter';
import { SpotifyAdapter } from '../../src/audio/SpotifyAdapter';
import { connectionStatusStore } from '../../src/services/connectionStatusStore';
import { spotifyService } from '../../src/services/spotifyService';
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

  it('builds Partitioned Secure SameSite=None cookies on HTTPS and Lax on local HTTP', () => {
    const httpsReq = {
      secure: false,
      headers: {
        'x-forwarded-proto': 'https',
        host: 'verlune.example',
      },
    } as unknown as Request;
    const httpsAttrs = buildCookieAttrs(httpsReq, 3600);
    expect(httpsAttrs).toContain('HttpOnly');
    expect(httpsAttrs).toContain('Secure');
    expect(httpsAttrs).toContain('SameSite=None');
    expect(httpsAttrs).toContain('Partitioned');

    const localReq = {
      secure: false,
      headers: {
        host: '127.0.0.1:3000',
      },
    } as unknown as Request;
    const localAttrs = buildCookieAttrs(localReq, 3600);
    expect(localAttrs).toContain('HttpOnly');
    expect(localAttrs).toContain('SameSite=Lax');
    expect(localAttrs).not.toContain('Partitioned');
  });

  it('completes OAuth pollToken handoff on success and 403, pins Partitioned cookie via /me, and purges session on logout', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/spotify', createSpotifyRouter());
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const originalFetch = globalThis.fetch;

    const httpRequest = (
      method: string,
      path: string,
      headers: Record<string, string> = {}
    ): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> =>
      new Promise((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path,
            method,
            headers,
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
            res.on('end', () => {
              resolve({
                status: res.statusCode ?? 0,
                headers: res.headers,
                body: Buffer.concat(chunks).toString('utf8'),
              });
            });
          }
        );
        req.on('error', reject);
        req.end();
      });

    try {
      const testClientId = '0123456789abcdef0123456789abcdef';
      const authUrlRes = await httpRequest(
        'GET',
        `/api/spotify/auth-url?clientId=${testClientId}`,
        { 'x-forwarded-proto': 'https', host: 'ais-dev.example' }
      );
      expect(authUrlRes.status).toBe(200);
      const authPayload = JSON.parse(authUrlRes.body) as {
        url: string;
        redirectUri: string;
        pollToken: string;
      };
      expect(authPayload.pollToken).toMatch(/^[a-f0-9]{48}$/);
      const authUrl = new URL(authPayload.url);
      const state = authUrl.searchParams.get('state') || '';
      expect(state.length).toBeGreaterThan(10);

      // Simulate 2026 /v1/me omitting `product` field
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const urlStr = String(input);
          if (urlStr === 'https://accounts.spotify.com/api/token') {
            return new Response(
              JSON.stringify({
                access_token: 'tok_access_123',
                refresh_token: 'tok_refresh_456',
                expires_in: 3600,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr === 'https://api.spotify.com/v1/me') {
            return new Response(
              JSON.stringify({
                id: 'user_2026',
                display_name: 'Rolan Listener',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response('{}', { status: 404 });
        })
      );

      const cbRes = await httpRequest(
        'GET',
        `/api/spotify/callback?code=auth_code_1&state=${encodeURIComponent(state)}`,
        { 'x-forwarded-proto': 'https', host: 'ais-dev.example' }
      );
      expect(cbRes.status).toBe(200);
      const cbCookies = cbRes.headers['set-cookie'] ?? [];
      expect(cbCookies.some((c) => c.includes('Partitioned') && c.includes('SameSite=None'))).toBe(true);

      // Single-use pollToken handoff works across partitions and sets Partitioned cookie
      const statusRes = await httpRequest(
        'GET',
        `/api/spotify/auth-status?pollToken=${authPayload.pollToken}`,
        { 'x-forwarded-proto': 'https', host: 'ais-dev.example' }
      );
      expect(statusRes.status).toBe(200);
      const handoff = JSON.parse(statusRes.body) as {
        status: string;
        sessionToken: string;
        user: { id: string; displayName: string; product: string };
      };
      expect(handoff.status).toBe('success');
      expect(handoff.user.id).toBe('user_2026');
      expect(handoff.user.product).toBe('unknown');
      expect(statusRes.headers['set-cookie']?.some((c) => c.includes('Partitioned'))).toBe(true);

      // Repeat claim is denied (single-use)
      const secondClaim = await httpRequest(
        'GET',
        `/api/spotify/auth-status?pollToken=${authPayload.pollToken}`
      );
      expect(JSON.parse(secondClaim.body).status).toBe('not_found');

      // Calling /api/spotify/me with Bearer token and no cookies pins the Partitioned cookie
      const meRes = await httpRequest('GET', '/api/spotify/me', {
        'x-forwarded-proto': 'https',
        host: 'ais-dev.example',
        authorization: `Bearer ${handoff.sessionToken}`,
      });
      expect(meRes.status).toBe(200);
      const meJson = JSON.parse(meRes.body) as { connected: boolean; user: { id: string } };
      expect(meJson.connected).toBe(true);
      expect(meJson.user.id).toBe('user_2026');
      expect(meRes.headers['set-cookie']?.some((c) => c.includes('Partitioned'))).toBe(true);

      // 403 User Management error recorded cleanly via pollToken
      const errAuthRes = await httpRequest('GET', `/api/spotify/auth-url?clientId=${testClientId}`);
      const errAuth = JSON.parse(errAuthRes.body) as { url: string; pollToken: string };
      const errState = new URL(errAuth.url).searchParams.get('state') || '';
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const urlStr = String(input);
          if (urlStr === 'https://accounts.spotify.com/api/token') {
            return new Response(
              JSON.stringify({ access_token: 't1', refresh_token: 'r1', expires_in: 3600 }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response('User not registered in developer dashboard', { status: 403 });
        })
      );
      const cb403 = await httpRequest(
        'GET',
        `/api/spotify/callback?code=c2&state=${encodeURIComponent(errState)}`
      );
      expect(cb403.status).toBe(403);
      const errHandoffRes = await httpRequest(
        'GET',
        `/api/spotify/auth-status?pollToken=${errAuth.pollToken}`
      );
      const errHandoff = JSON.parse(errHandoffRes.body) as { status: string; error: string };
      expect(errHandoff.status).toBe('error');
      expect(errHandoff.error).toContain('User Management');

      // Logout clears both bearer and cookie session
      const logoutRes = await httpRequest('POST', '/api/spotify/logout', {
        'x-requested-with': 'Verlune',
        authorization: `Bearer ${handoff.sessionToken}`,
        cookie: `lyssnup_spotify_sid=${handoff.sessionToken}`,
      });
      expect(logoutRes.status).toBe(200);
      const meAfterLogout = await httpRequest('GET', '/api/spotify/me', {
        cookie: `lyssnup_spotify_sid=${handoff.sessionToken}`,
      });
      expect(JSON.parse(meAfterLogout.body)).toEqual({ connected: false, user: null });
    } finally {
      vi.stubGlobal('fetch', originalFetch);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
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

describe('Mobile phone audio playback without silent-WAV hijacking', () => {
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
      location: { href: 'https://verlune.example/' },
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
        state = 'running';
        currentTime = 0;
        destination = {};
        resume = vi.fn(() => Promise.resolve());
        close = vi.fn(() => Promise.resolve());
        createGain = vi.fn(() => ({
          gain: { value: 1, cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        }));
        createAnalyser = vi.fn(() => ({
          fftSize: 2048,
          smoothingTimeConstant: 0.32,
          minDecibels: -88,
          maxDecibels: -16,
          connect: vi.fn(),
        }));
        createBiquadFilter = vi.fn(() => ({
          type: 'peaking',
          frequency: { value: 1000 },
          Q: { value: 1 },
          gain: { value: 0 },
          connect: vi.fn(),
        }));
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

  it('LocalWebAudioAdapter plays real audio URL natively on mobile without AudioContext or silent data URI', async () => {
    const adapter = new LocalWebAudioAdapter();
    // Simulate real App.tsx call sequence: prepareForUserGesture -> load -> prepareForUserGesture -> play
    adapter.prepareForUserGesture(false);
    expect(audioCtxConstructed).toBe(0);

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
    adapter.prepareForUserGesture(false);
    await adapter.play();

    expect(audioCtxConstructed).toBe(0);
    const activeEl = adapter.getMediaElement() as unknown as MockMobileAudioElement;
    expect(activeEl).toBeTruthy();
    expect(activeEl.attributes.playsinline).toBe('');
    expect(activeEl.src).toBe('https://example.com/audio.mp3');
    expect(activeEl.src.startsWith('data:')).toBe(false);
    expect(activeEl.muted).toBe(false);
    expect(activeEl.volume).toBeGreaterThan(0);
    expect(activeEl.paused).toBe(false);
    expect(activeEl.playCalls).toBe(1);
    adapter.dispose();
  });

  it('RadioAdapter always attaches the real live stream URL on mobile even when prepareForUserGesture runs right before play()', async () => {
    const adapter = new RadioAdapter();
    // Simulate real App.tsx call sequence: prepareForUserGesture -> load -> prepareForUserGesture -> play
    adapter.prepareForUserGesture();
    expect(audioCtxConstructed).toBe(0);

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
    adapter.prepareForUserGesture();
    await adapter.play();

    const activeEl = adapter.getMediaElement() as unknown as MockMobileAudioElement;
    expect(audioCtxConstructed).toBe(0);
    expect(activeEl).toBeTruthy();
    expect(activeEl.attributes.playsinline).toBe('');
    expect(activeEl.src).toBe(
      `/api/radio-stream?url=${encodeURIComponent('https://stream.example.com/live.mp3')}`
    );
    expect(activeEl.src.startsWith('data:')).toBe(false);
    expect(activeEl.muted).toBe(false);
    expect(activeEl.volume).toBeGreaterThan(0);
    expect(activeEl.paused).toBe(false);
    expect(activeEl.playCalls).toBe(1);
    adapter.dispose();
  });

  it('SpotifyAdapter reports account_error as Premium required error (not no-credentials) while signed in and honors logout', async () => {
    connectionStatusStore.resetForTesting();
    const listeners = new Map<string, (data: unknown) => void>();

    (window as unknown as { Spotify?: unknown }).Spotify = {
      Player: class {
        connect = vi.fn(async () => true);
        disconnect = vi.fn();
        addListener = vi.fn((event: string, cb: (data: unknown) => void) => {
          listeners.set(event, cb);
        });
      },
    };

    const sharedAudio = new LocalWebAudioAdapter();
    const spotifyAdapter = new SpotifyAdapter(sharedAudio);
    spotifyAdapter.configureSession(true);

    // Wait briefly for loadSpotifySdkScript + Player construction
    await new Promise((r) => setTimeout(r, 30));
    const accountCb = listeners.get('account_error');
    expect(accountCb).toBeTypeOf('function');
    accountCb?.({ message: 'This functionality is restricted to premium users only' });

    const snapAfterAccountErr = connectionStatusStore.getSnapshot().sources.spotify;
    expect(snapAfterAccountErr.phase).toBe('error');
    expect(snapAfterAccountErr.label).toBe('Premium required');

    // Logging out resets phase back to no-credentials and blocks late SDK callbacks
    spotifyAdapter.configureSession(false);
    const readyCb = listeners.get('ready');
    readyCb?.({ device_id: 'stale_device_123' });

    const snapAfterLogout = connectionStatusStore.getSnapshot().sources.spotify;
    expect(snapAfterLogout.phase).toBe('no-credentials');
    expect(spotifyAdapter.getStatus().sdkReady).toBe(false);

    spotifyAdapter.dispose();
    sharedAudio.dispose();
    delete (window as unknown as { Spotify?: unknown }).Spotify;
  });
});

describe('Spotify post-login SDK initialization & playback without reload', () => {
  const originalNavigator = globalThis.navigator;
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;

  const makeSpotifyTrack = (id = 'sp-track-1'): Track => ({
    id,
    title: 'Post-Login Track',
    artist: 'Test Artist',
    album: 'Test Album',
    duration: 180,
    coverUrl: '',
    palette: {
      primary: '#1DB954',
      secondary: '#070709',
      tertiary: '#9CA3AF',
      glow: 'rgba(29, 185, 84, 0.35)',
    },
    source: 'spotify',
    qualityBadge: 'SPOTIFY',
    sampleRate: '44.1 kHz',
    bitDepth: 'Lossy',
    format: 'OGG',
    lrcLyrics: '',
    spotifyUri: `spotify:track:${id}`,
    spotifyId: id,
  });

  beforeEach(() => {
    connectionStatusStore.resetForTesting();
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      maxTouchPoints: 0,
      onLine: true,
    });
    vi.stubGlobal('window', {
      self: undefined as unknown,
      top: undefined as unknown,
      location: { href: 'https://verlune.example/' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      setTimeout: (...args: Parameters<typeof globalThis.setTimeout>) => globalThis.setTimeout(...args),
      clearTimeout: (...args: Parameters<typeof globalThis.clearTimeout>) => globalThis.clearTimeout(...args),
      setInterval: (...args: Parameters<typeof globalThis.setInterval>) => globalThis.setInterval(...args),
      clearInterval: (...args: Parameters<typeof globalThis.clearInterval>) => globalThis.clearInterval(...args),
      localStorage: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
      },
      matchMedia: vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    (window as unknown as { self: unknown; top: unknown }).self = window;
    (window as unknown as { self: unknown; top: unknown }).top = window;
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Object.defineProperty(globalThis, 'navigator', { value: originalNavigator, configurable: true });
    Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    Object.defineProperty(globalThis, 'document', { value: originalDocument, configurable: true });
  });

  it('ignores redundant configureSession(true) calls during login without aborting SDK initialization', async () => {
    const instances: Array<{ listeners: Map<string, (data?: unknown) => void> }> = [];
    let resolveConnect!: (ok: boolean) => void;
    const connectPromise = new Promise<boolean>((resolve) => {
      resolveConnect = resolve;
    });

    (window as unknown as { Spotify?: unknown }).Spotify = {
      Player: class {
        listeners = new Map<string, (data?: unknown) => void>();
        connect = vi.fn(() => connectPromise);
        disconnect = vi.fn();
        activateElement = vi.fn(async () => undefined);
        addListener = vi.fn((event: string, cb: (data?: unknown) => void) => {
          this.listeners.set(event, cb);
        });
        constructor() {
          instances.push(this);
        }
      },
    };

    const sharedAudio = new LocalWebAudioAdapter();
    const spotifyAdapter = new SpotifyAdapter(sharedAudio);

    spotifyAdapter.configureSession(true);
    // Redundant call (e.g. provider state sync) must not bump sessionEpoch or reconstruct player
    spotifyAdapter.configureSession(true);

    await Promise.resolve();
    expect(instances.length).toBe(1);

    resolveConnect(true);
    await Promise.resolve();
    instances[0].listeners.get('ready')?.({ device_id: 'dev_repeat_1' });
    await spotifyAdapter.ensureSdkInitialized();

    expect(instances.length).toBe(1);
    expect(spotifyAdapter.getStatus().sdkReady).toBe(true);
    expect(spotifyAdapter.getStatus().sdkDeviceId).toBe('dev_repeat_1');

    spotifyAdapter.dispose();
    sharedAudio.dispose();
  });

  it('recovers cleanly across configureSession(true -> false -> true) without requiring page reload', async () => {
    const instances: Array<{
      listeners: Map<string, (data?: unknown) => void>;
      resolveConnect: (ok: boolean) => void;
    }> = [];

    (window as unknown as { Spotify?: unknown }).Spotify = {
      Player: class {
        listeners = new Map<string, (data?: unknown) => void>();
        resolveConnect!: (ok: boolean) => void;
        connect = vi.fn(
          () =>
            new Promise<boolean>((resolve) => {
              this.resolveConnect = resolve;
            })
        );
        disconnect = vi.fn();
        activateElement = vi.fn(async () => undefined);
        addListener = vi.fn((event: string, cb: (data?: unknown) => void) => {
          this.listeners.set(event, cb);
        });
        constructor() {
          instances.push(this);
        }
      },
    };

    const sharedAudio = new LocalWebAudioAdapter();
    const spotifyAdapter = new SpotifyAdapter(sharedAudio);

    // First login starts connecting
    spotifyAdapter.configureSession(true);
    await Promise.resolve();
    expect(instances.length).toBe(1);

    // Logout mid-connect then immediately log back in
    spotifyAdapter.configureSession(false);
    spotifyAdapter.configureSession(true);
    await Promise.resolve();
    expect(instances.length).toBe(2);

    // Stale first player resolves & fires 'ready' — must be ignored cleanly
    instances[0].resolveConnect(true);
    await Promise.resolve();
    instances[0].listeners.get('ready')?.({ device_id: 'stale_device' });
    expect(spotifyAdapter.getStatus().sdkReady).toBe(false);

    // Fresh second player resolves & fires 'ready' — must succeed without reload
    instances[1].resolveConnect(true);
    await Promise.resolve();
    instances[1].listeners.get('ready')?.({ device_id: 'fresh_device' });
    await spotifyAdapter.ensureSdkInitialized();

    expect(spotifyAdapter.getStatus().sdkReady).toBe(true);
    expect(spotifyAdapter.getStatus().sdkDeviceId).toBe('fresh_device');

    spotifyAdapter.dispose();
    sharedAudio.dispose();
  });

  it('synchronously creates and activates Spotify.Player in prepareForUserGesture and reuses it during init', async () => {
    let createdCount = 0;
    let disconnectCount = 0;
    const activateSpy = vi.fn(async () => undefined);
    const listeners = new Map<string, (data?: unknown) => void>();

    const sharedAudio = new LocalWebAudioAdapter();
    const spotifyAdapter = new SpotifyAdapter(sharedAudio);

    // Simulate login completing before global Spotify SDK script finished defining window.Spotify
    spotifyAdapter.configureSession(true);
    await Promise.resolve();
    expect(spotifyAdapter.getStatus().sdkReady).toBe(false);

    // SDK script finishes loading just before user clicks Play
    (window as unknown as { Spotify?: unknown }).Spotify = {
      Player: class {
        connect = vi.fn(async () => {
          listeners.get('ready')?.({ device_id: 'gesture_dev_1' });
          return true;
        });
        disconnect = vi.fn(() => {
          disconnectCount += 1;
        });
        activateElement = activateSpy;
        addListener = vi.fn((event: string, cb: (data?: unknown) => void) => {
          listeners.set(event, cb);
        });
        constructor() {
          createdCount += 1;
        }
      },
    };

    // Must synchronously construct + activateElement inside the click gesture
    spotifyAdapter.prepareForUserGesture();
    expect(createdCount).toBe(1);
    expect(activateSpy).toHaveBeenCalledTimes(1);

    await spotifyAdapter.ensureSdkInitialized();
    expect(createdCount).toBe(1);
    expect(disconnectCount).toBe(0);
    expect(spotifyAdapter.getStatus().sdkReady).toBe(true);
    expect(spotifyAdapter.getStatus().sdkDeviceId).toBe('gesture_dev_1');

    spotifyAdapter.dispose();
    sharedAudio.dispose();
  });

  it('reports audio-blocked state when Spotify SDK emits autoplay_failed', async () => {
    const listeners = new Map<string, (data?: unknown) => void>();
    (window as unknown as { Spotify?: unknown }).Spotify = {
      Player: class {
        connect = vi.fn(async () => {
          listeners.get('ready')?.({ device_id: 'autoplay_dev' });
          return true;
        });
        disconnect = vi.fn();
        activateElement = vi.fn(async () => undefined);
        addListener = vi.fn((event: string, cb: (data?: unknown) => void) => {
          listeners.set(event, cb);
        });
      },
    };

    const sharedAudio = new LocalWebAudioAdapter();
    const spotifyAdapter = new SpotifyAdapter(sharedAudio);
    spotifyAdapter.configureSession(true);
    await spotifyAdapter.ensureSdkInitialized();

    const onPlayStateChange = vi.fn();
    const onError = vi.fn();
    await spotifyAdapter.load(makeSpotifyTrack(), {
      onTimeUpdate: vi.fn(),
      onDurationChange: vi.fn(),
      onEnded: vi.fn(),
      onError,
      onPlayStateChange,
    });

    listeners.get('autoplay_failed')?.();

    const snap = connectionStatusStore.getSnapshot().sources.spotify;
    expect(snap.phase).toBe('audio-blocked');
    expect(snap.action?.kind).toBe('unlock-audio');
    expect(onPlayStateChange).toHaveBeenCalledWith(false);
    expect(onError).toHaveBeenCalled();

    spotifyAdapter.dispose();
    sharedAudio.dispose();
  });

  it('waits past 5s for cold-start post-login SDK ready before playing without page reload', async () => {
    vi.useFakeTimers();
    const listeners = new Map<string, (data?: unknown) => void>();

    (window as unknown as { Spotify?: unknown }).Spotify = {
      Player: class {
        connect = vi.fn(async () => {
          window.setTimeout(() => {
            listeners.get('ready')?.({ device_id: 'cold_start_dev' });
          }, 6000);
          return true;
        });
        disconnect = vi.fn();
        activateElement = vi.fn(async () => undefined);
        setVolume = vi.fn(async () => undefined);
        getCurrentState = vi.fn(async () => null);
        addListener = vi.fn((event: string, cb: (data?: unknown) => void) => {
          listeners.set(event, cb);
        });
      },
    };

    const playOnDeviceSpy = vi
      .spyOn(spotifyService, 'playOnDevice')
      .mockResolvedValue(undefined);

    const sharedAudio = new LocalWebAudioAdapter();
    const spotifyAdapter = new SpotifyAdapter(sharedAudio);

    spotifyAdapter.configureSession(true);
    await spotifyAdapter.load(makeSpotifyTrack('cold_track'), {
      onTimeUpdate: vi.fn(),
      onDurationChange: vi.fn(),
      onEnded: vi.fn(),
      onError: vi.fn(),
    });

    const playPromise = spotifyAdapter.play();
    await vi.advanceTimersByTimeAsync(6100);
    await playPromise;

    expect(playOnDeviceSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        deviceId: 'cold_start_dev',
        uris: ['spotify:track:cold_track'],
      })
    );

    spotifyAdapter.dispose();
    sharedAudio.dispose();
  });
});

describe('Spotify expanded browsing, discography, shows & two-way library sync routes', () => {
  it('requests follow, library-modify, and playlist-modify scopes', () => {
    const scopeList = SPOTIFY_SCOPES.split(/\s+/);
    expect(scopeList).toContain('user-library-modify');
    expect(scopeList).toContain('user-follow-read');
    expect(scopeList).toContain('user-follow-modify');
    expect(scopeList).toContain('playlist-modify-public');
    expect(scopeList).toContain('playlist-modify-private');
  });

  it('proxies expanded search, followed-artists cursor, artist discography fallback, shows, library sync, and playlist edits securely', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/spotify', createSpotifyRouter());
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const originalFetch = globalThis.fetch;

    const httpRequest = (
      method: string,
      path: string,
      headers: Record<string, string> = {},
      body?: unknown
    ): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> =>
      new Promise((resolve, reject) => {
        const serialized = body !== undefined ? JSON.stringify(body) : undefined;
        const reqHeaders: Record<string, string> = { ...headers };
        if (serialized !== undefined) {
          reqHeaders['content-type'] = 'application/json';
          reqHeaders['content-length'] = String(Buffer.byteLength(serialized));
        }
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path,
            method,
            headers: reqHeaders,
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
            res.on('end', () => {
              resolve({
                status: res.statusCode ?? 0,
                headers: res.headers,
                body: Buffer.concat(chunks).toString('utf8'),
              });
            });
          }
        );
        req.on('error', reject);
        if (serialized !== undefined) req.write(serialized);
        req.end();
      });

    try {
      const upstreamUrls: Array<{ method: string; url: string; body?: string }> = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const urlStr = String(input);
          const method = (init?.method || 'GET').toUpperCase();
          upstreamUrls.push({
            method,
            url: urlStr,
            body: typeof init?.body === 'string' ? init.body : undefined,
          });

          if (urlStr === 'https://accounts.spotify.com/api/token') {
            return new Response(
              JSON.stringify({
                access_token: 'tok_sync_1',
                refresh_token: 'ref_sync_1',
                expires_in: 3600,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr === 'https://api.spotify.com/v1/me') {
            return new Response(
              JSON.stringify({ id: 'sync_user_1', display_name: 'Sync Listener' }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr.startsWith('https://api.spotify.com/v1/search?')) {
            return new Response(
              JSON.stringify({
                tracks: { items: [], next: null },
                shows: { items: [{ id: 'show1', name: 'Verlune Cast' }], next: null },
                episodes: { items: [{ id: 'ep1', name: 'Episode 1' }], next: null },
                playlists: { items: [{ id: 'plArt1', name: 'This Is Artist' }], next: null },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr.startsWith('https://api.spotify.com/v1/me/following?type=artist')) {
            if (method === 'PUT') {
              return new Response(null, { status: 204 });
            }
            return new Response(
              JSON.stringify({
                artists: {
                  items: [{ id: 'art2', name: 'Followed Artist' }],
                  cursors: { after: 'art2' },
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr === 'https://api.spotify.com/v1/artists/artABC123') {
            return new Response(
              JSON.stringify({ id: 'artABC123', name: 'Test Artist' }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr.startsWith('https://api.spotify.com/v1/artists/artABC123/albums?')) {
            if (urlStr.includes('limit=20')) {
              return new Response(JSON.stringify({ error: { message: 'Invalid limit' } }), {
                status: 400,
              });
            }
            return new Response(
              JSON.stringify({
                items: [{ id: 'albSingle1', name: 'Single Release', album_type: 'single' }],
                next: 'https://api.spotify.com/v1/artists/artABC123/albums?offset=10',
                total: 14,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr === 'https://api.spotify.com/v1/artists/artABC123/top-tracks') {
            return new Response(JSON.stringify({ tracks: [{ id: 'tr1', name: 'Hit' }] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (urlStr.startsWith('https://api.spotify.com/v1/me/following/contains?')) {
            return new Response(JSON.stringify([true]), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (urlStr === 'https://api.spotify.com/v1/shows/showXYZ9') {
            return new Response(
              JSON.stringify({ id: 'showXYZ9', name: 'Hi-Fi Talk', publisher: 'Verlune' }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr.startsWith('https://api.spotify.com/v1/shows/showXYZ9/episodes?')) {
            if (urlStr.includes('limit=20')) {
              return new Response(JSON.stringify({ error: { message: 'Invalid limit' } }), {
                status: 400,
              });
            }
            return new Response(
              JSON.stringify({
                items: [{ id: 'ep1', name: 'Ep 1', duration_ms: 120000 }],
                next: null,
                total: 1,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr.startsWith('https://api.spotify.com/v1/me/shows/contains?')) {
            return new Response(JSON.stringify([true]), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (urlStr.startsWith('https://api.spotify.com/v1/me/tracks/contains?')) {
            return new Response(JSON.stringify([true, false]), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (urlStr.startsWith('https://api.spotify.com/v1/me/tracks?')) {
            if (method === 'PUT') {
              return new Response(
                JSON.stringify({ error: { status: 403, message: 'Insufficient client scope' } }),
                { status: 403, headers: { 'Content-Type': 'application/json' } }
              );
            }
            return new Response(null, { status: 204 });
          }
          if (urlStr === 'https://api.spotify.com/v1/users/sync_user_1/playlists') {
            return new Response(
              JSON.stringify({ id: 'newPl1', name: 'Late Night Crate', public: false }),
              { status: 201, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr === 'https://api.spotify.com/v1/playlists/newPl1/items') {
            return new Response(JSON.stringify({ snapshot_id: 'snap_1' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response('{}', { status: 404 });
        })
      );

      // Sign in via PKCE handoff to obtain bearer sessionToken
      const testClientId = '0123456789abcdef0123456789abcdef';
      const authUrlRes = await httpRequest('GET', `/api/spotify/auth-url?clientId=${testClientId}`);
      const authPayload = JSON.parse(authUrlRes.body) as { url: string; pollToken: string };
      const state = new URL(authPayload.url).searchParams.get('state') || '';
      await httpRequest('GET', `/api/spotify/callback?code=c1&state=${encodeURIComponent(state)}`);
      const handoffRes = await httpRequest(
        'GET',
        `/api/spotify/auth-status?pollToken=${authPayload.pollToken}`
      );
      const { sessionToken } = JSON.parse(handoffRes.body) as { sessionToken: string };
      const authHeaders = {
        authorization: `Bearer ${sessionToken}`,
        'x-requested-with': 'Verlune',
      };

      // 1. Search with podcasts + episodes + offset
      const searchRes = await httpRequest(
        'GET',
        '/api/spotify/search?q=ambient&type=track,show,episode&offset=10',
        authHeaders
      );
      expect(searchRes.status).toBe(200);
      expect(
        upstreamUrls.some(
          (u) =>
            u.url.includes('/v1/search?') &&
            u.url.includes('type=track%2Cshow%2Cepisode') &&
            u.url.includes('offset=10')
        )
      ).toBe(true);

      // 2. Followed artists cursor pagination
      const followedRes = await httpRequest(
        'GET',
        '/api/spotify/library?section=followed-artists&after=art1&limit=20',
        authHeaders
      );
      expect(followedRes.status).toBe(200);
      expect(
        upstreamUrls.some((u) =>
          u.url.includes('/v1/me/following?type=artist&limit=20&after=art1')
        )
      ).toBe(true);

      // 3. Artist details + 400 -> limit=10 fallback + following status
      const artistRes = await httpRequest('GET', '/api/spotify/artists/artABC123', authHeaders);
      expect(artistRes.status).toBe(200);
      const artistJson = JSON.parse(artistRes.body) as {
        isFollowing: boolean;
        albumsHasMore: boolean;
        albumsTotal: number;
        albums: Array<{ id: string }>;
        playlists: Array<{ id: string }>;
      };
      expect(artistJson.isFollowing).toBe(true);
      expect(artistJson.albumsHasMore).toBe(true);
      expect(artistJson.albumsTotal).toBe(14);
      expect(artistJson.albums[0]?.id).toBe('albSingle1');
      expect(artistJson.playlists[0]?.id).toBe('plArt1');

      // 4. Filtered artist discography pagination
      const discogRes = await httpRequest(
        'GET',
        '/api/spotify/artists/artABC123/albums?includeGroups=single&offset=10&limit=20',
        authHeaders
      );
      expect(discogRes.status).toBe(200);
      expect(
        upstreamUrls.some((u) =>
          u.url.includes('/v1/artists/artABC123/albums?include_groups=single&limit=10&offset=10')
        )
      ).toBe(true);

      // 5. Show detail + 400 -> limit=10 fallback + saved check
      const showRes = await httpRequest('GET', '/api/spotify/shows/showXYZ9', authHeaders);
      expect(showRes.status).toBe(200);
      const showJson = JSON.parse(showRes.body) as {
        show: { id: string };
        episodes: { items: Array<{ id: string }> };
        isSaved: boolean;
      };
      expect(showJson.show.id).toBe('showXYZ9');
      expect(showJson.episodes.items[0]?.id).toBe('ep1');
      expect(showJson.isSaved).toBe(true);

      // 6. Library contains + insufficientScope 403 detection + valid DELETE + CSRF enforcement
      const containsRes = await httpRequest(
        'GET',
        '/api/spotify/library/contains?type=tracks&ids=t1,t2',
        authHeaders
      );
      expect(containsRes.status).toBe(200);
      expect(JSON.parse(containsRes.body)).toEqual({ map: { t1: true, t2: false } });

      const noCsrfRes = await httpRequest(
        'PUT',
        '/api/spotify/library/tracks',
        { authorization: `Bearer ${sessionToken}` },
        { ids: ['t1'] }
      );
      expect(noCsrfRes.status).toBe(403);

      const insufficientRes = await httpRequest(
        'PUT',
        '/api/spotify/library/tracks',
        authHeaders,
        { ids: ['t1'] }
      );
      expect(insufficientRes.status).toBe(403);
      expect(JSON.parse(insufficientRes.body).insufficientScope).toBe(true);

      const removeTrackRes = await httpRequest(
        'DELETE',
        '/api/spotify/library/tracks',
        authHeaders,
        { ids: ['t1'] }
      );
      expect(removeTrackRes.status).toBe(200);

      // 7. Create playlist + add/remove tracks with URI validation
      const createPlRes = await httpRequest(
        'POST',
        '/api/spotify/playlists',
        authHeaders,
        { name: 'Late Night Crate', isPublic: false }
      );
      expect(createPlRes.status).toBe(201);
      expect(JSON.parse(createPlRes.body).id).toBe('newPl1');

      const badUriRes = await httpRequest(
        'POST',
        '/api/spotify/playlists/newPl1/tracks',
        authHeaders,
        { uris: ['https://evil.example/track'] }
      );
      expect(badUriRes.status).toBe(400);

      const addPlTrackRes = await httpRequest(
        'POST',
        '/api/spotify/playlists/newPl1/tracks',
        authHeaders,
        { uris: ['spotify:track:abc123'] }
      );
      expect(addPlTrackRes.status).toBe(200);

      const removePlTrackRes = await httpRequest(
        'DELETE',
        '/api/spotify/playlists/newPl1/tracks',
        authHeaders,
        { uris: ['spotify:track:abc123'] }
      );
      expect(removePlTrackRes.status).toBe(200);
    } finally {
      vi.stubGlobal('fetch', originalFetch);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});


