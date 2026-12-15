import { connectionStatusStore } from '../services/connectionStatusStore';
import { debugLogger, sanitizeUrlForLog } from '../services/debugLogger';
import {
  DEFAULT_UPNP_BRIDGE_URL,
  resolveAndAttachBridgeConnection,
  stripBridgeTokenFromUrl,
} from '../services/upnpBridgeCredentials';
import type { Track, UPnPServer } from '../types/media';
import type { LocalWebAudioAdapter } from './LocalWebAudioAdapter';
import type { PlaybackAdapter, PlaybackCallbacks } from './PlaybackAdapter';

export type UPnPBridgeMode = 'demo' | 'live';
export type UPnPSocketStatus = 'demo-ready' | 'connecting' | 'connected' | 'disconnected' | 'error';

export class UPnPBridgeAdapter implements PlaybackAdapter {
  readonly id = 'upnp' as const;
  readonly label = 'UPnP / DLNA Bridge';

  private sharedAudio: LocalWebAudioAdapter;
  private mode: UPnPBridgeMode = 'demo';
  private wsUrl = DEFAULT_UPNP_BRIDGE_URL;
  private activeUserId: string | null = null;
  private socket: WebSocket | null = null;
  private socketStatus: UPnPSocketStatus = 'demo-ready';
  private servers: UPnPServer[] = [];
  private onDiscoveryChange?: (servers: UPnPServer[], status: UPnPSocketStatus, message?: string) => void;
  private onExternalVolumeChange?: (volume: number, muted: boolean) => void;
  private lastVolumeWriteAt = 0;

  constructor(sharedAudio: LocalWebAudioAdapter) {
    this.sharedAudio = sharedAudio;
  }

  setActiveUser(userId: string | null): void {
    this.activeUserId = userId;
  }

  setVolumeListener(listener: ((volume: number, muted: boolean) => void) | undefined): void {
    this.onExternalVolumeChange = listener;
  }

  setDiscoveryListener(
    listener: (servers: UPnPServer[], status: UPnPSocketStatus, message?: string) => void
  ): void {
    this.onDiscoveryChange = listener;
  }

  getMode(): UPnPBridgeMode {
    return this.mode;
  }

  getSocketStatus(): UPnPSocketStatus {
    return this.socketStatus;
  }

  getServers(): UPnPServer[] {
    return this.servers;
  }

  updateBridgeUrl(wsUrl: string): void {
    const clean = stripBridgeTokenFromUrl(wsUrl).trim();
    if (clean) {
      this.wsUrl = clean;
    }
  }

  setBridgeMode(
    mode: UPnPBridgeMode,
    wsUrl?: string,
    options?: { serverManaged?: boolean }
  ): void {
    this.mode = mode;
    if (wsUrl) {
      this.wsUrl = stripBridgeTokenFromUrl(wsUrl).trim() || this.wsUrl;
    }

    if (mode === 'demo') {
      this.disconnectSocket();
      this.socketStatus = 'demo-ready';
      this.servers = [];
      connectionStatusStore.reportSource('upnp', {
        phase: 'idle',
        label: 'Ready',
        detail: 'Local folder mode active. Switch to Live Node Bridge to discover network UPnP/DLNA servers.',
      });
      this.onDiscoveryChange?.(
        this.servers,
        'demo-ready',
        'Local folder mode active. Mount a music folder or switch to Live Node Bridge to discover real UPnP/DLNA servers.'
      );
    } else {
      this.connectLiveBridge(options?.serverManaged && wsUrl ? wsUrl : this.wsUrl, options);
    }
  }

  connectLiveBridge(url = this.wsUrl, options?: { serverManaged?: boolean }): void {
    let displayUrl: string;
    let socketUrl: string;
    let authToken: string | undefined;
    let isValid = false;

    if (options?.serverManaged) {
      displayUrl = stripBridgeTokenFromUrl(url).trim() || DEFAULT_UPNP_BRIDGE_URL;
      try {
        const parsed = new URL(url);
        if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
          socketUrl = url;
          authToken = parsed.searchParams.get('token') || undefined;
          isValid = true;
        } else {
          socketUrl = '';
        }
      } catch {
        socketUrl = '';
      }
    } else {
      const resolved = resolveAndAttachBridgeConnection(this.activeUserId, url, {
        autoCreate: true,
      });
      displayUrl = resolved.isValid
        ? resolved.cleanUrl
        : stripBridgeTokenFromUrl(url).trim() || DEFAULT_UPNP_BRIDGE_URL;
      socketUrl = resolved.socketUrl || '';
      authToken = resolved.token;
      isValid = Boolean(resolved.isValid && resolved.socketUrl);
    }

    this.wsUrl = displayUrl;
    this.disconnectSocket();

    if (!isValid || !socketUrl) {
      this.socketStatus = 'error';
      connectionStatusStore.reportSource('upnp', {
        phase: 'error',
        label: 'Invalid bridge URL',
        detail: `Invalid WebSocket URL (${displayUrl || 'empty'}). Use ws:// or wss://.`,
      });
      this.onDiscoveryChange?.(
        [],
        'error',
        `Invalid WebSocket URL (${displayUrl || 'empty'}). Enter a valid ws:// or wss:// address.`
      );
      return;
    }

    this.socketStatus = 'connecting';
    connectionStatusStore.reportSource('upnp', {
      phase: 'connecting',
      label: 'Connecting…',
      detail: `Connecting to UPnP bridge at ${displayUrl}…`,
    });
    this.onDiscoveryChange?.(this.servers, 'connecting', `Connecting to ${displayUrl}...`);

    try {
      // Token is attached strictly at WebSocket handshake time (server-managed in-memory or user credential store)
      const ws = new WebSocket(socketUrl);
      this.socket = ws;

      const timeout = window.setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) {
          ws.close();
          this.socketStatus = 'error';
          connectionStatusStore.reportSource('upnp', {
            phase: 'error',
            label: 'Bridge unreachable',
            detail: `Timed out connecting to UPnP bridge at ${displayUrl}.`,
            action: { kind: 'retry', label: 'Retry UPnP bridge' },
          });
          this.onDiscoveryChange?.(
            [],
            'error',
            `Timed out connecting to ${displayUrl}. Start the local Node.js UPnP bridge or switch back to Demo Mode.`
          );
        }
      }, 3500);

      ws.onopen = () => {
        window.clearTimeout(timeout);
        this.socketStatus = 'connected';
        connectionStatusStore.reportSource('upnp', {
          phase: 'connected',
          label: 'Connected',
          detail: `Connected to UPnP bridge at ${displayUrl}.`,
        });
        debugLogger.implementation('UPnPBridgeAdapter', `Connected to UPnP WebSocket bridge`, {
          url: sanitizeUrlForLog(displayUrl),
          tokenAttached: Boolean(authToken),
        });
        if (authToken) {
          ws.send(JSON.stringify({ type: 'AUTH', token: authToken }));
        }
        ws.send(JSON.stringify({ type: 'DISCOVER_SERVERS' }));
        this.onDiscoveryChange?.(this.servers, 'connected', `Connected to UPnP bridge at ${displayUrl}`);
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as {
            type?: string;
            servers?: UPnPServer[];
            volume?: number;
            muted?: boolean;
          };
          if (payload.type === 'SERVERS_DISCOVERED' && Array.isArray(payload.servers)) {
            this.servers = payload.servers;
            connectionStatusStore.reportSource('upnp', {
              phase: 'connected',
              label: 'Connected',
              detail: `Discovered ${payload.servers.length} UPnP server(s).`,
            });
            this.onDiscoveryChange?.(this.servers, 'connected', `Discovered ${payload.servers.length} UPnP server(s).`);
          } else if (payload.type === 'VOLUME_SYNC' && typeof payload.volume === 'number') {
            if (performance.now() - this.lastVolumeWriteAt > 350) {
              const normalized = payload.volume > 1 ? payload.volume / 100 : payload.volume;
              this.onExternalVolumeChange?.(
                Math.max(0, Math.min(1, normalized)),
                Boolean(payload.muted)
              );
            }
          }
        } catch (err) {
          debugLogger.warn('integration', 'UPnPBridgeAdapter', 'Ignored malformed UPnP bridge frame', {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      };

      ws.onerror = () => {
        window.clearTimeout(timeout);
        this.socketStatus = 'error';
        connectionStatusStore.reportSource('upnp', {
          phase: 'error',
          label: 'Bridge offline',
          detail: `No local UPnP bridge detected at ${displayUrl}.`,
          action: { kind: 'retry', label: 'Retry UPnP bridge' },
        });
        debugLogger.warn('integration', 'UPnPBridgeAdapter', `No local UPnP bridge detected at ${sanitizeUrlForLog(displayUrl)}`);
        this.onDiscoveryChange?.(
          [],
          'error',
          `No local UPnP bridge detected at ${displayUrl}. Run the Node.js UPnP bridge script or toggle Demo Mode.`
        );
      };

      ws.onclose = () => {
        window.clearTimeout(timeout);
        if (this.mode === 'live' && this.socketStatus === 'connected') {
          this.socketStatus = 'disconnected';
          connectionStatusStore.reportSource('upnp', {
            phase: 'lost-connection',
            label: 'Lost connection',
            detail: 'UPnP bridge connection closed unexpectedly.',
            action: { kind: 'retry', label: 'Reconnect UPnP' },
          });
          this.onDiscoveryChange?.([], 'disconnected', 'UPnP bridge connection closed.');
        }
      };
    } catch (err) {
      this.socketStatus = 'error';
      connectionStatusStore.reportSource('upnp', {
        phase: 'error',
        label: 'Invalid bridge URL',
        detail: `Invalid WebSocket URL (${displayUrl}) or blocked local socket.`,
      });
      debugLogger.error('integration', 'UPnPBridgeAdapter', `Invalid or blocked UPnP WebSocket URL (${sanitizeUrlForLog(displayUrl)})`, err);
      this.onDiscoveryChange?.(
        [],
        'error',
        `Invalid WebSocket URL (${displayUrl}) or blocked local socket.`
      );
    }
  }

  refreshDiscovery(nextUrl?: string, options?: { serverManaged?: boolean }): void {
    const cleanNext = nextUrl ? stripBridgeTokenFromUrl(nextUrl).trim() : '';
    const urlChanged = Boolean(cleanNext && cleanNext !== this.wsUrl);
    if (cleanNext) {
      this.wsUrl = cleanNext;
    }

    if (this.mode === 'demo') {
      this.servers = [];
      this.onDiscoveryChange?.(
        this.servers,
        'demo-ready',
        'Switch to Live Node Bridge to scan your network for real UPnP/DLNA servers, or mount a local folder.'
      );
      return;
    }

    if (!urlChanged && !options?.serverManaged && this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'DISCOVER_SERVERS' }));
    } else {
      this.connectLiveBridge(options?.serverManaged && nextUrl ? nextUrl : this.wsUrl, options);
    }
  }

  private disconnectSocket(): void {
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // Ignore close error
      }
      this.socket = null;
    }
  }

  async load(track: Track, callbacks: PlaybackCallbacks): Promise<void> {
    await this.sharedAudio.load(track, callbacks);
  }

  async play(): Promise<void> {
    await this.sharedAudio.play();
  }

  pause(): void {
    this.sharedAudio.pause();
  }

  stop(): void {
    this.sharedAudio.stop();
  }

  seek(seconds: number): void {
    this.sharedAudio.seek(seconds);
  }

  setVolume(volume: number, muted: boolean): void {
    this.sharedAudio.setVolume(volume, muted);
    if (this.mode === 'live' && this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.lastVolumeWriteAt = performance.now();
      try {
        this.socket.send(
          JSON.stringify({
            type: 'SET_VOLUME',
            volume: Math.max(0, Math.min(100, Math.round(volume * 100))),
            muted: Boolean(muted),
          })
        );
      } catch {
        // Ignore socket write errors
      }
    }
  }

  getAnalyserNode(): AnalyserNode | null {
    return this.sharedAudio.getAnalyserNode();
  }

  getCurrentTime(): number {
    return this.sharedAudio.getCurrentTime();
  }

  getDuration(): number {
    return this.sharedAudio.getDuration();
  }

  dispose(): void {
    this.disconnectSocket();
  }
}

export const NODE_UPNP_BRIDGE_SCRIPT = `// Save as upnp-bridge.mjs and run:
//   VERLUNE_BRIDGE_TOKEN=<your-user-token> node upnp-bridge.mjs
// Requires: npm install ws node-ssdp
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Client as SsdpClient } from 'node-ssdp';

const EXPECTED_TOKEN = (process.env.VERLUNE_BRIDGE_TOKEN || '').trim();
const wss = new WebSocketServer({ port: 8080, path: '/upnp' });
let activeControlUrl = null;
console.log('Verlune UPnP Bridge listening on ws://localhost:8080/upnp');

function tokensMatch(candidate) {
  if (!EXPECTED_TOKEN) return true;
  if (typeof candidate !== 'string' || !candidate.trim()) return false;
  const a = Buffer.from(candidate.trim());
  const b = Buffer.from(EXPECTED_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function soapCall(controlUrl, action, bodyXml) {
  const envelope = '<?xml version="1.0" encoding="utf-8"?>' +
    '<s:Envelope s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/" xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">' +
    '<s:Body><u:' + action + ' xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1">' + bodyXml +
    '</u:' + action + '></s:Body></s:Envelope>';
  return fetch(controlUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset="utf-8"',
      SOAPAction: '"urn:schemas-upnp-org:service:RenderingControl:1#' + action + '"'
    },
    body: envelope
  });
}

wss.on('connection', (ws, req) => {
  const reqUrl = new URL(req.url || '/upnp', 'http://localhost');
  let authenticated = tokensMatch(reqUrl.searchParams.get('token'));

  ws.on('message', async (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === 'AUTH') {
      authenticated = tokensMatch(msg.token);
      if (!authenticated) ws.close(4001, 'Unauthorized');
      return;
    }
    if (!authenticated) {
      ws.close(4001, 'Unauthorized');
      return;
    }
    if (msg.type === 'DISCOVER_SERVERS') {
      const ssdp = new SsdpClient();
      const found = new Map();
      ssdp.on('response', async (headers, statusCode, rinfo) => {
        if (statusCode === 200 && !found.has(rinfo.address)) {
          found.set(rinfo.address, {
            id: 'upnp-' + rinfo.address,
            name: headers.SERVER || 'DLNA Media Server',
            model: headers.USN || 'UPnP AV MediaServer:1',
            manufacturer: 'Local Network',
            ipAddress: rinfo.address,
            status: 'online',
            containers: []
          });
          if (headers.LOCATION && !activeControlUrl) {
            try {
              const xml = await (await fetch(headers.LOCATION)).text();
              const m = xml.match(/RenderingControl[\\s\\S]*?<controlURL>([^<]+)<\\/controlURL>/i);
              if (m) activeControlUrl = new URL(m[1], headers.LOCATION).toString();
            } catch {}
          }
          ws.send(JSON.stringify({ type: 'SERVERS_DISCOVERED', servers: [...found.values()] }));
        }
      });
      ssdp.search('urn:schemas-upnp-org:device:MediaRenderer:1');
      ssdp.search('urn:schemas-upnp-org:device:MediaServer:1');
      setTimeout(() => ssdp.stop(), 3000);
    } else if (msg.type === 'SET_VOLUME' && activeControlUrl) {
      const targetVol = Math.max(0, Math.min(100, Math.round(Number(msg.volume) || 0)));
      await soapCall(activeControlUrl, 'SetVolume', '<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredVolume>' + targetVol + '</DesiredVolume>').catch(() => {});
      await soapCall(activeControlUrl, 'SetMute', '<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredMute>' + (msg.muted ? 1 : 0) + '</DesiredMute>').catch(() => {});
    }
  });
});`;
