import type { AudioSourceType, Track } from '../types/media';
import {
  cleanAudioField,
  extractCodecLabel,
  extractEffectiveBitrateKbps,
  extractValidBitDepth,
  extractValidSampleRate,
  formatBitrateKbps,
} from './audioSpecFormatter';

export type SourceAttributionInput = Pick<
  Track,
  | 'id'
  | 'title'
  | 'album'
  | 'source'
  | 'format'
  | 'bitDepth'
  | 'sampleRate'
  | 'bitrateKbps'
  | 'bitrateMode'
  | 'qualityBadge'
  | 'qualityTierLabel'
  | 'folderName'
  | 'upnpServerName'
  | 'isLiveRadio'
  | 'radioStation'
  | 'podcastShowTitle'
  | 'audiobookProvider'
  | 'availableQualities'
  | 'selectedQualityId'
>;

export interface SourceAttributionOptions {
  /** Connected Spotify account product tier (e.g. 'premium', 'free', 'open') */
  spotifyProduct?: string | null;
  /** Explicit override when Spotify playback is limited by a free account */
  isSpotifyFreeAccount?: boolean;
}

export interface SourceAttribution {
  /** Plain-English source label (e.g. "This device", "From your NAS", "BBC 6 Music", "Spotify") */
  sourceLabel: string;
  /** Optional secondary context (e.g. UPnP server name, podcast show, audiobook provider) */
  detail?: string;
  /** Compact quality summary (e.g. "24/96 FLAC", "320 kbps", "256 kbps AAC") */
  qualityLabel?: string;
  /** True when playing a live radio broadcast */
  isLive?: boolean;
  /** Account or playback limitation notice (e.g. "free account (limited)") */
  limitation?: string;
}

const AUDIOBOOK_PROVIDER_LABELS: Record<
  NonNullable<Track['audiobookProvider']>,
  string
> = {
  local: 'This device',
  librivox: 'LibriVox',
  archive: 'Internet Archive',
  audiobookshelf: 'Audiobookshelf',
};

function formatCompactResolution(
  bitDepth?: string | null,
  sampleRate?: string | null
): string | null {
  const validDepth = extractValidBitDepth(bitDepth);
  const validRate = extractValidSampleRate(sampleRate);
  if (!validDepth || !validRate) return null;

  const bitMatch = validDepth.match(/^(\d+)(?:-bit|\s*bit)$/i);
  const rateMatch = validRate.match(/^(\d+(?:\.\d+)?)\s*kHz$/i);
  if (bitMatch && rateMatch) {
    return `${bitMatch[1]}/${rateMatch[1]}`;
  }
  return `${validDepth} / ${validRate}`;
}

function buildCompactQualityLabel(
  item: SourceAttributionInput,
  options?: { preferBitrateOnly?: boolean }
): string | undefined {
  const codec = extractCodecLabel(item);
  const compactRes = formatCompactResolution(item.bitDepth, item.sampleRate);
  const bitrateNum = extractEffectiveBitrateKbps(item);
  const bitrateText = formatBitrateKbps(bitrateNum);

  if (options?.preferBitrateOnly) {
    if (bitrateText) return bitrateText;
    return codec ?? undefined;
  }

  if (compactRes) {
    return codec ? `${compactRes} ${codec}` : compactRes;
  }

  if (bitrateText) {
    return codec ? `${bitrateText} ${codec}` : bitrateText;
  }

  const validRate = extractValidSampleRate(item.sampleRate);
  if (codec && validRate) {
    return `${validRate} ${codec}`;
  }

  return codec ?? undefined;
}

function isSpotifyFreeLimitation(
  item: SourceAttributionInput,
  options?: SourceAttributionOptions
): boolean {
  if (options?.isSpotifyFreeAccount === true) return true;
  if (options?.isSpotifyFreeAccount === false) return false;

  const product = cleanAudioField(options?.spotifyProduct)?.toLowerCase();
  if (product === 'free' || product === 'open') return true;
  if (product === 'premium') return false;

  const tierText = [item.qualityTierLabel, item.qualityBadge]
    .filter(Boolean)
    .join(' ');
  return /\bfree\b|\blimited\b/i.test(tierText);
}

function formatUpnpSourceLabel(serverName?: string | null): {
  sourceLabel: string;
  detail?: string;
} {
  const cleaned = cleanAudioField(serverName);
  if (!cleaned) {
    return { sourceLabel: 'From your network server' };
  }
  if (/^from\s+/i.test(cleaned)) {
    return { sourceLabel: cleaned, detail: cleaned.replace(/^from\s+/i, '').trim() };
  }
  if (/^nas$/i.test(cleaned)) {
    return { sourceLabel: 'From your NAS', detail: cleaned };
  }
  return { sourceLabel: `From ${cleaned}`, detail: cleaned };
}

function getProviderFallbackLabel(source: AudioSourceType): string {
  switch (source) {
    case 'spotify':
      return 'Spotify';
    case 'youtube-music':
      return 'YouTube Music';
    case 'soundcloud':
      return 'SoundCloud';
    case 'mixcloud':
      return 'Mixcloud';
    case 'apple-music':
      return 'Apple Music';
    case 'deezer':
      return 'Deezer';
    case 'amazon-music':
      return 'Amazon Music';
    case 'podcast':
      return 'Podcast';
    case 'audiobook':
      return 'Audiobook';
    case 'upnp':
      return 'From your network server';
    case 'radio':
      return 'Live radio';
    case 'local':
    default:
      return 'This device';
  }
}

/**
 * Produces a structured, plain-English source attribution for any playable item
 * so Now Playing and the mini player always show where audio is coming from.
 */
export function getSourceAttribution(
  item: SourceAttributionInput,
  options?: SourceAttributionOptions
): SourceAttribution {
  const isLiveRadio = Boolean(item.isLiveRadio || item.source === 'radio');

  if (isLiveRadio) {
    const stationName =
      cleanAudioField(item.radioStation?.name) ||
      cleanAudioField(item.title) ||
      'Live radio';
    const country = cleanAudioField(item.radioStation?.country) ?? undefined;
    const qualityLabel = buildCompactQualityLabel(item, { preferBitrateOnly: true });

    return {
      sourceLabel: stationName,
      ...(country ? { detail: country } : {}),
      ...(qualityLabel ? { qualityLabel } : {}),
      isLive: true,
    };
  }

  switch (item.source) {
    case 'upnp': {
      const { sourceLabel, detail } = formatUpnpSourceLabel(item.upnpServerName);
      const qualityLabel = buildCompactQualityLabel(item);
      return {
        sourceLabel,
        ...(detail ? { detail } : {}),
        ...(qualityLabel ? { qualityLabel } : {}),
      };
    }

    case 'local': {
      const folder = cleanAudioField(item.folderName) ?? undefined;
      const qualityLabel = buildCompactQualityLabel(item);
      return {
        sourceLabel: 'This device',
        ...(folder ? { detail: folder } : {}),
        ...(qualityLabel ? { qualityLabel } : {}),
      };
    }

    case 'podcast': {
      const showTitle =
        cleanAudioField(item.podcastShowTitle) ||
        (cleanAudioField(item.album) &&
        cleanAudioField(item.album) !== cleanAudioField(item.title)
          ? cleanAudioField(item.album)
          : null) ||
        undefined;
      const qualityLabel = buildCompactQualityLabel(item);
      return {
        sourceLabel: 'Podcast',
        ...(showTitle ? { detail: showTitle } : {}),
        ...(qualityLabel ? { qualityLabel } : {}),
      };
    }

    case 'audiobook': {
      const providerDetail = item.audiobookProvider
        ? AUDIOBOOK_PROVIDER_LABELS[item.audiobookProvider]
        : undefined;
      const qualityLabel = buildCompactQualityLabel(item);
      return {
        sourceLabel: 'Audiobook',
        ...(providerDetail ? { detail: providerDetail } : {}),
        ...(qualityLabel ? { qualityLabel } : {}),
      };
    }

    case 'spotify': {
      const isFree = isSpotifyFreeLimitation(item, options);
      if (isFree) {
        return {
          sourceLabel: 'Spotify',
          limitation: 'free account (limited)',
        };
      }
      const qualityLabel = buildCompactQualityLabel(item);
      return {
        sourceLabel: 'Spotify',
        ...(qualityLabel ? { qualityLabel } : {}),
      };
    }

    case 'youtube-music':
    case 'soundcloud':
    case 'mixcloud':
    case 'apple-music':
    case 'deezer':
    case 'amazon-music': {
      const qualityLabel = buildCompactQualityLabel(item);
      return {
        sourceLabel: getProviderFallbackLabel(item.source),
        ...(qualityLabel ? { qualityLabel } : {}),
      };
    }

    default: {
      const qualityLabel = buildCompactQualityLabel(item);
      return {
        sourceLabel: 'This device',
        ...(qualityLabel ? { qualityLabel } : {}),
      };
    }
  }
}

/**
 * Formats a SourceAttribution into a single compact display string, e.g.:
 * - "From your NAS · 24/96 FLAC"
 * - "Live · BBC 6 Music · 320 kbps"
 * - "Spotify · free account (limited)"
 */
export function formatSourceAttributionLine(
  attribution: SourceAttribution,
  options?: { includeDetail?: boolean }
): string {
  const parts: string[] = [];

  if (attribution.isLive) {
    parts.push('Live');
    if (attribution.sourceLabel && attribution.sourceLabel.toLowerCase() !== 'live radio') {
      parts.push(attribution.sourceLabel);
    }
    if (attribution.qualityLabel) {
      parts.push(attribution.qualityLabel);
    }
    return parts.join(' · ');
  }

  parts.push(attribution.sourceLabel);

  if (attribution.limitation) {
    parts.push(attribution.limitation);
    return parts.join(' · ');
  }

  if (
    options?.includeDetail &&
    attribution.detail &&
    !attribution.sourceLabel.toLowerCase().includes(attribution.detail.toLowerCase())
  ) {
    parts.push(attribution.detail);
  }

  if (attribution.qualityLabel) {
    parts.push(attribution.qualityLabel);
  }

  return parts.join(' · ');
}
