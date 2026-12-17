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

  // Keepalive, auto-reconnect, and network/visibility recovery state
  private heartbeatTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private lastConnectUrl: string | null = null;
  private lastConnectOptions: { serverManaged?: boolean } | undefined;
  private intentionalDisconnect = false;
  private lifecycleListenersAttached = false;

  private static readonly CONNECT_TIMEOUT_MS = 8000;
  private static readonly HEARTBEAT_INTERVAL_MS = 25000;
  private static readonly RECONNECT_BASE_DELAY_MS = 2000;
  private static readonly RECONNECT_MAX_DELAY_MS = 30000;

  private readonly handleOnline = (): void => {
    if (this.mode !== 'live' || this.intentionalDisconnect) return;
    if (!this.socket || this.socket.readyState === WebSocket.CLOSED || this.socket.readyState === WebSocket.CLOSING) {
      this.reconnectAttempt = 0;
      this.clearReconnectTimer();
      this.connectLiveBridge(this.lastConnectUrl ?? this.wsUrl, this.lastConnectOptions);
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    if (this.mode !== 'live' || this.intentionalDisconnect) return;
    if (!this.socket || this.socket.readyState === WebSocket.CLOSED || this.socket.readyState === WebSocket.CLOSING) {
      this.reconnectAttempt = 0;
      this.clearReconnectTimer();
      this.connectLiveBridge(this.lastConnectUrl ?? this.wsUrl, this.lastConnectOptions);
    } else if (this.socket.readyState === WebSocket.OPEN) {
      // Probe silently dropped mobile/sleep sockets immediately on resume
      try {
        this.socket.send(JSON.stringify({ type: 'PING', ts: Date.now() }));
      } catch {
        this.scheduleReconnect();
      }
    }
  };

  constructor(sharedAudio: LocalWebAudioAdapter) {
    this.sharedAudio = sharedAudio;
  }

  private attachLifecycleListeners(): void {
    if (this.lifecycleListenersAttached || typeof window === 'undefined') return;
    window.addEventListener('online', this.handleOnline);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.lifecycleListenersAttached = true;
  }

  private detachLifecycleListeners(): void {
    if (!this.lifecycleListenersAttached || typeof window === 'undefined') return;
    window.removeEventListener('online', this.handleOnline);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.lifecycleListenersAttached = false;
  }

  private startHeartbeat(ws: WebSocket): void {
    this.stopHeartbeat();
    if (typeof window === 'undefined') return;
    this.heartbeatTimer = window.setInterval(() => {
      if (this.socket !== ws || ws.readyState !== WebSocket.OPEN) {
        this.stopHeartbeat();
        return;
      }
      try {
        ws.send(JSON.stringify({ type: 'PING', ts: Date.now() }));
      } catch {
        this.stopHeartbeat();
      }
    }, UPnPBridgeAdapter.HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.heartbeatTimer);
    }
    this.heartbeatTimer = null;
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
    }
    this.reconnectTimer = null;
  }

  private scheduleReconnect(): void {
    if (this.mode !== 'live' || this.intentionalDisconnect || typeof window === 'undefined') return;
    if (this.reconnectTimer !== null) return;

    const delay = Math.min(
      UPnPBridgeAdapter.RECONNECT_BASE_DELAY_MS * Math.pow(2, this.reconnectAttempt),
      UPnPBridgeAdapter.RECONNECT_MAX_DELAY_MS
    );
    this.reconnectAttempt += 1;

    connectionStatusStore.reportSource('upnp', {
      phase: 'connecting',
      label: 'Reconnecting…',
      detail: `UPnP bridge disconnected. Reconnecting in ${Math.round(delay / 1000)}s…`,
      action: { kind: 'retry', label: 'Reconnect now' },
    });
    this.onDiscoveryChange?.(
      this.servers,
      'connecting',
      `UPnP bridge disconnected. Reconnecting in ${Math.round(delay / 1000)}s...`
    );

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.mode === 'live' && !this.intentionalDisconnect) {
        this.connectLiveBridge(this.lastConnectUrl ?? this.wsUrl, this.lastConnectOptions);
      }
    }, delay);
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
      authToken = resolved.token ?? undefined;
      isValid = Boolean(resolved.isValid && resolved.socketUrl);
    }

    this.wsUrl = displayUrl;
    this.lastConnectUrl = url;
    this.lastConnectOptions = options;
    this.intentionalDisconnect = false;
    this.clearReconnectTimer();
    this.disconnectSocket(false);
    this.attachLifecycleListeners();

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
        if (this.socket === ws && ws.readyState === WebSocket.CONNECTING) {
          ws.onopen = null;
          ws.onmessage = null;
          ws.onerror = null;
          ws.onclose = null;
          ws.close();
          this.socket = null;
          this.socketStatus = 'error';
          connectionStatusStore.reportSource('upnp', {
            phase: 'error',
            label: 'Bridge unreachable',
            detail: `Timed out connecting to UPnP bridge at ${displayUrl}.`,
            action: { kind: 'retry', label: 'Retry UPnP bridge' },
          });
          this.onDiscoveryChange?.(
            this.servers,
            'error',
            `Timed out connecting to ${displayUrl}. Retrying automatically...`
          );
          this.scheduleReconnect();
        }
      }, UPnPBridgeAdapter.CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        if (this.socket !== ws) return;
        window.clearTimeout(timeout);
        this.reconnectAttempt = 0;
        this.clearReconnectTimer();
        this.socketStatus = 'connected';
        this.startHeartbeat(ws);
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
        if (this.socket !== ws) return;
        try {
          const payload = JSON.parse(String(event.data)) as {
            type?: string;
            servers?: UPnPServer[];
            volume?: number;
            muted?: boolean;
          };
          if (payload.type === 'PONG') {
            return;
          }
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
        if (this.socket !== ws) return;
        window.clearTimeout(timeout);
        this.stopHeartbeat();
        this.socketStatus = 'error';
        connectionStatusStore.reportSource('upnp', {
          phase: 'error',
          label: 'Bridge offline',
          detail: `No local UPnP bridge detected at ${displayUrl}.`,
          action: { kind: 'retry', label: 'Retry UPnP bridge' },
        });
        debugLogger.warn('integration', 'UPnPBridgeAdapter', `No local UPnP bridge detected at ${sanitizeUrlForLog(displayUrl)}`);
        this.onDiscoveryChange?.(
          this.servers,
          'error',
          `No local UPnP bridge detected at ${displayUrl}. Run the Node.js UPnP bridge script or toggle Demo Mode.`
        );
      };

      ws.onclose = (ev) => {
        if (this.socket !== ws) return;
        window.clearTimeout(timeout);
        this.stopHeartbeat();
        this.socket = null;

        debugLogger.warn('integration', 'UPnPBridgeAdapter', 'UPnP bridge WebSocket closed', {
          code: ev.code,
          reason: ev.reason || undefined,
          wasClean: ev.wasClean,
          url: sanitizeUrlForLog(displayUrl),
        });

        if (this.mode !== 'live' || this.intentionalDisconnect) {
          return;
        }

        // Do not loop on explicit auth rejection (4001)
        if (ev.code === 4001) {
          this.socketStatus = 'error';
          connectionStatusStore.reportSource('upnp', {
            phase: 'error',
            label: 'Bridge unauthorised',
            detail: 'UPnP bridge rejected the authentication token (4001).',
            action: { kind: 'retry', label: 'Retry UPnP bridge' },
          });
          this.onDiscoveryChange?.([], 'error', 'UPnP bridge rejected authentication token.');
          return;
        }

        this.socketStatus = 'disconnected';
        this.scheduleReconnect();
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

  private disconnectSocket(markIntentional = true): void {
    if (markIntentional) {
      this.intentionalDisconnect = true;
      this.clearReconnectTimer();
    }
    this.stopHeartbeat();
    if (this.socket) {
      const stale = this.socket;
      this.socket = null;
      stale.onopen = null;
      stale.onmessage = null;
      stale.onerror = null;
      stale.onclose = null;
      try {
        stale.close();
      } catch {
        // Ignore close error
      }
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
    this.detachLifecycleListeners();
    this.disconnectSocket(true);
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
    if (msg.type === 'PING') {
      ws.send(JSON.stringify({ type: 'PONG', ts: msg.ts || Date.now() }));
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
