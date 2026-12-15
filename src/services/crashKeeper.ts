export type CrashSeverity = 'fatal' | 'error' | 'warn' | 'info';

export type CrashKind =
  | 'runtime_error'
  | 'unhandled_rejection'
  | 'react_boundary'
  | 'chunk_load_error';

export interface CrashLoopState {
  count: number;
  isCrashLoop: boolean;
  windowMs: number;
  threshold: number;
  timestamps: number[];
}

export interface CrashReportInput {
  kind: CrashKind;
  source: string;
  message: string;
  severity?: CrashSeverity;
  stack?: string;
  componentStack?: string;
  route?: string;
  context?: Record<string, unknown>;
}

export interface SanitisedCrashPayload {
  severity: CrashSeverity;
  source: string;
  message: string;
  route?: string;
  stack?: string;
  componentStack?: string;
  context: Record<string, unknown>;
}

export const CRASH_LOOP_STORAGE_KEY = 'verlune_crash_keeper_loop_v1';
export const CRASH_LOOP_WINDOW_MS = 60_000;
export const CRASH_LOOP_THRESHOLD = 3;
const DIAGNOSTICS_REPORT_ENDPOINT = '/api/diagnostics/report';
const RELEASE_MANIFEST_ENDPOINT = '/release-manifest.json';

let cachedReleaseId = '';
let installedDisposer: (() => void) | null = null;

export function sanitiseTelemetryString(input: string, maxLen = 600): string {
  if (!input) return '';
  let clean = String(input)
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
    .replace(
      /([?&](?:access_token|refresh_token|token|code|state|client_secret|secret|password|auth|api_key|apikey)=)[^&\s#]+/gi,
      '$1[redacted]'
    )
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]');

  if (maxLen > 0 && clean.length > maxLen) {
    clean = `${clean.slice(0, maxLen)}… [truncated]`;
  }
  return clean;
}

function getDefaultSessionStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function getMetaReleaseId(): string {
  if (typeof document === 'undefined') return '';
  try {
    const meta = document.querySelector('meta[name="verlune-release"]');
    const content = meta?.getAttribute('content');
    return content ? content.trim() : '';
  } catch {
    return '';
  }
}

export function getCurrentReleaseId(): string {
  return cachedReleaseId || getMetaReleaseId() || 'unknown';
}

export function setCurrentReleaseId(releaseId: string): void {
  cachedReleaseId = releaseId.trim();
}

export async function fetchReleaseManifestId(
  fetchImpl: typeof fetch | undefined = typeof fetch !== 'undefined' ? fetch : undefined
): Promise<string | null> {
  if (!fetchImpl) return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof setTimeout !== 'undefined'
      ? setTimeout(() => controller.abort(), 3000)
      : null;

  try {
    const res = await fetchImpl(RELEASE_MANIFEST_ENDPOINT, {
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) return null;
    const data = (await res.json()) as { releaseId?: unknown } | null;
    if (data && typeof data.releaseId === 'string' && data.releaseId.trim()) {
      const id = data.releaseId.trim();
      cachedReleaseId = id;
      return id;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export function readCrashLoopState(
  storage: Storage | null = getDefaultSessionStorage(),
  now = Date.now()
): CrashLoopState {
  let timestamps: number[] = [];
  if (storage) {
    try {
      const raw = storage.getItem(CRASH_LOOP_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          timestamps = parsed.filter(
            (ts): ts is number =>
              typeof ts === 'number' && Number.isFinite(ts) && now - ts <= CRASH_LOOP_WINDOW_MS
          );
        }
      }
    } catch {
      timestamps = [];
    }
  }

  return {
    count: timestamps.length,
    isCrashLoop: timestamps.length >= CRASH_LOOP_THRESHOLD,
    windowMs: CRASH_LOOP_WINDOW_MS,
    threshold: CRASH_LOOP_THRESHOLD,
    timestamps,
  };
}

export function recordCrashTimestamp(
  storage: Storage | null = getDefaultSessionStorage(),
  now = Date.now()
): CrashLoopState {
  const current = readCrashLoopState(storage, now);
  const nextTimestamps = [...current.timestamps, now].slice(-20);
  if (storage) {
    try {
      storage.setItem(CRASH_LOOP_STORAGE_KEY, JSON.stringify(nextTimestamps));
    } catch {
      // Ignore sessionStorage quota/private mode errors
    }
  }
  return {
    count: nextTimestamps.length,
    isCrashLoop: nextTimestamps.length >= CRASH_LOOP_THRESHOLD,
    windowMs: CRASH_LOOP_WINDOW_MS,
    threshold: CRASH_LOOP_THRESHOLD,
    timestamps: nextTimestamps,
  };
}

export function resetCrashLoopState(
  storage: Storage | null = getDefaultSessionStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(CRASH_LOOP_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

export function buildSanitisedCrashPayload(
  input: CrashReportInput,
  loopState: CrashLoopState,
  releaseId: string
): SanitisedCrashPayload {
  const rawRoute =
    input.route ??
    (typeof window !== 'undefined' && window.location ? window.location.pathname : undefined);

  const extraContext: Record<string, unknown> = {};
  if (input.context) {
    for (const [k, v] of Object.entries(input.context)) {
      if (/(?:token|secret|password|authorization|cookie|credential|api[-_]?key)/i.test(k)) {
        extraContext[k] = '[redacted]';
      } else if (typeof v === 'string') {
        extraContext[k] = sanitiseTelemetryString(v, 240);
      } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
        extraContext[k] = v;
      }
    }
  }

  return {
    severity: input.severity ?? (input.kind === 'react_boundary' ? 'fatal' : 'error'),
    source: sanitiseTelemetryString(input.source || 'crashKeeper', 60),
    message: sanitiseTelemetryString(input.message || 'Unhandled client error', 500),
    route: rawRoute ? sanitiseTelemetryString(rawRoute, 200) : undefined,
    stack: input.stack ? sanitiseTelemetryString(input.stack, 1600) : undefined,
    componentStack: input.componentStack
      ? sanitiseTelemetryString(input.componentStack, 1200)
      : undefined,
    context: {
      ...extraContext,
      releaseId: releaseId || 'unknown',
      kind: input.kind,
      crashLoopCount: loopState.count,
      isCrashLoop: loopState.isCrashLoop,
    },
  };
}

export function shipCrashTelemetry(
  payload: SanitisedCrashPayload,
  options?: {
    sendBeacon?: (url: string, data?: BodyInit | null) => boolean;
    fetchImpl?: typeof fetch;
  }
): void {
  const body = JSON.stringify(payload);
  const sendBeaconFn =
    options?.sendBeacon ??
    (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
      ? navigator.sendBeacon.bind(navigator)
      : undefined);

  if (sendBeaconFn) {
    try {
      const sent = sendBeaconFn(
        DIAGNOSTICS_REPORT_ENDPOINT,
        typeof Blob !== 'undefined'
          ? new Blob([body], { type: 'text/plain;charset=UTF-8' })
          : body
      );
      if (sent) return;
    } catch {
      // Fall through to fetch
    }
  }

  const fetchFn =
    options?.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return;

  try {
    void fetchFn(DIAGNOSTICS_REPORT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Ignore telemetry network errors
  }
}

export function recordCrashEvent(
  input: CrashReportInput,
  options?: {
    storage?: Storage | null;
    now?: number;
    releaseId?: string;
    sendBeacon?: (url: string, data?: BodyInit | null) => boolean;
    fetchImpl?: typeof fetch;
  }
): CrashLoopState {
  const loopState = recordCrashTimestamp(options?.storage, options?.now);
  const releaseId = options?.releaseId ?? getCurrentReleaseId();
  const payload = buildSanitisedCrashPayload(input, loopState, releaseId);
  shipCrashTelemetry(payload, {
    sendBeacon: options?.sendBeacon,
    fetchImpl: options?.fetchImpl,
  });
  return loopState;
}

export function initCrashKeeper(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  if (installedDisposer) return installedDisposer;

  void fetchReleaseManifestId();

  const onError = (event: ErrorEvent) => {
    const message = event.message || event.error?.message || 'Unhandled runtime error';
    if (message.toLowerCase().includes('[vite]')) return;
    const stack =
      event.error instanceof Error && event.error.stack
        ? event.error.stack
        : event.filename
          ? `${event.filename}:${event.lineno}:${event.colno}`
          : undefined;

    recordCrashEvent({
      kind: 'runtime_error',
      source: 'window.onerror',
      message,
      stack,
      severity: 'error',
    });
  };

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    const message =
      reason instanceof Error
        ? `${reason.name}: ${reason.message}`
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    if (message.toLowerCase().includes('[vite]')) return;
    const stack = reason instanceof Error ? reason.stack : undefined;

    recordCrashEvent({
      kind: 'unhandled_rejection',
      source: 'window.unhandledrejection',
      message,
      stack,
      severity: 'error',
    });
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);

  const dispose = () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
    if (installedDisposer === dispose) {
      installedDisposer = null;
    }
  };

  installedDisposer = dispose;
  return dispose;
}

export async function resetCacheAndReload(): Promise<void> {
  if (typeof window === 'undefined') return;
  resetCrashLoopState();

  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (
        key &&
        (key.startsWith('lyssnup_') ||
          key === 'verlune:chunk_reload_at' ||
          key === 'verlune_boot_guard_v1')
      ) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore localStorage errors
  }

  try {
    window.sessionStorage.removeItem('verlune:chunk_reload_at');
    window.sessionStorage.removeItem('verlune_boot_guard_v1');
    window.sessionStorage.removeItem('verlune_boot_reload_cap_v1');
  } catch {
    // Ignore sessionStorage errors
  }

  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 1000);
        try {
          const ch = new MessageChannel();
          ch.port1.onmessage = () => {
            window.clearTimeout(timer);
            resolve();
          };
          navigator.serviceWorker.controller?.postMessage(
            { type: 'VERLUNE_PURGE_CACHES' },
            [ch.port2]
          );
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      });
    }
  } catch {
    // Ignore service worker messaging errors
  }

  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith('verlune-'))
          .map((k) => window.caches.delete(k))
      );
    }
  } catch {
    // Ignore Cache Storage API errors
  }

  window.location.reload();
}
