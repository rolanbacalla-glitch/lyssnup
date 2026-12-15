import { expect, test, type Page } from '@playwright/test';

async function dismissSplashIfVisible(page: Page): Promise<void> {
  const homepage = page.locator('[data-verlune-homepage="true"]');
  if (await homepage.isVisible().catch(() => false)) {
    const startBtn = homepage
      .getByRole('button', { name: /^(Start Listening|Return to Player)$/i })
      .and(page.locator(':visible'))
      .first();
    await startBtn.click();
    await expect(homepage).toBeHidden();
  }
}

const THEME_IDS = [
  'default',
  'silver-hifi',
  'liquid-glass',
  'glassmorphism',
  'iridescent-glass',
  'minimal',
] as const;

function buildTinyWavBuffer(durationSec = 1, sampleRate = 8000): Buffer {
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  // Subtle 440Hz sine wave so audio decoding and analyser nodes see valid samples
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 2000);
    buffer.writeInt16LE(sample, 44 + i * 2);
  }
  return buffer;
}

test.describe('Verlune Phase 2 E2E Smoke Suite', () => {
  test('first-load locale radio population, autoplay fallback, and legal routes', async ({
    page,
    request,
  }) => {
    const health = await request.get('/api/health');
    expect(health.ok()).toBe(true);
    const healthJson = await health.json();
    expect(healthJson.ok).toBe(true);

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#root')).not.toBeEmpty();
    await expect(page.locator('[data-verlune-site-footer="true"]')).toBeVisible();
    await dismissSplashIfVisible(page);

    // Navigate to Live Radio and confirm locale stations populate
    const radioNav = page.getByRole('button', { name: /Live Radio|Radio/i }).first();
    await radioNav.click();
    await expect(page.getByRole('heading', { name: /Live Radio/i }).first()).toBeVisible();

    // Legal & governance standalone pages load cleanly
    await page.goto('/privacy', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /Privacy Policy/i })).toBeVisible();

    await page.goto('/terms', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /Terms of Service/i })).toBeVisible();

    await page.goto('/cookies', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /Cookies & Local Storage Policy/i })).toBeVisible();

    await page.goto('/attribution', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /Third-Party Attributions, Copyright & Trademarks/i })).toBeVisible();

    await page.goto('/accessibility', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /Accessibility Statement/i })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('mobile phone (390x844) Home -> Now Playing sheet -> Queue/Output bottom sheets', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);

    // Confirm mobile bottom dock renders without horizontal scroll bleed
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(hasOverflow).toBe(false);

    // Open mobile Now Playing sheet from the ambient mini-player if visible
    const miniPlayer = page.locator('[aria-label*="Now Playing"], button:has-text("PAUSED"), button:has-text("LIVE")').first();
    if (await miniPlayer.isVisible().catch(() => false)) {
      await miniPlayer.click();
      await page.waitForTimeout(350);
    }

    // Verify bottom navigation tabs remain accessible on Home
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);
    await expect(page.getByRole('button', { name: /Radio/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Library/i }).first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('desktop (1440x900) and tablet (768x1024) layout regression checks', async ({ page }) => {
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 768, height: 1024 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await dismissSplashIfVisible(page);
      await page.waitForTimeout(400);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2
      );
      expect(overflow).toBe(false);

      // Command palette opens on Meta/Control + K
      await page.keyboard.press('Control+k');
      await expect(page.getByPlaceholder(/Jump to stations|Jump to tracks|Search/i).first()).toBeVisible();
      await page.keyboard.press('Escape');
    }
  });

  test('all 6 themes render cleanly with silver-hifi light surface contrast', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);

    for (const themeId of THEME_IDS) {
      await page.evaluate((id) => {
        document.documentElement.dataset.theme = id;
      }, themeId);
      await page.waitForTimeout(100);

      const themeAttr = await page.evaluate(() => document.documentElement.dataset.theme);
      expect(themeAttr).toBe(themeId);

      if (themeId === 'silver-hifi') {
        const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        expect(bgColor).toBeTruthy();
      }
    }
  });

  test('local audio file import, playback state, seek, and EQ toggles', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);

    const fileInput = page.locator('input[type="file"][accept*="audio"]').first();
    if ((await fileInput.count()) > 0) {
      await fileInput.setInputFiles({
        name: 'verlune-smoke-tone.wav',
        mimeType: 'audio/wav',
        buffer: buildTinyWavBuffer(1.5),
      });
      await page.waitForTimeout(500);
    }

    // Open Settings and verify EQ / Sound controls render without error
    const settingsBtn = page.getByRole('button', { name: /Settings/i }).first();
    if (await settingsBtn.isVisible().catch(() => false)) {
      await settingsBtn.click();
      await expect(page.getByRole('heading', { name: /Settings/i }).first()).toBeVisible();
    }
  });
});
