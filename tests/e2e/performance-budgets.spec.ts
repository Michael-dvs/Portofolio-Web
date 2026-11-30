import { test, expect } from '@playwright/test';

const PUBLIC_ROUTES = [
  '/',
  '/projects',
  '/projects/windexer',
  '/projects/music-wails',
  '/projects/finextract',
  '/projects/botseri',
  '/innovation',
  '/credentials',
];

const FORBIDDEN_PUBLIC_ASSET_PATTERNS = [
  /supabase\.co\/rest\/v1\//i,
  /supabase\.co\/auth\/v1\//i,
  /\/api\/admin\//i,
  /ProjectEditorForm|ImageEditorModal|MediaPickerModal|AssetPickerModal|clientUpload|admin\.css/i,
];

test.describe('Public performance, static-first & dependency isolation budgets', () => {
  test('public routes make zero Supabase DB/Auth requests and load zero CMS bundles', async ({
    page,
  }) => {
    const requestedUrls: string[] = [];
    page.on('request', (req) => requestedUrls.push(req.url()));

    for (const route of PUBLIC_ROUTES) {
      requestedUrls.length = 0;
      const response = await page.goto(route, { waitUntil: 'load' });
      expect(response?.status(), `HTTP 200 on ${route}`).toBe(200);

      for (const url of requestedUrls) {
        for (const pattern of FORBIDDEN_PUBLIC_ASSET_PATTERNS) {
          expect(url, `Forbidden runtime request on ${route}: ${url}`).not.toMatch(pattern);
        }
      }
    }
  });

  test('homepage LCP portrait is preloaded, eager, high-priority, and renders with CLS <= 0.05', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      (window as unknown as { __cls: number }).__cls = 0;
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
            if (!shift.hadRecentInput && typeof shift.value === 'number') {
              (window as unknown as { __cls: number }).__cls += shift.value;
            }
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {}
    });

    await page.goto('/', { waitUntil: 'load' });
    await page.evaluate(() => document.fonts?.ready);
    await page.waitForTimeout(200);

    // Preload tags exist in head
    const fontPreloads = await page.locator('head link[rel="preload"][as="font"]').count();
    expect(fontPreloads).toBeGreaterThanOrEqual(1);

    const imgPreloads = await page.locator('head link[rel="preload"][as="image"][fetchpriority="high"]').count();
    expect(imgPreloads).toBe(1);

    // Zero render-blocking external stylesheets
    const externalCss = await page.locator('head link[rel="stylesheet"]').count();
    expect(externalCss).toBe(0);

    // Hero portrait is eager, high-priority, and decoded
    const portrait = page.locator('img.hero__portrait');
    await expect(portrait).toBeVisible();
    await expect(portrait).toHaveAttribute('loading', 'eager');
    await expect(portrait).toHaveAttribute('fetchpriority', 'high');
    const portraitState = await portrait.evaluate((el: HTMLImageElement) => ({
      complete: el.complete,
      naturalWidth: el.naturalWidth,
      currentSrc: el.currentSrc,
    }));
    expect(portraitState.complete).toBe(true);
    expect(portraitState.naturalWidth).toBeGreaterThan(0);
    expect(portraitState.currentSrc).toMatch(/\/_astro\/.*\.(avif|webp)$/i);

    const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
    expect(cls).toBeLessThanOrEqual(0.05);
  });

  test('mobile homepage renders cleanly with CLS <= 0.05 and no horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      (window as unknown as { __cls: number }).__cls = 0;
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
            if (!shift.hadRecentInput && typeof shift.value === 'number') {
              (window as unknown as { __cls: number }).__cls += shift.value;
            }
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {}
    });

    await page.goto('/', { waitUntil: 'load' });
    await page.evaluate(() => document.fonts?.ready);
    await page.waitForTimeout(200);

    const metrics = await page.evaluate(() => ({
      cls: (window as unknown as { __cls: number }).__cls,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));

    expect(metrics.cls).toBeLessThanOrEqual(0.05);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
  });

  test('private admin routes remain uncached and non-indexable', async ({ request }) => {
    const res = await request.get('/admin/login');
    expect(res.status()).toBe(200);
    const cacheControl = res.headers()['cache-control'] || '';
    const robots = res.headers()['x-robots-tag'] || '';
    expect(cacheControl).toMatch(/no-store/i);
    expect(robots).toMatch(/noindex/i);
  });
});
