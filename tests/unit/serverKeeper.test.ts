import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearServerDiagnostics,
  getKeeperHealthSummary,
  getKeeperStatusReport,
  recordServerDiagnostic,
  resetKeeperState,
  setKeeperReleaseId,
  validateClientDiagnosticPayload,
} from '../../server/diagnostics.ts';

describe('Server Keeper & Health Engine', () => {
  const baseTime = 1_700_000_000_000;

  beforeEach(() => {
    clearServerDiagnostics();
    resetKeeperState();
  });

  it('starts healthy with zero crashes for the active release', () => {
    setKeeperReleaseId('rel-100');
    const summary = getKeeperHealthSummary('rel-100', baseTime);
    expect(summary.status).toBe('healthy');
    expect(summary.releaseId).toBe('rel-100');
    expect(summary.recentCrashes).toBe(0);
    expect(summary.recentFatals).toBe(0);
    expect(summary.recentErrors).toBe(0);
    expect(summary.spikeDetected).toBe(false);
  });

  it('ignores warn and info diagnostics when computing crash counts', () => {
    setKeeperReleaseId('rel-101');
    recordServerDiagnostic({
      severity: 'warn',
      source: 'api-route',
      message: 'Non-fatal warning',
      releaseId: 'rel-101',
      timestampMs: baseTime,
    });
    recordServerDiagnostic({
      severity: 'info',
      source: 'server',
      message: 'Informational event',
      releaseId: 'rel-101',
      timestampMs: baseTime + 1000,
    });

    const summary = getKeeperHealthSummary('rel-101', baseTime + 2000);
    expect(summary.status).toBe('healthy');
    expect(summary.recentCrashes).toBe(0);
  });

  it('scopes crash counts per releaseId so old release crashes do not degrade a new release', () => {
    for (let i = 0; i < 4; i += 1) {
      recordServerDiagnostic({
        severity: 'fatal',
        source: 'client:boot',
        message: 'ChunkLoadError on old build',
        releaseId: 'rel-old',
        timestampMs: baseTime + i * 1000,
      });
    }

    const oldSummary = getKeeperHealthSummary('rel-old', baseTime + 5000);
    const newSummary = getKeeperHealthSummary('rel-new', baseTime + 5000);

    expect(oldSummary.status).toBe('safe_mode');
    expect(oldSummary.recentFatals).toBe(4);
    expect(newSummary.status).toBe('healthy');
    expect(newSummary.recentCrashes).toBe(0);
  });

  it('transitions from healthy to degraded on 3 errors or 1 fatal, and to safe_mode on 3 fatals or 10 crashes', () => {
    setKeeperReleaseId('rel-200');

    // 2 errors -> still healthy
    recordServerDiagnostic({
      severity: 'error',
      source: 'api-route',
      message: 'Upstream 502',
      timestampMs: baseTime,
    });
    recordServerDiagnostic({
      severity: 'error',
      source: 'api-route',
      message: 'Upstream 502',
      timestampMs: baseTime + 10_000,
    });
    expect(getKeeperHealthSummary('rel-200', baseTime + 15_000).status).toBe('healthy');

    // 3rd error -> degraded
    recordServerDiagnostic({
      severity: 'error',
      source: 'api-route',
      message: 'Upstream 502',
      timestampMs: baseTime + 20_000,
    });
    expect(getKeeperHealthSummary('rel-200', baseTime + 25_000).status).toBe('degraded');

    // 3 fatals -> safe_mode
    for (let i = 0; i < 3; i += 1) {
      recordServerDiagnostic({
        severity: 'fatal',
        source: 'client:error-boundary',
        message: 'Unhandled render crash',
        timestampMs: baseTime + 30_000 + i * 5000,
      });
    }
    const summary = getKeeperHealthSummary('rel-200', baseTime + 45_000);
    expect(summary.status).toBe('safe_mode');
    expect(summary.recentFatals).toBe(3);
    expect(summary.recentErrors).toBe(3);
    expect(summary.recentCrashes).toBe(6);
  });

  it('detects error spikes within the 60s burst window', () => {
    setKeeperReleaseId('rel-spike');
    for (let i = 0; i < 5; i += 1) {
      recordServerDiagnostic({
        severity: 'error',
        source: 'client:runtime',
        message: `Burst error ${i}`,
        timestampMs: baseTime + i * 5000,
      });
    }

    const duringSpike = getKeeperHealthSummary('rel-spike', baseTime + 30_000);
    expect(duringSpike.spikeDetected).toBe(true);
    expect(duringSpike.status).toBe('degraded');

    // After 60s spike sub-window passes (but still within 5m sliding window)
    const afterSpike = getKeeperHealthSummary('rel-spike', baseTime + 90_000);
    expect(afterSpike.spikeDetected).toBe(false);
    expect(afterSpike.recentCrashes).toBe(5);
    expect(afterSpike.status).toBe('degraded');
  });

  it('prunes crashes outside the 5-minute sliding window and recovers to healthy', () => {
    setKeeperReleaseId('rel-recover');
    for (let i = 0; i < 3; i += 1) {
      recordServerDiagnostic({
        severity: 'fatal',
        source: 'client:boot',
        message: 'Transient outage crash',
        timestampMs: baseTime + i * 1000,
      });
    }

    expect(getKeeperHealthSummary('rel-recover', baseTime + 10_000).status).toBe('safe_mode');

    // 6 minutes later -> all events expired
    const recovered = getKeeperHealthSummary('rel-recover', baseTime + 6 * 60 * 1000);
    expect(recovered.status).toBe('healthy');
    expect(recovered.recentCrashes).toBe(0);
    expect(recovered.spikeDetected).toBe(false);
  });

  it('clusters repeated crashes by fingerprint and sorts by count descending', () => {
    setKeeperReleaseId('rel-cluster');

    for (let i = 0; i < 3; i += 1) {
      recordServerDiagnostic({
        severity: 'error',
        source: 'api-route',
        message: 'GET /api/radio-stream returned HTTP 500',
        timestampMs: baseTime + i * 2000,
      });
    }
    recordServerDiagnostic({
      severity: 'fatal',
      source: 'client:boot',
      message: 'Failed to fetch dynamically imported module',
      timestampMs: baseTime + 10_000,
    });

    const report = getKeeperStatusReport('rel-cluster', baseTime + 15_000);
    expect(report.clusters).toHaveLength(2);
    expect(report.clusters[0].count).toBe(3);
    expect(report.clusters[0].source).toBe('api-route');
    expect(report.clusters[1].count).toBe(1);
    expect(report.clusters[1].severity).toBe('fatal');
    expect(report.releasesTracked).toBe(1);
    expect(report.thresholds.safeModeFatals).toBe(3);
  });

  it('extracts releaseId from client diagnostic payloads (top-level or context)', () => {
    const topLevel = validateClientDiagnosticPayload({
      severity: 'fatal',
      source: 'boot-recovery',
      message: 'Boot timeout',
      releaseId: 'rel-abc',
    });
    expect(topLevel?.releaseId).toBe('rel-abc');

    const fromContext = validateClientDiagnosticPayload({
      severity: 'error',
      source: 'window',
      message: 'Unhandled rejection',
      context: { releaseId: 'rel-ctx' },
    });
    expect(fromContext?.releaseId).toBe('rel-ctx');
  });

  it('excludes stale or untagged client:boot.* drift from tripping safe_mode while still counting current-release boot failures', () => {
    setKeeperReleaseId('rel-new');
    const baseTime = 2_000_000;

    // 6 untagged or stale-release client:boot.script beacons (rolling deploy drift)
    for (let i = 0; i < 4; i++) {
      recordServerDiagnostic({
        severity: 'error',
        source: 'client:boot.script',
        message: 'Failed to load script asset',
        timestampMs: baseTime + i * 1000,
      });
    }
    for (let i = 0; i < 2; i++) {
      recordServerDiagnostic({
        severity: 'error',
        source: 'client:boot.script',
        message: 'Failed to load script asset',
        releaseId: 'rel-old',
        timestampMs: baseTime + 5000 + i * 1000,
      });
    }

    expect(getKeeperHealthSummary('rel-new', baseTime + 10_000)).toMatchObject({
      status: 'healthy',
      recentCrashes: 0,
      releaseId: 'rel-new',
    });

    // A genuine boot failure explicitly tagged with the current release MUST still count
    recordServerDiagnostic({
      severity: 'fatal',
      source: 'client:boot.script',
      message: 'Failed to load script asset',
      releaseId: 'rel-new',
      timestampMs: baseTime + 11_000,
    });

    expect(getKeeperHealthSummary('rel-new', baseTime + 12_000).recentCrashes).toBe(1);
  });
});
