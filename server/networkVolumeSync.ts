import crypto from 'node:crypto';
import dgram from 'node:dgram';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import express, { type Request, type Response } from 'express';

export type NetworkAudioProtocol =
  | 'chromecast'
  | 'upnp-dlna'
  | 'openhome'
  | 'roon-raat'
  | 'airplay'
  | 'spotify-connect'
  | 'client-bus';

export interface DiscoveredNetworkDevice {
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

export interface NetworkVolumeState {
  zoneId: string;
  deviceName: string;
  protocol: NetworkAudioProtocol;
  host?: string;
  port?: number;
  volume: number; // 0..1 normalized
  muted: boolean;
  seq: number;
  source: string;
  originClientId: string;
  hardwareConnected: boolean;
  transportDetail: string;
  updatedAt: number;
}

export interface AttachZoneParams {
  zoneId: string;
  deviceName: string;
  protocol: NetworkAudioProtocol;
  host?: string;
  port?: number;
  locationUrl?: string;
  roonZoneName?: string;
}

interface CastV2ClientLike {
  connect: (opts: { host: string; port: number }, cb: () => void) => void;
  getVolume: (
    cb: (err: Error | null, vol?: { level?: number; muted?: boolean }) => void
  ) => void;
  setVolume: (
    vol: { level?: number; muted?: boolean },
    cb: (err: Error | null, vol?: { level?: number; muted?: boolean }) => void
  ) => void;
  createChannel: (
    source: string,
    destination: string,
    namespace: string,
    encoding: string
  ) => {
    on: (
      event: string,
      cb: (data: {
        type?: string;
        status?: { volume?: { level?: number; muted?: boolean } };
      }) => void
    ) => void;
  };
  on: (event: string, cb: (err?: Error) => void) => void;
  close: () => void;
}

interface UpnpResolvedService {
  kind: 'upnp' | 'openhome';
  controlUrl: string;
  eventSubUrl?: string;
  volumeMax: number;
}

function clampVolume(v: unknown, fallback = 0.8): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(1, Math.round(v * 1000) / 1000));
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Validates that a hardware endpoint host belongs strictly to a private/LAN IPv4/IPv6
 * range or mDNS `.local` name, blocking cloud metadata endpoints (169.254.169.254)
 * and arbitrary public hosts.
 */
export function isAllowedLanAudioHost(rawHost: string): boolean {
  const host = (rawHost || '').trim().toLowerCase();
  if (!host || host.length > 255) return false;
  if (host === '169.254.169.254' || host === 'metadata.google.internal') {
    return false;
  }

  if (host === 'localhost' || host.endsWith('.local')) {
    return /^[a-z0-9.-]+$/.test(host);
  }

  const cleanIp = host.replace(/^\[|\]$/g, '').replace(/^::ffff:/i, '');
  const ipVer = net.isIP(cleanIp);
  if (ipVer === 4) {
    const parts = cleanIp.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return false;
    }
    const [a, b] = parts;
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 127) return true; // Loopback for local bridges/Roon Core on same host
    if (a === 169 && b === 254 && !(parts[1] === 254 && parts[2] === 169 && parts[3] === 254)) {
      return true;
    }
    return false;
  }

  if (ipVer === 6) {
    const lower = cleanIp.toLowerCase();
    return (
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80:')
    );
  }

  return false;
}

function validatePort(port: unknown, fallback: number): number {
  if (typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535) {
    return port;
  }
  return fallback;
}

function getLocalLanIpv4(): string | null {
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal && isAllowedLanAudioHost(entry.address)) {
        return entry.address;
      }
    }
  }
  return null;
}

function httpRequestText(
  rawUrl: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  } = {}
): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      reject(new Error('Invalid LAN device URL'));
      return;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      reject(new Error('Unsupported device protocol'));
      return;
    }
    if (!isAllowedLanAudioHost(parsed.hostname)) {
      reject(new Error('Blocked non-LAN hardware endpoint host'));
      return;
    }

    const transport = parsed.protocol === 'https:' ? https : http;
    const req = transport.request(
      parsed,
      {
        method: options.method || 'GET',
        headers: options.headers,
        timeout: options.timeoutMs ?? 2800,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.byteLength;
          if (totalBytes <= 512 * 1024) {
            chunks.push(chunk);
          }
        });
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Hardware request timed out'));
    });
    req.on('error', reject);

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

function parseXmlTagValue(xml: string, tagName: string): string | null {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = xml.match(
    new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${escaped}(?:\\s[^>]*)?>([^<]*)<\\/(?:[a-zA-Z0-9_-]+:)?${escaped}>`, 'i')
  );
  return match?.[1]?.trim() ?? null;
}

function decodeBasicEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractUpnpLastChangeVolume(rawBody: string): {
  volume?: number;
  muted?: boolean;
} {
  const unescaped = decodeBasicEntities(rawBody);
  const out: { volume?: number; muted?: boolean } = {};

  const volMatch =
    unescaped.match(/<Volume[^>]*channel=["']Master["'][^>]*val=["'](\d+)["']/i) ??
    unescaped.match(/<Volume[^>]*val=["'](\d+)["'][^>]*channel=["']Master["']/i) ??
    unescaped.match(/<Volume[^>]*val=["'](\d+)["']/i);
  if (volMatch) {
    const parsedVol = Number.parseInt(volMatch[1], 10);
    if (Number.isFinite(parsedVol)) {
      out.volume = clampVolume(parsedVol / 100);
    }
  }

  const muteMatch =
    unescaped.match(/<Mute[^>]*channel=["']Master["'][^>]*val=["'](\d+|true|false)["']/i) ??
    unescaped.match(/<Mute[^>]*val=["'](\d+|true|false)["'][^>]*channel=["']Master["']/i) ??
    unescaped.match(/<Mute[^>]*val=["'](\d+|true|false)["']/i);
  if (muteMatch) {
    const val = muteMatch[1].toLowerCase();
    out.muted = val === '1' || val === 'true';
  }

  return out;
}

function parseUpnpDeviceDescription(
  xml: string,
  baseLocationUrl: string
): UpnpResolvedService | null {
  const base = new URL(baseLocationUrl);
  const serviceBlocks = xml.match(/<service\b[\s\S]*?<\/service>/gi) || [];

  let openHomeService: UpnpResolvedService | null = null;
  let renderingControlService: UpnpResolvedService | null = null;

  for (const block of serviceBlocks) {
    const serviceType = parseXmlTagValue(block, 'serviceType') || '';
    const controlUrlRaw = parseXmlTagValue(block, 'controlURL');
    const eventSubUrlRaw = parseXmlTagValue(block, 'eventSubURL');
    if (!controlUrlRaw) continue;

    let controlUrl: string;
    try {
      controlUrl = new URL(controlUrlRaw, base).toString();
    } catch {
      continue;
    }

    let eventSubUrl: string | undefined;
    if (eventSubUrlRaw) {
      try {
        eventSubUrl = new URL(eventSubUrlRaw, base).toString();
      } catch {
        eventSubUrl = undefined;
      }
    }

    if (serviceType.includes('urn:av-openhome-org:service:Volume:')) {
      openHomeService = {
        kind: 'openhome',
        controlUrl,
        eventSubUrl,
        volumeMax: 100,
      };
    } else if (serviceType.includes('urn:schemas-upnp-org:service:RenderingControl:')) {
      renderingControlService = {
        kind: 'upnp',
        controlUrl,
        eventSubUrl,
        volumeMax: 100,
      };
    }
  }

  return openHomeService ?? renderingControlService;
}

class NetworkVolumeSyncHub {
  private state: NetworkVolumeState = {
    zoneId: 'browser-webaudio',
    deviceName: 'System Default Output',
    protocol: 'client-bus',
    volume: 0.8,
    muted: false,
    seq: 1,
    source: 'init',
    originClientId: 'server',
    hardwareConnected: false,
    transportDetail: 'Cross-device real-time volume bus active',
    updatedAt: Date.now(),
  };

  private sseClients = new Set<Response>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  private lastHardwareWriteAt = 0;
  private activeDriverCleanup: (() => void) | null = null;
  private activeDriverWrite: ((volume: number, muted: boolean) => Promise<void>) | null = null;

  private genaToken: string | null = null;
  private cachedSsdpLocations = new Map<string, string>();
  private roonOutputVolumeScale = { min: 0, max: 100, type: 'number' as string };

  constructor() {
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.sseClients) {
        try {
          client.write(': ping\n\n');
        } catch {
          this.sseClients.delete(client);
        }
      }
    }, 25_000);
    if (typeof this.heartbeatTimer.unref === 'function') {
      this.heartbeatTimer.unref();
    }
  }

  getState(): NetworkVolumeState {
    return { ...this.state };
  }

  addSseClient(res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    this.sseClients.add(res);
    this.sendEventToClient(res, 'state', this.state);

    res.on('close', () => {
      this.sseClients.delete(res);
    });
  }

  private sendEventToClient(res: Response, eventName: string, data: unknown): void {
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      this.sseClients.delete(res);
    }
  }

  private broadcastState(eventName = 'volume'): void {
    const snapshot = this.getState();
    for (const client of this.sseClients) {
      this.sendEventToClient(client, eventName, snapshot);
    }
  }

  private applyHardwareIncomingUpdate(
    volume: number,
    muted: boolean,
    source: string,
    transportDetail?: string
  ): void {
    // Echo suppression: ignore immediate hardware notifications caused by our own write
    if (Date.now() - this.lastHardwareWriteAt < 500) {
      return;
    }

    const nextVol = clampVolume(volume, this.state.volume);
    const nextMuted = Boolean(muted);
    const volChanged = Math.abs(nextVol - this.state.volume) > 0.004;
    const muteChanged = nextMuted !== this.state.muted;

    if (!volChanged && !muteChanged && !transportDetail) {
      return;
    }

    this.state = {
      ...this.state,
      volume: nextVol,
      muted: nextMuted,
      seq: this.state.seq + 1,
      source,
      originClientId: `hardware:${source}`,
      hardwareConnected: true,
      transportDetail: transportDetail ?? this.state.transportDetail,
      updatedAt: Date.now(),
    };
    this.broadcastState('volume');
  }

  async setFromClient(params: {
    volume: number;
    muted: boolean;
    originClientId: string;
    source?: string;
    zoneId?: string;
  }): Promise<NetworkVolumeState> {
    const nextVol = clampVolume(params.volume, this.state.volume);
    const nextMuted = Boolean(params.muted);
    const cleanSource = (params.source || 'client').slice(0, 48);
    const cleanOrigin = (params.originClientId || 'unknown').slice(0, 96);

    const deltaChanged =
      Math.abs(nextVol - this.state.volume) > 0.001 || nextMuted !== this.state.muted;

    this.state = {
      ...this.state,
      volume: nextVol,
      muted: nextMuted,
      seq: deltaChanged ? this.state.seq + 1 : this.state.seq,
      source: cleanSource,
      originClientId: cleanOrigin,
      updatedAt: Date.now(),
    };

    if (deltaChanged) {
      this.broadcastState('volume');
    }

    if (this.activeDriverWrite) {
      this.lastHardwareWriteAt = Date.now();
      await this.activeDriverWrite(nextVol, nextMuted).catch(() => undefined);
    } else if (this.state.protocol === 'chromecast' && this.state.host) {
      this.lastHardwareWriteAt = Date.now();
      await this.oneShotCastSetVolume(
        this.state.host,
        this.state.port || 8009,
        nextVol,
        nextMuted
      ).catch(() => false);
    }

    return this.getState();
  }

  private async oneShotCastSetVolume(
    host: string,
    port: number,
    volume: number,
    muted: boolean
  ): Promise<boolean> {
    if (!isAllowedLanAudioHost(host)) return false;
    try {
      const castMod = (await import('castv2-client')) as unknown as {
        Client: new () => CastV2ClientLike;
      };
      const castClient = new castMod.Client();
      return await new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try {
            castClient.close();
          } catch {
            // Ignore close errors
          }
          resolve(ok);
        };
        const timer = setTimeout(() => finish(false), 3500);
        castClient.on('error', () => finish(false));
        castClient.on('close', () => finish(false));
        castClient.connect({ host, port }, () => {
          castClient.setVolume({ level: volume, muted }, (err) => {
            finish(!err);
          });
        });
      });
    } catch {
      return false;
    }
  }

  async setChromecastVolumeDirect(params: {
    host: string;
    port?: number;
    volume: number;
    muted: boolean;
    originClientId?: string;
  }): Promise<{ ok: boolean; state: NetworkVolumeState; error?: string }> {
    const cleanHost = (params.host || '').trim();
    if (!cleanHost || !isAllowedLanAudioHost(cleanHost)) {
      return {
        ok: false,
        state: this.getState(),
        error: 'Only private LAN or .local Chromecast hosts are permitted',
      };
    }
    const resolvedPort = validatePort(params.port, 8009);
    const nextVol = clampVolume(params.volume, this.state.volume);
    const nextMuted = Boolean(params.muted);
    const cleanOrigin = (params.originClientId || 'cast-direct').slice(0, 96);

    const isSameAttachedHost =
      this.state.protocol === 'chromecast' &&
      this.state.host === cleanHost &&
      (this.state.port || 8009) === resolvedPort;

    const deltaChanged =
      Math.abs(nextVol - this.state.volume) > 0.001 || nextMuted !== this.state.muted;

    this.state = {
      ...this.state,
      protocol: 'chromecast',
      host: cleanHost,
      port: resolvedPort,
      volume: nextVol,
      muted: nextMuted,
      seq: deltaChanged ? this.state.seq + 1 : this.state.seq,
      source: 'ui',
      originClientId: cleanOrigin,
      updatedAt: Date.now(),
    };
    if (deltaChanged) {
      this.broadcastState('volume');
    }

    this.lastHardwareWriteAt = Date.now();
    if (isSameAttachedHost && this.activeDriverWrite) {
      await this.activeDriverWrite(nextVol, nextMuted).catch(() => undefined);
      return { ok: true, state: this.getState() };
    }

    const ok = await this.oneShotCastSetVolume(cleanHost, resolvedPort, nextVol, nextMuted);
    return {
      ok,
      state: this.getState(),
      ...(ok ? {} : { error: `Chromecast at ${cleanHost}:${resolvedPort} did not acknowledge volume change` }),
    };
  }

  async attachZone(params: AttachZoneParams): Promise<NetworkVolumeState> {
    if (this.activeDriverCleanup) {
      try {
        this.activeDriverCleanup();
      } catch {
        // Ignore cleanup errors
      }
      this.activeDriverCleanup = null;
      this.activeDriverWrite = null;
      this.genaToken = null;
    }

    const cleanHost = params.host?.trim();
    const validHost = cleanHost && isAllowedLanAudioHost(cleanHost) ? cleanHost : undefined;
    const validPort = params.port ? validatePort(params.port, 0) : undefined;

    this.state = {
      ...this.state,
      zoneId: params.zoneId.slice(0, 128),
      deviceName: params.deviceName.slice(0, 128),
      protocol: params.protocol,
      host: validHost,
      port: validPort || undefined,
      seq: this.state.seq + 1,
      source: 'zone-attach',
      originClientId: 'server',
      hardwareConnected: false,
      transportDetail:
        params.protocol === 'client-bus' || !validHost
          ? 'Cross-device real-time volume bus active'
          : `Attaching hardware volume channel (${params.protocol})...`,
      updatedAt: Date.now(),
    };
    this.broadcastState('zone');

    if (params.protocol === 'chromecast' && validHost) {
      void this.attachChromecastDriver(validHost, validPort || 8009);
    } else if (
      (params.protocol === 'upnp-dlna' || params.protocol === 'openhome') &&
      (validHost || params.locationUrl)
    ) {
      void this.attachUpnpDriver(validHost, validPort, params.locationUrl);
    } else if (params.protocol === 'roon-raat' && validHost) {
      void this.attachRoonDriver(validHost, validPort || 9100, params.roonZoneName || params.deviceName);
    }

    return this.getState();
  }

  detachZone(): NetworkVolumeState {
    if (this.activeDriverCleanup) {
      try {
        this.activeDriverCleanup();
      } catch {
        // Ignore
      }
      this.activeDriverCleanup = null;
      this.activeDriverWrite = null;
      this.genaToken = null;
    }
    this.state = {
      ...this.state,
      hardwareConnected: false,
      transportDetail: 'Hardware volume driver detached',
      updatedAt: Date.now(),
    };
    this.broadcastState('zone');
    return this.getState();
  }

  private async attachChromecastDriver(host: string, port: number): Promise<void> {
    let disposed = false;
    let connected = false;
    let client: CastV2ClientLike | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectAttempts = 0;

    const closeCurrentClient = () => {
      connected = false;
      const target = client;
      client = null;
      if (target) {
        try {
          target.close();
        } catch {
          // Ignore
        }
      }
    };

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== null || reconnectAttempts >= 5) return;
      reconnectAttempts += 1;
      const delayMs = Math.min(8000, 1500 * reconnectAttempts);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!disposed) {
          void connectCastChannel();
        }
      }, delayMs);
    };

    this.activeDriverCleanup = () => {
      disposed = true;
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      closeCurrentClient();
    };

    // Always expose activeDriverWrite immediately so drags before/during socket handshake work via one-shot fallback
    this.activeDriverWrite = async (volume, muted) => {
      if (disposed) return;
      if (!connected || !client) {
        scheduleReconnect();
        await this.oneShotCastSetVolume(host, port, volume, muted);
        return;
      }
      const activeClient = client;
      const ok = await new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (res: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(res);
        };
        const timer = setTimeout(() => finish(false), 1800);
        try {
          activeClient.setVolume({ level: volume, muted }, (err) => {
            finish(!err);
          });
        } catch {
          finish(false);
        }
      });
      if (!ok && !disposed) {
        closeCurrentClient();
        scheduleReconnect();
        await this.oneShotCastSetVolume(host, port, volume, muted);
      }
    };

    const connectCastChannel = async () => {
      if (disposed) return;
      try {
        const castMod = (await import('castv2-client')) as unknown as {
          Client: new () => CastV2ClientLike;
        };
        if (disposed) return;

        closeCurrentClient();
        const castClient = new castMod.Client();
        client = castClient;

        const handleDisconnect = (reason: string) => {
          if (disposed || client !== castClient) return;
          closeCurrentClient();
          this.state = {
            ...this.state,
            hardwareConnected: false,
            transportDetail: `${reason} (${host}:${port})`,
            updatedAt: Date.now(),
          };
          this.broadcastState('zone');
          scheduleReconnect();
        };

        castClient.on('error', () => {
          handleDisconnect('CastV2 hardware channel unreachable');
        });
        castClient.on('close', () => {
          handleDisconnect('CastV2 hardware channel closed');
        });

        castClient.connect({ host, port }, () => {
          if (disposed || client !== castClient) {
            try {
              castClient.close();
            } catch {
              // Ignore
            }
            return;
          }
          connected = true;
          reconnectAttempts = 0;

          // Subscribe to real-time RECEIVER_STATUS broadcasts (hardware buttons, Google Home, etc.)
          try {
            const receiver = castClient.createChannel(
              'sender-0',
              'receiver-0',
              'urn:x-cast:com.google.cast.receiver',
              'JSON'
            );
            receiver.on('message', (data) => {
              if (disposed || data?.type !== 'RECEIVER_STATUS') return;
              const volObj = data.status?.volume;
              if (volObj && typeof volObj.level === 'number') {
                this.applyHardwareIncomingUpdate(
                  volObj.level,
                  Boolean(volObj.muted),
                  'chromecast'
                );
              }
            });
          } catch {
            // Receiver channel subscription optional; fallback via getVolume
          }

          castClient.getVolume((err, vol) => {
            if (disposed || client !== castClient) return;
            if (!err && vol && typeof vol.level === 'number') {
              this.state = {
                ...this.state,
                volume: clampVolume(vol.level, this.state.volume),
                muted: Boolean(vol.muted),
                seq: this.state.seq + 1,
                source: 'chromecast',
                originClientId: 'hardware:chromecast',
                hardwareConnected: true,
                transportDetail: `CastV2 real-time hardware volume connected (${host}:${port})`,
                updatedAt: Date.now(),
              };
            } else {
              this.state = {
                ...this.state,
                hardwareConnected: true,
                transportDetail: `CastV2 connected (${host}:${port})`,
                updatedAt: Date.now(),
              };
            }
            this.broadcastState('volume');
          });
        });
      } catch {
        if (!disposed) {
          this.state = {
            ...this.state,
            hardwareConnected: false,
            transportDetail: `CastV2 unavailable for ${host}:${port}`,
            updatedAt: Date.now(),
          };
          this.broadcastState('zone');
          scheduleReconnect();
        }
      }
    };

    await connectCastChannel();
  }

  private async resolveUpnpService(
    host?: string,
    port?: number,
    explicitLocation?: string
  ): Promise<{ locationUrl: string; service: UpnpResolvedService } | null> {
    const candidates: string[] = [];

    if (explicitLocation) {
      try {
        const parsed = new URL(explicitLocation);
        if (isAllowedLanAudioHost(parsed.hostname)) {
          candidates.push(explicitLocation);
        }
      } catch {
        // Ignore invalid explicit location URL
      }
    }

    if (host && this.cachedSsdpLocations.has(host)) {
      candidates.push(this.cachedSsdpLocations.get(host)!);
    }

    if (host) {
      const probePorts = port ? [port] : [49152, 1400, 8200, 8080, 9000, 55000, 60006, 8008];
      const probePaths = [
        '/description.xml',
        '/DeviceDescription.xml',
        '/xml/device_description.xml',
        '/upnp/desc.xml',
        '/rootDesc.xml',
      ];
      for (const p of probePorts) {
        for (const pPath of probePaths) {
          candidates.push(`http://${host}:${p}${pPath}`);
        }
      }
    }

    for (const url of candidates) {
      try {
        const res = await httpRequestText(url, { timeoutMs: 1400 });
        if (res.statusCode >= 200 && res.statusCode < 300 && res.body.includes('<service')) {
          const service = parseUpnpDeviceDescription(res.body, url);
          if (service) {
            return { locationUrl: url, service };
          }
        }
      } catch {
        // Try next candidate
      }
    }

    return null;
  }

  private async soapUpnpCall(
    controlUrl: string,
    serviceUrn: string,
    action: string,
    innerXml: string
  ): Promise<string> {
    const envelope = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/" xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <u:${escapeXml(action)} xmlns:u="${escapeXml(serviceUrn)}">
      ${innerXml}
    </u:${escapeXml(action)}>
  </s:Body>
</s:Envelope>`;

    const resp = await httpRequestText(controlUrl, {
      method: 'POST',
      timeoutMs: 2500,
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        SOAPAction: `"${serviceUrn}#${action}"`,
        'Content-Length': String(Buffer.byteLength(envelope, 'utf8')),
      },
      body: envelope,
    });
    if (resp.statusCode < 200 || resp.statusCode >= 300) {
      throw new Error(`UPnP SOAP ${action} failed (${resp.statusCode})`);
    }
    return resp.body;
  }

  private async attachUpnpDriver(
    host?: string,
    port?: number,
    explicitLocation?: string
  ): Promise<void> {
    let disposed = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let genaRenewTimer: ReturnType<typeof setInterval> | null = null;
    let genaSid: string | null = null;
    let eventSubUrl: string | undefined;

    this.activeDriverCleanup = () => {
      disposed = true;
      if (pollTimer) clearInterval(pollTimer);
      if (genaRenewTimer) clearInterval(genaRenewTimer);
      if (genaSid && eventSubUrl) {
        void httpRequestText(eventSubUrl, {
          method: 'UNSUBSCRIBE',
          headers: { SID: genaSid },
          timeoutMs: 1200,
        }).catch(() => undefined);
      }
    };

    const resolved = await this.resolveUpnpService(host, port, explicitLocation);
    if (disposed) return;

    if (!resolved) {
      this.state = {
        ...this.state,
        hardwareConnected: false,
        transportDetail: host
          ? `UPnP/OpenHome RenderingControl endpoint unreachable at ${host}${port ? `:${port}` : ''}`
          : 'No UPnP RenderingControl XML found',
        updatedAt: Date.now(),
      };
      this.broadcastState('zone');
      return;
    }

    const { service } = resolved;
    eventSubUrl = service.eventSubUrl;
    const serviceUrn =
      service.kind === 'openhome'
        ? 'urn:av-openhome-org:service:Volume:1'
        : 'urn:schemas-upnp-org:service:RenderingControl:1';

    if (service.kind === 'openhome') {
      try {
        const limitXml = await this.soapUpnpCall(service.controlUrl, serviceUrn, 'VolumeLimit', '');
        const maxStr = parseXmlTagValue(limitXml, 'Value');
        const parsedMax = maxStr ? Number.parseInt(maxStr, 10) : 100;
        if (Number.isFinite(parsedMax) && parsedMax > 0) {
          service.volumeMax = parsedMax;
        }
      } catch {
        service.volumeMax = 100;
      }
    }

    const readUpnpState = async () => {
      if (disposed) return;
      if (service.kind === 'openhome') {
        const [volXml, muteXml] = await Promise.all([
          this.soapUpnpCall(service.controlUrl, serviceUrn, 'Volume', ''),
          this.soapUpnpCall(service.controlUrl, serviceUrn, 'Mute', ''),
        ]);
        const val = Number.parseFloat(parseXmlTagValue(volXml, 'Value') || '0');
        const muteRaw = (parseXmlTagValue(muteXml, 'Value') || '0').toLowerCase();
        const muted = muteRaw === '1' || muteRaw === 'true';
        return { volume: clampVolume(val / Math.max(1, service.volumeMax)), muted };
      }

      const [volXml, muteXml] = await Promise.all([
        this.soapUpnpCall(
          service.controlUrl,
          serviceUrn,
          'GetVolume',
          '<InstanceID>0</InstanceID><Channel>Master</Channel>'
        ),
        this.soapUpnpCall(
          service.controlUrl,
          serviceUrn,
          'GetMute',
          '<InstanceID>0</InstanceID><Channel>Master</Channel>'
        ),
      ]);
      const rawVol = Number.parseFloat(parseXmlTagValue(volXml, 'CurrentVolume') || '0');
      const muteRaw = (parseXmlTagValue(muteXml, 'CurrentMute') || '0').toLowerCase();
      return {
        volume: clampVolume(rawVol / 100),
        muted: muteRaw === '1' || muteRaw === 'true',
      };
    };

    this.activeDriverWrite = async (volume, muted) => {
      if (disposed) return;
      if (service.kind === 'openhome') {
        const targetInt = Math.max(0, Math.min(service.volumeMax, Math.round(volume * service.volumeMax)));
        await Promise.all([
          this.soapUpnpCall(service.controlUrl, serviceUrn, 'SetVolume', `<Value>${targetInt}</Value>`),
          this.soapUpnpCall(
            service.controlUrl,
            serviceUrn,
            'SetMute',
            `<Value>${muted ? '1' : '0'}</Value>`
          ),
        ]);
      } else {
        const targetInt = Math.max(0, Math.min(100, Math.round(volume * 100)));
        await Promise.all([
          this.soapUpnpCall(
            service.controlUrl,
            serviceUrn,
            'SetVolume',
            `<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredVolume>${targetInt}</DesiredVolume>`
          ),
          this.soapUpnpCall(
            service.controlUrl,
            serviceUrn,
            'SetMute',
            `<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredMute>${muted ? '1' : '0'}</DesiredMute>`
          ),
        ]);
      }
    };

    try {
      const initial = await readUpnpState();
      if (disposed) return;
      if (initial) {
        this.state = {
          ...this.state,
          volume: initial.volume,
          muted: initial.muted,
          seq: this.state.seq + 1,
          source: service.kind,
          originClientId: `hardware:${service.kind}`,
          hardwareConnected: true,
          transportDetail:
            service.kind === 'openhome'
              ? `OpenHome Volume:1 hardware sync active (${host || 'LAN'})`
              : `UPnP RenderingControl:1 hardware sync active (${host || 'LAN'})`,
          updatedAt: Date.now(),
        };
        this.broadcastState('volume');
      }
    } catch {
      if (disposed) return;
      this.state = {
        ...this.state,
        hardwareConnected: false,
        transportDetail: `UPnP GetVolume rejected at ${service.controlUrl}`,
        updatedAt: Date.now(),
      };
      this.broadcastState('zone');
      return;
    }

    // Attempt real GENA SUBSCRIBE callback if local LAN IPv4 is reachable
    const lanIp = getLocalLanIpv4();
    const serverPort = Number(process.env.PORT) || 3000;
    if (service.eventSubUrl && lanIp) {
      const token = crypto.randomBytes(16).toString('hex');
      this.genaToken = token;
      const callbackUrl = `http://${lanIp}:${serverPort}/api/network-volume/upnp-notify/${token}`;
      try {
        const subResp = await httpRequestText(service.eventSubUrl, {
          method: 'SUBSCRIBE',
          headers: {
            CALLBACK: `<${callbackUrl}>`,
            NT: 'upnp:event',
            TIMEOUT: 'Second-300',
          },
          timeoutMs: 1800,
        });
        const sidHeader = subResp.headers.sid;
        if (typeof sidHeader === 'string' && sidHeader.trim()) {
          genaSid = sidHeader.trim();
          genaRenewTimer = setInterval(() => {
            if (disposed || !genaSid || !service.eventSubUrl) return;
            void httpRequestText(service.eventSubUrl, {
              method: 'SUBSCRIBE',
              headers: { SID: genaSid, TIMEOUT: 'Second-300' },
              timeoutMs: 1500,
            }).catch(() => undefined);
          }, 240_000);
          if (typeof genaRenewTimer.unref === 'function') {
            genaRenewTimer.unref();
          }
        }
      } catch {
        // Polling fallback handles NAT/firewalled setups cleanly
      }
    }

    // Adaptive polling sync fallback for hardware knob/IR remote adjustments
    let consecutiveFailures = 0;
    pollTimer = setInterval(async () => {
      if (disposed || Date.now() - this.lastHardwareWriteAt < 500) return;
      try {
        const current = await readUpnpState();
        if (disposed || !current) return;
        consecutiveFailures = 0;
        this.applyHardwareIncomingUpdate(current.volume, current.muted, service.kind);
      } catch {
        consecutiveFailures += 1;
        if (consecutiveFailures >= 5 && pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      }
    }, 1500);
    if (typeof pollTimer.unref === 'function') {
      pollTimer.unref();
    }
  }

  handleGenaNotify(token: string, rawBody: string): boolean {
    if (!this.genaToken || token !== this.genaToken) {
      return false;
    }
    if (!rawBody || rawBody.length > 64 * 1024) {
      return false;
    }
    const parsed = extractUpnpLastChangeVolume(rawBody);
    if (parsed.volume !== undefined || parsed.muted !== undefined) {
      this.applyHardwareIncomingUpdate(
        parsed.volume ?? this.state.volume,
        parsed.muted ?? this.state.muted,
        this.state.protocol === 'openhome' ? 'openhome' : 'upnp'
      );
    }
    return true;
  }

  /**
   * Minimal native Node.js WebSocket client speaking Roon's MOO/1 transport RPC protocol
   * for `com.roonlabs.transport:2` (`subscribe_zones`, `change_volume`, `mute`)
   */
  private async attachRoonDriver(host: string, port: number, zoneNameHint: string): Promise<void> {
    let disposed = false;
    let ws: WebSocket | null = null;
    let requestId = 1;
    let matchedOutput: {
      output_id: string;
      volume?: { min?: number; max?: number; value?: number; is_muted?: boolean; type?: string };
    } | null = null;

    this.activeDriverCleanup = () => {
      disposed = true;
      try {
        ws?.close();
      } catch {
        // Ignore
      }
      ws = null;
    };

    const wsCandidates = [`ws://${host}:${port}/api`, `ws://${host}:9330/api`];

    const encodeMoo = (verb: 'REQUEST' | 'CONTINUE' | 'COMPLETE', name: string, body?: unknown) => {
      const id = requestId++;
      const jsonStr = body !== undefined ? JSON.stringify(body) : '';
      const headers = [`MOO/1 ${verb} ${name}`, `Request-Id: ${id}`];
      if (jsonStr) {
        headers.push('Content-Type: application/json');
        headers.push(`Content-Length: ${Buffer.byteLength(jsonStr, 'utf8')}`);
      }
      return `${headers.join('\n')}\n\n${jsonStr}`;
    };

    const parseMoo = (text: string) => {
      const splitIdx = text.indexOf('\n\n');
      const headerBlock = splitIdx >= 0 ? text.slice(0, splitIdx) : text;
      const bodyStr = splitIdx >= 0 ? text.slice(splitIdx + 2) : '';
      const lines = headerBlock.split(/\r?\n/);
      const first = lines[0] || '';
      let payload: Record<string, unknown> | null = null;
      if (bodyStr.trim()) {
        try {
          payload = JSON.parse(bodyStr) as Record<string, unknown>;
        } catch {
          payload = null;
        }
      }
      return { first, payload };
    };

    for (const wsUrl of wsCandidates) {
      if (disposed) return;
      try {
        await new Promise<void>((resolve, reject) => {
          const socket = new WebSocket(wsUrl);
          ws = socket;
          const timeout = setTimeout(() => {
            try {
              socket.close();
            } catch {
              // Ignore
            }
            reject(new Error('Roon Core timeout'));
          }, 2200);

          socket.addEventListener('open', () => {
            clearTimeout(timeout);
            socket.send(
              encodeMoo('REQUEST', 'com.roonlabs.registry:1/register', {
                extension_id: 'com.verlune.audio.volume-sync',
                display_name: 'Verlune Hardware Volume Sync',
                display_version: '1.0.0',
                publisher: 'Verlune',
                email: 'support@verlune.audio',
                required_services: ['com.roonlabs.transport:2'],
                optional_services: [],
                provided_services: [],
              })
            );
            resolve();
          });

          socket.addEventListener('message', (ev) => {
            if (disposed) return;
            const text = typeof ev.data === 'string' ? ev.data : '';
            const { first, payload } = parseMoo(text);
            if (!payload) return;

            if (first.includes('Registered')) {
              socket.send(
                encodeMoo('REQUEST', 'com.roonlabs.transport:2/subscribe_zones', {
                  subscription_key: 'verlune-zones',
                })
              );
            }

            const zones =
              (payload.zones as Array<{
                display_name?: string;
                outputs?: Array<{
                  output_id: string;
                  display_name?: string;
                  volume?: {
                    min?: number;
                    max?: number;
                    value?: number;
                    is_muted?: boolean;
                    type?: string;
                  };
                }>;
              }>) ||
              (payload.zones_changed as Array<{
                display_name?: string;
                outputs?: Array<{
                  output_id: string;
                  display_name?: string;
                  volume?: {
                    min?: number;
                    max?: number;
                    value?: number;
                    is_muted?: boolean;
                    type?: string;
                  };
                }>;
              }>) ||
              (payload.zones_added as Array<{
                display_name?: string;
                outputs?: Array<{
                  output_id: string;
                  display_name?: string;
                  volume?: {
                    min?: number;
                    max?: number;
                    value?: number;
                    is_muted?: boolean;
                    type?: string;
                  };
                }>;
              }>);

            if (Array.isArray(zones) && zones.length > 0) {
              const lowerHint = zoneNameHint.toLowerCase();
              const chosenZone =
                zones.find((z) => (z.display_name || '').toLowerCase().includes(lowerHint)) ??
                zones[0];
              const output = chosenZone?.outputs?.find((o) => Boolean(o.volume)) ?? chosenZone?.outputs?.[0];
              if (output && output.volume) {
                matchedOutput = output;
                const min = typeof output.volume.min === 'number' ? output.volume.min : 0;
                const max = typeof output.volume.max === 'number' ? output.volume.max : 100;
                this.roonOutputVolumeScale = {
                  min,
                  max,
                  type: output.volume.type || 'number',
                };
                const span = Math.max(1, max - min);
                const normalized = clampVolume(((output.volume.value ?? min) - min) / span);
                const isMuted = Boolean(output.volume.is_muted);

                this.activeDriverWrite = async (vol, muted) => {
                  if (disposed || !matchedOutput || socket.readyState !== WebSocket.OPEN) return;
                  const target =
                    this.roonOutputVolumeScale.min +
                    vol * (this.roonOutputVolumeScale.max - this.roonOutputVolumeScale.min);
                  socket.send(
                    encodeMoo('REQUEST', 'com.roonlabs.transport:2/change_volume', {
                      output_id: matchedOutput.output_id,
                      how: 'absolute',
                      value: Math.round(target * 10) / 10,
                    })
                  );
                  socket.send(
                    encodeMoo('REQUEST', 'com.roonlabs.transport:2/mute', {
                      output_id: matchedOutput.output_id,
                      how: muted ? 'mute' : 'unmute',
                    })
                  );
                };

                this.applyHardwareIncomingUpdate(
                  normalized,
                  isMuted,
                  'roon',
                  `Roon Transport connected (${chosenZone.display_name || host})`
                );
              }
            }
          });

          socket.addEventListener('error', () => {
            clearTimeout(timeout);
            reject(new Error('Roon Core unreachable'));
          });
        });

        return;
      } catch {
        // Try next port candidate
      }
    }

    if (!disposed) {
      this.state = {
        ...this.state,
        hardwareConnected: false,
        transportDetail: `Roon Core WebSocket API not reachable at ${host}:${port} (cross-client bus active)`,
        updatedAt: Date.now(),
      };
      this.broadcastState('zone');
    }
  }

  /**
   * Concurrent LAN discovery across Chromecast (_googlecast), AirPlay 2 (_airplay / _raop),
   * Roon Core (_roon), and UPnP / OpenHome SSDP MediaRenderers.
   */
  async discoverDevices(): Promise<DiscoveredNetworkDevice[]> {
    const discovered = new Map<string, DiscoveredNetworkDevice>();

    const mdnsPromise = (async () => {
      try {
        const bonjourMod = (await import('bonjour-service')) as unknown as {
          Bonjour?: new () => {
            find: (
              opts: { type: string },
              onUp: (svc: {
                name?: string;
                host?: string;
                port?: number;
                addresses?: string[];
                txt?: Record<string, string>;
              }) => void
            ) => { stop: () => void };
            destroy: () => void;
          };
          default?: new () => {
            find: (
              opts: { type: string },
              onUp: (svc: {
                name?: string;
                host?: string;
                port?: number;
                addresses?: string[];
                txt?: Record<string, string>;
              }) => void
            ) => { stop: () => void };
            destroy: () => void;
          };
        };
        const BonjourCtor = bonjourMod.Bonjour ?? bonjourMod.default;
        if (!BonjourCtor) return;

        const bonjour = new BonjourCtor();
        const browsers: { stop: () => void }[] = [];

        const register = (
          type: string,
          category: DiscoveredNetworkDevice['category'],
          protocol: DiscoveredNetworkDevice['protocol'],
          defaultPort: number
        ) => {
          browsers.push(
            bonjour.find({ type }, (svc) => {
              const ipv4 = svc.addresses?.find((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a));
              const host = ipv4 || svc.addresses?.[0] || svc.host;
              if (!host || !isAllowedLanAudioHost(host)) return;
              const txt = svc.txt || {};
              const name = txt.fn || svc.name || `${protocol} (${host})`;
              const model = txt.md || txt.model || protocol;
              const port = svc.port || defaultPort;
              const key = `${category}-${host}-${port}`;
              discovered.set(key, {
                id: `lan-${key}`,
                name,
                category,
                protocol,
                host,
                port,
                model,
                manufacturer: protocol,
              });
            })
          );
        };

        register('googlecast', 'chromecast', 'Chromecast Built-in', 8009);
        register('airplay', 'airplay', 'AirPlay 2', 7000);
        register('roon', 'roon-raat', 'Roon Ready (RAAT)', 9100);

        await new Promise<void>((resolve) => setTimeout(resolve, 1400));
        for (const b of browsers) {
          try {
            b.stop();
          } catch {
            // Ignore
          }
        }
        try {
          bonjour.destroy();
        } catch {
          // Ignore
        }
      } catch {
        // Ignore mDNS errors in restricted containers
      }
    })();

    const ssdpPromise = (async () => {
      const ssdpTargets = [
        'urn:schemas-upnp-org:device:MediaRenderer:1',
        'urn:av-openhome-org:service:Volume:1',
      ];
      await new Promise<void>((resolve) => {
        let sock: dgram.Socket | null = null;
        const foundLocations = new Map<string, { host: string; location: string }>();

        try {
          sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
          sock.on('error', () => {
            try {
              sock?.close();
            } catch {
              // Ignore
            }
            resolve();
          });

          sock.on('message', (msg, rinfo) => {
            if (!isAllowedLanAudioHost(rinfo.address)) return;
            const text = msg.toString('utf8');
            const locMatch = text.match(/^LOCATION:\s*(.+)$/im);
            if (!locMatch) return;
            const locUrl = locMatch[1].trim();
            try {
              const parsed = new URL(locUrl);
              if (isAllowedLanAudioHost(parsed.hostname)) {
                this.cachedSsdpLocations.set(rinfo.address, locUrl);
                foundLocations.set(locUrl, { host: rinfo.address, location: locUrl });
              }
            } catch {
              // Ignore malformed LOCATION
            }
          });

          sock.bind(() => {
            for (const st of ssdpTargets) {
              const query = [
                'M-SEARCH * HTTP/1.1',
                'HOST: 239.255.255.250:1900',
                'MAN: "ssdp:discover"',
                'MX: 1',
                `ST: ${st}`,
                '',
                '',
              ].join('\r\n');
              const buf = Buffer.from(query, 'utf8');
              sock?.send(buf, 0, buf.length, 1900, '239.255.255.250');
            }
          });

          setTimeout(async () => {
            try {
              sock?.close();
            } catch {
              // Ignore
            }
            await Promise.all(
              Array.from(foundLocations.values())
                .slice(0, 12)
                .map(async ({ host, location }) => {
                  try {
                    const desc = await httpRequestText(location, { timeoutMs: 1100 });
                    if (desc.statusCode < 200 || desc.statusCode >= 300) return;
                    const friendlyName =
                      parseXmlTagValue(desc.body, 'friendlyName') || `UPnP Renderer (${host})`;
                    const model = parseXmlTagValue(desc.body, 'modelName') || 'UPnP / DLNA Renderer';
                    const manufacturer =
                      parseXmlTagValue(desc.body, 'manufacturer') || 'Network Renderer';
                    const parsed = new URL(location);
                    const port = parsed.port ? Number.parseInt(parsed.port, 10) : 80;
                    const key = `upnp-dlna-${host}-${port}`;
                    discovered.set(key, {
                      id: `lan-${key}`,
                      name: friendlyName,
                      category: 'upnp-dlna',
                      protocol: 'UPnP / DLNA Renderer',
                      host,
                      port,
                      model,
                      manufacturer,
                      locationUrl: location,
                    });
                  } catch {
                    // Ignore unreachable device description
                  }
                })
            );
            resolve();
          }, 1300);
        } catch {
          resolve();
        }
      });
    })();

    await Promise.all([mdnsPromise, ssdpPromise]);
    return Array.from(discovered.values());
  }
}

export const networkVolumeHub = new NetworkVolumeSyncHub();

export function createNetworkVolumeRouter(): express.Router {
  const router = express.Router();

  router.get('/events', (req: Request, res: Response) => {
    void req;
    networkVolumeHub.addSseClient(res);
  });

  router.get('/state', (_req: Request, res: Response) => {
    res.json(networkVolumeHub.getState());
  });

  router.get('/discover', async (_req: Request, res: Response) => {
    const devices = await networkVolumeHub.discoverDevices();
    res.json({ devices });
  });

  router.post('/attach', express.json(), async (req: Request, res: Response) => {
    const body = (req.body || {}) as Partial<AttachZoneParams>;
    const zoneId = typeof body.zoneId === 'string' && body.zoneId.trim() ? body.zoneId.trim() : 'default';
    const deviceName =
      typeof body.deviceName === 'string' && body.deviceName.trim()
        ? body.deviceName.trim()
        : 'Audio Output';
    const allowedProtocols: NetworkAudioProtocol[] = [
      'chromecast',
      'upnp-dlna',
      'openhome',
      'roon-raat',
      'airplay',
      'spotify-connect',
      'client-bus',
    ];
    const protocol: NetworkAudioProtocol = allowedProtocols.includes(
      body.protocol as NetworkAudioProtocol
    )
      ? (body.protocol as NetworkAudioProtocol)
      : 'client-bus';

    if (body.host && !isAllowedLanAudioHost(body.host)) {
      res.status(400).json({ error: 'Only private LAN or .local hardware hosts are permitted' });
      return;
    }

    const state = await networkVolumeHub.attachZone({
      zoneId,
      deviceName,
      protocol,
      host: body.host,
      port: typeof body.port === 'number' ? body.port : undefined,
      locationUrl: typeof body.locationUrl === 'string' ? body.locationUrl : undefined,
      roonZoneName: typeof body.roonZoneName === 'string' ? body.roonZoneName : undefined,
    });
    res.json(state);
  });

  router.post('/set', express.json(), async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      volume?: unknown;
      muted?: unknown;
      originClientId?: unknown;
      source?: unknown;
      zoneId?: unknown;
    };

    if (typeof body.volume !== 'number' || !Number.isFinite(body.volume)) {
      res.status(400).json({ error: 'volume must be a finite number between 0 and 1' });
      return;
    }

    const state = await networkVolumeHub.setFromClient({
      volume: body.volume,
      muted: Boolean(body.muted),
      originClientId: typeof body.originClientId === 'string' ? body.originClientId : 'client',
      source: typeof body.source === 'string' ? body.source : 'client',
      zoneId: typeof body.zoneId === 'string' ? body.zoneId : undefined,
    });
    res.json(state);
  });

  router.post('/detach', (_req: Request, res: Response) => {
    res.json(networkVolumeHub.detachZone());
  });

  // UPnP GENA event NOTIFY webhook (token-authenticated per active subscription)
  router.all(
    '/upnp-notify/:token',
    express.text({ type: '*/*', limit: '64kb' }),
    (req: Request, res: Response) => {
      const token = String(req.params.token || '');
      const rawBody = typeof req.body === 'string' ? req.body : '';
      const accepted = networkVolumeHub.handleGenaNotify(token, rawBody);
      res.status(accepted ? 200 : 404).end();
    }
  );

  return router;
}
