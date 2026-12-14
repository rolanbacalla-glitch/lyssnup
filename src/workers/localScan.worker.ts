import {
  analyzeLocalAudioFile,
  type AnalyzedAudioMetadata,
} from '../utils/audioFileAnalyzer';
import {
  isFingerprintMatch,
  type TrackFingerprint,
} from '../services/localMediaCacheService';

export const BATCH_FLUSH_INTERVAL_MS = 300;
export const DEFAULT_IDLE_CONCURRENCY = 4;
export const DEFAULT_PLAYING_CONCURRENCY = 2;

export interface LocalScanFileInput {
  file: File;
  relativePath: string;
}

export type LocalScanWorkerRequest =
  | {
      type: 'scan';
      files: LocalScanFileInput[];
      cachedFingerprints: Record<string, TrackFingerprint>;
      concurrency?: number;
    }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'cancel' }
  | { type: 'throttle'; isPlaying: boolean };

export interface LocalScanBatchItem {
  relativePath: string;
  size: number;
  lastModified: number;
  cacheHit: boolean;
  metadata?: AnalyzedAudioMetadata;
  error?: string;
}

export type LocalScanWorkerResponse =
  | {
      type: 'batch';
      items: LocalScanBatchItem[];
      scanned: number;
      total: number;
    }
  | {
      type: 'done';
      scanned: number;
      total: number;
      cancelled?: boolean;
    };

export interface PartitionedScanFiles {
  cacheHits: LocalScanBatchItem[];
  uncached: LocalScanFileInput[];
}

/**
 * Splits incoming files into immediate cache hits (matching size + lastModified)
 * and uncached files that require binary header parsing.
 */
export function partitionFilesByFingerprint(
  files: LocalScanFileInput[],
  cachedFingerprints: Record<string, TrackFingerprint>
): PartitionedScanFiles {
  const cacheHits: LocalScanBatchItem[] = [];
  const uncached: LocalScanFileInput[] = [];

  for (const entry of files) {
    const current: TrackFingerprint = {
      size: entry.file.size,
      lastModified: entry.file.lastModified,
    };
    const cached = cachedFingerprints[entry.relativePath];
    if (isFingerprintMatch(cached, current)) {
      cacheHits.push({
        relativePath: entry.relativePath,
        size: current.size,
        lastModified: current.lastModified,
        cacheHit: true,
      });
    } else {
      uncached.push(entry);
    }
  }

  return { cacheHits, uncached };
}

export interface ScanBatcher {
  enqueue: (item: LocalScanBatchItem) => void;
  flush: () => void;
  dispose: () => void;
  getScannedCount: () => number;
}

/**
 * Buffers scanned items and flushes them on a fixed interval (default 300 ms)
 * so the main thread receives steady, low-overhead UI updates.
 */
export function createScanBatcher(
  total: number,
  onFlush: (batch: { items: LocalScanBatchItem[]; scanned: number; total: number }) => void,
  intervalMs = BATCH_FLUSH_INTERVAL_MS
): ScanBatcher {
  let buffer: LocalScanBatchItem[] = [];
  let scanned = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (buffer.length === 0) return;
    const items = buffer;
    buffer = [];
    onFlush({ items, scanned, total });
  };

  const enqueue = (item: LocalScanBatchItem) => {
    buffer.push(item);
    scanned += 1;
    if (timer === null) {
      timer = setTimeout(flush, intervalMs);
    }
  };

  const dispose = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    buffer = [];
  };

  return {
    enqueue,
    flush,
    dispose,
    getScannedCount: () => scanned,
  };
}

// Worker runtime state
let activeScanId = 0;
let isPaused = false;
let isCancelled = false;
let isPlaying = false;
let requestedConcurrency: number | undefined;
let resumeResolvers: Array<() => void> = [];

function resolveConcurrency(): number {
  if (isPlaying) {
    return requestedConcurrency
      ? Math.min(requestedConcurrency, DEFAULT_PLAYING_CONCURRENCY)
      : DEFAULT_PLAYING_CONCURRENCY;
  }
  return requestedConcurrency && requestedConcurrency > 0
    ? Math.floor(requestedConcurrency)
    : DEFAULT_IDLE_CONCURRENCY;
}

function waitWhilePaused(): Promise<void> {
  if (!isPaused || isCancelled) return Promise.resolve();
  return new Promise((resolve) => {
    resumeResolvers.push(resolve);
  });
}

function wakePausedWaiters(): void {
  const waiters = resumeResolvers;
  resumeResolvers = [];
  for (const resolve of waiters) {
    resolve();
  }
}

function postWorkerMessage(message: LocalScanWorkerResponse): void {
  if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    self.postMessage(message);
  }
}

async function runScan(
  scanId: number,
  files: LocalScanFileInput[],
  cachedFingerprints: Record<string, TrackFingerprint>,
  concurrency?: number
): Promise<void> {
  isPaused = false;
  isCancelled = false;
  requestedConcurrency = concurrency;

  const total = files.length;
  const { cacheHits, uncached } = partitionFilesByFingerprint(files, cachedFingerprints);

  let scanned = 0;

  // Emit all cache hits immediately in a single batch
  if (cacheHits.length > 0) {
    scanned += cacheHits.length;
    postWorkerMessage({
      type: 'batch',
      items: cacheHits,
      scanned,
      total,
    });
  }

  if (uncached.length === 0 || isCancelled || scanId !== activeScanId) {
    postWorkerMessage({
      type: 'done',
      scanned,
      total,
      cancelled: isCancelled,
    });
    return;
  }

  const batcher = createScanBatcher(
    total,
    ({ items, scanned: batcherScanned }) => {
      postWorkerMessage({
        type: 'batch',
        items,
        scanned: cacheHits.length + batcherScanned,
        total,
      });
    },
    BATCH_FLUSH_INTERVAL_MS
  );

  let nextIndex = 0;
  let inFlight = 0;

  await new Promise<void>((resolveAll) => {
    const pump = () => {
      if (isCancelled || scanId !== activeScanId) {
        if (inFlight === 0) resolveAll();
        return;
      }

      if (isPaused) {
        void waitWhilePaused().then(() => pump());
        return;
      }

      const limit = Math.max(1, resolveConcurrency());
      while (!isPaused && !isCancelled && scanId === activeScanId && inFlight < limit && nextIndex < uncached.length) {
        const entry = uncached[nextIndex++];
        inFlight += 1;

        void analyzeLocalAudioFile(entry.file, entry.relativePath)
          .then((metadata) => {
            if (isCancelled || scanId !== activeScanId) return;
            batcher.enqueue({
              relativePath: entry.relativePath,
              size: entry.file.size,
              lastModified: entry.file.lastModified,
              cacheHit: false,
              metadata,
            });
          })
          .catch((err: unknown) => {
            if (isCancelled || scanId !== activeScanId) return;
            batcher.enqueue({
              relativePath: entry.relativePath,
              size: entry.file.size,
              lastModified: entry.file.lastModified,
              cacheHit: false,
              error: err instanceof Error ? err.message : 'Failed to analyse audio file',
            });
          })
          .finally(() => {
            inFlight -= 1;
            if (isCancelled || scanId !== activeScanId) {
              if (inFlight === 0) resolveAll();
              return;
            }
            if (nextIndex >= uncached.length && inFlight === 0) {
              resolveAll();
            } else {
              pump();
            }
          });
      }

      if (nextIndex >= uncached.length && inFlight === 0) {
        resolveAll();
      }
    };

    pump();
  });

  if (scanId !== activeScanId) {
    batcher.dispose();
    return;
  }

  batcher.flush();
  const finalScanned = cacheHits.length + batcher.getScannedCount();
  batcher.dispose();

  postWorkerMessage({
    type: 'done',
    scanned: finalScanned,
    total,
    cancelled: isCancelled,
  });
}

// Register worker message handler only when running inside a Web Worker context
if (
  typeof self !== 'undefined' &&
  typeof self.addEventListener === 'function' &&
  typeof (self as unknown as { document?: unknown }).document === 'undefined'
) {
  self.addEventListener('message', (event: MessageEvent<LocalScanWorkerRequest>) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'scan': {
        activeScanId += 1;
        wakePausedWaiters();
        void runScan(activeScanId, msg.files, msg.cachedFingerprints ?? {}, msg.concurrency);
        break;
      }
      case 'pause': {
        isPaused = true;
        break;
      }
      case 'resume': {
        isPaused = false;
        wakePausedWaiters();
        break;
      }
      case 'cancel': {
        isCancelled = true;
        isPaused = false;
        wakePausedWaiters();
        break;
      }
      case 'throttle': {
        isPlaying = Boolean(msg.isPlaying);
        break;
      }
    }
  });
}
