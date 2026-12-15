import crypto from 'node:crypto';
import express from 'express';
import { isPrivateOrBlockedIp } from './networkSafety.ts';

export const DEFAULT_UPNP_BRIDGE_URL = 'wss://upnp.verlune.stream';

const SENSITIVE_QUERY_PARAMS = new Set([
  'token',
  'auth',
  'key',
  'api_key',
  'apikey',
  'secret',
  'access_token',
  'auth_token',
]);

export interface ManagedUpnpSessionEnv {
  UPNP_BRIDGE_URL?: string;
  UPNP_BRIDGE_TOKEN?: string;
}

export type ManagedUpnpSessionResult =
  | {
      managed: false;
      cleanUrl: null;
      socketUrl: null;
    }
  | {
      managed: true;
      cleanUrl: string;
      socketUrl: string;
    };

export interface UpnpSessionRouterOptions {
  verifyPocketBaseToken?: (token: string) => Promise<boolean>;
  env?: ManagedUpnpSessionEnv & {
    NODE_ENV?: string;
    POCKETBASE_URL?: string;
    VITE_POCKETBASE_URL?: string;
  };
}

function normaliseBridgeUrl(rawUrl: string | undefined): URL | null {
  const trimmed = (rawUrl || '').trim();
  const candidate = trimmed || DEFAULT_UPNP_BRIDGE_URL;

  const hasScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(candidate);
  const withScheme = hasScheme ? candidate : `wss://${candidate}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }

  if (parsed.protocol === 'http:') {
    parsed.protocol = 'ws:';
  } else if (parsed.protocol === 'https:') {
    parsed.protocol = 'wss:';
  } else if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    return null;
  }

  // Strip embedded credentials and token-like query parameters
  parsed.username = '';
  parsed.password = '';

  const keysToDelete: string[] = [];
  for (const key of parsed.searchParams.keys()) {
    if (SENSITIVE_QUERY_PARAMS.has(key.toLowerCase())) {
      keysToDelete.push(key);
    }
  }
  for (const key of keysToDelete) {
    parsed.searchParams.delete(key);
  }

  return parsed;
}

/**
 * Pure helper that builds a server-managed UPnP bridge session from environment
 * variables. Never logs secrets.
 */
export function buildManagedUpnpSession(
  env: ManagedUpnpSessionEnv
): ManagedUpnpSessionResult {
  const token = typeof env.UPNP_BRIDGE_TOKEN === 'string' ? env.UPNP_BRIDGE_TOKEN.trim() : '';
  if (!token) {
    return {
      managed: false,
      cleanUrl: null,
      socketUrl: null,
    };
  }

  const cleanParsed = normaliseBridgeUrl(env.UPNP_BRIDGE_URL);
  if (!cleanParsed) {
    return {
      managed: false,
      cleanUrl: null,
      socketUrl: null,
    };
  }

  const cleanUrl = cleanParsed.toString();
  const socketParsed = new URL(cleanUrl);
  socketParsed.searchParams.set('token', token);

  return {
    managed: true,
    cleanUrl,
    socketUrl: socketParsed.toString(),
  };
}

function createDefaultPocketBaseVerifier(pbBaseUrl: string): (token: string) => Promise<boolean> {
  const verifiedTokens = new Map<string, number>();
  const base = pbBaseUrl.trim().replace(/\/+$/, '');

  return async (token: string): Promise<boolean> => {
    if (!token || token.length > 4096) {
      return false;
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const cachedUntil = verifiedTokens.get(tokenHash);
    if (cachedUntil && cachedUntil > Date.now()) {
      return true;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const verifyRes = await fetch(`${base}/api/collections/users/auth-refresh`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      });

      if (!verifyRes.ok) {
        verifiedTokens.delete(tokenHash);
        return false;
      }

      if (verifiedTokens.size >= 256) {
        const oldestKey = verifiedTokens.keys().next().value;
        if (oldestKey) verifiedTokens.delete(oldestKey);
      }
      verifiedTokens.set(tokenHash, Date.now() + 60_000);
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timeout);
    }
  };
}

export function createUpnpSessionRouter(options: UpnpSessionRouterOptions = {}): express.Router {
  const router = express.Router();
  const env = options.env ?? process.env;
  const pbBase =
    env.POCKETBASE_URL || env.VITE_POCKETBASE_URL || 'https://pb.verlune.stream';
  const verifyToken =
    options.verifyPocketBaseToken ?? createDefaultPocketBaseVerifier(pbBase);

  router.get('/session', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');

    const isProd = (env.NODE_ENV ?? process.env.NODE_ENV) === 'production';
    const remoteIp = (req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/i, '');
    const allowDevLan = !isProd && Boolean(remoteIp) && isPrivateOrBlockedIp(remoteIp);

    let authenticated = allowDevLan;
    if (!authenticated) {
      const authHeader =
        typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
      const match = /^Bearer\s+(.+)$/i.exec(authHeader);
      const bearerToken = match?.[1]?.trim() || '';
      if (bearerToken) {
        authenticated = await verifyToken(bearerToken);
      }
    }

    if (!authenticated) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const session = buildManagedUpnpSession({
      UPNP_BRIDGE_URL: env.UPNP_BRIDGE_URL,
      UPNP_BRIDGE_TOKEN: env.UPNP_BRIDGE_TOKEN,
    });

    if (!session.managed) {
      res.status(200).json({ managed: false });
      return;
    }

    res.status(200).json({
      managed: true,
      cleanUrl: session.cleanUrl,
      socketUrl: session.socketUrl,
    });
  });

  return router;
}
