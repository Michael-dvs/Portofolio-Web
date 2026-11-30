import { randomUUID } from 'node:crypto';
import { getSanitizedFixtureDataset } from '@/lib/content/fixture';
import type { ContentBlock } from './validation';

export interface AdminProfileRecord {
  id: string;
  source_key: string;
  full_name: string;
  wordmark: string;
  headline: string;
  hero_eyebrow: string;
  hero_bio: string;
  about_heading: string;
  about_paragraphs: string[];
  education: {
    institution: string;
    degree: string;
    period: string;
    gpa: string;
    researchTitle: string;
    researchProjectSlug: string | null;
  };
  pathway_summary: {
    pathwayKey: string;
    title: string;
    issuer: string;
    completion: string;
    summary: string;
  };
  contact: {
    heading: string;
    invitation: string;
    email: string;
    location: string;
  };
  verified_social_links: Array<{
    platform: 'linkedin' | 'github' | 'email' | 'huggingface';
    label: string;
    url: string;
  }>;
  seo: { title: string; description: string };
  section_visibility: Record<string, boolean>;
  editorial_state: string;
  version: number;
  updated_at: string;
}

export interface AdminExperienceRecord {
  id: string;
  source_key: string;
  organization: string;
  role: string;
  period_label: string | null;
  is_current: boolean;
  is_supplementary: boolean;
  summary: string;
  additional_note: string | null;
  focus_areas: string[];
  related_project_slug: string | null;
  institution_logo_key: string | null;
  sort_order: number;
  editorial_state: string;
  version: number;
  archived_at: string | null;
  updated_at: string;
}

export interface AdminProjectDetailRecord {
  id: string;
  project_id: string;
  role_label: string;
  overview: string;
  problem: string;
  approach: string;
  architecture_summary: string;
  architecture_nodes: string[];
  contribution: string;
  limitations: string;
  verified_results: string | null;
  extra_blocks: ContentBlock[];
  evidence_links: Array<{ label: string; url: string }>;
  related_innovation_slug: string | null;
  seo: { title: string; description: string };
  editorial_state: string;
  version: number;
  updated_at: string;
}

export interface AdminProjectRecord {
  id: string;
  source_key: string;
  slug: string;
  title: string;
  headline: string;
  short_description: string;
  discipline: string;
  category_label: string;
  ownership: string;
  lifecycle_label: string | null;
  stack: string[];
  repository_url: string | null;
  demo_url: string | null;
  featured_rank: number | null;
  sort_order: number;
  editorial_state: string;
  version: number;
  archived_at: string | null;
  updated_at: string;
  detail: AdminProjectDetailRecord | null;
}

export interface AdminInnovationDetailRecord {
  id: string;
  innovation_id: string;
  overview: string;
  problem_and_approach: string;
  contribution: string;
  evaluation_summary: string | null;
  approved_metrics: Array<{ label: string; value: string; context: string }> | null;
  recognition: string;
  extra_blocks: ContentBlock[];
  evidence_links: Array<{ label: string; url: string }>;
  seo: { title: string; description: string };
  editorial_state: string;
  version: number;
  updated_at: string;
}

export interface AdminInnovationRecord {
  id: string;
  source_key: string;
  slug: string;
  title: string;
  subtitle: string | null;
  category: string;
  event_name: string;
  date_label: string;
  organization: string;
  role: string | null;
  team_context: string;
  outcome_label: string;
  summary: string;
  related_project_id: string | null;
  sort_order: number;
  editorial_state: string;
  version: number;
  archived_at: string | null;
  updated_at: string;
  detail: AdminInnovationDetailRecord | null;
}

export interface AdminCredentialRecord {
  id: string;
  source_key: string;
  group_key: 'honors_awards' | 'university_representation' | 'data_science_training' | 'generative_ai_training';
  title: string;
  issuer: string;
  credential_type: string;
  date_label: string;
  training_period: string | null;
  summary: string | null;
  pathway_key: string | null;
  approved_credential_id: string | null;
  verification_url: string | null;
  related_innovation_slug: string | null;
  featured_on_home: boolean;
  sort_order: number;
  editorial_state: string;
  version: number;
  archived_at: string | null;
  updated_at: string;
}

export interface AdminExpertiseRecord {
  id: string;
  source_key: string;
  label: string;
  technologies: string[];
  skill_icons: Record<string, string>;
  evidence_note: string;
  evidence_project_slugs: string[];
  sort_order: number;
  editorial_state: string;
  version: number;
  archived_at: string | null;
  updated_at: string;
}

export interface AdminAssetRecord {
  id: string;
  source_key: string;
  display_name?: string | null;
  attribution_url?: string | null;
  bucket: string;
  object_path: string;
  public_bucket: string | null;
  public_object_path: string | null;
  storage_visibility: 'private' | 'public';
  category: string;
  kind: string;
  mime_type: string;
  alt_text: string;
  caption: string | null;
  width: number | null;
  height: number | null;
  normalized_object_path?: string | null;
  normalized_width?: number | null;
  normalized_height?: number | null;
  normalization_version?: number;
  appearance_settings?: Record<string, unknown> | null;
  file_size_bytes: number | null;
  original_filename: string | null;
  checksum: string | null;
  approval_state: 'pending' | 'approved' | 'revoked';
  editorial_state: string;
  version: number;
  archived_at: string | null;
  updated_at: string;
  preview_url?: string | null;
  original_preview_url?: string | null;
  references?: Array<{
    id: string;
    entity_type: string;
    entity_source_key: string;
    purpose: string;
    sort_order: number;
    editorial_state: string;
  }>;
}

export interface AdminDraftRecord {
  id: string;
  entity_type: string;
  entity_id: string;
  source_key: string;
  payload: Record<string, unknown>;
  base_version: number;
  status: 'draft' | 'ready_to_publish';
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminRevisionRecord {
  id: string;
  entity_type: string;
  entity_id: string;
  source_key: string;
  revision_number: number;
  snapshot: Record<string, unknown>;
  change_summary: string | null;
  created_by: string | null;
  created_at: string;
}

export interface AdminAuditRecord {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  entity_type: string;
  entity_id: string | null;
  source_key: string | null;
  operation: string;
  revision_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AdminPublishRunRecord {
  id: string;
  release_revision: number;
  status: 'pending' | 'publishing' | 'published' | 'failed';
  target_mode: 'deploy_hook' | 'local_snapshot';
  trigger_summary: string | null;
  deploy_job_id: string | null;
  error_message: string | null;
  published_items_count: number;
  triggered_by: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface AdminAssetLinkRecord {
  id: string;
  asset_id: string;
  entity_type: string;
  entity_source_key: string;
  purpose: string;
  sort_order: number;
  editorial_state: string;
}

export interface AdminSlugRedirectRecord {
  old_path: string;
  new_path: string;
  entity_type: 'project' | 'innovation';
  status_code: number;
  created_at: string;
}

export interface TestStoreState {
  releaseRevision: number;
  contentBaseline: string;
  profile: AdminProfileRecord;
  experiences: AdminExperienceRecord[];
  projects: AdminProjectRecord[];
  innovations: AdminInnovationRecord[];
  credentials: AdminCredentialRecord[];
  expertise: AdminExpertiseRecord[];
  assets: AdminAssetRecord[];
  assetLinks: AdminAssetLinkRecord[];
  drafts: AdminDraftRecord[];
  revisions: AdminRevisionRecord[];
  auditLogs: AdminAuditRecord[];
  publishRuns: AdminPublishRunRecord[];
  slugRedirects: AdminSlugRedirectRecord[];
  blobData: Map<string, { mime: string; dataUri: string; buffer?: Buffer }>;
  normalizedBlobData: Map<string, { mime: string; dataUri: string }>;
  otpCooldownByEmail: Map<string, number>;
  simulateDeployFailure: boolean;
}

export const TEST_ADMIN_COOKIE = 'mdvs_admin_test_session';
export const TEST_ADMIN_USER_ID = '00000000-0000-4000-8000-000000000001';
export const TEST_NON_ADMIN_USER_ID = '00000000-0000-4000-8000-000000000002';
export const TEST_VALID_OTP = '123456';
export const TEST_EXPIRED_OTP = '000000';

const globalKey = '__MDVS_CMS_TEST_STORE__';

function createInitialTestStore(): TestStoreState {
  const fixture = getSanitizedFixtureDataset();
  const now = new Date().toISOString();

  const projectIds = new Map<string, string>();
  const projects: AdminProjectRecord[] = fixture.projects.map((p) => {
    const id = randomUUID();
    projectIds.set(p.slug, id);
    return {
      id,
      source_key: p.sourceKey,
      slug: p.slug,
      title: p.title,
      headline: p.headline,
      short_description: p.shortDescription,
      discipline: p.discipline,
      category_label: p.categoryLabel,
      ownership: p.ownership,
      lifecycle_label: p.lifecycleLabel,
      stack: [...p.stack],
      repository_url: p.repositoryUrl,
      demo_url: null,
      featured_rank: p.featuredRank,
      sort_order: p.sortOrder,
      editorial_state: p.editorialState,
      version: 1,
      archived_at: null,
      updated_at: now,
      detail: p.detail
        ? {
            id: randomUUID(),
            project_id: id,
            role_label: p.detail.roleLabel,
            overview: p.detail.overview,
            problem: p.detail.problem,
            approach: p.detail.approach,
            architecture_summary: p.detail.architectureSummary,
            architecture_nodes: [...p.detail.architectureNodes],
            contribution: p.detail.contribution,
            limitations: p.detail.limitations,
            verified_results: null,
            extra_blocks: [],
            evidence_links: p.detail.evidenceLinks.map((l) => ({ ...l })),
            related_innovation_slug: p.detail.relatedInnovationSlug,
            seo: { ...p.detail.seo },
            editorial_state: p.detail.editorialState,
            version: 1,
            updated_at: now,
          }
        : null,
    };
  });

  const assets: AdminAssetRecord[] = [];
  const assetLinks: AdminAssetLinkRecord[] = [];
  const seenAssets = new Set<string>();
  for (const a of fixture.assets) {
    if (!seenAssets.has(a.sourceKey)) {
      seenAssets.add(a.sourceKey);
      const id = randomUUID();
      assets.push({
        id,
        source_key: a.sourceKey,
        bucket: a.bucket,
        object_path: a.objectPath,
        public_bucket: a.bucket,
        public_object_path: a.objectPath,
        storage_visibility: 'public',
        category:
          a.kind === 'portrait'
            ? 'profile'
            : a.kind === 'experience_photo'
              ? 'experience'
              : 'projects',
        kind: a.kind,
        mime_type: a.mimeType,
        alt_text: a.altText,
        caption: a.caption ?? null,
        width: a.width,
        height: a.height,
        file_size_bytes: 184320,
        original_filename: a.objectPath,
        checksum: null,
        approval_state: 'approved',
        editorial_state: a.editorialState,
        version: 1,
        archived_at: null,
        updated_at: now,
      });
      assetLinks.push({
        id: randomUUID(),
        asset_id: id,
        entity_type: a.entityType,
        entity_source_key: a.entitySourceKey,
        purpose: a.purpose,
        sort_order: a.sortOrder ?? 0,
        editorial_state: a.editorialState,
      });
    }
  }

  return {
    releaseRevision: fixture.revisionNumber,
    contentBaseline: fixture.contentBaseline,
    profile: {
      id: '00000000-0000-4000-8000-000000000100',
      source_key: fixture.profile.sourceKey,
      full_name: fixture.profile.fullName,
      wordmark: fixture.profile.wordmark,
      headline: fixture.profile.headline,
      hero_eyebrow: fixture.profile.heroEyebrow,
      hero_bio: fixture.profile.heroBio,
      about_heading: fixture.profile.aboutHeading,
      about_paragraphs: [...fixture.profile.aboutParagraphs],
      education: { ...fixture.profile.education },
      pathway_summary: { ...fixture.profile.pathwaySummary },
      contact: { ...fixture.profile.contact },
      verified_social_links: fixture.profile.verifiedSocialLinks.map((l) => ({ ...l })),
      seo: { ...fixture.profile.seo },
      section_visibility: {
        about: true,
        experience: true,
        selectedWork: true,
        expertise: true,
        awards: true,
        education: true,
        credentials: true,
        contact: true,
      },
      editorial_state: fixture.profile.editorialState,
      version: 1,
      updated_at: now,
    },
    experiences: fixture.experiences.map((e) => ({
      id: randomUUID(),
      source_key: e.sourceKey,
      organization: e.organization,
      role: e.role,
      period_label: e.periodLabel,
      is_current: Boolean(e.periodLabel?.includes('Present')),
      is_supplementary: e.isSupplementary,
      summary: e.summary,
      additional_note: e.additionalNote,
      focus_areas: [...e.focusAreas],
      related_project_slug: e.relatedProjectSlug,
      institution_logo_key: e.institutionLogoKey ?? null,
      sort_order: e.sortOrder,
      editorial_state: e.editorialState,
      version: 1,
      archived_at: null,
      updated_at: now,
    })),
    projects,
    innovations: fixture.innovations.map((i) => {
      const id = randomUUID();
      return {
        id,
        source_key: i.sourceKey,
        slug: i.slug,
        title: i.title,
        subtitle: i.subtitle,
        category: i.category,
        event_name: i.eventName,
        date_label: i.dateLabel,
        organization: i.organization,
        role: i.role,
        team_context: i.teamContext,
        outcome_label: i.outcomeLabel,
        summary: i.summary,
        related_project_id: i.relatedProjectSlug ? (projectIds.get(i.relatedProjectSlug) ?? null) : null,
        sort_order: i.sortOrder,
        editorial_state: i.editorialState,
        version: 1,
        archived_at: null,
        updated_at: now,
        detail: i.detail
          ? {
              id: randomUUID(),
              innovation_id: id,
              overview: i.detail.overview,
              problem_and_approach: i.detail.problemAndApproach,
              contribution: i.detail.contribution,
              evaluation_summary: i.detail.evaluationSummary,
              approved_metrics: i.detail.approvedMetrics,
              recognition: i.detail.recognition,
              extra_blocks: [],
              evidence_links: i.detail.evidenceLinks.map((l) => ({ ...l })),
              seo: { ...i.detail.seo },
              editorial_state: i.detail.editorialState,
              version: 1,
              updated_at: now,
            }
          : null,
      };
    }),
    credentials: fixture.credentials.map((c) => ({
      id: randomUUID(),
      source_key: c.sourceKey,
      group_key: c.groupKey,
      title: c.title,
      issuer: c.issuer,
      credential_type: c.credentialType,
      date_label: c.dateLabel,
      training_period: c.trainingPeriod,
      summary: c.summary,
      pathway_key: c.pathwayKey,
      approved_credential_id: null,
      verification_url: c.verificationUrl,
      related_innovation_slug: c.relatedInnovationSlug,
      featured_on_home: c.featuredOnHome,
      sort_order: c.sortOrder,
      editorial_state: c.editorialState,
      version: 1,
      archived_at: null,
      updated_at: now,
    })),
    expertise: fixture.expertise.map((g) => ({
      id: randomUUID(),
      source_key: g.sourceKey,
      label: g.label,
      technologies: [...g.technologies],
      skill_icons: {},
      evidence_note: g.evidenceNote,
      evidence_project_slugs: [...g.evidenceProjectSlugs],
      sort_order: g.sortOrder,
      editorial_state: g.editorialState,
      version: 1,
      archived_at: null,
      updated_at: now,
    })),
    assets,
    assetLinks,
    drafts: [],
    revisions: [],
    auditLogs: [],
    publishRuns: [],
    slugRedirects: [],
    blobData: new Map(),
    normalizedBlobData: new Map(),
    otpCooldownByEmail: new Map(),
    simulateDeployFailure: false,
  };
}

export function getTestStore(): TestStoreState {
  const g = globalThis as unknown as Record<string, TestStoreState | undefined>;
  if (!g[globalKey]) {
    g[globalKey] = createInitialTestStore();
  }
  return g[globalKey]!;
}

export function resetTestStore(): void {
  const g = globalThis as unknown as Record<string, TestStoreState | undefined>;
  g[globalKey] = createInitialTestStore();
}
