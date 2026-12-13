import { describe, expect, it } from 'vitest';
import {
  parseItunesDurationSeconds,
  parsePodcastRssXml,
  stripHtmlToPlainText,
} from '../../server/spokenWordRoutes';
import { formatSleepCountdown } from '../../src/hooks/useSleepTimer';
import {
  findActiveChapter,
  parseMp4ChplChapters,
} from '../../src/utils/audiobookChapterParser';

function buildMp4Box(fourCC: string, payload: Uint8Array): Uint8Array {
  const totalSize = 8 + payload.byteLength;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);
  view.setUint32(0, totalSize, false);
  for (let i = 0; i < 4; i += 1) {
    out[4 + i] = fourCC.charCodeAt(i);
  }
  out.set(payload, 8);
  return out;
}

function buildSyntheticM4bWithChpl(
  entries: { startSeconds: number; title: string }[]
): ArrayBuffer {
  const encoder = new TextEncoder();
  const encodedEntries = entries.map((e) => ({
    startSeconds: e.startSeconds,
    bytes: encoder.encode(e.title),
  }));

  const payloadLen =
    9 + encodedEntries.reduce((sum, e) => sum + 8 + 1 + e.bytes.byteLength, 0);
  const chplPayload = new Uint8Array(payloadLen);
  const view = new DataView(chplPayload.buffer);
  // version = 1, flags = 0, reserved = 0, entryCount
  view.setUint8(0, 1);
  view.setUint8(8, encodedEntries.length);

  let pos = 9;
  for (const entry of encodedEntries) {
    const ticks100ns = BigInt(Math.round(entry.startSeconds * 10_000_000));
    view.setUint32(pos, Number(ticks100ns >> 32n), false);
    view.setUint32(pos + 4, Number(ticks100ns & 0xffffffffn), false);
    pos += 8;
    view.setUint8(pos, entry.bytes.byteLength);
    pos += 1;
    chplPayload.set(entry.bytes, pos);
    pos += entry.bytes.byteLength;
  }

  const chplBox = buildMp4Box('chpl', chplPayload);
  const udtaBox = buildMp4Box('udta', chplBox);
  const moovBox = buildMp4Box('moov', udtaBox);
  return moovBox.buffer.slice(moovBox.byteOffset, moovBox.byteOffset + moovBox.byteLength);
}

describe('Spoken Word — Podcast RSS & Sanitization', () => {
  it('strips HTML tags, scripts, and decodes entities to plain text', () => {
    const dirty =
      '<p>Hello <b>World</b> &amp; Friends!</p><script>alert(1)</script><a href="javascript:evil()">Link</a>';
    expect(stripHtmlToPlainText(dirty)).toBe('Hello World & Friends! Link');
  });

  it('parses iTunes duration formats (seconds, MM:SS, HH:MM:SS)', () => {
    expect(parseItunesDurationSeconds('3661')).toBe(3661);
    expect(parseItunesDurationSeconds('45:30')).toBe(2730);
    expect(parseItunesDurationSeconds('01:02:03')).toBe(3723);
    expect(parseItunesDurationSeconds('invalid')).toBe(0);
    expect(parseItunesDurationSeconds('')).toBe(0);
  });

  it('parses RSS 2.0 XML podcast feeds and drops non-http enclosures', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
        <channel>
          <title><![CDATA[Studio Sessions &amp; Acoustics]]></title>
          <itunes:author>Verlune Radio</itunes:author>
          <itunes:summary><![CDATA[<p>Weekly <em>deep dives</em> into analog sound.</p>]]></itunes:summary>
          <itunes:image href="https://cdn.example.com/show.jpg" />
          <item>
            <title>Episode 1: Tape Saturation</title>
            <guid>ep-001</guid>
            <description><![CDATA[<p>Exploring reel-to-reel tape.</p><script>bad()</script>]]></description>
            <itunes:duration>42:15</itunes:duration>
            <itunes:episode>1</itunes:episode>
            <itunes:season>2</itunes:season>
            <pubDate>Tue, 10 Dec 2024 12:00:00 GMT</pubDate>
            <enclosure url="https://cdn.example.com/ep1.mp3" type="audio/mpeg" />
          </item>
          <item>
            <title>Blocked Javascript Enclosure</title>
            <enclosure url="javascript:alert(1)" type="audio/mpeg" />
          </item>
        </channel>
      </rss>`;

    const feed = parsePodcastRssXml(xml, 'https://feeds.example.com/studio.xml');
    expect(feed.title).toBe('Studio Sessions & Acoustics');
    expect(feed.author).toBe('Verlune Radio');
    expect(feed.description).toBe('Weekly deep dives into analog sound.');
    expect(feed.imageUrl).toBe('https://cdn.example.com/show.jpg');
    expect(feed.episodes).toHaveLength(1);
    expect(feed.episodes[0]).toMatchObject({
      title: 'Episode 1: Tape Saturation',
      description: 'Exploring reel-to-reel tape.',
      audioUrl: 'https://cdn.example.com/ep1.mp3',
      durationSeconds: 2535,
      episodeNumber: 1,
      seasonNumber: 2,
    });
  });
});

describe('Spoken Word — M4B Chapter Parser & Sleep Timer', () => {
  it('extracts chapter markers from an MP4/M4B chpl atom', () => {
    const buffer = buildSyntheticM4bWithChpl([
      { startSeconds: 0, title: 'Prologue' },
      { startSeconds: 185.5, title: 'Chapter 1: Departure' },
      { startSeconds: 940, title: 'Chapter 2: The Harbor' },
    ]);

    const chapters = parseMp4ChplChapters(buffer, 1500);
    expect(chapters).toHaveLength(3);
    expect(chapters[0]).toMatchObject({
      title: 'Prologue',
      startTime: 0,
      endTime: 185.5,
    });
    expect(chapters[1]).toMatchObject({
      title: 'Chapter 1: Departure',
      startTime: 185.5,
      endTime: 940,
    });
    expect(chapters[2]).toMatchObject({
      title: 'Chapter 2: The Harbor',
      startTime: 940,
      endTime: 1500,
    });

    expect(findActiveChapter(chapters, 10)?.title).toBe('Prologue');
    expect(findActiveChapter(chapters, 200)?.title).toBe('Chapter 1: Departure');
    expect(findActiveChapter(chapters, 1200)?.title).toBe('Chapter 2: The Harbor');
  });

  it('safely returns empty chapters for truncated or invalid binary buffers', () => {
    expect(parseMp4ChplChapters(new ArrayBuffer(4))).toEqual([]);
    const garbage = new Uint8Array([0xff, 0xff, 0xff, 0xff, 0x63, 0x68, 0x70, 0x6c, 0x01]);
    expect(parseMp4ChplChapters(garbage.buffer)).toEqual([]);
  });

  it('formats sleep timer countdowns cleanly', () => {
    expect(formatSleepCountdown(0)).toBe('0:00');
    expect(formatSleepCountdown(65)).toBe('1:05');
    expect(formatSleepCountdown(1800)).toBe('30:00');
  });
});
