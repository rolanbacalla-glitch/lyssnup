import type { QualityOption, Track } from '../types/media';

export type TrackAudioSpecInput = Pick<
  Track,
  | 'format'
  | 'bitDepth'
  | 'sampleRate'
  | 'bitrateKbps'
  | 'bitrateMode'
  | 'qualityBadge'
  | 'source'
  | 'isLiveRadio'
  | 'radioStation'
  | 'availableQualities'
  | 'selectedQualityId'
>;

const NON_CODEC_FORMATS = new Set(['IDLE', 'AUDIOBOOK', 'STREAM']);
const SOURCE_ONLY_FORMATS: Record<string, string> = {
  MIXCLOUD: 'AAC',
  SOUNDCLOUD: 'AAC / OPUS',
};

const DASH_VALUES = new Set(['', '-', '—', '–', 'n/a', 'na', 'unknown']);

export function cleanAudioField(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || DASH_VALUES.has(trimmed.toLowerCase())) return null;
  return trimmed;
}

export function extractValidSampleRate(sampleRate?: string | null): string | null {
  const cleaned = cleanAudioField(sampleRate);
  if (!cleaned) return null;
  // Legacy radio station objects stored bitrate + codec inside sampleRate (e.g. "320 kbps AAC")
  if (/\bkbps\b/i.test(cleaned)) return null;
  if (/^(live|stream)/i.test(cleaned)) return null;
  return cleaned;
}

export function extractValidBitDepth(bitDepth?: string | null): string | null {
  const cleaned = cleanAudioField(bitDepth);
  if (!cleaned) return null;
  // Legacy lossy quality options stored bitrate inside bitDepth (e.g. "256 kbps")
  if (/\bkbps\b/i.test(cleaned)) return null;
  // External stream descriptors & radio labels belong to stream/codec metadata, not PCM bit-depth
  if (/^(live(\s+hls)?\s+stream|aac\s+stream|aac\s*\/\s*opus)$/i.test(cleaned)) return null;
  return cleaned;
}

export function extractCodecLabel(track: Pick<TrackAudioSpecInput, 'format' | 'radioStation'>): string | null {
  const raw = cleanAudioField(track.format) || cleanAudioField(track.radioStation?.codec);
  if (!raw) return null;
  const upper = raw.toUpperCase();
  if (NON_CODEC_FORMATS.has(upper)) return null;
  if (SOURCE_ONLY_FORMATS[upper]) return SOURCE_ONLY_FORMATS[upper];
  return upper;
}

export function extractEffectiveBitrateKbps(
  track: Pick<TrackAudioSpecInput, 'bitrateKbps' | 'bitDepth' | 'sampleRate' | 'radioStation'>
): number | undefined {
  if (typeof track.bitrateKbps === 'number' && track.bitrateKbps > 0) {
    return Math.round(track.bitrateKbps);
  }
  if (typeof track.radioStation?.bitrate === 'number' && track.radioStation.bitrate > 0) {
    return Math.round(track.radioStation.bitrate);
  }
  const bitDepthNumMatch = track.bitDepth?.match(/^(\d{2,4})\s*kbps$/i);
  if (bitDepthNumMatch) {
    const parsed = Number(bitDepthNumMatch[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const sampleRateNumMatch = track.sampleRate?.match(/^(\d{2,4})\s*kbps\b/i);
  if (sampleRateNumMatch) {
    const parsed = Number(sampleRateNumMatch[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

export function formatBitrateKbps(
  bitrateKbps?: number,
  options?: { mode?: Track['bitrateMode']; uppercase?: boolean }
): string | null {
  if (typeof bitrateKbps !== 'number' || !Number.isFinite(bitrateKbps) || bitrateKbps <= 0) {
    return null;
  }
  const unit = options?.uppercase ? 'KBPS' : 'kbps';
  const modeSuffix = options?.mode ? ` ${options.mode}` : '';
  return `${Math.round(bitrateKbps).toLocaleString()} ${unit}${modeSuffix}`;
}

export function formatDepthAndSampleRate(
  bitDepth?: string | null,
  sampleRate?: string | null
): string | null {
  const validDepth = extractValidBitDepth(bitDepth);
  const validRate = extractValidSampleRate(sampleRate);
  if (validDepth && validRate) return `${validDepth} / ${validRate}`;
  return validDepth || validRate || null;
}

/**
 * Removes redundant codec, bit-depth, sample-rate, and bitrate segments from
 * `qualityBadge` (including legacy persisted tracks in localStorage such as
 * `"24-BIT / 44.1KHZ FLAC · SPOTIFY CONNECT"` or `"FLAC · 24-bit/96 kHz · 2800 KBPS"`),
 * leaving only the concise provider/tier label (e.g. `"SPOTIFY CONNECT"`, `"MIXCLOUD"`,
 * `"Podcast RSS"`).
 */
export function extractSourceBadgeTag(
  track: Pick<
    TrackAudioSpecInput,
    'qualityBadge' | 'format' | 'sampleRate' | 'bitDepth' | 'bitrateKbps' | 'radioStation'
  >
): string | null {
  const rawBadge = cleanAudioField(track.qualityBadge);
  if (!rawBadge) return null;

  const codec = extractCodecLabel(track);
  const bitrate = extractEffectiveBitrateKbps(track);
  const segments = rawBadge
    .split(/[·\/]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const kept: string[] = [];
  for (const seg of segments) {
    const upper = seg.toUpperCase();
    // Skip pure codec segment or combined resolution/codec/bitrate segment
    if (codec && upper === codec) continue;
    if (track.format && upper === track.format.trim().toUpperCase() && !['MIXCLOUD', 'SOUNDCLOUD'].includes(upper)) {
      continue;
    }
    if (/\b\d+(?:\.\d+)?\s*KHZ\b/i.test(seg)) continue;
    if (/\b\d+-BIT\b/i.test(seg)) continue;
    if (/\b\d[\d,]*\s*KBPS\b/i.test(seg)) continue;
    if (bitrate && upper === `${bitrate}KBPS`) continue;
    if (/^(LIVE\s+STREAM|LIVE\s+HLS\s+STREAM|STREAM)$/i.test(seg)) continue;
    if (track.radioStation?.countrycode && upper === track.radioStation.countrycode.toUpperCase()) {
      continue;
    }
    if (/^LIVE RADIO$/i.test(seg)) continue;
    kept.push(seg);
  }

  return kept.length > 0 ? kept.join(' · ') : null;
}

/**
 * Formats a QualityOption into a single crisp, deduplicated technical spec string.
 * Examples:
 * - Spotify Connect Lossless -> `FLAC · 24-bit · 44.1 kHz · 1,411 kbps`
 * - Spotify Web High        -> `AAC · 256 kbps · 44.1 kHz`
 * - BBC 6 Music HD          -> `AAC · 320 kbps · Live HLS Stream`
 */
export function formatQualityOptionSpec(q: QualityOption): string {
  const codec = cleanAudioField(q.format)?.toUpperCase() ?? null;
  const depth = extractValidBitDepth(q.bitDepth);
  const rate = extractValidSampleRate(q.sampleRate);
  const bitrate = formatBitrateKbps(q.bitrateKbps);
  const isLiveDescriptor =
    q.bitDepth && /^live/i.test(q.bitDepth.trim()) ? q.bitDepth.trim() : null;

  const parts = depth
    ? [codec, depth, rate, bitrate]
    : [codec, bitrate, rate, isLiveDescriptor];

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    if (!p) continue;
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(p);
  }
  return deduped.join(' · ');
}

/**
 * Formats purely the technical audio properties of a track (codec, bit depth,
 * sample rate, bitrate) without repeating any field or echoing provider branding.
 */
export function formatTechnicalSpecOnly(
  track: TrackAudioSpecInput,
  options?: { includeStreamType?: boolean; includeMode?: boolean; uppercase?: boolean }
): string {
  const codec = extractCodecLabel(track);
  const depth = extractValidBitDepth(track.bitDepth);
  const rate = extractValidSampleRate(track.sampleRate);
  const bitrateNum = extractEffectiveBitrateKbps(track);
  const bitrate = formatBitrateKbps(bitrateNum, {
    mode: options?.includeMode ? track.bitrateMode : undefined,
    uppercase: options?.uppercase,
  });
  const streamType =
    options?.includeStreamType && track.isLiveRadio
      ? track.bitDepth && /^live/i.test(track.bitDepth.trim())
        ? track.bitDepth.trim()
        : 'Live Stream'
      : null;

  const parts = depth
    ? [codec, depth, rate, bitrate, streamType]
    : [codec, bitrate, rate, streamType];

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    if (!part) continue;
    const formatted = options?.uppercase ? part.toUpperCase() : part;
    const key = formatted.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(formatted);
  }

  return deduped.join(' · ');
}

/**
 * Formats the concise label inside the Stage quality selector pill so it shows the
 * provider / tier / stream label (e.g. `SPOTIFY CONNECT` or `HD Broadcast`) instead
 * of duplicating the technical spec line rendered beside it.
 */
export function formatQualitySelectorPillLabel(track: TrackAudioSpecInput): string {
  const selectedOption = track.availableQualities?.find(
    (q) => q.id === (track.selectedQualityId ?? 'best')
  );
  if (track.isLiveRadio && selectedOption?.label) {
    return selectedOption.label.replace(/\s*\(Best\)\s*$/i, '').trim();
  }
  const sourceTag = extractSourceBadgeTag(track);
  if (sourceTag) return sourceTag;
  if (selectedOption?.label) return selectedOption.label;
  return cleanAudioField(track.qualityBadge) || 'Stream Quality';
}

/**
 * Formats a single non-redundant status/spec line for Kiosk Mode, desktop/mobile
 * summary strips, and Car Mode.
 */
export function formatUnifiedTrackSignalLine(
  track: TrackAudioSpecInput,
  options?: { isPlaying?: boolean; uppercase?: boolean }
): string {
  const isRadio = Boolean(track.isLiveRadio || track.source === 'radio');
  const bitrateNum = extractEffectiveBitrateKbps(track);
  const codec = extractCodecLabel(track);
  const depth = extractValidBitDepth(track.bitDepth);
  const rate = extractValidSampleRate(track.sampleRate);
  const bitrate = formatBitrateKbps(bitrateNum, { uppercase: options?.uppercase });

  if (isRadio) {
    const onAir = options?.isPlaying === undefined ? 'Live Radio' : options.isPlaying ? 'On Air' : 'Paused';
    const parts = [onAir, codec, bitrate].filter(Boolean) as string[];
    return options?.uppercase ? parts.map((p) => p.toUpperCase()).join(' · ') : parts.join(' · ');
  }

  const sourceTag = extractSourceBadgeTag(track);
  const rawParts = depth
    ? [sourceTag, codec, depth, rate, bitrate]
    : [sourceTag, codec, bitrate, rate];

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const part of rawParts) {
    if (!part) continue;
    const text = options?.uppercase ? part.toUpperCase() : part;
    const normalized = text.toLowerCase();
    if (seen.has(normalized)) continue;
    // Avoid adding e.g. "FLAC" if sourceTag already mentions it cleanly
    if (
      sourceTag &&
      part !== sourceTag &&
      sourceTag.toLowerCase().split(/\s*[·/]\s*/).includes(normalized)
    ) {
      continue;
    }
    seen.add(normalized);
    deduped.push(text);
  }

  if (deduped.length === 0) {
    return cleanAudioField(track.qualityBadge) || 'Ready';
  }
  return deduped.join(' · ');
}
