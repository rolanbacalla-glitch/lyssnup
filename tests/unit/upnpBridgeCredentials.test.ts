import { beforeEach, describe, expect, it } from 'vitest';
import {
  analyzeBridgeUrl,
  buildAuthenticatedSocketUrl,
  getUserBridgeCredential,
  loadStoredBridgeUrl,
  maskBridgeToken,
  mergeSyncedUserBridgeCredentials,
  resolveAndAttachBridgeConnection,
  rotateUserBridgeToken,
  setManualBridgeToken,
  stripBridgeTokenFromUrl,
  urlContainsEmbeddedToken,
} from '../../src/services/upnpBridgeCredentials';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

describe('upnpBridgeCredentials', () => {
  beforeEach(() => {
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
      writable: true,
    });
  });

  it('extracts and strips embedded query tokens while preserving non-secret params', () => {
    const analysis = analyzeBridgeUrl(
      'ws://localhost:8080/upnp?room=studio&token=secret_abc123&mode=fast'
    );
    expect(analysis.isValid).toBe(true);
    expect(analysis.extractedToken).toBe('secret_abc123');
    expect(analysis.extractedParamName).toBe('token');
    expect(analysis.cleanUrl).toBe('ws://localhost:8080/upnp?room=studio&mode=fast');
    expect(analysis.cleanUrl).not.toContain('secret_abc123');
  });

  it('extracts tokens from URL userinfo and strips credentials from cleanUrl', () => {
    const analysis = analyzeBridgeUrl('wss://bridge:myPass99@nas.example.com:8443/upnp');
    expect(analysis.isValid).toBe(true);
    expect(analysis.extractedToken).toBe('myPass99');
    expect(analysis.cleanUrl).toBe('wss://nas.example.com:8443/upnp');
    expect(urlContainsEmbeddedToken('wss://bridge:myPass99@nas.example.com:8443/upnp')).toBe(true);
  });

  it('normalizes http/https and bare LAN vs remote hosts, and rejects unsafe schemes', () => {
    expect(analyzeBridgeUrl('http://192.168.1.40:8080/upnp').cleanUrl).toBe(
      'ws://192.168.1.40:8080/upnp'
    );
    expect(analyzeBridgeUrl('https://bridge.myhome.io/upnp').cleanUrl).toBe(
      'wss://bridge.myhome.io/upnp'
    );
    expect(analyzeBridgeUrl('192.168.1.40:8080/upnp').cleanUrl).toBe(
      'ws://192.168.1.40:8080/upnp'
    );
    expect(analyzeBridgeUrl('bridge.myhome.io/upnp').cleanUrl).toBe(
      'wss://bridge.myhome.io/upnp'
    );

    const jsScheme = analyzeBridgeUrl('javascript:alert(1)');
    expect(jsScheme.isValid).toBe(false);
    expect(jsScheme.unsafeScheme).toBe(true);

    const fileScheme = analyzeBridgeUrl('file:///etc/passwd');
    expect(fileScheme.isValid).toBe(false);
    expect(fileScheme.unsafeScheme).toBe(true);
  });

  it('keeps working after a user accidentally deletes the token from the URL', () => {
    const first = resolveAndAttachBridgeConnection(
      'user-42',
      'ws://localhost:8080/upnp?token=my_existing_token'
    );
    expect(first.isValid).toBe(true);
    expect(first.resolutionAction).toBe('extracted');
    expect(first.cleanUrl).toBe('ws://localhost:8080/upnp');
    expect(first.token).toBe('my_existing_token');
    expect(first.socketUrl).toBe('ws://localhost:8080/upnp?token=my_existing_token');

    // User later enters or edits the address without any token on the URL
    const second = resolveAndAttachBridgeConnection('user-42', 'ws://localhost:8080/upnp');
    expect(second.isValid).toBe(true);
    expect(second.resolutionAction).toBe('attached');
    expect(second.cleanUrl).toBe('ws://localhost:8080/upnp');
    expect(second.token).toBe('my_existing_token');
    expect(second.socketUrl).toBe('ws://localhost:8080/upnp?token=my_existing_token');
  });

  it('automatically generates and attaches a cryptographic token when entering a new URL', () => {
    const created = resolveAndAttachBridgeConnection('user-99', 'wss://audio.example.com/upnp');
    expect(created.isValid).toBe(true);
    expect(created.resolutionAction).toBe('created');
    expect(created.cleanUrl).toBe('wss://audio.example.com/upnp');
    expect(created.token).toMatch(/^vln_[0-9a-f]{48}$/);
    expect(created.socketUrl).toBe(`wss://audio.example.com/upnp?token=${created.token}`);

    // Subsequent resolution reuses the same generated token
    const reused = resolveAndAttachBridgeConnection('user-99', 'wss://audio.example.com/upnp');
    expect(reused.resolutionAction).toBe('attached');
    expect(reused.token).toBe(created.token);
  });

  it('isolates credentials per user and falls back to same-origin when path changes', () => {
    const userA = resolveAndAttachBridgeConnection(
      'user-a',
      'ws://192.168.1.25:8080/upnp?token=token_for_a'
    );
    const userB = resolveAndAttachBridgeConnection(
      'user-b',
      'ws://192.168.1.25:8080/upnp'
    );

    expect(userA.token).toBe('token_for_a');
    expect(userB.token).not.toBe('token_for_a');
    expect(userB.resolutionAction).toBe('created');

    // Same-origin fallback when user A edits the path
    const sameHostNewPath = resolveAndAttachBridgeConnection(
      'user-a',
      'ws://192.168.1.25:8080/dlna'
    );
    expect(sameHostNewPath.resolutionAction).toBe('attached');
    expect(sameHostNewPath.token).toBe('token_for_a');
  });

  it('supports manual token updates, rotation, masking, cloud merge, and legacy URL migration', () => {
    const manual = setManualBridgeToken('user-1', 'ws://localhost:8080/upnp', 'custom_tok_9876');
    expect(manual?.token).toBe('custom_tok_9876');
    expect(maskBridgeToken(manual?.token)).toBe('••••••••9876');

    const rotated = rotateUserBridgeToken('user-1', 'ws://localhost:8080/upnp');
    expect(rotated?.token).toMatch(/^vln_[0-9a-f]{48}$/);
    expect(rotated?.token).not.toBe('custom_tok_9876');

    mergeSyncedUserBridgeCredentials('user-1', [
      {
        endpointKey: 'wss://remote.nas.local/upnp',
        originKey: 'wss://remote.nas.local',
        cleanUrl: 'wss://remote.nas.local/upnp',
        token: 'synced_token_4455',
        paramName: 'token',
        source: 'synced',
        updatedAt: '2026-12-14T22:00:00.000Z',
      },
    ]);
    expect(getUserBridgeCredential('user-1', 'wss://remote.nas.local/upnp')?.token).toBe(
      'synced_token_4455'
    );

    // Legacy stored URL with inline token gets cleaned and migrated automatically on load
    window.localStorage.setItem(
      'verlune_upnp_bridge_url_v1:user-legacy',
      'ws://localhost:8080/upnp?token=legacy_secret_001'
    );
    const loadedUrl = loadStoredBridgeUrl('user-legacy');
    expect(loadedUrl).toBe('ws://localhost:8080/upnp');
    expect(stripBridgeTokenFromUrl('ws://localhost:8080/upnp?token=legacy_secret_001')).toBe(
      'ws://localhost:8080/upnp'
    );
    expect(getUserBridgeCredential('user-legacy', 'ws://localhost:8080/upnp')?.token).toBe(
      'legacy_secret_001'
    );
    expect(
      buildAuthenticatedSocketUrl('ws://localhost:8080/upnp', 'legacy_secret_001')
    ).toBe('ws://localhost:8080/upnp?token=legacy_secret_001');
  });
});
