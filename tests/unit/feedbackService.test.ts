import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FEEDBACK_STORAGE_KEY,
  deleteStoredFeedbackSubmission,
  formatFeedbackSummary,
  generateFeedbackReferenceId,
  mergeFeedbackInboxItems,
  readStoredFeedbackSubmissions,
  sanitizePathname,
  submitFeedbackDraft,
  updateStoredFeedbackSubmission,
  validateFeedbackDraft,
  type FeedbackSubmission,
} from '../../src/services/feedbackService';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

describe('feedbackService', () => {
  const storage = new MemoryStorage();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('window', {
      localStorage: storage,
      innerWidth: 1440,
      innerHeight: 900,
      location: { pathname: '/listen' },
      navigator: { platform: 'Linux', onLine: true },
      matchMedia: () => ({ matches: false }),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('validates title, details, and optional email properly', () => {
    const invalid = validateFeedbackDraft({
      kind: 'bug',
      title: 'Hi',
      details: 'Short',
      area: 'playback',
      severity: 'minor',
      contactEmail: 'not-an-email',
      includeContext: true,
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.title).toBeTruthy();
    expect(invalid.errors.details).toBeTruthy();
    expect(invalid.errors.contactEmail).toBeTruthy();

    const valid = validateFeedbackDraft({
      kind: 'feature',
      title: 'Add sleep timer fade out',
      details: 'A gentle 15-second volume fade before pausing audiobooks at night would be great.',
      area: 'radio-spoken',
      contactEmail: 'listener@example.com',
      includeContext: false,
    });
    expect(valid.valid).toBe(true);
    expect(valid.errors).toEqual({});
  });

  it('strips query parameters, hashes, and token-like segments from pathnames', () => {
    expect(
      sanitizePathname('/listen?token=supersecret123&code=abc#fragment')
    ).toBe('/listen');
    expect(
      sanitizePathname('/bridge/eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9/status')
    ).toBe('/bridge/[redacted]/status');
  });

  it('generates formatted VLN reference IDs', () => {
    const id = generateFeedbackReferenceId();
    expect(id).toMatch(/^VLN-[A-Z2-9]{6}$/);
  });

  it('persists validated feedback locally, supports status/note updates, and deletes cleanly', async () => {
    const remoteMock = vi.fn().mockResolvedValue(true);

    const saved = await submitFeedbackDraft(
      {
        kind: 'bug',
        title: 'Spotify playlist row clips on narrow phones',
        details: 'Opened a saved playlist on a 360px phone and the last row overlapped the dock.',
        area: 'mobile-tablet',
        severity: 'minor',
        includeContext: true,
      },
      remoteMock
    );

    expect(remoteMock).toHaveBeenCalledTimes(1);
    expect(saved.syncedToCloud).toBe(true);
    expect(saved.status).toBe('open');
    expect(saved.referenceId).toMatch(/^VLN-/);
    expect(saved.context?.pathname).toBe('/listen');

    const stored = readStoredFeedbackSubmissions();
    expect(stored).toHaveLength(1);
    expect(storage.getItem(FEEDBACK_STORAGE_KEY)).toContain(saved.referenceId);

    const updated = updateStoredFeedbackSubmission(saved.referenceId, {
      status: 'resolved',
      ownerNote: 'Fixed in mobile layout pass',
    });
    expect(updated[0].status).toBe('resolved');
    expect(updated[0].ownerNote).toBe('Fixed in mobile layout pass');

    const summary = formatFeedbackSummary(updated[0]);
    expect(summary).toContain(`Verlune Bug Report (${saved.referenceId})`);
    expect(summary).toContain('Status: Resolved');
    expect(summary).toContain('Mobile & Tablet');
    expect(summary).toContain('Minor glitch');

    const afterDelete = deleteStoredFeedbackSubmission(saved.referenceId);
    expect(afterDelete).toHaveLength(0);
  });

  it('merges PocketBase, server, and local feedback items by referenceId without duplicates', () => {
    const base: FeedbackSubmission = {
      id: 'local-1',
      referenceId: 'VLN-ABC234',
      kind: 'bug',
      title: 'Audio glitches on resume',
      details: 'Resume from sleep drops the first second of audio.',
      area: 'playback',
      createdAt: '2026-12-14T10:00:00.000Z',
      syncedToCloud: false,
      status: 'open',
      origin: 'local',
    };
    const pbItem: FeedbackSubmission = {
      ...base,
      id: 'pb_rec_1',
      remoteId: 'pb_rec_1',
      syncedToCloud: true,
      status: 'in-progress',
      ownerNote: 'Investigating AudioContext resume',
      origin: 'pocketbase',
    };
    const serverOnly: FeedbackSubmission = {
      id: 'VLN-XYZ789',
      referenceId: 'VLN-XYZ789',
      kind: 'feature',
      title: 'Sleep timer fade',
      details: 'Fade volume over 10 seconds before pausing.',
      area: 'radio-spoken',
      createdAt: '2026-12-14T12:00:00.000Z',
      syncedToCloud: true,
      status: 'open',
      origin: 'server',
    };

    const merged = mergeFeedbackInboxItems([pbItem], [serverOnly], [base]);
    expect(merged).toHaveLength(2);
    expect(merged[0].referenceId).toBe('VLN-XYZ789');
    expect(merged[1].referenceId).toBe('VLN-ABC234');
    expect(merged[1].origin).toBe('pocketbase');
    expect(merged[1].status).toBe('in-progress');
    expect(merged[1].ownerNote).toBe('Investigating AudioContext resume');
  });

  it('gracefully persists locally if remote submission throws', async () => {
    const failingRemote = vi.fn().mockRejectedValue(new Error('Offline'));

    const saved = await submitFeedbackDraft(
      {
        kind: 'feature',
        title: 'Keyboard shortcut for sleep timer',
        details: 'Would love a quick shortcut to set a 30 minute sleep timer during evening listening.',
        area: 'playback',
        includeContext: false,
      },
      failingRemote
    );

    expect(saved.syncedToCloud).toBe(false);
    expect(saved.context).toBeUndefined();
    expect(readStoredFeedbackSubmissions()).toHaveLength(1);
  });
});
