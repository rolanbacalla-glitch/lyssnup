import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlaybackManager } from '../../src/audio/PlaybackManager';
import { WasapiAdapter } from '../../src/audio/WasapiAdapter';
import {
  buildWasapiOutputDevices,
  canTrackUseWasapi,
  formatSampleRateKhz,
  sanitiseWasapiEngineUrl,
  WasapiEngineService,
  wasapiEngineService,
  type WasapiEndpointInfo,
} from '../../src/services/wasapiEngineService';
import type { Track } from '../../src/types/media';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'track-1',
    title: 'Kind of Blue',
    artist: 'Miles Davis',
    album: 'Kind of Blue',
    duration: 320,
    coverUrl: '',
    palette: { primary: '#111', secondary: '#222', tertiary: '#333', glow: '#444' },
    source: 'local',
    qualityBadge: 'FLAC 24-bit/192kHz',
    sampleRate: '192 kHz',
    bitDepth: '24-bit',
    format: 'FLAC',
    lrcLyrics: '',
    ...overrides,
  };
}

describe('Windows WASAPI integration', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    wasapiEngineService.disconnectCompanion();
  });

  describe('sanitiseWasapiEngineUrl', () => {
    it('accepts localhost and 127.0.0.1 loopback URLs and strips paths/queries', () => {
      expect(sanitiseWasapiEngineUrl('http://127.0.0.1:17821')).toBe('http://127.0.0.1:17821');
      expect(sanitiseWasapiEngineUrl('http://localhost:17821/health?foo=1')).toBe(
        'http://localhost:17821'
      );
      expect(sanitiseWasapiEngineUrl('https://127.0.0.1:17821/')).toBe('https://127.0.0.1:17821');
    });

    it('rejects non-loopback hosts and unsafe schemes', () => {
      expect(sanitiseWasapiEngineUrl('http://192.168.1.50:17821')).toBeNull();
      expect(sanitiseWasapiEngineUrl('https://example.com:17821')).toBeNull();
      expect(sanitiseWasapiEngineUrl('javascript:alert(1)')).toBeNull();
      expect(sanitiseWasapiEngineUrl('file:///C:/engine.exe')).toBeNull();
      expect(sanitiseWasapiEngineUrl('')).toBeNull();
    });
  });

  describe('canTrackUseWasapi', () => {
    it('allows local, UPnP, radio, podcast, and audiobook tracks with real media URLs', () => {
      expect(canTrackUseWasapi(makeTrack({ source: 'local', objectUrl: 'blob:http://localhost/1' }))).toBe(true);
      expect(canTrackUseWasapi(makeTrack({ source: 'upnp', streamUrl: 'http://192.168.1.10/song.flac' }))).toBe(true);
      expect(canTrackUseWasapi(makeTrack({ source: 'radio', streamUrl: 'https://stream.radio.example/live.aac' }))).toBe(true);
      expect(canTrackUseWasapi(makeTrack({ source: 'podcast', streamUrl: 'https://cdn.pod.example/ep1.mp3' }))).toBe(true);
      expect(canTrackUseWasapi(makeTrack({ source: 'audiobook', streamUrl: 'https://abs.example/book.m4b' }))).toBe(true);
    });

    it('keeps DRM/embed sources and synth-only local tracks on browser adapters', () => {
      expect(canTrackUseWasapi(makeTrack({ source: 'local', objectUrl: undefined, streamUrl: undefined }))).toBe(false);
      expect(canTrackUseWasapi(makeTrack({ source: 'spotify', streamUrl: 'https://open.spotify.com/track/1' }))).toBe(false);
      expect(canTrackUseWasapi(makeTrack({ source: 'youtube-music', youtubeVideoId: 'abc' }))).toBe(false);
      expect(canTrackUseWasapi(makeTrack({ source: 'mixcloud', mixcloudKey: '/dj/mix/' }))).toBe(false);
      expect(canTrackUseWasapi(makeTrack({ source: 'soundcloud', soundcloudUrl: 'https://soundcloud.com/a/b' }))).toBe(false);
      expect(canTrackUseWasapi(null)).toBe(false);
    });
  });

  describe('buildWasapiOutputDevices & formatSampleRateKhz', () => {
    it('formats integer and fractional kHz sample rates cleanly', () => {
      expect(formatSampleRateKhz(44_100)).toBe('44.1 kHz');
      expect(formatSampleRateKhz(48_000)).toBe('48 kHz');
      expect(formatSampleRateKhz(88_200)).toBe('88.2 kHz');
      expect(formatSampleRateKhz(192_000)).toBe('192 kHz');
      expect(formatSampleRateKhz(384_000)).toBe('384 kHz');
    });

    it('classifies USB DACs in Exclusive mode as bit-perfect lossless and respects Shared preference', () => {
      const endpoints: WasapiEndpointInfo[] = [
        {
          id: '{0.0.0.00000000}.{dac-1}',
          name: 'Topping E30 II USB DAC',
          isDefault: false,
          channels: 2,
          mixFormatSampleRate: 48_000,
          mixFormatBitDepth: 24,
          maxSampleRate: 384_000,
          maxBitDepth: 32,
          supportedSampleRates: [44_100, 48_000, 96_000, 192_000, 384_000],
          exclusiveSupported: true,
        },
        {
          id: '{0.0.0.00000000}.{spk-1}',
          name: 'Realtek High Definition Audio',
          isDefault: true,
          channels: 2,
          mixFormatSampleRate: 48_000,
          mixFormatBitDepth: 24,
          maxSampleRate: 48_000,
          maxBitDepth: 24,
          supportedSampleRates: [48_000],
          exclusiveSupported: false,
        },
      ];

      const exclusiveList = buildWasapiOutputDevices(endpoints, 'exclusive');
      expect(exclusiveList).toHaveLength(2);
      expect(exclusiveList[0]).toMatchObject({
        id: 'wasapi-{0.0.0.00000000}.{dac-1}',
        category: 'usb-dac',
        protocol: 'WASAPI Exclusive',
        wasapiMode: 'exclusive',
        exclusiveMode: true,
        signalPathQuality: 'lossless',
        maxResolution: '32-bit / 384 kHz',
        isNativeWasapi: true,
      });
      // Second endpoint does not support exclusive -> falls back to Shared cleanly
      expect(exclusiveList[1]).toMatchObject({
        category: 'this-computer',
        protocol: 'WASAPI Shared',
        wasapiMode: 'shared',
        exclusiveMode: false,
        signalPathQuality: 'enhanced',
      });

      const sharedList = buildWasapiOutputDevices(endpoints, 'shared');
      expect(sharedList[0].protocol).toBe('WASAPI Shared');
      expect(sharedList[0].exclusiveMode).toBe(false);
    });
  });

  describe('WasapiEngineService & WasapiAdapter', () => {
    it('connects to a local loopback endpoint with Bearer auth, enumerates devices, and stages blob playback', async () => {
      const fetchCalls: Array<{ url: string; method: string; auth: string | null }> = [];

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        const headers = new Headers(init?.headers);
        fetchCalls.push({ url, method, auth: headers.get('Authorization') });

        if (url === 'blob:http://localhost/flac-1') {
          return new Response(new Uint8Array([0x66, 0x4c, 0x61, 0x43]), { status: 200 });
        }
        if (url.endsWith('/health')) {
          return new Response(
            JSON.stringify({
              ok: true,
              engine: 'verlune-wasapi-engine',
              version: '1.0.0',
              platform: 'windows',
              exclusiveSupported: true,
            }),
            { status: 200 }
          );
        }
        if (url.endsWith('/api/devices')) {
          return new Response(
            JSON.stringify({
              defaultDeviceId: 'dac-1',
              devices: [
                {
                  id: 'dac-1',
                  name: 'Schiit Modi+ USB DAC',
                  isDefault: true,
                  channels: 2,
                  mixFormatSampleRate: 48_000,
                  mixFormatBitDepth: 24,
                  maxSampleRate: 192_000,
                  maxBitDepth: 24,
                  supportedSampleRates: [44_100, 48_000, 96_000, 192_000],
                  exclusiveSupported: true,
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.endsWith('/api/stage')) {
          return new Response(JSON.stringify({ stagedId: '550e8400-e29b-41d4-a716-446655440000', bytes: 4 }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch;

      const engine = new WasapiEngineService();
      const status = await engine.connectToEndpoint(
        'http://127.0.0.1:17821',
        'secret-session-token',
        'electron'
      );

      expect(status.connected).toBe(true);
      expect(status.exclusiveSupported).toBe(true);
      expect(status.endpoints).toHaveLength(1);
      expect(status.endpoints[0].name).toBe('Schiit Modi+ USB DAC');

      const adapter = new WasapiAdapter(engine);
      adapter.setTarget({
        deviceId: 'dac-1',
        deviceName: 'Schiit Modi+ USB DAC',
        mode: 'exclusive',
      });

      const onTimeUpdate = vi.fn();
      const onDurationChange = vi.fn();
      const onEnded = vi.fn();
      const onError = vi.fn();
      const onMetadataUpdate = vi.fn();

      await adapter.load(
        makeTrack({ source: 'local', objectUrl: 'blob:http://localhost/flac-1', format: 'FLAC' }),
        {
          onTimeUpdate,
          onDurationChange,
          onEnded,
          onError,
          onMetadataUpdate,
        }
      );

      await adapter.play();
      adapter.seek(42);
      adapter.setVolume(0.75, false);

      expect(
        fetchCalls.some(
          (c) =>
            c.url === 'http://127.0.0.1:17821/api/stage' &&
            c.method === 'POST' &&
            c.auth === 'Bearer secret-session-token'
        )
      ).toBe(true);
      expect(
        fetchCalls.some(
          (c) =>
            c.url === 'http://127.0.0.1:17821/api/load' &&
            c.auth === 'Bearer secret-session-token'
        )
      ).toBe(true);
      expect(
        fetchCalls.some(
          (c) =>
            c.url === 'http://127.0.0.1:17821/api/play' &&
            c.auth === 'Bearer secret-session-token'
        )
      ).toBe(true);

      adapter.dispose();
      engine.disconnectSocket();
    });
  });

  describe('PlaybackManager WASAPI routing and fallback', () => {
    it('routes compatible lossless tracks to WasapiAdapter when connected and falls back cleanly on load error', async () => {
      const manager = new PlaybackManager();
      const localLoadSpy = vi
        .spyOn(manager.localAdapter, 'load')
        .mockResolvedValue(undefined);
      const wasapiLoadSpy = vi
        .spyOn(manager.wasapiAdapter, 'load')
        .mockResolvedValue(undefined);
      const statusSpy = vi.spyOn(wasapiEngineService, 'getStatus').mockReturnValue({
        enabled: true,
        connected: true,
        available: true,
        source: 'electron',
        isWindowsClient: true,
        engineVersion: '1.0.0',
        exclusiveSupported: true,
        preferredMode: 'exclusive',
        url: 'http://127.0.0.1:17821',
        endpoints: [],
        defaultDeviceId: 'dac-1',
        activePlayback: null,
        error: null,
      });

      manager.setWasapiOutput({
        deviceId: 'dac-1',
        deviceName: 'Chord Mojo 2',
        mode: 'exclusive',
      });

      const callbacks = {
        onTimeUpdate: vi.fn(),
        onDurationChange: vi.fn(),
        onEnded: vi.fn(),
        onError: vi.fn(),
      };

      const flacTrack = makeTrack({
        id: 'flac-track',
        source: 'local',
        objectUrl: 'blob:http://localhost/track.flac',
      });

      await manager.loadTrack(flacTrack, callbacks);
      expect(wasapiLoadSpy).toHaveBeenCalledTimes(1);
      expect(localLoadSpy).not.toHaveBeenCalled();
      expect(manager.isWasapiActiveForCurrentTrack()).toBe(true);

      // Now simulate WASAPI engine failure -> PlaybackManager must gracefully fall back to LocalWebAudioAdapter
      wasapiLoadSpy.mockRejectedValueOnce(new Error('WASAPI exclusive lock held by another app'));
      await manager.loadTrack(
        makeTrack({
          id: 'flac-track-2',
          source: 'local',
          objectUrl: 'blob:http://localhost/track2.flac',
        }),
        callbacks
      );
      expect(localLoadSpy).toHaveBeenCalledTimes(1);
      expect(manager.isWasapiActiveForCurrentTrack()).toBe(false);

      statusSpy.mockRestore();
      manager.dispose();
    });

    it('keeps Spotify tracks on SpotifyAdapter even when a WASAPI output is selected', async () => {
      const manager = new PlaybackManager();
      const spotifyLoadSpy = vi
        .spyOn(manager.spotifyAdapter, 'load')
        .mockResolvedValue(undefined);
      const wasapiLoadSpy = vi
        .spyOn(manager.wasapiAdapter, 'load')
        .mockResolvedValue(undefined);
      const statusSpy = vi.spyOn(wasapiEngineService, 'getStatus').mockReturnValue({
        enabled: true,
        connected: true,
        available: true,
        source: 'electron',
        isWindowsClient: true,
        engineVersion: '1.0.0',
        exclusiveSupported: true,
        preferredMode: 'exclusive',
        url: 'http://127.0.0.1:17821',
        endpoints: [],
        defaultDeviceId: 'dac-1',
        activePlayback: null,
        error: null,
      });

      manager.setWasapiOutput({
        deviceId: 'dac-1',
        deviceName: 'Chord Mojo 2',
        mode: 'exclusive',
      });

      await manager.loadTrack(
        makeTrack({
          id: 'sp-1',
          source: 'spotify',
          spotifyUri: 'spotify:track:123',
        }),
        {
          onTimeUpdate: vi.fn(),
          onDurationChange: vi.fn(),
          onEnded: vi.fn(),
          onError: vi.fn(),
        }
      );

      expect(spotifyLoadSpy).toHaveBeenCalledTimes(1);
      expect(wasapiLoadSpy).not.toHaveBeenCalled();
      expect(manager.isWasapiActiveForCurrentTrack()).toBe(false);

      statusSpy.mockRestore();
      manager.dispose();
    });

    it('hands off playback seamlessly via rerouteCurrentTrack when toggling between Browser and WASAPI mid-song', async () => {
      const manager = new PlaybackManager();
      const localLoadSpy = vi
        .spyOn(manager.localAdapter, 'load')
        .mockResolvedValue(undefined);
      const wasapiLoadSpy = vi
        .spyOn(manager.wasapiAdapter, 'load')
        .mockResolvedValue(undefined);
      const wasapiSeekSpy = vi
        .spyOn(manager.wasapiAdapter, 'seek')
        .mockImplementation(() => undefined);
      const wasapiPlaySpy = vi
        .spyOn(manager.wasapiAdapter, 'play')
        .mockResolvedValue(undefined);
      const statusSpy = vi.spyOn(wasapiEngineService, 'getStatus').mockReturnValue({
        enabled: true,
        connected: true,
        available: true,
        source: 'electron',
        isWindowsClient: true,
        engineVersion: '1.0.0',
        exclusiveSupported: true,
        preferredMode: 'exclusive',
        url: 'http://127.0.0.1:17821',
        endpoints: [],
        defaultDeviceId: 'dac-1',
        activePlayback: null,
        error: null,
      });

      const flacTrack = makeTrack({
        id: 'handoff-track',
        source: 'local',
        objectUrl: 'blob:http://localhost/handoff.flac',
      });
      const callbacks = {
        onTimeUpdate: vi.fn(),
        onDurationChange: vi.fn(),
        onEnded: vi.fn(),
        onError: vi.fn(),
      };

      // Start on browser Web Audio
      await manager.loadTrack(flacTrack, callbacks);
      expect(localLoadSpy).toHaveBeenCalledTimes(1);
      expect(manager.isWasapiActiveForCurrentTrack()).toBe(false);

      // Switch to WASAPI Exclusive mid-track at 54 seconds
      manager.setWasapiOutput({
        deviceId: 'dac-1',
        deviceName: 'Chord Mojo 2',
        mode: 'exclusive',
      });
      const rerouted = await manager.rerouteCurrentTrack(54, true);
      expect(rerouted).toBe(true);
      expect(wasapiLoadSpy).toHaveBeenCalledTimes(1);
      expect(wasapiSeekSpy).toHaveBeenCalledWith(54);
      expect(wasapiPlaySpy).toHaveBeenCalledTimes(1);
      expect(manager.isWasapiActiveForCurrentTrack()).toBe(true);

      statusSpy.mockRestore();
      manager.dispose();
    });

    it('does not trigger onError or pause playback when a non-fatal Exclusive-to-Shared fallback notice arrives', async () => {
      const engine = new WasapiEngineService();
      vi.spyOn(engine, 'loadTrack').mockResolvedValue(undefined);
      vi.spyOn(engine, 'play').mockResolvedValue(undefined);
      vi.spyOn(engine, 'stop').mockResolvedValue(undefined);

      const adapter = new WasapiAdapter(engine);
      adapter.setTarget({
        deviceId: 'dac-1',
        deviceName: 'USB DAC',
        mode: 'exclusive',
      });

      const onError = vi.fn();
      const onPlayStateChange = vi.fn();
      const onMetadataUpdate = vi.fn();

      await adapter.load(
        makeTrack({ source: 'upnp', streamUrl: 'http://192.168.1.20/master.flac' }),
        {
          onTimeUpdate: vi.fn(),
          onDurationChange: vi.fn(),
          onEnded: vi.fn(),
          onError,
          onPlayStateChange,
          onMetadataUpdate,
        }
      );
      await adapter.play();

      // Simulate telemetry event from engine: transient paused then playing in shared fallback
      const emitEvent = (engine as unknown as { emitEvent: (e: unknown) => void }).emitEvent.bind(
        engine
      );
      emitEvent({
        type: 'state',
        state: {
          status: 'paused',
          isPlaying: false,
          currentTime: 0,
          duration: 320,
          volume: 0.8,
          muted: false,
          deviceId: 'dac-1',
          deviceName: 'USB DAC',
          requestedMode: 'exclusive',
          activeMode: 'shared',
          bitPerfectVerified: false,
          sourceSampleRate: 96_000,
          sourceBitDepth: 24,
          outputSampleRate: 48_000,
          outputBitDepth: 32,
          channels: 2,
          codec: 'FLAC',
          fallbackReason: 'Exclusive mode held by another app; fell back to WASAPI Shared',
        },
      });
      emitEvent({
        type: 'state',
        state: {
          status: 'playing',
          isPlaying: true,
          currentTime: 1.2,
          duration: 320,
          volume: 0.8,
          muted: false,
          deviceId: 'dac-1',
          deviceName: 'USB DAC',
          requestedMode: 'exclusive',
          activeMode: 'shared',
          bitPerfectVerified: false,
          sourceSampleRate: 96_000,
          sourceBitDepth: 24,
          outputSampleRate: 48_000,
          outputBitDepth: 32,
          channels: 2,
          codec: 'FLAC',
          fallbackReason: 'Exclusive mode held by another app; fell back to WASAPI Shared',
        },
      });

      expect(onError).not.toHaveBeenCalled();
      expect(onPlayStateChange).not.toHaveBeenCalledWith(false);
      expect(onPlayStateChange).toHaveBeenCalledWith(true);
      expect(onMetadataUpdate).toHaveBeenCalledWith({
        sampleRate: '48 kHz',
        bitDepth: '32-bit',
      });

      adapter.dispose();
    });

    it('propagates Windows Fn/taskbar volume and mute changes to Verlune via onVolumeChange', async () => {
      const engine = new WasapiEngineService();
      vi.spyOn(engine, 'loadTrack').mockResolvedValue(undefined);
      vi.spyOn(engine, 'play').mockResolvedValue(undefined);
      vi.spyOn(engine, 'stop').mockResolvedValue(undefined);

      const adapter = new WasapiAdapter(engine);
      adapter.setTarget({
        deviceId: 'dac-1',
        deviceName: 'USB DAC',
        mode: 'exclusive',
      });

      const onVolumeChange = vi.fn();

      await adapter.load(
        makeTrack({ source: 'upnp', streamUrl: 'http://192.168.1.20/track.flac' }),
        {
          onTimeUpdate: vi.fn(),
          onDurationChange: vi.fn(),
          onEnded: vi.fn(),
          onError: vi.fn(),
          onVolumeChange,
        }
      );

      const emitEvent = (engine as unknown as { emitEvent: (e: unknown) => void }).emitEvent.bind(
        engine
      );
      // Simulate user pressing Windows Fn + Volume Down (0.80 -> 0.54)
      emitEvent({
        type: 'state',
        state: {
          status: 'playing',
          isPlaying: true,
          currentTime: 5.0,
          duration: 320,
          volume: 0.54,
          muted: false,
          deviceId: 'dac-1',
          deviceName: 'USB DAC',
          requestedMode: 'exclusive',
          activeMode: 'exclusive',
          bitPerfectVerified: true,
          sourceSampleRate: 96_000,
          sourceBitDepth: 24,
          outputSampleRate: 96_000,
          outputBitDepth: 24,
          channels: 2,
          codec: 'FLAC',
          fallbackReason: null,
        },
      });
      // Simulate user pressing Windows Fn + Mute
      emitEvent({
        type: 'state',
        state: {
          status: 'playing',
          isPlaying: true,
          currentTime: 5.2,
          duration: 320,
          volume: 0.54,
          muted: true,
          deviceId: 'dac-1',
          deviceName: 'USB DAC',
          requestedMode: 'exclusive',
          activeMode: 'exclusive',
          bitPerfectVerified: true,
          sourceSampleRate: 96_000,
          sourceBitDepth: 24,
          outputSampleRate: 96_000,
          outputBitDepth: 24,
          channels: 2,
          codec: 'FLAC',
          fallbackReason: null,
        },
      });

      expect(onVolumeChange).toHaveBeenNthCalledWith(1, 0.54, false);
      expect(onVolumeChange).toHaveBeenNthCalledWith(2, 0.54, true);

      adapter.dispose();
    });

    it('preserves Windows system volume on WASAPI track load instead of overwriting it with stale app volume', async () => {
      const manager = new PlaybackManager();
      const wasapiLoadSpy = vi
        .spyOn(manager.wasapiAdapter, 'load')
        .mockResolvedValue(undefined);
      const wasapiSetVolSpy = vi
        .spyOn(manager.wasapiAdapter, 'setVolume')
        .mockImplementation(() => undefined);
      const statusSpy = vi.spyOn(wasapiEngineService, 'getStatus').mockReturnValue({
        enabled: true,
        connected: true,
        available: true,
        source: 'electron',
        isWindowsClient: true,
        engineVersion: '1.0.0',
        exclusiveSupported: true,
        preferredMode: 'exclusive',
        url: 'http://127.0.0.1:17821',
        endpoints: [],
        defaultDeviceId: 'dac-1',
        activePlayback: null,
        error: null,
      });

      manager.setWasapiOutput({
        deviceId: 'dac-1',
        deviceName: 'Chord Mojo 2',
        mode: 'exclusive',
      });

      await manager.loadTrack(
        makeTrack({
          id: 'vol-preserve-track',
          source: 'upnp',
          streamUrl: 'http://192.168.1.20/track.flac',
        }),
        {
          onTimeUpdate: vi.fn(),
          onDurationChange: vi.fn(),
          onEnded: vi.fn(),
          onError: vi.fn(),
        }
      );

      expect(wasapiLoadSpy).toHaveBeenCalledTimes(1);
      expect(wasapiSetVolSpy).not.toHaveBeenCalled();

      statusSpy.mockRestore();
      manager.dispose();
    });

    it('suppresses stale WebSocket volume echo immediately after a local slider drag', async () => {
      const engine = new WasapiEngineService();
      vi.spyOn(engine, 'loadTrack').mockResolvedValue(undefined);
      vi.spyOn(engine, 'setVolume').mockResolvedValue(undefined);
      vi.spyOn(engine, 'stop').mockResolvedValue(undefined);

      const adapter = new WasapiAdapter(engine);
      adapter.setTarget({
        deviceId: 'dac-1',
        deviceName: 'USB DAC',
        mode: 'exclusive',
      });

      const onVolumeChange = vi.fn();
      await adapter.load(
        makeTrack({ source: 'upnp', streamUrl: 'http://192.168.1.20/track.flac' }),
        {
          onTimeUpdate: vi.fn(),
          onDurationChange: vi.fn(),
          onEnded: vi.fn(),
          onError: vi.fn(),
          onVolumeChange,
        }
      );

      const emitEvent = (engine as unknown as { emitEvent: (e: unknown) => void }).emitEvent.bind(
        engine
      );

      // User drags Verlune slider to 0.72
      adapter.setVolume(0.72, false);

      // Stale in-flight WebSocket state packet from 20ms earlier still reports 0.50 -> must NOT snap slider back
      emitEvent({
        type: 'state',
        state: {
          status: 'playing',
          isPlaying: true,
          currentTime: 2.0,
          duration: 320,
          volume: 0.5,
          muted: false,
          deviceId: 'dac-1',
          deviceName: 'USB DAC',
          requestedMode: 'exclusive',
          activeMode: 'exclusive',
          bitPerfectVerified: true,
          sourceSampleRate: 96_000,
          sourceBitDepth: 24,
          outputSampleRate: 96_000,
          outputBitDepth: 24,
          channels: 2,
          codec: 'FLAC',
          fallbackReason: null,
        },
      });

      expect(onVolumeChange).not.toHaveBeenCalled();
      adapter.dispose();
    });

    it('stays completely inert on non-Windows OSes and respects the Settings enable toggle on Windows', async () => {
      const originalNavigator = globalThis.navigator;
      try {
        // 1. Simulate macOS browser -> WASAPI must never activate or discover
        Object.defineProperty(globalThis, 'navigator', {
          configurable: true,
          value: {
            userAgent:
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0',
          },
        });
        const macEngine = new WasapiEngineService();
        expect(macEngine.getStatus().isWindowsClient).toBe(false);
        expect(macEngine.getStatus().enabled).toBe(false);
        const macEnabledAttempt = await macEngine.setEnabled(true);
        expect(macEnabledAttempt.enabled).toBe(false);
        expect(macEnabledAttempt.connected).toBe(false);

        // 2. Simulate Windows PC browser -> off by default until enabled in Settings
        Object.defineProperty(globalThis, 'navigator', {
          configurable: true,
          value: {
            userAgent:
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0',
          },
        });
        const winEngine = new WasapiEngineService();
        expect(winEngine.getStatus().isWindowsClient).toBe(true);
        expect(winEngine.getStatus().enabled).toBe(false);

        const disabledStatus = await winEngine.discoverAndConnect();
        expect(disabledStatus.enabled).toBe(false);
        expect(disabledStatus.connected).toBe(false);

        const enabledStatus = await winEngine.setEnabled(true);
        expect(enabledStatus.enabled).toBe(true);

        const turnedOff = await winEngine.setEnabled(false);
        expect(turnedOff.enabled).toBe(false);
        expect(turnedOff.connected).toBe(false);
        expect(turnedOff.endpoints).toHaveLength(0);
      } finally {
        Object.defineProperty(globalThis, 'navigator', {
          configurable: true,
          value: originalNavigator,
        });
      }
    });
  });
});
