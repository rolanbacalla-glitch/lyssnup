#!/usr/bin/env node

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_TARGET_URL = 'https://verlune.stream';
const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
const DEFAULT_OLLAMA_FALLBACK_URL = 'http://192.168.1.189:11434';
const DEFAULT_MODEL = 'qwen3:8b';
const DEFAULT_TIMEOUT_MS = 20_000;

const SENSITIVE_KEY_PATTERN =
  /^(authorization|cookie|set-cookie|password|passwd|pwd|secret|token|access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|apikey|private[_-]?key|client[_-]?secret|session|session[_-]?id|sessionid|x-api-key|x-auth-token|bearer|credential|credentials|jwt|auth)$/i;

const SENSITIVE_KEY_SUBSTRING_PATTERN =
  /(password|passwd|secret|token|api[_-]?key|private[_-]?key|cookie|authorization|credential)/i;

/**
 * Validate and normalise an HTTP(S) URL by stripping trailing slashes.
 *
 * @param {string} rawUrl
 * @param {string} flagName
 * @returns {string}
 */
function normaliseHttpUrl(rawUrl, flagName) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid ${flagName} value: "${rawUrl}". Expected a valid HTTP(S) URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Unsupported URL protocol "${parsed.protocol}" for ${flagName}. Expected http: or https:.`
    );
  }
  return parsed.toString().replace(/\/+$/, '');
}

/**
 * Parse CLI arguments for the incident triage script.
 *
 * @param {string[]} [argv]
 * @param {Record<string, string | undefined>} [env]
 * @returns {{
 *   url: string,
 *   input: string | null,
 *   out: string | null,
 *   ollamaUrl: string,
 *   ollamaFallbackUrl: string,
 *   model: string,
 *   createIssue: boolean,
 *   timeoutMs: number
 * }}
 */
export function parseTriageArgs(argv = [], env = process.env) {
  let url = DEFAULT_TARGET_URL;
  let input = null;
  let out = null;
  let ollamaUrl = env.OLLAMA_URL || DEFAULT_OLLAMA_URL;
  let ollamaFallbackUrl = env.OLLAMA_FALLBACK_URL || DEFAULT_OLLAMA_FALLBACK_URL;
  let model = DEFAULT_MODEL;
  let createIssue = false;
  let timeoutMs = DEFAULT_TIMEOUT_MS;

  const readValue = (index, flag, inlineValue) => {
    if (inlineValue !== undefined) {
      return { value: inlineValue, nextIndex: index };
    }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`Missing value for argument ${flag}.`);
    }
    return { value: next, nextIndex: index + 1 };
  };

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    const eqIndex = raw.indexOf('=');
    const flag = eqIndex >= 0 ? raw.slice(0, eqIndex) : raw;
    const inlineValue = eqIndex >= 0 ? raw.slice(eqIndex + 1) : undefined;

    if (flag === '--url') {
      const { value, nextIndex } = readValue(i, flag, inlineValue);
      url = value.trim();
      i = nextIndex;
    } else if (flag === '--input') {
      const { value, nextIndex } = readValue(i, flag, inlineValue);
      input = value.trim() || null;
      i = nextIndex;
    } else if (flag === '--out') {
      const { value, nextIndex } = readValue(i, flag, inlineValue);
      out = value.trim() || null;
      i = nextIndex;
    } else if (flag === '--ollama-url') {
      const { value, nextIndex } = readValue(i, flag, inlineValue);
      ollamaUrl = value.trim();
      i = nextIndex;
    } else if (flag === '--ollama-fallback-url') {
      const { value, nextIndex } = readValue(i, flag, inlineValue);
      ollamaFallbackUrl = value.trim();
      i = nextIndex;
    } else if (flag === '--model') {
      const { value, nextIndex } = readValue(i, flag, inlineValue);
      model = value.trim();
      if (!model) {
        throw new Error('Invalid --model value: expected a non-empty model name.');
      }
      i = nextIndex;
    } else if (flag === '--create-issue') {
      createIssue = true;
    } else if (flag === '--timeout-ms') {
      const { value, nextIndex } = readValue(i, flag, inlineValue);
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid --timeout-ms value: "${value}". Expected a positive number.`);
      }
      timeoutMs = Math.floor(parsed);
      i = nextIndex;
    } else {
      throw new Error(`Unrecognised argument: ${raw}`);
    }
  }

  return {
    url: normaliseHttpUrl(url, '--url'),
    input,
    out,
    ollamaUrl: normaliseHttpUrl(ollamaUrl, '--ollama-url'),
    ollamaFallbackUrl: normaliseHttpUrl(ollamaFallbackUrl, '--ollama-fallback-url'),
    model,
    createIssue,
    timeoutMs,
  };
}

/**
 * Redact secrets, tokens, Bearer headers, cookies, and email addresses from a string.
 *
 * @param {string} text
 * @returns {string}
 */
function sanitiseString(text) {
  let result = text;

  // Bearer / Basic authorisation headers
  result = result.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi, '$1 [REDACTED]');

  // JWT tokens (header.payload.signature)
  result = result.replace(
    /\beyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g,
    '[REDACTED]'
  );

  // Common provider tokens / API keys
  result = result.replace(
    /\b(gh[pousr]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{10,}|sk-[A-Za-z0-9_-]{12,}|sk_(?:live|test)_[A-Za-z0-9_-]{10,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,})\b/g,
    '[REDACTED]'
  );

  // Cookie headers or inline cookie key=value pairs
  result = result.replace(/\b((?:set-)?cookie\s*[:=]\s*)([^;\r\n]+(?:;\s*[^;\r\n]+)*)/gi, '$1[REDACTED]');

  // Sensitive query string parameters
  result = result.replace(
    /([?&](?:access_token|refresh_token|id_token|token|api_key|apikey|secret|password|auth)=)[^&#\s]+/gi,
    '$1[REDACTED]'
  );

  // Email addresses
  result = result.replace(
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    '[REDACTED_EMAIL]'
  );

  return result;
}

/**
 * Recursively redact secrets, tokens, Bearer headers, cookies, and email addresses
 * from an incident payload without mutating the input.
 *
 * @param {unknown} payload
 * @returns {unknown}
 */
export function sanitiseIncidentPayload(payload) {
  const seen = new WeakSet();

  const walk = (value) => {
    if (value === null || value === undefined) {
      return value;
    }

    if (typeof value === 'string') {
      return sanitiseString(value);
    }

    if (typeof value !== 'object') {
      return value;
    }

    if (seen.has(value)) {
      return '[CIRCULAR]';
    }
    seen.add(value);

    if (Array.isArray(value)) {
      return value.map((item) => walk(item));
    }

    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key) || SENSITIVE_KEY_SUBSTRING_PATTERN.test(key)) {
        clean[key] = '[REDACTED]';
      } else {
        clean[key] = walk(val);
      }
    }
    return clean;
  };

  return walk(payload);
}

/**
 * Build the system and user prompts for Ollama incident triage in British English.
 *
 * @param {unknown} sanitisedPayload
 * @param {{ sourceUrl?: string, generatedAt?: string }} [context]
 * @returns {{ system: string, user: string }}
 */
export function buildTriagePrompt(sanitisedPayload, context = {}) {
  const { sourceUrl = 'unknown', generatedAt = new Date().toISOString() } = context;

  const system = [
    'You are a senior site reliability engineer triaging a deployment or runtime incident.',
    'Write a concise, actionable root-cause triage report in British English (en-GB).',
    'Use Markdown with the following sections:',
    '1. # Incident Triage Report',
    '2. ## Summary',
    '3. ## Likely Root Cause',
    '4. ## Impact & Severity',
    '5. ## Recommended Actions',
    'Do not fabricate metrics or logs that are not present in the payload.',
  ].join('\n');

  const serialised = JSON.stringify(sanitisedPayload, null, 2);
  const user = [
    `Source: ${sourceUrl}`,
    `Timestamp: ${generatedAt}`,
    '',
    'Analyse the following sanitised keeper/health payload and produce the triage report:',
    '```json',
    serialised,
    '```',
  ].join('\n');

  return { system, user };
}

/**
 * Format a deterministic British English Markdown triage report when Ollama is unavailable.
 *
 * @param {unknown} sanitisedPayload
 * @param {{ sourceUrl?: string, generatedAt?: string, reason?: string }} [options]
 * @returns {string}
 */
export function formatFallbackTriageReport(sanitisedPayload, options = {}) {
  const {
    sourceUrl = 'unknown',
    generatedAt = new Date().toISOString(),
    reason = 'Ollama endpoint unreachable',
  } = options;

  const data =
    sanitisedPayload && typeof sanitisedPayload === 'object' && !Array.isArray(sanitisedPayload)
      ? sanitisedPayload
      : {};

  const keeper =
    data.keeper && typeof data.keeper === 'object' && !Array.isArray(data.keeper)
      ? data.keeper
      : {};

  const status =
    typeof keeper.status === 'string'
      ? keeper.status
      : typeof data.status === 'string'
        ? data.status
        : data.ok === true
          ? 'healthy'
          : data.ok === false
            ? 'unhealthy'
            : 'unknown';

  const releaseId =
    typeof data.releaseId === 'string'
      ? data.releaseId
      : typeof keeper.releaseId === 'string'
        ? keeper.releaseId
        : 'unknown';

  const errors = Array.isArray(data.errors)
    ? data.errors
    : Array.isArray(keeper.errors)
      ? keeper.errors
      : [];

  const warnings = Array.isArray(data.warnings)
    ? data.warnings
    : Array.isArray(keeper.warnings)
      ? keeper.warnings
      : [];

  const crashes = Array.isArray(data.recentCrashes)
    ? data.recentCrashes
    : Array.isArray(keeper.recentCrashes)
      ? keeper.recentCrashes
      : Array.isArray(data.crashes)
        ? data.crashes
        : [];

  const signals = [];
  if (errors.length > 0) {
    signals.push(`- **Errors (${errors.length})**: ${errors.map(String).join('; ')}`);
  }
  if (warnings.length > 0) {
    signals.push(`- **Warnings (${warnings.length})**: ${warnings.map(String).join('; ')}`);
  }
  if (crashes.length > 0) {
    signals.push(`- **Recent crashes**: ${crashes.length} recorded event(s)`);
  }
  if (signals.length === 0) {
    signals.push('- No explicit errors, warnings, or crash entries were present in the payload.');
  }

  let snapshot = JSON.stringify(sanitisedPayload ?? null, null, 2);
  if (snapshot.length > 4000) {
    snapshot = `${snapshot.slice(0, 4000)}\n... (truncated)`;
  }

  return [
    '# Incident Triage Report (Fallback)',
    '',
    `- **Status**: \`${status}\``,
    `- **Release ID**: \`${releaseId}\``,
    `- **Source**: \`${sourceUrl}\``,
    `- **Generated at**: ${generatedAt}`,
    `- **Triage mode**: Deterministic fallback (${reason})`,
    '',
    '## Detected Signals',
    ...signals,
    '',
    '## Recommended Actions',
    '- Inspect recent deployment logs and verify the active release manifest.',
    '- Check `/api/keeper/status` and `/api/health` for degraded or `safe_mode` indicators.',
    '- Re-run triage once local or fallback Ollama is reachable for deeper root-cause analysis.',
    '',
    '## Sanitised Payload Snapshot',
    '```json',
    snapshot,
    '```',
    '',
  ].join('\n');
}

/**
 * Fetch JSON with an abort timeout.
 *
 * @param {string} url
 * @param {RequestInit} [init]
 * @param {number} [timeoutMs]
 * @returns {Promise<Response>}
 */
async function fetchWithTimeout(url, init = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Load incident payload from a local JSON file or remote keeper/health endpoint.
 *
 * @param {{ url: string, input: string | null, timeoutMs: number }} args
 * @returns {Promise<{ payload: unknown, sourceUrl: string }>}
 */
async function loadIncidentPayload(args) {
  if (args.input) {
    const raw = await readFile(args.input, 'utf8');
    return {
      payload: JSON.parse(raw),
      sourceUrl: args.input,
    };
  }

  const keeperUrl = `${args.url}/api/keeper/status`;
  const keeperRes = await fetchWithTimeout(
    keeperUrl,
    { headers: { Accept: 'application/json' } },
    args.timeoutMs
  );

  if (keeperRes.status === 401 || keeperRes.status === 403) {
    const healthUrl = `${args.url}/api/health`;
    const healthRes = await fetchWithTimeout(
      healthUrl,
      { headers: { Accept: 'application/json' } },
      args.timeoutMs
    );
    if (!healthRes.ok) {
      throw new Error(`Failed to fetch ${healthUrl}: HTTP ${healthRes.status}`);
    }
    return {
      payload: await healthRes.json(),
      sourceUrl: healthUrl,
    };
  }

  if (!keeperRes.ok) {
    throw new Error(`Failed to fetch ${keeperUrl}: HTTP ${keeperRes.status}`);
  }

  return {
    payload: await keeperRes.json(),
    sourceUrl: keeperUrl,
  };
}

/**
 * Call Ollama `/api/chat` with primary-to-fallback failover.
 *
 * @param {{ system: string, user: string }} prompt
 * @param {{ ollamaUrl: string, ollamaFallbackUrl: string, model: string, timeoutMs: number }} args
 * @returns {Promise<string | null>}
 */
async function requestOllamaTriage(prompt, args) {
  const endpoints = [args.ollamaUrl];
  if (args.ollamaFallbackUrl && args.ollamaFallbackUrl !== args.ollamaUrl) {
    endpoints.push(args.ollamaFallbackUrl);
  }

  for (const baseUrl of endpoints) {
    try {
      const response = await fetchWithTimeout(
        `${baseUrl}/api/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: args.model,
            stream: false,
            messages: [
              { role: 'system', content: prompt.system },
              { role: 'user', content: prompt.user },
            ],
          }),
        },
        args.timeoutMs
      );

      if (!response.ok) {
        continue;
      }

      const data = await response.json();
      const content = data?.message?.content;
      if (typeof content === 'string' && content.trim().length > 0) {
        return content.trim();
      }
    } catch {
      // Try next endpoint or fall back cleanly.
    }
  }

  return null;
}

/**
 * Open a GitHub Issue with the triage report when `--create-issue` is enabled.
 *
 * @param {string} report
 * @param {{ sourceUrl: string, generatedAt: string }} context
 * @param {number} timeoutMs
 * @returns {Promise<void>}
 */
async function createGitHubIssue(report, context, timeoutMs) {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;

  if (!token || !repo) {
    return;
  }

  const response = await fetchWithTimeout(
    `https://api.github.com/repos/${repo}/issues`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({
        title: `[Incident Triage] ${context.sourceUrl} (${context.generatedAt.slice(0, 10)})`,
        body: report,
        labels: ['incident-triage'],
      }),
    },
    timeoutMs
  );

  if (!response.ok) {
    throw new Error(`GitHub Issue creation failed: HTTP ${response.status}`);
  }
}

async function main() {
  const args = parseTriageArgs(process.argv.slice(2), process.env);
  const generatedAt = new Date().toISOString();
  const { payload, sourceUrl } = await loadIncidentPayload(args);
  const sanitised = sanitiseIncidentPayload(payload);
  const prompt = buildTriagePrompt(sanitised, { sourceUrl, generatedAt });

  const aiReport = await requestOllamaTriage(prompt, args);
  const report =
    aiReport ||
    formatFallbackTriageReport(sanitised, {
      sourceUrl,
      generatedAt,
      reason: 'Ollama endpoints unreachable',
    });

  if (args.out) {
    await mkdir(dirname(args.out), { recursive: true });
    await writeFile(args.out, `${report}\n`, 'utf8');
  }

  process.stdout.write(`${report}\n`);

  if (args.createIssue) {
    await createGitHubIssue(report, { sourceUrl, generatedAt }, args.timeoutMs);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((error) => {
    process.stderr.write(`triage-incident failed: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
