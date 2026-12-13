# Verlune (`lyssnup`) — Release Roadmap & Shared Task Checklist

> **Single Source of Truth for AI Studio (`main`) & Antigravity (`dev`)**  
> Update checkboxes (`[ ]` → `[~]` in progress → `[x]` done) and append the environment/commit tag when completing tasks so both environments stay aligned.
>
> **Status Legend:**  
> `- [ ]` Not started · `- [~]` In progress *(add `(AI Studio)` or `(Antigravity)`)* · `- [x]` Completed

---

## Phase 0 — Shipped Beta Baseline (`v0.9`)
*Core foundation already built and verified.*

- [x] Multi-source playback engine (`LocalWebAudioAdapter`, `RadioAdapter`, `SpotifyAdapter`)
- [x] Photorealistic Direct-Drive & Studio vinyl turntables, specular lighting, and 6 themes
- [x] Real-time visualisers (Analog VU, Linear VU, Ferrofluid, Waveform) & synced LRC lyrics
- [x] Mobile walking dropout resilience (stream proxy keep-alive, reconnect backoff, audio focus recovery)
- [x] First-load locale detection & top country radio station auto-play + locale-populated Radio view
- [x] Collection-grouped "Listening to last" history (albums, playlists, radio stations)
- [x] Dedicated mobile phone shell (`< 640px`): Home hub, sticky top bar, fused 4-tab bottom dock + Ambient Mini-Player, swipeable Now Playing sheet (`Cover | Vinyl | VU Meter`, Walk Focus, slide-up Lyrics/Info/Quality), native bottom sheets for Queue & Output
- [x] 6-theme WCAG 2.1 AA/AAA accessibility pass (AI Studio): fixed `glassmorphism` dark-ink leak on mobile nav, added structural active pill + top indicator across all 6 themes, lifted `iridescent-glass` light pill opacity, fixed `silver-hifi` peek sheet & artwork overlay contrast
- [x] Owner-only gating for Other Streaming Services setup + Owner Workspace & *Preview as Public User* toggle in Settings (AI Studio)
- [x] Pixel-exact Dark Silver anodized titanium finish for Deck 2 auto-paired with the Silver Hi-Fi theme (AI Studio)
- [x] PWA Service Worker with Last-Known-Good (LKG) rollback, Sentry, ErrorBoundary, and `/diagnostics`

---

## Phase 1 — Production Hardening & Launch Blockers (`v1.0-rc`)
*Target: 3–5 days · Goal: Remove staging artifacts, lock down security/cost risks, and pass OAuth/store requirements.*

### Branding, PWA & Metadata
- [x] Remove `(Dev)` from `index.html` (`<title>`, `og:title`, `apple-mobile-web-app-title`) and `public/manifest.webmanifest` *(AI Studio)*
- [x] Add maskable PWA icons (`purpose: "maskable"`) and a branded `1200×630` social share image (`og:image` / Twitter card) *(AI Studio)*
- [x] Add dedicated `/privacy` and `/terms` pages (required for Spotify OAuth production quota & Google OAuth verification) *(AI Studio)*

### Security, Bandwidth & Infrastructure
- [x] Add per-IP active stream concurrency caps and idle timeouts on `/api/radio-stream` and `/api/hls-proxy` to prevent proxy bandwidth abuse *(AI Studio)*
- [x] Prefer direct browser HTTPS playback for CORS-friendly radio stations; use `/api/radio-stream` only as fallback for `http://` mixed-content or ICY metadata *(AI Studio)*
- [x] Add a strict `Content-Security-Policy` (CSP) header in `server.ts` and `vercel.json` *(AI Studio)*
- [x] Audit PocketBase collection rules, auth quotas, and remove or gate `VITE_ALLOWED_GOOGLE_EMAILS` for public signup readiness *(AI Studio)*
- [x] Finalise persistent Node production hosting (Fly.io / Cloud Run / Railway) with health-check monitoring and environment secret management *(AI Studio)*

---

## Phase 2 — Reliability, Automated Testing & Modularity (`v1.0 GA`)
*Target: 1–2 weeks · Goal: Prevent regressions across AI Studio & Antigravity edits and prepare for public users.*

### Automated Testing & CI
- [x] Set up `vitest` unit tests for critical pure logic (`playbackCollection`, `lrcParser`, `localeService`, `stationArtwork`, `albumGrouping`) *(AI Studio)*
- [x] Set up Playwright E2E smoke suite covering: *(AI Studio)*
  - [x] First-load locale radio population & autoplay fallback
  - [x] Mobile phone (`390×844`) Home → Now Playing swipe sheet → Queue/Output bottom sheets
  - [x] Desktop (`1440×900`) & Tablet (`768×1024`) layout regression checks
  - [x] All 6 themes (especially `silver-hifi` light surface contrast)
  - [x] Local audio file playback, seek, and EQ toggles
- [x] Wire GitHub Actions CI (`.github/workflows/`) to run `tsc --noEmit`, `vite build`, unit tests, and smoke checks on PRs to `main` / `dev` *(AI Studio)*

### Architecture & Product Clarity
- [x] Modularise `src/App.tsx` (~4,760 lines) into focused hooks: `usePlaybackEngine`, `useRadioDiscovery`, `useOutputRouting`, `useCloudSync`, `useLibraryImport` *(AI Studio)*
- [x] Split `server.ts` (~2,440 lines) into clean Express routers (`radioProxy`, `artworkEnrichment`, `castRoutes`) *(AI Studio)*
- [x] Clarify Sources UX: highlight native 1-click sources (Live Radio, Local Hi-Res, Spotify, Cast/AirPlay) and clearly label external setup/companion integrations (Apple Music/Deezer/Amazon, UPnP Bridge, Chrome Extension) *(AI Studio)*
- [ ] Run closed beta (10–20 users across iOS Safari, Android Chrome, and Desktop) and triage Sentry/diagnostics logs

---

## Phase 2.5 — Desktop & Landscape Architecture & Polish (`v1.0.x`)
*Target: 1 week · Goal: Bring desktop, laptop, widescreen, and landscape tablet views (`≥ 640px`) up to the same ergonomic and visual rigor as the mobile phone shell.*

### Wave 1 — Layout Fixes, Accessibility & Cleanup
- [x] **Height-Aware Hero Scaling** *(AI Studio)*: Clamp `NowPlayingStage` turntable sizing using viewport height alongside width (e.g. `min(514px, 52dvh)`) so the deck, metadata, visualiser, and transport stay cleanly above the fold on `720p`/`768p` laptops and landscape tablets
- [x] **Unified `640px–767px` Landscape Rail** *(AI Studio)*: Replace the 3-layer floating tablet fallback (bottom 5-tab pill + top-right floating stack + floating `BottomControlDock`) with a slim `64px` left icon rail so small landscape tablets, foldables, and split-screen windows keep generous vertical space and reach all tabs
- [x] **Touch-Visible Card Actions on Landscape Tablets** *(AI Studio)*: Make the `Listening to last` remove (`×`) button accessible on touch-only landscape tablets (`@media (hover: none)` / touch fallback) instead of hover-only `opacity-0`
- [x] **Keyboard Shortcuts Modal Sync & Light-Theme Contrast** *(AI Studio)*: Add missing shortcuts (`M` Mute, `N`/`P` Next/Prev, `Q` Queue, `⌘B` Sidebar, `⌘⇧D` Owner Diagnostics), adapt modal surface/text contrast for `silver-hifi`, and add a discoverable trigger button in `SidebarNav` / `SettingsView`
- [x] **Dead Code & Staging String Cleanup** *(AI Studio)*: Remove unused `TopNavPill.tsx` and strip remaining `Verlune (Dev)` strings from `SidebarNav.tsx`, `SpotifyBrowserPanel.tsx`, `SpotifyAdapter.ts`, `DesktopAppInstallView.tsx`, `App.tsx`, and `debugLogger.ts`

### Wave 2 — Desktop Multitasking & Toolbar Ergonomics
- [x] **Side-by-Side Synced Lyrics Stage (`≥ 1200px`)** *(AI Studio)*: Slide the turntable left and display live scrolling lyrics beside the deck inside the hero viewport instead of pushing a collapsible drawer below the fold
- [x] **Pinnable Non-Blocking Queue Rail (`≥ 1280px`) + Drag-to-Reorder** *(AI Studio)*: Allow docking `QueueDrawer` as a persistent right-hand panel on wide screens without dimming/blocking Radio or Library browsing, with pointer drag-to-reorder alongside arrow controls
- [x] **Balanced Discovery Toolbars (`1024px–1280px`)** *(AI Studio)*: Refine `LiveRadioView` and `LibraryView` header control rows so Search, Country, Filters, Surprise, and Refresh align cleanly without awkward two-line wrapping when the `240px` sidebar is expanded

### Wave 3 — Signature Desktop & Second-Screen Experiences
- [x] **Desktop Command Palette (`⌘K`)** *(AI Studio)*: Global keyboard quick-switcher to jump straight to local tracks/albums, saved radio stations, live radio search, output DACs/Cast zones, themes, and deck finishes from any tab
- [x] **Living-Room / Desk Kiosk Mode (`F` Key & 1-Click Toggle)** *(AI Studio)*: Full-screen ambient stage (Turntable, Analog VU, or Synced Lyrics) with auto-hiding chrome after 3s idle for second monitors, laptops, and docked tablets

---

## Phase 3 — Signature Listening Modes & Mobile/Display Polish (`v1.1`)
*Target: 2 weeks · Goal: Double down on Verlune's unfair advantage ("Tactile Calm" + Second-Screen Hi-Fi).*

- [x] **Mobile Car Mode (`CarModeView`)** *(AI Studio)*: Oversized, high-contrast driving controls paired with `useMobileWakeLock` and `MediaSession` steering-wheel skip (`-15s` / `+30s` / next)
- [x] **Persistent Local Library Handles** *(AI Studio)*: Store File System Access API handles / OPFS metadata in IndexedDB with a clean 1-tap "Reconnect Folder" prompt after reload
- [x] **Offline Pinning UI** *(AI Studio)*: Surface `offlineCacheService.ts` with a clear storage meter, "Available Offline" badges, and offline playback fallback

---

## Phase 4 — Spoken Word, Podcasts & Audiobooks (`v1.2`)
*Target: 2–3 weeks · Goal: Expand daily listening sessions beyond music & live radio.*

- [x] **Podcasts Hub** *(AI Studio)*: Search & subscribe (Podcast Index / Apple Search API), RSS episode list, per-episode resume position, variable speed (`0.8×–2.0×`), `-15s` / `+30s` skip, and Sleep Timer integration
- [x] **Audiobooks Support** *(AI Studio)*: Chapter-aware `.m4b` / `.mp3` playback, LibriVox / Internet Archive discovery, and self-hosted **Audiobookshelf** REST API + progress sync

---

## Phase 5 — Ecosystem, Native Packaging & Public Launch (`v2.0`)
*Target: 3–4 weeks · Goal: Native hardware reliability and growth.*

- [x] **Signed Desktop App (`desktop/`)** *(AI Studio)*: Package macOS/Windows/Linux Electron builds with native global media keys, tray mini-player, and zero-config bundled UPnP/DLNA + Cast bridge
- [x] **Mobile Native Wrapper (Evaluate Capacitor iOS/Android)** *(AI Studio)*: Assess whether native iOS/Android packaging is needed for guaranteed background audio, hardware volume sync, and CarPlay / Android Auto
- [x] **Curated Radio Packs & Presets** *(AI Studio)*: Editorial starter collections (e.g., *Late Night Jazz*, *Ambient Focus*, *Tokyo FM*) and shareable theme/deck presets
- [x] **Public Launch** *(AI Studio)*: Landing polish, interactive demo walkthrough, and launch to audiophile / web-audio communities

---

## Workflow Rules for AI Studio ↔ Antigravity Sync
1. **Before starting a session:** Pull/sync the latest `ROADMAP.md` and pick 1–3 tasks from the active phase.
2. **While working:** Mark active items `- [~] ... (AI Studio)` or `- [~] ... (Antigravity)` to prevent duplicate work across branches.
3. **When finishing a task:** Mark `- [x]` and merge `main` ↔ `dev` cleanly at phase checkpoints so `prd.md` and `ROADMAP.md` never drift.
