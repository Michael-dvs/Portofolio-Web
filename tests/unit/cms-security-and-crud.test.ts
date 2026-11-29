import { beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  sanitizeAdminNextPath,
  ExperiencePayloadSchema,
  ProfileUpdateSchema,
  ProjectPayloadSchema,
} from '@/lib/admin/validation';
import {
  detectMimeFromMagicBytes,
  validateAndProcessUpload,
} from '@/lib/admin/fileValidation';
import {
  buildPrivatePreviewContent,
  CmsHttpError,
  deleteProject,
  getOverviewData,
  getProfile,
  listProjects,
  listRevisions,
  listSlugRedirects,
  publishPendingChanges,
  restoreRevision,
  saveExperience,
  saveProfile,
  saveProject,
  type RepoContext,
} from '@/lib/admin/repository';
import {
  archiveOrDeleteMediaAsset,
  linkMediaAsset,
  listLinkedMediaForEntity,
  promoteMediaToPublic,
  reorderMediaLinks,
  unlinkMediaAsset,
  uploadPrivateMedia,
} from '@/lib/admin/mediaRepository';
import { getTestStore, resetTestStore, TEST_ADMIN_USER_ID } from '@/lib/admin/testStore';

const testCtx: RepoContext = {
  admin: {
    userId: TEST_ADMIN_USER_ID,
    email: '23.michaelaristio@gmail.com',
    role: 'owner',
    isTestMode: true,
  },
  supabase: null,
};

beforeEach(() => {
  resetTestStore();
});

describe('CMS security & input validation', () => {
  it('blocks open redirects in admin login next parameter', () => {
    expect(sanitizeAdminNextPath('/admin/projects')).toBe('/admin/projects');
    expect(sanitizeAdminNextPath('/admin/media?category=projects')).toBe('/admin/media?category=projects');
    expect(sanitizeAdminNextPath('https://evil.example/admin')).toBe('/admin');
    expect(sanitizeAdminNextPath('//evil.example/admin')).toBe('/admin');
    expect(sanitizeAdminNextPath('/admin/login?next=/admin')).toBe('/admin');
    expect(sanitizeAdminNextPath('/projects')).toBe('/admin');
  });

  it('rejects stored XSS markup and unsafe URL schemes', () => {
    const xssExp = ExperiencePayloadSchema.safeParse({
      organization: 'Acme',
      role: '<script>alert(1)</script>',
      summary: 'Valid summary',
    });
    expect(xssExp.success).toBe(false);

    const badUrl = ProjectPayloadSchema.safeParse({
      slug: 'safe-slug',
      title: 'Safe',
      headline: 'Headline',
      shortDescription: 'Summary',
      discipline: 'AI',
      categoryLabel: 'AI',
      ownership: 'Independent',
      stack: ['Go'],
      repositoryUrl: 'javascript:alert(1)',
    });
    expect(badUrl.success).toBe(false);

    const badProfile = ProfileUpdateSchema.safeParse({
      fullName: 'Michael',
      wordmark: 'Michael-dvs',
      headline: 'Software Engineering',
      heroEyebrow: "I'm",
      heroBio: '<img src=x onerror=alert(1)>',
      aboutHeading: 'About',
      aboutParagraphs: ['Hello'],
      education: {
        institution: 'UG',
        degree: 'BS',
        period: '2023-2027',
        gpa: '3.87',
        researchTitle: 'Windexer',
        researchProjectSlug: null,
      },
      pathwaySummary: {
        pathwayKey: 'ds',
        title: 'DS',
        issuer: 'UG',
        completion: '6',
        summary: 'Summary',
      },
      contact: {
        heading: 'Contact',
        invitation: 'Hello',
        email: '23.michaelaristio@gmail.com',
        location: 'Jakarta',
      },
      verifiedSocialLinks: [{ platform: 'github', label: 'GitHub', url: 'https://github.com/Michael-dvs' }],
      seo: { title: 'Title', description: 'Desc' },
      sectionVisibility: {},
    });
    expect(badProfile.success).toBe(false);
  });

  it('validates binary magic bytes, strips image metadata, and rejects SVG/spoofed/oversized files', async () => {
    // Reject SVG even if renamed to .png
    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    await expect(
      validateAndProcessUpload(svgBuf, 'malicious.png', 'image/png')
    ).rejects.toThrow(/SVG|not permitted/i);

    // Reject plain text / executable spoofed as JPEG
    const fakeJpg = Buffer.from('MZ\x90\x00\x03\x00\x00\x00not a real jpeg file');
    expect(detectMimeFromMagicBytes(fakeJpg)).toBeNull();
    await expect(
      validateAndProcessUpload(fakeJpg, 'payload.jpg', 'image/jpeg')
    ).rejects.toThrow(/Unsupported or unrecognized/i);

    // Accept real PNG buffer & verify dimensions/checksum
    const pngBuf = await sharp({
      create: { width: 64, height: 48, channels: 4, background: { r: 34, g: 57, b: 111, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const valid = await validateAndProcessUpload(pngBuf, 'Screenshot (1).PNG', 'image/png');
    expect(valid.detectedMime).toBe('image/png');
    expect(valid.width).toBe(64);
    expect(valid.height).toBe(48);
    expect(valid.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(valid.safeFilename).toBe('screenshot-1.png');

    // Reject MIME mismatch (PNG bytes declared as PDF)
    await expect(
      validateAndProcessUpload(pngBuf, 'fake.pdf', 'application/pdf')
    ).rejects.toThrow(/does not match declared MIME/i);

    // Reject oversized buffer
    await expect(
      validateAndProcessUpload(pngBuf, 'small.png', 'image/png', 10)
    ).rejects.toThrow(/size limit/i);

    // Accept real PDF header
    const pdfBuf = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF');
    const validPdf = await validateAndProcessUpload(pdfBuf, 'Certificate #1.pdf', 'application/pdf');
    expect(validPdf.detectedMime).toBe('application/pdf');
    expect(validPdf.isImage).toBe(false);
  });
});

describe('CMS draft isolation, concurrency, media integrity, and publishing', () => {
  it('saves published project edits into a private working draft without altering live row and enforces optimistic concurrency', async () => {
    const { items } = await listProjects(testCtx);
    const windexer = items.find((p) => p.slug === 'windexer')!;
    expect(windexer.editorial_state).toBe('published');

    // Editing a published project saves a working draft while keeping live headline unchanged
    const saved = await saveProject(testCtx, {
      id: windexer.id,
      slug: windexer.slug,
      title: windexer.title,
      headline: 'Updated draft headline for preview only',
      shortDescription: windexer.short_description,
      discipline: windexer.discipline,
      categoryLabel: windexer.category_label,
      ownership: windexer.ownership,
      lifecycleLabel: windexer.lifecycle_label,
      stack: windexer.stack,
      repositoryUrl: windexer.repository_url,
      featuredRank: windexer.featured_rank,
      sortOrder: windexer.sort_order,
      editorialState: 'published',
      expectedVersion: windexer.version,
      saveMode: 'draft',
    });

    expect(saved.draft).not.toBeNull();
    expect(saved.project.headline).not.toBe('Updated draft headline for preview only');

    // Private preview overlays the working draft
    const preview = await buildPrivatePreviewContent(testCtx);
    const previewWin = preview.content.projects.find((p) => p.slug === 'windexer')!;
    expect(previewWin.headline).toBe('Updated draft headline for preview only');
    expect(preview.pendingDraftCount).toBe(1);

    // Optimistic concurrency rejects stale version
    await expect(
      saveProject(testCtx, {
        id: windexer.id,
        slug: windexer.slug,
        title: windexer.title,
        headline: 'Stale write',
        shortDescription: windexer.short_description,
        discipline: windexer.discipline,
        categoryLabel: windexer.category_label,
        ownership: windexer.ownership,
        stack: windexer.stack,
        editorialState: 'published',
        expectedVersion: 99,
        saveMode: 'draft',
      })
    ).rejects.toThrow(CmsHttpError);
  });

  it('requires explicit redirect strategy when changing a published slug and creates redirect on publish', async () => {
    const { items } = await listProjects(testCtx);
    const botseri = items.find((p) => p.slug === 'botseri')!;

    // Missing slugChangeStrategy is rejected
    await expect(
      saveProject(testCtx, {
        id: botseri.id,
        slug: 'botseri-assistant',
        title: botseri.title,
        headline: botseri.headline,
        shortDescription: botseri.short_description,
        discipline: botseri.discipline,
        categoryLabel: botseri.category_label,
        ownership: botseri.ownership,
        stack: botseri.stack,
        editorialState: 'published',
        expectedVersion: botseri.version,
        saveMode: 'draft',
      })
    ).rejects.toThrow(/redirect or removal strategy/i);

    // Providing slugChangeStrategy: 'redirect' succeeds and creates 301 upon publish
    await saveProject(testCtx, {
      id: botseri.id,
      slug: 'botseri-assistant',
      title: botseri.title,
      headline: botseri.headline,
      shortDescription: botseri.short_description,
      discipline: botseri.discipline,
      categoryLabel: botseri.category_label,
      ownership: botseri.ownership,
      stack: botseri.stack,
      editorialState: 'published',
      slugChangeStrategy: 'redirect',
      expectedVersion: botseri.version,
      saveMode: 'draft',
    });

    const run = await publishPendingChanges(testCtx, { summary: 'Rename botseri slug' });
    expect(run.status).toBe('published');
    expect(run.published_items_count).toBe(1);

    const redirects = await listSlugRedirects(testCtx);
    expect(redirects.some((r) => r.old_path === '/projects/botseri' && r.new_path === '/projects/botseri-assistant')).toBe(true);
  });

  it('handles failed publication honestly and supports revision snapshot recovery', async () => {
    const { live } = await getProfile(testCtx);
    const originalHeading = live.about_heading;

    await saveProfile(testCtx, {
      fullName: live.full_name,
      wordmark: live.wordmark,
      headline: live.headline,
      heroEyebrow: live.hero_eyebrow,
      heroBio: live.hero_bio,
      aboutHeading: 'Revised about heading',
      aboutParagraphs: live.about_paragraphs,
      education: live.education,
      pathwaySummary: live.pathway_summary,
      contact: live.contact,
      verifiedSocialLinks: live.verified_social_links,
      seo: live.seo,
      sectionVisibility: live.section_visibility,
      expectedVersion: live.version,
      saveMode: 'draft',
    });

    // Simulate Vercel deploy hook failure
    getTestStore().simulateDeployFailure = true;
    const failedRun = await publishPendingChanges(testCtx, { summary: 'Test failure' });
    expect(failedRun.status).toBe('failed');
    expect(failedRun.error_message).toMatch(/503/);

    // Verify revision snapshot was captured and can be restored back into a draft
    const revisions = await listRevisions(testCtx);
    const profileRev = revisions.find((r) => r.entity_type === 'profile');
    expect(profileRev).toBeDefined();

    await restoreRevision(testCtx, profileRev!.id);
    const afterRestore = await getProfile(testCtx);
    expect(afterRestore.draft).not.toBeNull();
    expect((afterRestore.draft!.payload as { about_heading?: string }).about_heading).toBe(originalHeading);
  });

  it('enforces private-by-default media upload, promotion to public, and deletion protection on referenced assets', async () => {
    const pngBuf = await sharp({
      create: { width: 120, height: 80, channels: 4, background: { r: 24, g: 26, b: 31, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const uploaded = await uploadPrivateMedia(testCtx, {
      fileBuffer: pngBuf,
      originalFilename: 'demo-shot.png',
      claimedMime: 'image/png',
      category: 'projects',
      kind: 'project_image',
      altText: 'Demo screenshot for verification',
      caption: 'Verification capture',
    });

    expect(uploaded.storage_visibility).toBe('private');
    expect(uploaded.approval_state).toBe('pending');
    expect(uploaded.bucket).toBe('portfolio-private');

    // Link to project -> deletion must be blocked (409 ASSET_IN_USE)
    const link = await linkMediaAsset(testCtx, {
      assetId: uploaded.id,
      entityType: 'project',
      entitySourceKey: 'P-WIN',
      purpose: 'gallery',
      sortOrder: 1,
    });

    await expect(
      archiveOrDeleteMediaAsset(testCtx, uploaded.id, 'delete')
    ).rejects.toThrow(/currently referenced/i);

    // Promote to public
    const promoted = await promoteMediaToPublic(testCtx, uploaded.id);
    expect(promoted.storage_visibility).toBe('public');
    expect(promoted.approval_state).toBe('approved');
    expect(promoted.public_bucket).toBe('portfolio-public');

    // Unlink -> deletion now succeeds cleanly
    await unlinkMediaAsset(testCtx, link.id);
    const deleted = await archiveOrDeleteMediaAsset(testCtx, uploaded.id, 'delete');
    expect(deleted.removed).toBe(true);
  });

  it('creates experience, archives projects, and computes real overview counts', async () => {
    await saveExperience(testCtx, {
      organization: 'Test Org',
      role: 'Systems Intern',
      periodLabel: 'Jan 2026 – Jun 2026',
      isCurrent: false,
      isSupplementary: false,
      summary: 'Built internal reliability tooling.',
      focusAreas: ['Go', 'Observability'],
      editorialState: 'draft',
      saveMode: 'draft',
    });

    const overview = await getOverviewData(testCtx);
    expect(overview.counts.publishedProjects).toBe(4);
    expect(overview.counts.draftRecords).toBeGreaterThanOrEqual(2);

    const { items } = await listProjects(testCtx);
    const sre = items.find((p) => p.slug === 'ai-agentic-sre')!;
    await deleteProject(testCtx, sre.id, 'archive');
    const updated = await listProjects(testCtx);
    expect(updated.items.find((p) => p.id === sre.id)?.editorial_state).toBe('archived');
  });

  it('supports unlimited multi-photo linking with auto sort_order and reordering', async () => {
    const pngA = await sharp({
      create: { width: 100, height: 75, channels: 4, background: { r: 34, g: 57, b: 111, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const pngB = await sharp({
      create: { width: 100, height: 75, channels: 4, background: { r: 16, g: 120, b: 84, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const assetA = await uploadPrivateMedia(testCtx, {
      fileBuffer: pngA,
      originalFilename: 'kompres-1.png',
      claimedMime: 'image/png',
      category: 'research',
      kind: 'innovation_photo',
      altText: 'KOMPRES award photo 1',
    });
    const assetB = await uploadPrivateMedia(testCtx, {
      fileBuffer: pngB,
      originalFilename: 'kompres-2.png',
      claimedMime: 'image/png',
      category: 'research',
      kind: 'innovation_photo',
      altText: 'KOMPRES award photo 2',
    });

    const linkA = await linkMediaAsset(testCtx, {
      assetId: assetA.id,
      entityType: 'innovation',
      entitySourceKey: 'I-CONNEXTS',
      purpose: 'award_photo',
    });
    const linkB = await linkMediaAsset(testCtx, {
      assetId: assetB.id,
      entityType: 'innovation',
      entitySourceKey: 'I-CONNEXTS',
      purpose: 'award_photo',
    });

    expect(linkA.sort_order).toBe(0);
    expect(linkB.sort_order).toBe(1);

    const beforeReorder = await listLinkedMediaForEntity(testCtx, 'innovation', 'I-CONNEXTS');
    expect(beforeReorder.map((i) => i.assetId)).toEqual([assetA.id, assetB.id]);

    await reorderMediaLinks(testCtx, {
      entityType: 'innovation',
      entitySourceKey: 'I-CONNEXTS',
      orderedLinkIds: [linkB.id, linkA.id],
    });

    const afterReorder = await listLinkedMediaForEntity(testCtx, 'innovation', 'I-CONNEXTS');
    expect(afterReorder.map((i) => i.assetId)).toEqual([assetB.id, assetA.id]);
  });
});
