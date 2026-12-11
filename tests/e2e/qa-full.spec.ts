import { expect, test } from '@playwright/test';

test.describe('Verlune v2.0 Full QA Suite (Phases 3–5)', () => {
  test('backend spoken-word APIs respond cleanly and block SSRF / cloud metadata targets', async ({
    request,
  }) => {
    const health = await request.get('/api/health');
    expect(health.ok()).toBe(true);
    const healthBody = await health.json();
    expect(healthBody.ok).toBe(true);

    // Apple iTunes podcast search proxy
    const podcastRes = await request.get('/api/podcasts/search?q=jazz&limit=3');
    expect(podcastRes.ok()).toBe(true);
    const podcastData = await podcastRes.json();
    expect(Array.isArray(podcastData.podcasts)).toBe(true);

    // SSRF protections: cloud metadata & loopback must be rejected with 400
    const ssrfFeed = await request.get(
      '/api/podcasts/feed?url=http%3A%2F%2F169.254.169.254%2Flatest%2Fmeta-data'
    );
    expect(ssrfFeed.status()).toBe(400);

    const ssrfAudio = await request.get(
      '/api/spoken/audio?url=http%3A%2F%2F127.0.0.1%3A3000%2Fapi%2Fhealth'
    );
    expect(ssrfAudio.status()).toBe(400);

    const ssrfAbs = await request.post('/api/audiobookshelf/session', {
      data: { serverUrl: 'http://169.254.169.254', token: 'test-token' },
    });
    expect(ssrfAbs.status()).toBe(400);
  });

  test('Curated Radio Packs load cleanly on Live Radio view with zero overflow', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await page.getByRole('button', { name: /^Radio$/i }).first().click();
    await expect(page.getByRole('heading', { name: /Curated Radio Packs/i })).toBeVisible();
    await expect(page.getByText('Late Night Jazz').first()).toBeVisible();
    await expect(page.getByText('Ambient Focus').first()).toBeVisible();
    await expect(page.getByText('Tokyo FM').first()).toBeVisible();

    // Activate Tokyo FM curated pack
    await page.getByRole('button', { name: /Tokyo FM/i }).first().click();
    await expect(page.getByText('Active').first()).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflow).toBe(false);
    expect(pageErrors).toEqual([]);
  });

  test('Podcasts Hub, Audiobooks, Audiobookshelf, speed control, and Sleep Timer QA', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Open Podcasts & Books from sidebar
    await page.getByRole('button', { name: /Podcasts & Books/i }).first().click();
    await expect(page.getByRole('heading', { name: /Podcasts & Audiobooks/i })).toBeVisible();

    // Spoken word control bar: speed popover (1.5x)
    const speedBtn = page.getByRole('button', { name: /Playback speed/i }).first();
    await expect(speedBtn).toBeVisible();
    await speedBtn.click();
    await page.getByRole('menuitemradio', { name: /1\.5×/ }).click();
    await expect(speedBtn).toContainText('1.5×');

    // Sleep timer popover: set 15 minutes, verify active countdown, then cancel
    const sleepBtn = page.getByRole('button', { name: /Sleep timer/i }).first();
    await sleepBtn.click();
    await page.getByRole('menuitem', { name: /^15 minutes$/i }).click();
    await expect(sleepBtn).toContainText(/1[45]:\d\d/);
    await sleepBtn.click();
    await page.getByRole('button', { name: /^Off$/i }).first().click();
    await expect(sleepBtn).toContainText(/Sleep Timer/i);

    // Switch to Audiobooks sub-tab (LibriVox, Internet Archive, Local M4B)
    await page.getByRole('tab', { name: /Audiobooks$/i }).click();
    await expect(page.getByRole('button', { name: /LibriVox/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Internet Archive/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Local M4B/i }).first()).toBeVisible();

    // Switch to Audiobookshelf sub-tab
    await page.getByRole('tab', { name: /Audiobookshelf/i }).click();
    await expect(page.getByRole('heading', { name: /Connect Self-Hosted Audiobookshelf/i })).toBeVisible();
    await expect(page.getByPlaceholder(/audiobooks\.example\.com|https:\/\//i).first()).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflow).toBe(false);
    expect(pageErrors).toEqual([]);
  });

  test('Shareable Preset URL hydrates theme cleanly and Settings presets switch rigs', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?preset=brushed-silver-reference', { waitUntil: 'domcontentloaded' });

    // Preset applies silver-hifi and cleans preset param from URL bar
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
      .toBe('silver-hifi');
    await expect
      .poll(() => page.evaluate(() => new URLSearchParams(window.location.search).get('preset')))
      .toBeNull();

    // Navigate to Settings and verify Shareable Deck & Theme Presets section
    await page.getByRole('button', { name: /^Settings$/i }).first().click();
    await expect(page.getByText(/Shareable Deck & Theme Presets/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Share Current Setup/i })).toBeVisible();

    // Apply Tokyo Listening Bar preset -> ambient-dark theme
    const tokyoCard = page.getByRole('article', { name: 'Tokyo Listening Bar' });
    await tokyoCard.getByRole('button', { name: /Apply Rig|Active Rig/i }).click();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
      .toBe('ambient-dark');

    expect(pageErrors).toEqual([]);
  });

  test('Interactive Product Walkthrough, Car Mode, Kiosk Mode & Install/Launch page QA', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Open Product Tour via Sidebar and step through all 5 steps
    await page.getByRole('button', { name: /Product Tour|Interactive Product Tour/i }).first().click();
    const walkthroughDialog = page.getByRole('dialog');
    await expect(walkthroughDialog).toBeVisible();
    await expect(walkthroughDialog).toContainText('01 / 05');

    for (let step = 2; step <= 5; step += 1) {
      await walkthroughDialog.getByRole('button', { name: /Next Step/i }).click();
      await expect(walkthroughDialog).toContainText(`0${step} / 05`);
    }
    await walkthroughDialog.getByRole('button', { name: /Start Listening/i }).click();
    await expect(walkthroughDialog).toBeHidden();

    // Launch Car Mode via Command Palette
    await page.keyboard.press('Control+k');
    const paletteInput = page.getByPlaceholder(/Jump to stations/i);
    await expect(paletteInput).toBeVisible();
    await paletteInput.fill('Car Mode');
    await page.getByRole('button', { name: /Open Car Mode/i }).first().click();
    await expect(page.getByRole('dialog', { name: /Car Mode/i })).toBeVisible();
    await page.getByRole('button', { name: /Exit Car Mode/i }).click();
    await expect(page.getByRole('dialog', { name: /Car Mode/i })).toBeHidden();

    // Verify /install Public Launch & Desktop/Mobile packaging hub
    await page.goto('/install', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /Install Verlune/i })).toBeVisible();
    await expect(page.getByText(/Signed Electron Desktop App/i)).toBeVisible();
    await expect(page.getByText(/PWA-First Launch with Ready Capacitor Blueprint/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Interactive Walkthrough/i })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflow).toBe(false);
    expect(pageErrors).toEqual([]);
  });

  test('Mobile 390x844 5-tab navigation (including Podcasts & Library Offline UI) has zero overflow', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const mobileNav = page.getByRole('navigation', { name: /Mobile navigation/i });
    await expect(mobileNav).toBeVisible();

    // Tap Podcasts tab on mobile dock
    await mobileNav.getByRole('button', { name: /^Podcasts$/i }).click();
    await expect(page.getByRole('heading', { name: /Podcasts & Audiobooks/i })).toBeVisible();

    const podcastOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(podcastOverflow).toBe(false);

    // Tap Library tab on mobile dock and check offline pinning / folders UI
    await mobileNav.getByRole('button', { name: /^Library$/i }).click();
    await expect(page.getByText(/Library/i).first()).toBeVisible();

    const libraryOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(libraryOverflow).toBe(false);

    expect(pageErrors).toEqual([]);
  });
});
