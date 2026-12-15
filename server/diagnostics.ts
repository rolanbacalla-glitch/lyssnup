import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type ServerDiagnosticSeverity = 'fatal' | 'error' | 'warn' | 'info';
export type KeeperHealthStatus = 'healthy' | 'degraded' | 'safe_mode';

export interface ServerDiagnosticEntry {
  id: string;
  timestamp: string;
  lastSeenAt: string;
  count: number;
  severity: ServerDiagnosticSeverity;
  source: string;
  message: string;
  releaseId?: string;
  statusCode?: number;
  path?: string;
  stack?: string;
  componentStack?: string;
  activeTrackSummary?: string;
  context?: Record<string, unknown>;
}

export interface CrashCluster {
  fingerprint: string;
  releaseId: string;
  severity: 'fatal' | 'error';
  source: string;
  message: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface KeeperHealthSummary {
  status: KeeperHealthStatus;
  releaseId: string | null;
  recentCrashes: number;
  recentFatals: number;
  recentErrors: number;
  windowMs: number;
  spikeDetected: boolean;
  evaluatedAt: string;
}

export interface KeeperStatusReport extends KeeperHealthSummary {
  clusters: CrashCluster[];
  releasesTracked: number;
  thresholds: {
    degradedCrashes: number;
    safeModeCrashes: number;
    safeModeFatals: number;
    spikeWindowMs: number;
    spikeThreshold: number;
  };
}

interface KeeperCrashEvent {
  timestampMs: number;
  releaseId: string;
  severity: 'fatal' | 'error';
  source: string;
  message: string;
  fingerprint: string;
}

const MAX_SERVER_DIAGNOSTICS = 200;
const DEDUPE_WINDOW_MS = 30_000;
const KEEPER_WINDOW_MS = 5 * 60 * 1000;
const KEEPER_SPIKE_WINDOW_MS = 60 * 1000;
const KEEPER_SPIKE_THRESHOLD = 5;
const KEEPER_DEGRADED_CRASHES = 3;
const KEEPER_SAFE_MODE_CRASHES = 10;
const KEEPER_SAFE_MODE_FATALS = 3;
const MAX_KEEPER_EVENTS = 500;
const DIAGNOSTICS_FILE_PATH = path.join(os.tmpdir(), 'verlune-diagnostics.json');
const serverDiagnosticEntries: ServerDiagnosticEntry[] = [];
const keeperCrashEvents: KeeperCrashEvent[] = [];
let activeKeeperReleaseId: string | null = null;

function redactServerString(input: string, maxLen = 600): string {
  if (!input) return '';
  let clean = input
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
    .replace(
      /([?&](?:access_token|refresh_token|token|code|state|client_secret|secret|password|auth|api_key)=)[^&\s#]+/gi,
      '$1[redacted]'
    )
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]');

  if (clean.length > maxLen) {
    clean = `${clean.slice(0, maxLen)}… [truncated]`;
  }
  return clean;
}

function sanitizeServerContext(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, unknown> = {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 16);
  for (const [key, val] of entries) {
    if (/(?:token|secret|password|authorization|cookie|credential|api[-_]?key)/i.test(key)) {
      out[key] = '[redacted]';
    } else if (typeof val === 'string') {
      out[key] = redactServerString(val, 240);
    } else if (typeof val === 'number' || typeof val === 'boolean' || val === null) {
      out[key] = val;
    } else {
      out[key] = redactServerString(JSON.stringify(val) ?? '', 240);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

let flushTimer: ReturnType<typeof setTimeout> | null = null;
function schedulePersistDiagnostics(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    try {
      fs.writeFileSync(
        DIAGNOSTICS_FILE_PATH,
        JSON.stringify(serverDiagnosticEntries.slice(0, MAX_SERVER_DIAGNOSTICS)),
        'utf8'
      );
    } catch {
      // Ignore disk write failures in read-only or ephemeral sandboxes
    }
  }, 400);
}

// Restore recent persisted diagnostics on server boot
try {
  if (fs.existsSync(DIAGNOSTICS_FILE_PATH)) {
    const raw = fs.readFileSync(DIAGNOSTICS_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed.slice(0, MAX_SERVER_DIAGNOSTICS)) {
        if (item && typeof item === 'object' && typeof (item as ServerDiagnosticEntry).message === 'string') {
          serverDiagnosticEntries.push(item as ServerDiagnosticEntry);
        }
      }
    }
  }
} catch {
  // Ignore corrupt/unreadable persisted file
}

function sanitizeReleaseId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return redactServerString(trimmed, 80);
}

function pruneKeeperEvents(nowMs: number): void {
  const cutoff = nowMs - KEEPER_WINDOW_MS;
  while (keeperCrashEvents.length > 0 && keeperCrashEvents[0].timestampMs < cutoff) {
    keeperCrashEvents.shift();
  }
}

export function setKeeperReleaseId(releaseId: string | null): void {
  activeKeeperReleaseId = sanitizeReleaseId(releaseId) ?? null;
}

export function resetKeeperState(): void {
  keeperCrashEvents.length = 0;
  activeKeeperReleaseId = null;
}

export function recordServerDiagnostic(input: {
  severity: ServerDiagnosticSeverity;
  source: string;
  message: string;
  releaseId?: string;
  statusCode?: number;
  path?: string;
  error?: unknown;
  stack?: string;
  componentStack?: string;
  activeTrackSummary?: string;
  context?: Record<string, unknown>;
  timestampMs?: number;
}): void {
  const errObj = input.error instanceof Error ? input.error : null;
  const rawMessage = errObj ? `${input.message}: ${errObj.message}` : input.message;
  const cleanMessage = redactServerString(rawMessage, 500);
  const cleanSource = redactServerString(input.source || 'server', 80);
  const cleanPath = input.path ? redactServerString(input.path, 220) : undefined;
  const rawStack = input.stack || errObj?.stack;
  const cleanStack = rawStack ? redactServerString(rawStack, 1600) : undefined;
  const cleanComponentStack = input.componentStack
    ? redactServerString(input.componentStack, 1200)
    : undefined;
  const cleanTrack = input.activeTrackSummary
    ? redactServerString(input.activeTrackSummary, 160)
    : undefined;
  const cleanContext = sanitizeServerContext(input.context);
  const explicitReleaseId =
    sanitizeReleaseId(input.releaseId) ??
    sanitizeReleaseId(cleanContext?.releaseId);
  const cleanReleaseId =
    explicitReleaseId ??
    activeKeeperReleaseId ??
    undefined;

  const nowMs = typeof input.timestampMs === 'number' && Number.isFinite(input.timestampMs)
    ? input.timestampMs
    : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const isStaleDeployBootDrift =
    cleanSource.startsWith('client:boot.') &&
    (!explicitReleaseId ||
      (Boolean(activeKeeperReleaseId) && explicitReleaseId !== activeKeeperReleaseId));

  if ((input.severity === 'fatal' || input.severity === 'error') && !isStaleDeployBootDrift) {
    const eventReleaseId = cleanReleaseId || 'unknown';
    const fingerprint = `${eventReleaseId}::${input.severity}::${cleanSource}::${cleanMessage.slice(0, 120)}`;
    pruneKeeperEvents(nowMs);
    keeperCrashEvents.push({
      timestampMs: nowMs,
      releaseId: eventReleaseId,
      severity: input.severity,
      source: cleanSource,
      message: cleanMessage,
      fingerprint,
    });
    if (keeperCrashEvents.length > MAX_KEEPER_EVENTS) {
      keeperCrashEvents.splice(0, keeperCrashEvents.length - MAX_KEEPER_EVENTS);
    }
  }

  const existingIdx = serverDiagnosticEntries.findIndex((item) => {
    if (
      item.severity !== input.severity ||
      item.source !== cleanSource ||
      item.message !== cleanMessage ||
      item.path !== cleanPath ||
      item.releaseId !== cleanReleaseId
    ) {
      return false;
    }
    const lastMs = Date.parse(item.lastSeenAt);
    return Number.isFinite(lastMs) && nowMs - lastMs <= DEDUPE_WINDOW_MS;
  });

  if (existingIdx >= 0) {
    const existing = serverDiagnosticEntries[existingIdx];
    const updated: ServerDiagnosticEntry = {
      ...existing,
      count: existing.count + 1,
      lastSeenAt: nowIso,
      ...(typeof input.statusCode === 'number' ? { statusCode: input.statusCode } : {}),
      ...(cleanContext ? { context: cleanContext } : {}),
    };
    serverDiagnosticEntries.splice(existingIdx, 1);
    serverDiagnosticEntries.unshift(updated);
    schedulePersistDiagnostics();
    return;
  }

  const entry: ServerDiagnosticEntry = {
    id: `srv-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: nowIso,
    lastSeenAt: nowIso,
    count: 1,
    severity: input.severity,
    source: cleanSource,
    message: cleanMessage,
    ...(cleanReleaseId ? { releaseId: cleanReleaseId } : {}),
    ...(typeof input.statusCode === 'number' ? { statusCode: input.statusCode } : {}),
    ...(cleanPath ? { path: cleanPath } : {}),
    ...(cleanStack ? { stack: cleanStack } : {}),
    ...(cleanComponentStack ? { componentStack: cleanComponentStack } : {}),
    ...(cleanTrack ? { activeTrackSummary: cleanTrack } : {}),
    ...(cleanContext ? { context: cleanContext } : {}),
  };

  serverDiagnosticEntries.unshift(entry);
  if (serverDiagnosticEntries.length > MAX_SERVER_DIAGNOSTICS) {
    serverDiagnosticEntries.length = MAX_SERVER_DIAGNOSTICS;
  }
  schedulePersistDiagnostics();
}

export function getKeeperHealthSummary(
  releaseId?: string | null,
  nowMs = Date.now()
): KeeperHealthSummary {
  pruneKeeperEvents(nowMs);
  const targetReleaseId = sanitizeReleaseId(releaseId) ?? activeKeeperReleaseId ?? null;
  const scopedEvents = targetReleaseId
    ? keeperCrashEvents.filter((event) => event.releaseId === targetReleaseId)
    : keeperCrashEvents;

  let recentFatals = 0;
  let recentErrors = 0;
  let spikeCount = 0;
  const spikeCutoff = nowMs - KEEPER_SPIKE_WINDOW_MS;

  for (const event of scopedEvents) {
    if (event.severity === 'fatal') {
      recentFatals += 1;
    } else {
      recentErrors += 1;
    }
    if (event.timestampMs >= spikeCutoff) {
      spikeCount += 1;
    }
  }

  const recentCrashes = recentFatals + recentErrors;
  const spikeDetected = spikeCount >= KEEPER_SPIKE_THRESHOLD;

  let status: KeeperHealthStatus = 'healthy';
  if (
    recentFatals >= KEEPER_SAFE_MODE_FATALS ||
    recentCrashes >= KEEPER_SAFE_MODE_CRASHES ||
    (spikeDetected && recentFatals >= 2)
  ) {
    status = 'safe_mode';
  } else if (
    recentCrashes >= KEEPER_DEGRADED_CRASHES ||
    recentFatals >= 1 ||
    spikeDetected
  ) {
    status = 'degraded';
  }

  return {
    status,
    releaseId: targetReleaseId,
    recentCrashes,
    recentFatals,
    recentErrors,
    windowMs: KEEPER_WINDOW_MS,
    spikeDetected,
    evaluatedAt: new Date(nowMs).toISOString(),
  };
}

export function getKeeperStatusReport(
  releaseId?: string | null,
  nowMs = Date.now()
): KeeperStatusReport {
  const summary = getKeeperHealthSummary(releaseId, nowMs);
  const scopedEvents = summary.releaseId
    ? keeperCrashEvents.filter((event) => event.releaseId === summary.releaseId)
    : keeperCrashEvents;

  const clusterMap = new Map<string, CrashCluster>();
  const releases = new Set<string>();

  for (const event of keeperCrashEvents) {
    releases.add(event.releaseId);
  }

  for (const event of scopedEvents) {
    const existing = clusterMap.get(event.fingerprint);
    const eventIso = new Date(event.timestampMs).toISOString();
    if (existing) {
      existing.count += 1;
      if (eventIso < existing.firstSeenAt) existing.firstSeenAt = eventIso;
      if (eventIso > existing.lastSeenAt) existing.lastSeenAt = eventIso;
    } else {
      clusterMap.set(event.fingerprint, {
        fingerprint: event.fingerprint,
        releaseId: event.releaseId,
        severity: event.severity,
        source: event.source,
        message: event.message,
        count: 1,
        firstSeenAt: eventIso,
        lastSeenAt: eventIso,
      });
    }
  }

  const clusters = Array.from(clusterMap.values())
    .sort((a, b) => b.count - a.count || b.lastSeenAt.localeCompare(a.lastSeenAt))
    .slice(0, 20);

  return {
    ...summary,
    clusters,
    releasesTracked: releases.size,
    thresholds: {
      degradedCrashes: KEEPER_DEGRADED_CRASHES,
      safeModeCrashes: KEEPER_SAFE_MODE_CRASHES,
      safeModeFatals: KEEPER_SAFE_MODE_FATALS,
      spikeWindowMs: KEEPER_SPIKE_WINDOW_MS,
      spikeThreshold: KEEPER_SPIKE_THRESHOLD,
    },
  };
}

export function getServerDiagnosticsSnapshot(): {
  uptimeSeconds: number;
  nodeVersion: string;
  environment: string;
  entryCount: number;
  entries: ServerDiagnosticEntry[];
} {
  return {
    uptimeSeconds: Math.round(process.uptime()),
    nodeVersion: process.version,
    environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
    entryCount: serverDiagnosticEntries.length,
    entries: [...serverDiagnosticEntries],
  };
}

export function formatServerDiagnosticsText(): string {
  const snap = getServerDiagnosticsSnapshot();
  const lines: string[] = [
    'Verlune Diagnostics Snapshot',
    `Node: ${snap.nodeVersion} | Env: ${snap.environment} | Uptime: ${snap.uptimeSeconds}s | Entries: ${snap.entryCount}`,
    '',
  ];
  for (const item of snap.entries) {
    const countPart = item.count > 1 ? ` (x${item.count})` : '';
    const pathPart = item.path ? ` [${item.path}]` : '';
    lines.push(
      `[${item.lastSeenAt}] [${item.severity.toUpperCase()}] (${item.source})${pathPart}${countPart}: ${item.message}`
    );
    if (item.activeTrackSummary) {
      lines.push(`  Track: ${item.activeTrackSummary}`);
    }
    if (item.stack) {
      lines.push(`  Stack: ${item.stack.split('\n').slice(0, 5).join(' | ')}`);
    }
    if (item.componentStack) {
      lines.push(`  ComponentStack: ${item.componentStack.split('\n').slice(0, 4).join(' | ')}`);
    }
  }
  return lines.join('\n');
}

export function clearServerDiagnostics(): void {
  serverDiagnosticEntries.length = 0;
  keeperCrashEvents.length = 0;
  try {
    if (fs.existsSync(DIAGNOSTICS_FILE_PATH)) {
      fs.unlinkSync(DIAGNOSTICS_FILE_PATH);
    }
  } catch {
    // Ignore
  }
}

export function validateClientDiagnosticPayload(raw: unknown): {
  severity: ServerDiagnosticSeverity;
  source: string;
  message: string;
  releaseId?: string;
  path?: string;
  stack?: string;
  componentStack?: string;
  activeTrackSummary?: string;
  context?: Record<string, unknown>;
} | null {
  let objRaw = raw;
  if (typeof raw === 'string') {
    try {
      objRaw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!objRaw || typeof objRaw !== 'object' || Array.isArray(objRaw)) {
    return null;
  }
  const obj = objRaw as Record<string, unknown>;
  const rawSeverity = typeof obj.severity === 'string' ? obj.severity : 'error';
  const severity: ServerDiagnosticSeverity =
    rawSeverity === 'fatal' ||
    rawSeverity === 'error' ||
    rawSeverity === 'warn' ||
    rawSeverity === 'info'
      ? rawSeverity
      : 'error';

  const message = typeof obj.message === 'string' ? obj.message.trim() : '';
  if (!message) return null;

  const source =
    typeof obj.source === 'string' && obj.source.trim()
      ? `client:${obj.source.trim().slice(0, 60)}`
      : 'client';
  const pathStr =
    typeof obj.route === 'string' && obj.route.trim()
      ? obj.route.trim().slice(0, 200)
      : undefined;
  const stack =
    typeof obj.stack === 'string' && obj.stack.trim()
      ? obj.stack.trim().slice(0, 1600)
      : undefined;
  const componentStack =
    typeof obj.componentStack === 'string' && obj.componentStack.trim()
      ? obj.componentStack.trim().slice(0, 1200)
      : undefined;
  const activeTrackSummary =
    typeof obj.activeTrackSummary === 'string' && obj.activeTrackSummary.trim()
      ? obj.activeTrackSummary.trim().slice(0, 160)
      : undefined;
  const context = sanitizeServerContext(obj.context);
  const releaseId =
    sanitizeReleaseId(obj.releaseId) ?? sanitizeReleaseId(context?.releaseId);

  return {
    severity,
    source,
    message,
    releaseId,
    path: pathStr,
    stack,
    componentStack,
    activeTrackSummary,
    context,
  };
}
