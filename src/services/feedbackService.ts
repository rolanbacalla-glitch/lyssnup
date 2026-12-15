export type FeedbackKind = 'bug' | 'feature';

export type BugSeverity = 'minor' | 'playback' | 'blocking';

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
const MAX_STORED_SUBMISSIONS = 30;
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

const SAFE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function sanitizePathname(rawPath: string): string {
  const trimmed = String(rawPath || '/').trim();
  const withoutQueryOrHash = trimmed.split(/[?#]/)[0] || '/';
  // Redact any path segments that look like long hex/base64 tokens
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
    return Array.isArray(parsed) ? (parsed as FeedbackSubmission[]) : [];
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
  };

  if (remoteSubmitter) {
    try {
      submission.syncedToCloud = await remoteSubmitter(submission);
    } catch {
      submission.syncedToCloud = false;
    }
  }

  const existing = readStoredFeedbackSubmissions();
  writeStoredFeedbackSubmissions([submission, ...existing]);

  return submission;
}

export function formatFeedbackSummary(submission: FeedbackSubmission): string {
  const lines = [
    `Verlune ${submission.kind === 'bug' ? 'Bug Report' : 'Feature Request'} (${submission.referenceId})`,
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
