# Collection & Media Browsing IA Rule

## Core Principle
**Collection is the single, unified hub for browsing all available media and connected services.**

Users expect all browsable media — tracks, albums, artists, playlists, mixes, podcasts, audiobooks, and every connected external/streaming service — to be discoverable and browsable inside **Collection**.

## Mandatory Rules

1. **Every Available Service Must Be Browsable in Collection**:
   - Any media service that is enabled or configured (Local folders, UPnP/DLNA network servers, Spotify, YouTube Music, Mixcloud, SoundCloud, etc.) **must** have a browsable entry point inside **Collection**.
   - **Settings → Sources** is strictly for **connecting, authenticating, and configuring** services — never the only place a user can find or interact with a service's catalogue.
   - No service may be stranded in a retired or settings-only view (e.g., `StreamingView` with `variant="settings"` hiding browse controls).

2. **Unified Filtering & Source Parity**:
   - **Collection** must support browsing both **unified across all sources** (e.g. Albums, Artists, Playlists, Tracks, Podcasts, Books) and **scoped by source** (Local, Network/UPnP, Spotify, YouTube, etc.).
   - If a service provides curated feeds, URL/playlist resolvers, or catalogues (such as YouTube Music's curated sessions and Music/Video tabs, or Spotify's library), expose them cleanly inside **Collection** alongside other sources rather than burying them in Settings.

3. **Hide Unconfigured Sources from Public Profiles (Developer-Only Visibility)**:
   - Any source that has **not** yet been configured or enabled for general use must be **hidden from public users** (both in **Collection** and in **Settings → Sources**).
   - Unconfigured or work-in-progress sources may only be visible in **developer/owner mode** (e.g. gated behind `canAccessDiagnostics && !isOwnerPublicPreview`), where they can link to **Settings → Sources** for setup and testing.
   - Never expose unconfigured, placeholder, or broken source entries to public profiles.

4. **Search vs. Collection**:
   - **Search** is for **intent-driven lookup** across all sources (typing a query to find a track, artist, album, station, or episode).
   - **Collection** is for **browsing and exploring** everything the user owns, follows, or has access to across all available services.
