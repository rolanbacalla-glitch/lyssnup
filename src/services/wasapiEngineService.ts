import {
  getDesktopPlatform,
  getDesktopWasapiStatus,
  restartDesktopWasapiEngine,
} from './desktopBridgeService';
import type { OutputDevice, Track } from '../types/media';

export type WasapiShareMode = 'exclusive' | 'shared';

export interface WasapiEndpointInfo {
  id: string;
  name: string;
  isDefault: boolean;
  channels: number;
  mixFormatSampleRate: number;
  mixFormatBitDepth: number;
  maxSampleRate: number;
  maxBitDepth: number;
  supportedSampleRates: number[];
  exclusiveSupported: boolean;
}

export interface WasapiPlaybackState {
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'stopped' | 'error';
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  deviceId: string | null;
  deviceName: string | null;
  requestedMode: WasapiShareMode;
  activeMode: WasapiShareMode;
  bitPerfectVerified: boolean;
  sourceSampleRate: number;
  sourceBitDepth: number;
  outputSampleRate: number;
  outputBitDepth: number;
  channels: number;
  codec: string | null;
  fallbackReason: string | null;
}

export interface WasapiMeterPayload {
  rmsLeft: number;
  rmsRight: number;
  peakLeft: number;
  peakRight: number;
  bands: number[];
}

export type WasapiEngineEvent =
  | { type: 'state'; state: WasapiPlaybackState }
  | { type: 'meter'; meter: WasapiMeterPayload }
  | { type: 'ended' }
  | { type: 'error'; code: string; message: string };

export interface WasapiCompanionConfig {
  url: string;
  token: string;
}

export interface WasapiEngineStatus {
  enabled: boolean;
  connected: boolean;
  available: boolean;
  source: 'none' | 'electron' | 'companion';
  isWindowsClient: boolean;
  engineVersion: string | null;
  exclusiveSupported: boolean;
  preferredMode: WasapiShareMode;
  url: string;
  endpoints: WasapiEndpointInfo[];
  defaultDeviceId: string | null;
  activePlayback: WasapiPlaybackState | null;
  error: string | null;
}

const COMPANION_STORAGE_KEY = 'verlune_wasapi_companion_v1';
const MODE_STORAGE_KEY = 'verlune_wasapi_mode_v1';
const ENABLED_STORAGE_KEY = 'verlune_wasapi_enabled_v1';

const WASAPI_COMPATIBLE_SOURCES = new Set([
  'local',
  'upnp',
  'radio',
  'podcast',
  'audiobook',
]);

export function isWindowsBrowserOrDesktop(): boolean {
  const desktopPlatform = getDesktopPlatform();
  if (desktopPlatform) {
    return desktopPlatform === 'win32';
  }
  if (typeof navigator === 'undefined') return false;
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } })
    .userAgentData;
  if (uaData?.platform) {
    return /^win/i.test(uaData.platform.trim());
  }
  const ua = navigator.userAgent || '';
  if (/android|iphone|ipad|ipod|macintosh|mac os x|cros/i.test(ua)) {
    return false;
  }
  return /windows nt|win32|win64/i.test(ua);
}

/**
 * Validates that a WASAPI engine endpoint strictly targets localhost / 127.0.0.1 over HTTP.
 * Never allows remote hosts so session tokens and local audio payloads stay on-device.
 */
export function sanitiseWasapiEngineUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== '127.0.0.1' && host !== 'localhost') {
      return null;
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

export function loadSavedWasapiCompanionConfig(): WasapiCompanionConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(COMPANION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WasapiCompanionConfig>;
    const cleanUrl = typeof parsed.url === 'string' ? sanitiseWasapiEngineUrl(parsed.url) : null;
    const token = typeof parsed.token === 'string' ? parsed.token.trim() : '';
    if (!cleanUrl || !token) return null;
    return { url: cleanUrl, token };
  } catch {
    return null;
  }
}

export function saveWasapiCompanionConfig(config: WasapiCompanionConfig | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!config) {
      window.localStorage.removeItem(COMPANION_STORAGE_KEY);
      return;
    }
    const cleanUrl = sanitiseWasapiEngineUrl(config.url);
    const token = config.token.trim();
    if (!cleanUrl || !token) {
      window.localStorage.removeItem(COMPANION_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      COMPANION_STORAGE_KEY,
      JSON.stringify({ url: cleanUrl, token })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedWasapiMode(): WasapiShareMode {
  if (typeof window === 'undefined') return 'exclusive';
  try {
    const raw = window.localStorage.getItem(MODE_STORAGE_KEY);
    return raw === 'shared' ? 'shared' : 'exclusive';
  } catch {
    return 'exclusive';
  }
}

export function saveWasapiMode(mode: WasapiShareMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors
  }
}

export function loadSavedWasapiEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ENABLED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveWasapiEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ENABLED_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

/**
 * Returns true if the given track can be decoded and output bit-perfect via the native
 * Windows WASAPI engine (local files, UPnP/DLNA, radio, podcasts, audiobooks with real media).
 * DRM/iframe sources (Spotify, YouTube Music, SoundCloud, Mixcloud) and synth-only tracks
 * remain in the browser audio pipeline.
 */
export function canTrackUseWasapi(track: Track | null | undefined): boolean {
  if (!track) return false;
  if (!WASAPI_COMPATIBLE_SOURCES.has(track.source)) return false;
  return Boolean(track.objectUrl || track.streamUrl);
}

export function formatSampleRateKhz(hz: number): string {
  if (!Number.isFinite(hz) || hz <= 0) return '48 kHz';
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

function isLikelyExternalDacName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes('dac') ||
    lower.includes('usb') ||
    lower.includes('spdif') ||
    lower.includes('s/pdif') ||
    lower.includes('optical') ||
    lower.includes('coaxial') ||
    lower.includes('hdmi') ||
    lower.includes('displayport') ||
    lower.includes('fiio') ||
    lower.includes('topping') ||
    lower.includes('chord') ||
    lower.includes('schiit') ||
    lower.includes('ifi') ||
    lower.includes('focusrite') ||
    lower.includes('scarlett') ||
    lower.includes('motu') ||
    lower.includes('rme') ||
    lower.includes('dragonfly') ||
    lower.includes('audioquest')
  );
}

/**
 * Maps raw native Windows WASAPI endpoints into Verlune OutputDevice entries.
 */
export function buildWasapiOutputDevices(
  endpoints: WasapiEndpointInfo[],
  preferredMode: WasapiShareMode
): OutputDevice[] {
  return endpoints.map((ep) => {
    const canExclusive = preferredMode === 'exclusive' && ep.exclusiveSupported;
    const activeMode: WasapiShareMode = canExclusive ? 'exclusive' : 'shared';
    const maxRes = `${ep.maxBitDepth || 24}-bit / ${formatSampleRateKhz(ep.maxSampleRate || ep.mixFormatSampleRate || 48_000)}`;
    const isDac = isLikelyExternalDacName(ep.name) || ep.maxSampleRate >= 96_000;
    const rateList =
      ep.supportedSampleRates.length > 0
        ? ep.supportedSampleRates.map((r) => formatSampleRateKhz(r)).join(', ')
        : formatSampleRateKhz(ep.mixFormatSampleRate || 48_000);

    return {
      id: `wasapi-${ep.id}`,
      name: ep.isDefault ? `${ep.name} (Windows Default)` : ep.name,
      category: isDac ? 'usb-dac' : 'this-computer',
      protocol: activeMode === 'exclusive' ? 'WASAPI Exclusive' : 'WASAPI Shared',
      detail:
        activeMode === 'exclusive'
          ? `Native Windows WASAPI Exclusive · Event-Driven · ${rateList}`
          : `Native Windows WASAPI Shared · ${ep.mixFormatBitDepth}-bit / ${formatSampleRateKhz(ep.mixFormatSampleRate)}`,
      wasapiDeviceId: ep.id,
      wasapiMode: activeMode,
      wasapiSupportedSampleRates: ep.supportedSampleRates,
      isNativeWasapi: true,
      manufacturer: 'Windows WASAPI Hardware',
      model: ep.name,
      maxResolution: maxRes,
      signalPathQuality: activeMode === 'exclusive' ? 'lossless' : 'enhanced',
      signalPathSummary:
        activeMode === 'exclusive'
          ? `Source → Native Symphonia PCM → WASAPI Exclusive (Bit-Perfect) → ${ep.name}`
          : `Source → Native Symphonia PCM → WASAPI Shared (${formatSampleRateKhz(ep.mixFormatSampleRate)}) → ${ep.name}`,
      isSystemHardware: true,
      exclusiveMode: activeMode === 'exclusive',
    };
  });
}

type StatusListener = (status: WasapiEngineStatus) => void;
type EventListener = (event: WasapiEngineEvent) => void;

export class WasapiEngineService {
  private baseUrl = '';
  private token = '';
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private statusListeners = new Set<StatusListener>();
  private eventListeners = new Set<EventListener>();
  private status: WasapiEngineStatus;
  private latestMeter: WasapiMeterPayload | null = null;

  constructor() {
    const isWin = isWindowsBrowserOrDesktop();
    this.status = {
      enabled: isWin ? loadSavedWasapiEnabled() : false,
      connected: false,
      available: false,
      source: 'none',
      isWindowsClient: isWin,
      engineVersion: null,
      exclusiveSupported: false,
      preferredMode: loadSavedWasapiMode(),
      url: '',
      endpoints: [],
      defaultDeviceId: null,
      activePlayback: null,
      error: null,
    };
  }

  getStatus(): WasapiEngineStatus {
    return this.status;
  }

  getLatestMeter(): WasapiMeterPayload | null {
    return this.latestMeter;
  }

  subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  subscribeEvents(listener: EventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  private emitStatus(patch: Partial<WasapiEngineStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const listener of this.statusListeners) {
      listener(this.status);
    }
  }

  private emitEvent(event: WasapiEngineEvent): void {
    if (event.type === 'state') {
      this.emitStatus({ activePlayback: event.state });
    } else if (event.type === 'meter') {
      this.latestMeter = event.meter;
    }
    for (const listener of this.eventListeners) {
      listener(event);
    }
  }

  setPreferredMode(mode: WasapiShareMode): void {
    saveWasapiMode(mode);
    this.emitStatus({ preferredMode: mode });
  }

  /**
   * Explicitly enables or disables Windows WASAPI support.
   * No-ops cleanly on non-Windows platforms so macOS, Linux, iOS, and Android are unaffected.
   */
  async setEnabled(enabled: boolean): Promise<WasapiEngineStatus> {
    const isWin = isWindowsBrowserOrDesktop();
    if (!isWin) {
      this.disconnectSocket();
      this.baseUrl = '';
      this.token = '';
      this.emitStatus({
        enabled: false,
        connected: false,
        available: false,
        source: 'none',
        isWindowsClient: false,
        url: '',
        endpoints: [],
        defaultDeviceId: null,
        activePlayback: null,
        error: null,
      });
      return this.status;
    }

    saveWasapiEnabled(enabled);
    if (!enabled) {
      void this.stop();
      this.disconnectSocket();
      this.baseUrl = '';
      this.token = '';
      this.emitStatus({
        enabled: false,
        connected: false,
        source: 'none',
        isWindowsClient: true,
        url: '',
        endpoints: [],
        defaultDeviceId: null,
        activePlayback: null,
        error: null,
      });
      return this.status;
    }

    this.emitStatus({ enabled: true, isWindowsClient: true, error: null });
    return this.discoverAndConnect(true);
  }

  /**
   * Discovers the bundled Electron WASAPI sidecar (or a saved local Windows companion)
   * and fetches available Windows audio endpoints. Never runs on non-Windows platforms.
   */
  async discoverAndConnect(force = false): Promise<WasapiEngineStatus> {
    const isWin = isWindowsBrowserOrDesktop();
    if (!isWin || (!this.status.enabled && !force)) {
      this.disconnectSocket();
      this.emitStatus({
        enabled: isWin ? this.status.enabled : false,
        connected: false,
        available: false,
        source: 'none',
        isWindowsClient: isWin,
        endpoints: [],
        defaultDeviceId: null,
        activePlayback: null,
        error: null,
      });
      return this.status;
    }

    const electronInfo = await getDesktopWasapiStatus();

    if (electronInfo && electronInfo.running && electronInfo.url && electronInfo.token) {
      const cleanUrl = sanitiseWasapiEngineUrl(electronInfo.url);
      if (cleanUrl) {
        return this.connectToEndpoint(cleanUrl, electronInfo.token, 'electron');
      }
    }

    const companion = loadSavedWasapiCompanionConfig();
    if (companion) {
      return this.connectToEndpoint(companion.url, companion.token, 'companion');
    }

    this.disconnectSocket();
    this.emitStatus({
      connected: false,
      available: Boolean(electronInfo?.available),
      source: 'none',
      isWindowsClient: isWin,
      endpoints: [],
      defaultDeviceId: null,
      error: electronInfo?.error ?? null,
    });
    return this.status;
  }

  async connectCompanion(rawUrl: string, rawToken: string): Promise<WasapiEngineStatus> {
    if (!isWindowsBrowserOrDesktop()) {
      const err = 'Windows WASAPI support is only available on Windows PCs.';
      this.emitStatus({ enabled: false, connected: false, isWindowsClient: false, error: null });
      throw new Error(err);
    }
    if (!this.status.enabled) {
      saveWasapiEnabled(true);
      this.emitStatus({ enabled: true, isWindowsClient: true });
    }
    const cleanUrl = sanitiseWasapiEngineUrl(rawUrl);
    const cleanToken = rawToken.trim();
    if (!cleanUrl) {
      const err = 'WASAPI engine address must be a local loopback URL (e.g. http://127.0.0.1:17821).';
      this.emitStatus({ connected: false, error: err });
      throw new Error(err);
    }
    if (!cleanToken) {
      const err = 'Enter the session token printed by verlune-audio-engine.exe.';
      this.emitStatus({ connected: false, error: err });
      throw new Error(err);
    }
    const result = await this.connectToEndpoint(cleanUrl, cleanToken, 'companion');
    if (result.connected) {
      saveWasapiCompanionConfig({ url: cleanUrl, token: cleanToken });
    }
    return result;
  }

  disconnectCompanion(): void {
    saveWasapiCompanionConfig(null);
    this.disconnectSocket();
    this.baseUrl = '';
    this.token = '';
    this.emitStatus({
      connected: false,
      source: 'none',
      url: '',
      endpoints: [],
      defaultDeviceId: null,
      activePlayback: null,
      error: null,
    });
  }

  async restartDesktopEngine(): Promise<WasapiEngineStatus> {
    if (!isWindowsBrowserOrDesktop()) {
      this.emitStatus({ enabled: false, connected: false, isWindowsClient: false, error: null });
      return this.status;
    }
    const restarted = await restartDesktopWasapiEngine();
    if (!restarted || !restarted.running || !restarted.url || !restarted.token) {
      this.emitStatus({
        connected: false,
        available: Boolean(restarted?.available),
        error: restarted?.error || 'Could not restart the bundled Windows WASAPI engine.',
      });
      return this.status;
    }
    const cleanUrl = sanitiseWasapiEngineUrl(restarted.url);
    if (!cleanUrl) return this.status;
    return this.connectToEndpoint(cleanUrl, restarted.token, 'electron');
  }

  async connectToEndpoint(
    baseUrl: string,
    token: string,
    source: 'electron' | 'companion'
  ): Promise<WasapiEngineStatus> {
    const cleanUrl = sanitiseWasapiEngineUrl(baseUrl);
    if (!cleanUrl) {
      this.emitStatus({
        connected: false,
        error: 'Rejected non-loopback WASAPI engine URL.',
      });
      return this.status;
    }

    this.baseUrl = cleanUrl;
    this.token = token.trim();

    try {
      let healthRes: Response;
      try {
        healthRes = await fetch(`${this.baseUrl}/health`, { method: 'GET' });
      } catch (firstErr) {
        if (source === 'electron') {
          await new Promise((resolve) => setTimeout(resolve, 350));
          healthRes = await fetch(`${this.baseUrl}/health`, { method: 'GET' });
        } else {
          throw firstErr;
        }
      }
      if (!healthRes.ok) {
        throw new Error(`WASAPI engine health check failed (HTTP ${healthRes.status})`);
      }
      const health = (await healthRes.json()) as {
        ok?: boolean;
        version?: string;
        exclusiveSupported?: boolean;
      };
      if (!health.ok) {
        throw new Error('WASAPI engine reported unhealthy status');
      }

      const devData = await this.fetchDevices();
      this.emitStatus({
        connected: true,
        available: true,
        source,
        isWindowsClient: isWindowsBrowserOrDesktop() || Boolean(health.exclusiveSupported),
        engineVersion: health.version || '1.0.0',
        exclusiveSupported: Boolean(health.exclusiveSupported),
        url: this.baseUrl,
        endpoints: devData.devices,
        defaultDeviceId: devData.defaultDeviceId,
        error: null,
      });

      this.openTelemetrySocket();
      return this.status;
    } catch (err) {
      this.disconnectSocket();
      const message =
        err instanceof Error ? err.message : 'Unable to reach Windows WASAPI engine';
      this.emitStatus({
        connected: false,
        source: 'none',
        endpoints: [],
        defaultDeviceId: null,
        error: message,
      });
      return this.status;
    }
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      ...extra,
    };
  }

  async fetchDevices(): Promise<{
    devices: WasapiEndpointInfo[];
    defaultDeviceId: string | null;
  }> {
    if (!this.baseUrl || !this.token) {
      return { devices: [], defaultDeviceId: null };
    }
    const res = await fetch(`${this.baseUrl}/api/devices`, {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `Failed to query WASAPI devices (HTTP ${res.status})`);
    }
    const data = (await res.json()) as {
      devices?: WasapiEndpointInfo[];
      defaultDeviceId?: string | null;
    };
    const devices = Array.isArray(data.devices) ? data.devices : [];
    const defaultDeviceId = data.defaultDeviceId ?? null;
    this.emitStatus({ endpoints: devices, defaultDeviceId });
    return { devices, defaultDeviceId };
  }

  async stageAudioBlob(blob: Blob, fileExtension?: string): Promise<string> {
    if (!this.baseUrl || !this.token) {
      throw new Error('Windows WASAPI engine is not connected');
    }
    const res = await fetch(`${this.baseUrl}/api/stage`, {
      method: 'POST',
      headers: this.authHeaders({
        'Content-Type': 'application/octet-stream',
        ...(fileExtension ? { 'X-Verlune-File-Ext': fileExtension } : {}),
      }),
      body: blob,
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `Failed to stage audio for WASAPI (HTTP ${res.status})`);
    }
    const parsed = (await res.json()) as { stagedId?: string };
    if (!parsed.stagedId) {
      throw new Error('WASAPI engine did not return a stagedId');
    }
    return parsed.stagedId;
  }

  async loadTrack(payload: {
    sourceType: 'url' | 'file' | 'staged';
    url?: string;
    filePath?: string;
    stagedId?: string;
    fileExtension?: string;
    deviceId?: string;
    mode: WasapiShareMode;
    autoSampleRate?: boolean;
    volume?: number;
    muted?: boolean;
    startTime?: number;
  }): Promise<void> {
    await this.postCommand('/api/load', {
      autoSampleRate: true,
      volume: 0.8,
      muted: false,
      startTime: 0,
      ...payload,
    });
  }

  async play(): Promise<void> {
    await this.postCommand('/api/play');
  }

  async pause(): Promise<void> {
    await this.postCommand('/api/pause');
  }

  async stop(): Promise<void> {
    if (!this.baseUrl || !this.token) return;
    await this.postCommand('/api/stop').catch(() => undefined);
  }

  async seek(seconds: number): Promise<void> {
    await this.postCommand('/api/seek', { seconds: Math.max(0, seconds) });
  }

  async setVolume(volume: number, muted: boolean): Promise<void> {
    if (!this.baseUrl || !this.token) return;
    await this.postCommand('/api/volume', {
      volume: Math.max(0, Math.min(1, volume)),
      muted: Boolean(muted),
    });
  }

  async setMode(mode: WasapiShareMode, deviceId?: string): Promise<void> {
    this.setPreferredMode(mode);
    if (!this.baseUrl || !this.token || !this.status.connected) return;
    await this.postCommand('/api/mode', {
      mode,
      ...(deviceId ? { deviceId } : {}),
    });
  }

  private async postCommand(path: string, body?: Record<string, unknown>): Promise<void> {
    if (!this.baseUrl || !this.token) {
      throw new Error('Windows WASAPI engine is not connected');
    }
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: this.authHeaders(body ? { 'Content-Type': 'application/json' } : undefined),
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `WASAPI command ${path} failed (HTTP ${res.status})`);
    }
  }

  private openTelemetrySocket(): void {
    this.disconnectSocket();
    if (typeof WebSocket === 'undefined' || !this.baseUrl || !this.token) return;

    const wsBase = this.baseUrl.replace(/^http/i, 'ws');
    const wsUrl = `${wsBase}/ws?token=${encodeURIComponent(this.token)}`;
    try {
      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as WasapiEngineEvent;
          if (parsed && typeof parsed.type === 'string') {
            this.emitEvent(parsed);
          }
        } catch {
          // Ignore malformed telemetry packets
        }
      };

      socket.onclose = () => {
        if (this.ws === socket) {
          this.ws = null;
        }
        if (this.status.connected && this.baseUrl && this.token) {
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            if (this.status.connected) {
              this.openTelemetrySocket();
            }
          }, 2500);
        }
      };

      socket.onerror = () => {
        // Handled cleanly by onclose
      };
    } catch {
      // Ignore WebSocket initialisation failure in restricted environments
    }
  }

  disconnectSocket(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        // Ignore close errors
      }
    }
  }
}

export const wasapiEngineService = new WasapiEngineService();
