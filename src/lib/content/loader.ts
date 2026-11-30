import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createBuildSupabaseClient } from '../supabase/client';
import { getSanitizedFixtureDataset, type RawContentDataset } from './fixture';
import { PublicSiteContentSchema, type PublicAsset, type PublicSiteContent, type RegistryAsset } from './schema';

function readEnv(key: string): string | undefined {
  const fromProcess = process.env[key]?.trim();
  if (fromProcess) return fromProcess;
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const fromMeta = metaEnv?.[key]?.trim();
  return fromMeta || undefined;
}

const PUBLIC_CV_RELATIVE_PATH = '/downloads/michael-aristyo-rahadiyan-cv.pdf';

let cachedSnapshot: PublicSiteContent | null = null;

export function resetContentCache(): void {
  cachedSnapshot = null;
}

export function resolvePublicCvUrl(assets: PublicAsset[]): string | null {
  const localFile = resolve(process.cwd(), 'public', 'downloads', 'michael-aristyo-rahadiyan-cv.pdf');
  if (existsSync(localFile)) {
    return PUBLIC_CV_RELATIVE_PATH;
  }

  const cvAsset = assets.find(
    (asset) =>
      asset.kind === 'cv_pdf' &&
      asset.purpose === 'public_cv' &&
      asset.approvalState === 'approved' &&
      asset.editorialState === 'published'
  );

  const supabaseBase = readEnv('SUPABASE_URL')?.replace(/\/+$/, '');
  if (cvAsset && supabaseBase) {
    const encodedPath = cvAsset.objectPath
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    return `${supabaseBase}/storage/v1/object/public/${encodeURIComponent(cvAsset.bucket)}/${encodedPath}`;
  }

  return null;
}

export function assemblePublicSiteContent(
  dataset: RawContentDataset,
  sourceMode: 'supabase' | 'fixture'
): PublicSiteContent {
  if (dataset.profile.editorialState !== 'published') {
    throw new Error('Primary portfolio profile is not published.');
  }

  const publishedProjects = dataset.projects
    .filter((project) => project.editorialState === 'published')
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((project) => ({
      ...project,
      detail:
        project.detail && project.detail.editorialState === 'published' ? project.detail : null,
    }));

  const publishedProjectSlugs = new Set(publishedProjects.map((p) => p.slug));

  const featuredProjects = publishedProjects
    .filter((project) => project.featuredRank !== null)
    .sort((a, b) => (a.featuredRank ?? 99) - (b.featuredRank ?? 99))
    .slice(0, 4);

  const fallbackFeatured =
    featuredProjects.length > 0 ? featuredProjects : publishedProjects.slice(0, 4);

  const publishedExperiences = dataset.experiences
    .filter((exp) => exp.editorialState === 'published')
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((exp) => ({
      ...exp,
      // Only keep related project link if that project and its detail are actually published
      relatedProjectSlug:
        exp.relatedProjectSlug &&
        publishedProjects.some((p) => p.slug === exp.relatedProjectSlug && p.detail !== null)
          ? exp.relatedProjectSlug
          : null,
    }));

  const publishedInnovations = dataset.innovations
    .filter((item) => item.editorialState === 'published')
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item) => ({
      ...item,
      relatedProjectSlug:
        item.relatedProjectSlug && publishedProjectSlugs.has(item.relatedProjectSlug)
          ? item.relatedProjectSlug
          : null,
      detail: item.detail && item.detail.editorialState === 'published' ? item.detail : null,
    }));

  const publishedCredentials = dataset.credentials
    .filter((cred) => cred.editorialState === 'published')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const publishedExpertise = dataset.expertise
    .filter((group) => group.editorialState === 'published')
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((group) => ({
      ...group,
      evidenceProjectSlugs: group.evidenceProjectSlugs.filter((slug) =>
        publishedProjects.some((p) => p.slug === slug && p.detail !== null)
      ),
    }));

  const approvedAssets = dataset.assets.filter(
    (asset) => asset.editorialState === 'published' && asset.approvalState === 'approved'
  );

  const education = {
    ...dataset.profile.education,
    researchProjectSlug:
      dataset.profile.education.researchProjectSlug &&
      publishedProjects.some(
        (p) => p.slug === dataset.profile.education.researchProjectSlug && p.detail !== null
      )
        ? dataset.profile.education.researchProjectSlug
        : null,
  };

  const assembled = {
    release: {
      revisionNumber: dataset.revisionNumber,
      contentBaseline: dataset.contentBaseline,
      sourceMode,
    },
    profile: {
      ...dataset.profile,
      education,
    },
    experiences: publishedExperiences,
    projects: publishedProjects,
    featuredProjects: fallbackFeatured,
    innovations: publishedInnovations,
    credentials: publishedCredentials,
    expertise: publishedExpertise,
    assets: approvedAssets,
    registryAssets: dataset.registryAssets ?? [],
    publicCvUrl: resolvePublicCvUrl(approvedAssets),
  };

  return PublicSiteContentSchema.parse(assembled);
}

async function fetchDatasetFromSupabase(): Promise<RawContentDataset> {
  const client = createBuildSupabaseClient();

  const releaseBefore = await client
    .from('portfolio_release')
    .select('revision_number, content_baseline, editorial_state')
    .eq('release_key', 'current')
    .eq('editorial_state', 'published')
    .single();

  if (releaseBefore.error || !releaseBefore.data) {
    throw new Error(
      `Failed to read published portfolio_release from Supabase: ${releaseBefore.error?.message ?? 'missing row'}`
    );
  }

  const [
    profileRes,
    experiencesRes,
    projectsRes,
    projectDetailsRes,
    innovationsRes,
    innovationDetailsRes,
    credentialsRes,
    expertiseRes,
    assetLinksRes,
    registryAssetsRes,
  ] = await Promise.all([
    client
      .from('portfolio_profile')
      .select(
        'source_key, full_name, wordmark, headline, hero_eyebrow, hero_bio, about_heading, about_paragraphs, education, pathway_summary, contact, verified_social_links, seo, section_visibility, editorial_state'
      )
      .eq('source_key', 'primary')
      .eq('editorial_state', 'published')
      .single(),
    client
      .from('portfolio_experiences')
      .select(
        'source_key, organization, role, period_label, is_current, is_supplementary, summary, additional_note, focus_areas, related_project_slug, institution_logo_key, sort_order, editorial_state'
      )
      .eq('editorial_state', 'published')
      .order('sort_order', { ascending: true })
      .limit(20),
    client
      .from('portfolio_projects')
      .select(
        'id, source_key, slug, title, headline, short_description, discipline, category_label, ownership, lifecycle_label, stack, repository_url, demo_url, featured_rank, sort_order, editorial_state'
      )
      .eq('editorial_state', 'published')
      .order('sort_order', { ascending: true })
      .limit(30),
    client
      .from('portfolio_project_details')
      .select(
        'project_id, role_label, overview, problem, approach, architecture_summary, architecture_nodes, contribution, limitations, verified_results, extra_blocks, evidence_links, related_innovation_slug, seo, editorial_state'
      )
      .eq('editorial_state', 'published')
      .limit(30),
    client
      .from('portfolio_innovations')
      .select(
        'id, source_key, slug, title, subtitle, category, event_name, date_label, organization, role, team_context, outcome_label, summary, related_project_id, sort_order, editorial_state'
      )
      .eq('editorial_state', 'published')
      .order('sort_order', { ascending: true })
      .limit(20),
    client
      .from('portfolio_innovation_details')
      .select(
        'innovation_id, overview, problem_and_approach, contribution, evaluation_summary, approved_metrics, recognition, evidence_links, seo, editorial_state'
      )
      .eq('editorial_state', 'published')
      .limit(20),
    client
      .from('portfolio_credentials')
      .select(
        'source_key, group_key, title, issuer, credential_type, date_label, training_period, summary, pathway_key, verification_url, related_innovation_slug, featured_on_home, sort_order, editorial_state'
      )
      .eq('editorial_state', 'published')
      .order('sort_order', { ascending: true })
      .limit(40),
    client
      .from('portfolio_expertise')
      .select(
        'source_key, label, technologies, skill_icons, evidence_note, evidence_project_slugs, sort_order, editorial_state'
      )
      .eq('editorial_state', 'published')
      .order('sort_order', { ascending: true })
      .limit(12),
    client
      .from('portfolio_asset_links')
      .select(
        'entity_type, entity_source_key, purpose, sort_order, editorial_state, portfolio_assets!inner(*)'
      )
      .eq('editorial_state', 'published')
      .order('sort_order', { ascending: true })
      .limit(120),
    client
      .from('portfolio_assets')
      .select('*')
      .eq('editorial_state', 'published')
      .eq('approval_state', 'approved')
      .eq('storage_visibility', 'public')
      .in('kind', ['tech_icon', 'functional_icon', 'institution_logo', 'company_logo', 'issuer_logo', 'brand_asset'])
      .limit(200),
  ]);

  const errors = [
    profileRes.error,
    experiencesRes.error,
    projectsRes.error,
    projectDetailsRes.error,
    innovationsRes.error,
    innovationDetailsRes.error,
    credentialsRes.error,
    expertiseRes.error,
    assetLinksRes.error,
    registryAssetsRes.error,
  ].filter(Boolean);

  if (errors.length > 0 || !profileRes.data) {
    throw new Error(
      `Supabase content fetch failed: ${errors.map((e) => e?.message).join('; ') || 'missing profile'}`
    );
  }

  const releaseAfter = await client
    .from('portfolio_release')
    .select('revision_number')
    .eq('release_key', 'current')
    .eq('editorial_state', 'published')
    .single();

  if (
    releaseAfter.error ||
    !releaseAfter.data ||
    releaseAfter.data.revision_number !== releaseBefore.data.revision_number
  ) {
    throw new Error(
      'Portfolio release revision changed during build read. Retry build to ensure atomic snapshot consistency.'
    );
  }

  const projectDetailsById = new Map(
    (projectDetailsRes.data ?? []).map((row) => [row.project_id as string, row])
  );
  const projectSlugById = new Map(
    (projectsRes.data ?? []).map((row) => [row.id as string, row.slug as string])
  );
  const innovationDetailsById = new Map(
    (innovationDetailsRes.data ?? []).map((row) => [row.innovation_id as string, row])
  );

  const mappedAssets: PublicAsset[] = [];
  for (const link of assetLinksRes.data ?? []) {
    const rawAsset = Array.isArray(link.portfolio_assets)
      ? link.portfolio_assets[0]
      : link.portfolio_assets;
    if (!rawAsset || rawAsset.approval_state !== 'approved' || rawAsset.editorial_state !== 'published') {
      continue;
    }
    const effectiveBucket = rawAsset.public_bucket ?? rawAsset.bucket;
    const effectivePath = rawAsset.public_object_path ?? rawAsset.object_path;
    const supabaseBase = readEnv('SUPABASE_URL')?.replace(/\/+$/, '');
    const publicUrl = supabaseBase
      ? `${supabaseBase}/storage/v1/object/public/${encodeURIComponent(effectiveBucket)}/${effectivePath
          .split('/')
          .map((seg: string) => encodeURIComponent(seg))
          .join('/')}`
      : null;

    const rawRec = rawAsset as unknown as Record<string, unknown>;
    mappedAssets.push({
      sourceKey: rawAsset.source_key,
      displayName: (rawRec.display_name as string | null | undefined) ?? null,
      bucket: effectiveBucket,
      objectPath: effectivePath,
      publicUrl,
      kind: rawAsset.kind as PublicAsset['kind'],
      mimeType: rawAsset.mime_type,
      altText: rawAsset.alt_text,
      caption: rawAsset.caption ?? null,
      width: rawAsset.width,
      height: rawAsset.height,
      normalizedWidth: (rawRec.normalized_width as number | null | undefined) ?? null,
      normalizedHeight: (rawRec.normalized_height as number | null | undefined) ?? null,
      appearanceSettings: (rawRec.appearance_settings as PublicAsset['appearanceSettings']) ?? undefined,
      approvalState: 'approved',
      editorialState: 'published',
      entityType: link.entity_type as PublicAsset['entityType'],
      entitySourceKey: link.entity_source_key,
      purpose: link.purpose as PublicAsset['purpose'],
      sortOrder: link.sort_order ?? 0,
    });
  }

  const certAssetMap = new Map(
    mappedAssets
      .filter((a) => a.entityType === 'credential' && a.purpose === 'certificate_preview')
      .map((a) => [a.entitySourceKey, a.sourceKey])
  );

  const certPdfMap = new Map(
    mappedAssets
      .filter((a) => a.entityType === 'credential' && a.purpose === 'certificate_pdf')
      .map((a) => [a.entitySourceKey, a.sourceKey])
  );

  return {
    revisionNumber: releaseBefore.data.revision_number,
    contentBaseline: releaseBefore.data.content_baseline,
    profile: {
      sourceKey: profileRes.data.source_key as 'primary',
      fullName: profileRes.data.full_name,
      wordmark: profileRes.data.wordmark,
      headline: profileRes.data.headline,
      heroEyebrow: profileRes.data.hero_eyebrow,
      heroBio: profileRes.data.hero_bio,
      aboutHeading: profileRes.data.about_heading,
      aboutParagraphs: profileRes.data.about_paragraphs as RawContentDataset['profile']['aboutParagraphs'],
      education: profileRes.data.education as RawContentDataset['profile']['education'],
      pathwaySummary: profileRes.data.pathway_summary as RawContentDataset['profile']['pathwaySummary'],
      contact: profileRes.data.contact as RawContentDataset['profile']['contact'],
      verifiedSocialLinks:
        profileRes.data.verified_social_links as RawContentDataset['profile']['verifiedSocialLinks'],
      seo: profileRes.data.seo as RawContentDataset['profile']['seo'],
      sectionVisibility:
        (profileRes.data.section_visibility as RawContentDataset['profile']['sectionVisibility']) ??
        undefined,
      editorialState: profileRes.data.editorial_state as RawContentDataset['profile']['editorialState'],
    },
    experiences: (experiencesRes.data ?? []).map((row) => ({
      sourceKey: row.source_key,
      organization: row.organization,
      role: row.role,
      periodLabel: row.period_label,
      isCurrent: row.is_current,
      isSupplementary: row.is_supplementary,
      summary: row.summary,
      additionalNote: row.additional_note,
      focusAreas: row.focus_areas ?? [],
      relatedProjectSlug: row.related_project_slug,
      institutionLogoKey: row.institution_logo_key,
      sortOrder: row.sort_order,
      editorialState: row.editorial_state as RawContentDataset['experiences'][number]['editorialState'],
    })),
    projects: (projectsRes.data ?? []).map((row) => {
      const det = projectDetailsById.get(row.id);
      return {
        id: row.id,
        sourceKey: row.source_key,
        slug: row.slug,
        title: row.title,
        headline: row.headline,
        shortDescription: row.short_description,
        discipline: row.discipline,
        categoryLabel: row.category_label,
        ownership: row.ownership,
        lifecycleLabel: row.lifecycle_label,
        stack: row.stack ?? [],
        repositoryUrl: row.repository_url,
        demoUrl: row.demo_url,
        featuredRank: row.featured_rank,
        sortOrder: row.sort_order,
        editorialState: row.editorial_state as RawContentDataset['projects'][number]['editorialState'],
        detail: det
          ? {
              roleLabel: det.role_label,
              overview: det.overview,
              problem: det.problem,
              approach: det.approach,
              architectureSummary: det.architecture_summary,
              architectureNodes: det.architecture_nodes as string[],
              contribution: det.contribution,
              limitations: det.limitations,
              verifiedResults: det.verified_results,
              extraBlocks: (det.extra_blocks as Array<Record<string, unknown>>) ?? [],
              evidenceLinks: det.evidence_links as NonNullable<
                RawContentDataset['projects'][number]['detail']
              >['evidenceLinks'],
              relatedInnovationSlug: det.related_innovation_slug,
              seo: det.seo as NonNullable<RawContentDataset['projects'][number]['detail']>['seo'],
              editorialState: det.editorial_state as NonNullable<
                RawContentDataset['projects'][number]['detail']
              >['editorialState'],
            }
          : null,
      };
    }),
    innovations: (innovationsRes.data ?? []).map((row) => {
      const det = innovationDetailsById.get(row.id);
      return {
        id: row.id,
        sourceKey: row.source_key,
        slug: row.slug,
        title: row.title,
        subtitle: row.subtitle,
        category: row.category,
        eventName: row.event_name,
        dateLabel: row.date_label,
        organization: row.organization,
        role: row.role,
        teamContext: row.team_context,
        outcomeLabel: row.outcome_label,
        summary: row.summary,
        relatedProjectSlug: row.related_project_id
          ? (projectSlugById.get(row.related_project_id) ?? null)
          : null,
        sortOrder: row.sort_order,
        editorialState: row.editorial_state as RawContentDataset['innovations'][number]['editorialState'],
        detail: det
          ? {
              overview: det.overview,
              problemAndApproach: det.problem_and_approach,
              contribution: det.contribution,
              evaluationSummary: det.evaluation_summary,
              approvedMetrics: det.approved_metrics as NonNullable<
                RawContentDataset['innovations'][number]['detail']
              >['approvedMetrics'],
              recognition: det.recognition,
              evidenceLinks: det.evidence_links as NonNullable<
                RawContentDataset['innovations'][number]['detail']
              >['evidenceLinks'],
              seo: det.seo as NonNullable<RawContentDataset['innovations'][number]['detail']>['seo'],
              editorialState: det.editorial_state as NonNullable<
                RawContentDataset['innovations'][number]['detail']
              >['editorialState'],
            }
          : null,
      };
    }),
    credentials: (credentialsRes.data ?? []).map((row) => ({
      sourceKey: row.source_key,
      groupKey: row.group_key as RawContentDataset['credentials'][number]['groupKey'],
      title: row.title,
      issuer: row.issuer,
      credentialType: row.credential_type,
      dateLabel: row.date_label,
      trainingPeriod: row.training_period,
      summary: row.summary,
      pathwayKey: row.pathway_key,
      verificationUrl: row.verification_url,
      relatedInnovationSlug: row.related_innovation_slug,
      featuredOnHome: row.featured_on_home,
      sortOrder: row.sort_order,
      editorialState: row.editorial_state as RawContentDataset['credentials'][number]['editorialState'],
      previewAssetKey: certAssetMap.get(row.source_key) ?? null,
      pdfAssetKey: certPdfMap.get(row.source_key) ?? null,
    })),
    expertise: (expertiseRes.data ?? []).map((row) => ({
      sourceKey: row.source_key,
      label: row.label,
      technologies: row.technologies ?? [],
      skillIcons: (row.skill_icons as Record<string, string>) ?? {},
      evidenceNote: row.evidence_note,
      evidenceProjectSlugs: row.evidence_project_slugs ?? [],
      sortOrder: row.sort_order,
      editorialState: row.editorial_state as RawContentDataset['expertise'][number]['editorialState'],
    })),
    assets: mappedAssets,
    registryAssets: (registryAssetsRes.data ?? []).map((row) => {
      const effectiveBucket = row.public_bucket ?? row.bucket;
      const effectivePath = row.public_object_path ?? row.object_path;
      const supabaseBase = readEnv('SUPABASE_URL')?.replace(/\/+$/, '');
      const publicUrl = supabaseBase
        ? `${supabaseBase}/storage/v1/object/public/${encodeURIComponent(effectiveBucket)}/${effectivePath
            .split('/')
            .map((seg: string) => encodeURIComponent(seg))
            .join('/')}`
        : null;
      const rawRec = row as unknown as Record<string, unknown>;
      return {
        sourceKey: row.source_key,
        displayName: (rawRec.display_name as string | null | undefined) ?? null,
        category: row.category,
        kind: row.kind as RegistryAsset['kind'],
        mimeType: row.mime_type,
        altText: row.alt_text,
        publicUrl,
        width: row.width,
        height: row.height,
        normalizedWidth: (rawRec.normalized_width as number | null | undefined) ?? null,
        normalizedHeight: (rawRec.normalized_height as number | null | undefined) ?? null,
        appearanceSettings:
          rawRec.appearance_settings && typeof rawRec.appearance_settings === 'object'
            ? (rawRec.appearance_settings as RegistryAsset['appearanceSettings'])
            : undefined,
      };
    }),
  };
}

export async function getSiteContent(): Promise<PublicSiteContent> {
  const isDevServer = Boolean(
    (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
  );
  if (!isDevServer && cachedSnapshot) {
    return cachedSnapshot;
  }

  const sourceMode = (readEnv('CONTENT_SOURCE') || 'supabase').toLowerCase();
  const isProdBuild = process.env.NODE_ENV === 'production' && !process.env.VITEST;

  if (sourceMode === 'fixture') {
    if (isProdBuild && process.env.ALLOW_FIXTURE_BUILD !== 'true') {
      throw new Error(
        'Fixture mode is blocked in production builds. Set CONTENT_SOURCE=supabase with valid credentials, or pass ALLOW_FIXTURE_BUILD=true for local verification only.'
      );
    }
    const dataset = getSanitizedFixtureDataset();
    cachedSnapshot = assemblePublicSiteContent(dataset, 'fixture');
    return cachedSnapshot;
  }

  if (sourceMode !== 'supabase') {
    throw new Error(`Unsupported CONTENT_SOURCE value: "${sourceMode}". Expected "supabase" or "fixture".`);
  }

  const dataset = await fetchDatasetFromSupabase();
  const assembled = assemblePublicSiteContent(dataset, 'supabase');
  if (!isDevServer) {
    cachedSnapshot = assembled;
  }
  return assembled;
}
