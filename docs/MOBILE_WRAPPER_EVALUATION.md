# Mobile Native Wrapper Evaluation: PWA vs. Capacitor (iOS & Android)

*Verlune `v2.0` Architecture Decision Record*

## Executive Recommendation

**Stay PWA-first for the `v2.0` public launch, and adopt Capacitor (`capacitor.config.ts`) selectively in `v2.1` only if App Store / Google Play distribution, CarPlay, or Android Auto are prioritized.**

Verlune's existing Progressive Web App already delivers installable full-screen playback, portrait lock, offline track caching (`offlineCacheService.ts`), persistent folder handles, Car Mode (`CarModeView.tsx`), wake lock (`useMobileWakeLock.ts`), and lock-screen transport controls (`MediaSession`). Moving to Capacitor immediately adds native build/store review overhead without blocking core audiophile web playback, **except** for four native OS capabilities detailed below.

---

## Capability Comparison Matrix

| Capability | Installed PWA (Current `v2.0`) | Capacitor Wrapper (iOS / Android) | Impact on Verlune Users |
| --- | --- | --- | --- |
| **Background Audio & Lock Screen** | Works in Safari/Chrome via `<audio>` + `MediaSession`, but iOS Safari can suspend Web Audio `AudioContext` on extended screen-off pauses or source switches. | Guaranteed native `AVAudioSession` (`.playback` category) on iOS and Foreground Media Service (`Media3`) on Android. | **High** for long audiobook & podcast sessions on iOS. |
| **Hardware Volume Rocker Sync** | Browser exposes software `<audio>.volume` (read-only `1.0` on iOS Safari); OS volume controls device output directly. | Native `MPVolumeView` / Android `AudioManager` bridge allows 2-way UI slider ↔ hardware button sync. | **Medium** — nice tactile polish for receiver-style UX. |
| **CarPlay & Android Auto** | Not supported by web browsers. Verlune's `CarModeView` provides an in-mount HUD alternative. | Supported via native `CPNowPlayingTemplate` (CarPlay, requires Apple Audio entitlement) and `MediaBrowserServiceCompat` (Android Auto). | **High** for in-dash vehicle listeners; moderate engineering effort. |
| **LAN Discovery (UPnP / CastV2)** | Routed through Verlune's local Express bridge or Chrome Cast SDK. | Native mDNS / SSDP / Google Cast SDK plugins directly on phone LAN without a separate bridge host. | **High** for standalone mobile-only home Hi-Fi setups. |
| **AirPlay 2 Routing** | Supported natively in iOS Safari via `webkitShowPlaybackTargetPicker()`. | Supported via `AVRoutePickerView` (native parity). | **Low delta** — already working on iOS Safari. |
| **Local `.flac` / `.m4b` Library Access** | File Picker & IndexedDB offline pinning work cross-platform; iOS lacks persistent directory handle re-grants across reloads. | Native Files / MediaStore permissions with persistent bookmark URLs. | **Medium** for large on-device FLAC/M4B collections. |
| **Distribution & Updates** | Instant zero-friction URL launch, zero App Store fees, instant updates. | $99/yr Apple Developer + $25 Google Play, review cycles, native Xcode/Gradle CI. | **Major velocity advantage** for PWA during public launch. |

---

## Phased Rollout Plan

1. **Now (`v2.0` Public Launch — Web & PWA + Signed Electron Desktop)**:
   - Ship the installable PWA with `CarModeView`, offline pinning, `MediaSession` steering-wheel skip (`-15s` / `+30s`), and iOS AirPlay 2.
   - Ship the signed Electron desktop wrapper (`desktop/`) for native global media keys, system tray mini-player, and local UPnP/Cast bridge.
2. **Next (`v2.1` — Native Mobile Beta if Demand Warrants)**:
   - Bootstrap Capacitor using the checked-in `capacitor.config.ts` (`npx cap add ios && npx cap add android`).
   - Add native background audio (`AVAudioSession` / Android Foreground Service) and native LAN SSDP/mDNS discovery plugins.
   - Apply for Apple CarPlay Audio entitlement and implement `MediaBrowserService` for Android Auto templates.
