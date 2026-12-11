import { describe, expect, it } from 'vitest';
import {
  formatTime,
  getActiveLyricIndex,
  hasSubstantiveLyrics,
  parseLRC,
} from '../../src/utils/lrcParser';

describe('lrcParser', () => {
  it('returns empty array for blank or null LRC input', () => {
    expect(parseLRC('')).toEqual([]);
    expect(parseLRC(null)).toEqual([]);
    expect(parseLRC('   \n\n  ')).toEqual([]);
  });

  it('parses single and multi-timestamp lines in chronological order', () => {
    const raw = [
      '[ar:Test Artist]',
      '[00:12.50]Second line',
      '[00:02.100][00:25.5]Repeated chorus',
      '[00:05.00]   ',
    ].join('\n');

    const lines = parseLRC(raw);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toEqual({ time: 2.1, text: 'Repeated chorus' });
    expect(lines[1]).toEqual({ time: 12.5, text: 'Second line' });
    expect(lines[2]).toEqual({ time: 25.5, text: 'Repeated chorus' });
  });

  it('detects substantive lyrics vs instrumental placeholders', () => {
    expect(
      hasSubstantiveLyrics([
        { time: 1, text: '♪' },
        { time: 4, text: '(Instrumental)' },
        { time: 8, text: '...' },
      ])
    ).toBe(false);

    expect(
      hasSubstantiveLyrics([
        { time: 1, text: 'Walking through the quiet rain' },
      ])
    ).toBe(false);

    expect(
      hasSubstantiveLyrics([
        { time: 1, text: 'Walking through the quiet rain' },
        { time: 5, text: 'Listening to midnight radio' },
      ])
    ).toBe(true);
  });

  it('resolves active lyric line index with 120ms lookahead', () => {
    const lines = [
      { time: 5, text: 'Line 1' },
      { time: 10, text: 'Line 2' },
      { time: 18, text: 'Line 3' },
    ];
    expect(getActiveLyricIndex(lines, 0)).toBe(-1);
    expect(getActiveLyricIndex(lines, 4.9)).toBe(0);
    expect(getActiveLyricIndex(lines, 9.95)).toBe(1);
    expect(getActiveLyricIndex(lines, 24)).toBe(2);
    expect(getActiveLyricIndex([], 10)).toBe(-1);
  });

  it('formats playback durations safely', () => {
    expect(formatTime(-5)).toBe('0:00');
    expect(formatTime(Number.NaN)).toBe('0:00');
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65.9)).toBe('1:05');
    expect(formatTime(3661)).toBe('61:01');
  });
});
