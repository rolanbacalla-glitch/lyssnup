import type { TrackChapter } from '../types/media';

const CONTAINER_BOXES = new Set(['moov', 'udta', 'trak', 'mdia', 'minf', 'stbl']);

function readFourCC(view: DataView, offset: number): string {
  if (offset + 4 > view.byteLength) return '';
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3)
  );
}

function readUint64BigEndianAsNumber(view: DataView, offset: number): number {
  const high = view.getUint32(offset, false);
  const low = view.getUint32(offset + 4, false);
  return high * 4294967296 + low;
}

/**
 * Parses Nero / Apple MP4 `chpl` chapter atoms from an `.m4b` / `.m4a` binary buffer.
 * Bounds-checked for untrusted local files; returns an empty array if no `chpl` atom exists.
 */
export function parseMp4ChplChapters(
  buffer: ArrayBuffer,
  totalDurationSeconds = 0
): TrackChapter[] {
  if (!buffer || buffer.byteLength < 16) return [];
  const view = new DataView(buffer);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const chapters: TrackChapter[] = [];

  const scanBoxes = (start: number, end: number, depth: number): boolean => {
    if (depth > 8) return false;
    let cursor = start;
    while (cursor + 8 <= end) {
      let boxSize = view.getUint32(cursor, false);
      const boxType = readFourCC(view, cursor + 4);
      let headerLen = 8;

      if (boxSize === 1) {
        if (cursor + 16 > end) break;
        boxSize = readUint64BigEndianAsNumber(view, cursor + 8);
        headerLen = 16;
      } else if (boxSize === 0) {
        boxSize = end - cursor;
      }

      if (boxSize < headerLen || cursor + boxSize > end) {
        break;
      }

      const payloadStart = cursor + headerLen;
      const boxEnd = cursor + boxSize;

      if (boxType === 'chpl') {
        // Nero chpl box layout: version(1), flags(3), reserved/unknown(4), entryCount(1 or 4 depending on version)
        if (payloadStart + 9 <= boxEnd) {
          const version = view.getUint8(payloadStart);
          let pos = payloadStart + 4; // skip version + flags
          let count = 0;
          if (version === 1) {
            if (pos + 5 <= boxEnd) {
              pos += 4; // reserved 4 bytes
              count = view.getUint8(pos);
              pos += 1;
            }
          } else {
            count = view.getUint8(pos);
            pos += 1;
          }

          for (let i = 0; i < count && pos + 9 <= boxEnd; i += 1) {
            // Timestamp in 100-nanosecond units (1e7 per second)
            const timestamp100ns = readUint64BigEndianAsNumber(view, pos);
            pos += 8;
            const titleLen = view.getUint8(pos);
            pos += 1;
            if (pos + titleLen > boxEnd) break;
            const titleBytes = new Uint8Array(buffer, pos, titleLen);
            pos += titleLen;
            const rawTitle = decoder.decode(titleBytes).replace(/\0/g, '').trim();
            const startTime = Math.max(0, Number((timestamp100ns / 10_000_000).toFixed(2)));

            chapters.push({
              id: `m4b-ch-${i + 1}`,
              title: rawTitle || `Chapter ${i + 1}`,
              startTime,
            });
          }
          return chapters.length > 0;
        }
      } else if (CONTAINER_BOXES.has(boxType)) {
        if (scanBoxes(payloadStart, boxEnd, depth + 1)) {
          return true;
        }
      }

      cursor = boxEnd;
    }
    return false;
  };

  scanBoxes(0, view.byteLength, 0);

  if (chapters.length === 0) return [];

  chapters.sort((a, b) => a.startTime - b.startTime);
  for (let i = 0; i < chapters.length; i += 1) {
    const nextStart = chapters[i + 1]?.startTime;
    const endTime =
      typeof nextStart === 'number'
        ? Math.max(chapters[i].startTime, nextStart)
        : totalDurationSeconds > chapters[i].startTime
          ? totalDurationSeconds
          : undefined;
    chapters[i] = {
      ...chapters[i],
      endTime,
      durationSeconds:
        typeof endTime === 'number'
          ? Math.max(0, Math.round(endTime - chapters[i].startTime))
          : undefined,
    };
  }

  return chapters;
}

/**
 * Extracts chapters from a local `.m4b` / `.m4a` audiobook file (reading head & tail windows so large books stay fast).
 */
export async function extractLocalAudiobookChapters(
  file: File,
  totalDurationSeconds = 0
): Promise<TrackChapter[]> {
  const lower = file.name.trim().toLowerCase();
  if (!lower.endsWith('.m4b') && !lower.endsWith('.m4a') && !lower.endsWith('.mp4')) {
    return [];
  }

  const MAX_SLICE = 2 * 1024 * 1024; // 2 MB window covers moov atoms at either file head or tail
  try {
    if (file.size <= MAX_SLICE * 2) {
      const fullBuf = await file.arrayBuffer();
      return parseMp4ChplChapters(fullBuf, totalDurationSeconds);
    }

    const headBuf = await file.slice(0, MAX_SLICE).arrayBuffer();
    const headChapters = parseMp4ChplChapters(headBuf, totalDurationSeconds);
    if (headChapters.length > 0) return headChapters;

    const tailBuf = await file.slice(Math.max(0, file.size - MAX_SLICE)).arrayBuffer();
    return parseMp4ChplChapters(tailBuf, totalDurationSeconds);
  } catch {
    return [];
  }
}

/**
 * Returns the active chapter for the given playback position in seconds.
 */
export function findActiveChapter(
  chapters: TrackChapter[] | undefined,
  currentTimeSeconds: number
): TrackChapter | null {
  if (!chapters || chapters.length === 0) return null;
  let active = chapters[0];
  for (const ch of chapters) {
    if (currentTimeSeconds + 0.25 >= ch.startTime) {
      active = ch;
    } else {
      break;
    }
  }
  return active;
}
