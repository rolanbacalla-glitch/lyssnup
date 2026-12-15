import http from 'node:http';
import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  buildManagedUpnpSession,
  createUpnpSessionRouter,
  DEFAULT_UPNP_BRIDGE_URL,
} from '../../server/upnpSession.ts';

describe('buildManagedUpnpSession', () => {
  it('returns unmanaged when UPNP_BRIDGE_TOKEN is missing or blank', () => {
    expect(buildManagedUpnpSession({})).toEqual({
      managed: false,
      cleanUrl: null,
      socketUrl: null,
    });
    expect(buildManagedUpnpSession({ UPNP_BRIDGE_TOKEN: '   ' })).toEqual({
      managed: false,
      cleanUrl: null,
      socketUrl: null,
    });
  });

  it('uses the default bridge URL when UPNP_BRIDGE_URL is omitted', () => {
    const result = buildManagedUpnpSession({
      UPNP_BRIDGE_TOKEN: 'secret_server_tok_123',
    });

    expect(result.managed).toBe(true);
    expect(result.cleanUrl).toBe(`${DEFAULT_UPNP_BRIDGE_URL}/`);
    expect(result.socketUrl).toBe(`${DEFAULT_UPNP_BRIDGE_URL}/?token=secret_server_tok_123`);
  });

  it('supports custom URLs and normalises http/https and bare hosts', () => {
    const customWss = buildManagedUpnpSession({
      UPNP_BRIDGE_URL: 'wss://bridge.example.org:8443/upnp',
      UPNP_BRIDGE_TOKEN: 'tok_abc',
    });
    expect(customWss).toEqual({
      managed: true,
      cleanUrl: 'wss://bridge.example.org:8443/upnp',
      socketUrl: 'wss://bridge.example.org:8443/upnp?token=tok_abc',
    });

    const fromHttp = buildManagedUpnpSession({
      UPNP_BRIDGE_URL: 'http://192.168.1.50:8080/dlna',
      UPNP_BRIDGE_TOKEN: 'tok_lan',
    });
    expect(fromHttp).toEqual({
      managed: true,
      cleanUrl: 'ws://192.168.1.50:8080/dlna',
      socketUrl: 'ws://192.168.1.50:8080/dlna?token=tok_lan',
    });

    const fromHttps = buildManagedUpnpSession({
      UPNP_BRIDGE_URL: 'https://upnp.myhome.io/ws',
      UPNP_BRIDGE_TOKEN: 'tok_tls',
    });
    expect(fromHttps).toEqual({
      managed: true,
      cleanUrl: 'wss://upnp.myhome.io/ws',
      socketUrl: 'wss://upnp.myhome.io/ws?token=tok_tls',
    });

    const fromBareHost = buildManagedUpnpSession({
      UPNP_BRIDGE_URL: 'upnp.myhome.io/ws',
      UPNP_BRIDGE_TOKEN: 'tok_bare',
    });
    expect(fromBareHost).toEqual({
      managed: true,
      cleanUrl: 'wss://upnp.myhome.io/ws',
      socketUrl: 'wss://upnp.myhome.io/ws?token=tok_bare',
    });
  });

  it('strips embedded tokens and userinfo from cleanUrl while preserving path and non-secret query params', () => {
    const result = buildManagedUpnpSession({
      UPNP_BRIDGE_URL:
        'wss://admin:oldpass@bridge.example.org/v2/upnp?room=living&token=leaked_old&api_key=old_key&mode=fast',
      UPNP_BRIDGE_TOKEN: 'fresh_server_token',
    });

    expect(result.managed).toBe(true);
    expect(result.cleanUrl).toBe('wss://bridge.example.org/v2/upnp?room=living&mode=fast');
    expect(result.cleanUrl).not.toContain('leaked_old');
    expect(result.cleanUrl).not.toContain('old_key');
    expect(result.cleanUrl).not.toContain('oldpass');
    expect(result.socketUrl).toBe(
      'wss://bridge.example.org/v2/upnp?room=living&mode=fast&token=fresh_server_token'
    );
  });

  it('returns unmanaged for unsafe schemes', () => {
    expect(
      buildManagedUpnpSession({
        UPNP_BRIDGE_URL: 'javascript:alert(1)',
        UPNP_BRIDGE_TOKEN: 'tok_123',
      })
    ).toEqual({
      managed: false,
      cleanUrl: null,
      socketUrl: null,
    });
  });
});

describe('createUpnpSessionRouter', () => {
  async function withServer(
    router: express.Router,
    fn: (baseUrl: string) => Promise<void>
  ): Promise<void> {
    const app = express();
    app.use('/api/upnp', router);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('Failed to bind ephemeral port');
    }
    try {
      await fn(`http://127.0.0.1:${address.port}`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  it('returns 401 in production without a valid Bearer token and sets Cache-Control: no-store', async () => {
    const verifyPocketBaseToken = vi.fn(async () => false);
    const router = createUpnpSessionRouter({
      verifyPocketBaseToken,
      env: {
        NODE_ENV: 'production',
        UPNP_BRIDGE_URL: 'wss://upnp.verlune.stream',
        UPNP_BRIDGE_TOKEN: 'prod_secret',
      },
    });

    await withServer(router, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/upnp/session`);
      expect(res.status).toBe(401);
      expect(res.headers.get('cache-control')).toBe('no-store');
    });
  });

  it('returns managed session in production when Bearer token is verified', async () => {
    const verifyPocketBaseToken = vi.fn(async (token: string) => token === 'valid_pb_jwt');
    const router = createUpnpSessionRouter({
      verifyPocketBaseToken,
      env: {
        NODE_ENV: 'production',
        UPNP_BRIDGE_URL: 'wss://upnp.verlune.stream/ws',
        UPNP_BRIDGE_TOKEN: 'prod_secret_42',
      },
    });

    await withServer(router, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/upnp/session`, {
        headers: { Authorization: 'Bearer valid_pb_jwt' },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.json()).toEqual({
        managed: true,
        cleanUrl: 'wss://upnp.verlune.stream/ws',
        socketUrl: 'wss://upnp.verlune.stream/ws?token=prod_secret_42',
      });
      expect(verifyPocketBaseToken).toHaveBeenCalledWith('valid_pb_jwt');
    });
  });

  it('allows loopback requests in development and returns { managed: false } when token is unset', async () => {
    const router = createUpnpSessionRouter({
      env: {
        NODE_ENV: 'development',
        UPNP_BRIDGE_TOKEN: '',
      },
    });

    await withServer(router, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/upnp/session`);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.json()).toEqual({ managed: false });
    });
  });
});
