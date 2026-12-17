export type AudioSourceType =
  | 'local'
  | 'upnp'
  | 'radio'
  | 'podcast'
  | 'audiobook'
  | 'spotify'
  | 'mixcloud'
  | 'soundcloud'
  | 'youtube-music'
  | 'apple-music'
  | 'deezer'
  | 'amazon-music';

export type NavTab =
  | 'listen-now'
  | 'live-radio'
  | 'podcasts'
  | 'upnp'
  | 'streaming'
  | 'library'
  | 'install'
  | 'settings';

export interface ColorPalette {
  primary: string;
  secondary: string;
  tertiary: string;
  glow: string;
}

export interface LyricLine {
  time: number; // seconds
  text: string;
}

export interface SynthProfile {
  rootHz: number;
  chordRatios: number[];
  arpRatios: number[];
  tempoBpm: number;
  waveform: OscillatorType;
  filterBaseHz: number;
  subDepth: number;
}

export interface RadioStation {
  stationuuid: string;
  name: string;
  url: string;
  urlResolved: string;
  homepage: string;
  favicon: string;
  countrycode: string;
  country: string;
  tags: string[];
  codec: string;
  bitrate: number;
  votes: number;
  bbcServiceId?: string;
  isHighlightedUK?: boolean;
}

export type StreamingQualityTier = 'best' | 'high' | 'standard';

export interface QualityOption {
  id: StreamingQualityTier;
  label: string;
  badge: string;
  sampleRate: string;
  bitDepth: string;
  format: string;
  bitrateKbps: number;
  streamUrl?: string;
}

export interface TrackLoudnessPoint {
  /** Timestamp in seconds from track start */
  t: number;
  /** Integrated/segment RMS loudness in dBFS (typically -45..0) */
  db: number;
  /** Local transient peak loudness in dBFS (typically -45..0) */
  peakDb: number;
}

export interface TrackSpectralProfile {
  /** Relative energy distribution [subBass, bass, lowMid, vocalMid, highAir], normalized around 1.0 avg */
  bands: [number, number, number, number, number];
  /** Estimated L/R stereo width 0..1 */
  stereoWidth: number;
  /** Measured crest factor in dB */
  crestDb?: number;
}

export interface TrackAudioProfile {
  tempo: number;
  energy: number;
  danceability: number;
  acousticness: number;
  instrumentalness: number;
  speechiness: number;
  valence: number;
  loudnessDb: number;
  dynamicRangeDb?: number;
  genre?: string;
  previewUrl?: string;
  spectralProfile?: TrackSpectralProfile;
  trackKey?: string;
  /** Optional time-aligned loudness curve from Spotify Audio Analysis */
  timeline?: TrackLoudnessPoint[];
  source:
    | 'spotify-analysis'
    | 'preview-analyzed'
    | 'reccobeats'
    | 'deezer'
    | 'itunes'
    | 'heuristic';
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number; // seconds (0 or Infinity for live radio)
  coverUrl: string;
  palette: ColorPalette;
  source: AudioSourceType;
  qualityBadge: string;
  sampleRate: string;
  bitDepth: string;
  format: string;
  bitrateKbps?: number;
  bitrateMode?: 'CBR' | 'VBR' | 'PCM' | 'LOSSLESS';
  isLossless?: boolean;
  qualityTierLabel?: string;
  fileSizeLabel?: string;
  folderName?: string;
  relativePath?: string;
  trackNumber?: number;
  discNumber?: number;
  coverResolution?: string;
  coverSource?: string;
  artworkUpgraded?: boolean;
  availableQualities?: QualityOption[];
  selectedQualityId?: StreamingQualityTier;
  lrcLyrics: string;
  videoUrl?: string;
  hasVideo?: boolean;
  objectUrl?: string;
  streamUrl?: string;
  fallbackStreamUrls?: string[];
  upnpServerName?: string;
  synthProfile?: SynthProfile;
  isLiveRadio?: boolean;
  radioStation?: RadioStation;
  countryCode?: string;
  liveTrackTitle?: string;
  liveTrackArtist?: string;
  liveMetadataKind?: 'track' | 'show' | 'station';
  liveShowName?: string;
  livePresenter?: string;
  liveMetadataSource?: string;
  liveTrackAlbum?: string;
  liveTrackYear?: string;
  liveMetadataUpdatedAt?: string;
  liveRecentTracks?: Array<{
    title: string;
    artist: string;
    detectedAt: string;
  }>;
  spotifyUri?: string;
  spotifyId?: string;
  spotifyAlbumId?: string;
  spotifyArtistId?: string;
  spotifyContextUri?: string;
  spotifyContextTitle?: string;
  spotifyContextType?: 'playlist' | 'album' | 'artist';
  collectionKey?: string;
  collectionType?: PlaybackCollectionType;
  collectionTitle?: string;
  collectionSubtitle?: string;
  collectionCoverUrl?: string;
  collectionTrackCount?: number;
  isExplicit?: boolean;
  audioProfile?: TrackAudioProfile;
  isSpokenWord?: boolean;
  chapters?: TrackChapter[];
  podcastFeedUrl?: string;
  podcastShowTitle?: string;
  episodeDescription?: string;
  publishedAt?: string;
  audiobookProvider?: 'local' | 'librivox' | 'archive' | 'audiobookshelf';
  audiobookshelfItemId?: string;
  mixcloudKey?: string;
  soundcloudUrl?: string;
  youtubeVideoId?: string;
  youtubePlaylistId?: string;
  musicVideoSource?: 'youtube' | 'itunes' | 'local';
  externalUrl?: string;
}

export interface TrackChapter {
  id: string;
  title: string;
  startTime: number;
  endTime?: number;
  durationSeconds?: number;
}

export interface SkippedAudioFileReport {
  fileName: string;
  ext: string;
  reason: string;
}

export interface FolderImportSummary {
  rootFolderName: string;
  importedAt: string;
  totalFilesScanned: number;
  playableTracksImported: number;
  albumsDetected?: number;
  artworkFilesMatched: number;
  highResCoversUpgraded?: number;
  losslessCount: number;
  lossyCount: number;
  averageBitrateKbps: number;
  formatBreakdown: { format: string; count: number; avgBitrateKbps: number }[];
  skippedAudioFiles: SkippedAudioFileReport[];
}

export interface LocalScanProgress {
  isScanning: boolean;
  isPaused: boolean;
  scanned: number;
  total: number;
  currentFolder: string;
}

export interface UPnPContainer {
  id: string;
  title: string;
  itemCount: number;
  tracks: Track[];
}

export interface UPnPServer {
  id: string;
  name: string;
  model: string;
  manufacturer: string;
  ipAddress: string;
  status: 'online' | 'offline';
  containers: UPnPContainer[];
}

export type StreamingProviderId = 'spotify' | 'apple-music' | 'deezer' | 'amazon-music';

export interface StreamingProviderState {
  id: StreamingProviderId;
  name: string;
  sdkLabel: string;
  qualitySpec: string;
  accentColor: string;
  status: 'connected' | 'demo' | 'disconnected';
  accountLabel: string;
  selectedQuality: StreamingQualityTier;
  availableQualities: QualityOption[];
  clientId?: string;
  developerToken?: string;
}

export type OutputDeviceCategory =
  | 'this-computer'
  | 'usb-dac'
  | 'roon-raat'
  | 'airplay'
  | 'chromecast'
  | 'spotify-connect'
  | 'upnp-dlna';

export type OutputProtocolType =
  | 'Web Audio'
  | 'USB DAC / CoreAudio'
  | 'ASIO / WASAPI Exclusive'
  | 'WASAPI Exclusive'
  | 'WASAPI Shared'
  | 'Roon Ready (RAAT)'
  | 'AirPlay 2'
  | 'Chromecast Built-in'
  | 'Spotify Connect'
  | 'UPnP / DLNA Renderer';

export interface OutputDevice {
  id: string;
  name: string;
  protocol: OutputProtocolType;
  detail: string;
  category?: OutputDeviceCategory;
  sinkId?: string;
  wasapiDeviceId?: string;
  wasapiMode?: 'exclusive' | 'shared';
  wasapiSupportedSampleRates?: number[];
  isNativeWasapi?: boolean;
  spotifyDeviceId?: string;
  ipAddress?: string;
  port?: number;
  locationUrl?: string;
  manufacturer?: string;
  model?: string;
  maxResolution?: string;
  signalPathQuality?: 'lossless' | 'enhanced' | 'high-quality';
  signalPathSummary?: string;
  isSystemHardware?: boolean;
  isNetworkDiscovered?: boolean;
  isCustomEndpoint?: boolean;
  exclusiveMode?: boolean;
}

export type ThemePresetId =
  | 'default'
  | 'glassmorphism'
  | 'ambient-dark'
  | 'iridescent-glass'
  | 'silver-hifi'
  | 'studio-waveform';

export type VinylDeckFinish = 'black' | 'silver';

export type VinylDeckModel = 'studio' | 'direct-drive';

export type VisualizerMode =
  | 'analog-vu'
  | 'linear-vu-optical'
  | 'ferrofluid'
  | 'ridge-terrain'
  | 'vfd-spectrum'
  | 'crt-vectorscope'
  | 'cymatic-vortex'
  | 'glass-bubbles'
  | 'spectrum-grid'
  | 'dot-wave'
  | 'melody-spectrum'
  | 'pill-spectrum'
  | 'harmonic-ribbon'
  | 'oscilloscope'
  | 'aurora-mirrors'
  | 'pulse-matrix';

export type VisualizerSurfaceMode = 'strip-compact' | 'strip-standard' | 'strip-cinema' | 'deck-frame';

export type VisualizerColorMode = 'album' | 'hardware';

export type ScreenWakeLockMode = 'always' | 'playing' | 'off';

export interface AudioSettings {
  theme?: ThemePresetId;
  deckModel?: VinylDeckModel;
  deckFinish?: VinylDeckFinish;
  tonearmMovementEnabled?: boolean;
  visualizerMode?: VisualizerMode;
  visualizerSurface?: VisualizerSurfaceMode;
  visualizerColorMode?: VisualizerColorMode;
  keepScreenAwake?: ScreenWakeLockMode;
  crossfadeSeconds: number;
  loudnessNormalization: boolean;
  preferredStreamingQuality: StreamingQualityTier;
  visualizerBars: number;
  visualizerSensitivity: number;
  targetSampleRate: '48 kHz' | '96 kHz' | '192 kHz';
  wasapiMode?: 'exclusive' | 'shared';
  upnpBridgeUrl: string;
  pocketbaseUrl: string;
}

export interface SavedPlaylist {
  id: string;
  name: string;
  tracks: Track[];
  createdAt: string;
}

export interface ListeningHistoryEntry {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  album: string;
  source: AudioSourceType;
  coverUrl: string;
  playedAt: string;
}

export interface PersistedPlaybackState {
  queue: Track[];
  currentIndex: number;
  currentTime: number;
  volume: number;
  muted: boolean;
  wasPlaying: boolean;
  countryCode?: string;
  updatedAt: string;
}

export type PlaybackCollectionType =
  | 'radio'
  | 'playlist'
  | 'album'
  | 'artist'
  | 'folder'
  | 'upnp'
  | 'podcast'
  | 'audiobook';

export interface RecentPlaybackItem {
  track: Track;
  playedAt: string;
  progressSeconds: number;
  collectionKey?: string;
  collectionType?: PlaybackCollectionType;
  collectionTitle?: string;
  collectionSubtitle?: string;
  collectionCoverUrl?: string;
  collectionTrackCount?: number;
  collectionTracks?: Track[];
}

export interface SpotifyUserProfile {
  id: string;
  displayName: string;
  email?: string;
  product: string;
  country?: string;
  avatarUrl?: string;
}

export interface SpotifyDevice {
  id: string;
  is_active: boolean;
  is_private_session: boolean;
  is_restricted: boolean;
  name: string;
  type: string;
  volume_percent: number | null;
}

export interface SpotifySavedAlbum {
  id: string;
  uri: string;
  name: string;
  artist: string;
  artistId?: string;
  albumType?: 'album' | 'single' | 'compilation' | 'appears_on';
  coverUrl: string;
  releaseDate?: string;
  totalTracks: number;
  tracks: Track[];
}

export interface SpotifyPlaylistSummary {
  id: string;
  uri: string;
  name: string;
  description: string;
  ownerName: string;
  ownerId?: string;
  coverUrl: string;
  totalTracks: number;
  isPublic?: boolean;
  collaborative?: boolean;
}

export interface SpotifyArtistSummary {
  id: string;
  uri: string;
  name: string;
  coverUrl: string;
  genres: string[];
  followers?: number;
}

export interface SpotifyShowSummary {
  id: string;
  uri: string;
  name: string;
  publisher: string;
  description: string;
  coverUrl: string;
  totalEpisodes: number;
}

export interface SpotifyEpisodeSummary {
  id: string;
  uri: string;
  name: string;
  description: string;
  showId?: string;
  showName: string;
  coverUrl: string;
  releaseDate?: string;
  durationSec: number;
  isExplicit?: boolean;
  track: Track;
}

export interface SpotifyBrowseCategory {
  id: string;
  name: string;
  iconUrl?: string;
  accentColor: string;
  query: string;
}
