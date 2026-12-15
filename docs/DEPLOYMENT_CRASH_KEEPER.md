# Deployment & Crash Keeper

The **Deployment & Crash Keeper** is a three-tier resilience, observability, and incident-triage architecture designed to prevent broken deployments, recover clients automatically from fatal boot or runtime failures, and accelerate root-cause analysis when incidents occur.

---

## Architecture Overview

| Tier | Scope | Core Components |
| :--- | :--- | :--- |
| **Tier 1** | Client Watchdog & Boot Recovery | `public/boot-recovery.js`, `public/sw.js`, `src/services/crashKeeper.ts`, `src/components/CrashKeeperBoundary.tsx` |
| **Tier 2** | Server Keeper & Health Engine | `server.ts`, `server/diagnostics.ts` |
| **Tier 3** | CI/CD Guardrails & AI Triage Agent | `.github/workflows/ci.yml`, `.github/workflows/verify-deployment.yml`, `.github/workflows/triage-incident.yml`, `scripts/verify-deployment.mjs`, `scripts/triage-incident.mjs` |

---

## Tier 1: Client Watchdog & Boot Recovery

Tier 1 protects users in the browser when a stale service worker, corrupted cache, chunk-load error, or unhandled React exception would otherwise leave the application stuck on a blank screen.

- **Pre-React Boot Recovery (`public/boot-recovery.js`)**: Runs before the main application bundle mounts. Detects stalled boots, script/chunk load failures, and repeated crash loops. When recovery is triggered, it clears stale caches, unregisters outdated service workers, and performs a guarded reload (with a loop breaker to prevent infinite reload cycles).
- **Service Worker Resilience (`public/sw.js`)**: Handles cache versioning and safe cleanup during activation so clients do not remain pinned to broken or mismatched asset manifests after a deployment.
- **Client Crash Keeper Service (`src/services/crashKeeper.ts`)**: Captures unhandled errors and promise rejections, normalises stack fingerprints, deduplicates noisy bursts, and transmits structured diagnostics payloads to the server.
- **React Error Boundary (`src/components/CrashKeeperBoundary.tsx`)**: Wraps the application tree in `src/main.tsx` to catch rendering exceptions, report them via the Crash Keeper service, and present a clean recovery UI to the user.

---

## Tier 2: Server Keeper & Health Engine

Tier 2 aggregates client telemetry on the server, groups crashes by release identifier, and exposes health and keeper status endpoints for both automated verifiers and human operators.

- **Release-Scoped Crash Clustering (`server/diagnostics.ts`)**: Records incoming client crash reports, clusters them by release and error fingerprint, tracks frequency and recency, and evaluates overall release health.
- **Health & Keeper Endpoints (`server.ts`)**:
  - `GET /api/health` — Lightweight liveness and readiness endpoint reporting service status, release metadata, and health checks.
  - `GET /api/keeper/status` — Detailed keeper summary including release-scoped crash clusters, incident counts, and diagnostic state (used by the AI Triage Agent).
  - `GET /release-manifest.json` — Exposes the active deployment release identifier and build metadata for post-deploy verification.

---

## Tier 3: CI/CD Guardrails & AI Triage Agent

Tier 3 prevents known deployment regressions before code reaches production, verifies live deployments automatically, and provides on-demand AI-assisted incident triage.

### 1. Lockfile Drift Guardrail (`.github/workflows/ci.yml`)

Before `npm ci`, type-checking, unit tests, E2E tests, and smoke tests run, CI executes an inline Node check comparing `package.json` (`dependencies` and `devDependencies`) against `bun.lock`. Any missing, mismatched, or stale package entry fails CI immediately so Coolify frozen-lockfile builds do not break in production.

### 2. Post-Deploy Verification (`.github/workflows/verify-deployment.yml` & `scripts/verify-deployment.mjs`)

Runs automatically after pushes to `main` (following a 90-second wait for Coolify to rebuild) and on demand via `workflow_dispatch`.

- Polls `/api/health`, `/release-manifest.json`, and the root HTML document (`/`) until healthy or the timeout expires.
- Optionally validates `--expected-release` and enforces `--strict` checks.
- Sends a JSON alert payload to `ALERT_WEBHOOK_URL` if configured and verification fails.

#### Local CLI Usage

```bash
# Verify the live production deployment
node scripts/verify-deployment.mjs --url https://verlune.stream --timeout-ms 120000 --interval-ms 10000

# Verify a specific release in strict mode
node scripts/verify-deployment.mjs --url https://verlune.stream --expected-release v1.4.2 --strict
```

### 3. AI Incident Triage Agent (`.github/workflows/triage-incident.yml` & `scripts/triage-incident.mjs`)

Provides on-demand root-cause analysis from live keeper telemetry or a local JSON snapshot.

- Fetches `<url>/api/keeper/status` (falling back to `<url>/api/health` if 401/403) or reads a local file via `--input`.
- Recursively redacts secrets, tokens, `Bearer` headers, cookies, and email addresses via `sanitiseIncidentPayload` before any data leaves the environment.
- Queries Ollama (`/api/chat`, `stream: false`) to generate a concise British English (`en-GB`) root-cause triage report, falling back cleanly to a structured offline Markdown report when Ollama is unreachable (such as in GitHub Actions).
- Writes the Markdown report to `--out` (uploaded as the `triage-report` GitHub Actions artefact) and optionally opens a GitHub Issue labelled `incident-triage` when `--create-issue` is passed.

#### Local CLI Usage

```bash
# Triage the live deployment using local Ollama and write a Markdown report
node scripts/triage-incident.mjs --url https://verlune.stream --out triage-report.md

# Triage from a saved incident JSON file with a custom Ollama endpoint and model
node scripts/triage-incident.mjs --input incident.json --ollama-url http://127.0.0.1:11434 --model qwen3:8b --out triage-report.md

# Triage and open a GitHub Issue (requires GITHUB_TOKEN and GITHUB_REPOSITORY)
node scripts/triage-incident.mjs --url https://verlune.stream --out triage-report.md --create-issue

# Triage with a custom fallback Ollama endpoint and request timeout
node scripts/triage-incident.mjs --url https://verlune.stream --ollama-fallback-url http://192.168.1.189:11434 --timeout-ms 45000 --out triage-report.md
```

Additional CLI flags and environment variables:
- `--ollama-fallback-url`: Secondary Ollama endpoint used if the primary `--ollama-url` is unreachable.
- `--timeout-ms`: Per-request timeout in milliseconds for telemetry fetches and Ollama calls.
- `OLLAMA_URL`: Environment variable override for the primary Ollama endpoint (used when `--ollama-url` is omitted).
- `OLLAMA_FALLBACK_URL`: Environment variable override for the fallback Ollama endpoint (used when `--ollama-fallback-url` is omitted).

---

## Optional GitHub Secrets & Variables

| Name | Type | Workflow | Purpose |
| :--- | :--- | :--- | :--- |
| `ALERT_WEBHOOK_URL` | Secret (optional) | `verify-deployment.yml` | Webhook URL (e.g. Discord, Slack, or custom endpoint) to receive JSON failure alerts when post-deploy verification fails. |
| `DEPLOY_VERIFY_URL` | Variable (optional) | `verify-deployment.yml` | Overrides the default verification URL (`https://verlune.stream`) for `push` to `main` and `workflow_dispatch` runs. |
| `GITHUB_TOKEN` | Built-in Secret | `triage-incident.yml` | Automatically provided by GitHub Actions; used when `create_issue` is enabled to open an `incident-triage` issue. |
