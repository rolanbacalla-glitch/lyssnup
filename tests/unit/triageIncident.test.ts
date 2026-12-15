import { describe, expect, it } from 'vitest';
import {
  buildTriagePrompt,
  formatFallbackTriageReport,
  parseTriageArgs,
  sanitiseIncidentPayload,
} from '../../scripts/triage-incident.mjs';

describe('parseTriageArgs', () => {
  it('returns sensible defaults when no arguments are provided', () => {
    const parsed = parseTriageArgs([], {});
    expect(parsed).toEqual({
      url: 'https://verlune.stream',
      input: null,
      out: null,
      ollamaUrl: 'http://127.0.0.1:11434',
      ollamaFallbackUrl: 'http://192.168.1.189:11434',
      model: 'qwen3:8b',
      createIssue: false,
      timeoutMs: 20_000,
    });
  });

  it('parses all flags in space-separated and inline forms and strips trailing slashes', () => {
    const parsed = parseTriageArgs(
      [
        '--url=https://staging.verlune.stream///',
        '--input',
        'tmp/incident.json',
        '--out=reports/triage.md',
        '--ollama-url',
        'http://127.0.0.1:11434/',
        '--ollama-fallback-url=http://10.0.0.5:11434/',
        '--model',
        'qwen2.5-coder:7b',
        '--timeout-ms=15000',
        '--create-issue',
      ],
      {}
    );

    expect(parsed).toEqual({
      url: 'https://staging.verlune.stream',
      input: 'tmp/incident.json',
      out: 'reports/triage.md',
      ollamaUrl: 'http://127.0.0.1:11434',
      ollamaFallbackUrl: 'http://10.0.0.5:11434',
      model: 'qwen2.5-coder:7b',
      createIssue: true,
      timeoutMs: 15_000,
    });
  });

  it('respects OLLAMA_URL and OLLAMA_FALLBACK_URL environment variables', () => {
    const parsed = parseTriageArgs([], {
      OLLAMA_URL: 'http://localhost:11435/',
      OLLAMA_FALLBACK_URL: 'http://192.168.1.200:11434/',
    });

    expect(parsed.ollamaUrl).toBe('http://localhost:11435');
    expect(parsed.ollamaFallbackUrl).toBe('http://192.168.1.200:11434');
  });

  it('throws on invalid URLs, unsupported protocols, invalid timeout, or unknown flags', () => {
    expect(() => parseTriageArgs(['--url', 'not-a-url'], {})).toThrow(/Invalid --url/);
    expect(() => parseTriageArgs(['--url', 'ftp://verlune.stream'], {})).toThrow(
      /Unsupported URL protocol/
    );
    expect(() => parseTriageArgs(['--ollama-url', 'bad-url'], {})).toThrow(/Invalid --ollama-url/);
    expect(() => parseTriageArgs(['--timeout-ms', '0'], {})).toThrow(/Invalid --timeout-ms/);
    expect(() => parseTriageArgs(['--model'], {})).toThrow(/Missing value for argument --model/);
    expect(() => parseTriageArgs(['--unknown'], {})).toThrow(/Unrecognised argument/);
  });
});

describe('sanitiseIncidentPayload', () => {
  it('recursively redacts sensitive keys, tokens, Bearer headers, cookies, and emails', () => {
    const original = {
      status: 'degraded',
      releaseId: 'rel-2026-12-15',
      headers: {
        Authorization: 'Bearer super-secret-token-12345',
        Cookie: 'session_id=abc123; theme=dark',
        'x-api-key': 'my-secret-key',
      },
      user: {
        contact: 'Reach out to ops.lead@verlune.stream for escalation',
        password: 'plaintext-password',
      },
      logs: [
        'Failed request with Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123',
        'Token leaked: ghp_1234567890abcdef1234567890',
        'Callback URL: https://verlune.stream/cb?token=secret123&ok=1',
        'Cookie: sid=xyz987; csrf=def456',
      ],
    };

    const sanitised = sanitiseIncidentPayload(original) as Record<string, any>;

    // Original must not be mutated
    expect(original.headers.Authorization).toBe('Bearer super-secret-token-12345');
    expect(original.user.password).toBe('plaintext-password');

    // Sensitive keys redacted
    expect(sanitised.headers.Authorization).toBe('[REDACTED]');
    expect(sanitised.headers.Cookie).toBe('[REDACTED]');
    expect(sanitised.headers['x-api-key']).toBe('[REDACTED]');
    expect(sanitised.user.password).toBe('[REDACTED]');

    // Inline strings redacted
    expect(sanitised.user.contact).toBe('Reach out to [REDACTED_EMAIL] for escalation');
    expect(sanitised.logs[0]).toBe('Failed request with Bearer [REDACTED]');
    expect(sanitised.logs[1]).toBe('Token leaked: [REDACTED]');
    expect(sanitised.logs[2]).toBe('Callback URL: https://verlune.stream/cb?token=[REDACTED]&ok=1');
    expect(sanitised.logs[3]).toBe('Cookie: [REDACTED]');

    // Safe fields preserved
    expect(sanitised.status).toBe('degraded');
    expect(sanitised.releaseId).toBe('rel-2026-12-15');
  });

  it('handles circular references and primitive values safely', () => {
    const circular: Record<string, unknown> = { ok: false };
    circular.self = circular;

    const sanitised = sanitiseIncidentPayload(circular) as Record<string, unknown>;
    expect(sanitised.ok).toBe(false);
    expect(sanitised.self).toBe('[CIRCULAR]');
    expect(sanitiseIncidentPayload(null)).toBeNull();
    expect(sanitiseIncidentPayload(42)).toBe(42);
  });
});

describe('buildTriagePrompt', () => {
  it('builds a British English triage prompt containing the sanitised payload and context', () => {
    const prompt = buildTriagePrompt(
      { ok: false, releaseId: 'rel-99', keeper: { status: 'safe_mode' } },
      { sourceUrl: 'https://verlune.stream/api/keeper/status', generatedAt: '2026-12-15T09:00:00.000Z' }
    );

    expect(prompt.system).toMatch(/British English \(en-GB\)/);
    expect(prompt.system).toContain('## Likely Root Cause');
    expect(prompt.user).toContain('https://verlune.stream/api/keeper/status');
    expect(prompt.user).toContain('2026-12-15T09:00:00.000Z');
    expect(prompt.user).toContain('"status": "safe_mode"');
  });
});

describe('formatFallbackTriageReport', () => {
  it('renders a structured Markdown report with detected signals when Ollama is unavailable', () => {
    const report = formatFallbackTriageReport(
      {
        ok: false,
        releaseId: 'rel-2026-12-15',
        keeper: {
          status: 'safe_mode',
          errors: ['Database connection timed out'],
          warnings: ['High memory pressure'],
          recentCrashes: [{ id: 'c1' }, { id: 'c2' }],
        },
      },
      {
        sourceUrl: 'https://verlune.stream/api/keeper/status',
        generatedAt: '2026-12-15T09:05:00.000Z',
        reason: 'Connection refused',
      }
    );

    expect(report).toContain('# Incident Triage Report (Fallback)');
    expect(report).toContain('`safe_mode`');
    expect(report).toContain('`rel-2026-12-15`');
    expect(report).toContain('Deterministic fallback (Connection refused)');
    expect(report).toContain('Database connection timed out');
    expect(report).toContain('High memory pressure');
    expect(report).toContain('2 recorded event(s)');
    expect(report).toContain('## Sanitised Payload Snapshot');
  });

  it('handles minimal or empty payloads cleanly', () => {
    const report = formatFallbackTriageReport({});
    expect(report).toContain('`unknown`');
    expect(report).toContain('No explicit errors, warnings, or crash entries');
  });
});
