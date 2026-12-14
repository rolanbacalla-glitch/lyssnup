import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import cobaltHorizonCover from '../assets/images/album_cobalt_horizon_1795936405558.webp';
import { debugLogger } from '../services/debugLogger';
import {
  isFileSystemAccessSupported,
  listSavedDirectoryHandles,
  pickAndPersistDirectoryHandle,
  reconnectSavedDirectoryHandle,
  removeSavedDirectoryHandle,
  type SavedLocalFolderRecord,
} from '../services/localFolderHandleService';
import { ensureAcceptableAlbumArtwork } from '../services/metadataEnrichmentService';
import type {
  FolderImportSummary,
  LocalScanProgress,
  SkippedAudioFileReport,
  Track,
  UPnPContainer,
  UPnPServer,
} from '../types/media';
import { groupTracksIntoAlbums } from '../utils/albumGrouping';
import {
  analyzeLocalAudioFile,
  checkUnsupportedAudioReason,
  extractFilesFromDataTransfer,
  isFolderCoverImageFilename,
  isSupportedAudioFilename,
  probeAndVerifyAudioPlayable,
  scoreCoverImageCandidate,
  type FileWithRelativePath,
} from '../utils/audioFileAnalyzer';
import {
  attemptUniversalAudioTranscode,
  createCanonicalAudioObjectUrl,
  isPlaylistOrSidecarFile,
  parseM3uTrackOrderMap,
} from '../utils/universalAudioTranscoder';
import { extractLocalAudiobookChapters } from '../utils/audiobookChapterParser';

export interface UseLibraryImportOptions {
  queue: Track[];
  isPlaying: boolean;
  setQueue: Dispatch<SetStateAction<Track[]>>;
  setCatalogTracks: Dispatch<SetStateAction<Track[]>>;
  setUpnpServers: Dispatch<SetStateAction<UPnPServer[]>>;
  patchTracksByIds: (trackIds: Set<string>, patch: Partial<Track>) => void;
  loadAndPlayIndex: (
    nextIndex: number,
    nextQueue: Track[],
    autoPlay: boolean,
    seekStart?: number,
    options?: { isInitialRestore?: boolean; isInitialAutoplay?: boolean }
  ) => Promise<void>;
  enrichActiveRadioOrTrack: (track: Track) => Promise<void>;
  showToast: (msg: string) => void;
}

const INITIAL_SCAN_PROGRESS: LocalScanProgress = {
  isScanning: false,
  isPaused: false,
  scanned: 0,
  total: 0,
  currentFolder: '',
};

const BATCH_FLUSH_INTERVAL_MS = 300;
const BATCH_FLUSH_SIZE = 25;
const BULK_IMPORT_THRESHOLD = 10;
const SAFE_QUEUE_LIMIT = 50;

const yieldToEventLoop = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

export function useLibraryImport({
  queue,
  isPlaying,
  setQueue,
  setCatalogTracks,
  setUpnpServers,
  patchTracksByIds,
  loadAndPlayIndex,
  enrichActiveRadioOrTrack,
  showToast,
}: UseLibraryImportOptions) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef(0);
  const cancelRef = useRef<boolean>(false);
  const pauseRef = useRef<boolean>(false);
  const isPlayingRef = useRef<boolean>(isPlaying);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [folderImportSummary, setFolderImportSummary] = useState<FolderImportSummary | null>(
    null
  );
  const [isImportingFolder, setIsImportingFolder] = useState<boolean>(false);
  const [scanProgress, setScanProgress] = useState<LocalScanProgress>(INITIAL_SCAN_PROGRESS);
  const [savedFolderHandles, setSavedFolderHandles] = useState<SavedLocalFolderRecord[]>([]);
  const [connectedFolderIds, setConnectedFolderIds] = useState<string[]>([]);
  const [reconnectingFolderId, setReconnectingFolderId] = useState<string | null>(null);

  const hasPersistentFolderSupport = isFileSystemAccessSupported();

  const pauseScan = useCallback(() => {
    pauseRef.current = true;
    setScanProgress((prev) => (prev.isScanning ? { ...prev, isPaused: true } : prev));
  }, []);

  const resumeScan = useCallback(() => {
    pauseRef.current = false;
    setScanProgress((prev) => (prev.isScanning ? { ...prev, isPaused: false } : prev));
  }, []);

  const cancelScan = useCallback(() => {
    cancelRef.current = true;
    pauseRef.current = false;
    setScanProgress((prev) => ({ ...prev, isScanning: false, isPaused: false }));
  }, []);

  const refreshSavedFolders = useCallback(async () => {
    const records = await listSavedDirectoryHandles();
    setSavedFolderHandles(records);
  }, []);

  useEffect(() => {
    void refreshSavedFolders();
  }, [refreshSavedFolders]);

  const handleIngestAudioFiles = useCallback(
    async (
      rawInput: FileList | File[] | FileWithRelativePath[],
      options?: { isFolderMount?: boolean; switchToLibraryOrUpnp?: boolean }
    ) => {
      const normalizedEntries: FileWithRelativePath[] = Array.from(
        rawInput as ArrayLike<File | FileWithRelativePath>
      ).map((item) => {
        if ('file' in item && item.file instanceof File) {
          return item;
        }
        const f = item as File & { webkitRelativePath?: string };
        return {
          file: f,
          relativePath: f.webkitRelativePath || f.name,
        };
      });

      if (normalizedEntries.length === 0) return;

      setIsImportingFolder(true);

      try {
        const folderCoverBest = new Map<string, { score: number; file: File }>();
        for (const entry of normalizedEntries) {
          if (isFolderCoverImageFilename(entry.file.name)) {
            const score = scoreCoverImageCandidate(entry.file.name, entry.file.size);
            if (score < 0) continue;
            const parts = entry.relativePath.split('/').filter(Boolean);
            const dirKey = parts.length > 1 ? parts.slice(0, -1).join('/') : '__root__';
            const existing = folderCoverBest.get(dirKey);
            if (!existing || score > existing.score) {
              folderCoverBest.set(dirKey, { score, file: entry.file });
            }
          }
        }

        const folderCovers = new Map<string, string>();
        for (const [dirKey, best] of folderCoverBest.entries()) {
          folderCovers.set(dirKey, URL.createObjectURL(best.file));
        }

        const m3uTrackOrderByDir = new Map<string, Map<string, number>>();
        for (const entry of normalizedEntries) {
          const lower = entry.file.name.trim().toLowerCase();
          if (lower.endsWith('.m3u') || lower.endsWith('.m3u8')) {
            const parts = entry.relativePath.split('/').filter(Boolean);
            const dirKey = parts.length > 1 ? parts.slice(0, -1).join('/') : '__root__';
            const parsedOrder = await parseM3uTrackOrderMap(entry.file);
            if (parsedOrder.size > 0) {
              const existing = m3uTrackOrderByDir.get(dirKey) ?? new Map<string, number>();
              for (const [k, v] of parsedOrder.entries()) {
                if (!existing.has(k)) {
                  existing.set(k, v);
                }
              }
              m3uTrackOrderByDir.set(dirKey, existing);
            }
          }
        }

        const skippedFiles: SkippedAudioFileReport[] = [];
        const candidateAudioEntries: FileWithRelativePath[] = [];

        for (const entry of normalizedEntries) {
          const fname = entry.file.name.trim();
          if (!fname || fname.startsWith('.')) {
            continue;
          }

          if (isPlaylistOrSidecarFile(fname, entry.file.type)) {
            continue;
          }

          if (isSupportedAudioFilename(fname, entry.file.type)) {
            candidateAudioEntries.push(entry);
            continue;
          }

          const unsupportedReason = checkUnsupportedAudioReason(fname);
          if (unsupportedReason) {
            candidateAudioEntries.push(entry);
          }
        }

        if (candidateAudioEntries.length === 0) {
          if (skippedFiles.length > 0) {
            showToast(
              `Skipped ${skippedFiles.length} unsupported audio file${skippedFiles.length === 1 ? '' : 's'} (${skippedFiles[0].ext}).`
            );
          } else {
            showToast(
              'No supported audio files found. Supported: FLAC, WAV, MP3, M4A/ALAC, AAC, OGG, OPUS, AIFF, DSF/DFF.'
            );
          }
          return;
        }

        const newTracks: Track[] = [];
        const pendingBatch: Track[] = [];
        const dirEmbeddedCovers = new Map<string, string>();
        const formatTotals = new Map<string, { count: number; bitrateSum: number }>();
        let losslessCount = 0;
        let lossyCount = 0;
        let totalBitrateSum = 0;
        let detectedRootFolder = '';
        let lastFlushAt = performance.now();
        let chunkProcessed = 0;
        let wasCancelled = false;

        const isBulkImport = candidateAudioEntries.length > BULK_IMPORT_THRESHOLD;

        cancelRef.current = false;
        pauseRef.current = false;
        setScanProgress({
          isScanning: true,
          isPaused: false,
          scanned: 0,
          total: candidateAudioEntries.length,
          currentFolder: '',
        });

        const flushBatch = () => {
          if (pendingBatch.length === 0) return;
          const batchToFlush = pendingBatch.splice(0, pendingBatch.length);
          const batchRootName =
            detectedRootFolder ||
            batchToFlush[0]?.album ||
            batchToFlush[0]?.folderName ||
            'Local Computer Music Drive';

          setCatalogTracks((prev) => [...batchToFlush, ...prev]);

          setUpnpServers((prev) => {
            const existingLocalServer = prev.find((s) => s.id === 'upnp-local-drive');
            const combinedLocalTracks = existingLocalServer
              ? [
                  ...batchToFlush,
                  ...existingLocalServer.containers.flatMap((c) => c.tracks),
                ]
              : batchToFlush;

            const allLocalAlbums = groupTracksIntoAlbums(combinedLocalTracks);

            const containers: UPnPContainer[] = allLocalAlbums.map((alb, idx) => ({
              id: `local-album-container-${idx}-${alb.key.replace(/[^a-z0-9]+/g, '-')}`,
              title: `${alb.artist} — ${alb.album}`,
              itemCount: alb.tracks.length,
              tracks: alb.tracks,
            }));

            const localDriveServer: UPnPServer = {
              id: 'upnp-local-drive',
              name: `Local Drive · ${batchRootName}`,
              manufacturer: 'Computer Local File System Bridge',
              model: `${allLocalAlbums.length} Albums · Direct Lossless & Bitrate Mount`,
              ipAddress: '127.0.0.1 (Local Drive)',
              status: 'online',
              containers,
            };

            const others = prev.filter((s) => s.id !== 'upnp-local-drive');
            return [localDriveServer, ...others];
          });

          lastFlushAt = performance.now();
        };

        for (let i = 0; i < candidateAudioEntries.length; i += 1) {
          if (cancelRef.current) {
            wasCancelled = true;
            break;
          }

          while (pauseRef.current && !cancelRef.current) {
            await new Promise<void>((resolve) => setTimeout(resolve, 120));
          }

          if (cancelRef.current) {
            wasCancelled = true;
            break;
          }

          const entry = candidateAudioEntries[i];
          const { file, relativePath } = entry;
          const lowerName = file.name.toLowerCase();
          let objectUrl: string | undefined = createCanonicalAudioObjectUrl(file);

          const analysis = await analyzeLocalAudioFile(file, relativePath, 0);

          let finalDuration = analysis.durationSeconds;
          let finalQualityBadge = analysis.qualityBadge;
          let finalSampleRate = analysis.sampleRateLabel;
          let finalBitDepth = analysis.bitDepth;

          const requiresDirectTranscode =
            lowerName.endsWith('.aiff') ||
            lowerName.endsWith('.aif') ||
            lowerName.endsWith('.aifc') ||
            lowerName.endsWith('.dsf') ||
            lowerName.endsWith('.dff') ||
            lowerName.endsWith('.au') ||
            lowerName.endsWith('.snd');

          if (!isBulkImport) {
            if (requiresDirectTranscode || !analysis.hasValidBinaryHeader || finalDuration <= 0) {
              const playability = requiresDirectTranscode
                ? { playable: false, duration: 0 }
                : await probeAndVerifyAudioPlayable(objectUrl);

              if (!playability.playable) {
                const transcoded = await attemptUniversalAudioTranscode(file);
                if (transcoded) {
                  if (objectUrl) URL.revokeObjectURL(objectUrl);
                  objectUrl = transcoded.objectUrl;
                  if (transcoded.durationSeconds > 0) {
                    finalDuration = transcoded.durationSeconds;
                  }
                  const rateKhz = Number((transcoded.sampleRateHz / 1000).toFixed(1));
                  finalQualityBadge = `${transcoded.transcodedFrom} · ${transcoded.bitDepthNum}-bit/${rateKhz}kHz PCM`;
                  finalSampleRate = `${rateKhz} kHz`;
                  finalBitDepth = `${transcoded.bitDepthNum}-bit`;
                } else {
                  if (objectUrl) URL.revokeObjectURL(objectUrl);
                  objectUrl = undefined;
                  if (finalDuration <= 0) {
                    finalDuration = 210;
                  }
                }
              } else if (playability.duration > 0) {
                finalDuration = playability.duration;
              }
            }
          } else if (finalDuration <= 0) {
            finalDuration = 210;
          }

          const pathParts = (relativePath || file.name).split('/').filter(Boolean);
          if (!detectedRootFolder && pathParts.length > 1) {
            detectedRootFolder = pathParts[0];
          }
          const dirKey = pathParts.length > 1 ? pathParts.slice(0, -1).join('/') : '__root__';
          const parentDirKey =
            pathParts.length > 2 ? pathParts.slice(0, -2).join('/') : '';
          const currentFolderName =
            pathParts.length > 1 ? pathParts[pathParts.length - 2] : detectedRootFolder || file.name;

          const m3uOrderMap = m3uTrackOrderByDir.get(dirKey);
          const resolvedTrackNumber =
            analysis.trackNumber ?? m3uOrderMap?.get(file.name.trim().toLowerCase());

          let resolvedEmbeddedCover = dirEmbeddedCovers.get(dirKey);
          if (analysis.embeddedCoverUrl) {
            if (!resolvedEmbeddedCover) {
              dirEmbeddedCovers.set(dirKey, analysis.embeddedCoverUrl);
              resolvedEmbeddedCover = analysis.embeddedCoverUrl;
            } else if (
              analysis.embeddedCoverUrl !== resolvedEmbeddedCover &&
              analysis.embeddedCoverUrl.startsWith('blob:')
            ) {
              URL.revokeObjectURL(analysis.embeddedCoverUrl);
            }
          }

          const folderCover =
            resolvedEmbeddedCover ||
            folderCovers.get(dirKey) ||
            (parentDirKey ? folderCovers.get(parentDirKey) : undefined) ||
            folderCovers.get(pathParts[0] || '') ||
            cobaltHorizonCover;

          const prevFmt = formatTotals.get(analysis.format) ?? { count: 0, bitrateSum: 0 };
          formatTotals.set(analysis.format, {
            count: prevFmt.count + 1,
            bitrateSum: prevFmt.bitrateSum + analysis.bitrateKbps,
          });

          if (analysis.isLossless) {
            losslessCount += 1;
          } else {
            lossyCount += 1;
          }
          totalBitrateSum += analysis.bitrateKbps;

          const isM4bAudiobook = lowerName.endsWith('.m4b');
          const extractedChapters =
            isM4bAudiobook || lowerName.endsWith('.m4a')
              ? await extractLocalAudiobookChapters(file, finalDuration)
              : [];

          const sourceType = isM4bAudiobook
            ? 'audiobook'
            : options?.isFolderMount || pathParts.length > 1
              ? 'upnp'
              : 'local';

          const track: Track = {
            id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            title: analysis.title,
            artist: analysis.artist,
            album: analysis.album,
            duration: finalDuration,
            coverUrl: folderCover,
            palette: {
              primary: analysis.isLossless ? '#10b981' : '#1d4ed8',
              secondary: '#0f172a',
              tertiary: '#f59e0b',
              glow: analysis.isLossless
                ? 'rgba(16, 185, 129, 0.42)'
                : 'rgba(29, 78, 216, 0.45)',
            },
            source: sourceType,
            isSpokenWord: isM4bAudiobook || extractedChapters.length > 0,
            audiobookProvider: isM4bAudiobook ? 'local' : undefined,
            chapters: extractedChapters.length > 0 ? extractedChapters : undefined,
            qualityBadge: isM4bAudiobook
              ? extractedChapters.length > 0
                ? `M4B · ${extractedChapters.length} Chapters`
                : 'M4B Audiobook'
              : finalQualityBadge,
            sampleRate: finalSampleRate,
            bitDepth: finalBitDepth,
            format: isM4bAudiobook ? 'M4B' : analysis.format,
            bitrateKbps: analysis.bitrateKbps,
            bitrateMode: analysis.bitrateMode,
            isLossless: analysis.isLossless,
            qualityTierLabel: analysis.qualityTierLabel,
            fileSizeLabel: analysis.fileSizeLabel,
            folderName: analysis.folderName,
            relativePath: analysis.relativePath,
            trackNumber: resolvedTrackNumber,
            discNumber: analysis.discNumber,
            lrcLyrics: '',
            objectUrl,
          };

          newTracks.push(track);
          pendingBatch.push(track);
          chunkProcessed += 1;

          const now = performance.now();
          const shouldFlush =
            pendingBatch.length >= BATCH_FLUSH_SIZE || now - lastFlushAt >= BATCH_FLUSH_INTERVAL_MS;
          if (shouldFlush) {
            flushBatch();
          }

          const chunkSize = isPlayingRef.current ? 2 : 4;
          if (chunkProcessed >= chunkSize || shouldFlush || i === candidateAudioEntries.length - 1) {
            chunkProcessed = 0;
            setScanProgress({
              isScanning: !cancelRef.current,
              isPaused: pauseRef.current,
              scanned: i + 1,
              total: candidateAudioEntries.length,
              currentFolder: currentFolderName,
            });
            await yieldToEventLoop();
          }
        }

        flushBatch();

        if (newTracks.length === 0) {
          if (wasCancelled) {
            showToast('Library scan cancelled.');
          } else {
            showToast(
              `None of the selected files could be decoded by the browser (${skippedFiles.length} unsupported).`
            );
          }
          return;
        }

        const rootFolderName =
          detectedRootFolder ||
          newTracks[0]?.album ||
          newTracks[0]?.folderName ||
          'Local Computer Music Drive';

        const groupedNewAlbums = groupTracksIntoAlbums(newTracks);

        const formatBreakdown = Array.from(formatTotals.entries()).map(
          ([format, stats]) => ({
            format,
            count: stats.count,
            avgBitrateKbps: Math.round(stats.bitrateSum / Math.max(1, stats.count)),
          })
        );

        setFolderImportSummary({
          rootFolderName,
          importedAt: new Date().toISOString(),
          totalFilesScanned: normalizedEntries.length,
          playableTracksImported: newTracks.length,
          albumsDetected: groupedNewAlbums.length,
          artworkFilesMatched: folderCovers.size + dirEmbeddedCovers.size,
          highResCoversUpgraded: 0,
          losslessCount,
          lossyCount,
          averageBitrateKbps: Math.round(totalBitrateSum / newTracks.length),
          formatBreakdown,
          skippedAudioFiles: skippedFiles,
        });

        const sortedAlbumTracks = groupedNewAlbums.flatMap((a) => a.tracks);
        const shouldSkipQueue =
          Boolean(options?.isFolderMount) || sortedAlbumTracks.length > SAFE_QUEUE_LIMIT;

        debugLogger.implementation(
          'LibraryImport',
          `Imported ${sortedAlbumTracks.length} track(s) across ${groupedNewAlbums.length} album(s)`,
          {
            rootFolderName,
            losslessCount,
            lossyCount,
            skippedCount: skippedFiles.length,
            wasCancelled,
            queuedDirectly: !shouldSkipQueue,
          }
        );

        if (shouldSkipQueue) {
          showToast(
            wasCancelled
              ? `Scan cancelled — added ${sortedAlbumTracks.length} ${sortedAlbumTracks.length === 1 ? 'track' : 'tracks'} across ${groupedNewAlbums.length} ${groupedNewAlbums.length === 1 ? 'album' : 'albums'} from "${rootFolderName}" to your library.`
              : `Added ${groupedNewAlbums.length} ${groupedNewAlbums.length === 1 ? 'album' : 'albums'} (${sortedAlbumTracks.length} ${sortedAlbumTracks.length === 1 ? 'track' : 'tracks'}) from "${rootFolderName}" to your library.`
          );
        } else {
          const nextQueue = [...queue, ...sortedAlbumTracks];
          const firstNewIndex = queue.length;
          setQueue(nextQueue);

          showToast(
            groupedNewAlbums.length === 1 && sortedAlbumTracks.length === 1
              ? `Mounted "${sortedAlbumTracks[0].title}" · ${sortedAlbumTracks[0].bitrateKbps} kbps ${sortedAlbumTracks[0].format}`
              : `Mounted ${groupedNewAlbums.length} ${groupedNewAlbums.length === 1 ? 'Album' : 'Albums'} (${sortedAlbumTracks.length} tracks) from "${rootFolderName}"`
          );

          if (!isPlaying) {
            await loadAndPlayIndex(firstNewIndex, nextQueue, true);
          }
          void enrichActiveRadioOrTrack(sortedAlbumTracks[0]);
        }

        void (async () => {
          let upgradedAlbumsCount = 0;
          for (const alb of groupedNewAlbums) {
            const artResult = await ensureAcceptableAlbumArtwork({
              artist: alb.artist,
              album: alb.album,
              title: alb.tracks[0]?.title,
              candidateCoverUrl: alb.coverUrl,
              fallbackCoverUrl: cobaltHorizonCover,
            });

            const ids = new Set(alb.tracks.map((t) => t.id));
            patchTracksByIds(ids, {
              coverUrl: artResult.coverUrl,
              coverResolution: artResult.resolutionLabel,
              coverSource: artResult.source,
              artworkUpgraded: artResult.wasUpgraded,
            });

            if (artResult.wasUpgraded) {
              upgradedAlbumsCount += 1;
              setFolderImportSummary((prev) =>
                prev
                  ? {
                      ...prev,
                      highResCoversUpgraded: upgradedAlbumsCount,
                    }
                  : prev
              );
            }
          }
        })();
      } finally {
        setIsImportingFolder(false);
        setScanProgress(INITIAL_SCAN_PROGRESS);
        pauseRef.current = false;
        cancelRef.current = false;
      }
    },
    [
      enrichActiveRadioOrTrack,
      isPlaying,
      loadAndPlayIndex,
      patchTracksByIds,
      queue,
      setCatalogTracks,
      setQueue,
      setUpnpServers,
      showToast,
    ]
  );

  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        dragCounterRef.current += 1;
        setIsDraggingFile(true);
      }
    };

    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };

    const onDragLeave = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
        if (dragCounterRef.current === 0) {
          setIsDraggingFile(false);
        }
      }
    };

    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDraggingFile(false);
      if (e.dataTransfer) {
        const extracted = await extractFilesFromDataTransfer(e.dataTransfer);
        if (extracted.length > 0) {
          const isFolder = extracted.some((item) => item.relativePath.includes('/'));
          void handleIngestAudioFiles(extracted, { isFolderMount: isFolder });
        }
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);

    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleIngestAudioFiles]);

  const triggerFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const triggerFolderPicker = useCallback(() => {
    const input = folderInputRef.current;
    if (!input) return;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.click();
  }, []);

  const handleMountPersistentFolder = useCallback(async () => {
    if (!hasPersistentFolderSupport) {
      triggerFolderPicker();
      return;
    }

    setIsImportingFolder(true);
    try {
      const result = await pickAndPersistDirectoryHandle();
      if (result.status === 'cancelled') {
        return;
      }
      if (result.status === 'fallback_required') {
        triggerFolderPicker();
        return;
      }

      await refreshSavedFolders();
      setConnectedFolderIds((prev) =>
        prev.includes(result.record.id) ? prev : [...prev, result.record.id]
      );

      if (result.files.length === 0) {
        showToast(`Saved "${result.record.name}", but no playable audio files were found.`);
        return;
      }

      await handleIngestAudioFiles(result.files, { isFolderMount: true });
    } finally {
      setIsImportingFolder(false);
    }
  }, [
    handleIngestAudioFiles,
    hasPersistentFolderSupport,
    refreshSavedFolders,
    showToast,
    triggerFolderPicker,
  ]);

  const handleReconnectSavedFolder = useCallback(
    async (folderId: string) => {
      setReconnectingFolderId(folderId);
      try {
        const result = await reconnectSavedDirectoryHandle(folderId);
        if (result.status === 'permission_denied') {
          showToast('Folder access was not granted. Click Reconnect again to allow read access.');
          return;
        }
        if (result.status === 'not_found') {
          await removeSavedDirectoryHandle(folderId);
          await refreshSavedFolders();
          showToast('That folder could no longer be found on disk and was removed.');
          return;
        }
        if (result.status === 'error') {
          showToast(result.message);
          return;
        }

        await refreshSavedFolders();
        setConnectedFolderIds((prev) =>
          prev.includes(result.record.id) ? prev : [...prev, result.record.id]
        );

        if (result.files.length === 0) {
          showToast(`Reconnected "${result.record.name}", but no playable audio files were found.`);
          return;
        }

        await handleIngestAudioFiles(result.files, { isFolderMount: true });
      } finally {
        setReconnectingFolderId(null);
      }
    },
    [handleIngestAudioFiles, refreshSavedFolders, showToast]
  );

  const handleRemoveSavedFolder = useCallback(
    async (folderId: string) => {
      await removeSavedDirectoryHandle(folderId);
      setConnectedFolderIds((prev) => prev.filter((id) => id !== folderId));
      await refreshSavedFolders();
      showToast('Removed saved folder shortcut.');
    },
    [refreshSavedFolders, showToast]
  );

  return {
    fileInputRef,
    folderInputRef,
    isDraggingFile,
    folderImportSummary,
    isImportingFolder,
    scanProgress,
    pauseScan,
    resumeScan,
    cancelScan,
    savedFolderHandles,
    connectedFolderIds,
    reconnectingFolderId,
    hasPersistentFolderSupport,
    handleIngestAudioFiles,
    triggerFilePicker,
    triggerFolderPicker,
    handleMountPersistentFolder,
    handleReconnectSavedFolder,
    handleRemoveSavedFolder,
  };
}
