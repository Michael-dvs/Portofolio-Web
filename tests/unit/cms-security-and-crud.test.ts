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
  validateAndSanitizeSvg,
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
  saveExpertise,
  saveProfile,
  saveProject,
  type RepoContext,
} from '@/lib/admin/repository';
import {
  archiveOrDeleteMediaAsset,
  linkMediaAsset,
  listLinkedMediaForEntity,
  listMediaAssets,
  promoteMediaToPublic,
  reorderMediaLinks,
  reprocessMediaAsset,
  unlinkMediaAsset,
  updateAssetAppearance,
  uploadPrivateMedia,
} from '@/lib/admin/mediaRepository';
import { normalizeLogoOrIconAsset } from '@/lib/admin/assetNormalization';
import { computeOpticalBox } from '@/lib/content/opticalSizing';
import {
  groupPrimaryExperiences,
  normalizeOrganizationKey,
  resolveGroupInstitutionLogo,
} from '@/lib/content/experienceGrouping';
import type { Experience, PublicAsset } from '@/lib/content/schema';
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

  it('groups experience roles by normalized organization and resolves built-in, custom, or none logos strictly from CMS state', () => {
    const baseRole: Experience = {
      sourceKey: 'EXP-BNI',
      organization: 'PT Bank Negara Indonesia (Persero) Tbk. (BNI)',
      role: 'Application Support Engineer Intern',
      periodLabel: 'October 2026 – Present',
      isSupplementary: false,
      summary: 'Application support.',
      additionalNote: null,
      focusAreas: ['Monitoring'],
      relatedProjectSlug: null,
      institutionLogoKey: null,
      sortOrder: 1,
      editorialState: 'published',
    };

    const grouped = groupPrimaryExperiences([
      baseRole,
      {
        ...baseRole,
        sourceKey: 'EXP-LEPKOM-1',
        organization: 'LePKom, Universitas Gunadarma',
        role: 'Course Instructor',
        institutionLogoKey: 'gunadarma',
        sortOrder: 2,
      },
      {
        ...baseRole,
        sourceKey: 'EXP-OTHER',
        organization: 'Another Organization',
        role: 'Engineer',
        institutionLogoKey: 'ibm',
        sortOrder: 3,
      },
      {
        ...baseRole,
        sourceKey: 'EXP-LEPKOM-2',
        organization: '  lepkom,   universitas gunadarma ',
        role: 'Laboratory Assistant',
        institutionLogoKey: 'gunadarma',
        sortOrder: 4,
      },
      {
        ...baseRole,
        sourceKey: 'EXP-SUPP',
        organization: 'Freelance',
        role: 'Consultant',
        isSupplementary: true,
        sortOrder: 5,
      },
    ]);

    expect(grouped).toHaveLength(3);
    expect(normalizeOrganizationKey(grouped[1]!.organization)).toBe('lepkom, universitas gunadarma');
    expect(grouped[1]!.roles.map((r) => r.sourceKey)).toEqual(['EXP-LEPKOM-1', 'EXP-LEPKOM-2']);

    // Explicitly 'none' or null hides logo even when organization name says BNI
    expect(resolveGroupInstitutionLogo(grouped[0]!, [])).toEqual({ kind: 'none' });
    expect(
      resolveGroupInstitutionLogo(
        {
          ...grouped[0]!,
          roles: [{ ...baseRole, institutionLogoKey: 'none' }],
        },
        []
      )
    ).toEqual({ kind: 'none' });

    // Built-in brands resolve accurately
    expect(resolveGroupInstitutionLogo(grouped[1]!, [])).toEqual({
      kind: 'builtin',
      brand: 'gunadarma',
    });
    expect(resolveGroupInstitutionLogo(grouped[2]!, [])).toEqual({
      kind: 'builtin',
      brand: 'ibm',
    });

    // Custom CMS uploaded logo overrides built-in key
    const customLogoAsset: PublicAsset = {
      sourceKey: 'A-CUSTOM-LOGO',
      bucket: 'portfolio-public',
      objectPath: 'logos/custom.webp',
      publicUrl: 'https://fjzwxziydzloptrdhfwa.supabase.co/storage/v1/object/public/portfolio-public/logos/custom.webp',
      kind: 'institution_logo',
      mimeType: 'image/webp',
      altText: 'Custom BNI Partner Logo',
      caption: null,
      width: 200,
      height: 60,
      approvalState: 'approved',
      editorialState: 'published',
      entityType: 'experience',
      entitySourceKey: 'EXP-BNI',
      purpose: 'institution_logo',
      sortOrder: 0,
    };
    expect(resolveGroupInstitutionLogo(grouped[0]!, [customLogoAsset])).toEqual({
      kind: 'custom',
      asset: customLogoAsset,
    });
  });

  it('sanitizes valid SVGs, rejects malicious SVGs, and enforces dynamic icon & logo lifecycle + reuse + deletion protection', async () => {
    const cleanSvg = Buffer.from(
      '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#326CE5" /></svg>'
    );
    const sanitized = validateAndSanitizeSvg(cleanSvg);
    expect(sanitized.width).toBe(24);
    expect(sanitized.height).toBe(24);
    expect(sanitized.buffer.toString('utf8')).toContain('xmlns="http://www.w3.org/2000/svg"');

    // Reject malicious SVG constructs
    const maliciousSvgs = [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="10" height="10"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><body>hi</body></foreignObject></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect width="10" height="10"/></a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/a.png"/></svg>',
      '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>',
    ];
    for (const bad of maliciousSvgs) {
      expect(() => validateAndSanitizeSvg(Buffer.from(bad))).toThrow(/Unsafe SVG|Invalid SVG/i);
    }

    // Reject SVG uploaded to a non-icon/logo category
    await expect(
      uploadPrivateMedia(testCtx, {
        fileBuffer: cleanSvg,
        originalFilename: 'photo.svg',
        claimedMime: 'image/svg+xml',
        category: 'projects',
        kind: 'project_image',
        altText: 'Not allowed as project screenshot',
      })
    ).rejects.toThrow(/only permitted for icon and logo/i);

    // Scenario A: Upload custom technology SVG icon -> private staging -> assign to skill -> preview -> publish
    const k8sIcon = await uploadPrivateMedia(testCtx, {
      fileBuffer: cleanSvg,
      originalFilename: 'kubernetes.svg',
      claimedMime: 'image/svg+xml',
      category: 'icons',
      kind: 'tech_icon',
      displayName: 'Kubernetes',
      altText: 'Kubernetes icon',
    });
    expect(k8sIcon.storage_visibility).toBe('private');
    expect(k8sIcon.mime_type).toBe('image/svg+xml');
    expect(k8sIcon.display_name).toBe('Kubernetes');

    const skillGroup = getTestStore().expertise[0]!;
    await saveExpertise(testCtx, {
      id: skillGroup.id,
      label: skillGroup.label,
      technologies: [...skillGroup.technologies, 'Kubernetes'],
      skillIcons: { ...skillGroup.skill_icons, Kubernetes: `asset:${k8sIcon.source_key}` },
      evidenceNote: skillGroup.evidence_note,
      evidenceProjectSlugs: skillGroup.evidence_project_slugs,
      sortOrder: skillGroup.sort_order,
      editorialState: 'published',
      expectedVersion: skillGroup.version,
      saveMode: 'draft',
    });

    // Private preview includes the private custom icon immediately
    const previewBefore = await buildPrivatePreviewContent(testCtx);
    expect(
      previewBefore.content.registryAssets.some((a) => a.sourceKey === k8sIcon.source_key && Boolean(a.publicUrl))
    ).toBe(true);

    // Deletion & archiving blocked while referenced by draft/published skill
    await expect(archiveOrDeleteMediaAsset(testCtx, k8sIcon.id, 'delete')).rejects.toThrow(/referenced by/i);
    await expect(archiveOrDeleteMediaAsset(testCtx, k8sIcon.id, 'archive')).rejects.toThrow(/referenced by/i);

    // Upload an unreferenced private photo to ensure publishing does NOT expose unrelated private media
    const privatePng = await sharp({
      create: { width: 40, height: 40, channels: 4, background: { r: 20, g: 30, b: 40, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const unrefPhoto = await uploadPrivateMedia(testCtx, {
      fileBuffer: privatePng,
      originalFilename: 'private-note.png',
      claimedMime: 'image/png',
      category: 'certificates',
      kind: 'certificate',
      altText: 'Private unapproved certificate',
    });

    // Publish -> referenced custom icon promotes to public; unreferenced private photo stays private!
    await publishPendingChanges(testCtx, { summary: 'Publish dynamic icon test' });
    const afterPublish = await listMediaAssets(testCtx, { includeArchived: false });
    const publishedIcon = afterPublish.find((a) => a.id === k8sIcon.id)!;
    const stillPrivatePhoto = afterPublish.find((a) => a.id === unrefPhoto.id)!;
    expect(publishedIcon.storage_visibility).toBe('public');
    expect(stillPrivatePhoto.storage_visibility).toBe('private');

    // Scenario B, C & D: Custom organization logo reused across Experience + Education, replaced safely, protected until unlinked
    const orgLogo = await uploadPrivateMedia(testCtx, {
      fileBuffer: privatePng,
      originalFilename: 'acme-logo.png',
      claimedMime: 'image/png',
      category: 'logos',
      kind: 'company_logo',
      displayName: 'Acme Labs',
      altText: 'Acme Labs logo',
    });

    const exp = getTestStore().experiences[0]!;
    await saveExperience(testCtx, {
      id: exp.id,
      organization: exp.organization,
      role: exp.role,
      periodLabel: exp.period_label,
      isCurrent: exp.is_current,
      isSupplementary: exp.is_supplementary,
      summary: exp.summary,
      additionalNote: exp.additional_note,
      focusAreas: exp.focus_areas,
      relatedProjectSlug: exp.related_project_slug,
      institutionLogoKey: `asset:${orgLogo.source_key}`,
      sortOrder: exp.sort_order,
      editorialState: 'published',
      expectedVersion: exp.version,
      saveMode: 'live',
    });

    const { live: profileLive } = await getProfile(testCtx);
    await saveProfile(testCtx, {
      fullName: profileLive.full_name,
      wordmark: profileLive.wordmark,
      headline: profileLive.headline,
      heroEyebrow: profileLive.hero_eyebrow,
      heroBio: profileLive.hero_bio,
      aboutHeading: profileLive.about_heading,
      aboutParagraphs: profileLive.about_paragraphs,
      education: { ...profileLive.education, logoKey: `asset:${orgLogo.source_key}` },
      pathwaySummary: profileLive.pathway_summary,
      contact: profileLive.contact,
      verifiedSocialLinks: profileLive.verified_social_links,
      seo: profileLive.seo,
      sectionVisibility: profileLive.section_visibility,
      expectedVersion: profileLive.version,
      saveMode: 'live',
    });

    // Verify reuse tracking shows 2 references without duplicating asset
    const assetsWithRefs = await listMediaAssets(testCtx, { kinds: ['company_logo'] });
    const trackedLogo = assetsWithRefs.find((a) => a.id === orgLogo.id)!;
    expect(trackedLogo.references?.length).toBe(2);

    // Replace asset file safely -> preserves ID and source_key
    const replacement = await uploadPrivateMedia(testCtx, {
      fileBuffer: cleanSvg,
      originalFilename: 'acme-logo-v2.svg',
      claimedMime: 'image/svg+xml',
      category: 'logos',
      kind: 'company_logo',
      displayName: 'Acme Labs v2',
      altText: 'Acme Labs updated logo',
      replaceAssetId: orgLogo.id,
    });
    expect(replacement.id).toBe(orgLogo.id);
    expect(replacement.source_key).toBe(orgLogo.source_key);
    expect(replacement.version).toBe(2);

    // Still protected from deletion while referenced
    await expect(archiveOrDeleteMediaAsset(testCtx, orgLogo.id, 'delete')).rejects.toThrow(/referenced by/i);

    // Remove both references -> now safe to delete
    await saveExperience(testCtx, {
      id: exp.id,
      organization: exp.organization,
      role: exp.role,
      periodLabel: exp.period_label,
      isCurrent: exp.is_current,
      isSupplementary: exp.is_supplementary,
      summary: exp.summary,
      additionalNote: exp.additional_note,
      focusAreas: exp.focus_areas,
      relatedProjectSlug: exp.related_project_slug,
      institutionLogoKey: 'bni',
      sortOrder: exp.sort_order,
      editorialState: 'published',
      expectedVersion: exp.version,
      saveMode: 'live',
    });
    const { live: profileV2 } = await getProfile(testCtx);
    await saveProfile(testCtx, {
      fullName: profileV2.full_name,
      wordmark: profileV2.wordmark,
      headline: profileV2.headline,
      heroEyebrow: profileV2.hero_eyebrow,
      heroBio: profileV2.hero_bio,
      aboutHeading: profileV2.about_heading,
      aboutParagraphs: profileV2.about_paragraphs,
      education: { ...profileV2.education, logoKey: 'gunadarma' },
      pathwaySummary: profileV2.pathway_summary,
      contact: profileV2.contact,
      verifiedSocialLinks: profileV2.verified_social_links,
      seo: profileV2.seo,
      sectionVisibility: profileV2.section_visibility,
      expectedVersion: profileV2.version,
      saveMode: 'live',
    });

    const deleted = await archiveOrDeleteMediaAsset(testCtx, orgLogo.id, 'delete');
    expect(deleted.removed).toBe(true);
  });

  it('normalizes padded raster logos, uniform white margins, padded SVGs, and computes optical sizing across contexts', async () => {
    // 1. Padded transparent PNG wordmark (simulates 600x600 canvas with 480x160 horizontal wordmark)
    const wordmarkArtwork = await sharp({
      create: { width: 480, height: 160, channels: 4, background: { r: 22, g: 130, b: 68, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const paddedTransparentLogo = await sharp({
      create: { width: 600, height: 600, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([{ input: wordmarkArtwork, left: 60, top: 220 }])
      .png()
      .toBuffer();

    const normTransparent = await normalizeLogoOrIconAsset({
      originalBuffer: paddedTransparentLogo,
      detectedMime: 'image/png',
      appearance: { autoTrim: true, opticalScale: 1, alignX: 'left', alignY: 'center' },
      outputFormat: 'webp',
    });
    expect(normTransparent.detectedBbox?.trimmed).toBe(true);
    expect(normTransparent.width).toBeGreaterThan(480); // includes safety margin
    expect(normTransparent.height).toBeLessThan(200);   // trimmed massive 440px vertical padding!
    const trimmedAspect = normTransparent.width / normTransparent.height;
    expect(trimmedAspect).toBeGreaterThan(2.5);

    // Optical box for trimmed ~3:1 wordmark harmonizes with BNI (~83x24)
    const expBox = computeOpticalBox({
      width: normTransparent.width,
      height: normTransparent.height,
      context: 'experience',
      appearance: { opticalScale: 1 },
    });
    expect(expBox.height).toBeCloseTo(28, 0);
    expect(expBox.width).toBeGreaterThan(75);
    expect(expBox.width).toBeLessThanOrEqual(144);

    // 2. Opaque JPEG/PNG with uniform white margins
    const paddedWhiteLogo = await sharp({
      create: { width: 400, height: 400, channels: 3, background: { r: 255, g: 255, b: 255 } },
    })
      .composite([{ input: wordmarkArtwork.subarray(0), left: 0, top: 0 }])
      .png()
      .toBuffer()
      .catch(async () => {
        const inner = await sharp({
          create: { width: 240, height: 80, channels: 3, background: { r: 34, g: 57, b: 111 } },
        })
          .png()
          .toBuffer();
        return sharp({
          create: { width: 400, height: 400, channels: 3, background: { r: 255, g: 255, b: 255 } },
        })
          .composite([{ input: inner, left: 80, top: 160 }])
          .png()
          .toBuffer();
      });
    const normWhite = await normalizeLogoOrIconAsset({
      originalBuffer: paddedWhiteLogo,
      detectedMime: 'image/png',
      appearance: { autoTrim: true },
    });
    expect(normWhite.detectedBbox?.trimmed).toBe(true);
    expect(normWhite.height).toBeLessThan(200);

    // 3. SVG with excessive viewBox whitespace -> stays vector SVG with tightened viewBox
    const paddedSvg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect x="20" y="75" width="160" height="50" fill="#22396F"/></svg>'
    );
    const normSvg = await normalizeLogoOrIconAsset({
      originalBuffer: paddedSvg,
      detectedMime: 'image/svg+xml',
      appearance: { autoTrim: true },
    });
    expect(normSvg.mime).toBe('image/svg+xml');
    expect(normSvg.detectedBbox?.trimmed).toBe(true);
    expect(normSvg.width / normSvg.height).toBeGreaterThan(2.2);

    // 4. Square, tall, ultra-wide, and low-res raster optical bounds
    const squareBox = computeOpticalBox({ width: 256, height: 256, context: 'experience' });
    expect(squareBox.width).toBe(36);
    expect(squareBox.height).toBe(36);

    const tallBox = computeOpticalBox({ width: 100, height: 200, context: 'experience' });
    expect(tallBox.height).toBe(36);
    expect(tallBox.width).toBe(18);

    const wideBox = computeOpticalBox({ width: 800, height: 100, context: 'experience' });
    expect(wideBox.width).toBeLessThanOrEqual(144);
    expect(wideBox.height).toBeLessThanOrEqual(48);

    const lowResBox = computeOpticalBox({ width: 16, height: 16, context: 'experience', isVector: false });
    expect(lowResBox.width).toBeLessThanOrEqual(32); // never upscaled past 2x!

    const credBox = computeOpticalBox({ width: 300, height: 100, context: 'credential' });
    expect(credBox.width).toBeLessThanOrEqual(96);
    expect(credBox.height).toBeLessThanOrEqual(32);

    // 5. Non-destructive upload -> manual appearance adjustment -> reprocess preserves original
    const uploaded = await uploadPrivateMedia(testCtx, {
      fileBuffer: paddedTransparentLogo,
      originalFilename: 'lepkom-padded.png',
      claimedMime: 'image/png',
      category: 'logos',
      kind: 'institution_logo',
      displayName: 'LePKom Padded',
      altText: 'LePKom logo',
    });
    expect(uploaded.width).toBe(600);
    expect(uploaded.height).toBe(600);
    expect(uploaded.normalized_height).toBeLessThan(200);
    expect(uploaded.normalization_version).toBe(1);

    const adjusted = await updateAssetAppearance(testCtx, uploaded.id, {
      autoTrim: true,
      opticalScale: 1.2,
      alignX: 'left',
      alignY: 'center',
      crop: null,
      expectedVersion: uploaded.version,
    });
    expect(adjusted.version).toBe(2);
    expect(adjusted.normalization_version).toBe(2);
    expect((adjusted.appearance_settings as { opticalScale?: number })?.opticalScale).toBe(1.2);

    const reprocessed = await reprocessMediaAsset(testCtx, uploaded.id);
    expect(reprocessed.normalization_version).toBe(3);
    expect(reprocessed.width).toBe(600); // preserved original dimensions intact!
  });
});
