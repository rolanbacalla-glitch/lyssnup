import type { LyricLine } from '../types/media';

const TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;

export function parseLRC(lrcText?: string | null): LyricLine[] {
  if (!lrcText || !lrcText.trim()) return [];

  const parsed: LyricLine[] = [];
  const lines = lrcText.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const matches = [...trimmed.matchAll(TIMESTAMP_REGEX)];
    if (matches.length === 0) continue;

    const lyricContent = trimmed.replace(TIMESTAMP_REGEX, '').trim();
    if (!lyricContent) continue;

    for (const match of matches) {
      const minutes = Number.parseInt(match[1], 10);
      const seconds = Number.parseInt(match[2], 10);
      const fracStr = match[3] ?? '0';
      const fracSeconds =
        fracStr.length === 3
          ? Number.parseInt(fracStr, 10) / 1000
          : fracStr.length === 2
            ? Number.parseInt(fracStr, 10) / 100
            : Number.parseInt(fracStr, 10) / 10;

      const time = minutes * 60 + seconds + fracSeconds;
      parsed.push({ time, text: lyricContent });
    }
  }

  return parsed.sort((a, b) => a.time - b.time);
}

const PLACEHOLDER_LYRIC_REGEX =
  /^(?:[\s♪♫♬♩🎵🎶•·….,\-—–~_*|\\/()[\]]+|(?:\(|\[)?\s*(?:instrumental|music|interlude|outro|intro|solo|no lyrics)\s*(?:\)|\])?)$/i;

export function hasSubstantiveLyrics(lines: LyricLine[]): boolean {
  if (!Array.isArray(lines) || lines.length === 0) return false;
  let meaningfulCount = 0;
  for (const line of lines) {
    const text = (line.text || '').trim();
    if (!text) continue;
    if (PLACEHOLDER_LYRIC_REGEX.test(text)) continue;
    if (/[\p{L}\p{N}]/u.test(text)) {
      meaningfulCount += 1;
      if (meaningfulCount >= 2) return true;
    }
  }
  return false;
}

export function getActiveLyricIndex(lines: LyricLine[], currentTime: number): number {
  if (lines.length === 0) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    if (currentTime + 0.12 >= lines[i].time) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
