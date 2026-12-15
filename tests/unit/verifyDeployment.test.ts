import { describe, expect, it } from 'vitest';
import {
  evaluateHealthPayload,
  evaluateReleaseManifest,
  isValidHtmlDocument,
  parseCliArgs,
} from '../../scripts/verify-deployment.mjs';

describe('parseCliArgs', () => {
  it('parses required --url with default options and strips trailing slashes', () => {
    const parsed = parseCliArgs(['--url', 'https://verlune.stream///']);
    expect(parsed).toEqual({
      url: 'https://verlune.stream',
      expectedRelease: null,
      timeoutMs: 60_000,
      intervalMs: 5_000,
      strict: false,
    });
  });

  it('parses all flags in both space-separated and inline forms', () => {
    const parsed = parseCliArgs([
      '--url=https://verlune.stream/',
      '--expected-release',
      'rel-2026-04-12',
      '--timeout-ms=30000',
      '--interval-ms',
      '2000',
      '--strict',
    ]);

    expect(parsed).toEqual({
      url: 'https://verlune.stream',
      expectedRelease: 'rel-2026-04-12',
      timeoutMs: 30_000,
      intervalMs: 2_000,
      strict: true,
    });
  });

  it('throws when --url is missing or invalid', () => {
    expect(() => parseCliArgs([])).toThrow(/Missing required argument --url/);
    expect(() => parseCliArgs(['--url', 'not-a-url'])).toThrow(/Invalid --url value/);
    expect(() => parseCliArgs(['--url', 'ftp://verlune.stream'])).toThrow(
      /Unsupported URL protocol/
    );
  });

  it('throws on invalid numeric flags or unrecognised arguments', () => {
    expect(() =>
      parseCliArgs(['--url', 'https://verlune.stream', '--timeout-ms', '0'])
    ).toThrow(/Invalid --timeout-ms/);
    expect(() =>
      parseCliArgs(['--url', 'https://verlune.stream', '--interval-ms', '-100'])
    ).toThrow(/Invalid --interval-ms/);
    expect(() =>
      parseCliArgs(['--url', 'https://verlune.stream', '--unknown'])
    ).toThrow(/Unrecognised argument/);
  });
});

describe('evaluateHealthPayload', () => {
  it('accepts a healthy payload with matching expected release', () => {
    const result = evaluateHealthPayload(
      {
        ok: true,
        releaseId: 'abc12345',
        keeper: { status: 'healthy' },
      },
      { expectedRelease: 'abc12345', strict: true }
    );

    expect(result.ok).toBe(true);
    expect(result.status).toBe('healthy');
    expect(result.releaseId).toBe('abc12345');
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('allows degraded keeper status by default with a warning', () => {
    const result = evaluateHealthPayload(
      {
        ok: true,
        releaseId: 'abc12345',
        keeper: { status: 'degraded' },
      },
      { expectedRelease: 'abc12345', strict: false }
    );

    expect(result.ok).toBe(true);
    expect(result.status).toBe('degraded');
    expect(result.errors).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/degraded/i);
  });

  it('fails degraded keeper status when strict mode is enabled', () => {
    const result = evaluateHealthPayload(
      {
        ok: true,
        releaseId: 'abc12345',
        keeper: { status: 'degraded' },
      },
      { strict: true }
    );

    expect(result.ok).toBe(false);
    expect(result.status).toBe('degraded');
    expect(result.errors.some((e: string) => /degraded/i.test(e))).toBe(true);
  });

  it('fails safe_mode regardless of strict mode', () => {
    const result = evaluateHealthPayload(
      {
        ok: true,
        releaseId: 'abc12345',
        keeper: { status: 'safe_mode' },
      },
      { strict: false }
    );

    expect(result.ok).toBe(false);
    expect(result.status).toBe('safe_mode');
    expect(result.errors.some((e: string) => /safe_mode/i.test(e))).toBe(true);
  });

  it('fails when ok is not true or when releaseId mismatches or is missing', () => {
    const badOk = evaluateHealthPayload({ ok: false, keeper: { status: 'healthy' } });
    expect(badOk.ok).toBe(false);
    expect(badOk.errors.some((e: string) => /ok=false/i.test(e))).toBe(true);

    const mismatch = evaluateHealthPayload(
      { ok: true, releaseId: 'old-rel', keeper: { status: 'healthy' } },
      { expectedRelease: 'new-rel' }
    );
    expect(mismatch.ok).toBe(false);
    expect(mismatch.errors.some((e: string) => /mismatch/i.test(e))).toBe(true);

    const missingRelease = evaluateHealthPayload(
      { ok: true, keeper: { status: 'healthy' } },
      { expectedRelease: 'new-rel' }
    );
    expect(missingRelease.ok).toBe(false);
    expect(missingRelease.errors.some((e: string) => /missing releaseId/i.test(e))).toBe(true);
  });

  it('fails on null or non-object payloads', () => {
    expect(evaluateHealthPayload(null).ok).toBe(false);
    expect(evaluateHealthPayload('healthy').ok).toBe(false);
    expect(evaluateHealthPayload([]).ok).toBe(false);
  });
});

describe('evaluateReleaseManifest', () => {
  it('accepts a valid manifest with matching expected release', () => {
    const result = evaluateReleaseManifest(
      { releaseId: 'rel-2026-04-12', assets: ['/index.html'] },
      { expectedRelease: 'rel-2026-04-12' }
    );

    expect(result).toEqual({
      ok: true,
      releaseId: 'rel-2026-04-12',
      errors: [],
    });
  });

  it('fails when releaseId is missing or mismatches expectedRelease', () => {
    const missing = evaluateReleaseManifest({ assets: ['/index.html'] });
    expect(missing.ok).toBe(false);
    expect(missing.releaseId).toBeNull();
    expect(missing.errors[0]).toMatch(/missing a valid releaseId/i);

    const mismatch = evaluateReleaseManifest(
      { releaseId: 'rel-old' },
      { expectedRelease: 'rel-new' }
    );
    expect(mismatch.ok).toBe(false);
    expect(mismatch.errors[0]).toMatch(/mismatch/i);
  });

  it('fails on null or non-object manifests', () => {
    expect(evaluateReleaseManifest(null).ok).toBe(false);
    expect(evaluateReleaseManifest([]).ok).toBe(false);
  });
});

describe('isValidHtmlDocument', () => {
  it('recognises doctype and html tags case-insensitively', () => {
    expect(isValidHtmlDocument('<!DOCTYPE html><html><body>OK</body></html>')).toBe(true);
    expect(isValidHtmlDocument('  <html lang="en-GB"><body>OK</body></html>')).toBe(true);
    expect(isValidHtmlDocument('{"error":"not html"}')).toBe(false);
  });
});
