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

  test('Curated Radio Packs load cleanly on desktop and mobile with active controls and zero overflow', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);

    await page.getByRole('button', { name: /^Radio$/i }).first().click();
    await expect(page.getByRole('heading', { name: /Curated Radio Packs/i })).toBeVisible();
    await expect(page.getByText('Late Night Jazz').first()).toBeVisible();
    await expect(page.getByText('Ambient Focus').first()).toBeVisible();
    await expect(page.getByText('Tokyo FM').first()).toBeVisible();

    // Activate Tokyo FM curated pack -> surfaces active bar & Play Top Station / Shuffle / Clear
    await page.getByRole('button', { name: /Tokyo FM/i }).first().click();
    await expect(page.getByText('Active').first()).toBeVisible();
    const activeRegion = page.getByRole('region', { name: /Active Curated Pack: Tokyo FM/i });
    await expect(activeRegion).toBeVisible();
    await expect(activeRegion.getByRole('button', { name: /Play Top Station/i })).toBeVisible();
    await expect(activeRegion.getByRole('button', { name: /Shuffle/i })).toBeVisible();
    await expect(activeRegion.getByRole('button', { name: /^Clear$/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Japan Stations/i })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflow).toBe(false);

    // Clear restores cleanly
    await activeRegion.getByRole('button', { name: /^Clear$/i }).click();
    await expect(activeRegion).toBeHidden();

    // Mobile 390x844: horizontal snap rail keeps directory stations accessible & tapping a pack scrolls active controls into view
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: /Late Night Jazz/i }).first().click();
    const mobileActiveRegion = page.getByRole('region', {
      name: /Active Curated Pack: Late Night Jazz/i,
    });
    await expect(mobileActiveRegion).toBeVisible();
    await expect(mobileActiveRegion.getByRole('button', { name: /Play Top Station/i })).toBeEnabled({
      timeout: 15000,
    });

    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(mobileOverflow).toBe(false);
    expect(pageErrors).toEqual([]);
  });

  test('Podcasts Hub, Audiobooks, Audiobookshelf, speed control, and Sleep Timer QA', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);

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

    // Confirm Public Homepage offers Feature Tour directly and transitions cleanly to /listen
    const homepage = page.locator('[data-verlune-homepage="true"]');
    await expect(homepage.getByRole('button', { name: /Explore Feature Tour/i }).first()).toBeVisible();
    await dismissSplashIfVisible(page);

    // Audit Sidebar Nav: streamlined without redundant Expand (Kiosk Mode) or Tour/Splash buttons
    const sidebar = page.locator('#verlune-sidebar');
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByRole('button', { name: /Kiosk Mode/i })).toHaveCount(0);
    await expect(sidebar.getByRole('button', { name: /Product Tour/i })).toHaveCount(0);

    // Confirm sidebar toggle (via logo / Ctrl+B) cleanly expands & shows all navigation links without inner scrollbar clipping
    const sidebarToggle = sidebar.getByRole('button', { name: /Expand sidebar menu|Collapse sidebar menu/i });
    await sidebarToggle.click();
    await expect(sidebar.getByRole('button', { name: /^Listen Now$/i })).toBeVisible();
    await expect(sidebar.getByRole('button', { name: /^Settings$/i })).toBeVisible();
    const sidebarNavMetrics = await sidebar.locator('nav').evaluate((nav) => ({
      scrollHeight: nav.scrollHeight,
      clientHeight: nav.clientHeight,
      scrollWidth: nav.scrollWidth,
      clientWidth: nav.clientWidth,
    }));
    expect(sidebarNavMetrics.scrollWidth).toBeLessThanOrEqual(sidebarNavMetrics.clientWidth + 2);
    expect(sidebarNavMetrics.scrollHeight).toBeLessThanOrEqual(sidebarNavMetrics.clientHeight + 2);
    await sidebarToggle.click();

    // Open Product Tour via Command Palette (⌘K) and step through all 5 steps
    await page.keyboard.press('Control+k');
    const paletteDialog = page.getByRole('dialog', { name: /Verlune Command Palette/i });
    const paletteInput = paletteDialog.getByPlaceholder(/Jump to stations/i);
    await expect(paletteInput).toBeVisible();
    await paletteInput.fill('Walkthrough');
    await paletteDialog.getByRole('button', { name: /Interactive Product Walkthrough/i }).click();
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
    await expect(paletteInput).toBeVisible();
    await paletteInput.fill('Car Mode');
    await paletteDialog.getByRole('button', { name: /Open Car Mode/i }).click();
    await expect(page.getByRole('dialog', { name: /Car Mode/i })).toBeVisible();
    await page.getByRole('button', { name: /Exit Car Mode/i }).click();
    await expect(page.getByRole('dialog', { name: /Car Mode/i })).toBeHidden();

    // Also launch Car Mode from the 1-tap Now Playing hero trigger
    await page.getByRole('button', { name: /Open Car Mode driving controls/i }).click();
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

  test('Mobile 390x844 4-tab navigation (Home, Radio, Podcasts, Library) + Sources shortcuts have zero overflow', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);

    const mobileNav = page.getByRole('navigation', { name: /Mobile navigation/i });
    await expect(mobileNav).toBeVisible();
    await expect(mobileNav.getByRole('button')).toHaveCount(4);
    await expect(mobileNav.getByRole('button', { name: /^Sources$/i })).toHaveCount(0);

    // Quick navigation 2x2 grid includes Sources & UPnP and navigates cleanly
    const quickNav = page.getByRole('region', { name: /Quick navigation/i });
    await expect(quickNav.getByRole('button', { name: /Podcasts & Books/i })).toBeVisible();
    await quickNav.getByRole('button', { name: /Sources & UPnP/i }).click();
    await expect(page.getByRole('button', { name: /^Streaming Services$/i })).toBeVisible();

    const sourcesOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(sourcesOverflow).toBe(false);

    // Settings mobile header button shows Sources & Network Setup shortcuts
    await page.getByRole('button', { name: /Open Settings/i }).click();
    await expect(page.getByRole('region', { name: /Sources and network shortcuts/i })).toBeVisible();

    // Tap Podcasts tab on mobile dock
    await mobileNav.getByRole('button', { name: /^Podcasts$/i }).click();
    await expect(page.getByRole('heading', { name: /Podcasts & Audiobooks/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Playback speed 1\.0×/i })).toBeVisible();

    // Scroll Spoken Word Controls strip toward MobileTopBar and assert MobileTopBar stays strictly on top
    await page.evaluate(() => window.scrollTo(0, 140));
    await page.waitForTimeout(80);
    const topElementIsMobileBar = await page.evaluate(() => {
      const topEl = document.elementFromPoint(195, 26);
      return Boolean(topEl?.closest('.verlune-mobile-topbar'));
    });
    expect(topElementIsMobileBar).toBe(true);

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

  test('Car Mode renders without clipping on small Portrait (360x640) and unlocks two-column Landscape (844x390) on phones', async ({
    browser,
  }) => {
    const ANDROID_PHONE_UA =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
    const context = await browser.newContext({
      viewport: { width: 360, height: 640 },
      hasTouch: true,
      isMobile: true,
      userAgent: ANDROID_PHONE_UA,
    });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);

    // First verify Live Radio Car Mode on compact portrait (360x640) & landscape (844x390)
    const carBtn = page.getByRole('button', { name: /Open Car Mode/i }).first();
    if (!(await carBtn.isVisible().catch(() => false))) {
      const openFullPlayerBtn = page.getByRole('button', { name: /Open full player/i }).first();
      await expect(openFullPlayerBtn).toBeVisible();
      await openFullPlayerBtn.click();
    }
    await expect(carBtn).toBeVisible();
    await carBtn.click();

    const carDialog = page.getByRole('dialog', { name: /Car Mode Driving Controls/i });
    await expect(carDialog).toBeVisible();
    await expect(carDialog).toHaveAttribute('data-layout-mode', 'portrait-compact');
    await expect(carDialog.getByRole('button', { name: /Save/i })).toBeEnabled();

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(carDialog).toHaveAttribute('data-layout-mode', 'landscape-compact');
    await expect(page.locator('#verlune-portrait-lock-title')).toHaveCount(0);
    await carDialog.getByRole('button', { name: /Exit Car Mode/i }).click();
    await expect(carDialog).toBeHidden();
    await page.setViewportSize({ width: 360, height: 640 });

    // Import a local audio track so Car Mode renders non-radio progress slider & secondary strip
    const fileInput = page.locator('input[type="file"][accept*="audio"]').first();
    const wavSize = 44 + 8000;
    const wav = Buffer.alloc(wavSize);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(36 + 8000, 4);
    wav.write('WAVE', 8);
    wav.write('fmt ', 12);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(16000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(8000, 40);
    await fileInput.setInputFiles({
      name: 'Highway Horizon Car Test.wav',
      mimeType: 'audio/wav',
      buffer: wav,
    });

    // Open Mobile Now Playing -> Car Mode
    if (!(await carBtn.isVisible().catch(() => false))) {
      await page.getByRole('button', { name: /Open full player/i }).first().click();
    }
    await expect(carBtn).toBeVisible();
    await carBtn.click();

    await expect(carDialog).toBeVisible();
    await expect(carDialog).toHaveAttribute('data-layout-mode', 'portrait-compact');

    // Assert zero clipping in compact 360x640 portrait
    const portraitMetrics = await page.evaluate(() => {
      const dlg = document.querySelector('[aria-label="Car Mode Driving Controls"]');
      if (!dlg) return null;
      const header = dlg.querySelector('header')?.getBoundingClientRect();
      const artwork = dlg.querySelector('main > div > div:first-child')?.getBoundingClientRect();
      const progress = dlg.querySelector('[role="slider"]')?.getBoundingClientRect();
      const footer = dlg.querySelector('footer')?.getBoundingClientRect();
      const clippedBtns = Array.from(dlg.querySelectorAll('footer button')).filter((b) => {
        const r = b.getBoundingClientRect();
        return r.bottom > window.innerHeight + 1 || r.top < 0;
      });
      return {
        artworkClippedTop: Boolean(header && artwork && artwork.top < header.bottom - 1),
        progressClippedBottom: Boolean(footer && progress && progress.bottom > footer.top + 1),
        clippedBtnCount: clippedBtns.length,
        hasDisabledSave: Array.from(dlg.querySelectorAll('footer button')).some(
          (b) => b.textContent?.includes('Save') && (b as HTMLButtonElement).disabled
        ),
      };
    });
    expect(portraitMetrics).toEqual({
      artworkClippedTop: false,
      progressClippedBottom: false,
      clippedBtnCount: 0,
      hasDisabledSave: false,
    });

    // Rotate phone into Landscape (844x390) -> must NOT trigger Portrait View Only lock!
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('#verlune-portrait-lock-title')).toHaveCount(0);
    await expect(carDialog).toBeVisible();
    await expect(carDialog).toHaveAttribute('data-layout-mode', 'landscape-compact');

    // Assert zero clipping across header, artwork, progress bar, and footer buttons in landscape
    const landscapeMetrics = await page.evaluate(() => {
      const dlg = document.querySelector('[aria-label="Car Mode Driving Controls"]');
      if (!dlg) return null;
      const header = dlg.querySelector('header')?.getBoundingClientRect();
      const artwork = dlg.querySelector('main > div > div:first-child')?.getBoundingClientRect();
      const progress = dlg.querySelector('[role="slider"]')?.getBoundingClientRect();
      const footer = dlg.querySelector('footer')?.getBoundingClientRect();
      const clippedBtns = Array.from(dlg.querySelectorAll('button')).filter((b) => {
        const r = b.getBoundingClientRect();
        return r.bottom > window.innerHeight + 1 || r.top < 0 || r.right > window.innerWidth + 1;
      });
      return {
        twoColSideBySide: Boolean(
          dlg.querySelector('main')?.getBoundingClientRect().right! <
            (footer?.left ?? 0) + 4
        ),
        artworkClippedTop: Boolean(header && artwork && artwork.top < header.bottom - 1),
        progressClippedBottom: Boolean(progress && progress.bottom > window.innerHeight + 1),
        clippedBtnCount: clippedBtns.length,
      };
    });
    expect(landscapeMetrics).toEqual({
      twoColSideBySide: true,
      artworkClippedTop: false,
      progressClippedBottom: false,
      clippedBtnCount: 0,
    });

    // Exiting Car Mode in landscape restores normal phone portrait lock; rotating back unlocks
    await carDialog.getByRole('button', { name: /Exit Car Mode/i }).click();
    await expect(carDialog).toBeHidden();
    await expect(page.locator('#verlune-portrait-lock-title')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#verlune-portrait-lock-title')).toHaveCount(0);

    expect(pageErrors).toEqual([]);
    await context.close();
  });

  test('Mixcloud and SoundCloud APIs, SSRF validation, and Sources UI explorers pass QA on desktop and mobile', async ({
    page,
    request,
  }) => {
    // 1. Backend Mixcloud endpoints
    const mcSearch = await request.get('/api/sources/mixcloud/search?q=jazz&limit=3');
    expect(mcSearch.ok()).toBe(true);
    const mcSearchBody = await mcSearch.json();
    expect(Array.isArray(mcSearchBody.shows)).toBe(true);
    expect(mcSearchBody.shows.length).toBeGreaterThan(0);

    const mcDiscover = await request.get('/api/sources/mixcloud/discover?genre=deep-house&limit=3');
    expect(mcDiscover.ok()).toBe(true);
    const mcDiscoverBody = await mcDiscover.json();
    expect(Array.isArray(mcDiscoverBody.shows)).toBe(true);

    const mcSsrf = await request.get(
      '/api/sources/mixcloud/resolve?url=http%3A%2F%2F169.254.169.254%2Flatest'
    );
    expect(mcSsrf.status()).toBe(400);

    // 2. Backend SoundCloud curated + oEmbed URL resolver + SSRF validation
    const scCurated = await request.get('/api/sources/soundcloud/curated');
    expect(scCurated.ok()).toBe(true);
    const scCuratedBody = await scCurated.json();
    expect(Array.isArray(scCuratedBody.items)).toBe(true);
    expect(scCuratedBody.items.length).toBeGreaterThanOrEqual(4);

    const scResolve = await request.get(
      '/api/sources/soundcloud/resolve?url=https%3A%2F%2Fsoundcloud.com%2Fforss%2Fflickermood'
    );
    expect(scResolve.ok()).toBe(true);
    const scResolveBody = await scResolve.json();
    expect(scResolveBody.item?.title).toMatch(/Flickermood/i);
    expect(scResolveBody.item?.artist).toMatch(/Forss/i);

    const scLoopback = await request.get(
      '/api/sources/soundcloud/resolve?url=http%3A%2F%2F127.0.0.1%3A3000%2Fapi%2Fhealth'
    );
    expect(scLoopback.status()).toBe(400);

    const scOtherDomain = await request.get(
      '/api/sources/soundcloud/resolve?url=https%3A%2F%2Fevil.example.com%2Ffoo'
    );
    expect(scOtherDomain.status()).toBe(400);

    // 3. UI QA: Desktop Sources & Integrations
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);

    await page.getByRole('button', { name: /^Streaming$/i }).first().click();

    const mcSection = page.getByRole('region', { name: /Mixcloud DJ Mixes/i });
    const scSection = page.getByRole('region', { name: /SoundCloud URL Resolver/i });
    await expect(mcSection).toBeVisible();
    await expect(scSection).toBeVisible();

    // Verify Mixcloud loads shows & genre filter works
    await expect(mcSection.getByRole('button', { name: /Play Mixcloud show/i }).first()).toBeVisible({
      timeout: 15000,
    });
    await mcSection.getByRole('button', { name: /^Jazz$/i }).click();
    await expect(mcSection.getByText(/Popular · Jazz/i)).toBeVisible({ timeout: 15000 });

    // Verify SoundCloud curated list & URL resolver load cleanly
    await expect(scSection.getByText(/Flickermood/i).first()).toBeVisible({ timeout: 15000 });
    const scInput = scSection.getByLabel(/Paste SoundCloud track or set URL/i);
    await scInput.fill('https://soundcloud.com/tycho/tycho-awake');
    await scSection.getByRole('button', { name: /Load URL/i }).click();
    await expect(page.getByText(/Loaded SoundCloud: Awake/i)).toBeVisible({ timeout: 15000 });

    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(desktopOverflow).toBe(false);

    // 4. Mobile 390x844 Sources layout overflow check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(mobileOverflow).toBe(false);
    expect(pageErrors).toEqual([]);
  });

  test('Unified Multi-Source Favourites persist across reload and surface across Sources, Stage, Command Palette, Library & Mobile Home', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);

    // 1. Favourite a SoundCloud curated track in Sources & Streaming
    await page.getByRole('button', { name: /^Streaming$/i }).first().click();
    const scSection = page.getByRole('region', { name: /SoundCloud URL Resolver/i });
    await expect(scSection.getByText(/Flickermood/i).first()).toBeVisible({ timeout: 15000 });
    const scFavBtn = scSection
      .getByRole('button', { name: /Save Flickermood to favourites/i })
      .first();
    await scFavBtn.click();
    await expect(
      scSection.getByRole('button', { name: /Remove Flickermood from favourites/i }).first()
    ).toHaveAttribute('aria-pressed', 'true');

    // 2. Import a local WAV file and favourite it from the Desktop Listen Now Stage
    const fileInput = page.locator('input[type="file"][accept*="audio"]').first();
    const wavSize = 44 + 8000;
    const wav = Buffer.alloc(wavSize);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(36 + 8000, 4);
    wav.write('WAVE', 8);
    wav.write('fmt ', 12);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(16000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(8000, 40);
    await fileInput.setInputFiles({
      name: 'Unified Fav QA Track.wav',
      mimeType: 'audio/wav',
      buffer: wav,
    });

    // Switch to Library, open Local Album detail view, play the imported WAV track, then favourite it on Desktop Listen Now Stage
    await page.getByRole('button', { name: /^Library$/i }).first().click();
    const openAlbumBtn = page.getByRole('button', { name: /Open album Local Album/i }).first();
    await expect(openAlbumBtn).toBeVisible({ timeout: 10000 });
    await openAlbumBtn.click();
    const trackPlayBtn = page.getByRole('button', { name: /Play Unified Fav QA Track/i }).first();
    await expect(trackPlayBtn).toBeVisible({ timeout: 10000 });
    await trackPlayBtn.click();

    await page.getByRole('button', { name: /^Listen Now$/i }).first().click();
    await expect(page.getByText(/Unified Fav QA Track/i).first()).toBeVisible({
      timeout: 10000,
    });
    const stageSaveBtn = page.getByRole('button', { name: /Save to favourites/i }).first();
    await expect(stageSaveBtn).toBeVisible();
    await stageSaveBtn.click();
    await expect(
      page.getByRole('button', { name: /Remove from favourites/i }).first()
    ).toHaveAttribute('aria-pressed', 'true');

    // 3. Open Library -> Favourites filter tab and inspect saved items & sub-filters
    await page.getByRole('button', { name: /^Library$/i }).first().click();
    await page.getByRole('button', { name: /^Favourites/i }).first().click();
    const favRegion = page.getByRole('region', { name: /Unified Favourites/i });
    await expect(favRegion.getByText(/Flickermood/i).first()).toBeVisible();
    await expect(favRegion.getByText(/Unified Fav QA Track/i).first()).toBeVisible();

    // Filter down to Mixcloud & SoundCloud, then back to All Sources
    await favRegion.getByRole('button', { name: /^Mixcloud & SoundCloud/i }).click();
    await expect(favRegion.getByText(/Flickermood/i).first()).toBeVisible();
    await expect(favRegion.getByText(/Unified Fav QA Track/i)).toHaveCount(0);
    await favRegion.getByRole('button', { name: /^All Sources/i }).click();
    await expect(favRegion.getByText(/Unified Fav QA Track/i).first()).toBeVisible();

    // 4. Reload browser -> verify multi-source favourites persist cleanly without blob URLs
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);
    await page.getByRole('button', { name: /^Library$/i }).first().click();
    await page.getByRole('button', { name: /^Favourites/i }).first().click();
    const reloadedFavRegion = page.getByRole('region', { name: /Unified Favourites/i });
    await expect(reloadedFavRegion.getByText(/Flickermood/i).first()).toBeVisible();
    await expect(reloadedFavRegion.getByText(/Unified Fav QA Track/i).first()).toBeVisible();
    await expect(
      reloadedFavRegion.getByRole('button', { name: /Reconnect|Import/i }).first()
    ).toBeVisible();

    // Verify Command Palette indexes Favourites
    await page.keyboard.press('Control+k');
    const paletteDialog = page.getByRole('dialog', { name: /Verlune Command Palette/i });
    const paletteInput = paletteDialog.getByPlaceholder(/Jump to stations/i);
    await paletteInput.fill('Flickermood');
    await expect(paletteDialog.getByText('Favourites')).toBeVisible();
    await page.keyboard.press('Escape');

    // 5. Mobile 390x844 Saved Favourites rail & Library Favourites cleanup with zero overflow
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileNav = page.getByRole('navigation', { name: /Mobile navigation/i });
    await mobileNav.getByRole('button', { name: /^Home$/i }).click();
    await expect(page.getByRole('region', { name: /Saved favourites/i })).toBeVisible();
    await expect(page.getByText(/Flickermood/i).first()).toBeVisible();

    const mobileHomeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(mobileHomeOverflow).toBe(false);

    // Clean up favourites via Library
    await mobileNav.getByRole('button', { name: /^Library$/i }).click();
    await page.getByRole('button', { name: /^Favourites/i }).first().click();
    await page
      .getByRole('button', { name: /Remove Unified Fav QA Track from favourites/i })
      .first()
      .click();
    await page
      .getByRole('button', { name: /Remove Flickermood from favourites/i })
      .first()
      .click();

    const mobileLibOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(mobileLibOverflow).toBe(false);
    expect(pageErrors).toEqual([]);
  });

  test('Splash Screen replaces boot loading logo, presents marketing introduction + Continue CTA on Desktop & Mobile with zero overflow', async ({
    page,
    request,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Verify initial HTML #verlune-boot-splash no longer renders a separate loading logo <img> or wordmark SVG
    const htmlRes = await request.get('/');
    expect(htmlRes.ok()).toBe(true);
    const html = await htmlRes.text();
    const bootSplashMatch = html.match(/id="verlune-boot-splash"[\s\S]*?<\/div>/i);
    expect(bootSplashMatch).toBeTruthy();
    expect(bootSplashMatch![0]).not.toMatch(/<img/i);
    expect(bootSplashMatch![0]).not.toMatch(/<svg/i);

    // 2. Desktop 1440x900 Public Homepage with Listening Scenarios Hero Carousel, slogan, 4 capability pillars, and Start Listening CTA
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const homepage = page.locator('[data-verlune-homepage="true"]');
    await expect(homepage).toBeVisible();
    await expect(
      homepage.getByRole('heading', { name: /Built for whatever comes next\. Just listen\./i })
    ).toBeVisible();
    await expect(homepage.getByText(/01\./i)).toBeVisible();
    await expect(homepage.getByText(/04\./i)).toBeVisible();

    const heroCarousel = homepage.locator(
      '[data-verlune-home-carousel="listening-scenarios"]'
    );
    await expect(heroCarousel).toBeVisible();
    const scenarioImg = heroCarousel.locator('img').first();
    await expect(scenarioImg).toBeVisible();
    const imgLoaded = await scenarioImg.evaluate(
      (img) =>
        (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0
    );
    expect(imgLoaded).toBe(true);

    const feedbackBtn = homepage.getByRole('button', {
      name: /Report Bug|Request Feature|Feedback/i,
    }).first();
    await expect(feedbackBtn).toBeVisible();

    const wordmarkImg = homepage.locator('.verlune-logo img').first();
    await expect(wordmarkImg).toBeVisible();
    const wordmarkLoaded = await wordmarkImg.evaluate(
      (img) =>
        (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0
    );
    expect(wordmarkLoaded).toBe(true);

    const startBtn = homepage.getByRole('button', { name: /^Start Listening$/i }).first();
    await expect(startBtn).toBeVisible();
    const btnBox = await startBtn.boundingBox();
    expect(btnBox?.height).toBeGreaterThanOrEqual(42);

    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(desktopOverflow).toBe(false);

    // Site footer is present with real governance links
    const siteFooter = homepage.locator('[data-verlune-site-footer="true"]');
    await expect(siteFooter).toBeVisible();
    await expect(siteFooter.getByRole('link', { name: /Privacy Policy/i })).toBeVisible();
    await expect(siteFooter.getByRole('link', { name: /Terms of Service/i })).toBeVisible();
    await expect(siteFooter.getByRole('link', { name: /Cookies & Local Storage/i })).toBeVisible();
    await expect(siteFooter.getByRole('link', { name: /Attributions & Copyright/i })).toBeVisible();
    await expect(siteFooter.getByRole('link', { name: /Accessibility/i })).toBeVisible();

    // Clicking Start Listening navigates cleanly to /listen
    await startBtn.click();
    await expect(homepage).toBeHidden();
    expect(new URL(page.url()).pathname).toBe('/listen');
    await expect(page.getByRole('button', { name: /^Listen Now$/i }).first()).toBeVisible();

    // Command Palette can visit the Verlune Homepage at /
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: /Verlune Command Palette/i });
    await palette.getByPlaceholder(/Jump to stations/i).fill('Homepage');
    await palette.getByRole('button', { name: /Visit Verlune Homepage/i }).click();
    await expect(homepage).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');

    // 3. Mobile 390x844 thumb-zone Start Listening CTA + zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const mobileStart = homepage.getByRole('button', { name: /^Start Listening$/i }).last();
    await expect(mobileStart).toBeVisible();
    const mobileBox = await mobileStart.boundingBox();
    expect(mobileBox?.height).toBeGreaterThanOrEqual(44);
    expect(mobileBox!.y + mobileBox!.height).toBeLessThanOrEqual(845);

    const mobileHomepageOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(mobileHomepageOverflow).toBe(false);

    await mobileStart.click();
    await expect(homepage).toBeHidden();
    expect(new URL(page.url()).pathname).toBe('/listen');

    // Reloading /listen stays directly inside the player
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(homepage).toBeHidden();
    expect(pageErrors).toEqual([]);
  });

  test('Kiosk Mode and Desktop Stage deduplicate bitrate, codec, sampleRate, and bitDepth even on cached Spotify Connect tracks', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      const cachedState = {
        queue: [
          {
            id: 'spotify-better-reb-fountain',
            title: 'Better',
            artist: 'Reb Fountain',
            album: 'Water for Gasoline',
            duration: 215,
            coverUrl: '',
            palette: {
              primary: '#1DB954',
              secondary: '#062c18',
              tertiary: '#4ade80',
              glow: 'rgba(29, 185, 84, 0.44)',
            },
            source: 'spotify',
            qualityBadge: '24-BIT / 44.1KHZ FLAC · SPOTIFY CONNECT',
            sampleRate: '44.1 kHz',
            bitDepth: '24-bit',
            format: 'FLAC',
            bitrateKbps: 1411,
            selectedQualityId: 'best',
            availableQualities: [
              {
                id: 'best',
                label: 'Lossless (Spotify Connect)',
                badge: 'SPOTIFY CONNECT',
                sampleRate: '44.1 kHz',
                bitDepth: '24-bit',
                format: 'FLAC',
                bitrateKbps: 1411,
              },
              {
                id: 'high',
                label: 'Web Player High (Browser SDK)',
                badge: 'SPOTIFY WEB SDK',
                sampleRate: '44.1 kHz',
                bitDepth: '',
                format: 'AAC',
                bitrateKbps: 256,
              },
            ],
            lrcLyrics: '',
            spotifyUri: 'spotify:track:testbetter123',
          },
        ],
        currentIndex: 0,
        currentTime: 0,
        volume: 0.8,
        muted: false,
        wasPlaying: false,
        updatedAt: new Date().toISOString(),
      };
      window.localStorage.setItem('lyssnup_playback_state', JSON.stringify(cachedState));
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?skipSplash=1', { waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);

    // 1. Desktop Now Playing Stage: pill reads "SPOTIFY CONNECT" and adjacent line does NOT duplicate 24-bit / 44.1 kHz
    const qualityPill = page.getByRole('button', { name: /Change streaming quality/i });
    await expect(qualityPill).toHaveText(/SPOTIFY CONNECT/i);
    await expect(qualityPill).not.toHaveText(/24-BIT\s*\/\s*44\.1KHZ/i);

    const stageHeroText = await page.getByRole('region', { name: /^Now Playing$/i }).innerText();
    expect(stageHeroText.match(/24-bit/gi)?.length).toBe(1);
    expect(stageHeroText.match(/44\.1\s*khz/gi)?.length).toBe(1);
    expect(stageHeroText.match(/\bFLAC\b/gi)?.length).toBe(1);

    // Quality dropdown menu shows "AAC · 256 kbps · 44.1 kHz" (no duplicate 256 kbps)
    await qualityPill.click();
    await expect(page.getByText('AAC · 256 kbps · 44.1 kHz')).toBeVisible();
    await qualityPill.click();

    // 2. Kiosk Stage Modal: displays single unified spec line ("SPOTIFY CONNECT · FLAC · 24-BIT · 44.1 KHZ · 1,411 KBPS")
    await page.getByRole('button', { name: /Enter Living-Room Kiosk Mode/i }).click();
    const kioskModal = page.getByRole('dialog', { name: /Living-Room Kiosk Mode/i });
    await expect(kioskModal).toBeVisible();
    await expect(
      kioskModal.getByText('SPOTIFY CONNECT · FLAC · 24-BIT · 44.1 KHZ · 1,411 KBPS')
    ).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('Mixcloud & SoundCloud Sign In buttons open setup instructions or signed-in library tabs', async ({
    page,
    request,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Verify backend auth config & status endpoints
    const configRes = await request.get('/api/sources/auth/config');
    expect(configRes.ok()).toBe(true);
    const cfg = (await configRes.json()) as {
      mixcloud: { redirectUri: string };
      soundcloud: { redirectUri: string };
    };
    expect(cfg.mixcloud.redirectUri).toContain('/api/sources/auth/mixcloud/callback');
    expect(cfg.soundcloud.redirectUri).toContain('/api/sources/auth/soundcloud/callback');

    const statusRes = await request.get('/api/sources/auth/status');
    expect(statusRes.ok()).toBe(true);

    // 2. Navigate to Streaming view and inspect Sign In buttons & setup dialogs
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?skipSplash=1', { waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);

    await page.getByRole('button', { name: /^Streaming$/i }).first().click();
    const mcSection = page.getByRole('region', { name: /Mixcloud DJ Mixes/i });
    const scSection = page.getByRole('region', { name: /SoundCloud URL Resolver/i });

    const mcSignIn = mcSection.getByRole('button', { name: /^Sign In$/i });
    const scSignIn = scSection.getByRole('button', { name: /^Sign In$/i });
    await expect(mcSignIn).toBeVisible();
    await expect(scSignIn).toBeVisible();

    // Clicking Sign In opens the OAuth setup guide when server client secrets are unset
    await mcSignIn.click();
    const setupDialog = page.getByRole('dialog', { name: /Mixcloud Account Sign-In/i });
    if (await setupDialog.isVisible().catch(() => false)) {
      await expect(setupDialog).toContainText('MIXCLOUD_CLIENT_ID');
      await expect(setupDialog).toContainText('/api/sources/auth/mixcloud/callback');
      await setupDialog.getByRole('button', { name: /^Close$/i }).click();
      await expect(setupDialog).toBeHidden();
    }

    await scSignIn.click();
    const scSetupDialog = page.getByRole('dialog', { name: /SoundCloud Account Sign-In/i });
    if (await scSetupDialog.isVisible().catch(() => false)) {
      await expect(scSetupDialog).toContainText('SOUNDCLOUD_CLIENT_ID');
      await expect(scSetupDialog).toContainText('/api/sources/auth/soundcloud/callback');
      await scSetupDialog.getByRole('button', { name: /^Close$/i }).click();
      await expect(scSetupDialog).toBeHidden();
    }

    // 3. Simulate authenticated session status via route intercept & verify personal library tabs & Sign Out UI
    await page.route('**/api/sources/auth/status', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          mixcloud: {
            configured: true,
            redirectUri: cfg.mixcloud.redirectUri,
            developerPortalUrl: 'https://www.mixcloud.com/developers/',
            connected: true,
            user: {
              id: 'mixcloud:testdj',
              username: 'testdj',
              displayName: 'Test DJ',
              profileUrl: 'https://www.mixcloud.com/testdj/',
              avatarUrl: '',
            },
          },
          soundcloud: {
            configured: true,
            redirectUri: cfg.soundcloud.redirectUri,
            developerPortalUrl: 'https://soundcloud.com/you/apps',
            connected: true,
            user: {
              id: 'soundcloud:99',
              username: 'scproducer',
              displayName: 'SC Producer',
              profileUrl: 'https://soundcloud.com/scproducer',
              avatarUrl: '',
            },
          },
        }),
      });
    });

    await page.route('**/api/sources/auth/mixcloud/library*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          section: 'favorites',
          shows: [
            {
              id: 'mixcloud:/testdj/late-night-tape/',
              key: '/testdj/late-night-tape/',
              url: 'https://www.mixcloud.com/testdj/late-night-tape/',
              name: 'Late Night Tape',
              artist: 'Test DJ',
              artistUsername: 'testdj',
              artistUrl: 'https://www.mixcloud.com/testdj/',
              coverUrl: '',
              durationSeconds: 3200,
              playCount: 42,
              listenerCount: 10,
              tags: ['Ambient'],
              createdTime: '2026-01-01T00:00:00Z',
            },
          ],
        }),
      });
    });

    await page.route('**/api/sources/auth/soundcloud/library*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          section: 'likes',
          items: [
            {
              id: 'soundcloud:12345',
              title: 'Dawn Horizon',
              artist: 'SC Producer',
              authorUrl: 'https://soundcloud.com/scproducer',
              permalinkUrl: 'https://soundcloud.com/scproducer/dawn-horizon',
              coverUrl: '',
              description: '',
              durationSeconds: 210,
              genre: 'Electronic',
              isPlaylist: false,
            },
          ],
        }),
      });
    });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await dismissSplashIfVisible(page);
    await page.getByRole('button', { name: /^Streaming$/i }).first().click();

    await expect(mcSection.getByText(/Signed in as Test DJ \(@testdj\)/i)).toBeVisible();
    await expect(mcSection.getByRole('button', { name: /^My Favorites$/i })).toBeVisible();
    await expect(mcSection.getByRole('button', { name: /^My Feed$/i })).toBeVisible();
    await expect(mcSection.getByRole('button', { name: /^Sign Out$/i })).toBeVisible();
    await mcSection.getByRole('button', { name: /^My Favorites$/i }).click();
    await expect(mcSection.getByText('Late Night Tape')).toBeVisible();

    await expect(scSection.getByText(/Signed in as SC Producer \(@scproducer\)/i)).toBeVisible();
    await expect(scSection.getByRole('button', { name: /^Liked Tracks$/i })).toBeVisible();
    await expect(scSection.getByRole('button', { name: /^My Playlists$/i })).toBeVisible();
    await expect(scSection.getByRole('button', { name: /^Sign Out$/i })).toBeVisible();
    await scSection.getByRole('button', { name: /^Liked Tracks$/i }).click();
    await expect(scSection.getByText('Dawn Horizon')).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
