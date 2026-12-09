import { useSyncExternalStore } from 'react';
import {
  buildDiagnosticsAuthHeaders,
  hasLocalDiagnosticsOwnerSession,
} from './diagnosticsAccess';

export type DebugSeverity = 'fatal' | 'error' | 'warn' | 'info';

export type DebugCategory =
  | 'crash'
  | 'playback'
  | 'network'
  | 'integration'
  | 'storage'
  | 'console'
  | 'implementation';

export interface DebugLogEntry {
  id: string;
  timestamp: string;
  lastSeenAt: string;
  count: number;
  severity: DebugSeverity;
  category: DebugCategory;
  source: string;
  message: string;
  stack?: string;
  componentStack?: string;
  context?: Record<string, unknown>;
  route?: string;
  activeTrackSummary?: string;
}

export interface ServerDiagnosticEntry {
  id: string;
  timestamp: string;
  lastSeenAt: string;
  count: number;
  severity: 'fatal' | 'error' | 'warn' | 'info';
  source: string;
  message: string;
  statusCode?: number;
  path?: string;
  stack?: string;
  componentStack?: string;
  activeTrackSummary?: string;
  context?: Record<string, unknown>;
}

export interface ServerDiagnosticsResponse {
  uptimeSeconds: number;
  nodeVersion: string;
  environment: string;
  entryCount: number;
  entries: ServerDiagnosticEntry[];
}

export interface DebugRuntimeSnapshot {
  capturedAt: string;
  appName: string;
  appVersion: string;
  urlPath: string;
  theme: string;
  online: boolean;
  userAgent: string;
  language: string;
  viewport: string;
  audioContextSupported: boolean;
  mediaDevicesSupported: boolean;
  serviceWorkerControlled: boolean;
  activeTrackSummary: string;
  activeOutputSummary: string;
  pocketbaseOnline: boolean;
  spotifyConnected: boolean;
  castConnected: boolean;
  upnpStatus: string;
  storedLogCount: number;
}

export interface SelfCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  durationMs: number;
}

const STORAGE_KEY = 'verlune_debug_logs_v1';
const ENABLED_KEY = 'verlune_debug_enabled_v1';
const MAX_ENTRIES = 300;
const DEDUPE_WINDOW_MS = 30_000;

const SENSITIVE_PARAM_RE =
  /^(?:access_token|refresh_token|token|code|state|client_secret|secret|password|passwd|auth|key|api_key|apikey|session)$/i;

const SENSITIVE_KEY_RE =
  /(?:token|secret|password|passwd|authorization|cookie|credential|api[-_]?key|private[-_]?key|session[-_]?id)/i;

function redactSecrets(input: string, maxLength = 1200): string {
  if (!input) return '';
  let out = input
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
    .replace(
      /([?&](?:access_token|refresh_token|token|code|state|client_secret|secret|password|auth|api_key|apikey)=)[^&\s#]+/gi,
      '$1[redacted]'
    )
    .replace(
      /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
      '[redacted-email]'
    )
    .replace(
      /("?(?:access_token|refresh_token|client_secret|password|authorization|token)"?\s*:\s*")[^"]+(")/gi,
      '$1[redacted]$2'
    );

  if (out.length > maxLength) {
    out = `${out.slice(0, maxLength)}… [truncated]`;
  }
  return out;
}

export function sanitizeUrlForLog(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('blob:')) return 'blob:[local-object-url]';
  if (trimmed.startsWith('data:')) return `data:[${trimmed.slice(5, 35)}...]`;

  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'https://localhost';
    const parsed = new URL(trimmed, base);
    parsed.username = '';
    parsed.password = '';
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_PARAM_RE.test(key)) {
        parsed.searchParams.set(key, '[redacted]');
      }
    }
    const isSameOrigin = typeof window !== 'undefined' && parsed.origin === window.location.origin;
    const formatted = isSameOrigin
      ? `${parsed.pathname}${parsed.search}`
      : `${parsed.origin}${parsed.pathname}${parsed.search}`;
    return redactSecrets(formatted, 320);
  } catch {
    return redactSecrets(trimmed, 320);
  }
}

function sanitizeUnknown(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactSecrets(value, 500);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSecrets(value.message, 400),
      stack: value.stack ? redactSecrets(value.stack, 1400) : undefined,
    };
  }
  if (depth >= 3) return '[max-depth]';

  if (Array.isArray(value)) {
    return value.slice(0, 12).map((item) => sanitizeUnknown(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 20);
    for (const [k, v] of entries) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[redacted]';
      } else {
        out[k] = sanitizeUnknown(v, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

function formatErrorDetail(err: unknown): { message: string; stack?: string } {
  if (err instanceof Error) {
    return {
      message: redactSecrets(`${err.name}: ${err.message}`, 600),
      stack: err.stack ? redactSecrets(err.stack, 2400) : undefined,
    };
  }
  if (typeof err === 'string') {
    return { message: redactSecrets(err, 600) };
  }
  if (err && typeof err === 'object') {
    const obj = err as { message?: unknown; error?: unknown; status?: unknown };
    if (typeof obj.message === 'string') {
      return { message: redactSecrets(obj.message, 600) };
    }
    try {
      return { message: redactSecrets(JSON.stringify(sanitizeUnknown(obj)), 600) };
    } catch {
      return { message: 'Unknown error object' };
    }
  }
  return { message: redactSecrets(String(err), 600) };
}

function shouldIgnoreNoise(message: string): boolean {
  const lower = message.toLowerCase();
  if (
    lower.includes('[vite]') ||
    lower.includes('hmr') ||
    lower.includes('websocket connection to') && lower.includes('failed') && lower.includes(':3000')
  ) {
    return true;
  }
  if (lower.includes('resizeobserver loop limit exceeded') || lower.includes('resizeobserver loop completed')) {
    return true;
  }
  return false;
}

class DebugLoggerService {
  private entries: DebugLogEntry[] = [];
  private listeners = new Set<() => void>();
  private enabled = true;
  private globalsInstalled = false;
  private isInternalLogging = false;
  private activeContextProvider: (() => Partial<DebugRuntimeSnapshot>) | null = null;
  private nativeConsoleError: ((...args: unknown[]) => void) | null = null;
  private nativeConsoleWarn: ((...args: unknown[]) => void) | null = null;
  private nativeFetch: typeof window.fetch | null = null;

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      const enabledRaw = window.localStorage.getItem(ENABLED_KEY);
      if (enabledRaw === 'false') {
        this.enabled = false;
      }
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          this.entries = parsed.slice(0, MAX_ENTRIES);
        }
      }
    } catch {
      this.entries = [];
    }
  }

  private saveToStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.entries));
    } catch {
      // Handle QuotaExceededError gracefully by trimming oldest entries
      try {
        this.entries = this.entries.slice(0, Math.max(40, Math.floor(this.entries.length / 2)));
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.entries));
      } catch {
        // Ignore if storage is completely unavailable
      }
    }
  }

  private emit(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Never allow listener errors to break logging
      }
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): DebugLogEntry[] => {
    return this.entries;
  };

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(next: boolean): void {
    this.enabled = next;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(ENABLED_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
    }
    this.emit();
  }

  setContextProvider(provider: (() => Partial<DebugRuntimeSnapshot>) | null): void {
    this.activeContextProvider = provider;
  }

  getRuntimeSnapshot(): DebugRuntimeSnapshot {
    const provided = this.activeContextProvider?.() ?? {};
    const hasWindow = typeof window !== 'undefined';
    const hasNavigator = typeof navigator !== 'undefined';
    return {
      capturedAt: new Date().toISOString(),
      appName: 'Verlune (Dev)',
      appVersion: '1.0.0',
      urlPath: hasWindow ? sanitizeUrlForLog(window.location.pathname + window.location.search) : '/',
      theme:
        (hasWindow && document.documentElement.getAttribute('data-theme')) ||
        provided.theme ||
        'default',
      online: hasNavigator ? navigator.onLine : true,
      userAgent: hasNavigator ? navigator.userAgent : 'unknown',
      language: hasNavigator ? navigator.language : 'en',
      viewport: hasWindow ? `${window.innerWidth}×${window.innerHeight}` : 'unknown',
      audioContextSupported:
        hasWindow &&
        Boolean(
          window.AudioContext ||
            (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext
        ),
      mediaDevicesSupported:
        hasNavigator && Boolean(navigator.mediaDevices?.enumerateDevices),
      serviceWorkerControlled:
        hasNavigator && Boolean(navigator.serviceWorker?.controller),
      activeTrackSummary: provided.activeTrackSummary || 'None',
      activeOutputSummary: provided.activeOutputSummary || 'Default',
      pocketbaseOnline: Boolean(provided.pocketbaseOnline),
      spotifyConnected: Boolean(provided.spotifyConnected),
      castConnected: Boolean(provided.castConnected),
      upnpStatus: provided.upnpStatus || 'unknown',
      storedLogCount: this.entries.length,
    };
  }

  clear(): void {
    this.entries = [];
    this.saveToStorage();
    this.emit();
  }

  log(input: {
    severity: DebugSeverity;
    category: DebugCategory;
    source: string;
    message: string;
    error?: unknown;
    stack?: string;
    componentStack?: string;
    context?: Record<string, unknown>;
    reportToServer?: boolean;
  }): DebugLogEntry | null {
    if (!this.enabled && input.severity !== 'fatal') {
      return null;
    }

    const errInfo = input.error ? formatErrorDetail(input.error) : null;
    const rawMsg = input.message || errInfo?.message || 'Unknown diagnostic event';
    const cleanMessage = redactSecrets(rawMsg, 600);
    if (shouldIgnoreNoise(cleanMessage)) {
      return null;
    }

    const cleanStack = input.stack
      ? redactSecrets(input.stack, 2400)
      : errInfo?.stack;
    const cleanComponentStack = input.componentStack
      ? redactSecrets(input.componentStack, 1600)
      : undefined;
    const cleanContext = input.context
      ? (sanitizeUnknown(input.context) as Record<string, unknown>)
      : undefined;

    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    // Coalesce repeated identical messages within the dedupe window
    const existingIndex = this.entries.findIndex((item) => {
      if (
        item.severity !== input.severity ||
        item.category !== input.category ||
        item.source !== input.source ||
        item.message !== cleanMessage
      ) {
        return false;
      }
      const lastMs = Date.parse(item.lastSeenAt);
      return Number.isFinite(lastMs) && nowMs - lastMs <= DEDUPE_WINDOW_MS;
    });

    if (existingIndex >= 0) {
      const target = this.entries[existingIndex];
      const updated: DebugLogEntry = {
        ...target,
        count: target.count + 1,
        lastSeenAt: nowIso,
        ...(cleanContext ? { context: cleanContext } : {}),
      };
      this.entries = [
        updated,
        ...this.entries.slice(0, existingIndex),
        ...this.entries.slice(existingIndex + 1),
      ];
      this.saveToStorage();
      this.emit();
      return updated;
    }

    const provided = this.activeContextProvider?.();
    const entry: DebugLogEntry = {
      id: `dbg-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowIso,
      lastSeenAt: nowIso,
      count: 1,
      severity: input.severity,
      category: input.category,
      source: input.source,
      message: cleanMessage,
      ...(cleanStack ? { stack: cleanStack } : {}),
      ...(cleanComponentStack ? { componentStack: cleanComponentStack } : {}),
      ...(cleanContext ? { context: cleanContext } : {}),
      route:
        typeof window !== 'undefined'
          ? sanitizeUrlForLog(window.location.pathname + window.location.search)
          : undefined,
      activeTrackSummary: provided?.activeTrackSummary,
    };

    this.entries = [entry, ...this.entries].slice(0, MAX_ENTRIES);
    this.saveToStorage();
    this.emit();

    if (input.severity === 'fatal' || input.reportToServer) {
      void this.sendClientBeacon(entry);
    }

    return entry;
  }

  crash(
    source: string,
    message: string,
    error?: unknown,
    extra?: { componentStack?: string; context?: Record<string, unknown> }
  ): DebugLogEntry | null {
    return this.log({
      severity: 'fatal',
      category: 'crash',
      source,
      message,
      error,
      componentStack: extra?.componentStack,
      context: extra?.context,
      reportToServer: true,
    });
  }

  error(
    category: DebugCategory,
    source: string,
    message: string,
    error?: unknown,
    context?: Record<string, unknown>
  ): DebugLogEntry | null {
    if (error instanceof Error && import.meta.env.VITE_GLITCHTIP_DSN) {
      const sanitizedExtra = context
        ? (sanitizeUnknown(context) as Record<string, unknown>)
        : undefined;
      void import('@sentry/react')
        .then((Sentry) => {
          Sentry.captureException(error, {
            tags: { source, category },
            extra: sanitizedExtra,
          });
        })
        .catch(() => {
          // Ignore Sentry forwarding failure
        });
    }
    return this.log({
      severity: 'error',
      category,
      source,
      message,
      error,
      context,
      reportToServer: category === 'playback' || category === 'crash',
    });
  }

  warn(
    category: DebugCategory,
    source: string,
    message: string,
    context?: Record<string, unknown>
  ): DebugLogEntry | null {
    return this.log({
      severity: 'warn',
      category,
      source,
      message,
      context,
    });
  }

  implementation(
    source: string,
    message: string,
    context?: Record<string, unknown>
  ): DebugLogEntry | null {
    return this.log({
      severity: 'info',
      category: 'implementation',
      source,
      message,
      context,
    });
  }

  private async sendClientBeacon(entry: DebugLogEntry): Promise<void> {
    if (typeof window === 'undefined') return;
    const payload = JSON.stringify({
      severity: entry.severity,
      category: entry.category,
      source: entry.source,
      message: entry.message,
      stack: entry.stack,
      componentStack: entry.componentStack,
      route: entry.route,
      activeTrackSummary: entry.activeTrackSummary,
      context: entry.context,
      timestamp: entry.timestamp,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
    });

    if (entry.severity === 'fatal' && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const sent = navigator.sendBeacon(
          '/api/diagnostics/report',
          new Blob([payload], { type: 'application/json' })
        );
        if (sent) return;
      } catch {
        // Fall through to keepalive fetch
      }
    }

    try {
      const fetchFn = this.nativeFetch ?? window.fetch.bind(window);
      await fetchFn('/api/diagnostics/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      });
    } catch {
      // Never cascade errors if backend reporting is unavailable
    }
  }

  installGlobalDiagnostics(): void {
    if (this.globalsInstalled || typeof window === 'undefined') return;
    this.globalsInstalled = true;

    this.nativeConsoleError = console.error.bind(console);
    this.nativeConsoleWarn = console.warn.bind(console);
    this.nativeFetch = window.fetch.bind(window);

    // Absorb any pre-React boot errors captured in index.html before main.tsx executed
    const bootErrors = (
      window as unknown as { __VERLUNE_BOOT_ERRORS__?: DebugLogEntry[] }
    ).__VERLUNE_BOOT_ERRORS__;
    if (Array.isArray(bootErrors) && bootErrors.length > 0) {
      const existingIds = new Set(this.entries.map((item) => item.id));
      const unseen = bootErrors.filter((item) => item && typeof item.id === 'string' && !existingIds.has(item.id));
      if (unseen.length > 0) {
        this.entries = [...unseen.reverse(), ...this.entries].slice(0, MAX_ENTRIES);
        this.saveToStorage();
        this.emit();
      }
    }

    // 1. Uncaught runtime errors & resource load errors
    window.addEventListener(
      'error',
      (event: ErrorEvent | Event) => {
        if (event instanceof ErrorEvent) {
          this.crash(
            'window.onerror',
            event.message || 'Uncaught script error',
            event.error ?? undefined,
            {
              context: {
                filename: event.filename ? sanitizeUrlForLog(event.filename) : undefined,
                lineno: event.lineno,
                colno: event.colno,
              },
            }
          );
          return;
        }

        const target = event.target;
        if (target instanceof HTMLElement) {
          const tag = target.tagName.toLowerCase();
          if (tag === 'img') return; // Fallback artwork handles broken images gracefully
          const rawSrc =
            (target as HTMLScriptElement).src ||
            (target as HTMLLinkElement).href ||
            (target as HTMLMediaElement).currentSrc ||
            '';
          if (rawSrc) {
            this.error(
              tag === 'audio' || tag === 'video' ? 'playback' : 'network',
              `dom.${tag}`,
              `Failed to load ${tag} resource`,
              undefined,
              { src: sanitizeUrlForLog(rawSrc) }
            );
          }
        }
      },
      true
    );

    // 2. Unhandled Promise rejections
    window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
      const detail = formatErrorDetail(event.reason);
      this.log({
        severity: 'error',
        category: 'crash',
        source: 'unhandledrejection',
        message: detail.message || 'Unhandled promise rejection',
        stack: detail.stack,
        reportToServer: true,
      });
    });

    // 3. Connectivity transitions
    window.addEventListener('offline', () => {
      this.warn('network', 'Connectivity', 'Browser went offline');
    });
    window.addEventListener('online', () => {
      this.implementation('Connectivity', 'Browser connectivity restored');
    });

    // 4. Console error / warn hooks (re-entrancy guarded)
    try {
      console.error = (...args: unknown[]) => {
        this.nativeConsoleError?.(...args);
        if (this.isInternalLogging) return;
        this.isInternalLogging = true;
        try {
          const errorObj = args.find((a) => a instanceof Error);
          const message = args
            .map((a) => {
              if (a instanceof Error) return `${a.name}: ${a.message}`;
              if (typeof a === 'string') return a;
              try {
                return JSON.stringify(sanitizeUnknown(a));
              } catch {
                return String(a);
              }
            })
            .join(' ');
          this.log({
            severity: 'error',
            category: 'console',
            source: 'console.error',
            message,
            error: errorObj,
          });
        } finally {
          this.isInternalLogging = false;
        }
      };

      console.warn = (...args: unknown[]) => {
        this.nativeConsoleWarn?.(...args);
        if (this.isInternalLogging) return;
        this.isInternalLogging = true;
        try {
          const message = args
            .map((a) => (typeof a === 'string' ? a : String(a)))
            .join(' ');
          this.warn('console', 'console.warn', message);
        } finally {
          this.isInternalLogging = false;
        }
      };
    } catch {
      // Ignore read-only console in restricted sandboxes
    }

    // 5. Fetch network instrumentation (records HTTP >= 400 and network exceptions)
    const originalFetch = this.nativeFetch;
    const wrappedFetch: typeof window.fetch = async (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => {
      const rawUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const safeUrl = sanitizeUrlForLog(rawUrl);
      const method = (
        init?.method || (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();

      // Skip diagnostics endpoints to avoid recursive loops
      if (safeUrl.startsWith('/api/diagnostics')) {
        return originalFetch(input, init);
      }

      const started = performance.now();
      try {
        const response = await originalFetch(input, init);
        const durationMs = Math.round(performance.now() - started);

        // Record API / network errors (ignore intentional 404 station logo misses unless 5xx)
        const isStationLogoMiss =
          safeUrl.startsWith('/api/station-logo') && response.status === 404;
        if (!response.ok && !isStationLogoMiss) {
          this.log({
            severity: response.status >= 500 ? 'error' : 'warn',
            category: 'network',
            source: 'fetch',
            message: `${method} ${safeUrl} returned HTTP ${response.status}`,
            context: {
              method,
              url: safeUrl,
              status: response.status,
              statusText: response.statusText,
              durationMs,
            },
          });
        }
        return response;
      } catch (err) {
        const durationMs = Math.round(performance.now() - started);
        const isAbort = err instanceof DOMException && err.name === 'AbortError';
        if (!isAbort) {
          this.error('network', 'fetch', `${method} ${safeUrl} failed`, err, {
            method,
            url: safeUrl,
            durationMs,
          });
        }
        throw err;
      }
    };

    let fetchHooked = false;
    try {
      const desc = Object.getOwnPropertyDescriptor(window, 'fetch');
      if (desc && desc.writable) {
        window.fetch = wrappedFetch;
        fetchHooked = true;
      } else if (!desc || desc.configurable) {
        Object.defineProperty(window, 'fetch', {
          value: wrappedFetch,
          configurable: true,
          writable: true,
        });
        fetchHooked = true;
      }
    } catch {
      fetchHooked = false;
    }

    this.implementation(
      'Diagnostics',
      fetchHooked
        ? 'Global crash, console, and network capture initialized'
        : 'Global crash and console capture initialized (window.fetch is read-only; /api relay observer active)'
    );
  }

  async fetchServerDiagnostics(): Promise<ServerDiagnosticsResponse | null> {
    if (typeof window === 'undefined') return null;
    if (!hasLocalDiagnosticsOwnerSession()) return null;
    try {
      const fetchFn = this.nativeFetch ?? window.fetch.bind(window);
      const res = await fetchFn('/api/diagnostics', {
        cache: 'no-store',
        headers: buildDiagnosticsAuthHeaders(),
      });
      if (!res.ok) return null;
      return (await res.json()) as ServerDiagnosticsResponse;
    } catch {
      return null;
    }
  }

  async fetchServerDiagnosticsText(): Promise<string | null> {
    if (typeof window === 'undefined') return null;
    if (!hasLocalDiagnosticsOwnerSession()) return null;
    try {
      const fetchFn = this.nativeFetch ?? window.fetch.bind(window);
      const res = await fetchFn('/api/diagnostics?format=text', {
        cache: 'no-store',
        headers: buildDiagnosticsAuthHeaders(),
      });
      if (!res.ok) return null;
      return await res.text();
    } catch {
      return null;
    }
  }

  async clearServerDiagnostics(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    if (!hasLocalDiagnosticsOwnerSession()) return false;
    try {
      const fetchFn = this.nativeFetch ?? window.fetch.bind(window);
      const res = await fetchFn('/api/diagnostics', {
        method: 'DELETE',
        headers: buildDiagnosticsAuthHeaders(),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async runSelfCheck(pocketbaseUrl?: string): Promise<SelfCheckItem[]> {
    const results: SelfCheckItem[] = [];
    const fetchFn = this.nativeFetch ?? window.fetch.bind(window);

    // 1. Storage persistence check
    const sStart = performance.now();
    try {
      const probeKey = '__verlune_diag_probe__';
      window.localStorage.setItem(probeKey, 'ok');
      const readBack = window.localStorage.getItem(probeKey);
      window.localStorage.removeItem(probeKey);
      results.push({
        id: 'local-storage',
        label: 'Browser Storage Persistence',
        status: readBack === 'ok' ? 'pass' : 'fail',
        detail: readBack === 'ok' ? `Active (${this.entries.length} logs cached)` : 'Readback mismatch',
        durationMs: Math.round(performance.now() - sStart),
      });
    } catch (err) {
      results.push({
        id: 'local-storage',
        label: 'Browser Storage Persistence',
        status: 'fail',
        detail: err instanceof Error ? err.message : 'localStorage blocked',
        durationMs: Math.round(performance.now() - sStart),
      });
    }

    // 2. Web Audio API check
    const aStart = performance.now();
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) {
        results.push({
          id: 'web-audio',
          label: 'Web Audio Engine',
          status: 'fail',
          detail: 'AudioContext API not supported in this browser',
          durationMs: Math.round(performance.now() - aStart),
        });
      } else {
        const probeCtx = new Ctx();
        const sampleRate = probeCtx.sampleRate;
        const state = probeCtx.state;
        void probeCtx.close().catch(() => undefined);
        results.push({
          id: 'web-audio',
          label: 'Web Audio Engine',
          status: 'pass',
          detail: `Available (${(sampleRate / 1000).toFixed(1)} kHz, initial state: ${state})`,
          durationMs: Math.round(performance.now() - aStart),
        });
      }
    } catch (err) {
      results.push({
        id: 'web-audio',
        label: 'Web Audio Engine',
        status: 'warn',
        detail: err instanceof Error ? err.message : 'AudioContext probe restricted',
        durationMs: Math.round(performance.now() - aStart),
      });
    }

    // 3. Server API & Relay backend check
    const srvStart = performance.now();
    try {
      const srvRes = await fetchFn('/api/diagnostics', {
        cache: 'no-store',
        headers: buildDiagnosticsAuthHeaders(),
      });
      if (srvRes.ok) {
        const data = (await srvRes.json()) as ServerDiagnosticsResponse;
        results.push({
          id: 'server-api',
          label: 'Verlune Relay Server',
          status: 'pass',
          detail: `Reachable (${data.nodeVersion}, uptime ${Math.round(data.uptimeSeconds)}s, ${data.entryCount} server events)`,
          durationMs: Math.round(performance.now() - srvStart),
        });
      } else {
        results.push({
          id: 'server-api',
          label: 'Verlune Relay Server',
          status: 'warn',
          detail: `HTTP ${srvRes.status} from /api/diagnostics`,
          durationMs: Math.round(performance.now() - srvStart),
        });
      }
    } catch (err) {
      results.push({
        id: 'server-api',
        label: 'Verlune Relay Server',
        status: 'fail',
        detail: err instanceof Error ? err.message : 'Server unreachable',
        durationMs: Math.round(performance.now() - srvStart),
      });
    }

    // 4. PocketBase endpoint check
    if (pocketbaseUrl) {
      const pbStart = performance.now();
      try {
        const cleanBase = pocketbaseUrl.replace(/\/+$/, '');
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 2500);
        const pbRes = await fetchFn(`${cleanBase}/api/health`, { signal: controller.signal });
        window.clearTimeout(timer);
        results.push({
          id: 'pocketbase',
          label: 'PocketBase Persistence Server',
          status: pbRes.ok ? 'pass' : 'warn',
          detail: pbRes.ok
            ? `Healthy at ${sanitizeUrlForLog(cleanBase)}`
            : `HTTP ${pbRes.status} — localStorage fallback active`,
          durationMs: Math.round(performance.now() - pbStart),
        });
      } catch (err) {
        results.push({
          id: 'pocketbase',
          label: 'PocketBase Persistence Server',
          status: 'warn',
          detail: `${err instanceof Error ? err.message : 'Offline'} — localStorage fallback active`,
          durationMs: Math.round(performance.now() - pbStart),
        });
      }
    }

    this.implementation('Diagnostics', 'Completed system diagnostics self-check', {
      results: results.map((r) => ({ id: r.id, status: r.status, detail: r.detail })),
    });

    return results;
  }

  buildExportBundle(serverData?: ServerDiagnosticsResponse | null): {
    generatedAt: string;
    snapshot: DebugRuntimeSnapshot;
    summary: Record<DebugSeverity, number>;
    clientLogs: DebugLogEntry[];
    serverDiagnostics: ServerDiagnosticsResponse | null;
  } {
    const summary: Record<DebugSeverity, number> = {
      fatal: 0,
      error: 0,
      warn: 0,
      info: 0,
    };
    for (const entry of this.entries) {
      summary[entry.severity] += 1;
    }
    return {
      generatedAt: new Date().toISOString(),
      snapshot: this.getRuntimeSnapshot(),
      summary,
      clientLogs: this.entries,
      serverDiagnostics: serverData ?? null,
    };
  }

  buildMarkdownReport(serverData?: ServerDiagnosticsResponse | null): string {
    const bundle = this.buildExportBundle(serverData);
    const snap = bundle.snapshot;
    const lines: string[] = [
      '# Verlune Troubleshooting & Crash Report',
      `Generated: ${bundle.generatedAt}`,
      `Theme: ${snap.theme} | Viewport: ${snap.viewport} | Online: ${snap.online}`,
      `Active Track: ${snap.activeTrackSummary}`,
      `Active Output: ${snap.activeOutputSummary}`,
      `Integrations: PocketBase=${snap.pocketbaseOnline ? 'online' : 'fallback'}, Spotify=${snap.spotifyConnected ? 'connected' : 'demo'}, Cast=${snap.castConnected ? 'connected' : 'idle'}, UPnP=${snap.upnpStatus}`,
      `Counts: Fatal=${bundle.summary.fatal}, Error=${bundle.summary.error}, Warn=${bundle.summary.warn}, Info=${bundle.summary.info}`,
      '',
      '## Client Events (Most Recent First)',
    ];

    for (const entry of bundle.clientLogs.slice(0, 80)) {
      const countLabel = entry.count > 1 ? ` (×${entry.count})` : '';
      lines.push(
        `- [${entry.severity.toUpperCase()}] [${entry.category}] ${entry.timestamp} (${entry.source})${countLabel}: ${entry.message}`
      );
      if (entry.stack) {
        lines.push(`  Stack: ${entry.stack.split('\n').slice(0, 4).join(' | ')}`);
      }
      if (entry.context) {
        lines.push(`  Context: ${JSON.stringify(entry.context)}`);
      }
    }

    if (serverData && serverData.entries.length > 0) {
      lines.push('', '## Server Diagnostics');
      for (const s of serverData.entries.slice(0, 40)) {
        const countLabel = s.count > 1 ? ` (×${s.count})` : '';
        lines.push(
          `- [${s.severity.toUpperCase()}] ${s.timestamp} (${s.source})${countLabel}: ${s.message}`
        );
      }
    }

    return lines.join('\n');
  }
}

export const debugLogger = new DebugLoggerService();

export interface VerluneDebugGlobal {
  logs: () => DebugLogEntry[];
  snapshot: () => DebugRuntimeSnapshot | null;
  markdown: () => string;
  json: () => ReturnType<DebugLoggerService['buildExportBundle']> | null;
  server: () => Promise<ServerDiagnosticsResponse | null>;
  selfCheck: (pocketbaseUrl?: string) => Promise<SelfCheckItem[]>;
  open: () => void;
  clear: () => void;
}

if (typeof window !== 'undefined') {
  (window as unknown as { __VERLUNE_DEBUG__?: VerluneDebugGlobal }).__VERLUNE_DEBUG__ = {
    logs: () => (hasLocalDiagnosticsOwnerSession() ? debugLogger.getSnapshot() : []),
    snapshot: () =>
      hasLocalDiagnosticsOwnerSession() ? debugLogger.getRuntimeSnapshot() : null,
    markdown: () =>
      hasLocalDiagnosticsOwnerSession() ? debugLogger.buildMarkdownReport(null) : '',
    json: () =>
      hasLocalDiagnosticsOwnerSession() ? debugLogger.buildExportBundle(null) : null,
    server: () => debugLogger.fetchServerDiagnostics(),
    selfCheck: (pocketbaseUrl?: string) =>
      hasLocalDiagnosticsOwnerSession()
        ? debugLogger.runSelfCheck(pocketbaseUrl)
        : Promise.resolve([]),
    open: () => {
      if (!hasLocalDiagnosticsOwnerSession()) return;
      window.history.pushState(null, '', '/diagnostics');
      window.dispatchEvent(new Event('verlune:navigate'));
    },
    clear: () => {
      if (!hasLocalDiagnosticsOwnerSession()) return;
      debugLogger.clear();
    },
  };
}

export function useDebugLogs(): DebugLogEntry[] {
  return useSyncExternalStore(
    debugLogger.subscribe,
    debugLogger.getSnapshot,
    debugLogger.getSnapshot
  );
}
