export type BitrateQualityTier =
  | 'hi-res-lossless'
  | 'studio-lossless'
  | 'high-bitrate'
  | 'standard-lossy'
  | 'compact-lossy';

export interface AnalyzedAudioMetadata {
  title: string;
  artist: string;
  album: string;
  folderName: string;
  relativePath: string;
  trackNumber?: number;
  discNumber?: number;
  embeddedCoverUrl?: string;
  hasValidBinaryHeader: boolean;
  durationSeconds: number;
  format: string;
  codecDetail: string;
  isLossless: boolean;
  bitrateKbps: number;
  bitrateMode: 'CBR' | 'VBR' | 'PCM' | 'LOSSLESS';
  sampleRateHz: number;
  sampleRateLabel: string;
  bitDepth: string;
  channels: number;
  fileSizeBytes: number;
  fileSizeLabel: string;
  qualityTier: BitrateQualityTier;
  qualityTierLabel: string;
  qualityBadge: string;
}

export interface SupportedFormatSpec {
  ext: string;
  name: string;
  mimeTypes: string[];
  category: 'Lossless Hi-Res' | 'Uncompressed PCM' | 'High-Efficiency Lossy';
  typicalBitrate: string;
  maxResolution: string;
  playable: 'native' | 'container' | 'unsupported';
}

export interface FileWithRelativePath {
  file: File;
  relativePath: string;
}

const MPEG1_LAYER3_BITRATES = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
];
const MPEG2_LAYER3_BITRATES = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
];
const MPEG1_SAMPLE_RATES = [44100, 48000, 32000, 0];
const MPEG2_SAMPLE_RATES = [22050, 24000, 16000, 0];
const MPEG25_SAMPLE_RATES = [11025, 12000, 8000, 0];

export function getSupportedAudioFormatsMatrix(): SupportedFormatSpec[] {
  const probeEl =
    typeof document !== 'undefined' ? document.createElement('audio') : null;

  const checkPlayable = (mimes: string[]): 'native' | 'container' | 'unsupported' => {
    if (!probeEl) return 'native';
    for (const mime of mimes) {
      const res = probeEl.canPlayType(mime);
      if (res === 'probably') return 'native';
      if (res === 'maybe') return 'container';
    }
    return 'container';
  };

  return [
    {
      ext: 'FLAC',
      name: 'Free Lossless Audio Codec',
      mimeTypes: ['audio/flac', 'audio/x-flac'],
      category: 'Lossless Hi-Res',
      typicalBitrate: '700 – 4,600 kbps VBR',
      maxResolution: '24-bit / 192 kHz',
      playable: checkPlayable(['audio/flac', 'audio/x-flac']),
    },
    {
      ext: 'WAV',
      name: 'Waveform Uncompressed PCM',
      mimeTypes: ['audio/wav', 'audio/wave', 'audio/x-wav'],
      category: 'Uncompressed PCM',
      typicalBitrate: '1,411 – 9,216 kbps PCM',
      maxResolution: '32-bit / 192 kHz',
      playable: checkPlayable(['audio/wav', 'audio/x-wav']),
    },
    {
      ext: 'ALAC / M4A',
      name: 'Apple Lossless / MPEG-4 Audio',
      mimeTypes: ['audio/mp4; codecs="alac"', 'audio/mp4', 'audio/x-m4a'],
      category: 'Lossless Hi-Res',
      typicalBitrate: '256 – 3,200 kbps',
      maxResolution: '24-bit / 192 kHz',
      playable: checkPlayable(['audio/mp4', 'audio/x-m4a']),
    },
    {
      ext: 'MP3',
      name: 'MPEG-1/2 Audio Layer III',
      mimeTypes: ['audio/mpeg', 'audio/mp3'],
      category: 'High-Efficiency Lossy',
      typicalBitrate: '128 – 320 kbps CBR/VBR',
      maxResolution: '16-bit / 48 kHz',
      playable: checkPlayable(['audio/mpeg']),
    },
    {
      ext: 'AAC',
      name: 'Advanced Audio Coding',
      mimeTypes: ['audio/aac', 'audio/mp4; codecs="mp4a.40.2"'],
      category: 'High-Efficiency Lossy',
      typicalBitrate: '128 – 320 kbps',
      maxResolution: '16-bit / 48 kHz',
      playable: checkPlayable(['audio/aac', 'audio/mp4; codecs="mp4a.40.2"']),
    },
    {
      ext: 'OGG',
      name: 'Xiph Ogg Vorbis',
      mimeTypes: ['audio/ogg; codecs="vorbis"', 'audio/ogg'],
      category: 'High-Efficiency Lossy',
      typicalBitrate: '160 – 500 kbps VBR',
      maxResolution: '16-bit / 48 kHz',
      playable: checkPlayable(['audio/ogg; codecs="vorbis"', 'audio/ogg']),
    },
    {
      ext: 'OPUS',
      name: 'Opus Interactive Audio Codec',
      mimeTypes: ['audio/ogg; codecs="opus"', 'audio/webm; codecs="opus"'],
      category: 'High-Efficiency Lossy',
      typicalBitrate: '96 – 510 kbps VBR',
      maxResolution: '24-bit / 48 kHz',
      playable: checkPlayable(['audio/ogg; codecs="opus"', 'audio/webm; codecs="opus"']),
    },
    {
      ext: 'AIFF',
      name: 'Audio Interchange File Format',
      mimeTypes: ['audio/aiff', 'audio/x-aiff'],
      category: 'Uncompressed PCM',
      typicalBitrate: '1,411 – 4,608 kbps PCM',
      maxResolution: '24-bit / 96 kHz',
      playable: checkPlayable(['audio/aiff', 'audio/x-aiff']),
    },
  ];
}

const KNOWN_UNSUPPORTED_AUDIO_EXTENSIONS: Record<string, string> = {
  wma: 'Windows Media Audio (.wma) is proprietary and not supported by browser Web Audio',
  ape: "Monkey's Audio (.ape) requires transcoding to FLAC or WAV for web playback",
  dsf: 'DSD (.dsf) 1-bit bitstream is not supported natively in Web Audio — use PCM FLAC/WAV',
  dff: 'DSD (.dff) bitstream is not supported natively in Web Audio — use PCM FLAC/WAV',
  wv: 'WavPack (.wv) is not natively decoded by browsers — convert to FLAC or WAV',
  mpc: 'Musepack (.mpc) is not supported by HTML5 audio decoders',
  tta: 'True Audio (.tta) is not supported by HTML5 audio decoders',
  shn: 'Shorten (.shn) is not supported by HTML5 audio decoders',
  ra: 'RealAudio (.ra) is a legacy format not supported by browsers',
  rm: 'RealMedia (.rm) is a legacy format not supported by browsers',
  mid: 'MIDI (.mid) contains note events rather than PCM audio samples',
  midi: 'MIDI (.midi) contains note events rather than PCM audio samples',
  ac3: 'Dolby AC-3 (.ac3) raw surround stream is not natively decoded by browsers',
  dts: 'DTS (.dts) raw surround stream is not natively decoded by browsers',
};

export function checkUnsupportedAudioReason(name: string): string | null {
  const match = name.trim().match(/\.([a-z0-9]+)$/i);
  if (!match) return null;
  const ext = match[1].toLowerCase();
  return KNOWN_UNSUPPORTED_AUDIO_EXTENSIONS[ext] ?? null;
}

export function isSupportedAudioFilename(name: string, mimeType = ''): boolean {
  if (checkUnsupportedAudioReason(name)) return false;
  if (mimeType && mimeType.startsWith('audio/')) return true;
  return /\.(mp3|flac|wav|m4a|ogg|oga|opus|aac|alac|aiff|aif|webm|caf)$/i.test(name.trim());
}

export async function probeAndVerifyAudioPlayable(
  objectUrl: string
): Promise<{ playable: boolean; duration: number; errorReason?: string }> {
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    audio.preload = 'metadata';

    let settled = false;
    const finish = (res: {
      playable: boolean;
      duration: number;
      errorReason?: string;
    }) => {
      if (settled) return;
      settled = true;
      audio.removeAttribute('src');
      audio.load();
      resolve(res);
    };

    const timer = window.setTimeout(() => {
      finish({
        playable: false,
        duration: 0,
        errorReason: 'Timed out while probing audio stream header',
      });
    }, 4500);

    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.round(audio.duration)
          : 0;
      finish({
        playable: true,
        duration: dur,
      });
    };

    audio.onerror = () => {
      window.clearTimeout(timer);
      finish({
        playable: false,
        duration: 0,
        errorReason:
          'Codec or container is not supported by your browser Web Audio engine',
      });
    };

    audio.src = objectUrl;
  });
}

export function isFolderCoverImageFilename(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.startsWith('.')) return false;
  return /\.(jpg|jpeg|png|webp)$/i.test(trimmed);
}

/**
 * Scores a local image candidate so high-resolution album covers beat low-res
 * Windows Media Player thumbnails (like AlbumArtSmall.jpg 75x75 or Folder.jpg 200x200).
 * Returns -1 if the image is a known tiny thumbnail that should be rejected.
 */
export function scoreCoverImageCandidate(name: string, sizeBytes: number): number {
  const lower = name.trim().toLowerCase();
  if (!/\.(jpg|jpeg|png|webp)$/i.test(lower)) return -1;

  // Reject known tiny Windows Media Player / system thumbnails
  if (
    lower.includes('albumartsmall') ||
    lower.includes('_small') ||
    lower.startsWith('thumb') ||
    lower.includes('.thumb.') ||
    sizeBytes < 14_000 // < 14 KB is almost always a 75x75 or 120x120 thumbnail
  ) {
    return -1;
  }

  let priorityBonus = 100;
  if (/^(cover|front|album|artwork)\.(jpg|jpeg|png|webp)$/i.test(lower)) {
    priorityBonus = 5000;
  } else if (/^(folder|art)\.(jpg|jpeg|png|webp)$/i.test(lower)) {
    priorityBonus = 2000;
  } else if (/(cover|front|album|folder)/i.test(lower)) {
    priorityBonus = 1000;
  }

  // Weight heavily by file byte size (KB) so larger high-res covers always win
  return priorityBonus + Math.min(50_000, Math.round(sizeBytes / 256));
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

export function formatSampleRateKhz(hz: number): string {
  if (!hz || hz <= 0) return '44.1 kHz';
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

function decodeAscii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + length);
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function decodeId3TextFrame(payload: Uint8Array): string {
  if (payload.length <= 1) return '';
  const encoding = payload[0];
  const raw = payload.subarray(1);
  try {
    if (encoding === 0) {
      return new TextDecoder('iso-8859-1').decode(raw).replace(/\0/g, '').trim();
    }
    if (encoding === 1) {
      return new TextDecoder('utf-16').decode(raw).replace(/\0/g, '').trim();
    }
    if (encoding === 2) {
      return new TextDecoder('utf-16be').decode(raw).replace(/\0/g, '').trim();
    }
    return new TextDecoder('utf-8').decode(raw).replace(/\0/g, '').trim();
  } catch {
    return '';
  }
}

function parseLeadingPositiveInt(raw?: string): number | undefined {
  if (!raw) return undefined;
  const match = raw.trim().match(/^0*(\d+)/);
  if (!match) return undefined;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

interface ParsedBinaryHeader {
  hasValidMagic?: boolean;
  sampleRateHz?: number;
  bitDepthNum?: number;
  channels?: number;
  headerBitrateKbps?: number;
  bitrateMode?: 'CBR' | 'VBR' | 'PCM' | 'LOSSLESS';
  detectedCodec?: string;
  isLossless?: boolean;
  durationFromHeader?: number;
  tagTitle?: string;
  tagArtist?: string;
  tagAlbumArtist?: string;
  tagAlbum?: string;
  tagTrackNumber?: number;
  tagDiscNumber?: number;
  embeddedCoverUrl?: string;
}

function parseAudioBinarySlice(bytes: Uint8Array, fileSizeBytes: number): ParsedBinaryHeader {
  const result: ParsedBinaryHeader = {};
  if (bytes.length < 16) return result;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // 1. Check FLAC ('fLaC') + STREAMINFO (Block 0) + VORBIS_COMMENT (Block 4) + PICTURE (Block 6)
  if (decodeAscii(bytes, 0, 4) === 'fLaC') {
    result.hasValidMagic = true;
    result.detectedCodec = 'FLAC';
    result.isLossless = true;
    result.bitrateMode = 'LOSSLESS';

    let offset = 4;
    while (offset + 4 <= bytes.length) {
      const headerByte = bytes[offset];
      const isLast = (headerByte & 0x80) !== 0;
      const blockType = headerByte & 0x7f;
      const blockLength =
        (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
      const blockStart = offset + 4;
      const blockEnd = blockStart + blockLength;

      if (blockType === 0 && blockStart + 18 <= bytes.length) {
        // STREAMINFO
        const b10 = bytes[blockStart + 10];
        const b11 = bytes[blockStart + 11];
        const b12 = bytes[blockStart + 12];
        const b13 = bytes[blockStart + 13];
        const sampleRate = (b10 << 12) | (b11 << 4) | (b12 >> 4);
        const channels = ((b12 >> 1) & 0x07) + 1;
        const bps = (((b12 & 0x01) << 4) | (b13 >> 4)) + 1;

        const totalSamplesHigh = b13 & 0x0f;
        const totalSamplesLow = view.getUint32(blockStart + 14, false);
        const totalSamples = totalSamplesHigh * 4294967296 + totalSamplesLow;

        if (sampleRate >= 8000 && sampleRate <= 384000) {
          result.sampleRateHz = sampleRate;
        }
        if (channels >= 1 && channels <= 8) {
          result.channels = channels;
        }
        if (bps >= 8 && bps <= 32) {
          result.bitDepthNum = bps;
        }
        if (sampleRate > 0 && totalSamples > 0) {
          const dur = totalSamples / sampleRate;
          result.durationFromHeader = dur;
          if (dur > 0) {
            result.headerBitrateKbps = Math.round((fileSizeBytes * 8) / (dur * 1000));
          }
        }
      } else if (blockType === 4 && blockEnd <= bytes.length && blockLength >= 8) {
        // VORBIS_COMMENT (little-endian)
        try {
          const decoder = new TextDecoder('utf-8');
          const vendorLen = view.getUint32(blockStart, true);
          let cPos = blockStart + 4 + vendorLen;
          if (cPos + 4 <= blockEnd) {
            const commentCount = Math.min(128, view.getUint32(cPos, true));
            cPos += 4;
            for (let idx = 0; idx < commentCount && cPos + 4 <= blockEnd; idx++) {
              const cLen = view.getUint32(cPos, true);
              cPos += 4;
              if (cLen < 0 || cPos + cLen > blockEnd) break;
              const rawComment = decoder.decode(bytes.subarray(cPos, cPos + cLen));
              cPos += cLen;
              const eqIdx = rawComment.indexOf('=');
              if (eqIdx > 0) {
                const key = rawComment.slice(0, eqIdx).trim().toUpperCase();
                const val = rawComment.slice(eqIdx + 1).trim();
                if (!val) continue;
                if (key === 'TITLE' && !result.tagTitle) result.tagTitle = val;
                else if (key === 'ARTIST' && !result.tagArtist) result.tagArtist = val;
                else if (
                  (key === 'ALBUMARTIST' || key === 'ALBUM ARTIST') &&
                  !result.tagAlbumArtist
                ) {
                  result.tagAlbumArtist = val;
                } else if (key === 'ALBUM' && !result.tagAlbum) {
                  result.tagAlbum = val;
                } else if (
                  (key === 'TRACKNUMBER' || key === 'TRACK') &&
                  !result.tagTrackNumber
                ) {
                  result.tagTrackNumber = parseLeadingPositiveInt(val);
                } else if (
                  (key === 'DISCNUMBER' || key === 'DISC') &&
                  !result.tagDiscNumber
                ) {
                  result.tagDiscNumber = parseLeadingPositiveInt(val);
                }
              }
            }
          }
        } catch {
          // Ignore malformed comment block
        }
      } else if (
        blockType === 6 &&
        !result.embeddedCoverUrl &&
        blockEnd <= bytes.length &&
        blockLength > 32
      ) {
        // METADATA_BLOCK_PICTURE
        try {
          let pPos = blockStart + 4; // skip picture type
          const mimeLen = view.getUint32(pPos, false);
          pPos += 4;
          const mime = decodeAscii(bytes, pPos, mimeLen) || 'image/jpeg';
          pPos += mimeLen;
          const descLen = view.getUint32(pPos, false);
          pPos += 4 + descLen + 16; // skip description + width/height/depth/colors
          if (pPos + 4 <= blockEnd) {
            const dataLen = view.getUint32(pPos, false);
            pPos += 4;
            // Only extract embedded cover if it's at least 18 KB (avoids tiny low-res icons)
            if (dataLen >= 18_000 && pPos + dataLen <= blockEnd) {
              const picBytes = bytes.slice(pPos, pPos + dataLen);
              const blob = new Blob([picBytes], { type: mime });
              result.embeddedCoverUrl = URL.createObjectURL(blob);
            }
          }
        } catch {
          // Ignore picture parse errors
        }
      }

      if (isLast || blockLength <= 0 || blockEnd >= bytes.length) break;
      offset = blockEnd;
    }
    return result;
  }

  // 2. Check WAV ('RIFF' ... 'WAVE')
  if (decodeAscii(bytes, 0, 4) === 'RIFF' && decodeAscii(bytes, 8, 4) === 'WAVE') {
    result.hasValidMagic = true;
    result.detectedCodec = 'WAV';
    result.isLossless = true;
    result.bitrateMode = 'PCM';
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const chunkId = decodeAscii(bytes, offset, 4);
      const chunkSize = view.getUint32(offset + 4, true);
      if (chunkId === 'fmt ' && offset + 24 <= bytes.length) {
        const channels = view.getUint16(offset + 10, true);
        const sampleRate = view.getUint32(offset + 12, true);
        const byteRate = view.getUint32(offset + 16, true);
        const bitsPerSample = view.getUint16(offset + 22, true);
        if (sampleRate >= 8000 && sampleRate <= 384000) {
          result.sampleRateHz = sampleRate;
        }
        if (channels >= 1 && channels <= 8) {
          result.channels = channels;
        }
        if (bitsPerSample >= 8 && bitsPerSample <= 64) {
          result.bitDepthNum = bitsPerSample;
        }
        if (byteRate > 0) {
          result.headerBitrateKbps = Math.round((byteRate * 8) / 1000);
          result.durationFromHeader = fileSizeBytes / byteRate;
        }
        break;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
      if (chunkSize === 0) break;
    }
    return result;
  }

  // 3. Check OGG ('OggS') — Vorbis or Opus
  if (decodeAscii(bytes, 0, 4) === 'OggS') {
    result.hasValidMagic = true;
    const asciiSlice = decodeAscii(bytes, 0, Math.min(bytes.length, 256));
    if (asciiSlice.includes('OpusHead')) {
      result.detectedCodec = 'OPUS';
      result.isLossless = false;
      result.bitrateMode = 'VBR';
      result.sampleRateHz = 48000;
      return result;
    }
    const vorbisIdx = asciiSlice.indexOf('\x01vorbis');
    if (vorbisIdx >= 0 && vorbisIdx + 28 <= bytes.length) {
      result.detectedCodec = 'OGG';
      result.isLossless = false;
      result.bitrateMode = 'VBR';
      const channels = bytes[vorbisIdx + 11];
      const sampleRate = view.getUint32(vorbisIdx + 12, true);
      const nominalBitrate = view.getInt32(vorbisIdx + 20, true);
      if (channels >= 1 && channels <= 8) result.channels = channels;
      if (sampleRate >= 8000 && sampleRate <= 192000) result.sampleRateHz = sampleRate;
      if (nominalBitrate > 0) {
        result.headerBitrateKbps = Math.round(nominalBitrate / 1000);
      }
      return result;
    }
  }

  // 4. Check MP4 / M4A / ALAC / AAC ('ftyp' at byte 4)
  if (decodeAscii(bytes, 4, 4) === 'ftyp') {
    result.hasValidMagic = true;
    const asciiWindow = decodeAscii(bytes, 0, Math.min(bytes.length, 16384));
    if (asciiWindow.includes('alac')) {
      result.detectedCodec = 'ALAC';
      result.isLossless = true;
      result.bitrateMode = 'LOSSLESS';
    } else {
      result.detectedCodec = 'AAC';
      result.isLossless = false;
      result.bitrateMode = 'VBR';
    }
    return result;
  }

  // 5. Check ID3v2 + MPEG Layer III (MP3)
  let mpegSearchOffset = 0;
  if (decodeAscii(bytes, 0, 3) === 'ID3' && bytes.length >= 10) {
    result.hasValidMagic = true;
    const versionMajor = bytes[3];
    const tagSize =
      ((bytes[6] & 0x7f) << 21) |
      ((bytes[7] & 0x7f) << 14) |
      ((bytes[8] & 0x7f) << 7) |
      (bytes[9] & 0x7f);

    const parseEnd = Math.min(bytes.length, 10 + tagSize);
    let pos = 10;
    while (pos + 10 <= parseEnd) {
      const frameId = decodeAscii(bytes, pos, 4);
      if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
      const frameSize =
        versionMajor === 4
          ? ((bytes[pos + 4] & 0x7f) << 21) |
            ((bytes[pos + 5] & 0x7f) << 14) |
            ((bytes[pos + 6] & 0x7f) << 7) |
            (bytes[pos + 7] & 0x7f)
          : view.getUint32(pos + 4, false);

      if (frameSize <= 0 || pos + 10 + frameSize > parseEnd) break;
      const payload = bytes.subarray(pos + 10, pos + 10 + frameSize);
      if (frameId === 'TIT2' && !result.tagTitle) {
        result.tagTitle = decodeId3TextFrame(payload);
      } else if (frameId === 'TPE1' && !result.tagArtist) {
        result.tagArtist = decodeId3TextFrame(payload);
      } else if (frameId === 'TPE2' && !result.tagAlbumArtist) {
        result.tagAlbumArtist = decodeId3TextFrame(payload);
      } else if (frameId === 'TALB' && !result.tagAlbum) {
        result.tagAlbum = decodeId3TextFrame(payload);
      } else if (frameId === 'TRCK' && !result.tagTrackNumber) {
        result.tagTrackNumber = parseLeadingPositiveInt(decodeId3TextFrame(payload));
      } else if (frameId === 'TPOS' && !result.tagDiscNumber) {
        result.tagDiscNumber = parseLeadingPositiveInt(decodeId3TextFrame(payload));
      }
      pos += 10 + frameSize;
    }
    mpegSearchOffset = Math.min(bytes.length - 4, 10 + tagSize);
  }

  // Locate MPEG Audio Frame Sync
  for (let i = Math.max(0, mpegSearchOffset); i < bytes.length - 4; i++) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const b3 = bytes[i + 3];

      const versionBits = (b1 >> 3) & 0x03; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
      const layerBits = (b1 >> 1) & 0x03; // 1 = Layer III
      const bitrateIdx = (b2 >> 4) & 0x0f;
      const sampleRateIdx = (b2 >> 2) & 0x03;
      const channelMode = (b3 >> 6) & 0x03;

      if (
        versionBits !== 1 &&
        layerBits !== 0 &&
        bitrateIdx > 0 &&
        bitrateIdx < 15 &&
        sampleRateIdx < 3
      ) {
        const srTable =
          versionBits === 3
            ? MPEG1_SAMPLE_RATES
            : versionBits === 2
              ? MPEG2_SAMPLE_RATES
              : MPEG25_SAMPLE_RATES;
        const brTable =
          versionBits === 3 ? MPEG1_LAYER3_BITRATES : MPEG2_LAYER3_BITRATES;

        const sr = srTable[sampleRateIdx];
        const br = brTable[bitrateIdx];
        if (sr > 0 && br > 0) {
          result.hasValidMagic = true;
          result.detectedCodec = 'MP3';
          result.isLossless = false;
          result.sampleRateHz = sr;
          result.headerBitrateKbps = br;
          result.channels = channelMode === 3 ? 1 : 2;
          const windowAscii = decodeAscii(
            bytes,
            i,
            Math.min(bytes.length - i, 256)
          );
          result.bitrateMode =
            windowAscii.includes('Xing') || windowAscii.includes('VBRI')
              ? 'VBR'
              : 'CBR';
          if (result.bitrateMode === 'CBR' && br > 0) {
            const audioBytes = Math.max(1000, fileSizeBytes - mpegSearchOffset);
            result.durationFromHeader = (audioBytes * 8) / (br * 1000);
          }
          break;
        }
      }
    }
  }

  return result;
}

export function classifyBitrateTier(
  isLossless: boolean,
  bitrateKbps: number,
  sampleRateHz: number,
  bitDepthNum: number
): { tier: BitrateQualityTier; label: string } {
  if (isLossless) {
    if (sampleRateHz > 48000 || bitDepthNum > 16 || bitrateKbps > 1600) {
      return { tier: 'hi-res-lossless', label: 'Hi-Res Lossless' };
    }
    return { tier: 'studio-lossless', label: 'CD / Studio Lossless' };
  }
  if (bitrateKbps >= 250) {
    return { tier: 'high-bitrate', label: 'High Bitrate Master' };
  }
  if (bitrateKbps >= 128) {
    return { tier: 'standard-lossy', label: 'Standard Stream' };
  }
  return { tier: 'compact-lossy', label: 'Compact Audio' };
}

/**
 * Cleans rip metadata noise from folder or album names
 * e.g. "Pink Floyd - The Wall (2007 Remaster) [FLAC] 88" ->
 * artist: "Pink Floyd", album: "The Wall (2007 Remaster)"
 */
export function cleanAlbumTitleString(rawAlbum: string): string {
  return (rawAlbum || '')
    // Strip format tags in square brackets like [FLAC], [MP3 320], [24-96], [CD 1] and trailing rip digits
    .replace(/\s*\[[^\]]*\]\s*\d*$/gi, '')
    .replace(/\s*\[(?:flac|mp3|wav|alac|aac|ogg|opus|lossless|hi-res|24[-/]\d+|16[-/]\d+|320)[^\]]*\]/gi, '')
    // Strip trailing disc suffixes like " (CD 1)", " (Disc 2)", " - CD 1" so multi-disc albums unify
    .replace(/\s*(?:[-–—]\s*)?(?:\(|\[)?(?:cd|disc|disk)\s*0*\d+(?:\)|\])?\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDiscFolderSegment(segment: string): number | undefined {
  const match = segment
    .trim()
    .match(/^(?:cd|disc|disk|side|vol|volume)\s*0*(\d+)\b/i);
  if (!match) return undefined;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

function parsePathAndTrackIdentity(
  filename: string,
  relativePath: string
): {
  title: string;
  artist: string;
  album: string;
  folderName: string;
  trackNumber?: number;
  discNumber?: number;
  ext: string;
} {
  const extMatch = filename.match(/\.([a-z0-9]+)$/i);
  const ext = extMatch ? extMatch[1].toUpperCase() : 'AUDIO';
  const rawBase = filename.replace(/\.[^/.]+$/, '').trim();

  // Extract optional leading disc-track or track number from filename (e.g. "1-04 - Hey You", "02. Track", "05 - Song")
  let trackNumber: number | undefined;
  let discNumber: number | undefined;
  let base = rawBase;

  const discTrackMatch = rawBase.match(/^0*(\d+)[-._]0*(\d+)\s*[-._)]*\s+(.+)$/);
  if (discTrackMatch) {
    discNumber = Number.parseInt(discTrackMatch[1], 10);
    trackNumber = Number.parseInt(discTrackMatch[2], 10);
    base = discTrackMatch[3].trim();
  } else {
    const trackMatch = rawBase.match(/^0*(\d{1,3})\s*(?:[-._)]+|\s+)\s*(.+)$/);
    if (trackMatch) {
      trackNumber = Number.parseInt(trackMatch[1], 10);
      base = trackMatch[2].trim();
    }
  }

  const segments = relativePath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  // Check if immediate parent folder is a disc folder like "CD 1", "CD 2", "Disc 1"
  const dirSegments = segments.length >= 2 ? segments.slice(0, -1) : [];
  let albumFolderSegment =
    dirSegments.length >= 1 ? dirSegments[dirSegments.length - 1] : 'Local Album';
  let artistFolderSegment =
    dirSegments.length >= 2 ? dirSegments[dirSegments.length - 2] : '';

  const parentDiscNum = parseDiscFolderSegment(albumFolderSegment);
  if (parentDiscNum !== undefined) {
    discNumber = parentDiscNum;
    if (dirSegments.length >= 2) {
      albumFolderSegment = dirSegments[dirSegments.length - 2];
      artistFolderSegment = dirSegments.length >= 3 ? dirSegments[dirSegments.length - 3] : '';
    }
  }

  // Strip root folder name (e.g., "Music") from being mistaken for an artist name when structure is Music/Artist - Album/...
  if (
    dirSegments.length >= 1 &&
    artistFolderSegment === dirSegments[0] &&
    /^(music|audio|my music|downloads|library|flac|mp3|media|upnp)$/i.test(artistFolderSegment)
  ) {
    artistFolderSegment = '';
  }

  // Clean the album folder segment (e.g. "Pink Floyd - The Wall (2007 Remaster) [FLAC] 88")
  const cleanedAlbumFolder = cleanAlbumTitleString(albumFolderSegment);
  let folderArtist = artistFolderSegment ? cleanAlbumTitleString(artistFolderSegment) : '';
  let folderAlbum = cleanedAlbumFolder || 'Local Album';

  const albumDashParts = cleanedAlbumFolder.split(' - ');
  if (albumDashParts.length >= 2) {
    folderArtist = albumDashParts[0].trim();
    folderAlbum = cleanAlbumTitleString(albumDashParts.slice(1).join(' - ').trim());
  }

  // Also check if the track filename itself has "Artist - Title" or "Artist - Track# - Title"
  const trackDashParts = base.split(' - ');
  let parsedTitle = base || rawBase || filename;
  let parsedArtist = folderArtist || 'Local Artist';

  if (trackDashParts.length >= 2) {
    const candidateFirst = trackDashParts[0].trim();
    const candidateRest = trackDashParts.slice(1).join(' - ').trim();
    const maybeTrackNum = parseLeadingPositiveInt(candidateFirst);
    if (maybeTrackNum && /^\d+$/.test(candidateFirst)) {
      if (!trackNumber) trackNumber = maybeTrackNum;
      parsedTitle = candidateRest;
    } else {
      if (!folderArtist) {
        parsedArtist = candidateFirst;
      }
      // Strip leading track number if filename was "Pink Floyd - 01 - In The Flesh"
      const secondTrackMatch = candidateRest.match(/^0*(\d{1,3})\s*[-._)]+\s*(.+)$/);
      if (secondTrackMatch) {
        if (!trackNumber) trackNumber = Number.parseInt(secondTrackMatch[1], 10);
        parsedTitle = secondTrackMatch[2].trim();
      } else {
        parsedTitle = candidateRest;
      }
    }
  }

  return {
    title: parsedTitle,
    artist: parsedArtist,
    album: folderAlbum || 'Local Album',
    folderName: folderAlbum || albumFolderSegment || 'Local Music Folder',
    trackNumber,
    discNumber,
    ext,
  };
}

export async function analyzeLocalAudioFile(
  file: File,
  relativePath: string,
  probedDurationSeconds = 0
): Promise<AnalyzedAudioMetadata> {
  const pathInfo = parsePathAndTrackIdentity(file.name, relativePath || file.name);
  let header: ParsedBinaryHeader = {};

  try {
    // Read first 256 KB to capture STREAMINFO, VORBIS_COMMENT, ID3v2 tags, and embedded cover headers
    const slice = file.slice(0, 262144);
    const buffer = await slice.arrayBuffer();
    header = parseAudioBinarySlice(new Uint8Array(buffer), file.size);
  } catch {
    // Continue with duration/size calculation
  }

  const format = header.detectedCodec || pathInfo.ext;
  const isLossless =
    header.isLossless ??
    (format === 'FLAC' ||
      format === 'WAV' ||
      format === 'ALAC' ||
      format === 'AIFF' ||
      format === 'AIF');

  const effectiveDuration =
    probedDurationSeconds > 0
      ? probedDurationSeconds
      : header.durationFromHeader && header.durationFromHeader > 0
        ? Math.round(header.durationFromHeader)
        : 180;

  const computedContainerKbps =
    effectiveDuration > 0 && file.size > 0
      ? Math.round((file.size * 8) / (effectiveDuration * 1000))
      : 0;

  let bitrateKbps =
    header.headerBitrateKbps && header.headerBitrateKbps > 0
      ? header.headerBitrateKbps
      : computedContainerKbps;

  if (
    (header.bitrateMode === 'VBR' || isLossless) &&
    computedContainerKbps >= 32 &&
    computedContainerKbps <= 12000
  ) {
    bitrateKbps = computedContainerKbps;
  }

  if (!bitrateKbps || bitrateKbps <= 0) {
    bitrateKbps = isLossless ? 1411 : 320;
  }

  const sampleRateHz =
    header.sampleRateHz && header.sampleRateHz > 0
      ? header.sampleRateHz
      : isLossless
        ? 44100
        : 44100;

  const bitDepthNum =
    header.bitDepthNum && header.bitDepthNum > 0
      ? header.bitDepthNum
      : isLossless
        ? 16
        : 16;

  const bitDepth = `${bitDepthNum}-bit`;
  const sampleRateLabel = formatSampleRateKhz(sampleRateHz);
  const bitrateMode: 'CBR' | 'VBR' | 'PCM' | 'LOSSLESS' =
    header.bitrateMode ?? (isLossless ? 'LOSSLESS' : 'CBR');

  const { tier, label: qualityTierLabel } = classifyBitrateTier(
    isLossless,
    bitrateKbps,
    sampleRateHz,
    bitDepthNum
  );

  const codecDetail = isLossless
    ? `${format} · ${bitDepth} / ${sampleRateLabel} · ${bitrateKbps.toLocaleString()} kbps`
    : `${format} · ${bitrateKbps} kbps ${bitrateMode} · ${sampleRateLabel}`;

  const qualityBadge = isLossless
    ? `${format} · ${bitDepth}/${sampleRateLabel} · ${bitrateKbps} KBPS`
    : `${format} · ${bitrateKbps} KBPS ${bitrateMode}`;

  const finalAlbum = cleanAlbumTitleString(header.tagAlbum || pathInfo.album) || pathInfo.album;
  const finalArtist =
    header.tagAlbumArtist || header.tagArtist || pathInfo.artist || 'Local Artist';
  const finalTitle = header.tagTitle || pathInfo.title;
  const finalTrackNumber = header.tagTrackNumber ?? pathInfo.trackNumber;
  const finalDiscNumber = header.tagDiscNumber ?? pathInfo.discNumber;

  return {
    title: finalTitle,
    artist: finalArtist,
    album: finalAlbum,
    folderName: finalAlbum || pathInfo.folderName,
    relativePath: relativePath || file.name,
    trackNumber: finalTrackNumber,
    discNumber: finalDiscNumber,
    embeddedCoverUrl: header.embeddedCoverUrl,
    hasValidBinaryHeader: Boolean(header.hasValidMagic),
    durationSeconds: effectiveDuration,
    format,
    codecDetail,
    isLossless,
    bitrateKbps,
    bitrateMode,
    sampleRateHz,
    sampleRateLabel,
    bitDepth,
    channels: header.channels ?? 2,
    fileSizeBytes: file.size,
    fileSizeLabel: formatFileSize(file.size),
    qualityTier: tier,
    qualityTierLabel,
    qualityBadge,
  };
}

// Recursive Drag-and-Drop directory traversal using WebKit FileSystemEntry API
interface WebKitEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
  file?: (
    success: (file: File) => void,
    error?: (err: unknown) => void
  ) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: WebKitEntry[]) => void,
      error?: (err: unknown) => void
    ) => void;
  };
}

async function traverseEntry(
  entry: WebKitEntry,
  parentPath = ''
): Promise<FileWithRelativePath[]> {
  const currentPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;

  if (entry.isFile && entry.file) {
    return new Promise((resolve) => {
      entry.file!(
        (file) => {
          const rel =
            (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
            currentPath ||
            file.name;
          resolve([{ file, relativePath: rel }]);
        },
        () => resolve([])
      );
    });
  }

  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const allEntries: WebKitEntry[] = [];

    const readBatch = (): Promise<WebKitEntry[]> =>
      new Promise((resolve) => {
        reader.readEntries(
          (batch) => resolve(batch),
          () => resolve([])
        );
      });

    while (true) {
      const batch = await readBatch();
      if (!batch || batch.length === 0) break;
      allEntries.push(...batch);
    }

    const nested = await Promise.all(
      allEntries.map((child) => traverseEntry(child, currentPath))
    );
    return nested.flat();
  }

  return [];
}

export async function extractFilesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<FileWithRelativePath[]> {
  const items = dataTransfer.items;
  if (items && items.length > 0) {
    const entries: WebKitEntry[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i] as DataTransferItem & {
        webkitGetAsEntry?: () => WebKitEntry | null;
      };
      if (typeof item.webkitGetAsEntry === 'function') {
        const entry = item.webkitGetAsEntry();
        if (entry) entries.push(entry);
      }
    }

    if (entries.length > 0) {
      const results = await Promise.all(entries.map((e) => traverseEntry(e, '')));
      const flat = results.flat();
      if (flat.length > 0) return flat;
    }
  }

  return Array.from(dataTransfer.files).map((file) => ({
    file,
    relativePath:
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
      file.name,
  }));
}
