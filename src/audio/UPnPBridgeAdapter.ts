import { INITIAL_UPNP_SERVERS } from '../data/demoLibrary';
import { debugLogger, sanitizeUrlForLog } from '../services/debugLogger';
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
  private wsUrl = 'ws://localhost:8080/upnp';
  private socket: WebSocket | null = null;
  private socketStatus: UPnPSocketStatus = 'demo-ready';
  private servers: UPnPServer[] = INITIAL_UPNP_SERVERS;
  private onDiscoveryChange?: (servers: UPnPServer[], status: UPnPSocketStatus, message?: string) => void;

  constructor(sharedAudio: LocalWebAudioAdapter) {
    this.sharedAudio = sharedAudio;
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

  setBridgeMode(mode: UPnPBridgeMode, wsUrl?: string): void {
    this.mode = mode;
    if (wsUrl) {
      this.wsUrl = wsUrl;
    }

    if (mode === 'demo') {
      this.disconnectSocket();
      this.socketStatus = 'demo-ready';
      this.servers = INITIAL_UPNP_SERVERS;
      this.onDiscoveryChange?.(this.servers, 'demo-ready', 'Simulated local DLNA/UPnP media servers active.');
    } else {
      this.connectLiveBridge(this.wsUrl);
    }
  }

  connectLiveBridge(url = this.wsUrl): void {
    this.wsUrl = url;
    this.disconnectSocket();
    this.socketStatus = 'connecting';
    this.onDiscoveryChange?.(this.servers, 'connecting', `Connecting to ${url}...`);

    try {
      const ws = new WebSocket(url);
      this.socket = ws;

      const timeout = window.setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) {
          ws.close();
          this.socketStatus = 'error';
          this.onDiscoveryChange?.(
            [],
            'error',
            `Timed out connecting to ${url}. Start the local Node.js UPnP bridge or switch back to Demo Mode.`
          );
        }
      }, 3500);

      ws.onopen = () => {
        window.clearTimeout(timeout);
        this.socketStatus = 'connected';
        debugLogger.implementation('UPnPBridgeAdapter', `Connected to UPnP WebSocket bridge`, {
          url: sanitizeUrlForLog(url),
        });
        ws.send(JSON.stringify({ type: 'DISCOVER_SERVERS' }));
        this.onDiscoveryChange?.(this.servers, 'connected', `Connected to UPnP bridge at ${url}`);
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as {
            type?: string;
            servers?: UPnPServer[];
          };
          if (payload.type === 'SERVERS_DISCOVERED' && Array.isArray(payload.servers)) {
            this.servers = payload.servers;
            this.onDiscoveryChange?.(this.servers, 'connected', `Discovered ${payload.servers.length} UPnP server(s).`);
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
        debugLogger.warn('integration', 'UPnPBridgeAdapter', `No local UPnP bridge detected at ${sanitizeUrlForLog(url)}`);
        this.onDiscoveryChange?.(
          [],
          'error',
          `No local UPnP bridge detected at ${url}. Run the Node.js UPnP bridge script or toggle Demo Mode.`
        );
      };

      ws.onclose = () => {
        window.clearTimeout(timeout);
        if (this.mode === 'live' && this.socketStatus === 'connected') {
          this.socketStatus = 'disconnected';
          this.onDiscoveryChange?.([], 'disconnected', 'UPnP bridge connection closed.');
        }
      };
    } catch (err) {
      this.socketStatus = 'error';
      debugLogger.error('integration', 'UPnPBridgeAdapter', `Invalid or blocked UPnP WebSocket URL (${sanitizeUrlForLog(url)})`, err);
      this.onDiscoveryChange?.(
        [],
        'error',
        `Invalid WebSocket URL (${url}) or blocked local socket.`
      );
    }
  }

  refreshDiscovery(): void {
    if (this.mode === 'demo') {
      this.servers = INITIAL_UPNP_SERVERS;
      this.onDiscoveryChange?.(this.servers, 'demo-ready', 'Refreshed simulated DLNA servers.');
      return;
    }

    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'DISCOVER_SERVERS' }));
    } else {
      this.connectLiveBridge(this.wsUrl);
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

export const NODE_UPNP_BRIDGE_SCRIPT = `// Save as upnp-bridge.mjs and run: node upnp-bridge.mjs
// Requires: npm install ws node-ssdp
import { WebSocketServer } from 'ws';
import { Client as SsdpClient } from 'node-ssdp';

const wss = new WebSocketServer({ port: 8080, path: '/upnp' });
console.log('Verlune UPnP Bridge listening on ws://localhost:8080/upnp');

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === 'DISCOVER_SERVERS') {
      const ssdp = new SsdpClient();
      const found = new Map();
      ssdp.on('response', (headers, statusCode, rinfo) => {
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
          ws.send(JSON.stringify({ type: 'SERVERS_DISCOVERED', servers: [...found.values()] }));
        }
      });
      ssdp.search('urn:schemas-upnp-org:device:MediaServer:1');
      setTimeout(() => ssdp.stop(), 3000);
    }
  });
});`;
