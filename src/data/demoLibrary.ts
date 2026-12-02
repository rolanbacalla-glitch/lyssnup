import obsidianTideCover from '../assets/images/album_obsidian_tide_1795936403854.jpg';
import solarDriftCover from '../assets/images/album_solar_drift_1795936404957.jpg';
import velvetEchoCover from '../assets/images/album_velvet_echo_1795936402823.jpg';
import emeraldStaticCover from '../assets/images/album_emerald_static_1795936405736.jpg';
import quartzNocturneCover from '../assets/images/album_quartz_nocturne_1795936406231.jpg';
import cobaltHorizonCover from '../assets/images/album_cobalt_horizon_1795936405558.jpg';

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
      badge: '24-BIT / 44.1KHZ FLAC · SPOTIFY CONNECT',
      sampleRate: '44.1 kHz',
      bitDepth: '24-bit',
      format: 'FLAC',
      bitrateKbps: 1411,
    },
    {
      id: 'high',
      label: 'Web Player High (Browser SDK)',
      badge: '256KBPS AAC · SPOTIFY WEB SDK',
      sampleRate: '44.1 kHz',
      bitDepth: '256 kbps',
      format: 'AAC',
      bitrateKbps: 256,
    },
    {
      id: 'standard',
      label: 'Web Player Standard',
      badge: '128KBPS AAC · SPOTIFY WEB',
      sampleRate: '44.1 kHz',
      bitDepth: '128 kbps',
      format: 'AAC',
      bitrateKbps: 128,
    },
  ],
  'apple-music': [
    {
      id: 'best',
      label: 'Hi-Res Lossless (Best)',
      badge: '24-BIT ALAC · APPLE MUSIC',
      sampleRate: '192 kHz',
      bitDepth: '24-bit',
      format: 'ALAC',
      bitrateKbps: 9216,
    },
    {
      id: 'high',
      label: 'Lossless',
      badge: '24-BIT / 48KHZ ALAC · APPLE MUSIC',
      sampleRate: '48 kHz',
      bitDepth: '24-bit',
      format: 'ALAC',
      bitrateKbps: 2304,
    },
    {
      id: 'standard',
      label: 'High Efficiency',
      badge: '256KBPS AAC · APPLE MUSIC',
      sampleRate: '44.1 kHz',
      bitDepth: '256 kbps',
      format: 'AAC',
      bitrateKbps: 256,
    },
  ],
  deezer: [
    {
      id: 'best',
      label: 'HiFi Lossless (Best)',
      badge: '16-BIT FLAC · DEEZER HIFI',
      sampleRate: '44.1 kHz',
      bitDepth: '16-bit',
      format: 'FLAC',
      bitrateKbps: 1411,
    },
    {
      id: 'high',
      label: 'High Quality',
      badge: '320KBPS MP3 · DEEZER',
      sampleRate: '44.1 kHz',
      bitDepth: '320 kbps',
      format: 'MP3',
      bitrateKbps: 320,
    },
    {
      id: 'standard',
      label: 'Standard',
      badge: '128KBPS MP3 · DEEZER',
      sampleRate: '44.1 kHz',
      bitDepth: '128 kbps',
      format: 'MP3',
      bitrateKbps: 128,
    },
  ],
  'amazon-music': [
    {
      id: 'best',
      label: 'Ultra HD (Best)',
      badge: '24-BIT ULTRA HD · AMAZON',
      sampleRate: '96 kHz',
      bitDepth: '24-bit',
      format: 'FLAC',
      bitrateKbps: 4608,
    },
    {
      id: 'high',
      label: 'HD Lossless',
      badge: '16-BIT HD · AMAZON',
      sampleRate: '44.1 kHz',
      bitDepth: '16-bit',
      format: 'FLAC',
      bitrateKbps: 1411,
    },
    {
      id: 'standard',
      label: 'Standard',
      badge: '256KBPS OPUS · AMAZON',
      sampleRate: '48 kHz',
      bitDepth: '256 kbps',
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

export const DEMO_TRACKS: Track[] = [
  {
    id: 'demo-obsidian-tide',
    title: 'Obsidian Tide',
    artist: 'Kaelen Voss',
    album: 'Monolith Horizons',
    duration: 192,
    coverUrl: obsidianTideCover,
    palette: {
      primary: '#1e5b88',
      secondary: '#0f294a',
      tertiary: '#38bdf8',
      glow: 'rgba(30, 91, 136, 0.48)',
    },
    source: 'upnp',
    qualityBadge: '24-BIT FLAC · UPNP',
    sampleRate: '96 kHz',
    bitDepth: '24-bit',
    format: 'FLAC',
    selectedQualityId: 'best',
    availableQualities: [
      {
        id: 'best',
        label: 'Direct Master (Best)',
        badge: '24-BIT FLAC · UPNP',
        sampleRate: '96 kHz',
        bitDepth: '24-bit',
        format: 'FLAC',
        bitrateKbps: 4608,
      },
      {
        id: 'high',
        label: 'CD Lossless',
        badge: '16-BIT FLAC · UPNP',
        sampleRate: '44.1 kHz',
        bitDepth: '16-bit',
        format: 'FLAC',
        bitrateKbps: 1411,
      },
      {
        id: 'standard',
        label: 'Transcoded Stream',
        badge: '320KBPS MP3 · UPNP',
        sampleRate: '44.1 kHz',
        bitDepth: '320 kbps',
        format: 'MP3',
        bitrateKbps: 320,
      },
    ],
    upnpServerName: 'Home NAS',
    synthProfile: {
      rootHz: 73.42,
      chordRatios: [1, 1.5, 2.25, 2.378],
      arpRatios: [2, 3, 3.56, 4.5, 6],
      tempoBpm: 72,
      waveform: 'sine',
      filterBaseHz: 680,
      subDepth: 0.42,
    },
    lrcLyrics: `[00:00.00]Midnight settles on the obsidian sea
[00:08.50]A quiet monolith wakes beneath the tide
[00:17.20]Bioluminescent ripples trace the horizon line
[00:26.00]Every frequency drifts where the deep currents hide
[00:35.40]Hold the stillness inside the glass
[00:44.10]Watch the silver waves dissolve and pass
[00:53.00]No signal lost across the open dark
[01:02.40]Only resonance, pure and stark
[01:12.00]Sub-bass breathing through the coastal mist
[01:21.50]Columns of indigo where starlight kissed
[01:31.20]We tune the room to forty-thousand stars
[01:41.00]Uncompressed echoes from distant shores
[01:51.00]Hold the stillness inside the glass
[02:00.50]Watch the silver waves dissolve and pass
[02:10.00]Drifting weightless in the cobalt glow
[02:20.00]Let the low tide carry all we know
[02:32.00]Fade into the quiet deep
[02:45.00]Where the monoliths keep their sleep`,
  },
  {
    id: 'demo-solar-drift',
    title: 'Solar Drift',
    artist: 'Sora & The Pale',
    album: 'Corona Sessions',
    duration: 174,
    coverUrl: solarDriftCover,
    palette: {
      primary: '#c25e1e',
      secondary: '#4a1f0d',
      tertiary: '#f59e0b',
      glow: 'rgba(194, 94, 30, 0.46)',
    },
    source: 'apple-music',
    qualityBadge: '24-BIT ALAC · APPLE MUSIC',
    sampleRate: '192 kHz',
    bitDepth: '24-bit',
    format: 'ALAC',
    selectedQualityId: 'best',
    availableQualities: PROVIDER_QUALITY_OPTIONS['apple-music'],
    synthProfile: {
      rootHz: 87.31,
      chordRatios: [1, 1.5, 1.875, 2.5],
      arpRatios: [2, 2.5, 3, 3.75, 5],
      tempoBpm: 84,
      waveform: 'triangle',
      filterBaseHz: 920,
      subDepth: 0.36,
    },
    lrcLyrics: `[00:00.00]Copper horizon burning slow and low
[00:07.80]An eclipse ring suspended over volcanic stone
[00:16.40]Warm analog tape hums in the afterglow
[00:25.10]Every shadow stretched across the desert alone
[00:34.50]Turn toward the amber ring of fire
[00:43.20]Hear the harmonic strings climb higher
[00:52.00]Solar drift across the evening air
[01:01.40]Golden static woven everywhere
[01:11.00]Dunes of obsidian catch the final spark
[01:20.20]A ring of ember floating in the dark
[01:29.80]Gravity loosens as the light bends round
[01:39.40]Nothing remains except the warmth of sound
[01:49.00]Turn toward the amber ring of fire
[01:58.20]Hear the harmonic strings climb higher
[02:08.50]Slowly settling into copper dust
[02:20.00]Quiet eclipse in the silence we trust
[02:34.00]Fading embers across the open sky`,
  },
  {
    id: 'demo-velvet-echo',
    title: 'Velvet Echo',
    artist: 'Maren Vance',
    album: 'Chiaroscuro',
    duration: 186,
    coverUrl: velvetEchoCover,
    palette: {
      primary: '#9f1239',
      secondary: '#3b0718',
      tertiary: '#e11d48',
      glow: 'rgba(159, 18, 57, 0.48)',
    },
    source: 'local',
    qualityBadge: 'STUDIO MASTER WAV · LOCAL',
    sampleRate: '96 kHz',
    bitDepth: '24-bit',
    format: 'WAV',
    selectedQualityId: 'best',
    synthProfile: {
      rootHz: 110.0,
      chordRatios: [1, 1.189, 1.498, 1.782],
      arpRatios: [1.5, 2, 2.378, 3, 3.564],
      tempoBpm: 76,
      waveform: 'sawtooth',
      filterBaseHz: 540,
      subDepth: 0.45,
    },
    lrcLyrics: `[00:00.00]A single beam cuts through the theater black
[00:09.00]Crimson folds hold every whispered note
[00:18.20]Analog grain along the master track
[00:27.50]Velvet echoes lingering in the throat
[00:36.80]Step into the chiaroscuro light
[00:46.00]Where shadows soften every edge of night
[00:55.40]No rush, no noise beyond the heavy curtain
[01:05.00]Only the pulse that makes the room feel certain
[01:14.80]Deep burgundy chords sustain and bloom
[01:24.20]Filling the rafters of the quiet room
[01:34.00]Let the needle trace the midnight groove
[01:43.50]Slow enough to feel the silence move
[01:53.00]Step into the chiaroscuro light
[02:02.50]Where shadows soften every edge of night
[02:13.00]Velvet echo fading into red
[02:26.00]Every spoken word already said
[02:42.00]Curtain falls in pure dark stillness`,
  },
  {
    id: 'demo-emerald-static',
    title: 'Emerald Static',
    artist: 'Nordic Prism',
    album: 'Basalt Refraction',
    duration: 168,
    coverUrl: emeraldStaticCover,
    palette: {
      primary: '#0f766e',
      secondary: '#052e2b',
      tertiary: '#34d399',
      glow: 'rgba(15, 118, 110, 0.48)',
    },
    source: 'spotify',
    qualityBadge: '256KBPS AAC · SPOTIFY WEB SDK',
    sampleRate: '44.1 kHz',
    bitDepth: '256 kbps',
    format: 'AAC',
    selectedQualityId: 'high',
    availableQualities: PROVIDER_QUALITY_OPTIONS.spotify,
    synthProfile: {
      rootHz: 69.3,
      chordRatios: [1, 1.498, 2.245, 2.996],
      arpRatios: [2, 2.996, 3.56, 4.49, 5.99],
      tempoBpm: 92,
      waveform: 'sine',
      filterBaseHz: 1100,
      subDepth: 0.34,
    },
    lrcLyrics: `[00:00.00]Aurora ribbons bend through smoked glass
[00:08.00]Emerald light fractured on volcanic slate
[00:16.50]Northern frequencies softly amass
[00:25.00]Crystalline tones at the winter gate
[00:34.00]Breathe in the frost and the static rain
[00:42.80]Refracted colors dancing through the pane
[00:51.50]Glass and basalt holding steady time
[01:00.40]Every overtone in cold sublime
[01:09.60]Green horizons flicker on the stone
[01:18.50]A prism turning softly on its own
[01:27.40]Shifting partials float above the floor
[01:36.80]Opening a luminous northern door
[01:46.20]Breathe in the frost and the static rain
[01:55.00]Refracted colors dancing through the pane
[02:06.00]Quiet aurora settling in the dark
[02:19.00]Leaving only one clear emerald spark`,
  },
];

export const EXTRA_CATALOG_TRACKS: Track[] = [
  {
    id: 'cat-quartz-nocturne',
    title: 'Quartz Nocturne',
    artist: 'Elara Lin',
    album: 'Refraction Studies',
    duration: 198,
    coverUrl: quartzNocturneCover,
    palette: {
      primary: '#7e22ce',
      secondary: '#2e1065',
      tertiary: '#fbbf24',
      glow: 'rgba(126, 34, 206, 0.45)',
    },
    source: 'deezer',
    qualityBadge: '16-BIT FLAC · DEEZER HIFI',
    sampleRate: '44.1 kHz',
    bitDepth: '16-bit',
    format: 'FLAC',
    selectedQualityId: 'best',
    availableQualities: PROVIDER_QUALITY_OPTIONS.deezer,
    synthProfile: {
      rootHz: 82.41,
      chordRatios: [1, 1.5, 1.875, 2.25],
      arpRatios: [2, 3, 3.75, 4.5, 6],
      tempoBpm: 78,
      waveform: 'triangle',
      filterBaseHz: 840,
      subDepth: 0.38,
    },
    lrcLyrics: `[00:00.00]Violet light inside the smoky stone
[00:10.00]Champagne gold refracting through the core
[00:21.00]Every facet sings a quiet tone
[00:32.00]Rippling gently across the midnight floor
[00:44.00]Hold the crystal up against the dark
[00:56.00]Wait for the inner harmonics to spark
[01:10.00]Resonance suspended in pure glass
[01:24.00]Letting every heavy moment pass`,
  },
  {
    id: 'cat-cobalt-horizon',
    title: 'Cobalt Horizon',
    artist: 'Atelier Nord',
    album: 'Concrete & Twilight',
    duration: 210,
    coverUrl: cobaltHorizonCover,
    palette: {
      primary: '#1d4ed8',
      secondary: '#0f172a',
      tertiary: '#f59e0b',
      glow: 'rgba(29, 78, 216, 0.45)',
    },
    source: 'amazon-music',
    qualityBadge: '24-BIT ULTRA HD · AMAZON',
    sampleRate: '96 kHz',
    bitDepth: '24-bit',
    format: 'FLAC',
    selectedQualityId: 'best',
    availableQualities: PROVIDER_QUALITY_OPTIONS['amazon-music'],
    synthProfile: {
      rootHz: 65.41,
      chordRatios: [1, 1.5, 2.25, 2.5],
      arpRatios: [2, 2.5, 3, 4.5, 5],
      tempoBpm: 80,
      waveform: 'sine',
      filterBaseHz: 740,
      subDepth: 0.42,
    },
    lrcLyrics: `[00:00.00]Brutalist concrete framed against the blue
[00:11.00]Sodium amber tracing every arch
[00:22.00]Twilight settles softly over you
[00:33.00]Silent footsteps on the evening march
[00:46.00]Stand beneath the sapphire open gate
[00:58.00]Listen while the distant echoes wait
[01:12.00]Concrete stillness, warm horizon glow
[01:28.00]Everything unfolds calm and slow`,
  },
];

export const INITIAL_UPNP_SERVERS: UPnPServer[] = [
  {
    id: 'upnp-home-nas',
    name: 'Home NAS',
    model: 'Synology DS923+ Media Server',
    manufacturer: 'Synology Inc.',
    ipAddress: '192.168.1.42:50001',
    status: 'online',
    containers: [
      {
        id: 'nas-hi-res',
        title: 'Hi-Res Lossless Masters (24-Bit)',
        itemCount: 3,
        tracks: [
          DEMO_TRACKS[0],
          {
            ...EXTRA_CATALOG_TRACKS[0],
            id: 'upnp-nas-quartz',
            source: 'upnp',
            qualityBadge: '24-BIT FLAC · UPNP',
            sampleRate: '96 kHz',
            bitDepth: '24-bit',
            upnpServerName: 'Home NAS',
            availableQualities: DEMO_TRACKS[0].availableQualities,
            selectedQualityId: 'best',
          },
          {
            ...EXTRA_CATALOG_TRACKS[1],
            id: 'upnp-nas-cobalt',
            source: 'upnp',
            qualityBadge: '24-BIT FLAC · UPNP',
            sampleRate: '192 kHz',
            bitDepth: '24-bit',
            upnpServerName: 'Home NAS',
            availableQualities: DEMO_TRACKS[0].availableQualities,
            selectedQualityId: 'best',
          },
        ],
      },
      {
        id: 'nas-ambient',
        title: 'Late Night Ambient Archive',
        itemCount: 2,
        tracks: [
          {
            ...DEMO_TRACKS[1],
            id: 'upnp-nas-solar',
            source: 'upnp',
            qualityBadge: '24-BIT FLAC · UPNP',
            upnpServerName: 'Home NAS',
            availableQualities: DEMO_TRACKS[0].availableQualities,
            selectedQualityId: 'best',
          },
          {
            ...DEMO_TRACKS[3],
            id: 'upnp-nas-emerald',
            source: 'upnp',
            qualityBadge: '16-BIT FLAC · UPNP',
            upnpServerName: 'Home NAS',
            availableQualities: DEMO_TRACKS[0].availableQualities,
            selectedQualityId: 'best',
          },
        ],
      },
    ],
  },
  {
    id: 'upnp-living-room',
    name: 'Living Room Media Server',
    model: 'MinimServer 2.2 DLNA',
    manufacturer: 'MinimWorld',
    ipAddress: '192.168.1.88:9790',
    status: 'online',
    containers: [
      {
        id: 'lr-vinyl',
        title: 'Vinyl Needle Drops (DSD / WAV)',
        itemCount: 2,
        tracks: [
          {
            ...DEMO_TRACKS[2],
            id: 'upnp-lr-velvet',
            source: 'upnp',
            qualityBadge: '24-BIT WAV · UPNP',
            upnpServerName: 'Living Room Media Server',
            availableQualities: DEMO_TRACKS[0].availableQualities,
            selectedQualityId: 'best',
          },
          {
            ...EXTRA_CATALOG_TRACKS[0],
            id: 'upnp-lr-quartz',
            source: 'upnp',
            qualityBadge: '24-BIT WAV · UPNP',
            upnpServerName: 'Living Room Media Server',
            availableQualities: DEMO_TRACKS[0].availableQualities,
            selectedQualityId: 'best',
          },
        ],
      },
    ],
  },
];

export const INITIAL_STREAMING_PROVIDERS: StreamingProviderState[] = [
  {
    id: 'spotify',
    name: 'Spotify',
    sdkLabel: 'Web Playback SDK & Connect',
    qualitySpec: '24-bit/44.1 kHz FLAC (Connect) · 256 kbps AAC (Web SDK)',
    accentColor: '#1DB954',
    status: 'demo',
    accountLabel: 'Demo Connect Active',
    selectedQuality: 'best',
    availableQualities: PROVIDER_QUALITY_OPTIONS.spotify,
  },
  {
    id: 'apple-music',
    name: 'Apple Music',
    sdkLabel: 'MusicKit JS v3',
    qualitySpec: '24-bit / 192 kHz ALAC · Best Available',
    accentColor: '#FA243C',
    status: 'demo',
    accountLabel: 'MusicKit Demo Ready',
    selectedQuality: 'best',
    availableQualities: PROVIDER_QUALITY_OPTIONS['apple-music'],
  },
  {
    id: 'deezer',
    name: 'Deezer',
    sdkLabel: 'Deezer Web SDK',
    qualitySpec: '16-bit / 44.1 kHz FLAC HiFi · Best Available',
    accentColor: '#A238FF',
    status: 'demo',
    accountLabel: 'HiFi Preview Mode',
    selectedQuality: 'best',
    availableQualities: PROVIDER_QUALITY_OPTIONS.deezer,
  },
  {
    id: 'amazon-music',
    name: 'Amazon Music',
    sdkLabel: 'Amazon Music HD API',
    qualitySpec: '24-bit / 96 kHz Ultra HD · Best Available',
    accentColor: '#00A8E1',
    status: 'demo',
    accountLabel: 'Ultra HD Preview Mode',
    selectedQuality: 'best',
    availableQualities: PROVIDER_QUALITY_OPTIONS['amazon-music'],
  },
];

export const OUTPUT_DEVICES: OutputDevice[] = [
  {
    id: 'browser-webaudio',
    name: 'This Computer (System Default Output)',
    protocol: 'Web Audio',
    detail: '32-bit Float Internal DSP Engine · Direct CoreAudio / WASAPI',
    category: 'this-computer',
    sinkId: '',
    manufacturer: 'System Audio',
    model: 'OS Default Audio Interface',
    maxResolution: '32-bit / 192 kHz',
    signalPathQuality: 'enhanced',
    signalPathSummary: 'Source → 64-bit Float DSP → OS Audio Mixer',
    isSystemHardware: true,
    exclusiveMode: false,
  },
  {
    id: 'studio-monitors',
    name: 'Reference USB-C Hi-Res DAC',
    protocol: 'USB DAC / CoreAudio',
    detail: '32-bit / 384 kHz · DSD256 · Bit-Perfect Exclusive Mode',
    category: 'usb-dac',
    manufacturer: 'XMOS / ESS Sabre',
    model: 'ES9038PRO USB 2.0 Audio Class',
    maxResolution: '32-bit / 384 kHz',
    signalPathQuality: 'lossless',
    signalPathSummary: 'Source → Exclusive USB Audio 2.0 → Hardware DAC',
    isSystemHardware: true,
    exclusiveMode: true,
  },
  {
    id: 'roon-ready-streamer',
    name: 'Master Reference Network Streamer',
    protocol: 'Roon Ready (RAAT)',
    detail: '24-bit / 192 kHz RAAT Bit-Perfect Network Transport',
    category: 'roon-raat',
    ipAddress: '192.168.1.40',
    port: 9100,
    manufacturer: 'Roon Tested / RAAT',
    model: 'RAAT Network Bridge',
    maxResolution: '24-bit / 192 kHz',
    signalPathQuality: 'lossless',
    signalPathSummary: 'Source → RAAT Lossless TCP Transport → Endpoint DAC',
    isNetworkDiscovered: true,
    exclusiveMode: true,
  },
  {
    id: 'living-room-tv',
    name: 'Living Room Apple TV 4K',
    protocol: 'AirPlay 2',
    detail: '24-bit / 48 kHz ALAC Multi-Room Wireless',
    category: 'airplay',
    ipAddress: '192.168.1.54',
    port: 7000,
    manufacturer: 'Apple Inc.',
    model: 'AppleTV14,1 (AirPlay 2)',
    maxResolution: '24-bit / 48 kHz ALAC',
    signalPathQuality: 'high-quality',
    signalPathSummary: 'Source → PCM to 48 kHz ALAC → AirPlay 2 Receiver',
    isNetworkDiscovered: true,
  },
  {
    id: 'airplay-homepod-pair',
    name: 'Studio HomePod Stereo Pair',
    protocol: 'AirPlay 2',
    detail: '24-bit / 48 kHz Lossless ALAC · Buffered Stereo Sync',
    category: 'airplay',
    ipAddress: '192.168.1.58',
    port: 7000,
    manufacturer: 'Apple Inc.',
    model: 'AudioAccessory6,1',
    maxResolution: '24-bit / 48 kHz ALAC',
    signalPathQuality: 'high-quality',
    signalPathSummary: 'Source → AirPlay 2 Realtime Stereo Clock → HomePod Pair',
    isNetworkDiscovered: true,
  },
  {
    id: 'sonos-arc',
    name: 'Studio Arc Ultra & Sub',
    protocol: 'Chromecast Built-in',
    detail: '24-bit / 96 kHz Hi-Res Lossless Cast Receiver',
    category: 'chromecast',
    ipAddress: '192.168.1.72',
    port: 8009,
    manufacturer: 'Google Cast / Sonos',
    model: 'Cast Hi-Res Audio Endpoint',
    maxResolution: '24-bit / 96 kHz FLAC',
    signalPathQuality: 'lossless',
    signalPathSummary: 'Source → TLS Cast Audio Channel → 96 kHz Renderer',
    isNetworkDiscovered: true,
  },
  {
    id: 'chromecast-living-room-amp',
    name: 'Lounge Integrated Streaming Amp',
    protocol: 'Chromecast Built-in',
    detail: '24-bit / 192 kHz Google Cast & UPnP AV Transport',
    category: 'chromecast',
    ipAddress: '192.168.1.85',
    port: 8009,
    manufacturer: 'Cambridge / NAD Cast',
    model: 'Chromecast Built-in Hi-Fi',
    maxResolution: '24-bit / 192 kHz',
    signalPathQuality: 'lossless',
    signalPathSummary: 'Source → Cast Direct Stream → Internal Burr-Brown DAC',
    isNetworkDiscovered: true,
  },
  {
    id: 'upnp-dlna-renderer',
    name: 'Audiophile UPnP / DLNA Network Renderer',
    protocol: 'UPnP / DLNA Renderer',
    detail: '24-bit / 192 kHz OpenHome & AVTransport MediaRenderer',
    category: 'upnp-dlna',
    ipAddress: '192.168.1.92',
    port: 49152,
    manufacturer: 'OpenHome / DLNA',
    model: 'UPnP AV MediaRenderer 1.0',
    maxResolution: '24-bit / 192 kHz WAV/FLAC',
    signalPathQuality: 'lossless',
    signalPathSummary: 'Source → UPnP AVTransport HTTP Pull → Network DAC',
    isNetworkDiscovered: true,
  },
];

export const ALL_CATALOG_TRACKS: Track[] = [...DEMO_TRACKS, ...EXTRA_CATALOG_TRACKS];
