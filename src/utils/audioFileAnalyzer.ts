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
};

export function checkUnsupportedAudioReason(name: string): string | null {
  const match = name.trim().match(/\.([a-z0-9]+)$/i);
  if (!match) return null;
  const ext = match[1].toLowerCase();
  return KNOWN_UNSUPPORTED_AUDIO_EXTENSIONS[ext] ?? null;
}

export function isSupportedAudioFilename(name: string, mimeType = ''): boolean {
  if (checkUnsupportedAudioReason(name)) return false;
  if (mimeType.startsWith('audio/')) return true;
  return /\.(mp3|flac|wav|m4a|ogg|oga|opus|aac|alac|aiff|aif|webm)$/i.test(name);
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
  return /^(cover|folder|front|album|artwork|art|thumb)\.(jpg|jpeg|png|webp)$/i.test(
    name.trim()
  ) || /\.(jpg|jpeg|png|webp)$/i.test(name.trim());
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

interface ParsedBinaryHeader {
  sampleRateHz?: number;
  bitDepthNum?: number;
  channels?: number;
  headerBitrateKbps?: number;
  bitrateMode?: 'CBR' | 'VBR' | 'PCM' | 'LOSSLESS';
  detectedCodec?: string;
  isLossless?: boolean;
  durationFromHeader?: number;
  id3Title?: string;
  id3Artist?: string;
  id3Album?: string;
}

function parseAudioBinarySlice(bytes: Uint8Array, fileSizeBytes: number): ParsedBinaryHeader {
  const result: ParsedBinaryHeader = {};
  if (bytes.length < 16) return result;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // 1. Check FLAC ('fLaC')
  if (decodeAscii(bytes, 0, 4) === 'fLaC') {
    result.detectedCodec = 'FLAC';
    result.isLossless = true;
    result.bitrateMode = 'LOSSLESS';
    if (bytes.length >= 42) {
      // STREAMINFO block starts at byte 8 (after 4-byte fLaC and 4-byte block header)
      // Bytes 18..25 of file (offset 10..17 of STREAMINFO):
      // 20 bits sample rate, 3 bits channels-1, 5 bits bps-1, 36 bits total samples
      const b18 = bytes[18];
      const b19 = bytes[19];
      const b20 = bytes[20];
      const b21 = bytes[21];
      const sampleRate = (b18 << 12) | (b19 << 4) | (b20 >> 4);
      const channels = ((b20 >> 1) & 0x07) + 1;
      const bps = (((b20 & 0x01) << 4) | (b21 >> 4)) + 1;

      const totalSamplesHigh = b21 & 0x0f;
      const totalSamplesLow = view.getUint32(22, false);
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
    }
    return result;
  }

  // 2. Check WAV ('RIFF' ... 'WAVE')
  if (decodeAscii(bytes, 0, 4) === 'RIFF' && decodeAscii(bytes, 8, 4) === 'WAVE') {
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
      if (frameId === 'TIT2' && !result.id3Title) {
        result.id3Title = decodeId3TextFrame(payload);
      } else if (frameId === 'TPE1' && !result.id3Artist) {
        result.id3Artist = decodeId3TextFrame(payload);
      } else if (frameId === 'TALB' && !result.id3Album) {
        result.id3Album = decodeId3TextFrame(payload);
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

function parsePathAndTrackIdentity(
  filename: string,
  relativePath: string
): {
  title: string;
  artist: string;
  album: string;
  folderName: string;
  ext: string;
} {
  const extMatch = filename.match(/\.([a-z0-9]+)$/i);
  const ext = extMatch ? extMatch[1].toUpperCase() : 'AUDIO';
  const base = filename
    .replace(/\.[^/.]+$/, '')
    .replace(/^\d+\s*[-._)]*\s*/, '');

  const segments = relativePath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  // e.g. "Music Collection/Daft Punk/Random Access Memories/01 - Give Life Back to Music.flac"
  const folderName =
    segments.length >= 2
      ? segments.slice(0, segments.length - 1).join(' / ')
      : 'Local Music Folder';

  const parentFolder =
    segments.length >= 2 ? segments[segments.length - 2] : 'Local Music Folder';
  const grandParentFolder =
    segments.length >= 3 ? segments[segments.length - 3] : '';

  const dashParts = base.split(' - ');
  if (dashParts.length >= 2) {
    return {
      artist: dashParts[0].trim() || grandParentFolder || 'Local Artist',
      title: dashParts.slice(1).join(' - ').trim() || base,
      album: parentFolder,
      folderName,
      ext,
    };
  }

  return {
    artist: grandParentFolder || parentFolder || 'Local Artist',
    title: base || filename,
    album: parentFolder,
    folderName,
    ext,
  };
}

export async function analyzeLocalAudioFile(
  file: File,
  relativePath: string,
  probedDurationSeconds: number
): Promise<AnalyzedAudioMetadata> {
  const pathInfo = parsePathAndTrackIdentity(file.name, relativePath || file.name);
  let header: ParsedBinaryHeader = {};

  try {
    const slice = file.slice(0, 65536);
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
        ? header.durationFromHeader
        : 180;

  const computedContainerKbps =
    effectiveDuration > 0 && file.size > 0
      ? Math.round((file.size * 8) / (effectiveDuration * 1000))
      : 0;

  let bitrateKbps =
    header.headerBitrateKbps && header.headerBitrateKbps > 0
      ? header.headerBitrateKbps
      : computedContainerKbps;

  // For VBR MP3/AAC/OGG or FLAC, the actual container kbps is often the truest average bitrate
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
        ? 48000
        : 44100;

  const bitDepthNum =
    header.bitDepthNum && header.bitDepthNum > 0
      ? header.bitDepthNum
      : isLossless
        ? 24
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

  return {
    title: header.id3Title || pathInfo.title,
    artist: header.id3Artist || pathInfo.artist,
    album: header.id3Album || pathInfo.album,
    folderName: pathInfo.folderName,
    relativePath: relativePath || file.name,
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
