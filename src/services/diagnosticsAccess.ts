export const DIAGNOSTICS_OWNER_EMAIL = String(
  import.meta.env.VITE_DIAGNOSTICS_OWNER_EMAIL || ''
)
  .trim()
  .toLowerCase();

const DEFAULT_POCKETBASE_URL =
  import.meta.env.VITE_POCKETBASE_URL || 'https://pb.rolanbacalla.online';

interface ActiveDiagnosticsSession {
  token: string;
  email: string;
}

let inMemorySession: ActiveDiagnosticsSession | null = null;

export function isDiagnosticsOwnerEmail(email?: string | null): boolean {
  if (!DIAGNOSTICS_OWNER_EMAIL || typeof email !== 'string') return false;
  return email.trim().toLowerCase() === DIAGNOSTICS_OWNER_EMAIL;
}

export function setActiveDiagnosticsSession(
  session: ActiveDiagnosticsSession | null
): void {
  if (session && session.token && isDiagnosticsOwnerEmail(session.email)) {
    inMemorySession = {
      token: session.token,
      email: session.email.trim().toLowerCase(),
    };
  } else {
    inMemorySession = null;
  }
}

function isJwtUnexpired(token: string): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    if (typeof payload.exp !== 'number') return false;
    return payload.exp * 1000 > Date.now() + 5_000;
  } catch {
    return false;
  }
}

function readStoredPocketBaseOwnerSession(): ActiveDiagnosticsSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem('pocketbase_auth');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      token?: unknown;
      record?: { email?: unknown } | null;
      model?: { email?: unknown } | null;
    };
    const token = typeof parsed.token === 'string' ? parsed.token.trim() : '';
    const record = parsed.record ?? parsed.model;
    const email = typeof record?.email === 'string' ? record.email.trim() : '';
    if (!token || !isDiagnosticsOwnerEmail(email) || !isJwtUnexpired(token)) {
      return null;
    }
    return { token, email: email.toLowerCase() };
  } catch {
    return null;
  }
}

export function getDiagnosticsBearerToken(): string | null {
  if (inMemorySession && isJwtUnexpired(inMemorySession.token)) {
    return inMemorySession.token;
  }
  const stored = readStoredPocketBaseOwnerSession();
  if (stored) {
    inMemorySession = stored;
    return stored.token;
  }
  inMemorySession = null;
  return null;
}

export function hasLocalDiagnosticsOwnerSession(): boolean {
  return getDiagnosticsBearerToken() !== null;
}

export function buildDiagnosticsAuthHeaders(): Record<string, string> {
  const token = getDiagnosticsBearerToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function verifyDiagnosticsOwnerSession(
  pocketbaseUrl?: string
): Promise<boolean> {
  const token = getDiagnosticsBearerToken();
  if (!token) return false;

  const base = (pocketbaseUrl || DEFAULT_POCKETBASE_URL).trim().replace(/\/+$/, '');
  if (!base) return false;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${base}/api/collections/users/auth-refresh`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      inMemorySession = null;
      return false;
    }
    const data = (await res.json()) as {
      token?: unknown;
      record?: { email?: unknown } | null;
    };
    const verifiedEmail =
      typeof data.record?.email === 'string' ? data.record.email : '';
    if (!isDiagnosticsOwnerEmail(verifiedEmail)) {
      inMemorySession = null;
      return false;
    }
    const nextToken =
      typeof data.token === 'string' && data.token.trim() ? data.token.trim() : token;
    setActiveDiagnosticsSession({ token: nextToken, email: verifiedEmail });
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeout);
  }
}
