# Verlune — AI Studio Sacred Changes & Handoff Task List

> **MANDATORY INSTRUCTION FOR AI STUDIO:**
> Read this entire document **before** proposing or making any code, config, branding, or infrastructure changes to Verlune.
> Do **not** revert, delete, or overwrite any item listed under **Sacred / Protected Changes** without explicit written approval from the owner.
> Whenever you spot a bug, refactoring opportunity, dependency issue, or follow-up task that warrants Antigravity / Ollama's attention, **add it to Section 4 ("Tasks & Notes for Antigravity / Ollama")** at the bottom of this document rather than making risky or sweeping edits yourself.

---

## 1. Repository & Deployment Architecture (Do Not Alter)

- **Production Repository:** `rolanbacalla-glitch/verlune` (branch: `main`)
  - Coolify App: **`Verlune`**
  - Domains: `https://verlune.stream`, `https://listen-to.verlune.stream`, `https://lyssnup.rolanbacalla.online`
- **Development Repository:** `rolanbacalla-glitch/verlune-dev` (local remote: `dev-repo`, branch: `main`; synced from local `dev` branch)
  - Coolify App: **`Verlune:dev`**
  - Domains: `https://dev.verlune.stream`, `https://dev-lyssnup.rolanbacalla.online`
- **Branching Rule:**
  - All active development happens on **`dev`** (and deploys to `verlune-dev` `main`).
  - Never commit directly to `main` or merge `dev` → `main` without explicit owner approval.

---

## 2. Sacred / Protected Changes (DO NOT DAMAGE OR REVERT)

### A. SoundCloud Source Disabled (`SOUNDCLOUD_SOURCE_ENABLED = false`)
- **Why:** SoundCloud now requires a paid **Artist Pro** subscription to register OAuth API applications.
- **Protected Flag:** `SOUNDCLOUD_SOURCE_ENABLED = false` in `src/services/externalSourcesService.ts`.
- **Protected UI Gating:**
  - `src/components/settings/sourceStatus.ts` (`buildSourceRows` excludes SoundCloud when disabled)
  - `src/components/StreamingView.tsx` (SoundCloud curated fetch skipped; SoundCloud Explorer section hidden)
  - `src/components/ShowsAndMixesView.tsx` (SoundCloud loading skipped; SoundCloud filter pill hidden)
  - `src/components/SearchView.tsx` (SoundCloud search & status omitted)
  - `src/components/home/useHomeShelves.ts` (SoundCloud curated shelf fetch skipped)
  - `tests/unit/sourceStatus.test.ts` (expects 5 enabled sources)
- **Rule for AI Studio:** Do **not** re-enable `SOUNDCLOUD_SOURCE_ENABLED`, do **not** delete the underlying SoundCloud adapter/backend code (keep it intact for future re-enabling), and do **not** expose SoundCloud sign-in prompts in the UI.

### B. Mixcloud 1-Click OAuth Integration
- **OAuth App:** **Verlune** registered on Mixcloud Developers.
- **Registered Redirect URIs (exact match required by Mixcloud):**
  - `https://listen-to.verlune.stream/api/sources/auth/mixcloud/callback`
  - `http://localhost:3000/api/sources/auth/mixcloud/callback`
- **Server-Side Secrets:** `MIXCLOUD_CLIENT_ID` and `MIXCLOUD_CLIENT_SECRET` are configured as runtime-only server environment variables in Coolify (never expose in `VITE_*` client variables or commit to Git).
- **Rule for AI Studio:** Do **not** change the callback route path `/api/sources/auth/mixcloud/callback` in `server/externalAuth.ts` or move Mixcloud credentials to client-side code.

### C. Branch-Specific App Icon & Logo Colour Coding
- **`main` branch (Production):** App icon, PWA icons, Chrome extension icon, splash screen, and `VerluneLogo` must remain **BLACK**.
- **`dev` branch (Development):** App icon, PWA icons, Chrome extension icon, splash screen, and `VerluneLogo` must remain **RED** so `dev` and `main` are visually distinguishable across all devices:
  - `public/icon-192.png`, `public/icon-512.png`, `public/icon-maskable-192.png`, `public/icon-maskable-512.png`, `public/apple-touch-icon.png`
  - `public/verlune-mark.svg`, `public/verlune-logo.webp`, `public/splash-screen.svg`
  - `chrome-extension/icon-192.png`
  - `src/components/VerluneLogo.tsx`
  - `public/manifest.webmanifest` & `index.html` (`?v=3` icon cache-busting)
- **Rule for AI Studio:** Do **not** overwrite the red icons on `dev` with black ones, and when merging `dev` → `main`, **always preserve `main`'s black icon/logo assets**.

### D. British English (`en-GB`) Copy Standard
- All user-facing copy, headings, labels, documentation, and comments must use **British English** (e.g. *colour*, *customise*, *favourites*, *synchronise*, *visualiser*, *equaliser*, *catalogue*, *behaviour*). Preserve standard CSS/DOM/API keywords (`color`, `behavior`, etc.).

---

## 3. Guardrails for AI Studio

1. **No drastic architectural rewrites** without logging a proposal in Section 4 first.
2. **Do not touch `server/externalAuth.ts` OAuth callback routes, Coolify deployment scripts, or `docs/DEPLOYMENT_CRASH_KEEPER.md` guardrails** unless explicitly asked.
3. **Keep changes scoped and minimal** — never strip unrelated features, tests, or environment config when implementing a UI tweak.

---

## 4. Tasks & Notes for Antigravity / Ollama (AI Studio: Update This Section)

> **AI Studio:** Add any tasks, bugs, edge cases, or suggestions below that you believe need Antigravity / Ollama's review or action. Use the format: `- [ ] **[Priority: High/Medium/Low]** Short title — concise description & affected files.`

- [ ] **[Priority: Medium]** Verify Mixcloud 1-click OAuth sign-in end-to-end on `https://listen-to.verlune.stream` once Coolify deployment `#241` completes.
- [ ] **[Priority: Low]** Optionally add `MIXCLOUD_CLIENT_ID` and `MIXCLOUD_CLIENT_SECRET` to `Verlune:dev` in Coolify (and register `https://dev.verlune.stream/api/sources/auth/mixcloud/callback` on Mixcloud Developers) if OAuth testing on `dev.verlune.stream` is needed.
