/**
 * User-attached WebSocket bridge credential manager & URL analyzer.
 *
 * Keeps bridge authentication tokens strictly separated from user-editable
 * WebSocket URLs so users never accidentally delete or leak credentials when
 * editing an endpoint address. Tokens are scoped per authenticated user
 * (falling back to the local profile when signed out) and are automatically
 * extracted, attached, or generated whenever a bridge address is entered.
 */

export const DEFAULT_UPNP_BRIDGE_URL = 'ws://localhost:8080/upnp';

const CREDENTIALS_STORAGE_PREFIX = 'verlune_upnp_bridge_creds_v1:';
const BRIDGE_URL_STORAGE_PREFIX = 'verlune_upnp_bridge_url_v1:';

const TOKEN_QUERY_PARAMS = new Set([
  'token',
  'auth',
  'access_token',
  'auth_token',
  'key',
  'api_key',
  'apikey',
  'secret',
]);

const UNSAFE_SCHEME_RE = /^(?:javascript|data|vbscript|file|blob):/i;
const EXPLICIT_SCHEME_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//;

export interface BridgeUrlAnalysis {
  /** Normalized clean endpoint URL without any token query param or userinfo. */
  cleanUrl: string;
  /** Canonical lookup key (scheme + lowercase host + port + normalized path). */
  endpointKey: string;
  /** Origin-level lookup key (scheme + lowercase host + port) for same-host fallback. */
  originKey: string;
  /** Whether the input parsed into a valid ws:// or wss:// WebSocket endpoint. */
  isValid: boolean;
  /** Token extracted from query string or URL userinfo, if any. */
  extractedToken: string | null;
  /** Original query parameter name when extracted from query string (defaults to 'token'). */
  extractedParamName: string;
  /** True when the input uses a blocked/unsafe URL scheme. */
  unsafeScheme: boolean;
}

export interface UserBridgeCredential {
  endpointKey: string;
  originKey: string;
  cleanUrl: string;
  token: string;
  paramName: string;
  source: 'extracted' | 'generated' | 'manual' | 'synced';
  updatedAt: string;
}

export interface ResolvedBridgeConnection {
  cleanUrl: string;
  endpointKey: string;
  originKey: string;
  isValid: boolean;
  token: string | null;
  paramName: string;
  /**
   * Runtime WebSocket handshake URL with the user's attached token applied.
   * Only passed directly to `new WebSocket(...)` — never displayed or logged.
   */
  socketUrl: string;
  resolutionAction: 'extracted' | 'attached' | 'created' | 'none';
  credential: UserBridgeCredential | null;
}

function isLocalOrLanHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower.endsWith('.local') ||
    lower.endsWith('.lan') ||
    lower.endsWith('.home')
  ) {
    return true;
  }
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(lower)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(lower)) return true;
  const match172 = lower.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (match172) {
    const secondOctet = Number(match172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }
  return false;
}

function getUserScope(userId?: string | null): string {
  const trimmed = (userId ?? '').trim();
  if (!trimmed) return 'local';
  return trimmed.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function normalizePathname(pathname: string): string {
  if (!pathname || pathname === '/') return '';
  return pathname.replace(/\/+$/, '');
}

/**
 * Generates a cryptographically strong, URL-safe bridge token.
 */
export function generateBridgeToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `vln_${hex}`;
}

/**
 * Masks a bridge token for safe UI display (never exposes the full credential).
 */
export function maskBridgeToken(token: string | null | undefined): string {
  const clean = (token ?? '').trim();
  if (!clean) return 'Not set';
  if (clean.length <= 8) return '••••••••';
  return `••••••••${clean.slice(-4)}`;
}

/**
 * Quick check to detect whether an input string currently contains an inline
 * token query parameter or URL userinfo credential.
 */
export function urlContainsEmbeddedToken(rawInput: string): boolean {
  const trimmed = rawInput.trim();
  if (!trimmed) return false;
  const analysis = analyzeBridgeUrl(trimmed);
  return Boolean(analysis.extractedToken);
}

/**
 * Analyzes a user-entered WebSocket bridge address:
 * - Blocks unsafe schemes (`javascript:`, `data:`, `file:`, etc.)
 * - Normalizes `http://` -> `ws://` and `https://` -> `wss://`
 * - Infers `ws://` for localhost/LAN addresses and `wss://` for remote domains
 * - Extracts and strips any embedded token query parameters or URL userinfo
 */
export function analyzeBridgeUrl(rawInput: string): BridgeUrlAnalysis {
  const trimmed = (rawInput ?? '').trim();
  if (!trimmed) {
    return {
      cleanUrl: '',
      endpointKey: '',
      originKey: '',
      isValid: false,
      extractedToken: null,
      extractedParamName: 'token',
      unsafeScheme: false,
    };
  }

  if (UNSAFE_SCHEME_RE.test(trimmed)) {
    return {
      cleanUrl: '',
      endpointKey: '',
      originKey: '',
      isValid: false,
      extractedToken: null,
      extractedParamName: 'token',
      unsafeScheme: true,
    };
  }

  let candidate = trimmed;
  const schemeMatch = candidate.match(EXPLICIT_SCHEME_RE);

  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme === 'http') {
      candidate = `ws://${candidate.slice(schemeMatch[0].length)}`;
    } else if (scheme === 'https') {
      candidate = `wss://${candidate.slice(schemeMatch[0].length)}`;
    } else if (scheme !== 'ws' && scheme !== 'wss') {
      return {
        cleanUrl: '',
        endpointKey: '',
        originKey: '',
        isValid: false,
        extractedToken: null,
        extractedParamName: 'token',
        unsafeScheme: true,
      };
    }
  } else {
    // Reject strings containing whitespace or arbitrary non-host schemes like "mailto:"
    if (/\s/.test(candidate) || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
      // Allow bare host:port (e.g. localhost:8080/upnp or 192.168.1.50:8080)
      const looksLikeHostPort = /^[a-zA-Z0-9.-]+:\d+(?:\/.*)?$/.test(candidate);
      if (!looksLikeHostPort) {
        return {
          cleanUrl: trimmed,
          endpointKey: '',
          originKey: '',
          isValid: false,
          extractedToken: null,
          extractedParamName: 'token',
          unsafeScheme: false,
        };
      }
    }
    const hostSegment = candidate.split(/[/?#]/)[0]?.split('@').pop()?.split(':')[0] ?? '';
    if (!hostSegment || (!hostSegment.includes('.') && hostSegment.toLowerCase() !== 'localhost')) {
      return {
        cleanUrl: trimmed,
        endpointKey: '',
        originKey: '',
        isValid: false,
        extractedToken: null,
        extractedParamName: 'token',
        unsafeScheme: false,
      };
    }
    const inferredProtocol = isLocalOrLanHost(hostSegment) ? 'ws' : 'wss';
    candidate = `${inferredProtocol}://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      cleanUrl: trimmed,
      endpointKey: '',
      originKey: '',
      isValid: false,
      extractedToken: null,
      extractedParamName: 'token',
      unsafeScheme: false,
    };
  }

  if ((parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') || !parsed.hostname) {
    return {
      cleanUrl: trimmed,
      endpointKey: '',
      originKey: '',
      isValid: false,
      extractedToken: null,
      extractedParamName: 'token',
      unsafeScheme: false,
    };
  }

  let extractedToken: string | null = null;
  let extractedParamName = 'token';

  const keysToDelete: string[] = [];
  parsed.searchParams.forEach((value, key) => {
    if (TOKEN_QUERY_PARAMS.has(key.toLowerCase())) {
      const cleanVal = value.trim();
      if (!extractedToken && cleanVal) {
        extractedToken = cleanVal;
        extractedParamName = key;
      }
      keysToDelete.push(key);
    }
  });
  for (const key of keysToDelete) {
    parsed.searchParams.delete(key);
  }

  if (parsed.password || parsed.username) {
    if (!extractedToken) {
      try {
        const rawCred = parsed.password || parsed.username;
        const decoded = decodeURIComponent(rawCred).trim();
        if (decoded) {
          extractedToken = decoded;
          extractedParamName = 'token';
        }
      } catch {
        const rawCred = (parsed.password || parsed.username).trim();
        if (rawCred) {
          extractedToken = rawCred;
          extractedParamName = 'token';
        }
      }
    }
    parsed.username = '';
    parsed.password = '';
  }

  parsed.hash = '';

  const normalizedPath = normalizePathname(parsed.pathname);
  const originKey = `${parsed.protocol}//${parsed.host.toLowerCase()}`;
  const endpointKey = `${originKey}${normalizedPath}`;
  const remainingQuery = parsed.searchParams.toString();
  const cleanUrl = remainingQuery ? `${endpointKey}?${remainingQuery}` : endpointKey;

  return {
    cleanUrl,
    endpointKey,
    originKey,
    isValid: true,
    extractedToken,
    extractedParamName,
    unsafeScheme: false,
  };
}

/**
 * Strips any embedded token or userinfo from a WebSocket URL for safe UI display.
 */
export function stripBridgeTokenFromUrl(rawInput: string): string {
  const analysis = analyzeBridgeUrl(rawInput);
  if (analysis.isValid) return analysis.cleanUrl;
  // Best-effort regex fallback for partially typed strings
  return (rawInput ?? '')
    .replace(
      /([?&](?:token|auth|access_token|auth_token|key|api_key|apikey|secret)=)[^&#\s]*/gi,
      ''
    )
    .replace(/[?&]+$/, '')
    .replace(/\?&/, '?');
}

/**
 * Builds the ephemeral runtime WebSocket URL with the user's attached token.
 * Must only be passed directly to `new WebSocket(...)` — never displayed in UI.
 */
export function buildAuthenticatedSocketUrl(
  cleanUrl: string,
  token: string | null | undefined,
  paramName = 'token'
): string {
  const analysis = analyzeBridgeUrl(cleanUrl);
  if (!analysis.isValid) return cleanUrl;
  const trimmedToken = (token ?? '').trim();
  if (!trimmedToken) return analysis.cleanUrl;

  try {
    const parsed = new URL(analysis.cleanUrl);
    const safeParam = /^[a-zA-Z0-9_-]{1,32}$/.test(paramName) ? paramName : 'token';
    parsed.searchParams.set(safeParam, trimmedToken);
    return parsed.toString();
  } catch {
    return analysis.cleanUrl;
  }
}

function readCredentialMap(userId?: string | null): Record<string, UserBridgeCredential> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${CREDENTIALS_STORAGE_PREFIX}${getUserScope(userId)}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, UserBridgeCredential> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const item = val as Partial<UserBridgeCredential>;
      if (
        typeof item.endpointKey === 'string' &&
        typeof item.token === 'string' &&
        item.token.trim()
      ) {
        result[key] = {
          endpointKey: item.endpointKey,
          originKey: typeof item.originKey === 'string' ? item.originKey : item.endpointKey,
          cleanUrl: typeof item.cleanUrl === 'string' ? item.cleanUrl : item.endpointKey,
          token: item.token.trim(),
          paramName:
            typeof item.paramName === 'string' && item.paramName.trim()
              ? item.paramName.trim()
              : 'token',
          source:
            item.source === 'extracted' ||
            item.source === 'generated' ||
            item.source === 'manual' ||
            item.source === 'synced'
              ? item.source
              : 'extracted',
          updatedAt:
            typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeCredentialMap(
  userId: string | null | undefined,
  map: Record<string, UserBridgeCredential>
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${CREDENTIALS_STORAGE_PREFIX}${getUserScope(userId)}`,
      JSON.stringify(map)
    );
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function loadStoredBridgeUrl(userId?: string | null): string {
  if (typeof window === 'undefined') return DEFAULT_UPNP_BRIDGE_URL;
  try {
    const scoped = window.localStorage.getItem(`${BRIDGE_URL_STORAGE_PREFIX}${getUserScope(userId)}`);
    const fallback =
      userId && !scoped
        ? window.localStorage.getItem(`${BRIDGE_URL_STORAGE_PREFIX}local`)
        : null;
    const raw = scoped || fallback;
    if (!raw || !raw.trim()) return DEFAULT_UPNP_BRIDGE_URL;

    // Migrate any legacy URL that still had an embedded token
    const analysis = analyzeBridgeUrl(raw);
    if (!analysis.isValid) return DEFAULT_UPNP_BRIDGE_URL;
    if (analysis.extractedToken) {
      saveUserBridgeCredential(userId, {
        endpointKey: analysis.endpointKey,
        originKey: analysis.originKey,
        cleanUrl: analysis.cleanUrl,
        token: analysis.extractedToken,
        paramName: analysis.extractedParamName,
        source: 'extracted',
        updatedAt: new Date().toISOString(),
      });
      saveStoredBridgeUrl(userId, analysis.cleanUrl);
    }
    return analysis.cleanUrl;
  } catch {
    return DEFAULT_UPNP_BRIDGE_URL;
  }
}

export function saveStoredBridgeUrl(userId: string | null | undefined, rawOrCleanUrl: string): void {
  if (typeof window === 'undefined') return;
  const clean = stripBridgeTokenFromUrl(rawOrCleanUrl).trim();
  if (!clean) return;
  try {
    window.localStorage.setItem(`${BRIDGE_URL_STORAGE_PREFIX}${getUserScope(userId)}`, clean);
  } catch {
    // Ignore storage errors
  }
}

function saveUserBridgeCredential(
  userId: string | null | undefined,
  credential: UserBridgeCredential
): void {
  const map = readCredentialMap(userId);
  map[credential.endpointKey] = credential;
  writeCredentialMap(userId, map);
}

/**
 * Looks up a stored bridge credential for the given user and endpoint URL.
 * Matches exact endpoint first, then falls back to same-origin (scheme + host + port)
 * so editing a path still preserves the user's credential for that bridge host.
 */
export function getUserBridgeCredential(
  userId: string | null | undefined,
  rawOrCleanUrl: string
): UserBridgeCredential | null {
  const analysis = analyzeBridgeUrl(rawOrCleanUrl);
  if (!analysis.isValid) return null;

  const map = readCredentialMap(userId);
  if (map[analysis.endpointKey]) {
    return map[analysis.endpointKey];
  }

  // Fallback: same origin (scheme + host + port)
  const originMatch = Object.values(map)
    .filter((entry) => entry.originKey === analysis.originKey)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];

  if (originMatch) {
    return originMatch;
  }

  // If signed in and no user-scoped credential exists yet, check whether the user
  // already configured this exact endpoint in the pre-sign-in local profile and adopt it.
  if (userId && userId.trim()) {
    const localMap = readCredentialMap(null);
    const localExact = localMap[analysis.endpointKey];
    const localOrigin =
      localExact ??
      Object.values(localMap)
        .filter((entry) => entry.originKey === analysis.originKey)
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
    if (localOrigin) {
      const migrated: UserBridgeCredential = {
        ...localOrigin,
        endpointKey: analysis.endpointKey,
        cleanUrl: analysis.cleanUrl,
        updatedAt: new Date().toISOString(),
      };
      saveUserBridgeCredential(userId, migrated);
      return migrated;
    }
  }

  return null;
}

/**
 * Core resolver:
 * 1. Analyzes the entered bridge address and strips any inline token/userinfo.
 * 2. If the URL contained a token, saves and attaches it to the active user.
 * 3. If no token was in the URL, looks up the user's saved token for that address/host
 *    and automatically attaches it (preventing accidental breakage when deleting query params).
 * 4. If no token exists yet for that user + address and `autoCreate` is enabled (default true),
 *    automatically generates a cryptographic token and attaches it to the user.
 */
export function resolveAndAttachBridgeConnection(
  userId: string | null | undefined,
  rawInput: string,
  options: { autoCreate?: boolean } = {}
): ResolvedBridgeConnection {
  const { autoCreate = true } = options;
  const analysis = analyzeBridgeUrl(rawInput);

  if (!analysis.isValid) {
    return {
      cleanUrl: analysis.unsafeScheme ? '' : (rawInput ?? '').trim(),
      endpointKey: '',
      originKey: '',
      isValid: false,
      token: null,
      paramName: 'token',
      socketUrl: '',
      resolutionAction: 'none',
      credential: null,
    };
  }

  if (analysis.extractedToken) {
    const cred: UserBridgeCredential = {
      endpointKey: analysis.endpointKey,
      originKey: analysis.originKey,
      cleanUrl: analysis.cleanUrl,
      token: analysis.extractedToken,
      paramName: analysis.extractedParamName,
      source: 'extracted',
      updatedAt: new Date().toISOString(),
    };
    saveUserBridgeCredential(userId, cred);
    saveStoredBridgeUrl(userId, analysis.cleanUrl);
    return {
      cleanUrl: analysis.cleanUrl,
      endpointKey: analysis.endpointKey,
      originKey: analysis.originKey,
      isValid: true,
      token: cred.token,
      paramName: cred.paramName,
      socketUrl: buildAuthenticatedSocketUrl(analysis.cleanUrl, cred.token, cred.paramName),
      resolutionAction: 'extracted',
      credential: cred,
    };
  }

  const existing = getUserBridgeCredential(userId, analysis.cleanUrl);
  if (existing) {
    saveStoredBridgeUrl(userId, analysis.cleanUrl);
    return {
      cleanUrl: analysis.cleanUrl,
      endpointKey: analysis.endpointKey,
      originKey: analysis.originKey,
      isValid: true,
      token: existing.token,
      paramName: existing.paramName,
      socketUrl: buildAuthenticatedSocketUrl(
        analysis.cleanUrl,
        existing.token,
        existing.paramName
      ),
      resolutionAction: 'attached',
      credential: existing,
    };
  }

  if (autoCreate) {
    const created: UserBridgeCredential = {
      endpointKey: analysis.endpointKey,
      originKey: analysis.originKey,
      cleanUrl: analysis.cleanUrl,
      token: generateBridgeToken(),
      paramName: 'token',
      source: 'generated',
      updatedAt: new Date().toISOString(),
    };
    saveUserBridgeCredential(userId, created);
    saveStoredBridgeUrl(userId, analysis.cleanUrl);
    return {
      cleanUrl: analysis.cleanUrl,
      endpointKey: analysis.endpointKey,
      originKey: analysis.originKey,
      isValid: true,
      token: created.token,
      paramName: created.paramName,
      socketUrl: buildAuthenticatedSocketUrl(analysis.cleanUrl, created.token, created.paramName),
      resolutionAction: 'created',
      credential: created,
    };
  }

  saveStoredBridgeUrl(userId, analysis.cleanUrl);
  return {
    cleanUrl: analysis.cleanUrl,
    endpointKey: analysis.endpointKey,
    originKey: analysis.originKey,
    isValid: true,
    token: null,
    paramName: 'token',
    socketUrl: analysis.cleanUrl,
    resolutionAction: 'none',
    credential: null,
  };
}

export function setManualBridgeToken(
  userId: string | null | undefined,
  rawOrCleanUrl: string,
  token: string,
  paramName = 'token'
): UserBridgeCredential | null {
  const analysis = analyzeBridgeUrl(rawOrCleanUrl);
  const trimmedToken = token.trim();
  if (!analysis.isValid || !trimmedToken) return null;

  const existing = getUserBridgeCredential(userId, analysis.cleanUrl);
  const next: UserBridgeCredential = {
    endpointKey: analysis.endpointKey,
    originKey: analysis.originKey,
    cleanUrl: analysis.cleanUrl,
    token: trimmedToken,
    paramName: paramName.trim() || existing?.paramName || 'token',
    source: 'manual',
    updatedAt: new Date().toISOString(),
  };
  saveUserBridgeCredential(userId, next);
  return next;
}

export function rotateUserBridgeToken(
  userId: string | null | undefined,
  rawOrCleanUrl: string
): UserBridgeCredential | null {
  const analysis = analyzeBridgeUrl(rawOrCleanUrl);
  if (!analysis.isValid) return null;

  const existing = getUserBridgeCredential(userId, analysis.cleanUrl);
  const next: UserBridgeCredential = {
    endpointKey: analysis.endpointKey,
    originKey: analysis.originKey,
    cleanUrl: analysis.cleanUrl,
    token: generateBridgeToken(),
    paramName: existing?.paramName || 'token',
    source: 'generated',
    updatedAt: new Date().toISOString(),
  };
  saveUserBridgeCredential(userId, next);
  return next;
}

export function listUserBridgeCredentials(
  userId?: string | null
): UserBridgeCredential[] {
  return Object.values(readCredentialMap(userId));
}

export function mergeSyncedUserBridgeCredentials(
  userId: string | null | undefined,
  remoteCredentials: UserBridgeCredential[]
): void {
  if (!remoteCredentials.length) return;
  const current = readCredentialMap(userId);
  let changed = false;

  for (const remote of remoteCredentials) {
    if (!remote.endpointKey || !remote.token?.trim()) continue;
    const local = current[remote.endpointKey];
    const remoteTs = Date.parse(remote.updatedAt) || 0;
    const localTs = local ? Date.parse(local.updatedAt) || 0 : -1;
    if (!local || remoteTs >= localTs) {
      current[remote.endpointKey] = {
        ...remote,
        token: remote.token.trim(),
        source: remote.source || 'synced',
      };
      changed = true;
    }
  }

  if (changed) {
    writeCredentialMap(userId, current);
  }
}
