import type {
  OutputDevice,
  QualityOption,
  StreamingProviderId,
  StreamingProviderState,
  StreamingQualityTier,
  Track,
  UPnPServer,
} from '../types/media';

export const PROVIDER_QUALITY_OPTIONS: Record<StreamingProviderId, QualityOption[]> = {
  spotify: [
    {
      id: 'best',
      label: 'Lossless (Spotify Connect)',
      badge: 'SPOTIFY CONNECT',
      sampleRate: '44.1 kHz',
      bitDepth: '24-bit',
      format: 'FLAC',
      bitrateKbps: 1411,
    },
    {
      id: 'high',
      label: 'Web Player High (Browser SDK)',
      badge: 'SPOTIFY WEB SDK',
      sampleRate: '44.1 kHz',
      bitDepth: '',
      format: 'AAC',
      bitrateKbps: 256,
    },
    {
      id: 'standard',
      label: 'Web Player Standard',
      badge: 'SPOTIFY WEB',
      sampleRate: '44.1 kHz',
      bitDepth: '',
      format: 'AAC',
      bitrateKbps: 128,
    },
  ],
  'apple-music': [
    {
      id: 'best',
      label: 'Hi-Res Lossless (Best)',
      badge: 'APPLE MUSIC HI-RES',
      sampleRate: '192 kHz',
      bitDepth: '24-bit',
      format: 'ALAC',
      bitrateKbps: 9216,
    },
    {
      id: 'high',
      label: 'Lossless',
      badge: 'APPLE MUSIC LOSSLESS',
      sampleRate: '48 kHz',
      bitDepth: '24-bit',
      format: 'ALAC',
      bitrateKbps: 2304,
    },
    {
      id: 'standard',
      label: 'High Efficiency',
      badge: 'APPLE MUSIC',
      sampleRate: '44.1 kHz',
      bitDepth: '',
      format: 'AAC',
      bitrateKbps: 256,
    },
  ],
  deezer: [
    {
      id: 'best',
      label: 'HiFi Lossless (Best)',
      badge: 'DEEZER HIFI',
      sampleRate: '44.1 kHz',
      bitDepth: '16-bit',
      format: 'FLAC',
      bitrateKbps: 1411,
    },
    {
      id: 'high',
      label: 'High Quality',
      badge: 'DEEZER',
      sampleRate: '44.1 kHz',
      bitDepth: '',
      format: 'MP3',
      bitrateKbps: 320,
    },
    {
      id: 'standard',
      label: 'Standard',
      badge: 'DEEZER',
      sampleRate: '44.1 kHz',
      bitDepth: '',
      format: 'MP3',
      bitrateKbps: 128,
    },
  ],
  'amazon-music': [
    {
      id: 'best',
      label: 'Ultra HD (Best)',
      badge: 'AMAZON ULTRA HD',
      sampleRate: '96 kHz',
      bitDepth: '24-bit',
      format: 'FLAC',
      bitrateKbps: 4608,
    },
    {
      id: 'high',
      label: 'HD Lossless',
      badge: 'AMAZON HD',
      sampleRate: '44.1 kHz',
      bitDepth: '16-bit',
      format: 'FLAC',
      bitrateKbps: 1411,
    },
    {
      id: 'standard',
      label: 'Standard',
      badge: 'AMAZON MUSIC',
      sampleRate: '48 kHz',
      bitDepth: '',
      format: 'OPUS',
      bitrateKbps: 256,
    },
  ],
};

export function pickQualityOption(
  options: QualityOption[] | undefined,
  tier: StreamingQualityTier
): QualityOption | undefined {
  if (!options || options.length === 0) return undefined;
  const sorted = [...options].sort((a, b) => b.bitrateKbps - a.bitrateKbps);
  if (tier === 'best') return sorted[0];
  return sorted.find((o) => o.id === tier) ?? sorted[0];
}

export const IDLE_EMPTY_TRACK_ID = 'verlune-idle';

export const IDLE_EMPTY_TRACK: Track = {
  id: IDLE_EMPTY_TRACK_ID,
  title: 'Nothing Playing',
  artist: 'Choose a station in Radio, sign in to Spotify, or drop local audio files',
  album: 'Verlune',
  duration: 0,
  coverUrl: '',
  palette: {
    primary: '#1f2937',
    secondary: '#09090b',
    tertiary: '#64748b',
    glow: 'rgba(148, 163, 184, 0.22)',
  },
  source: 'local',
  qualityBadge: 'READY',
  sampleRate: '—',
  bitDepth: '—',
  format: 'IDLE',
  lrcLyrics: '',
};

const LEGACY_DEMO_TRACK_IDS = new Set([
  'demo-obsidian-tide',
  'demo-solar-drift',
  'demo-velvet-echo',
  'demo-emerald-static',
  'cat-quartz-nocturne',
  'cat-cobalt-horizon',
]);

export function isLegacyDemoTrack(track: Track | null | undefined): boolean {
  if (!track) return true;
  if (track.id === IDLE_EMPTY_TRACK_ID) return true;
  if (LEGACY_DEMO_TRACK_IDS.has(track.id)) return true;
  if (track.id.startsWith('demo-') || track.id.startsWith('cat-')) return true;
  if (
    track.synthProfile &&
    !track.streamUrl &&
    !track.objectUrl &&
    !track.spotifyUri &&
    !track.isLiveRadio
  ) {
    return true;
  }
  return false;
}

export function sanitizeRestoredQueue(queue: Track[] | undefined | null): Track[] {
  if (!Array.isArray(queue)) return [];
  return queue.filter((track) => !isLegacyDemoTrack(track));
}

export const DEMO_TRACKS: Track[] = [];
export const EXTRA_CATALOG_TRACKS: Track[] = [];
export const ALL_CATALOG_TRACKS: Track[] = [];

export const INITIAL_UPNP_SERVERS: UPnPServer[] = [];

export const INITIAL_STREAMING_PROVIDERS: StreamingProviderState[] = [
  {
    id: 'spotify',
    name: 'Spotify',
    sdkLabel: 'Web Playback SDK & Connect',
    qualitySpec: '24-bit/44.1 kHz FLAC (Connect) · 256 kbps AAC (Web SDK)',
    accentColor: '#1DB954',
    status: 'disconnected',
    accountLabel: 'Not Signed In',
    selectedQuality: 'best',
    availableQualities: PROVIDER_QUALITY_OPTIONS.spotify,
  },
];

export const OUTPUT_DEVICES: OutputDevice[] = [
  {
    id: 'browser-webaudio',
    name: 'This Device (System Default Output)',
    protocol: 'Web Audio',
    detail: '32-bit Float Internal DSP Engine · System Default Audio Output',
    category: 'this-computer',
    sinkId: '',
    manufacturer: 'System Audio',
    model: 'OS Default Audio Interface',
    maxResolution: '32-bit / 192 kHz',
    signalPathQuality: 'enhanced',
    signalPathSummary: 'Source → 64-bit Float DSP → OS Audio Output',
    isSystemHardware: true,
    exclusiveMode: false,
  },
];
