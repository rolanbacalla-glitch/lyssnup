import { buildDiagnosticsAuthHeaders } from './diagnosticsAccess';

export type FeedbackKind = 'bug' | 'feature';

export type BugSeverity = 'minor' | 'playback' | 'blocking';

export type FeedbackStatus = 'open' | 'in-progress' | 'resolved' | 'dismissed';

export type FeatureArea =
  | 'playback'
  | 'collection'
  | 'streaming'
  | 'radio-spoken'
  | 'mobile-tablet'
  | 'other';

export interface SanitizedFeedbackContext {
  appVersion: string;
  viewport: string;
  pointer: 'touch' | 'mouse';
  platform: string;
  pathname: string;
  online: boolean;
  capturedAt: string;
}

export interface FeedbackDraft {
  kind: FeedbackKind;
  title: string;
  details: string;
  area: FeatureArea;
  severity?: BugSeverity;
  contactEmail?: string;
  includeContext: boolean;
}

export interface FeedbackSubmission {
  id: string;
  referenceId: string;
  kind: FeedbackKind;
  title: string;
  details: string;
  area: FeatureArea;
  severity?: BugSeverity;
  contactEmail?: string;
  context?: SanitizedFeedbackContext;
  createdAt: string;
  syncedToCloud: boolean;
  status: FeedbackStatus;
  ownerNote?: string;
  origin?: 'pocketbase' | 'server' | 'local';
  remoteId?: string;
}

export interface FeedbackValidationResult {
  valid: boolean;
  errors: {
    title?: string;
    details?: string;
    contactEmail?: string;
  };
}

export const FEEDBACK_STORAGE_KEY = 'verlune_feedback_submissions_v1';
export const FEEDBACK_TITLE_MAX = 120;
export const FEEDBACK_DETAILS_MAX = 2000;
export const FEEDBACK_EMAIL_MAX = 160;
export const FEEDBACK_OWNER_NOTE_MAX = 1000;
const MAX_STORED_SUBMISSIONS = 50;
const APP_VERSION = '2.1.0';

export const FEATURE_AREA_LABELS: Record<FeatureArea, string> = {
  playback: 'Playback & Audio',
  collection: 'Local & NAS Library',
  streaming: 'Spotify, YouTube & Mixes',
  'radio-spoken': 'Radio, Podcasts & Books',
  'mobile-tablet': 'Mobile & Tablet',
  other: 'General / Other',
};

export const BUG_SEVERITY_LABELS: Record<BugSeverity, string> = {
  minor: 'Minor glitch',
  playback: 'Affects playback',
  blocking: 'Blocks listening',
};

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  open: 'Open',
  'in-progress': 'In Progress',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
};

export const SAFE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeFeedbackStatus(value: unknown): FeedbackStatus {
  if (
    value === 'open' ||
    value === 'in-progress' ||
    value === 'resolved' ||
    value === 'dismissed'
  ) {
    return value;
  }
  return 'open';
}

export function sanitizePathname(rawPath: string): string {
  const trimmed = String(rawPath || '/').trim();
  const withoutQueryOrHash = trimmed.split(/[?#]/)[0] || '/';
  const segments = withoutQueryOrHash.split('/').map((seg) => {
    if (seg.length >= 24 && /^[A-Za-z0-9_-]+$/.test(seg)) {
      return '[redacted]';
    }
    return seg;
  });
  const normalized = segments.join('/');
  return (normalized.startsWith('/') ? normalized : `/${normalized}`).slice(0, 120);
}

export function collectSanitizedContext(): SanitizedFeedbackContext {
  if (typeof window === 'undefined') {
    return {
      appVersion: APP_VERSION,
      viewport: 'unknown',
      pointer: 'mouse',
      platform: 'unknown',
      pathname: '/',
      online: true,
      capturedAt: new Date().toISOString(),
    };
  }

  const isTouch =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;

  const nav = window.navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const rawPlatform =
    nav.userAgentData?.platform || nav.platform || 'Web';

  return {
    appVersion: APP_VERSION,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    pointer: isTouch ? 'touch' : 'mouse',
    platform: String(rawPlatform).slice(0, 48),
    pathname: sanitizePathname(window.location.pathname),
    online: typeof nav.onLine === 'boolean' ? nav.onLine : true,
    capturedAt: new Date().toISOString(),
  };
}

export function generateFeedbackReferenceId(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i++) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
  } else {
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
  }
  return `VLN-${suffix}`;
}

export function validateFeedbackDraft(draft: FeedbackDraft): FeedbackValidationResult {
  const errors: FeedbackValidationResult['errors'] = {};
  const title = draft.title.trim();
  const details = draft.details.trim();
  const email = (draft.contactEmail ?? '').trim();

  if (title.length < 4) {
    errors.title = 'Please enter a short summary (at least 4 characters).';
  } else if (title.length > FEEDBACK_TITLE_MAX) {
    errors.title = `Keep the summary under ${FEEDBACK_TITLE_MAX} characters.`;
  }

  if (details.length < 10) {
    errors.details =
      draft.kind === 'bug'
        ? 'Please add a few details about what happened (at least 10 characters).'
        : 'Please describe your idea or listening workflow (at least 10 characters).';
  } else if (details.length > FEEDBACK_DETAILS_MAX) {
    errors.details = `Please keep details under ${FEEDBACK_DETAILS_MAX} characters.`;
  }

  if (email.length > 0) {
    if (email.length > FEEDBACK_EMAIL_MAX || !SAFE_EMAIL_REGEX.test(email)) {
      errors.contactEmail = 'Please enter a valid email address or leave this blank.';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function readStoredFeedbackSubmissions(): FeedbackSubmission[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FEEDBACK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as Partial<FeedbackSubmission>[])
      .filter((item) => typeof item?.referenceId === 'string' && typeof item?.title === 'string')
      .map((item) => ({
        id: String(item.id || item.referenceId),
        referenceId: String(item.referenceId),
        kind: item.kind === 'feature' ? 'feature' : 'bug',
        title: String(item.title),
        details: String(item.details || ''),
        area: (item.area && item.area in FEATURE_AREA_LABELS
          ? item.area
          : 'other') as FeatureArea,
        severity:
          item.kind === 'bug' &&
          (item.severity === 'minor' ||
            item.severity === 'playback' ||
            item.severity === 'blocking')
            ? item.severity
            : undefined,
        contactEmail: typeof item.contactEmail === 'string' ? item.contactEmail : undefined,
        context: item.context,
        createdAt: String(item.createdAt || new Date().toISOString()),
        syncedToCloud: Boolean(item.syncedToCloud),
        status: normalizeFeedbackStatus(item.status),
        ownerNote: typeof item.ownerNote === 'string' ? item.ownerNote : undefined,
        origin: 'local' as const,
      }));
  } catch {
    return [];
  }
}

function writeStoredFeedbackSubmissions(items: FeedbackSubmission[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      FEEDBACK_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_STORED_SUBMISSIONS))
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function updateStoredFeedbackSubmission(
  referenceId: string,
  patch: { status?: FeedbackStatus; ownerNote?: string }
): FeedbackSubmission[] {
  const existing = readStoredFeedbackSubmissions();
  const updated = existing.map((item) =>
    item.referenceId === referenceId
      ? {
          ...item,
          ...(patch.status ? { status: normalizeFeedbackStatus(patch.status) } : {}),
          ...(patch.ownerNote !== undefined
            ? { ownerNote: patch.ownerNote.trim().slice(0, FEEDBACK_OWNER_NOTE_MAX) }
            : {}),
        }
      : item
  );
  writeStoredFeedbackSubmissions(updated);
  return updated;
}

export function deleteStoredFeedbackSubmission(referenceId: string): FeedbackSubmission[] {
  const existing = readStoredFeedbackSubmissions();
  const updated = existing.filter((item) => item.referenceId !== referenceId);
  writeStoredFeedbackSubmissions(updated);
  return updated;
}

export async function submitFeedbackToServer(
  submission: FeedbackSubmission
): Promise<boolean> {
  if (typeof fetch !== 'function') return false;
  try {
    const res = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        referenceId: submission.referenceId,
        kind: submission.kind,
        title: submission.title,
        details: submission.details,
        area: submission.area,
        severity: submission.severity,
        contactEmail: submission.contactEmail,
        context: submission.context,
        createdAt: submission.createdAt,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchServerFeedbackInbox(): Promise<FeedbackSubmission[]> {
  if (typeof fetch !== 'function') return [];
  const authHeaders = buildDiagnosticsAuthHeaders();
  if (!authHeaders.Authorization) return [];
  try {
    const res = await fetch('/api/feedback', {
      method: 'GET',
      headers: authHeaders,
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { items?: unknown };
    if (!Array.isArray(data.items)) return [];
    return data.items
      .filter(
        (raw): raw is Record<string, unknown> =>
          Boolean(raw) && typeof raw === 'object' && typeof (raw as Record<string, unknown>).referenceId === 'string'
      )
      .map((r) => ({
        id: String(r.id || r.referenceId),
        remoteId: String(r.id || r.referenceId),
        referenceId: String(r.referenceId),
        kind: r.kind === 'feature' ? 'feature' : 'bug',
        title: String(r.title || ''),
        details: String(r.details || ''),
        area: (typeof r.area === 'string' && r.area in FEATURE_AREA_LABELS
          ? r.area
          : 'other') as FeatureArea,
        severity:
          r.kind === 'bug' &&
          (r.severity === 'minor' || r.severity === 'playback' || r.severity === 'blocking')
            ? r.severity
            : undefined,
        contactEmail: typeof r.contactEmail === 'string' && r.contactEmail ? r.contactEmail : undefined,
        context:
          r.context && typeof r.context === 'object'
            ? (r.context as SanitizedFeedbackContext)
            : undefined,
        createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
        syncedToCloud: true,
        status: normalizeFeedbackStatus(r.status),
        ownerNote: typeof r.ownerNote === 'string' && r.ownerNote ? r.ownerNote : undefined,
        origin: 'server' as const,
      }));
  } catch {
    return [];
  }
}

export async function updateServerFeedbackItem(
  referenceId: string,
  patch: { status?: FeedbackStatus; ownerNote?: string }
): Promise<boolean> {
  if (typeof fetch !== 'function') return false;
  const authHeaders = buildDiagnosticsAuthHeaders();
  if (!authHeaders.Authorization) return false;
  try {
    const res = await fetch(`/api/feedback/${encodeURIComponent(referenceId)}`, {
      method: 'PATCH',
      headers: {
        ...authHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(patch),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteServerFeedbackItem(referenceId: string): Promise<boolean> {
  if (typeof fetch !== 'function') return false;
  const authHeaders = buildDiagnosticsAuthHeaders();
  if (!authHeaders.Authorization) return false;
  try {
    const res = await fetch(`/api/feedback/${encodeURIComponent(referenceId)}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function mergeFeedbackInboxItems(
  pocketbaseItems: FeedbackSubmission[],
  serverItems: FeedbackSubmission[],
  localItems: FeedbackSubmission[]
): FeedbackSubmission[] {
  const byRef = new Map<string, FeedbackSubmission>();
  const orderedGroups = [localItems, serverItems, pocketbaseItems];
  for (const group of orderedGroups) {
    for (const item of group) {
      if (!item.referenceId) continue;
      const existing = byRef.get(item.referenceId);
      if (!existing) {
        byRef.set(item.referenceId, item);
      } else {
        // Higher-priority source overrides metadata while preserving any non-empty owner note
        byRef.set(item.referenceId, {
          ...existing,
          ...item,
          ownerNote: item.ownerNote ?? existing.ownerNote,
          context: item.context ?? existing.context,
        });
      }
    }
  }
  return Array.from(byRef.values()).sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
}

export async function submitFeedbackDraft(
  draft: FeedbackDraft,
  remoteSubmitter?: (submission: FeedbackSubmission) => Promise<boolean>
): Promise<FeedbackSubmission> {
  const validation = validateFeedbackDraft(draft);
  if (!validation.valid) {
    const firstError =
      validation.errors.title ||
      validation.errors.details ||
      validation.errors.contactEmail ||
      'Please check the highlighted fields.';
    throw new Error(firstError);
  }

  const now = new Date().toISOString();
  const referenceId = generateFeedbackReferenceId();
  const cleanEmail = (draft.contactEmail ?? '').trim().slice(0, FEEDBACK_EMAIL_MAX);

  const submission: FeedbackSubmission = {
    id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    referenceId,
    kind: draft.kind,
    title: draft.title.trim().slice(0, FEEDBACK_TITLE_MAX),
    details: draft.details.trim().slice(0, FEEDBACK_DETAILS_MAX),
    area: draft.area,
    severity: draft.kind === 'bug' ? draft.severity ?? 'minor' : undefined,
    contactEmail: cleanEmail || undefined,
    context: draft.includeContext ? collectSanitizedContext() : undefined,
    createdAt: now,
    syncedToCloud: false,
    status: 'open',
    origin: 'local',
  };

  let syncedViaPocketBase = false;
  if (remoteSubmitter) {
    try {
      syncedViaPocketBase = await remoteSubmitter(submission);
    } catch {
      syncedViaPocketBase = false;
    }
  }

  const syncedViaServer = await submitFeedbackToServer(submission);
  submission.syncedToCloud = syncedViaPocketBase || syncedViaServer;
  if (syncedViaPocketBase) {
    submission.origin = 'pocketbase';
  } else if (syncedViaServer) {
    submission.origin = 'server';
  }

  const existing = readStoredFeedbackSubmissions();
  writeStoredFeedbackSubmissions([submission, ...existing]);

  return submission;
}

export function formatFeedbackSummary(submission: FeedbackSubmission): string {
  const lines = [
    `Verlune ${submission.kind === 'bug' ? 'Bug Report' : 'Feature Request'} (${submission.referenceId})`,
    `Status: ${FEEDBACK_STATUS_LABELS[submission.status ?? 'open']}`,
    `Area: ${FEATURE_AREA_LABELS[submission.area]}`,
  ];
  if (submission.kind === 'bug' && submission.severity) {
    lines.push(`Impact: ${BUG_SEVERITY_LABELS[submission.severity]}`);
  }
  lines.push(`Summary: ${submission.title}`);
  lines.push('');
  lines.push(submission.details);
  if (submission.context) {
    lines.push('');
    lines.push(
      `Environment: Verlune v${submission.context.appVersion} · ${submission.context.platform} · ${submission.context.viewport} (${submission.context.pointer}) · ${submission.context.pathname}`
    );
  }
  return lines.join('\n');
}
