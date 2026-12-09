import type { StreamingBrandId } from '../components/StreamingBrandLogo';

export type OtherStreamingServiceId =
  | 'tidal'
  | 'apple-music'
  | 'qobuz'
  | 'deezer'
  | 'amazon-music';

export type StreamingBridgeMethodId =
  | 'web-sdk'
  | 'upnp-bridge'
  | 'audio-bridge'
  | 'system-cast';

export interface StreamingBridgeOption {
  id: StreamingBridgeMethodId;
  label: string;
  summary: string;
  fidelityNote: string;
  availableToday: boolean;
  steps: string[];
  actionKind: 'upnp' | 'install' | 'settings' | 'developer-portal';
  actionLabel: string;
}

export interface OtherStreamingServiceSpec {
  id: OtherStreamingServiceId;
  brand: StreamingBrandId;
  name: string;
  accentColor: string;
  maxQuality: string;
  apiAccessLabel: string;
  apiSummary: string;
  recommendedMethod: StreamingBridgeMethodId;
  webPlayerUrl: string;
  developerPortalUrl?: string;
  developerPortalLabel?: string;
  envVars?: string[];
  redirectPath?: string;
  methods: StreamingBridgeOption[];
}

export interface SavedServiceSetup {
  serviceId: OtherStreamingServiceId;
  method: StreamingBridgeMethodId;
  updatedAt: string;
}

const STORAGE_KEY = 'verlune_other_streaming_setups_v1';

export const OTHER_STREAMING_SERVICES: OtherStreamingServiceSpec[] = [
  {
    id: 'tidal',
    brand: 'tidal',
    name: 'TIDAL',
    accentColor: '#F3F4F6',
    maxQuality: '24-bit / 192 kHz HiRes FLAC',
    apiAccessLabel: 'Public Web SDK & OAuth PKCE',
    apiSummary:
      'TIDAL offers an open developer platform with an official Web Player SDK and standard OAuth 2.0 PKCE. You can prepare OAuth credentials for direct integration or bridge HiRes FLAC immediately via UPnP or the Browser Audio Bridge.',
    recommendedMethod: 'web-sdk',
    webPlayerUrl: 'https://listen.tidal.com',
    developerPortalUrl: 'https://developer.tidal.com',
    developerPortalLabel: 'TIDAL Developer Portal',
    envVars: ['TIDAL_CLIENT_ID'],
    redirectPath: '/api/tidal/callback',
    methods: [
      {
        id: 'web-sdk',
        label: 'Official TIDAL Web SDK (OAuth PKCE)',
        summary: 'Native browser playback using TIDAL Developer Platform credentials and PKCE.',
        fidelityNote: 'Up to HiRes FLAC via official Web Player SDK',
        availableToday: false,
        steps: [
          'Create an application in the TIDAL Developer Portal with Web Playback & library read scopes.',
          'Add the Verlune callback URI below to your TIDAL app’s allowed Redirect URIs.',
          'Set TIDAL_CLIENT_ID in your deployment environment variables (server-side, never in client code).',
        ],
        actionKind: 'developer-portal',
        actionLabel: 'Open TIDAL Developer Portal',
      },
      {
        id: 'upnp-bridge',
        label: 'UPnP / DLNA Hi-Res Network Bridge',
        summary: 'Bit-perfect lossless streaming through Lyrion (LMS), BubbleUPnP, or mConnect.',
        fidelityNote: 'Bit-perfect up to 24-bit / 192 kHz FLAC',
        availableToday: true,
        steps: [
          'Enable the TIDAL plugin in your local UPnP media server (Lyrion/LMS, BubbleUPnP Server, or Audirvana).',
          'Open Verlune’s UPnP Network tab and connect your Live Node Bridge to discover the server.',
          'Browse and stream lossless FLAC tracks directly through Verlune’s Web Audio DSP & visualizers.',
        ],
        actionKind: 'upnp',
        actionLabel: 'Open UPnP Network Setup',
      },
      {
        id: 'audio-bridge',
        label: 'Verlune Live Audio Bridge (Tab Capture)',
        summary: 'Stream from listen.tidal.com while feeding live PCM into Verlune’s VU meters & visualizers.',
        fidelityNote: 'Real-time uncompressed PCM capture from browser tab',
        availableToday: true,
        steps: [
          'Install the Verlune Audio Bridge Chrome companion extension from the Desktop App & Bridge tab.',
          'Open TIDAL Web Player in a Chrome tab and start playing any HiRes or FLAC track.',
          'Press Alt+Shift+V on the TIDAL tab to mirror live stereo audio into Verlune.',
        ],
        actionKind: 'install',
        actionLabel: 'Open Audio Bridge Setup',
      },
    ],
  },
  {
    id: 'apple-music',
    brand: 'apple-music',
    name: 'Apple Music',
    accentColor: '#FA243C',
    maxQuality: '24-bit / 192 kHz ALAC Lossless',
    apiAccessLabel: 'MusicKit JS v3 (Apple Developer)',
    apiSummary:
      'Apple Music supports official browser playback via MusicKit JS v3, which requires a server-signed ES256 Developer Token from an active Apple Developer membership ($99/yr). For immediate lossless listening, route via AirPlay 2 or the Browser Audio Bridge.',
    recommendedMethod: 'web-sdk',
    webPlayerUrl: 'https://music.apple.com',
    developerPortalUrl: 'https://developer.apple.com/musickit/',
    developerPortalLabel: 'Apple MusicKit Docs',
    envVars: ['APPLE_MUSIC_TEAM_ID', 'APPLE_MUSIC_KEY_ID', 'APPLE_MUSIC_PRIVATE_KEY'],
    methods: [
      {
        id: 'web-sdk',
        label: 'Apple MusicKit JS v3 (Server JWT)',
        summary: 'Browser OAuth & subscriber playback powered by a server-minted ES256 Developer Token.',
        fidelityNote: '256 kbps AAC in browser · Full ALAC via native Apple apps',
        availableToday: false,
        steps: [
          'Generate a MusicKit private key (.p8) in Apple Developer Certificates, Identifiers & Profiles.',
          'Configure APPLE_MUSIC_TEAM_ID, APPLE_MUSIC_KEY_ID, and APPLE_MUSIC_PRIVATE_KEY on your server.',
          'Mint short-lived ES256 developer tokens on a server endpoint so private keys never touch the browser.',
        ],
        actionKind: 'developer-portal',
        actionLabel: 'Open Apple MusicKit Docs',
      },
      {
        id: 'audio-bridge',
        label: 'Verlune Live Audio Bridge (Tab Capture)',
        summary: 'Capture music.apple.com directly into Verlune’s visualizers and metering.',
        fidelityNote: 'Zero developer membership required · Works immediately',
        availableToday: true,
        steps: [
          'Install the Verlune Audio Bridge extension from the Desktop App & Bridge view.',
          'Sign in to Apple Music Web Player in Chrome and start playback.',
          'Press Alt+Shift+V to link real-time audio analysis to Verlune’s Now Playing stage.',
        ],
        actionKind: 'install',
        actionLabel: 'Open Audio Bridge Setup',
      },
      {
        id: 'system-cast',
        label: 'AirPlay 2 & Hardware DAC Output',
        summary: 'Route system audio or AirPlay 2 endpoints alongside Verlune’s output configuration.',
        fidelityNote: 'Lossless ALAC on macOS / iOS native Apple Music',
        availableToday: true,
        steps: [
          'Open Verlune Settings → Audio Zones & Hardware DAC Routing.',
          'Verify your USB DAC, AirPlay 2 receiver, or Chromecast zone is active.',
          'Use native Apple Music for 24-bit ALAC hardware output on macOS/iOS.',
        ],
        actionKind: 'settings',
        actionLabel: 'Open Audio Output Settings',
      },
    ],
  },
  {
    id: 'qobuz',
    brand: 'qobuz',
    name: 'Qobuz',
    accentColor: '#60A5FA',
    maxQuality: '24-bit / 192 kHz Hi-Res FLAC',
    apiAccessLabel: 'Partner-Only API · UPnP Recommended',
    apiSummary:
      'Qobuz restricts its REST & CMAF streaming API strictly to commercial hi-fi hardware partners (no public self-service keys). The cleanest audiophile path today is bridging Qobuz over UPnP/DLNA or capturing Qobuz Web Player with the Audio Bridge.',
    recommendedMethod: 'upnp-bridge',
    webPlayerUrl: 'https://play.qobuz.com',
    methods: [
      {
        id: 'upnp-bridge',
        label: 'UPnP / DLNA Hi-Res Network Bridge',
        summary: 'Recommended audiophile path using BubbleUPnP, mConnect, Audirvana, or Lyrion (LMS).',
        fidelityNote: 'True bit-perfect 24-bit / 192 kHz FLAC',
        availableToday: true,
        steps: [
          'Link your Qobuz account inside a local UPnP bridge (BubbleUPnP Server, Lyrion/LMS Qobuz plugin, or mConnect).',
          'Open Verlune’s UPnP Network tab and connect to your local network bridge.',
          'Stream uncompressed Qobuz Hi-Res FLAC albums with full Verlune DSP and live metering.',
        ],
        actionKind: 'upnp',
        actionLabel: 'Open UPnP Network Setup',
      },
      {
        id: 'audio-bridge',
        label: 'Verlune Live Audio Bridge (Tab Capture)',
        summary: 'Mirror play.qobuz.com tab audio straight into Verlune’s Now Playing visualizers.',
        fidelityNote: 'Lossless browser PCM capture · No extra server required',
        availableToday: true,
        steps: [
          'Install the Verlune Audio Bridge Chrome companion extension.',
          'Launch Qobuz Web Player and select Hi-Res / CD quality in Qobuz settings.',
          'Press Alt+Shift+V to capture live stereo PCM into Verlune.',
        ],
        actionKind: 'install',
        actionLabel: 'Open Audio Bridge Setup',
      },
    ],
  },
  {
    id: 'deezer',
    brand: 'deezer',
    name: 'Deezer',
    accentColor: '#A238FF',
    maxQuality: '16-bit / 44.1 kHz HiFi FLAC',
    apiAccessLabel: 'Legacy Web SDK Retired · Bridge Ready',
    apiSummary:
      'Deezer retired its legacy JavaScript Web Playback SDK and routinely pauses new public developer app creation. For full HiFi FLAC playback with Verlune, use the Browser Audio Bridge or a local UPnP/DLNA bridge.',
    recommendedMethod: 'audio-bridge',
    webPlayerUrl: 'https://www.deezer.com',
    methods: [
      {
        id: 'audio-bridge',
        label: 'Verlune Live Audio Bridge (Tab Capture)',
        summary: 'Stream HiFi FLAC in deezer.com while driving Verlune’s VU meters & spectrum.',
        fidelityNote: 'Full HiFi quality in browser · Instant setup',
        availableToday: true,
        steps: [
          'Install the Verlune Audio Bridge Chrome extension from the Desktop App & Bridge tab.',
          'Open Deezer Web Player and enable High Fidelity audio in Deezer’s Audio Settings.',
          'Press Alt+Shift+V to stream live tab PCM into Verlune.',
        ],
        actionKind: 'install',
        actionLabel: 'Open Audio Bridge Setup',
      },
      {
        id: 'upnp-bridge',
        label: 'UPnP / DLNA Network Bridge',
        summary: 'Expose your Deezer HiFi library on LAN via Lyrion (LMS) or compatible UPnP servers.',
        fidelityNote: 'Lossless 16-bit / 44.1 kHz FLAC over LAN',
        availableToday: true,
        steps: [
          'Enable the Deezer plugin on your Lyrion/LMS or UPnP media server.',
          'Connect Verlune’s UPnP Network tab to your LAN bridge.',
          'Browse and play Deezer playlists directly in Verlune.',
        ],
        actionKind: 'upnp',
        actionLabel: 'Open UPnP Network Setup',
      },
    ],
  },
  {
    id: 'amazon-music',
    brand: 'amazon-music',
    name: 'Amazon Music',
    accentColor: '#00A8E1',
    maxQuality: '24-bit / 192 kHz Ultra HD',
    apiAccessLabel: 'Closed Beta API · Bridge Ready',
    apiSummary:
      'Amazon Music’s Web API remains in a restricted closed beta with no open public playback SDK. Connect Amazon Music today using Verlune’s Live Audio Bridge for browser playback or route via Cast and hardware audio zones.',
    recommendedMethod: 'audio-bridge',
    webPlayerUrl: 'https://music.amazon.com',
    methods: [
      {
        id: 'audio-bridge',
        label: 'Verlune Live Audio Bridge (Tab Capture)',
        summary: 'Capture music.amazon.com tab audio live into Verlune’s visualizers and VU meters.',
        fidelityNote: 'Works immediately with any Amazon Music account',
        availableToday: true,
        steps: [
          'Install the Verlune Audio Bridge Chrome companion extension.',
          'Open Amazon Music Web Player in Chrome and start playing a track or station.',
          'Press Alt+Shift+V on the Amazon Music tab to feed live audio into Verlune.',
        ],
        actionKind: 'install',
        actionLabel: 'Open Audio Bridge Setup',
      },
      {
        id: 'system-cast',
        label: 'Chromecast & Hardware DAC Output',
        summary: 'Pair Amazon Music’s native Ultra HD app with your configured DAC or Cast speaker.',
        fidelityNote: 'Full 24-bit / 192 kHz Ultra HD via native desktop/mobile app',
        availableToday: true,
        steps: [
          'Open Verlune Settings → Audio Zones & Hardware DAC Routing to verify your receiver.',
          'Select your USB DAC or Chromecast receiver inside the Amazon Music app.',
          'Use exclusive DAC output for bit-perfect Ultra HD playback.',
        ],
        actionKind: 'settings',
        actionLabel: 'Open Audio Output Settings',
      },
    ],
  },
];

export function loadSavedServiceSetups(): Partial<Record<OtherStreamingServiceId, SavedServiceSetup>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SavedServiceSetup>;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Partial<Record<OtherStreamingServiceId, SavedServiceSetup>>;
  } catch {
    return {};
  }
}

export function saveServiceSetup(
  serviceId: OtherStreamingServiceId,
  method: StreamingBridgeMethodId
): Partial<Record<OtherStreamingServiceId, SavedServiceSetup>> {
  const current = loadSavedServiceSetups();
  const next: Partial<Record<OtherStreamingServiceId, SavedServiceSetup>> = {
    ...current,
    [serviceId]: {
      serviceId,
      method,
      updatedAt: new Date().toISOString(),
    },
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearServiceSetup(
  serviceId: OtherStreamingServiceId
): Partial<Record<OtherStreamingServiceId, SavedServiceSetup>> {
  const current = loadSavedServiceSetups();
  const next = { ...current };
  delete next[serviceId];
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}
