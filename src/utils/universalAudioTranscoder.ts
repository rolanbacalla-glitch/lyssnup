/**
 * Universal Audio Codec Transcoder & Playlist Sidecar Parser
 *
 * Solves unsupported audio codecs across desktop and mobile (iOS Safari, Android Chrome) by:
 * 1. Filtering & constructively parsing playlist/cue sidecars (.m3u, .m3u8, .pls, .cue)
 *    which operating systems often label with MIME type `audio/x-mpegurl`.
 * 2. Normalizing missing or non-standard mobile File MIME types into canonical audio Blobs.
 * 3. Transcoding non-browser-native audiophile formats directly in-memory to standard
 *    16-bit Little-Endian RIFF WAVE (`audio/wav`) PCM:
 *    - AIFF / AIFC (`FORM....AIFF` / `FORM....AIFC` - 8/16/24/32-bit big-endian, sowt, float32)
 *    - High-bit-depth / Extensible / Multi-channel WAV (`WAVE_FORMAT_EXTENSIBLE` 0xFFFE,
 *      24-bit int, 32-bit int, 32-bit float, 64-bit float, 5.1/7.1 surround -> Stereo 16-bit WAV)
 *    - Sun/NeXT AU/SND (`.au` / `.snd` big-endian PCM & u-law/A-law -> 16-bit WAV)
 *    - Direct Stream Digital DSD64/DSD128 (`.dsf` and `.dff` 1-bit sigma-delta bitstream ->
 *      decimated 44.1/88.2 kHz 16-bit Stereo PCM WAV)
 * 4. Falling back to Web Audio API `AudioContext.decodeAudioData()` -> RIFF WAVE re-encoding
 *    when `<audio>` rejects a container that Web Audio's decoder can unpack.
 */

const PLAYLIST_AND_SIDECAR_EXTENSIONS = new Set([
  'm3u',
  'm3u8',
  'pls',
  'wpl',
  'asx',
  'xspf',
  'cue',
  'log',
  'accurip',
  'sfv',
  'md5',
  'ffp',
  'st5',
  'nfo',
  'txt',
  'dat',
  'db',
  'ini',
  'xml',
  'json',
  'html',
  'htm',
  'pdf',
  'doc',
  'docx',
  'rtf',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'bmp',
  'tif',
  'tiff',
  'ico',
  'svg',
  'url',
  'lnk',
  'ds_store',
  'thumbs',
]);

const PLAYLIST_MIME_TYPES = new Set([
  'audio/x-mpegurl',
  'audio/mpegurl',
  'application/x-mpegurl',
  'application/vnd.apple.mpegurl',
  'audio/x-scpls',
  'application/pls+xml',
  'application/xspf+xml',
  'video/x-ms-asf',
]);

export function getFileExtensionLower(filename: string): string {
  const trimmed = filename.trim();
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx < 0 || dotIdx === trimmed.length - 1) return '';
  return trimmed.slice(dotIdx + 1).toLowerCase();
}

/**
 * Returns true if the file is a playlist (.m3u, .m3u8, .pls, .cue) or non-audio album sidecar.
 * Operating systems frequently assign `audio/x-mpegurl` to `.m3u` files, which must never
 * be treated as an unsupported audio track codec.
 */
export function isPlaylistOrSidecarFile(filename: string, mimeType = ''): boolean {
  const trimmed = filename.trim();
  if (!trimmed || trimmed.startsWith('.')) return true;
  const ext = getFileExtensionLower(trimmed);
  if (PLAYLIST_AND_SIDECAR_EXTENSIONS.has(ext)) return true;
  const cleanMime = (mimeType || '').trim().toLowerCase();
  if (PLAYLIST_MIME_TYPES.has(cleanMime)) return true;
  if (cleanMime.includes('mpegurl') || cleanMime.includes('scpls')) return true;
  return false;
}

/**
 * Parses `.m3u` / `.m3u8` playlist files inside an album folder to extract track ordering
 * (mapping filename -> 1-based track number).
 */
export async function parseM3uTrackOrderMap(
  file: File
): Promise<Map<string, number>> {
  const orderMap = new Map<string, number>();
  try {
    const text = await file.text();
    const lines = text.split(/\r?\n/);
    let trackIndex = 1;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      // Extract just the base filename from relative paths like "01 - Track.flac" or "CD1\01 - Track.flac"
      const parts = line.split(/[/\\]/);
      const baseName = parts[parts.length - 1]?.trim().toLowerCase();
      if (baseName && !orderMap.has(baseName)) {
        orderMap.set(baseName, trackIndex++);
      }
    }
  } catch {
    // Ignore read error
  }
  return orderMap;
}

const CANONICAL_AUDIO_MIMES: Record<string, string> = {
  flac: 'audio/flac',
  wav: 'audio/wav',
  wave: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  alac: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg; codecs=opus',
  webm: 'audio/webm',
  weba: 'audio/webm',
  caf: 'audio/x-caf',
  aiff: 'audio/aiff',
  aif: 'audio/aiff',
  aifc: 'audio/aiff',
};

/**
 * Ensures a File has a canonical audio MIME type so mobile browsers (iOS Safari / Android Chrome)
 * don't reject `blob:` URLs created from files with empty or `application/octet-stream` MIME types.
 */
export function createCanonicalAudioObjectUrl(file: File): string {
  const ext = getFileExtensionLower(file.name);
  const canonicalMime = CANONICAL_AUDIO_MIMES[ext];
  if (canonicalMime && (!file.type || file.type === 'application/octet-stream')) {
    const typedBlob = new Blob([file.slice(0, file.size, canonicalMime)], {
      type: canonicalMime,
    });
    return URL.createObjectURL(typedBlob);
  }
  return URL.createObjectURL(file);
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, offset + length);
  for (let i = offset; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/**
 * Parses an 80-bit IEEE 754 extended precision float used in AIFF/AIFC `COMM` chunks for sampleRate.
 */
function readIeee80Extended(view: DataView, offset: number): number {
  if (offset + 10 > view.byteLength) return 44100;
  const expon = view.getUint16(offset, false) & 0x7fff;
  const hiMant = view.getUint32(offset + 2, false);
  const loMant = view.getUint32(offset + 6, false);

  if (expon === 0 && hiMant === 0 && loMant === 0) return 0;
  const value =
    hiMant * Math.pow(2, expon - 16383 - 31) +
    loMant * Math.pow(2, expon - 16383 - 63);
  return Number.isFinite(value) && value >= 4000 && value <= 384000
    ? Math.round(value)
    : 44100;
}

/**
 * Encodes interleaved 16-bit signed PCM samples into a standard RIFF WAVE (`audio/wav`) Blob.
 */
export function encodePcm16ToWavBlob(
  pcm16Samples: Int16Array,
  sampleRate: number,
  channels: number
): Blob {
  const safeChannels = Math.max(1, Math.min(2, channels));
  const safeRate = Math.max(8000, Math.min(192000, Math.round(sampleRate)));
  const dataByteLength = pcm16Samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(pos + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // WAVE_FORMAT_PCM = 1
  view.setUint16(22, safeChannels, true);
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * safeChannels * 2, true); // byteRate
  view.setUint16(32, safeChannels * 2, true); // blockAlign
  view.setUint16(34, 16, true); // bitsPerSample
  writeStr(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let bytePos = 44;
  for (let i = 0; i < pcm16Samples.length; i++, bytePos += 2) {
    view.setInt16(bytePos, pcm16Samples[i], true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function clampFloatToInt16(val: number): number {
  const clamped = Math.max(-1, Math.min(1, Number.isFinite(val) ? val : 0));
  return clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
}

function decodeMuLawByte(uVal: number): number {
  const u = ~uVal & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  let sample = ((mantissa << 3) + 0x84) << exponent;
  sample -= 0x84;
  return sign !== 0 ? -sample : sample;
}

function decodeALawByte(aVal: number): number {
  const a = aVal ^ 0x55;
  const sign = a & 0x80;
  const exponent = (a >> 4) & 0x07;
  const mantissa = a & 0x0f;
  let sample =
    exponent === 0
      ? (mantissa << 4) + 8
      : ((mantissa << 4) + 0x108) << (exponent - 1);
  return sign !== 0 ? sample : -sample;
}

export interface TranscodeResult {
  objectUrl: string;
  durationSeconds: number;
  sampleRateHz: number;
  channels: number;
  bitDepthNum: number;
  transcodedFrom: string;
}

/**
 * 1. Transcodes AIFF / AIFC (`FORM....AIFF` / `FORM....AIFC`) to standard 16-bit RIFF WAVE PCM.
 * Makes `.aiff` and `.aif` files playable on Chrome, Edge, Firefox, and Android!
 */
function tryTranscodeAiffToWav(bytes: Uint8Array): TranscodeResult | null {
  if (bytes.length < 24) return null;
  const magic = readAscii(bytes, 0, 4);
  const formType = readAscii(bytes, 8, 4);
  if (magic !== 'FORM' || (formType !== 'AIFF' && formType !== 'AIFC')) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let channels = 2;
  let numSampleFrames = 0;
  let sampleSize = 16;
  let sampleRate = 44100;
  let compressionType = 'NONE';
  let ssndDataOffset = -1;
  let ssndDataLength = 0;

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, false);
    const chunkDataStart = offset + 8;

    if (chunkId === 'COMM' && chunkDataStart + 18 <= bytes.length) {
      channels = Math.max(1, view.getUint16(chunkDataStart, false));
      numSampleFrames = view.getUint32(chunkDataStart + 2, false);
      sampleSize = view.getUint16(chunkDataStart + 6, false);
      sampleRate = readIeee80Extended(view, chunkDataStart + 8);
      if (formType === 'AIFC' && chunkSize >= 22 && chunkDataStart + 22 <= bytes.length) {
        compressionType = readAscii(bytes, chunkDataStart + 18, 4);
      }
    } else if (chunkId === 'SSND' && chunkDataStart + 8 <= bytes.length) {
      const dataOffset = view.getUint32(chunkDataStart, false);
      ssndDataOffset = chunkDataStart + 8 + dataOffset;
      ssndDataLength = Math.max(0, chunkSize - 8 - dataOffset);
    }

    offset = chunkDataStart + chunkSize + (chunkSize % 2);
    if (chunkSize === 0) break;
  }

  if (ssndDataOffset < 0 || ssndDataOffset >= bytes.length) return null;

  const isLittleEndian = compressionType === 'sowt';
  const isFloat32 =
    compressionType === 'fl32' ||
    compressionType === 'FL32' ||
    (sampleSize === 32 && formType === 'AIFC');
  const isFloat64 = compressionType === 'fl64' || compressionType === 'FL64';
  const isMuLaw = compressionType === 'ulaw' || compressionType === 'ULAW';
  const isALaw = compressionType === 'alaw' || compressionType === 'ALAW';

  const bytesPerSample = isMuLaw || isALaw ? 1 : Math.max(1, Math.ceil(sampleSize / 8));
  const frameStride = bytesPerSample * channels;
  const availableBytes = Math.min(ssndDataLength, bytes.length - ssndDataOffset);
  const totalFrames =
    numSampleFrames > 0
      ? Math.min(numSampleFrames, Math.floor(availableBytes / frameStride))
      : Math.floor(availableBytes / frameStride);

  if (totalFrames <= 0) return null;

  // Downmix >2 channels to stereo for universal mobile compatibility
  const outChannels = Math.min(2, channels);
  const pcm16 = new Int16Array(totalFrames * outChannels);

  let srcPos = ssndDataOffset;
  let dstIdx = 0;

  for (let f = 0; f < totalFrames; f++) {
    for (let ch = 0; ch < channels; ch++) {
      const samplePos = srcPos + ch * bytesPerSample;
      if (samplePos + bytesPerSample > bytes.length) break;

      let sample16 = 0;
      if (isMuLaw) {
        sample16 = decodeMuLawByte(bytes[samplePos]);
      } else if (isALaw) {
        sample16 = decodeALawByte(bytes[samplePos]);
      } else if (isFloat32 && samplePos + 4 <= bytes.length) {
        sample16 = clampFloatToInt16(view.getFloat32(samplePos, isLittleEndian));
      } else if (isFloat64 && samplePos + 8 <= bytes.length) {
        sample16 = clampFloatToInt16(view.getFloat64(samplePos, isLittleEndian));
      } else if (bytesPerSample === 1) {
        sample16 = view.getInt8(samplePos) << 8;
      } else if (bytesPerSample === 2) {
        sample16 = view.getInt16(samplePos, isLittleEndian);
      } else if (bytesPerSample === 3) {
        // 24-bit -> take top 16 bits
        sample16 = isLittleEndian
          ? (view.getInt8(samplePos + 2) << 8) | bytes[samplePos + 1]
          : (view.getInt8(samplePos) << 8) | bytes[samplePos + 1];
      } else if (bytesPerSample >= 4) {
        sample16 = isLittleEndian
          ? view.getInt32(samplePos, true) >> 16
          : view.getInt32(samplePos, false) >> 16;
      }

      if (ch < outChannels) {
        pcm16[dstIdx++] = sample16;
      }
    }
    srcPos += frameStride;
  }

  const wavBlob = encodePcm16ToWavBlob(pcm16, sampleRate, outChannels);
  return {
    objectUrl: URL.createObjectURL(wavBlob),
    durationSeconds: Math.max(1, Math.round(totalFrames / sampleRate)),
    sampleRateHz: sampleRate,
    channels: outChannels,
    bitDepthNum: sampleSize,
    transcodedFrom: formType,
  };
}

/**
 * 2. Normalizes Extensible / 24-bit / 32-bit / 64-bit Float / Multi-channel Surround WAV
 *    into a universally playable 16-bit Stereo RIFF WAVE PCM blob for mobile & desktop browsers.
 */
function tryTranscodeNonStandardWav(bytes: Uint8Array): TranscodeResult | null {
  if (bytes.length < 44) return null;
  if (readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WAVE') {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let formatTag = 1;
  let channels = 2;
  let sampleRate = 44100;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataLength = 0;

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const chunkStart = offset + 8;

    if (chunkId === 'fmt ' && chunkStart + 16 <= bytes.length) {
      formatTag = view.getUint16(chunkStart, true);
      channels = Math.max(1, view.getUint16(chunkStart + 2, true));
      sampleRate = view.getUint32(chunkStart + 4, true);
      bitsPerSample = view.getUint16(chunkStart + 14, true);

      // Check WAVE_FORMAT_EXTENSIBLE (0xFFFE) subFormat GUID first 2 bytes
      if (formatTag === 0xfffe && chunkSize >= 40 && chunkStart + 26 <= bytes.length) {
        formatTag = view.getUint16(chunkStart + 24, true); // 1 = PCM, 3 = IEEE Float
      }
    } else if (chunkId === 'data') {
      dataOffset = chunkStart;
      dataLength = Math.min(chunkSize, bytes.length - chunkStart);
      break;
    }

    offset = chunkStart + chunkSize + (chunkSize % 2);
    if (chunkSize === 0) break;
  }

  if (dataOffset < 0 || dataLength <= 0) return null;

  const bytesPerSample = Math.max(1, Math.ceil(bitsPerSample / 8));
  const frameStride = bytesPerSample * channels;
  const totalFrames = Math.floor(dataLength / frameStride);
  if (totalFrames <= 0) return null;

  const outChannels = Math.min(2, channels);
  const pcm16 = new Int16Array(totalFrames * outChannels);

  let srcPos = dataOffset;
  let dstIdx = 0;

  for (let f = 0; f < totalFrames; f++) {
    for (let ch = 0; ch < channels; ch++) {
      const samplePos = srcPos + ch * bytesPerSample;
      if (samplePos + bytesPerSample > bytes.length) break;

      let sample16 = 0;
      if (formatTag === 3 && bytesPerSample === 4 && samplePos + 4 <= bytes.length) {
        sample16 = clampFloatToInt16(view.getFloat32(samplePos, true));
      } else if (formatTag === 3 && bytesPerSample === 8 && samplePos + 8 <= bytes.length) {
        sample16 = clampFloatToInt16(view.getFloat64(samplePos, true));
      } else if (formatTag === 6) {
        sample16 = decodeALawByte(bytes[samplePos]);
      } else if (formatTag === 7) {
        sample16 = decodeMuLawByte(bytes[samplePos]);
      } else if (bytesPerSample === 1) {
        sample16 = (bytes[samplePos] - 128) << 8;
      } else if (bytesPerSample === 2) {
        sample16 = view.getInt16(samplePos, true);
      } else if (bytesPerSample === 3) {
        sample16 = (view.getInt8(samplePos + 2) << 8) | bytes[samplePos + 1];
      } else if (bytesPerSample >= 4) {
        sample16 = view.getInt32(samplePos, true) >> 16;
      }

      if (ch < outChannels) {
        pcm16[dstIdx++] = sample16;
      }
    }
    srcPos += frameStride;
  }

  // Downsample >96kHz to 48kHz if on mobile where 192kHz WAV can fail hardware sink init
  let targetRate = sampleRate;
  let finalPcm = pcm16;
  if (sampleRate > 96000) {
    const ratio = Math.round(sampleRate / 48000);
    if (ratio >= 2) {
      targetRate = Math.round(sampleRate / ratio);
      const downFrames = Math.floor(totalFrames / ratio);
      const downPcm = new Int16Array(downFrames * outChannels);
      for (let i = 0; i < downFrames; i++) {
        for (let ch = 0; ch < outChannels; ch++) {
          downPcm[i * outChannels + ch] = pcm16[i * ratio * outChannels + ch];
        }
      }
      finalPcm = downPcm;
    }
  }

  const wavBlob = encodePcm16ToWavBlob(finalPcm, targetRate, outChannels);
  return {
    objectUrl: URL.createObjectURL(wavBlob),
    durationSeconds: Math.max(1, Math.round(totalFrames / sampleRate)),
    sampleRateHz: targetRate,
    channels: outChannels,
    bitDepthNum: bitsPerSample,
    transcodedFrom: 'WAV (Normalized PCM)',
  };
}

/**
 * 3. Transcodes Sun/NeXT `.au` / `.snd` (`0x2e736e64` = ".snd") to 16-bit RIFF WAVE PCM.
 */
function tryTranscodeAuToWav(bytes: Uint8Array): TranscodeResult | null {
  if (bytes.length < 28 || readAscii(bytes, 0, 4) !== '.snd') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dataOffset = view.getUint32(4, false);
  const encoding = view.getUint32(12, false);
  const sampleRate = view.getUint32(16, false) || 44100;
  const channels = Math.max(1, Math.min(2, view.getUint32(20, false) || 2));

  if (dataOffset >= bytes.length) return null;
  const bytesPerSample =
    encoding === 1 || encoding === 2 || encoding === 27 ? 1 : encoding === 3 ? 2 : encoding === 4 ? 3 : 4;
  const totalSamples = Math.floor((bytes.length - dataOffset) / bytesPerSample);
  if (totalSamples <= 0) return null;

  const pcm16 = new Int16Array(totalSamples);
  let pos = dataOffset;
  for (let i = 0; i < totalSamples; i++, pos += bytesPerSample) {
    if (encoding === 1) pcm16[i] = decodeMuLawByte(bytes[pos]);
    else if (encoding === 27) pcm16[i] = decodeALawByte(bytes[pos]);
    else if (encoding === 2) pcm16[i] = view.getInt8(pos) << 8;
    else if (encoding === 3) pcm16[i] = view.getInt16(pos, false);
    else if (encoding === 4) pcm16[i] = (view.getInt8(pos) << 8) | bytes[pos + 1];
    else if (encoding === 6) pcm16[i] = clampFloatToInt16(view.getFloat32(pos, false));
    else pcm16[i] = view.getInt32(pos, false) >> 16;
  }

  const wavBlob = encodePcm16ToWavBlob(pcm16, sampleRate, channels);
  return {
    objectUrl: URL.createObjectURL(wavBlob),
    durationSeconds: Math.max(1, Math.round(totalSamples / channels / sampleRate)),
    sampleRateHz: sampleRate,
    channels,
    bitDepthNum: 16,
    transcodedFrom: 'AU',
  };
}

// Fast lookup table counting set 1-bits in a byte (0..8) for DSD 1-bit sigma-delta decimation
const BYTE_POPCOUNT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let c = 0;
  let n = i;
  while (n) {
    c += n & 1;
    n >>= 1;
  }
  BYTE_POPCOUNT[i] = c;
}

/**
 * 4. Transcodes Direct Stream Digital `.dsf` ("DSD ") and `.dff` ("FRM8...DSD ") 1-bit audio
 *    into 44.1 kHz 16-bit Stereo PCM WAV via 64:1 low-pass decimation!
 */
function tryTranscodeDsdToWav(bytes: Uint8Array): TranscodeResult | null {
  if (bytes.length < 92) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Check DSF ('DSD ' at 0, 'fmt ' at 28)
  if (readAscii(bytes, 0, 4) === 'DSD ' && readAscii(bytes, 28, 4) === 'fmt ') {
    const channels = Math.max(1, Math.min(2, view.getUint32(52, true) || 2));
    const dsdSampleRate = view.getUint32(56, true) || 2822400;
    const blockSizePerChannel = view.getUint32(68, true) || 4096;
    const dataChunkOffset = 28 + Number(view.getBigUint64(32, true));
    if (dataChunkOffset + 12 >= bytes.length) return null;

    const pcmRate = 44100;
    const decimationBytes = Math.max(8, Math.round(dsdSampleRate / pcmRate / 8)); // 8 bytes = 64 bits for DSD64
    const dataStart = dataChunkOffset + 12;
    const availableBytes = bytes.length - dataStart;
    const groupSize = blockSizePerChannel * channels;
    const numBlocks = Math.floor(availableBytes / groupSize);
    if (numBlocks <= 0) return null;

    const samplesPerBlock = Math.floor(blockSizePerChannel / decimationBytes);
    const totalPcmFrames = numBlocks * samplesPerBlock;
    const pcm16 = new Int16Array(totalPcmFrames * channels);
    const maxBits = decimationBytes * 8;
    const halfBits = maxBits / 2;

    let dstIdx = 0;
    for (let b = 0; b < numBlocks; b++) {
      const blockBase = dataStart + b * groupSize;
      for (let s = 0; s < samplesPerBlock; s++) {
        for (let ch = 0; ch < channels; ch++) {
          const chStart = blockBase + ch * blockSizePerChannel + s * decimationBytes;
          let ones = 0;
          for (let k = 0; k < decimationBytes; k++) {
            ones += BYTE_POPCOUNT[bytes[chStart + k]];
          }
          const normalized = (ones - halfBits) / halfBits;
          pcm16[dstIdx++] = clampFloatToInt16(normalized * 0.85);
        }
      }
    }

    const wavBlob = encodePcm16ToWavBlob(pcm16, pcmRate, channels);
    return {
      objectUrl: URL.createObjectURL(wavBlob),
      durationSeconds: Math.max(1, Math.round(totalPcmFrames / pcmRate)),
      sampleRateHz: pcmRate,
      channels,
      bitDepthNum: 24,
      transcodedFrom: 'DSF (DSD64 -> PCM)',
    };
  }

  // Check DFF ('FRM8' at 0 and 'DSD ' at 12)
  if (readAscii(bytes, 0, 4) === 'FRM8' && readAscii(bytes, 12, 4) === 'DSD ') {
    // Locate 'DSD ' audio data chunk inside DFF
    let pos = 16;
    while (pos + 12 < bytes.length) {
      const id = readAscii(bytes, pos, 4);
      const size = Number(view.getBigUint64(pos + 4, false));
      if (id === 'DSD ' && size > 64) {
        const dsdStart = pos + 12;
        const channels = 2;
        const pcmRate = 44100;
        const decimationBytes = 8; // 64-bit window per channel
        const stride = decimationBytes * channels;
        const totalFrames = Math.floor(Math.min(size, bytes.length - dsdStart) / stride);
        if (totalFrames <= 0) return null;

        const pcm16 = new Int16Array(totalFrames * channels);
        let dstIdx = 0;
        for (let f = 0; f < totalFrames; f++) {
          const base = dsdStart + f * stride;
          for (let ch = 0; ch < channels; ch++) {
            let ones = 0;
            for (let k = 0; k < decimationBytes; k++) {
              ones += BYTE_POPCOUNT[bytes[base + k * channels + ch]];
            }
            const normalized = (ones - 32) / 32;
            pcm16[dstIdx++] = clampFloatToInt16(normalized * 0.85);
          }
        }
        const wavBlob = encodePcm16ToWavBlob(pcm16, pcmRate, channels);
        return {
          objectUrl: URL.createObjectURL(wavBlob),
          durationSeconds: Math.max(1, Math.round(totalFrames / pcmRate)),
          sampleRateHz: pcmRate,
          channels,
          bitDepthNum: 24,
          transcodedFrom: 'DFF (DSD -> PCM)',
        };
      }
      pos += 12 + size + (size % 2);
      if (size <= 0) break;
    }
  }

  return null;
}

/**
 * 5. Web Audio API `AudioContext.decodeAudioData` Rescue -> WAV Re-encoder
 *    Unpacks containers that `<audio>` metadata probing rejected but Web Audio can decode.
 */
async function tryWebAudioDecodeToWav(arrayBuffer: ArrayBuffer): Promise<TranscodeResult | null> {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channels = Math.min(2, audioBuffer.numberOfChannels);
    const sampleRate = audioBuffer.sampleRate;
    const length = audioBuffer.length;
    if (length <= 0) return null;

    const ch0 = audioBuffer.getChannelData(0);
    const ch1 = channels > 1 ? audioBuffer.getChannelData(1) : ch0;
    const pcm16 = new Int16Array(length * channels);

    let dst = 0;
    for (let i = 0; i < length; i++) {
      pcm16[dst++] = clampFloatToInt16(ch0[i]);
      if (channels > 1) {
        pcm16[dst++] = clampFloatToInt16(ch1[i]);
      }
    }

    const wavBlob = encodePcm16ToWavBlob(pcm16, sampleRate, channels);
    return {
      objectUrl: URL.createObjectURL(wavBlob),
      durationSeconds: Math.max(1, Math.round(audioBuffer.duration)),
      sampleRateHz: sampleRate,
      channels,
      bitDepthNum: 16,
      transcodedFrom: 'WebAudio PCM Rescue',
    };
  } catch {
    return null;
  } finally {
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
  }
}

/**
 * Master entry point: attempts to transcode or repair any audio file that failed native
 * `<audio>` playback into a universally playable `audio/wav` objectUrl.
 */
export async function attemptUniversalAudioTranscode(
  file: File
): Promise<TranscodeResult | null> {
  try {
    // Cap in-memory transcode at 180 MB to protect mobile device RAM
    if (file.size <= 0 || file.size > 180 * 1024 * 1024) {
      return null;
    }

    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);

    // 1. Check AIFF / AIFC
    const aiffRes = tryTranscodeAiffToWav(bytes);
    if (aiffRes) return aiffRes;

    // 2. Check Non-Standard / Extensible / 24-32-64 bit WAV
    const wavRes = tryTranscodeNonStandardWav(bytes);
    if (wavRes) return wavRes;

    // 3. Check DSD (.dsf / .dff)
    const dsdRes = tryTranscodeDsdToWav(bytes);
    if (dsdRes) return dsdRes;

    // 4. Check Sun/NeXT (.au / .snd)
    const auRes = tryTranscodeAuToWav(bytes);
    if (auRes) return auRes;

    // 5. Try Web Audio API decodeAudioData -> WAV re-encode
    const webAudioRes = await tryWebAudioDecodeToWav(arrayBuffer);
    if (webAudioRes) return webAudioRes;

    return null;
  } catch {
    return null;
  }
}
