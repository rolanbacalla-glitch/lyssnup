import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildSanitisedCrashPayload,
  CRASH_LOOP_STORAGE_KEY,
  CRASH_LOOP_THRESHOLD,
  CRASH_LOOP_WINDOW_MS,
  fetchReleaseManifestId,
  getCurrentReleaseId,
  readCrashLoopState,
  recordCrashEvent,
  recordCrashTimestamp,
  resetCrashLoopState,
  sanitiseTelemetryString,
  setCurrentReleaseId,
} from '../../src/services/crashKeeper';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('crashKeeper service', () => {
  beforeEach(() => {
    setCurrentReleaseId('');
  });

  describe('sanitiseTelemetryString', () => {
    it('redacts Bearer tokens, query secrets, and email addresses', () => {
      const raw =
        'Auth failed for user@example.com with Bearer eyJhbGciOiJIUzI1NiJ9.abc.def at /cb?access_token=secret123&code=xyz999';
      const clean = sanitiseTelemetryString(raw);
      expect(clean).not.toContain('user@example.com');
      expect(clean).not.toContain('eyJhbGciOiJIUzI1NiJ9');
      expect(clean).not.toContain('secret123');
      expect(clean).not.toContain('xyz999');
      expect(clean).toContain('[redacted-email]');
      expect(clean).toContain('Bearer [redacted]');
      expect(clean).toContain('access_token=[redacted]');
      expect(clean).toContain('code=[redacted]');
    });

    it('truncates overly long strings with a marker', () => {
      const longStr = 'a'.repeat(100);
      const clean = sanitiseTelemetryString(longStr, 20);
      expect(clean.length).toBeLessThan(40);
      expect(clean).toContain('[truncated]');
    });
  });

  describe('crash-loop detection via sessionStorage', () => {
    it('detects a crash loop once the threshold is reached within the window', () => {
      const storage = createMemoryStorage();
      const baseTime = 1_700_000_000_000;

      const s1 = recordCrashTimestamp(storage, baseTime);
      expect(s1.count).toBe(1);
      expect(s1.isCrashLoop).toBe(false);

      const s2 = recordCrashTimestamp(storage, baseTime + 5_000);
      expect(s2.count).toBe(2);
      expect(s2.isCrashLoop).toBe(false);

      const s3 = recordCrashTimestamp(storage, baseTime + 10_000);
      expect(s3.count).toBe(CRASH_LOOP_THRESHOLD);
      expect(s3.isCrashLoop).toBe(true);
    });

    it('expires timestamps outside the sliding window', () => {
      const storage = createMemoryStorage();
      const baseTime = 1_700_000_000_000;

      recordCrashTimestamp(storage, baseTime);
      recordCrashTimestamp(storage, baseTime + 1_000);

      const afterWindow = readCrashLoopState(storage, baseTime + CRASH_LOOP_WINDOW_MS + 5_000);
      expect(afterWindow.count).toBe(0);
      expect(afterWindow.isCrashLoop).toBe(false);
    });

    it('clears stored crash timestamps on reset', () => {
      const storage = createMemoryStorage();
      recordCrashTimestamp(storage, 1_700_000_000_000);
      expect(storage.getItem(CRASH_LOOP_STORAGE_KEY)).not.toBeNull();

      resetCrashLoopState(storage);
      expect(storage.getItem(CRASH_LOOP_STORAGE_KEY)).toBeNull();
      expect(readCrashLoopState(storage, 1_700_000_000_000).count).toBe(0);
    });
  });

  describe('fetchReleaseManifestId', () => {
    it('reads and caches releaseId from /release-manifest.json', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ releaseId: 'rel-2026-12-15-abc', assets: ['/'] }),
      }) as unknown as typeof fetch;

      const id = await fetchReleaseManifestId(mockFetch);
      expect(id).toBe('rel-2026-12-15-abc');
      expect(getCurrentReleaseId()).toBe('rel-2026-12-15-abc');
    });

    it('returns null gracefully when manifest is unavailable or non-JSON', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        headers: new Headers({ 'content-type': 'text/html' }),
      }) as unknown as typeof fetch;

      const id = await fetchReleaseManifestId(mockFetch);
      expect(id).toBeNull();
      expect(getCurrentReleaseId()).toBe('unknown');
    });
  });

  describe('recordCrashEvent & telemetry shipping', () => {
    it('ships sanitised crash telemetry to /api/diagnostics/report with releaseId', () => {
      const storage = createMemoryStorage();
      const sendBeacon = vi.fn().mockReturnValue(true);

      const state = recordCrashEvent(
        {
          kind: 'runtime_error',
          source: 'window.onerror',
          message: 'Failed for alice@example.com with Bearer secretToken123',
          route: '/listen?token=abc123',
          context: { api_key: 'should-redact', safeFlag: true },
        },
        {
          storage,
          now: 1_700_000_000_000,
          releaseId: 'rel-test-001',
          sendBeacon,
        }
      );

      expect(state.count).toBe(1);
      expect(sendBeacon).toHaveBeenCalledTimes(1);
      const [url] = sendBeacon.mock.calls[0];
      expect(url).toBe('/api/diagnostics/report');

      const payload = buildSanitisedCrashPayload(
        {
          kind: 'runtime_error',
          source: 'window.onerror',
          message: 'Failed for alice@example.com with Bearer secretToken123',
          route: '/listen?token=abc123',
          context: { api_key: 'should-redact', safeFlag: true },
        },
        state,
        'rel-test-001'
      );

      expect(payload.message).not.toContain('alice@example.com');
      expect(payload.message).not.toContain('secretToken123');
      expect(payload.route).toBe('/listen?token=[redacted]');
      expect(payload.context.api_key).toBe('[redacted]');
      expect(payload.context.safeFlag).toBe(true);
      expect(payload.context.releaseId).toBe('rel-test-001');
      expect(payload.context.kind).toBe('runtime_error');
      expect(payload.context.crashLoopCount).toBe(1);
      expect(payload.context.isCrashLoop).toBe(false);
    });

    it('falls back to fetch with keepalive when sendBeacon is unavailable', () => {
      const storage = createMemoryStorage();
      const mockFetch = vi.fn().mockResolvedValue({ ok: true }) as unknown as typeof fetch;

      recordCrashEvent(
        {
          kind: 'unhandled_rejection',
          source: 'window.unhandledrejection',
          message: 'Promise rejected',
        },
        {
          storage,
          now: 1_700_000_000_000,
          releaseId: 'rel-test-002',
          sendBeacon: () => false,
          fetchImpl: mockFetch,
        }
      );

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [url, init] = (mockFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
      expect(url).toBe('/api/diagnostics/report');
      expect(init.method).toBe('POST');
      expect(init.keepalive).toBe(true);
    });
  });
});
