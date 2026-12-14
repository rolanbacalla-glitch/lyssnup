import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildFingerprintsMap,
  buildTrackCacheKey,
  clearFolderCache,
  downscaleArtworkBlob,
  getCachedArtworkBlob,
  getCachedTracksForFolder,
  isFingerprintMatch,
  pruneMissingPaths,
  putCachedArtworkBlob,
  putCachedTracksBatch,
  type CachedLocalTrackEntry,
} from '../../src/services/localMediaCacheService';
import {
  BATCH_FLUSH_INTERVAL_MS,
  createScanBatcher,
  partitionFilesByFingerprint,
  type LocalScanBatchItem,
} from '../../src/workers/localScan.worker';
import type { AnalyzedAudioMetadata } from '../../src/utils/audioFileAnalyzer';

function createMockFile(name: string, size: number, lastModified: number): File {
  const bytes = new Uint8Array(size);
  return new File([bytes], name, { type: 'audio/flac', lastModified });
}

function createMockMetadata(relativePath: string): AnalyzedAudioMetadata {
  return {
    title: 'Test Track',
    artist: 'Test Artist',
    album: 'Test Album',
    folderName: 'Test Album',
    relativePath,
    hasValidBinaryHeader: true,
    durationSeconds: 210,
    format: 'FLAC',
    codecDetail: 'FLAC · 16-bit / 44.1 kHz · 900 kbps',
    isLossless: true,
    bitrateKbps: 900,
    bitrateMode: 'LOSSLESS',
    sampleRateHz: 44100,
    sampleRateLabel: '44.1 kHz',
    bitDepth: '16-bit',
    channels: 2,
    fileSizeBytes: 24_000_000,
    fileSizeLabel: '22.9 MB',
    qualityTier: 'studio-lossless',
    qualityTierLabel: 'CD / Studio Lossless',
    qualityBadge: 'FLAC · 16-bit/44.1 kHz · 900 KBPS',
  };
}

describe('localMediaCacheService fingerprinting & key helpers', () => {
  it('builds deterministic folder-scoped cache keys', () => {
    expect(buildTrackCacheKey('folder-1', 'Pink Floyd/The Wall/01.flac')).toBe(
      'folder-1::Pink Floyd/The Wall/01.flac'
    );
  });

  it('matches fingerprints only when both size and lastModified are identical', () => {
    const cached = { size: 1024, lastModified: 1700000000000 };
    expect(isFingerprintMatch(cached, { size: 1024, lastModified: 1700000000000 })).toBe(true);
    expect(isFingerprintMatch(cached, { size: 2048, lastModified: 1700000000000 })).toBe(false);
    expect(isFingerprintMatch(cached, { size: 1024, lastModified: 1700000000001 })).toBe(false);
    expect(isFingerprintMatch(undefined, { size: 1024, lastModified: 1700000000000 })).toBe(false);
  });

  it('extracts a compact fingerprint map from cached folder entries', () => {
    const map = new Map<string, CachedLocalTrackEntry>([
      [
        'Album/01.flac',
        {
          folderId: 'f1',
          relativePath: 'Album/01.flac',
          size: 5000,
          lastModified: 1710000000000,
          metadata: createMockMetadata('Album/01.flac'),
        },
      ],
    ]);

    expect(buildFingerprintsMap(map)).toEqual({
      'Album/01.flac': { size: 5000, lastModified: 1710000000000 },
    });
  });

  it('degrades gracefully when IndexedDB and OffscreenCanvas are unavailable', async () => {
    const tracks = await getCachedTracksForFolder('f1');
    expect(tracks.size).toBe(0);

    await expect(
      putCachedTracksBatch('f1', [
        {
          folderId: 'f1',
          relativePath: 'a.flac',
          size: 10,
          lastModified: 100,
          metadata: createMockMetadata('a.flac'),
        },
      ])
    ).resolves.toBeUndefined();

    await expect(pruneMissingPaths('f1', new Set(['a.flac']))).resolves.toBeUndefined();
    await expect(clearFolderCache('f1')).resolves.toBeUndefined();
    await expect(getCachedArtworkBlob('cover-1')).resolves.toBeNull();

    const rawBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
    await expect(putCachedArtworkBlob('cover-1', rawBlob)).resolves.toBeUndefined();
    const downscaled = await downscaleArtworkBlob(rawBlob, 512);
    expect(downscaled).toBe(rawBlob);
  });
});

describe('localScan.worker fingerprinting & batching', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('partitions files into immediate cache hits and uncached files', () => {
    const f1 = createMockFile('01.flac', 120, 1000);
    const f2 = createMockFile('02.flac', 240, 2000);
    const f3 = createMockFile('03.flac', 360, 3000);

    const { cacheHits, uncached } = partitionFilesByFingerprint(
      [
        { file: f1, relativePath: 'Album/01.flac' },
        { file: f2, relativePath: 'Album/02.flac' },
        { file: f3, relativePath: 'Album/03.flac' },
      ],
      {
        'Album/01.flac': { size: 120, lastModified: 1000 }, // exact match -> cache hit
        'Album/02.flac': { size: 240, lastModified: 1999 }, // mtime changed -> uncached
      }
    );

    expect(cacheHits).toHaveLength(1);
    expect(cacheHits[0]).toEqual({
      relativePath: 'Album/01.flac',
      size: 120,
      lastModified: 1000,
      cacheHit: true,
    });
    expect(uncached.map((u) => u.relativePath)).toEqual(['Album/02.flac', 'Album/03.flac']);
  });

  it('flushes enqueued items in 300 ms batches and supports manual flush', () => {
    vi.useFakeTimers();

    const batches: Array<{ items: LocalScanBatchItem[]; scanned: number; total: number }> = [];
    const batcher = createScanBatcher(3, (batch) => batches.push(batch), BATCH_FLUSH_INTERVAL_MS);

    batcher.enqueue({ relativePath: 'a.flac', size: 10, lastModified: 1, cacheHit: false });
    batcher.enqueue({ relativePath: 'b.flac', size: 20, lastModified: 2, cacheHit: false });

    expect(batches).toHaveLength(0);

    vi.advanceTimersByTime(BATCH_FLUSH_INTERVAL_MS - 1);
    expect(batches).toHaveLength(0);

    vi.advanceTimersByTime(1);
    expect(batches).toHaveLength(1);
    expect(batches[0].items).toHaveLength(2);
    expect(batches[0].scanned).toBe(2);
    expect(batches[0].total).toBe(3);

    batcher.enqueue({ relativePath: 'c.flac', size: 30, lastModified: 3, cacheHit: false });
    batcher.flush();
    expect(batches).toHaveLength(2);
    expect(batches[1].items).toHaveLength(1);
    expect(batches[1].scanned).toBe(3);

    // Extra flush with empty buffer is a no-op
    batcher.flush();
    expect(batches).toHaveLength(2);
    batcher.dispose();
  });
});
