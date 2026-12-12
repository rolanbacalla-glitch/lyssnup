import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  OAUTH_STATE_NONCE_COOKIE,
  consumeExternalOAuthState,
  createExternalAuthRouter,
  createExternalOAuthState,
  getExternalRedirectUri,
  isAllowedMutationOrigin,
} from '../../server/externalAuth';

async function listenEphemeral(app: express.Express): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind ephemeral test server');
  }
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  };
}

describe('External Sources OAuth (Mixcloud & SoundCloud)', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    delete process.env['MIXCLOUD_CLIENT_ID'];
    delete process.env['MIXCLOUD_CLIENT_SECRET'];
    delete process.env['SOUNDCLOUD_CLIENT_ID'];
    delete process.env['SOUNDCLOUD_CLIENT_SECRET'];
    delete process.env['APP_URL'];
    delete process.env['PORT'];
  });

  afterEach(() => {
    for (const key of [
      'MIXCLOUD_CLIENT_ID',
      'MIXCLOUD_CLIENT_SECRET',
      'SOUNDCLOUD_CLIENT_ID',
      'SOUNDCLOUD_CLIENT_SECRET',
      'APP_URL',
      'PORT',
    ]) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it('builds exact Mixcloud & SoundCloud redirect URIs from APP_URL', () => {
    process.env['APP_URL'] = 'https://ais-dev-example.run.app///';
    expect(getExternalRedirectUri('mixcloud')).toBe(
      'https://ais-dev-example.run.app/api/sources/auth/mixcloud/callback'
    );
    expect(getExternalRedirectUri('soundcloud')).toBe(
      'https://ais-dev-example.run.app/api/sources/auth/soundcloud/callback'
    );

    delete process.env['APP_URL'];
    expect(getExternalRedirectUri('mixcloud')).toBe(
      'http://localhost:3000/api/sources/auth/mixcloud/callback'
    );
  });

  it('creates PKCE S256 challenge and enforces single-use browser-bound OAuth state verification', () => {
    const issued = createExternalOAuthState(
      'soundcloud',
      'https://example.app/api/sources/auth/soundcloud/callback',
      'https://example.app'
    );

    // PKCE S256 check
    const expectedChallenge = crypto
      .createHash('sha256')
      .update(issued.codeVerifier)
      .digest('base64url');
    expect(issued.codeChallenge).toBe(expectedChallenge);

    // Missing / wrong nonce fails
    const badNonce = createExternalOAuthState(
      'mixcloud',
      'https://example.app/api/sources/auth/mixcloud/callback',
      'https://example.app'
    );
    expect(consumeExternalOAuthState('mixcloud', badNonce.state, 'wrong-nonce')).toBeNull();
    // Single-use deletion guarantees replay fails even with the real nonce afterwards
    expect(consumeExternalOAuthState('mixcloud', badNonce.state, badNonce.nonce)).toBeNull();

    // Provider mismatch fails and invalidates state
    const wrongProv = createExternalOAuthState(
      'mixcloud',
      'https://example.app/api/sources/auth/mixcloud/callback',
      'https://example.app'
    );
    expect(consumeExternalOAuthState('soundcloud', wrongProv.state, wrongProv.nonce)).toBeNull();
    expect(consumeExternalOAuthState('mixcloud', wrongProv.state, wrongProv.nonce)).toBeNull();

    // Valid consume succeeds once and rejects replay
    const verified = consumeExternalOAuthState('soundcloud', issued.state, issued.nonce);
    expect(verified).not.toBeNull();
    expect(verified?.provider).toBe('soundcloud');
    expect(verified?.codeVerifier).toBe(issued.codeVerifier);
    expect(consumeExternalOAuthState('soundcloud', issued.state, issued.nonce)).toBeNull();
  });

  it('enforces Origin validation against CSRF on logout mutations', () => {
    process.env['APP_URL'] = 'https://ais-dev-example.run.app';

    const missingOriginReq = { headers: {} } as express.Request;
    expect(isAllowedMutationOrigin(missingOriginReq)).toBe(false);

    const attackerOriginReq = {
      headers: { origin: 'https://evil.example.com' },
    } as express.Request;
    expect(isAllowedMutationOrigin(attackerOriginReq)).toBe(false);

    const proxiedSpoofReq = {
      headers: {
        origin: 'http://localhost:3000',
        'x-forwarded-host': 'ais-dev-example.run.app',
      },
    } as unknown as express.Request;
    expect(isAllowedMutationOrigin(proxiedSpoofReq)).toBe(false);

    const validAppOriginReq = {
      headers: { origin: 'https://ais-dev-example.run.app' },
    } as express.Request;
    expect(isAllowedMutationOrigin(validAppOriginReq)).toBe(true);

    const validDirectLocalReq = {
      headers: { origin: 'http://127.0.0.1:3000', host: '127.0.0.1:3000' },
    } as express.Request;
    expect(isAllowedMutationOrigin(validDirectLocalReq)).toBe(true);
  });

  it('serves config, status, unconfigured 400, authorize URLs, CSRF-guarded logout, and unauthenticated library 401', async () => {
    const app = express();
    app.use('/api/sources/auth', createExternalAuthRouter());
    const srv = await listenEphemeral(app);

    try {
      process.env['APP_URL'] = 'https://verlune-test.example.app';

      // Unconfigured status & config
      const cfgRes = await fetch(`${srv.baseUrl}/api/sources/auth/config`);
      expect(cfgRes.status).toBe(200);
      const cfgJson = (await cfgRes.json()) as {
        mixcloud: { configured: boolean; redirectUri: string };
        soundcloud: { configured: boolean; redirectUri: string };
      };
      expect(cfgJson.mixcloud.configured).toBe(false);
      expect(cfgJson.mixcloud.redirectUri).toBe(
        'https://verlune-test.example.app/api/sources/auth/mixcloud/callback'
      );
      expect(cfgJson.soundcloud.configured).toBe(false);
      expect(cfgJson.soundcloud.redirectUri).toBe(
        'https://verlune-test.example.app/api/sources/auth/soundcloud/callback'
      );

      // Unconfigured URL start -> 400 notConfigured
      const uncfgUrl = await fetch(`${srv.baseUrl}/api/sources/auth/mixcloud/url`);
      expect(uncfgUrl.status).toBe(400);
      const uncfgJson = (await uncfgUrl.json()) as { notConfigured?: boolean; redirectUri?: string };
      expect(uncfgJson.notConfigured).toBe(true);
      expect(uncfgJson.redirectUri).toBe(
        'https://verlune-test.example.app/api/sources/auth/mixcloud/callback'
      );

      // Configure test client IDs & secrets
      process.env['MIXCLOUD_CLIENT_ID'] = 'mc-test-id';
      process.env['MIXCLOUD_CLIENT_SECRET'] = 'mc-test-secret';
      process.env['SOUNDCLOUD_CLIENT_ID'] = 'sc-test-id';
      process.env['SOUNDCLOUD_CLIENT_SECRET'] = 'sc-test-secret';

      // Mixcloud authorize URL + nonce cookie
      const mcRes = await fetch(`${srv.baseUrl}/api/sources/auth/mixcloud/url`);
      expect(mcRes.status).toBe(200);
      const mcCookie = mcRes.headers.get('set-cookie') || '';
      expect(mcCookie).toContain(`${OAUTH_STATE_NONCE_COOKIE}=`);
      const mcJson = (await mcRes.json()) as { url: string; pollToken: string };
      const mcParsed = new URL(mcJson.url);
      expect(mcParsed.origin).toBe('https://www.mixcloud.com');
      expect(mcParsed.pathname).toBe('/oauth/authorize');
      expect(mcParsed.searchParams.get('client_id')).toBe('mc-test-id');
      expect(mcParsed.searchParams.get('redirect_uri')).toBe(
        'https://verlune-test.example.app/api/sources/auth/mixcloud/callback'
      );
      expect(mcParsed.searchParams.get('state')).toBeTruthy();
      expect(mcJson.pollToken).toMatch(/^[a-f0-9]{48}$/);

      // Never expose secrets in config/status
      const statusRes = await fetch(`${srv.baseUrl}/api/sources/auth/status`);
      const statusText = await statusRes.text();
      expect(statusText).not.toContain('mc-test-secret');
      expect(statusText).not.toContain('sc-test-secret');

      // SoundCloud OAuth 2.1 + S256 PKCE authorize URL
      const scRes = await fetch(`${srv.baseUrl}/api/sources/auth/soundcloud/url`);
      expect(scRes.status).toBe(200);
      const scJson = (await scRes.json()) as { url: string };
      const scParsed = new URL(scJson.url);
      expect(scParsed.origin).toBe('https://secure.soundcloud.com');
      expect(scParsed.pathname).toBe('/authorize');
      expect(scParsed.searchParams.get('code_challenge_method')).toBe('S256');
      expect(scParsed.searchParams.get('code_challenge')).toBeTruthy();

      // CSRF protection on logout
      const badLogout = await fetch(`${srv.baseUrl}/api/sources/auth/mixcloud/logout`, {
        method: 'POST',
        headers: { Origin: 'https://evil.example.com' },
      });
      expect(badLogout.status).toBe(403);

      const okLogout = await fetch(`${srv.baseUrl}/api/sources/auth/mixcloud/logout`, {
        method: 'POST',
        headers: { Origin: 'https://verlune-test.example.app' },
      });
      expect(okLogout.status).toBe(200);

      // Library routes require auth session
      const mcLib = await fetch(`${srv.baseUrl}/api/sources/auth/mixcloud/library?section=favorites`);
      expect(mcLib.status).toBe(401);
      const scLib = await fetch(`${srv.baseUrl}/api/sources/auth/soundcloud/library?section=likes`);
      expect(scLib.status).toBe(401);
    } finally {
      await srv.close();
    }
  });
});
