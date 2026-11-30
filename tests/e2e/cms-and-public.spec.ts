import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';

const SHOT_DIR = 'artifacts/cms-audit/after';
mkdirSync(SHOT_DIR, { recursive: true });

test.describe('CMS Security, Auth, CRUD, Media, Preview, Publishing & Public Regression', () => {
  test.describe.configure({ mode: 'serial' });

  test('1. Unauthenticated security gates, CSRF protection, and login/OTP edge cases', async ({
    page,
    request,
    baseURL,
  }) => {
    // Unauthenticated direct access to /admin and nested routes redirects to /admin/login with no-store & noindex
    const unauthAdmin = await request.get('/admin', { maxRedirects: 0 });
    expect(unauthAdmin.status()).toBe(302);
    expect(unauthAdmin.headers()['location']).toContain('/admin/login');
    expect(unauthAdmin.headers()['cache-control']).toContain('no-store');
    expect(unauthAdmin.headers()['x-robots-tag']).toContain('noindex');

    const unauthNested = await request.get('/admin/projects', { maxRedirects: 0 });
    expect(unauthNested.status()).toBe(302);
    expect(unauthNested.headers()['location']).toContain('/admin/login?next=%2Fadmin%2Fprojects');

    // Direct API calls without session return 401
    const unauthApi = await request.get('/api/admin/overview');
    expect(unauthApi.status()).toBe(401);

    const unauthWrite = await request.post('/api/admin/projects', {
      data: { title: 'Unauthorized' },
      headers: { Origin: baseURL! },
    });
    expect(unauthWrite.status()).toBe(401);

    // Cross-origin CSRF mutation rejected with 403
    const csrfRes = await request.post('/api/admin/auth/request-otp', {
      data: { email: '23.michaelaristio@gmail.com' },
      headers: { Origin: 'https://evil-attacker.example' },
    });
    expect(csrfRes.status()).toBe(403);

    // Load login page & capture screenshot
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin/login', { waitUntil: 'networkidle' });
    await page.screenshot({ path: `${SHOT_DIR}/01-login-desktop.png`, fullPage: true });

    // Accessibility check on login page
    const loginAxe = await new AxeBuilder({ page }).analyze();
    expect(loginAxe.violations).toEqual([]);

    // Request OTP for unauthorized email -> generic message, then verify fails with 403
    await page.fill('#admin-email', 'stranger@example.com');
    await page.click('#send-code-btn');
    await expect(page.locator('#otp-verify-form')).toBeVisible();
    await page.fill('#admin-otp', '123456');
    await page.click('#verify-code-btn');
    await expect(page.locator('#login-feedback')).toContainText(/not authorized/i);

    // Now test authorized owner email: wrong OTP -> 401, expired OTP -> 401, cooldown -> 429
    await page.goto('/admin/login', { waitUntil: 'networkidle' });
    await page.fill('#admin-email', '23.michaelaristio@gmail.com');
    await page.click('#send-code-btn');
    await expect(page.locator('#otp-verify-form')).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/02-otp-verify-desktop.png`, fullPage: true });

    // Resend immediately blocked by cooldown
    const cooldownRes = await request.post('/api/admin/auth/request-otp', {
      data: { email: '23.michaelaristio@gmail.com' },
      headers: { Origin: baseURL! },
    });
    expect(cooldownRes.status()).toBe(429);

    // Invalid OTP
    await page.fill('#admin-otp', '999999');
    await page.click('#verify-code-btn');
    await expect(page.locator('#login-feedback')).toContainText(/Invalid verification code/i);

    // Expired OTP
    await page.fill('#admin-otp', '000000');
    await page.click('#verify-code-btn');
    await expect(page.locator('#login-feedback')).toContainText(/expired/i);

    // Valid OTP logs into /admin
    await page.fill('#admin-otp', '123456');
    await page.click('#verify-code-btn');
    await page.waitForURL('**/admin');
    await expect(page.locator('h1')).toHaveText('Overview');
  });

  test('2. Full CMS desktop & mobile workflows, CRUD, media library, private preview, and publishing', async ({
    page,
    baseURL,
  }) => {
    const consoleErrors: string[] = [];
    const failedUrls: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const loc = msg.location()?.url ? ` (${msg.location().url})` : '';
        consoleErrors.push(`${msg.text()}${loc}`);
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('/api/admin/profile')) {
        failedUrls.push(`${res.status()} ${res.url()}`);
      }
    });

    // Sign in cleanly via OTP API inside browser context
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin/login', { waitUntil: 'networkidle' });
    const loginRes = await page.request.post('/api/admin/auth/verify-otp', {
      data: { email: '23.michaelaristio@gmail.com', token: '123456', next: '/admin' },
      headers: { Origin: baseURL! },
    });
    expect(loginRes.status()).toBe(200);

    // Overview
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('Overview');
    await page.screenshot({ path: `${SHOT_DIR}/03-overview-desktop.png`, fullPage: true });
    const overviewAxe = await new AxeBuilder({ page }).analyze();
    expect(overviewAxe.violations).toEqual([]);

    // Singleton profile delete forbidden (405)
    const delProfile = await page.request.delete('/api/admin/profile', {
      headers: { Origin: baseURL! },
    });
    expect(delProfile.status()).toBe(405);

    // Profile editor -> save working draft
    await page.goto('/admin/profile', { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('Profile & Homepage');
    await page.fill('#pf-aboutHeading', 'Engineering with quiet precision.');
    await page.click('#save-profile-draft-btn');
    await expect(page.locator('#profile-feedback')).toContainText(/draft saved/i);
    await page.screenshot({ path: `${SHOT_DIR}/04-profile-desktop.png`, fullPage: false });

    // Experience editor: organization grouping indicator, pre-filled institution logos, and Linked photos panel
    await page.goto('/admin/experience', { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('Experience');
    await expect(page.locator('#exp-table tbody tr', { hasText: 'Course Instructor' })).toContainText(
      'Grouped on homepage (2 roles)'
    );
    const instructorPhotoBtn = page.locator('.link-exp-photo-btn[data-source-key="EXP-INSTRUCTOR"]');
    await expect(instructorPhotoBtn).toContainText('Photos (1)');
    await instructorPhotoBtn.click();
    await expect(page.locator('#exp-photos-panel')).toBeVisible();
    await expect(page.locator('#exp-photos-grid .adm-media-card--selected')).toHaveCount(1);

    // Edit Course Instructor -> verify logo is pre-populated as gunadarma and grouping hint shows Laboratory Assistant
    await page.locator('#exp-table tbody tr', { hasText: 'Course Instructor' }).locator('.edit-exp-btn').click();
    await expect(page.locator('#exp-editor-panel')).toBeVisible();
    await expect(page.locator('#exp-logo')).toHaveValue('gunadarma');
    await expect(page.locator('#exp-group-hint')).toContainText('Laboratory Assistant');

    // Edit BNI -> verify logo is pre-populated as bni, test clearing to 'none' via dynamic logo picker -> verify hidden on /admin/preview
    const bniRow = page.locator('#exp-table tbody tr', { hasText: 'Application Support Engineer Intern' });
    await bniRow.locator('.edit-exp-btn').click();
    await expect(page.locator('#exp-logo')).toHaveValue('bni');
    await page.screenshot({ path: `${SHOT_DIR}/05-experience-desktop.png`, fullPage: true });

    await page.click('#exp-clear-logo-btn');
    await expect(page.locator('#exp-logo')).toHaveValue('none');
    await Promise.all([
      page.waitForEvent('load'),
      page.click('#save-exp-btn'),
    ]);
    await page.waitForLoadState('networkidle');
    await page.goto('/admin/preview', { waitUntil: 'networkidle' });
    await expect(page.locator('#experience .exp-org').first().locator('.brand-mark')).toHaveCount(0);

    // Open Dynamic Visual Logo Picker -> choose 'ibm' -> verify IBM brand mark renders on /admin/preview
    await page.goto('/admin/experience', { waitUntil: 'networkidle' });
    await page.locator('#exp-table tbody tr', { hasText: 'Application Support Engineer Intern' }).locator('.edit-exp-btn').click();
    await page.click('#exp-pick-logo-btn');
    await expect(page.locator('#cms-asset-picker')).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/24-logo-picker-desktop.png`, fullPage: false });
    await page.click('#cms-asset-picker [data-ap-builtin-logo="ibm"]');
    await expect(page.locator('#exp-logo')).toHaveValue('ibm');
    await Promise.all([
      page.waitForEvent('load'),
      page.click('#save-exp-btn'),
    ]);
    await page.waitForLoadState('networkidle');
    await page.goto('/admin/preview', { waitUntil: 'networkidle' });
    await expect(page.locator('#experience .exp-org').first().locator('.brand-mark--ibm')).toHaveCount(1);
    await page.evaluate(() => {
      const el = document.querySelector('#experience .exp-org');
      if (el) {
        const y = el.getBoundingClientRect().top + window.scrollY - 96;
        window.scrollTo(0, Math.max(0, y));
      }
    });
    await page.screenshot({ path: `${SHOT_DIR}/22-preview-experience-logo-changed.png`, fullPage: false });

    // Restore BNI logo back to 'bni' via visual logo picker
    await page.goto('/admin/experience', { waitUntil: 'networkidle' });
    await page.locator('#exp-table tbody tr', { hasText: 'Application Support Engineer Intern' }).locator('.edit-exp-btn').click();
    await page.click('#exp-pick-logo-btn');
    await expect(page.locator('#cms-asset-picker')).toBeVisible();
    await page.click('#cms-asset-picker [data-ap-builtin-logo="bni"]');
    await expect(page.locator('#exp-logo')).toHaveValue('bni');
    await Promise.all([
      page.waitForEvent('load'),
      page.click('#save-exp-btn'),
    ]);
    await page.waitForLoadState('networkidle');

    // Projects list + Project Case Study editor + Media Picker
    await page.goto('/admin/projects', { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('Projects & Case Studies');
    await page.screenshot({ path: `${SHOT_DIR}/06-projects-list-desktop.png`, fullPage: true });

    await page.click('a:has-text("Edit") >> nth=0');
    await page.waitForURL('**/admin/projects/**');
    await page.screenshot({ path: `${SHOT_DIR}/07-project-editor-desktop.png`, fullPage: false });

    // Open Media Picker from Project Editor
    await page.click('#pick-proj-hero');
    await expect(page.locator('#cms-media-picker')).toBeVisible();
    await expect(page.locator('#cms-media-picker .adm-media-card').first()).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/08-media-picker-desktop.png`, fullPage: false });
    await page.keyboard.press('Escape');
    await expect(page.locator('#cms-media-picker')).not.toBeVisible();

    // Technical Skills editor + Dynamic Visual Icon Picker + Custom SVG upload (Scenario A & E)
    await page.goto('/admin/skills', { waitUntil: 'networkidle' });
    await page.click('.edit-skill-btn >> nth=0');
    await expect(page.locator('#skill-editor-panel')).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/09-skills-desktop.png`, fullPage: true });

    // Add a custom technology and upload a sanitized SVG icon directly from the visual icon picker
    const currentTechs = await page.inputValue('#sk-technologies');
    await page.fill('#sk-technologies', `${currentTechs}, Kubernetes`);
    await page.locator('.pick-skill-icon-btn[data-skill="Kubernetes"]').click();
    await expect(page.locator('#cms-asset-picker')).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/25-icon-picker-desktop.png`, fullPage: false });

    // Open inline upload inside picker & verify unsafe SVG is rejected first
    await page.click('#ap-toggle-upload');
    await expect(page.locator('#ap-upload-panel')).toBeVisible();
    await page.fill('#ap-up-name', 'Unsafe Icon');
    await page.setInputFiles('#ap-up-file', {
      name: 'evil.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    });
    await page.click('#ap-up-submit');
    await expect(page.locator('#ap-up-status')).toContainText(/Unsafe SVG/i);
    // Remove the expected intentional 400 rejection of malicious SVG from failedUrls & consoleErrors trackers
    const expectedBadSvgIdx = failedUrls.findIndex((u) => u.startsWith('400 ') && u.includes('/api/admin/media'));
    if (expectedBadSvgIdx !== -1) failedUrls.splice(expectedBadSvgIdx, 1);
    const expectedBadSvgConsoleIdx = consoleErrors.findIndex((m) => m.includes('400') && m.includes('/api/admin/media'));
    if (expectedBadSvgConsoleIdx !== -1) consoleErrors.splice(expectedBadSvgConsoleIdx, 1);

    // Upload clean SVG icon for Kubernetes -> auto-selects & closes picker
    await page.fill('#ap-up-name', 'Kubernetes');
    await page.setInputFiles('#ap-up-file', {
      name: 'kubernetes.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><polygon points="12,2 21,7 21,17 12,22 3,17 3,7" fill="#326CE5"/></svg>'),
    });
    await page.click('#ap-up-submit');
    await expect(page.locator('#cms-asset-picker')).not.toBeVisible();

    await Promise.all([
      page.waitForEvent('load'),
      page.click('#save-skill-btn'),
    ]);
    await page.waitForLoadState('networkidle');

    // Verify custom uploaded SVG icon renders in /admin/preview #expertise
    await page.goto('/admin/preview', { waitUntil: 'networkidle' });
    await expect(page.locator('#expertise')).toContainText('Kubernetes');
    await expect(page.locator('#expertise .tech-item__custom-img')).toHaveCount(1);
    await page.locator('#expertise').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOT_DIR}/26-preview-custom-skill-icon.png`, fullPage: false });

    // Research & Awards + Education + Credentials
    await page.goto('/admin/innovation', { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('Research & Awards');

    await page.goto('/admin/education', { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('Education');

    await page.goto('/admin/credentials', { waitUntil: 'networkidle' });
    await page.click('.edit-cred-btn >> nth=0');
    await expect(page.locator('#cred-editor-panel')).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/10-credentials-desktop.png`, fullPage: true });

    // Media Library + Asset Registry + Adjust Appearance editor + Upload dialog + Real PNG upload
    await page.goto('/admin/media', { waitUntil: 'networkidle' });
    await page.screenshot({ path: `${SHOT_DIR}/11-media-library-desktop.png`, fullPage: true });

    // Inspect uploaded Kubernetes SVG icon -> verify Adjust Appearance & Normalization panel
    const k8sCard = page.locator('#media-library-grid .adm-media-card', { hasText: 'Kubernetes' }).first();
    await k8sCard.locator('.inspect-asset-btn').click();
    await expect(page.locator('#asset-inspect-dialog')).toBeVisible();
    await expect(page.locator('#ins-appearance-section')).toBeVisible();
    await page.locator('#ins-appearance-section').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOT_DIR}/27-appearance-editor-desktop.png`, fullPage: false });
    await page.keyboard.press('Escape');
    await expect(page.locator('#asset-inspect-dialog')).not.toBeVisible();

    await page.click('#open-upload-dialog');
    await expect(page.locator('#upload-dialog')).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/12-upload-dialog-desktop.png`, fullPage: false });

    const validPng = await sharp({
      create: { width: 160, height: 100, channels: 4, background: { r: 34, g: 57, b: 111, alpha: 1 } },
    })
      .png()
      .toBuffer();

    await page.setInputFiles('#upload-files-input', {
      name: 'cms-test-capture.png',
      mimeType: 'image/png',
      buffer: validPng,
    });
    await page.fill('#up-altText', 'Automated test screenshot capture');
    await page.click('#upload-submit-btn');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#media-library-grid')).toContainText('Automated test screenshot capture');

    // Upload a second photo and link both to KOMPRES 16 (I-CONNEXTS) to verify Selected UI + multi-photo carousel
    const uploadedAssetId1 = await page
      .locator('#media-library-grid .adm-media-card', { hasText: 'Automated test screenshot capture' })
      .first()
      .getAttribute('data-id');
    expect(uploadedAssetId1).toBeTruthy();

    const validPng2 = await sharp({
      create: { width: 160, height: 100, channels: 4, background: { r: 15, g: 118, b: 110, alpha: 1 } },
    })
      .png()
      .toBuffer();
    await page.click('#open-upload-dialog');
    await page.setInputFiles('#upload-files-input', {
      name: 'cms-test-capture-2.png',
      mimeType: 'image/png',
      buffer: validPng2,
    });
    await page.fill('#up-altText', 'Second KOMPRES competition photo');
    await page.click('#upload-submit-btn');
    await page.waitForLoadState('networkidle');
    const uploadedAssetId2 = await page
      .locator('#media-library-grid .adm-media-card', { hasText: 'Second KOMPRES competition photo' })
      .first()
      .getAttribute('data-id');
    expect(uploadedAssetId2).toBeTruthy();

    for (const assetId of [uploadedAssetId1, uploadedAssetId2]) {
      const linkRes = await page.request.post('/api/admin/media-links', {
        data: {
          assetId,
          entityType: 'innovation',
          entitySourceKey: 'I-CONNEXTS',
          purpose: 'award_photo',
        },
        headers: { Origin: baseURL! },
      });
      expect(linkRes.status()).toBe(201);
    }

    // Verify /admin/innovation shows Photos (2) + Linked photos panel + Selected badges in MediaPickerModal
    await page.goto('/admin/innovation', { waitUntil: 'networkidle' });
    const kompresPhotoBtn = page.locator('.link-inn-photo-btn[data-source-key="I-CONNEXTS"]');
    await expect(kompresPhotoBtn).toContainText('Photos (2)');
    await kompresPhotoBtn.click();
    await expect(page.locator('#inn-photos-panel')).toBeVisible();
    await expect(page.locator('#inn-photos-grid .adm-media-card--selected')).toHaveCount(2);
    await page.screenshot({ path: `${SHOT_DIR}/21-innovation-linked-photos.png`, fullPage: true });

    await page.click('#inn-add-photo-btn');
    await expect(page.locator('#cms-media-picker')).toBeVisible();
    await page.selectOption('#picker-category', 'all');
    await expect(page.locator('#cms-media-picker .adm-media-card--selected')).toHaveCount(2);
    await page.keyboard.press('Escape');

    // Private Preview renders pending profile draft AND multi-photo swipeable carousel in #awards
    await page.goto('/admin/preview', { waitUntil: 'networkidle' });
    await expect(page.locator('.cms-preview-bar')).toContainText('Private Preview');
    await expect(page.locator('#about')).toContainText('Engineering with quiet precision.');
    const carousel = page.locator('#awards [data-award-carousel]');
    await expect(carousel).toBeVisible();
    await expect(carousel.locator('[data-carousel-counter]')).toHaveText('1 / 2');
    const awardPhoto = carousel.locator('.award-feature__photo-btn img').first();
    await expect(awardPhoto).toBeVisible();
    const awardPhotoNaturalWidth = await awardPhoto.evaluate((img: HTMLImageElement) => img.naturalWidth);
    expect(awardPhotoNaturalWidth).toBeGreaterThan(0);

    await page.locator('#awards').scrollIntoViewIfNeeded();
    await carousel.locator('[data-carousel-next]').click();
    await expect(carousel.locator('[data-carousel-counter]')).toHaveText('2 / 2');
    await page.screenshot({ path: `${SHOT_DIR}/20-preview-kompres-photo.png`, fullPage: false });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${SHOT_DIR}/13-private-preview-desktop.png`, fullPage: false });

    // Publishing Center: verify pending drafts are listed (Profile + Experience + Skills), publish them, verify revision history appears
    await page.goto('/admin/publishing', { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('Publishing');
    await expect(page.locator('#pending-drafts-heading')).toContainText('3');
    await page.screenshot({ path: `${SHOT_DIR}/14-publishing-desktop.png`, fullPage: true });

    page.on('dialog', (d) => d.accept());
    await page.fill('#pub-summary', 'Playwright verified release');
    await page.click('#publish-submit-btn');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('body')).toContainText('Playwright verified release');

    // Settings & Audit Log
    await page.goto('/admin/settings', { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('Settings');
    await page.screenshot({ path: `${SHOT_DIR}/15-settings-desktop.png`, fullPage: true });

    // Mobile Ergonomics (390px) — zero horizontal overflow & working drawer
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin', { waitUntil: 'networkidle' });
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(hasOverflow).toBe(false);
    await page.screenshot({ path: `${SHOT_DIR}/16-overview-mobile-390.png`, fullPage: true });

    await page.click('#admin-menu-open');
    await expect(page.locator('#admin-sidebar')).toHaveClass(/is-open/);
    await page.waitForTimeout(260);
    await page.screenshot({ path: `${SHOT_DIR}/17-mobile-drawer-390.png`, fullPage: false });
    await page.keyboard.press('Escape');
    await expect(page.locator('#admin-sidebar')).not.toHaveClass(/is-open/);

    await page.goto('/admin/projects', { waitUntil: 'networkidle' });
    await page.screenshot({ path: `${SHOT_DIR}/18-projects-mobile-390.png`, fullPage: true });

    await page.goto('/admin/media', { waitUntil: 'networkidle' });
    await page.screenshot({ path: `${SHOT_DIR}/19-media-mobile-390.png`, fullPage: true });

    await page.goto('/admin/experience', { waitUntil: 'networkidle' });
    const expOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(expOverflow).toBe(false);
    await page.screenshot({ path: `${SHOT_DIR}/23-experience-mobile-390.png`, fullPage: true });

    // Logout terminates session and re-protects /admin
    const logoutRes = await page.request.post('/api/admin/auth/logout', {
      headers: { Origin: baseURL! },
    });
    expect(logoutRes.status()).toBe(200);
    const afterLogout = await page.request.get('/admin', { maxRedirects: 0 });
    expect(afterLogout.status()).toBe(302);

    expect(failedUrls).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('3. Public portfolio visual regression capture & zero admin leakage', async ({ page, request }) => {
    for (const vp of [
      { name: 'desktop-1440', width: 1440, height: 900 },
      { name: 'mobile-390', width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/', { waitUntil: 'networkidle' });

      // Zero /admin links anywhere in public DOM
      const adminLinks = await page.locator('a[href^="/admin"]').count();
      expect(adminLinks).toBe(0);

      // Zero horizontal overflow
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow).toBe(false);

      await page.screenshot({ path: `${SHOT_DIR}/public-home-${vp.name}.png`, fullPage: false });
      await page.screenshot({ path: `${SHOT_DIR}/public-home-${vp.name}-full.png`, fullPage: true });

      await page.goto('/projects', { waitUntil: 'networkidle' });
      expect(await page.locator('a[href^="/admin"]').count()).toBe(0);
      await page.screenshot({ path: `${SHOT_DIR}/public-projects-${vp.name}.png`, fullPage: false });
    }

    // Sitemap excludes /admin
    const sitemapRes = await request.get('/sitemap.xml');
    expect(sitemapRes.status()).toBe(200);
    const xml = await sitemapRes.text();
    expect(xml).not.toContain('/admin');

    // Real 404 on unknown route
    const notFound = await request.get('/nonexistent-route-xyz');
    expect(notFound.status()).toBe(404);
  });
});
