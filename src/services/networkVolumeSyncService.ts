import type { OutputDevice } from '../types/media';

export type NetworkAudioProtocol =
  | 'chromecast'
  | 'upnp-dlna'
  | 'openhome'
  | 'roon-raat'
  | 'airplay'
  | 'spotify-connect'
  | 'client-bus';

export interface NetworkVolumeSyncState {
  zoneId: string;
  deviceName: string;
  protocol: NetworkAudioProtocol;
  host?: string;
  port?: number;
  volume: number;
  muted: boolean;
  seq: number;
  source: string;
  originClientId: string;
  hardwareConnected: boolean;
  transportDetail: string;
  updatedAt: number;
}

export interface DiscoveredLanOutputDevice {
  id: string;
  name: string;
  protocol:
    | 'Chromecast Built-in'
    | 'UPnP / DLNA Renderer'
    | 'AirPlay 2'
    | 'Roon Ready (RAAT)';
  category: 'chromecast' | 'upnp-dlna' | 'airplay' | 'roon-raat';
  host: string;
  port: number;
  model: string;
  manufacturer: string;
  locationUrl?: string;
}

export interface NetworkVolumeCallbacks {
  onRemoteVolumeUpdate?: (state: NetworkVolumeSyncState) => void;
  onSyncStateChange?: (state: NetworkVolumeSyncState) => void;
}

function createOrLoadClientId(): string {
  const key = 'verlune_net_vol_client_id_v1';
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `verlune-${crypto.randomUUID()}`
        : `verlune-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(key, generated);
    return generated;
  } catch {
    return `verlune-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function mapDeviceProtocol(device: OutputDevice): NetworkAudioProtocol {
  if (device.category === 'chromecast' || device.protocol === 'Chromecast Built-in') {
    return 'chromecast';
  }
  if (device.category === 'upnp-dlna' || device.protocol === 'UPnP / DLNA Renderer') {
    return 'upnp-dlna';
  }
  if (device.category === 'roon-raat' || device.protocol === 'Roon Ready (RAAT)') {
    return 'roon-raat';
  }
  if (device.category === 'airplay' || device.protocol === 'AirPlay 2') {
    return 'airplay';
  }
  if (device.category === 'spotify-connect' || device.protocol === 'Spotify Connect') {
    return 'spotify-connect';
  }
  return 'client-bus';
}

class NetworkVolumeSyncService {
  readonly clientId = createOrLoadClientId();
  private eventSource: EventSource | null = null;
  private callbacks: NetworkVolumeCallbacks = {};
  private lastSeq = 0;
  private lastAttachedSignature = '';
  private latestState: NetworkVolumeSyncState | null = null;

  private pendingWrite: { volume: number; muted: boolean; source: string } | null = null;
  private writeTimer: number | null = null;
  private lastSentAt = 0;

  setCallbacks(callbacks: NetworkVolumeCallbacks): void {
    this.callbacks = callbacks;
    if (this.latestState) {
      this.callbacks.onSyncStateChange?.(this.latestState);
    }
  }

  getLatestState(): NetworkVolumeSyncState | null {
    return this.latestState;
  }

  connect(): void {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    if (this.eventSource) return;

    const es = new EventSource('/api/network-volume/events');
    this.eventSource = es;

    const handlePayload = (event: MessageEvent<string>, allowVolumeApply: boolean) => {
      try {
        const data = JSON.parse(event.data) as NetworkVolumeSyncState;
        if (!data || typeof data.seq !== 'number') return;

        if (data.seq < this.lastSeq) return;
        const isNewSeq = data.seq > this.lastSeq;
        this.lastSeq = data.seq;
        this.latestState = data;
        this.callbacks.onSyncStateChange?.(data);

        if (
          allowVolumeApply &&
          isNewSeq &&
          data.protocol !== 'client-bus' &&
          data.originClientId !== this.clientId &&
          data.source !== 'init' &&
          data.source !== 'zone-attach'
        ) {
          this.callbacks.onRemoteVolumeUpdate?.(data);
        } else if (
          allowVolumeApply &&
          isNewSeq &&
          (data.source === 'chromecast' ||
            data.source === 'upnp' ||
            data.source === 'openhome' ||
            data.source === 'roon')
        ) {
          // Hardware device reported authoritative volume upon attach/update
          this.callbacks.onRemoteVolumeUpdate?.(data);
        }
      } catch {
        // Ignore malformed SSE JSON
      }
    };

    es.addEventListener('state', (ev) => handlePayload(ev as MessageEvent<string>, false));
    es.addEventListener('volume', (ev) => handlePayload(ev as MessageEvent<string>, true));
    es.addEventListener('zone', (ev) => handlePayload(ev as MessageEvent<string>, false));
  }

  disconnect(): void {
    if (this.writeTimer !== null) {
      window.clearTimeout(this.writeTimer);
      this.writeTimer = null;
    }
    this.pendingWrite = null;
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
  }

  async attachDevice(device: OutputDevice | undefined): Promise<void> {
    if (!device) return;
    const protocol = mapDeviceProtocol(device);
    const sig = [
      device.id,
      device.name,
      protocol,
      device.ipAddress || '',
      device.port || '',
      device.locationUrl || '',
    ].join('|');

    if (sig === this.lastAttachedSignature) return;

    try {
      const resp = await fetch('/api/network-volume/attach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          zoneId: device.id,
          deviceName: device.name,
          protocol,
          host: device.ipAddress,
          port: device.port,
          locationUrl: device.locationUrl,
          roonZoneName: device.name,
        }),
      });
      if (resp.ok) {
        this.lastAttachedSignature = sig;
        const next = (await resp.json()) as NetworkVolumeSyncState;
        this.latestState = next;
        this.callbacks.onSyncStateChange?.(next);
      }
    } catch {
      // Non-fatal when server is unreachable or endpoint unreachable
    }
  }

  publishVolume(volume: number, muted: boolean, source: string, immediate = false): void {
    const clamped = Math.max(0, Math.min(1, Math.round(volume * 100) / 100));
    this.pendingWrite = { volume: clamped, muted: Boolean(muted), source };

    const elapsed = Date.now() - this.lastSentAt;
    if (immediate || elapsed >= 90) {
      if (this.writeTimer !== null) {
        window.clearTimeout(this.writeTimer);
        this.writeTimer = null;
      }
      this.flushWrite();
      return;
    }

    if (this.writeTimer === null) {
      this.writeTimer = window.setTimeout(() => {
        this.writeTimer = null;
        this.flushWrite();
      }, 90 - elapsed);
    }
  }

  private flushWrite(): void {
    const payload = this.pendingWrite;
    if (!payload) return;
    this.pendingWrite = null;
    this.lastSentAt = Date.now();

    void fetch('/api/network-volume/set', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        volume: payload.volume,
        muted: payload.muted,
        originClientId: this.clientId,
        source: payload.source,
      }),
    }).catch(() => undefined);
  }

  async discoverNetworkDevices(): Promise<DiscoveredLanOutputDevice[]> {
    try {
      const resp = await fetch('/api/network-volume/discover');
      if (!resp.ok) return [];
      const data = (await resp.json()) as { devices?: DiscoveredLanOutputDevice[] };
      return Array.isArray(data.devices) ? data.devices : [];
    } catch {
      return [];
    }
  }
}

export const networkVolumeSyncService = new NetworkVolumeSyncService();
