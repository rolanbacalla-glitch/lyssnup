#!/usr/bin/env node

import { pathToFileURL } from 'node:url';

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_INTERVAL_MS = 5_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;

/**
 * Parse CLI arguments for post-deploy verification.
 *
 * @param {string[]} argv
 * @returns {{
 *   url: string,
 *   expectedRelease: string | null,
 *   timeoutMs: number,
 *   intervalMs: number,
 *   strict: boolean
 * }}
 */
export function parseCliArgs(argv = []) {
  let url = '';
  let expectedRelease = null;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let intervalMs = DEFAULT_INTERVAL_MS;
  let strict = false;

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
    } else if (flag === '--expected-release') {
      const { value, nextIndex } = readValue(i, flag, inlineValue);
      expectedRelease = value.trim() || null;
      i = nextIndex;
    } else if (flag === '--timeout-ms') {
      const { value, nextIndex } = readValue(i, flag, inlineValue);
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid --timeout-ms value: "${value}". Expected a positive number.`);
      }
      timeoutMs = Math.floor(parsed);
      i = nextIndex;
    } else if (flag === '--interval-ms') {
      const { value, nextIndex } = readValue(i, flag, inlineValue);
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid --interval-ms value: "${value}". Expected a positive number.`);
      }
      intervalMs = Math.floor(parsed);
      i = nextIndex;
    } else if (flag === '--strict') {
      strict = true;
    } else {
      throw new Error(`Unrecognised argument: ${raw}`);
    }
  }

  if (!url) {
    throw new Error('Missing required argument --url.');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error(`Invalid --url value: "${url}". Expected a valid HTTP(S) URL.`);
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol "${parsedUrl.protocol}". Expected http: or https:.`);
  }

  const normalisedUrl = parsedUrl.toString().replace(/\/+$/, '');

  return {
    url: normalisedUrl,
    expectedRelease,
    timeoutMs,
    intervalMs,
    strict,
  };
}

/**
 * Evaluate the JSON payload returned by `/api/health`.
 *
 * @param {unknown} payload
 * @param {{ expectedRelease?: string | null, strict?: boolean }} [options]
 * @returns {{
 *   ok: boolean,
 *   status: string,
 *   releaseId: string | null,
 *   errors: string[],
 *   warnings: string[]
 * }}
 */
export function evaluateHealthPayload(payload, options = {}) {
  const { expectedRelease = null, strict = false } = options;
  const errors = [];
  const warnings = [];

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ok: false,
      status: 'unknown',
      releaseId: null,
      errors: ['Health payload must be a JSON object.'],
      warnings,
    };
  }

  const record = /** @type {Record<string, any>} */ (payload);
  const releaseId =
    typeof record.releaseId === 'string' && record.releaseId.trim().length > 0
      ? record.releaseId.trim()
      : null;

  const keeperStatus =
    typeof record.keeper?.status === 'string' && record.keeper.status.trim().length > 0
      ? record.keeper.status.trim()
      : 'unknown';

  if (record.ok !== true) {
    errors.push(`Health endpoint reported ok=${String(record.ok)} instead of true.`);
  }

  if (keeperStatus === 'safe_mode') {
    errors.push('Deployment keeper is in safe_mode.');
  } else if (keeperStatus === 'degraded') {
    if (strict) {
      errors.push('Deployment keeper is degraded (failing because --strict is enabled).');
    } else {
      warnings.push('Deployment keeper is degraded.');
    }
  }

  if (expectedRelease) {
    if (!releaseId) {
      errors.push(
        `Health payload is missing releaseId (expected "${expectedRelease}").`
      );
    } else if (releaseId !== expectedRelease) {
      errors.push(
        `Health releaseId mismatch: expected "${expectedRelease}", received "${releaseId}".`
      );
    }
  }

  return {
    ok: errors.length === 0,
    status: keeperStatus,
    releaseId,
    errors,
    warnings,
  };
}

/**
 * Evaluate the JSON payload returned by `/release-manifest.json`.
 *
 * @param {unknown} manifest
 * @param {{ expectedRelease?: string | null }} [options]
 * @returns {{
 *   ok: boolean,
 *   releaseId: string | null,
 *   errors: string[]
 * }}
 */
export function evaluateReleaseManifest(manifest, options = {}) {
  const { expectedRelease = null } = options;
  const errors = [];

  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return {
      ok: false,
      releaseId: null,
      errors: ['Release manifest must be a JSON object.'],
    };
  }

  const record = /** @type {Record<string, any>} */ (manifest);
  const releaseId =
    typeof record.releaseId === 'string' && record.releaseId.trim().length > 0
      ? record.releaseId.trim()
      : null;

  if (!releaseId) {
    errors.push('Release manifest is missing a valid releaseId.');
  } else if (expectedRelease && releaseId !== expectedRelease) {
    errors.push(
      `Release manifest releaseId mismatch: expected "${expectedRelease}", received "${releaseId}".`
    );
  }

  return {
    ok: errors.length === 0,
    releaseId,
    errors,
  };
}

/**
 * Check whether an HTML response body looks like a valid HTML document.
 *
 * @param {string} html
 * @returns {boolean}
 */
export function isValidHtmlDocument(html) {
  if (typeof html !== 'string') {
    return false;
  }
  const lower = html.trimStart().toLowerCase();
  return lower.includes('<!doctype html>') || lower.includes('<html');
}

async function fetchJson(url, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }
  return response.json();
}

async function verifyRootHtml(baseUrl, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) {
  const target = `${baseUrl}/`;
  const response = await fetch(target, {
    headers: { Accept: 'text/html' },
    signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
  });
  if (response.status !== 200) {
    return {
      ok: false,
      error: `Root document ${target} returned HTTP ${response.status} instead of 200.`,
    };
  }
  const html = await response.text();
  if (!isValidHtmlDocument(html)) {
    return {
      ok: false,
      error: `Root document ${target} did not contain valid HTML (<!doctype html> or <html).`,
    };
  }
  return { ok: true, error: null };
}

async function sendFailureAlert(webhookUrl, details) {
  const summaryLines = [
    `Post-deploy verification failed for ${details.url}`,
    details.expectedRelease ? `Expected release: ${details.expectedRelease}` : null,
    `Errors:\n- ${details.errors.join('\n- ')}`,
  ].filter(Boolean);
  const message = summaryLines.join('\n');

  const payload = {
    text: message,
    content: message,
    service: 'verlune-deploy-guard',
    status: 'failed',
    url: details.url,
    expectedRelease: details.expectedRelease,
    errors: details.errors,
    timestamp: new Date().toISOString(),
  };

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      console.warn(
        `[deploy-guard] Alert webhook responded with HTTP ${response.status}; continuing.`
      );
    } else {
      console.log('[deploy-guard] Failure alert dispatched to webhook.');
    }
  } catch (err) {
    console.warn(
      `[deploy-guard] Failed to dispatch alert webhook: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function runCli(argv) {
  const config = parseCliArgs(argv);
  const healthUrl = `${config.url}/api/health`;
  const manifestUrl = `${config.url}/release-manifest.json`;

  console.log(
    `[deploy-guard] Verifying deployment at ${config.url} ` +
      `(timeout=${config.timeoutMs}ms, interval=${config.intervalMs}ms, strict=${config.strict}` +
      `${config.expectedRelease ? `, expectedRelease=${config.expectedRelease}` : ''}).`
  );

  const deadline = Date.now() + config.timeoutMs;
  let attempt = 0;
  let lastErrors = ['Verification timed out before any check completed.'];
  let lastHealthResult = null;
  let lastManifestResult = null;

  while (Date.now() <= deadline) {
    attempt += 1;
    const attemptErrors = [];

    try {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        break;
      }
      const requestTimeoutMs = Math.min(DEFAULT_REQUEST_TIMEOUT_MS, remainingMs);
      const [healthPayload, manifestPayload] = await Promise.all([
        fetchJson(healthUrl, requestTimeoutMs),
        fetchJson(manifestUrl, requestTimeoutMs),
      ]);

      lastHealthResult = evaluateHealthPayload(healthPayload, {
        expectedRelease: config.expectedRelease,
        strict: config.strict,
      });
      lastManifestResult = evaluateReleaseManifest(manifestPayload, {
        expectedRelease: config.expectedRelease,
      });

      if (!lastHealthResult.ok) {
        attemptErrors.push(...lastHealthResult.errors);
      }
      if (!lastManifestResult.ok) {
        attemptErrors.push(...lastManifestResult.errors);
      }

      if (attemptErrors.length === 0) {
        for (const warning of lastHealthResult.warnings) {
          console.warn(`[deploy-guard] Warning: ${warning}`);
        }
        console.log(
          `[deploy-guard] Health and release manifest verified on attempt ${attempt} ` +
            `(status=${lastHealthResult.status}, releaseId=${lastManifestResult.releaseId}).`
        );
        break;
      }
    } catch (err) {
      attemptErrors.push(err instanceof Error ? err.message : String(err));
    }

    lastErrors = attemptErrors;
    console.log(
      `[deploy-guard] Attempt ${attempt} not ready yet: ${attemptErrors.join(' | ')}`
    );

    if (Date.now() + config.intervalMs > deadline) {
      break;
    }
    await sleep(config.intervalMs);
  }

  const endpointsHealthy = Boolean(lastHealthResult?.ok && lastManifestResult?.ok);
  const finalErrors = endpointsHealthy ? [] : [...lastErrors];

  if (endpointsHealthy) {
    try {
      const remainingMs = Math.max(1, deadline - Date.now());
      const requestTimeoutMs = Math.min(DEFAULT_REQUEST_TIMEOUT_MS, remainingMs);
      const htmlCheck = await verifyRootHtml(config.url, requestTimeoutMs);
      if (!htmlCheck.ok && htmlCheck.error) {
        finalErrors.push(htmlCheck.error);
      } else {
        console.log(`[deploy-guard] Root HTML verified at ${config.url}/.`);
      }
    } catch (err) {
      finalErrors.push(
        `Failed to fetch root HTML: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (finalErrors.length > 0) {
    console.error('[deploy-guard] Deployment verification failed:');
    for (const error of finalErrors) {
      console.error(`  - ${error}`);
    }

    const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim();
    if (webhookUrl) {
      await sendFailureAlert(webhookUrl, {
        url: config.url,
        expectedRelease: config.expectedRelease,
        errors: finalErrors,
      });
    }

    process.exitCode = 1;
    return;
  }

  console.log('[deploy-guard] Deployment verification succeeded.');
  process.exitCode = 0;
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  pathToFileURL(process.argv[1]).href === import.meta.url;

if (isDirectExecution) {
  runCli(process.argv.slice(2)).catch((err) => {
    console.error(
      `[deploy-guard] Fatal error: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exitCode = 1;
  });
}
