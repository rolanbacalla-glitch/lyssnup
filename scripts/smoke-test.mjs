import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const requireBrowser = process.argv.includes('--require-browser');
const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const port = Number(process.env.SMOKE_PORT || 4173);
const baseUrl = `http://127.0.0.1:${port}`;

function assertDistArtifacts() {
  const requiredFiles = [
    'index.html',
    'release-manifest.json',
    'sw.js',
    'boot-recovery.js',
  ];
  for (const rel of requiredFiles) {
    const full = path.join(distDir, rel);
    assert.ok(fs.existsSync(full), `Missing build artifact: dist/${rel}`);
  }

  const manifestRaw = fs.readFileSync(path.join(distDir, 'release-manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);
  assert.ok(
    typeof manifest.releaseId === 'string' && manifest.releaseId.length >= 8,
    'release-manifest.json missing valid releaseId'
  );
  assert.ok(Array.isArray(manifest.assets) && manifest.assets.length > 0, 'release-manifest.json assets empty');

  for (const assetPath of manifest.assets) {
    if (assetPath === '/') continue;
    const diskPath = path.join(distDir, assetPath.replace(/^\/+/, ''));
    assert.ok(fs.existsSync(diskPath), `Manifest asset missing from dist: ${assetPath}`);
  }

  const html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  assert.ok(
    html.includes(`name="verlune-release" content="${manifest.releaseId}"`),
    'dist/index.html missing matching verlune-release meta tag'
  );

  return manifest;
}

async function waitForServerHealth(expectedReleaseId, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        const json = await res.json();
        assert.equal(json.ok, true, '/api/health ok must be true');
        assert.equal(json.releaseId, expectedReleaseId, '/api/health releaseId mismatch');
        return json;
      }
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for /api/health: ${lastError?.message || 'unknown error'}`);
}

async function runBrowserSmoke(manifest) {
  let playwrightMod = null;
  try {
    playwrightMod = await import('playwright');
  } catch {
    if (requireBrowser) {
      throw new Error('Playwright is required for --require-browser smoke verification');
    }
    console.log('[smoke] Playwright not installed locally; skipping headless browser check.');
    return;
  }

  const browser = await playwrightMod.chromium.launch({ headless: true });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message || String(err)));

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForFunction(() => window.__VERLUNE_APP_MOUNTED__ === true, null, {
      timeout: 12000,
    });

    const rescueVisible = await page.locator('#verlune-boot-rescue').count();
    assert.equal(rescueVisible, 0, 'Boot rescue overlay appeared during clean startup');

    const rootChildren = await page.evaluate(() => document.getElementById('root')?.childElementCount || 0);
    assert.ok(rootChildren > 0, '#root rendered no child elements');

    const pageReleaseId = await page.evaluate(
      () => document.querySelector('meta[name="verlune-release"]')?.getAttribute('content') || ''
    );
    assert.equal(pageReleaseId, manifest.releaseId, 'Loaded page releaseId mismatch');
    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.join(' | ')}`);
    console.log(`[smoke] Browser boot check passed for release ${manifest.releaseId}`);
  } finally {
    await browser.close();
  }
}

async function main() {
  const manifest = assertDistArtifacts();
  console.log(`[smoke] Verified dist/ and release-manifest.json (${manifest.releaseId})`);

  const serverProc = spawn('node', ['server.ts'], {
    cwd: rootDir,
    env: { ...process.env, NODE_ENV: 'production', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverLogs = '';
  serverProc.stdout.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });
  serverProc.stderr.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });

  try {
    await waitForServerHealth(manifest.releaseId);
    const htmlRes = await fetch(baseUrl);
    assert.equal(htmlRes.status, 200, 'GET / did not return 200');
    const html = await htmlRes.text();
    assert.ok(html.includes(manifest.releaseId), 'Served HTML missing releaseId meta tag');
    console.log('[smoke] Server /api/health and HTML serving passed');

    await runBrowserSmoke(manifest);
  } catch (err) {
    console.error('[smoke] Server output:\n' + serverLogs);
    throw err;
  } finally {
    serverProc.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('[smoke] FAILED:', err);
  process.exit(1);
});
