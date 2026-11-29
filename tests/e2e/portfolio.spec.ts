import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const ARTIFACT_DIR = resolve(process.cwd(), 'artifacts', 'visual-review');
mkdirSync(ARTIFACT_DIR, { recursive: true });

const PUBLISHED_ROUTES = [
  { path: '/', slug: 'home', h1: /Michael\s+Aristyo\s+Rahadiyan/i },
  { path: '/projects', slug: 'projects', h1: /^Projects$/i },
  { path: '/projects/windexer', slug: 'project-windexer', h1: /^Windexer$/i },
  { path: '/projects/botseri', slug: 'project-botseri', h1: /^Botseri$/i },
  { path: '/projects/music-wails', slug: 'project-music-wails', h1: /^Music-Wails$/i },
  { path: '/projects/finextract', slug: 'project-finextract', h1: /^FinExtract$/i },
  { path: '/innovation', slug: 'innovation', h1: /^Research and innovation$/i },
  { path: '/credentials', slug: 'credentials', h1: /^Credentials$/i },
];

const VIEWPORT_MATRIX = [320, 375, 390, 768, 1024, 1280, 1440, 1920];

test.describe('Routing, HTTP status, and no runtime errors', () => {
  for (const route of PUBLISHED_ROUTES) {
    test(`renders ${route.path} cleanly with 200 status and zero console/network errors`, async ({
      page,
    }) => {
      const consoleErrors: string[] = [];
      const failedRequests: string[] = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => consoleErrors.push(err.message));
      page.on('response', (res) => {
        if (res.status() >= 400) failedRequests.push(`${res.status()} ${res.url()}`);
      });

      const response = await page.goto(route.path, { waitUntil: 'networkidle' });
      expect(response?.status()).toBe(200);
      await expect(page.locator('h1')).toHaveText(route.h1);

      expect(consoleErrors).toEqual([]);
      expect(failedRequests).toEqual([]);
    });
  }

  for (const gatedPath of [
    '/projects/ai-agentic-sre',
    '/innovation/connexts-ai-network-guard',
    '/notes',
    '/nonexistent-slug',
  ]) {
    test(`returns real HTTP 404 for ${gatedPath}`, async ({ page }) => {
      const response = await page.goto(gatedPath, { waitUntil: 'networkidle' });
      expect(response?.status()).toBe(404);
      await expect(page.locator('h1')).toHaveText(/Page not found\./i);
      await expect(page.locator('a[href="/"]').first()).toBeVisible();
    });
  }
});

test.describe('Navigation, keyboard, and interactive behaviors', () => {
  test('desktop Showcase dropdown opens, navigates, and closes on Escape with focus return', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });

    const trigger = page.locator('[data-disclosure-trigger]');
    const panel = page.locator('#showcase-menu');

    await expect(panel).toBeHidden();
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(panel).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();

    // Open and navigate to All Projects
    await trigger.click();
    await page.screenshot({ path: resolve(ARTIFACT_DIR, 'desktop-1440-showcase-open.png') });
    await panel.getByRole('link', { name: 'All Projects' }).click();
    await expect(page).toHaveURL(/\/projects$/);
  });

  test('cross-page Experience anchor navigation works from /projects', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/projects', { waitUntil: 'networkidle' });
    await page.locator('.desktop-nav a[href="/#experience"]').click();
    await expect(page).toHaveURL(/\/#experience$/);
    await expect(page.locator('#experience')).toBeInViewport();
  });

  test('mobile menu opens, shows all links, and closes on Escape', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'networkidle' });

    const menuBtn = page.locator('[data-mobile-trigger]');
    const menuPanel = page.locator('#mobile-nav-panel');

    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    await expect(menuPanel).toBeVisible();
    await page.screenshot({ path: resolve(ARTIFACT_DIR, 'mobile-390-menu-open.png') });

    await page.keyboard.press('Escape');
    await expect(menuPanel).toBeHidden();
    await expect(menuBtn).toBeFocused();
  });

  test('project archive renders all four published projects directly and navigates to detail pages', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/projects', { waitUntil: 'networkidle' });

    const cards = page.locator('[data-project-card]');
    await expect(cards).toHaveCount(4);

    for (const slug of ['windexer', 'botseri', 'music-wails', 'finextract']) {
      await expect(page.locator(`[data-project-card="${slug}"]`)).toBeVisible();
    }

    await page.locator('[data-project-card="windexer"] a[href="/projects/windexer"]').click();
    await expect(page).toHaveURL(/\/projects\/windexer$/);
    await expect(page.locator('h1')).toHaveText('Windexer');
  });

  test('media lightbox opens from LePKom photo, navigates gallery, zooms, and restores focus on Escape', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });

    const firstTrigger = page.locator('[data-lightbox-group="experience-lepkom"]').first();
    await firstTrigger.scrollIntoViewIfNeeded();
    await firstTrigger.click();

    const dialog = page.locator('#media-lightbox');
    await expect(dialog).toBeVisible();
    await expect(page.locator('[data-lightbox-counter]')).toHaveText('1 / 2');

    await page.locator('[data-lightbox-next]').click();
    await expect(page.locator('[data-lightbox-counter]')).toHaveText('2 / 2');

    await page.locator('[data-lightbox-zoom-in]').click();
    await expect(page.locator('[data-lightbox-zoom-label]')).toHaveText('150%');

    await page.screenshot({ path: resolve(ARTIFACT_DIR, 'desktop-1440-lightbox-open.png') });

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(firstTrigger).toBeFocused();
  });

  test('renders distinct Hugging Face icon, institution marks, and SVG technology icons', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });

    const githubPath = await page
      .locator('.hero a[aria-label*="GitHub"] svg path')
      .first()
      .getAttribute('d');
    const hfPath = await page
      .locator('.hero a[aria-label*="Hugging Face"] svg path')
      .first()
      .getAttribute('d');
    expect(githubPath).toBeTruthy();
    expect(hfPath).toBeTruthy();
    expect(hfPath).not.toBe(githubPath);

    // Technical skills render unified SVG icons (brand + functional) with evidence below
    const techItems = page.locator('#expertise .tech-item');
    expect(await techItems.count()).toBe(27);
    const missingSvgs = await page
      .locator('#expertise .tech-item')
      .evaluateAll((els) => els.filter((el) => !el.querySelector('svg.tech-svg')).length);
    expect(missingSvgs).toBe(0);
    await expect(page.locator('#expertise .skill-concepts')).toHaveCount(0);

    const backendEvidenceText = await page
      .locator('#expertise .skill-group')
      .first()
      .locator('.skill-group__evidence')
      .innerText();
    expect(backendEvidenceText).toBe('Used in Music-Wails, Windexer, Botseri');

    // Windexer lead intro has shared metadata row above top-aligned title & description
    const windexerAlignment = await page.evaluate(() => {
      const meta = document.querySelector('.work-lead__meta')?.getBoundingClientRect();
      const title = document.querySelector('.work-lead__title')?.getBoundingClientRect();
      const desc = document.querySelector('.work-lead__details .work-desc')?.getBoundingClientRect();
      return meta && title && desc
        ? {
            metaAboveTitle: meta.bottom <= title.top,
            titleDescTopDelta: Math.abs(title.top - desc.top),
          }
        : null;
    });
    expect(windexerAlignment).not.toBeNull();
    expect(windexerAlignment?.metaAboveTitle).toBe(true);
    expect(windexerAlignment?.titleDescTopDelta ?? 99).toBeLessThanOrEqual(8);

    await expect(page.locator('#about h2')).toHaveText('About me');
    await expect(page.locator('#contact h2')).toHaveText('Get in touch');
  });
});

test.describe('Responsive reflow, 200% zoom, and WCAG 2.2 AA axe checks', () => {
  test('zero horizontal overflow across full viewport matrix on homepage and key subpages on mobile', async ({
    page,
  }) => {
    for (const width of VIEWPORT_MATRIX) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/', { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflow, `Horizontal overflow detected on / at ${width}px`).toBe(false);
    }

    for (const path of ['/projects', '/projects/windexer', '/projects/botseri', '/projects/finextract']) {
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(path, { waitUntil: 'networkidle' });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth
        );
        expect(overflow, `Horizontal overflow detected on ${path} at ${width}px`).toBe(false);
      }
    }
  });

  test('passes axe WCAG 2.0/2.1/2.2 AA across all published routes', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const route of PUBLISHED_ROUTES) {
      await page.goto(route.path, { waitUntil: 'networkidle' });
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(results.violations, `Axe violations on ${route.path}`).toEqual([]);
    }
  });
});

async function loadAllImages(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll('img'));
    for (const img of imgs) {
      img.scrollIntoView({ behavior: 'instant', block: 'center' });
      await new Promise((r) => setTimeout(r, 80));
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await Promise.all(
      imgs.map(
        (img) =>
          img.complete ||
          new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
          })
      )
    );
  });
}

test.describe('Visual self-review screenshot captures', () => {
  test('captures desktop 1440px and mobile 390px screenshots for all routes', async ({ page }) => {
    // Desktop 1440px
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const route of PUBLISHED_ROUTES) {
      await page.goto(route.path, { waitUntil: 'networkidle' });
      await loadAllImages(page);
      const brokenImages = await page.evaluate(() =>
        Array.from(document.querySelectorAll('img'))
          .filter((img) => img.hasAttribute('src') && (!img.complete || img.naturalWidth === 0))
          .map((img) => img.src)
      );
      expect(brokenImages, `Broken images on ${route.path}`).toEqual([]);

      if (route.path === '/') {
        await page.screenshot({ path: resolve(ARTIFACT_DIR, 'desktop-1440-hero.png') });
      }
      await page.screenshot({
        path: resolve(ARTIFACT_DIR, `desktop-1440-${route.slug}-full.png`),
        fullPage: true,
      });
    }

    await page.goto('/not-found-check', { waitUntil: 'networkidle' });
    await page.screenshot({ path: resolve(ARTIFACT_DIR, 'desktop-1440-404.png') });

    // Mobile 390px
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of PUBLISHED_ROUTES) {
      await page.goto(route.path, { waitUntil: 'networkidle' });
      await loadAllImages(page);
      if (route.path === '/') {
        await page.screenshot({ path: resolve(ARTIFACT_DIR, 'mobile-390-hero.png') });
      }
      await page.screenshot({
        path: resolve(ARTIFACT_DIR, `mobile-390-${route.slug}-full.png`),
        fullPage: true,
      });
    }
  });

  test('applies Pure Light Frosted glass to scrolled sticky header with WCAG AA contrast over dark media', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await loadAllImages(page);

    const header = page.locator('.site-header');
    await expect(header).not.toHaveClass(/is-scrolled/);
    const topBackdrop = await header.evaluate((el) => getComputedStyle(el).backdropFilter);
    expect(topBackdrop).toBe('none');

    // Scroll so sticky header directly overlaps dark Windexer / Music-Wails screenshots
    await page.locator('.work-secondary-grid').scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      const grid = document.querySelector('.work-secondary-grid');
      if (grid) {
        const top = grid.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: top + 90, behavior: 'instant' });
      }
    });
    await expect(header).toHaveClass(/is-scrolled/);
    await page.waitForTimeout(250);

    const headerStyles = await header.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        backgroundColor: cs.backgroundColor,
        backdropFilter: cs.backdropFilter,
      };
    });
    expect(headerStyles.backdropFilter).toContain('blur(20px)');
    expect(headerStyles.backgroundColor).toMatch(/rgba\(255,\s*255,\s*255,\s*0\.86\)/);

    await page.screenshot({ path: resolve(ARTIFACT_DIR, 'desktop-1440-header-scrolled.png') });

    // Verify open Showcase dropdown + scrolled frosted header pass WCAG 2.2 AA
    await page.locator('[data-disclosure-trigger]').click();
    const panelBackdrop = await page
      .locator('#showcase-menu')
      .evaluate((el) => getComputedStyle(el).backdropFilter);
    expect(panelBackdrop).toContain('blur(22px)');
    await page.screenshot({ path: resolve(ARTIFACT_DIR, 'desktop-1440-header-scrolled-dropdown.png') });

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test('falls back to solid surface when prefers-reduced-transparency is enabled', async ({
    page,
    context,
  }) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });

    await page.evaluate(() => window.scrollTo({ top: 600, behavior: 'instant' }));
    const header = page.locator('.site-header');
    await expect(header).toHaveClass(/is-scrolled/);
    const reducedStyles = await header.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        backgroundColor: cs.backgroundColor,
        backdropFilter: cs.backdropFilter,
      };
    });
    expect(reducedStyles.backdropFilter).toBe('none');
    expect(reducedStyles.backgroundColor).toMatch(/rgb\(255,\s*255,\s*255\)/);
  });

  test('supports 200% text zoom without horizontal overflow and honors reduced motion', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/', { waitUntil: 'networkidle' });

    const reducedMotionHero = await page.evaluate(() => {
      const driftLayers = Array.from(document.querySelectorAll('.hero__arc-drift'));
      return driftLayers.map((el) => {
        const cs = getComputedStyle(el);
        return { animationName: cs.animationName, transform: cs.transform };
      });
    });
    expect(reducedMotionHero).toHaveLength(2);
    for (const layer of reducedMotionHero) {
      expect(layer.animationName).toBe('none');
      expect(layer.transform).toBe('none');
    }

    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    const overflowAt200 = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflowAt200, 'Horizontal overflow at 200% zoom').toBe(false);
  });

  test('pauses hero ambient gradient animation when scrolled outside viewport', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });

    const hero = page.locator('[data-hero-ambient]');
    const driftLayer = page.locator('.hero__arc-drift--indigo');

    await expect(hero).not.toHaveClass(/is-offscreen/);
    const runningState = await driftLayer.evaluate((el) => getComputedStyle(el).animationPlayState);
    expect(runningState).toBe('running');

    await page.evaluate(() => window.scrollTo(0, 1400));
    await expect(hero).toHaveClass(/is-offscreen/);
    const pausedState = await driftLayer.evaluate((el) => getComputedStyle(el).animationPlayState);
    expect(pausedState).toBe('paused');
  });
});
