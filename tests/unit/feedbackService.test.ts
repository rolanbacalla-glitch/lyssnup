import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FEEDBACK_STORAGE_KEY,
  formatFeedbackSummary,
  generateFeedbackReferenceId,
  readStoredFeedbackSubmissions,
  sanitizePathname,
  submitFeedbackDraft,
  validateFeedbackDraft,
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

  it('persists validated feedback locally and supports remote sync fallback', async () => {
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
    expect(saved.referenceId).toMatch(/^VLN-/);
    expect(saved.context?.pathname).toBe('/listen');

    const stored = readStoredFeedbackSubmissions();
    expect(stored).toHaveLength(1);
    expect(stored[0].referenceId).toBe(saved.referenceId);
    expect(storage.getItem(FEEDBACK_STORAGE_KEY)).toContain(saved.referenceId);

    const summary = formatFeedbackSummary(saved);
    expect(summary).toContain(`Verlune Bug Report (${saved.referenceId})`);
    expect(summary).toContain('Mobile & Tablet');
    expect(summary).toContain('Minor glitch');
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
