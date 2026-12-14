# Verlune (`lyssnup`) — Product Requirements Document (PRD)

**Repository:** `rolanbacalla-glitch/lyssnup`  
**Branches:** `dev` (local Antigravity development) · `main` (Google AI Studio & production)

---

## 1. Product Overview

Verlune (`lyssnup`) is a hi-fi web music player and multi-source audio hub featuring a tactile vinyl turntable interface, real-time visualisers, live radio streaming with ICY/show metadata enrichment, Spotify Web Playback SDK integration, UPnP/network playback, and companion desktop/browser audio bridges.

---

## 2. Core Architecture & Implemented Features

### Playback & Audio Engine
- **Multi-source Playback Manager** (`src/audio/PlaybackManager.ts`): Unified transport control across local audio, live radio, and Spotify.
- **Local Web Audio** (`src/audio/LocalWebAudioAdapter.ts`): Web Audio API playback with PCM analysis.
- **Live Radio** (`src/audio/RadioAdapter.ts`, `server/radioMetadata.ts`, `src/services/metadataEnrichmentService.ts`): Live stream playback with ICY metadata, BBC RMS integration, station artwork resolution (`src/utils/stationArtwork.ts`), and metadata updates gated on active playback.
- **Spotify Integration** (`src/audio/SpotifyAdapter.ts`, `src/services/spotifyService.ts`, `server/spotifyAuth.ts`, `src/components/SpotifyBrowserPanel.tsx`): OAuth authentication, Web Playback SDK, automatic 404 device recovery, and playback latency compensation.
- **Startup & Metadata Hygiene** (`src/App.tsx`): Ensures no tracks auto-play on initial web player load, and only fetches/updates track or station metadata while actively playing.

### Casting, Output & Sync
- **Google Cast & AirPlay** (`src/services/googleCastService.ts`, `src/services/airPlayService.ts`).
- **Roon Output Selector** (`src/components/RoonOutputSelectorPopover.tsx`).
- **Network Volume Synchronisation** (`server/networkVolumeSync.ts`, `src/services/networkVolumeSyncService.ts`).
- **PocketBase Persistence** (`src/services/pocketbaseService.ts`): Queue, favourites, playlists, history, and playback state sync, gated by `VITE_ALLOWED_GOOGLE_EMAILS` for Google OAuth2 sign-in.

### UI, Visualisers & Controls
- **Now Playing Stage** (`src/components/NowPlayingStage.tsx`): Vinyl deck with metallic centre spindle, tonearm choreography, and synced lyrics (`src/utils/lrcParser.ts`).
- **Volume Knob Popover** (`src/components/VolumeKnobPopover.tsx`): Rotary control with EN 50332 / WHO hearing-safety zones, 3D unlit LED beads, and luminous bloom on active LEDs.
- **Visualisers & Metering** (`src/components/FrequencyVisualizer.tsx`, `src/components/AnalogVuMeter.tsx`, `src/utils/trackVuModel.ts`, `src/utils/trackSpectrumModel.ts`, `src/services/trackAudioProfileService.ts`).
- **Navigation & Views**: `LibraryView`, `LiveRadioView`, `StreamingView`, `UPnPNetworkView`, `SettingsView`, `BottomControlDock`, `HeroTransportControls`, `TrackProgressScrubber`, `QueueDrawer`.

### Companion Apps, PWA & Diagnostics
- **Chrome Extension Audio Bridge** (`chrome-extension/`, `src/services/liveAudioBridge.ts`, `server/companionExtensionZip.ts`).
- **Desktop Wrapper** (`desktop/`, `src/components/DesktopAppInstallView.tsx`).
- **PWA & Boot Recovery** (`public/sw.js`, `public/boot-recovery.js`, `src/utils/bootRecoveryBridge.ts`).
- **Diagnostics & Health** (`src/components/DiagnosticsModal.tsx`, `src/components/StandaloneDiagnosticsPage.tsx`, `api/health.ts`, `scripts/smoke-test.mjs`).

---

## 3. Task List

### Completed
- [x] Multi-source playback engine (Local Web Audio, Live Radio, Spotify Web Playback SDK)
- [x] Live radio ICY/show metadata enrichment and station artwork resolver
- [x] Vinyl turntable UI with tonearm choreography and synced LRC lyrics
- [x] Rotary volume popover with hearing-safety zones and 3D LED arc
- [x] Frequency visualiser, analog VU meter, and calibrated track audio profiles
- [x] Google Cast, AirPlay, Roon output selector, and network volume sync
- [x] Chrome extension live audio bridge and desktop wrapper scaffolding
- [x] PWA service worker, boot recovery, and diagnostics/health endpoints
- [x] Prevent auto-play on startup and gate metadata updates on active playback

### Upcoming / Future Features

#### Spoken-Word, Podcasts & Audiobooks
- [ ] **Podcasts (RSS / Podcast Index / Apple Search API)**: Search, subscribe, stream MP3/AAC/HLS episodes, per-episode resume position, variable speed (`1.0×`–`2.0×`), and `-15s` / `+30s` skip controls.
- [ ] **Audiobooks (Open & Self-Hosted)**: Support DRM-free `.m4b`/`.mp3` chapters, LibriVox / Internet Archive, and self-hosted **Audiobookshelf** (REST API + progress sync).

#### Mobile & Car Experience
- [ ] **Mobile Car View (`CarModeView`)**: Dedicated high-contrast, oversized touch-target UI for driving, paired with `useMobileWakeLock` and `MediaSession` steering-wheel skip (`-15s` / `+30s`).

#### Listening & Discovery Enhancements
- [x] **Sleep Timer** (`src/hooks/useSleepTimer.ts`): Fade-out and pause after 15, 30, 45, or 60 minutes (or end of current track/episode).
- [x] **Graphic / Parametric EQ Presets** (`src/audio/EqualizerChain.ts`, `src/audio/LocalWebAudioAdapter.ts`): Built-in Web Audio `BiquadFilterNode` presets (Flat, Warm Vinyl, Bass Boost, Vocal/Podcast, Late Night) for local streams.
- [x] **Crossfade & Gapless Playback** (`src/audio/LocalWebAudioAdapter.ts`): Smooth transitions between local/queue tracks.
- [x] **Offline PWA Caching** (`src/services/offlineCacheService.ts`): Cache favourited tracks or podcast episodes in IndexedDB/Cache Storage for offline listening.
- [x] **Sync `origin/main` into `dev`** (`c5b5df3`): Merged latest `NowPlayingStage.tsx` updates from AI Studio into `dev`.
- [x] **Last.fm / ListenBrainz Scrobbling** (`src/services/scrobbleService.ts`, `src/App.tsx`): Optional scrobbling of played tracks.
- [x] **Keyboard Shortcuts Overlay** (`src/components/KeyboardShortcutsModal.tsx`, `src/App.tsx`): Quick `?` modal for spacebar play/pause, arrow seek/skip, mute, and volume.
