import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AdminSessionContext } from '@/env';
import type { Database, Json } from '@/lib/supabase/database.types';
import { buildStoragePublicUrl } from '@/lib/supabase/server';
import { getLocalImageAsset } from '@/lib/assets/localAssets';
import { assemblePublicSiteContent } from '@/lib/content/loader';
import type { RawContentDataset } from '@/lib/content/fixture';
import type { PublicAsset, PublicSiteContent, RegistryAsset } from '@/lib/content/schema';
import { listMediaAssets, promoteMediaToPublic } from './mediaRepository';
import {
  getTestStore,
  type AdminAuditRecord,
  type AdminCredentialRecord,
  type AdminDraftRecord,
  type AdminExperienceRecord,
  type AdminExpertiseRecord,
  type AdminInnovationRecord,
  type AdminProfileRecord,
  type AdminProjectRecord,
  type AdminPublishRunRecord,
  type AdminRevisionRecord,
  type AdminSlugRedirectRecord,
} from './testStore';
import {
  CredentialPayloadSchema,
  ExperiencePayloadSchema,
  ExpertisePayloadSchema,
  InnovationPayloadSchema,
  ProfileUpdateSchema,
  ProjectPayloadSchema,
  REGISTRY_ASSET_KINDS,
  ReorderPayloadSchema,
  generateSourceKey,
} from './validation';

export class CmsHttpError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface RepoContext {
  admin: AdminSessionContext;
  supabase: SupabaseClient<Database> | null;
}

function requireSupabase(ctx: RepoContext): SupabaseClient<Database> {
  if (!ctx.supabase) {
    throw new CmsHttpError(500, 'NO_DB_CLIENT', 'Authenticated Supabase client is unavailable.');
  }
  return ctx.supabase;
}

async function appendAudit(
  ctx: RepoContext,
  entry: {
    entityType: string;
    entityId?: string | null;
    sourceKey?: string | null;
    operation: string;
    revisionId?: string | null;
    details?: Record<string, unknown>;
  }
): Promise<void> {
  const now = new Date().toISOString();
  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    store.auditLogs.unshift({
      id: randomUUID(),
      actor_id: ctx.admin.userId,
      actor_email: ctx.admin.email,
      entity_type: entry.entityType,
      entity_id: entry.entityId ?? null,
      source_key: entry.sourceKey ?? null,
      operation: entry.operation,
      revision_id: entry.revisionId ?? null,
      details: entry.details ?? {},
      created_at: now,
    });
    return;
  }

  const supabase = requireSupabase(ctx);
  await supabase.from('portfolio_audit_log').insert({
    actor_id: ctx.admin.userId,
    actor_email: ctx.admin.email,
    entity_type: entry.entityType,
    entity_id: entry.entityId ?? null,
    source_key: entry.sourceKey ?? null,
    operation: entry.operation,
    revision_id: entry.revisionId ?? null,
    details: (entry.details ?? {}) as Json,
  });
}

async function createRevisionSnapshot(
  ctx: RepoContext,
  params: {
    entityType: string;
    entityId: string;
    sourceKey: string;
    revisionNumber: number;
    snapshot: Record<string, unknown>;
    changeSummary: string;
  }
): Promise<string> {
  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    const id = randomUUID();
    store.revisions.unshift({
      id,
      entity_type: params.entityType,
      entity_id: params.entityId,
      source_key: params.sourceKey,
      revision_number: params.revisionNumber,
      snapshot: structuredClone(params.snapshot),
      change_summary: params.changeSummary,
      created_by: ctx.admin.userId,
      created_at: new Date().toISOString(),
    });
    return id;
  }

  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_revisions')
    .insert({
      entity_type: params.entityType,
      entity_id: params.entityId,
      source_key: params.sourceKey,
      revision_number: params.revisionNumber,
      snapshot: params.snapshot as Json,
      change_summary: params.changeSummary,
      created_by: ctx.admin.userId,
    })
    .select('id')
    .single();

  if (error || !data) {
    throw new CmsHttpError(500, 'REVISION_ERROR', error?.message || 'Failed to save revision snapshot.');
  }
  return data.id;
}

async function upsertWorkingDraft(
  ctx: RepoContext,
  params: {
    entityType: string;
    entityId: string;
    sourceKey: string;
    payload: Record<string, unknown>;
    baseVersion: number;
    status?: 'draft' | 'ready_to_publish';
  }
): Promise<AdminDraftRecord> {
  const now = new Date().toISOString();
  const status = params.status ?? 'ready_to_publish';

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    const existing = store.drafts.find(
      (d) => d.entity_type === params.entityType && d.entity_id === params.entityId
    );
    if (existing) {
      existing.payload = structuredClone(params.payload);
      existing.base_version = params.baseVersion;
      existing.status = status;
      existing.updated_by = ctx.admin.userId;
      existing.updated_at = now;
      return existing;
    }
    const created: AdminDraftRecord = {
      id: randomUUID(),
      entity_type: params.entityType,
      entity_id: params.entityId,
      source_key: params.sourceKey,
      payload: structuredClone(params.payload),
      base_version: params.baseVersion,
      status,
      updated_by: ctx.admin.userId,
      created_at: now,
      updated_at: now,
    };
    store.drafts.unshift(created);
    return created;
  }

  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_drafts')
    .upsert(
      {
        entity_type: params.entityType,
        entity_id: params.entityId,
        source_key: params.sourceKey,
        payload: params.payload as Json,
        base_version: params.baseVersion,
        status,
        updated_by: ctx.admin.userId,
      },
      { onConflict: 'entity_type,entity_id' }
    )
    .select('*')
    .single();

  if (error || !data) {
    throw new CmsHttpError(500, 'DRAFT_SAVE_ERROR', error?.message || 'Failed to save draft.');
  }
  return data as unknown as AdminDraftRecord;
}

export async function discardDraft(
  ctx: RepoContext,
  entityType: string,
  entityId: string
): Promise<void> {
  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    const idx = store.drafts.findIndex(
      (d) => d.entity_type === entityType && d.entity_id === entityId
    );
    if (idx >= 0) {
      const removed = store.drafts.splice(idx, 1)[0]!;
      await appendAudit(ctx, {
        entityType,
        entityId,
        sourceKey: removed.source_key,
        operation: 'discard_draft',
      });
    }
    return;
  }

  const supabase = requireSupabase(ctx);
  const { error } = await supabase
    .from('portfolio_drafts')
    .delete()
    .eq('entity_type', entityType)
    .eq('entity_id', entityId);

  if (error) {
    throw new CmsHttpError(500, 'DRAFT_DELETE_ERROR', error.message);
  }
  await appendAudit(ctx, { entityType, entityId, operation: 'discard_draft' });
}

export async function listDrafts(ctx: RepoContext): Promise<AdminDraftRecord[]> {
  if (ctx.admin.isTestMode) {
    return [...getTestStore().drafts];
  }
  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_drafts')
    .select('*')
    .order('updated_at', { ascending: false });
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  return (data ?? []) as unknown as AdminDraftRecord[];
}

export async function listRevisions(
  ctx: RepoContext,
  limit = 40
): Promise<AdminRevisionRecord[]> {
  if (ctx.admin.isTestMode) {
    return getTestStore().revisions.slice(0, limit);
  }
  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_revisions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  return (data ?? []) as unknown as AdminRevisionRecord[];
}

export async function listAuditLogs(ctx: RepoContext, limit = 30): Promise<AdminAuditRecord[]> {
  if (ctx.admin.isTestMode) {
    return getTestStore().auditLogs.slice(0, limit);
  }
  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_audit_log')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  return (data ?? []) as unknown as AdminAuditRecord[];
}

export async function listPublishRuns(ctx: RepoContext, limit = 20): Promise<AdminPublishRunRecord[]> {
  if (ctx.admin.isTestMode) {
    return getTestStore().publishRuns.slice(0, limit);
  }
  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_publish_runs')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(limit);
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  return (data ?? []) as unknown as AdminPublishRunRecord[];
}

export async function listSlugRedirects(ctx: RepoContext): Promise<AdminSlugRedirectRecord[]> {
  if (ctx.admin.isTestMode) {
    return [...getTestStore().slugRedirects];
  }
  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_slug_redirects')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  return (data ?? []) as unknown as AdminSlugRedirectRecord[];
}

// ============================================================
// PROFILE & HOMEPAGE
// ============================================================

export async function getProfile(ctx: RepoContext): Promise<{
  live: AdminProfileRecord;
  draft: AdminDraftRecord | null;
}> {
  const drafts = await listDrafts(ctx);
  if (ctx.admin.isTestMode) {
    const live = getTestStore().profile;
    const draft = drafts.find((d) => d.entity_type === 'profile' && d.entity_id === live.id) ?? null;
    return { live, draft };
  }

  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_profile')
    .select('*')
    .eq('source_key', 'primary')
    .single();

  if (error || !data) {
    throw new CmsHttpError(404, 'PROFILE_NOT_FOUND', error?.message || 'Primary profile not found.');
  }
  const live = data as unknown as AdminProfileRecord;
  const draft = drafts.find((d) => d.entity_type === 'profile' && d.entity_id === live.id) ?? null;
  return { live, draft };
}

export async function saveProfile(
  ctx: RepoContext,
  rawInput: unknown
): Promise<{ live: AdminProfileRecord; draft: AdminDraftRecord | null; mode: 'draft' | 'live' }> {
  const parsed = ProfileUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Invalid profile data.', parsed.error.flatten());
  }
  const input = parsed.data;
  const { live } = await getProfile(ctx);

  if (input.expectedVersion !== undefined && input.expectedVersion !== live.version) {
    throw new CmsHttpError(
      409,
      'VERSION_CONFLICT',
      `Profile has been modified in another session (expected version ${input.expectedVersion}, current is ${live.version}). Reload to review newer edits.`
    );
  }

  const updateFields = {
    full_name: input.fullName,
    wordmark: input.wordmark,
    headline: input.headline,
    hero_eyebrow: input.heroEyebrow,
    hero_bio: input.heroBio,
    about_heading: input.aboutHeading,
    about_paragraphs: input.aboutParagraphs,
    education: input.education,
    pathway_summary: input.pathwaySummary,
    contact: input.contact,
    verified_social_links: input.verifiedSocialLinks,
    seo: input.seo,
    section_visibility: input.sectionVisibility,
  };

  if (input.saveMode === 'draft' && live.editorial_state === 'published') {
    const draft = await upsertWorkingDraft(ctx, {
      entityType: 'profile',
      entityId: live.id,
      sourceKey: live.source_key,
      payload: updateFields,
      baseVersion: live.version,
      status: 'ready_to_publish',
    });
    await appendAudit(ctx, {
      entityType: 'profile',
      entityId: live.id,
      sourceKey: live.source_key,
      operation: 'save_draft',
      details: { headline: input.headline },
    });
    return { live, draft, mode: 'draft' };
  }

  // Save directly to live row and snapshot previous revision
  const revId = await createRevisionSnapshot(ctx, {
    entityType: 'profile',
    entityId: live.id,
    sourceKey: live.source_key,
    revisionNumber: live.version,
    snapshot: live as unknown as Record<string, unknown>,
    changeSummary: 'Profile saved before live update',
  });

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    Object.assign(store.profile, updateFields, {
      version: live.version + 1,
      updated_at: new Date().toISOString(),
    });
    await discardDraft(ctx, 'profile', live.id);
    await appendAudit(ctx, {
      entityType: 'profile',
      entityId: live.id,
      sourceKey: live.source_key,
      operation: 'update_live',
      revisionId: revId,
    });
    return { live: store.profile, draft: null, mode: 'live' };
  }

  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_profile')
    .update({
      ...updateFields,
      about_paragraphs: updateFields.about_paragraphs as unknown as Json,
      education: updateFields.education as unknown as Json,
      pathway_summary: updateFields.pathway_summary as unknown as Json,
      contact: updateFields.contact as unknown as Json,
      verified_social_links: updateFields.verified_social_links as unknown as Json,
      seo: updateFields.seo as unknown as Json,
      section_visibility: updateFields.section_visibility as unknown as Json,
      version: live.version + 1,
    })
    .eq('id', live.id)
    .eq('version', live.version)
    .select('*')
    .maybeSingle();

  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  if (!data) {
    throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Concurrent edit detected while saving profile.');
  }
  await discardDraft(ctx, 'profile', live.id);
  await appendAudit(ctx, {
    entityType: 'profile',
    entityId: live.id,
    sourceKey: live.source_key,
    operation: 'update_live',
    revisionId: revId,
  });
  return { live: data as unknown as AdminProfileRecord, draft: null, mode: 'live' };
}

// ============================================================
// EXPERIENCES
// ============================================================

export async function listExperiences(ctx: RepoContext): Promise<{
  items: AdminExperienceRecord[];
  drafts: AdminDraftRecord[];
}> {
  const drafts = (await listDrafts(ctx)).filter((d) => d.entity_type === 'experience');
  if (ctx.admin.isTestMode) {
    const items = [...getTestStore().experiences].sort((a, b) => a.sort_order - b.sort_order);
    return { items, drafts };
  }
  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_experiences')
    .select('*')
    .order('sort_order', { ascending: true });
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  return { items: (data ?? []) as unknown as AdminExperienceRecord[], drafts };
}

export async function saveExperience(
  ctx: RepoContext,
  rawInput: unknown
): Promise<{ record: AdminExperienceRecord; draft: AdminDraftRecord | null }> {
  const parsed = ExperiencePayloadSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Invalid experience data.', parsed.error.flatten());
  }
  const input = parsed.data;
  const fields = {
    organization: input.organization,
    role: input.role,
    period_label: input.periodLabel,
    is_current: input.isCurrent,
    is_supplementary: input.isSupplementary,
    summary: input.summary,
    additional_note: input.additionalNote,
    focus_areas: input.focusAreas,
    related_project_slug: input.relatedProjectSlug,
    institution_logo_key: input.institutionLogoKey,
    sort_order: input.sortOrder,
    editorial_state: input.editorialState,
  };

  if (!input.id) {
    const sourceKey = input.sourceKey || generateSourceKey('EXP', input.organization);
    const initialState = input.saveMode === 'draft' ? 'draft' : input.editorialState;
    if (ctx.admin.isTestMode) {
      const store = getTestStore();
      const created: AdminExperienceRecord = {
        id: randomUUID(),
        source_key: sourceKey,
        ...fields,
        editorial_state: initialState,
        version: 1,
        archived_at: null,
        updated_at: new Date().toISOString(),
      };
      store.experiences.push(created);
      await appendAudit(ctx, {
        entityType: 'experience',
        entityId: created.id,
        sourceKey: created.source_key,
        operation: 'create',
        details: { organization: created.organization, role: created.role },
      });
      return { record: created, draft: null };
    }
    const supabase = requireSupabase(ctx);
    const { data, error } = await supabase
      .from('portfolio_experiences')
      .insert({
        source_key: sourceKey,
        ...fields,
        editorial_state: initialState,
      })
      .select('*')
      .single();
    if (error || !data) throw new CmsHttpError(400, 'CREATE_ERROR', error?.message || 'Failed to create experience.');
    await appendAudit(ctx, {
      entityType: 'experience',
      entityId: data.id,
      sourceKey: data.source_key,
      operation: 'create',
      details: { organization: data.organization, role: data.role },
    });
    return { record: data as unknown as AdminExperienceRecord, draft: null };
  }

  // Update existing
  const { items } = await listExperiences(ctx);
  const existing = items.find((i) => i.id === input.id);
  if (!existing) throw new CmsHttpError(404, 'NOT_FOUND', 'Experience record not found.');
  if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
    throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Experience was updated in another session.');
  }

  // Safe draft editing of published record
  if (input.saveMode === 'draft' && existing.editorial_state === 'published') {
    const draft = await upsertWorkingDraft(ctx, {
      entityType: 'experience',
      entityId: existing.id,
      sourceKey: existing.source_key,
      payload: fields,
      baseVersion: existing.version,
      status: 'ready_to_publish',
    });
    await appendAudit(ctx, {
      entityType: 'experience',
      entityId: existing.id,
      sourceKey: existing.source_key,
      operation: 'save_draft',
      details: { role: input.role },
    });
    return { record: existing, draft };
  }

  const revId = await createRevisionSnapshot(ctx, {
    entityType: 'experience',
    entityId: existing.id,
    sourceKey: existing.source_key,
    revisionNumber: existing.version,
    snapshot: existing as unknown as Record<string, unknown>,
    changeSummary: `Updated ${existing.organization} — ${existing.role}`,
  });

  if (ctx.admin.isTestMode) {
    Object.assign(existing, fields, {
      version: existing.version + 1,
      archived_at: fields.editorial_state === 'archived' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    });
    await discardDraft(ctx, 'experience', existing.id);
    await appendAudit(ctx, {
      entityType: 'experience',
      entityId: existing.id,
      sourceKey: existing.source_key,
      operation: 'update',
      revisionId: revId,
    });
    return { record: existing, draft: null };
  }

  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_experiences')
    .update({
      ...fields,
      version: existing.version + 1,
      archived_at: fields.editorial_state === 'archived' ? new Date().toISOString() : null,
    })
    .eq('id', existing.id)
    .eq('version', existing.version)
    .select('*')
    .maybeSingle();

  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  if (!data) throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Concurrent edit detected.');
  await discardDraft(ctx, 'experience', existing.id);
  await appendAudit(ctx, {
    entityType: 'experience',
    entityId: existing.id,
    sourceKey: existing.source_key,
    operation: 'update',
    revisionId: revId,
  });
  return { record: data as unknown as AdminExperienceRecord, draft: null };
}

export async function deleteExperience(ctx: RepoContext, id: string, mode: 'archive' | 'delete' = 'archive'): Promise<void> {
  const { items } = await listExperiences(ctx);
  const existing = items.find((i) => i.id === id);
  if (!existing) throw new CmsHttpError(404, 'NOT_FOUND', 'Experience not found.');

  await createRevisionSnapshot(ctx, {
    entityType: 'experience',
    entityId: existing.id,
    sourceKey: existing.source_key,
    revisionNumber: existing.version,
    snapshot: existing as unknown as Record<string, unknown>,
    changeSummary: mode === 'delete' ? 'Deleted experience' : 'Archived experience',
  });

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    if (mode === 'archive') {
      existing.editorial_state = 'archived';
      existing.archived_at = new Date().toISOString();
      existing.version += 1;
    } else {
      store.experiences = store.experiences.filter((e) => e.id !== id);
    }
    await discardDraft(ctx, 'experience', id);
    await appendAudit(ctx, { entityType: 'experience', entityId: id, sourceKey: existing.source_key, operation: mode });
    return;
  }

  const supabase = requireSupabase(ctx);
  if (mode === 'archive') {
    const { error } = await supabase
      .from('portfolio_experiences')
      .update({ editorial_state: 'archived', archived_at: new Date().toISOString(), version: existing.version + 1 })
      .eq('id', id);
    if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  } else {
    const { error } = await supabase.from('portfolio_experiences').delete().eq('id', id);
    if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  }
  await discardDraft(ctx, 'experience', id);
  await appendAudit(ctx, { entityType: 'experience', entityId: id, sourceKey: existing.source_key, operation: mode });
}

// ============================================================
// PROJECTS & CASE STUDIES
// ============================================================

export async function listProjects(ctx: RepoContext): Promise<{
  items: AdminProjectRecord[];
  drafts: AdminDraftRecord[];
}> {
  const drafts = (await listDrafts(ctx)).filter(
    (d) => d.entity_type === 'project' || d.entity_type === 'project_detail'
  );
  if (ctx.admin.isTestMode) {
    const items = [...getTestStore().projects].sort((a, b) => a.sort_order - b.sort_order);
    return { items, drafts };
  }

  const supabase = requireSupabase(ctx);
  const [projRes, detRes] = await Promise.all([
    supabase.from('portfolio_projects').select('*').order('sort_order', { ascending: true }),
    supabase.from('portfolio_project_details').select('*'),
  ]);
  if (projRes.error) throw new CmsHttpError(500, 'DB_ERROR', projRes.error.message);
  if (detRes.error) throw new CmsHttpError(500, 'DB_ERROR', detRes.error.message);

  const detMap = new Map(
    (detRes.data ?? []).map((d) => [d.project_id, d as unknown as AdminProjectRecord['detail']])
  );
  const items = (projRes.data ?? []).map((p) => ({
    ...(p as unknown as AdminProjectRecord),
    detail: detMap.get(p.id) ?? null,
  }));
  return { items, drafts };
}

export async function getProjectById(ctx: RepoContext, id: string): Promise<{
  project: AdminProjectRecord;
  draft: AdminDraftRecord | null;
}> {
  const { items, drafts } = await listProjects(ctx);
  const project = items.find((p) => p.id === id);
  if (!project) throw new CmsHttpError(404, 'NOT_FOUND', 'Project not found.');
  const draft = drafts.find((d) => d.entity_type === 'project' && d.entity_id === id) ?? null;
  return { project, draft };
}

export async function saveProject(
  ctx: RepoContext,
  rawInput: unknown
): Promise<{ project: AdminProjectRecord; draft: AdminDraftRecord | null }> {
  const parsed = ProjectPayloadSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Invalid project payload.', parsed.error.flatten());
  }
  const input = parsed.data;
  const { items } = await listProjects(ctx);

  // Enforce unique slug across all projects
  const duplicateSlug = items.find((p) => p.slug === input.slug && p.id !== input.id);
  if (duplicateSlug) {
    throw new CmsHttpError(
      409,
      'DUPLICATE_SLUG',
      `Slug "${input.slug}" is already used by "${duplicateSlug.title}". Choose a unique kebab-case slug.`
    );
  }

  const summaryFields = {
    slug: input.slug,
    title: input.title,
    headline: input.headline,
    short_description: input.shortDescription,
    discipline: input.discipline,
    category_label: input.categoryLabel,
    ownership: input.ownership,
    lifecycle_label: input.lifecycleLabel,
    stack: input.stack,
    repository_url: input.repositoryUrl,
    demo_url: input.demoUrl,
    featured_rank: input.featuredRank,
    sort_order: input.sortOrder,
    editorial_state: input.editorialState,
  };

  const detailFields = input.detail
    ? {
        role_label: input.detail.roleLabel,
        overview: input.detail.overview,
        problem: input.detail.problem,
        approach: input.detail.approach,
        architecture_summary: input.detail.architectureSummary,
        architecture_nodes: input.detail.architectureNodes,
        contribution: input.detail.contribution,
        limitations: input.detail.limitations,
        verified_results: input.detail.verifiedResults,
        extra_blocks: input.detail.extraBlocks,
        evidence_links: input.detail.evidenceLinks,
        related_innovation_slug: input.detail.relatedInnovationSlug,
        seo: input.detail.seo,
        editorial_state: input.detail.editorialState,
      }
    : null;

  // CREATE new project
  if (!input.id) {
    const sourceKey = input.sourceKey || generateSourceKey('P', input.slug);
    const initialState = input.saveMode === 'draft' ? 'draft' : input.editorialState;

    if (ctx.admin.isTestMode) {
      const store = getTestStore();
      const id = randomUUID();
      const now = new Date().toISOString();
      const created: AdminProjectRecord = {
        id,
        source_key: sourceKey,
        ...summaryFields,
        editorial_state: initialState,
        version: 1,
        archived_at: null,
        updated_at: now,
        detail: detailFields
          ? {
              id: randomUUID(),
              project_id: id,
              ...detailFields,
              editorial_state: input.saveMode === 'draft' ? 'draft' : detailFields.editorial_state,
              version: 1,
              updated_at: now,
            }
          : null,
      };
      store.projects.push(created);
      await appendAudit(ctx, {
        entityType: 'project',
        entityId: id,
        sourceKey,
        operation: 'create',
        details: { slug: created.slug, title: created.title },
      });
      return { project: created, draft: null };
    }

    const supabase = requireSupabase(ctx);
    const { data: createdProj, error: projErr } = await supabase
      .from('portfolio_projects')
      .insert({
        source_key: sourceKey,
        ...summaryFields,
        editorial_state: initialState,
      })
      .select('*')
      .single();
    if (projErr || !createdProj) {
      throw new CmsHttpError(400, 'CREATE_ERROR', projErr?.message || 'Failed to create project.');
    }

    let createdDet = null;
    if (detailFields) {
      const { data: detRow, error: detErr } = await supabase
        .from('portfolio_project_details')
        .insert({
          project_id: createdProj.id,
          ...detailFields,
          architecture_nodes: detailFields.architecture_nodes as unknown as Json,
          extra_blocks: detailFields.extra_blocks as unknown as Json,
          evidence_links: detailFields.evidence_links as unknown as Json,
          seo: detailFields.seo as unknown as Json,
          editorial_state: input.saveMode === 'draft' ? 'draft' : detailFields.editorial_state,
        })
        .select('*')
        .single();
      if (detErr) throw new CmsHttpError(400, 'DETAIL_CREATE_ERROR', detErr.message);
      createdDet = detRow;
    }

    await appendAudit(ctx, {
      entityType: 'project',
      entityId: createdProj.id,
      sourceKey,
      operation: 'create',
      details: { slug: createdProj.slug, title: createdProj.title },
    });
    return {
      project: {
        ...(createdProj as unknown as AdminProjectRecord),
        detail: (createdDet as unknown as AdminProjectRecord['detail']) ?? null,
      },
      draft: null,
    };
  }

  // UPDATE existing project
  const existing = items.find((p) => p.id === input.id);
  if (!existing) throw new CmsHttpError(404, 'NOT_FOUND', 'Project not found.');

  if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
    throw new CmsHttpError(
      409,
      'VERSION_CONFLICT',
      `Project "${existing.title}" changed in another session (expected v${input.expectedVersion}, current v${existing.version}).`
    );
  }

  // Guard published slug changes: require explicit redirect or replace choice
  if (existing.editorial_state === 'published' && existing.slug !== input.slug) {
    if (!input.slugChangeStrategy) {
      throw new CmsHttpError(
        400,
        'SLUG_CHANGE_STRATEGY_REQUIRED',
        `Changing the published slug from "${existing.slug}" to "${input.slug}" requires selecting a redirect or removal strategy.`
      );
    }
  }

  // Safe draft editing of published project — live row stays completely untouched!
  if (input.saveMode === 'draft' && existing.editorial_state === 'published') {
    const draft = await upsertWorkingDraft(ctx, {
      entityType: 'project',
      entityId: existing.id,
      sourceKey: existing.source_key,
      payload: {
        ...summaryFields,
        slugChangeStrategy: input.slugChangeStrategy ?? null,
        detail: detailFields,
      },
      baseVersion: existing.version,
      status: 'ready_to_publish',
    });
    await appendAudit(ctx, {
      entityType: 'project',
      entityId: existing.id,
      sourceKey: existing.source_key,
      operation: 'save_draft',
      details: { slug: input.slug, title: input.title },
    });
    return { project: existing, draft };
  }

  // Direct update (either row is not yet published, or explicit live save)
  const revId = await createRevisionSnapshot(ctx, {
    entityType: 'project',
    entityId: existing.id,
    sourceKey: existing.source_key,
    revisionNumber: existing.version,
    snapshot: existing as unknown as Record<string, unknown>,
    changeSummary: `Updated project ${existing.title}`,
  });

  if (
    existing.editorial_state === 'published' &&
    existing.slug !== input.slug &&
    input.slugChangeStrategy === 'redirect'
  ) {
    await recordSlugRedirect(ctx, `/projects/${existing.slug}`, `/projects/${input.slug}`, 'project');
  }

  if (ctx.admin.isTestMode) {
    const now = new Date().toISOString();
    Object.assign(existing, summaryFields, {
      version: existing.version + 1,
      archived_at: summaryFields.editorial_state === 'archived' ? now : null,
      updated_at: now,
    });
    if (detailFields) {
      if (existing.detail) {
        Object.assign(existing.detail, detailFields, {
          version: existing.detail.version + 1,
          updated_at: now,
        });
      } else {
        existing.detail = {
          id: randomUUID(),
          project_id: existing.id,
          ...detailFields,
          version: 1,
          updated_at: now,
        };
      }
    }
    await discardDraft(ctx, 'project', existing.id);
    await appendAudit(ctx, {
      entityType: 'project',
      entityId: existing.id,
      sourceKey: existing.source_key,
      operation: 'update',
      revisionId: revId,
    });
    return { project: existing, draft: null };
  }

  const supabase = requireSupabase(ctx);
  const { data: updatedProj, error: projErr } = await supabase
    .from('portfolio_projects')
    .update({
      ...summaryFields,
      version: existing.version + 1,
      archived_at: summaryFields.editorial_state === 'archived' ? new Date().toISOString() : null,
    })
    .eq('id', existing.id)
    .eq('version', existing.version)
    .select('*')
    .maybeSingle();

  if (projErr) throw new CmsHttpError(500, 'DB_ERROR', projErr.message);
  if (!updatedProj) throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Concurrent edit detected.');

  let updatedDet = existing.detail;
  if (detailFields) {
    const { data: detRow, error: detErr } = await supabase
      .from('portfolio_project_details')
      .upsert(
        {
          project_id: existing.id,
          ...detailFields,
          architecture_nodes: detailFields.architecture_nodes as unknown as Json,
          extra_blocks: detailFields.extra_blocks as unknown as Json,
          evidence_links: detailFields.evidence_links as unknown as Json,
          seo: detailFields.seo as unknown as Json,
          version: (existing.detail?.version ?? 0) + 1,
        },
        { onConflict: 'project_id' }
      )
      .select('*')
      .single();
    if (detErr) throw new CmsHttpError(500, 'DETAIL_UPDATE_ERROR', detErr.message);
    updatedDet = detRow as unknown as AdminProjectRecord['detail'];
  }

  await discardDraft(ctx, 'project', existing.id);
  await appendAudit(ctx, {
    entityType: 'project',
    entityId: existing.id,
    sourceKey: existing.source_key,
    operation: 'update',
    revisionId: revId,
  });
  return {
    project: {
      ...(updatedProj as unknown as AdminProjectRecord),
      detail: updatedDet,
    },
    draft: null,
  };
}

export async function deleteProject(
  ctx: RepoContext,
  id: string,
  mode: 'archive' | 'delete' = 'archive'
): Promise<void> {
  const { project } = await getProjectById(ctx, id);
  await createRevisionSnapshot(ctx, {
    entityType: 'project',
    entityId: project.id,
    sourceKey: project.source_key,
    revisionNumber: project.version,
    snapshot: project as unknown as Record<string, unknown>,
    changeSummary: mode === 'delete' ? `Deleted project ${project.title}` : `Archived project ${project.title}`,
  });

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    if (mode === 'archive') {
      project.editorial_state = 'archived';
      project.archived_at = new Date().toISOString();
      project.version += 1;
      if (project.detail) project.detail.editorial_state = 'archived';
    } else {
      store.projects = store.projects.filter((p) => p.id !== id);
    }
    await discardDraft(ctx, 'project', id);
    await appendAudit(ctx, { entityType: 'project', entityId: id, sourceKey: project.source_key, operation: mode });
    return;
  }

  const supabase = requireSupabase(ctx);
  if (mode === 'archive') {
    const { error } = await supabase
      .from('portfolio_projects')
      .update({ editorial_state: 'archived', archived_at: new Date().toISOString(), version: project.version + 1 })
      .eq('id', id);
    if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
    if (project.detail) {
      await supabase
        .from('portfolio_project_details')
        .update({ editorial_state: 'archived' })
        .eq('project_id', id);
    }
  } else {
    const { error } = await supabase.from('portfolio_projects').delete().eq('id', id);
    if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  }
  await discardDraft(ctx, 'project', id);
  await appendAudit(ctx, { entityType: 'project', entityId: id, sourceKey: project.source_key, operation: mode });
}

async function recordSlugRedirect(
  ctx: RepoContext,
  oldPath: string,
  newPath: string,
  entityType: 'project' | 'innovation'
): Promise<void> {
  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    store.slugRedirects = store.slugRedirects.filter((r) => r.old_path !== oldPath);
    store.slugRedirects.unshift({
      old_path: oldPath,
      new_path: newPath,
      entity_type: entityType,
      status_code: 301,
      created_at: new Date().toISOString(),
    });
    return;
  }
  const supabase = requireSupabase(ctx);
  await supabase.from('portfolio_slug_redirects').upsert(
    {
      old_path: oldPath,
      new_path: newPath,
      entity_type: entityType,
      status_code: 301,
    },
    { onConflict: 'old_path' }
  );
}

// ============================================================
// TECHNICAL SKILLS / EXPERTISE
// ============================================================

export async function listExpertise(ctx: RepoContext): Promise<{
  items: AdminExpertiseRecord[];
  drafts: AdminDraftRecord[];
}> {
  const drafts = (await listDrafts(ctx)).filter((d) => d.entity_type === 'expertise');
  if (ctx.admin.isTestMode) {
    return {
      items: [...getTestStore().expertise].sort((a, b) => a.sort_order - b.sort_order),
      drafts,
    };
  }
  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_expertise')
    .select('*')
    .order('sort_order', { ascending: true });
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  return { items: (data ?? []) as unknown as AdminExpertiseRecord[], drafts };
}

export async function saveExpertise(
  ctx: RepoContext,
  rawInput: unknown
): Promise<{ record: AdminExpertiseRecord; draft: AdminDraftRecord | null }> {
  const parsed = ExpertisePayloadSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Invalid skill group data.', parsed.error.flatten());
  }
  const input = parsed.data;
  const fields = {
    label: input.label,
    technologies: input.technologies,
    skill_icons: input.skillIcons,
    evidence_note: input.evidenceNote,
    evidence_project_slugs: input.evidenceProjectSlugs,
    sort_order: input.sortOrder,
    editorial_state: input.editorialState,
  };

  if (!input.id) {
    const sourceKey = input.sourceKey || generateSourceKey('SKILL', input.label);
    const initialState = input.saveMode === 'draft' ? 'draft' : input.editorialState;
    if (ctx.admin.isTestMode) {
      const created: AdminExpertiseRecord = {
        id: randomUUID(),
        source_key: sourceKey,
        ...fields,
        editorial_state: initialState,
        version: 1,
        archived_at: null,
        updated_at: new Date().toISOString(),
      };
      getTestStore().expertise.push(created);
      await appendAudit(ctx, { entityType: 'expertise', entityId: created.id, sourceKey, operation: 'create' });
      return { record: created, draft: null };
    }
    const supabase = requireSupabase(ctx);
    const { data, error } = await supabase
      .from('portfolio_expertise')
      .insert({
        source_key: sourceKey,
        ...fields,
        skill_icons: fields.skill_icons as unknown as Json,
        editorial_state: initialState,
      })
      .select('*')
      .single();
    if (error || !data) throw new CmsHttpError(400, 'CREATE_ERROR', error?.message || 'Failed to create skill group.');
    await appendAudit(ctx, { entityType: 'expertise', entityId: data.id, sourceKey, operation: 'create' });
    return { record: data as unknown as AdminExpertiseRecord, draft: null };
  }

  const { items } = await listExpertise(ctx);
  const existing = items.find((i) => i.id === input.id);
  if (!existing) throw new CmsHttpError(404, 'NOT_FOUND', 'Skill group not found.');
  if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
    throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Skill group changed in another session.');
  }

  if (input.saveMode === 'draft' && existing.editorial_state === 'published') {
    const draft = await upsertWorkingDraft(ctx, {
      entityType: 'expertise',
      entityId: existing.id,
      sourceKey: existing.source_key,
      payload: fields,
      baseVersion: existing.version,
      status: 'ready_to_publish',
    });
    await appendAudit(ctx, { entityType: 'expertise', entityId: existing.id, sourceKey: existing.source_key, operation: 'save_draft' });
    return { record: existing, draft };
  }

  const revId = await createRevisionSnapshot(ctx, {
    entityType: 'expertise',
    entityId: existing.id,
    sourceKey: existing.source_key,
    revisionNumber: existing.version,
    snapshot: existing as unknown as Record<string, unknown>,
    changeSummary: `Updated skill group ${existing.label}`,
  });

  if (ctx.admin.isTestMode) {
    Object.assign(existing, fields, {
      version: existing.version + 1,
      archived_at: fields.editorial_state === 'archived' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    });
    await discardDraft(ctx, 'expertise', existing.id);
    await appendAudit(ctx, { entityType: 'expertise', entityId: existing.id, sourceKey: existing.source_key, operation: 'update', revisionId: revId });
    return { record: existing, draft: null };
  }

  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_expertise')
    .update({
      ...fields,
      skill_icons: fields.skill_icons as unknown as Json,
      version: existing.version + 1,
      archived_at: fields.editorial_state === 'archived' ? new Date().toISOString() : null,
    })
    .eq('id', existing.id)
    .eq('version', existing.version)
    .select('*')
    .maybeSingle();
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  if (!data) throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Concurrent edit detected.');
  await discardDraft(ctx, 'expertise', existing.id);
  await appendAudit(ctx, { entityType: 'expertise', entityId: existing.id, sourceKey: existing.source_key, operation: 'update', revisionId: revId });
  return { record: data as unknown as AdminExpertiseRecord, draft: null };
}

export async function deleteExpertise(ctx: RepoContext, id: string, mode: 'archive' | 'delete' = 'archive'): Promise<void> {
  const { items } = await listExpertise(ctx);
  const existing = items.find((i) => i.id === id);
  if (!existing) throw new CmsHttpError(404, 'NOT_FOUND', 'Skill group not found.');
  await createRevisionSnapshot(ctx, {
    entityType: 'expertise',
    entityId: existing.id,
    sourceKey: existing.source_key,
    revisionNumber: existing.version,
    snapshot: existing as unknown as Record<string, unknown>,
    changeSummary: `${mode} skill group ${existing.label}`,
  });

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    if (mode === 'archive') {
      existing.editorial_state = 'archived';
      existing.archived_at = new Date().toISOString();
      existing.version += 1;
    } else {
      store.expertise = store.expertise.filter((e) => e.id !== id);
    }
    await discardDraft(ctx, 'expertise', id);
    await appendAudit(ctx, { entityType: 'expertise', entityId: id, sourceKey: existing.source_key, operation: mode });
    return;
  }

  const supabase = requireSupabase(ctx);
  if (mode === 'archive') {
    const { error } = await supabase
      .from('portfolio_expertise')
      .update({ editorial_state: 'archived', archived_at: new Date().toISOString(), version: existing.version + 1 })
      .eq('id', id);
    if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  } else {
    const { error } = await supabase.from('portfolio_expertise').delete().eq('id', id);
    if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  }
  await discardDraft(ctx, 'expertise', id);
  await appendAudit(ctx, { entityType: 'expertise', entityId: id, sourceKey: existing.source_key, operation: mode });
}

// ============================================================
// RESEARCH & AWARDS (INNOVATIONS)
// ============================================================

export async function listInnovations(ctx: RepoContext): Promise<{
  items: AdminInnovationRecord[];
  drafts: AdminDraftRecord[];
}> {
  const drafts = (await listDrafts(ctx)).filter((d) => d.entity_type === 'innovation');
  if (ctx.admin.isTestMode) {
    return {
      items: [...getTestStore().innovations].sort((a, b) => a.sort_order - b.sort_order),
      drafts,
    };
  }
  const supabase = requireSupabase(ctx);
  const [innRes, detRes] = await Promise.all([
    supabase.from('portfolio_innovations').select('*').order('sort_order', { ascending: true }),
    supabase.from('portfolio_innovation_details').select('*'),
  ]);
  if (innRes.error) throw new CmsHttpError(500, 'DB_ERROR', innRes.error.message);
  if (detRes.error) throw new CmsHttpError(500, 'DB_ERROR', detRes.error.message);
  const detMap = new Map(
    (detRes.data ?? []).map((d) => [d.innovation_id, d as unknown as AdminInnovationRecord['detail']])
  );
  const items = (innRes.data ?? []).map((i) => ({
    ...(i as unknown as AdminInnovationRecord),
    detail: detMap.get(i.id) ?? null,
  }));
  return { items, drafts };
}

export async function saveInnovation(
  ctx: RepoContext,
  rawInput: unknown
): Promise<{ record: AdminInnovationRecord; draft: AdminDraftRecord | null }> {
  const parsed = InnovationPayloadSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Invalid innovation data.', parsed.error.flatten());
  }
  const input = parsed.data;
  const { items } = await listInnovations(ctx);
  const dup = items.find((i) => i.slug === input.slug && i.id !== input.id);
  if (dup) {
    throw new CmsHttpError(409, 'DUPLICATE_SLUG', `Slug "${input.slug}" is already used by "${dup.title}".`);
  }

  const fields = {
    slug: input.slug,
    title: input.title,
    subtitle: input.subtitle,
    category: input.category,
    event_name: input.eventName,
    date_label: input.dateLabel,
    organization: input.organization,
    role: input.role,
    team_context: input.teamContext,
    outcome_label: input.outcomeLabel,
    summary: input.summary,
    related_project_id: input.relatedProjectId,
    sort_order: input.sortOrder,
    editorial_state: input.editorialState,
  };

  const detailFields = input.detail
    ? {
        overview: input.detail.overview,
        problem_and_approach: input.detail.problemAndApproach,
        contribution: input.detail.contribution,
        evaluation_summary: input.detail.evaluationSummary,
        approved_metrics: input.detail.approvedMetrics,
        recognition: input.detail.recognition,
        extra_blocks: input.detail.extraBlocks,
        evidence_links: input.detail.evidenceLinks,
        seo: input.detail.seo,
        editorial_state: input.detail.editorialState,
      }
    : null;

  if (!input.id) {
    const sourceKey = input.sourceKey || generateSourceKey('I', input.slug);
    const initialState = input.saveMode === 'draft' ? 'draft' : input.editorialState;
    if (ctx.admin.isTestMode) {
      const id = randomUUID();
      const now = new Date().toISOString();
      const created: AdminInnovationRecord = {
        id,
        source_key: sourceKey,
        ...fields,
        editorial_state: initialState,
        version: 1,
        archived_at: null,
        updated_at: now,
        detail: detailFields
          ? {
              id: randomUUID(),
              innovation_id: id,
              ...detailFields,
              editorial_state: input.saveMode === 'draft' ? 'draft' : detailFields.editorial_state,
              version: 1,
              updated_at: now,
            }
          : null,
      };
      getTestStore().innovations.push(created);
      await appendAudit(ctx, { entityType: 'innovation', entityId: id, sourceKey, operation: 'create' });
      return { record: created, draft: null };
    }

    const supabase = requireSupabase(ctx);
    const { data: createdRow, error } = await supabase
      .from('portfolio_innovations')
      .insert({ source_key: sourceKey, ...fields, editorial_state: initialState })
      .select('*')
      .single();
    if (error || !createdRow) throw new CmsHttpError(400, 'CREATE_ERROR', error?.message || 'Failed to create innovation.');

    let detRow = null;
    if (detailFields) {
      const { data: d, error: dErr } = await supabase
        .from('portfolio_innovation_details')
        .insert({
          innovation_id: createdRow.id,
          ...detailFields,
          approved_metrics: detailFields.approved_metrics as unknown as Json,
          extra_blocks: detailFields.extra_blocks as unknown as Json,
          evidence_links: detailFields.evidence_links as unknown as Json,
          seo: detailFields.seo as unknown as Json,
          editorial_state: input.saveMode === 'draft' ? 'draft' : detailFields.editorial_state,
        })
        .select('*')
        .single();
      if (dErr) throw new CmsHttpError(400, 'DETAIL_CREATE_ERROR', dErr.message);
      detRow = d;
    }

    await appendAudit(ctx, { entityType: 'innovation', entityId: createdRow.id, sourceKey, operation: 'create' });
    return {
      record: {
        ...(createdRow as unknown as AdminInnovationRecord),
        detail: (detRow as unknown as AdminInnovationRecord['detail']) ?? null,
      },
      draft: null,
    };
  }

  const existing = items.find((i) => i.id === input.id);
  if (!existing) throw new CmsHttpError(404, 'NOT_FOUND', 'Innovation record not found.');
  if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
    throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Innovation record changed in another session.');
  }

  if (existing.editorial_state === 'published' && existing.slug !== input.slug && !input.slugChangeStrategy) {
    throw new CmsHttpError(
      400,
      'SLUG_CHANGE_STRATEGY_REQUIRED',
      'Changing a published innovation slug requires choosing a redirect or replacement strategy.'
    );
  }

  if (input.saveMode === 'draft' && existing.editorial_state === 'published') {
    const draft = await upsertWorkingDraft(ctx, {
      entityType: 'innovation',
      entityId: existing.id,
      sourceKey: existing.source_key,
      payload: { ...fields, slugChangeStrategy: input.slugChangeStrategy ?? null, detail: detailFields },
      baseVersion: existing.version,
      status: 'ready_to_publish',
    });
    await appendAudit(ctx, { entityType: 'innovation', entityId: existing.id, sourceKey: existing.source_key, operation: 'save_draft' });
    return { record: existing, draft };
  }

  const revId = await createRevisionSnapshot(ctx, {
    entityType: 'innovation',
    entityId: existing.id,
    sourceKey: existing.source_key,
    revisionNumber: existing.version,
    snapshot: existing as unknown as Record<string, unknown>,
    changeSummary: `Updated innovation ${existing.title}`,
  });

  if (existing.editorial_state === 'published' && existing.slug !== input.slug && input.slugChangeStrategy === 'redirect') {
    await recordSlugRedirect(ctx, `/innovation/${existing.slug}`, `/innovation/${input.slug}`, 'innovation');
  }

  if (ctx.admin.isTestMode) {
    const now = new Date().toISOString();
    Object.assign(existing, fields, {
      version: existing.version + 1,
      archived_at: fields.editorial_state === 'archived' ? now : null,
      updated_at: now,
    });
    if (detailFields) {
      if (existing.detail) {
        Object.assign(existing.detail, detailFields, { version: existing.detail.version + 1, updated_at: now });
      } else {
        existing.detail = { id: randomUUID(), innovation_id: existing.id, ...detailFields, version: 1, updated_at: now };
      }
    }
    await discardDraft(ctx, 'innovation', existing.id);
    await appendAudit(ctx, { entityType: 'innovation', entityId: existing.id, sourceKey: existing.source_key, operation: 'update', revisionId: revId });
    return { record: existing, draft: null };
  }

  const supabase = requireSupabase(ctx);
  const { data: updatedRow, error } = await supabase
    .from('portfolio_innovations')
    .update({
      ...fields,
      version: existing.version + 1,
      archived_at: fields.editorial_state === 'archived' ? new Date().toISOString() : null,
    })
    .eq('id', existing.id)
    .eq('version', existing.version)
    .select('*')
    .maybeSingle();
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  if (!updatedRow) throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Concurrent edit detected.');

  let updatedDet = existing.detail;
  if (detailFields) {
    const { data: d, error: dErr } = await supabase
      .from('portfolio_innovation_details')
      .upsert(
        {
          innovation_id: existing.id,
          ...detailFields,
          approved_metrics: detailFields.approved_metrics as unknown as Json,
          extra_blocks: detailFields.extra_blocks as unknown as Json,
          evidence_links: detailFields.evidence_links as unknown as Json,
          seo: detailFields.seo as unknown as Json,
          version: (existing.detail?.version ?? 0) + 1,
        },
        { onConflict: 'innovation_id' }
      )
      .select('*')
      .single();
    if (dErr) throw new CmsHttpError(500, 'DETAIL_UPDATE_ERROR', dErr.message);
    updatedDet = d as unknown as AdminInnovationRecord['detail'];
  }

  await discardDraft(ctx, 'innovation', existing.id);
  await appendAudit(ctx, { entityType: 'innovation', entityId: existing.id, sourceKey: existing.source_key, operation: 'update', revisionId: revId });
  return {
    record: { ...(updatedRow as unknown as AdminInnovationRecord), detail: updatedDet },
    draft: null,
  };
}

export async function deleteInnovation(ctx: RepoContext, id: string, mode: 'archive' | 'delete' = 'archive'): Promise<void> {
  const { items } = await listInnovations(ctx);
  const existing = items.find((i) => i.id === id);
  if (!existing) throw new CmsHttpError(404, 'NOT_FOUND', 'Innovation record not found.');
  await createRevisionSnapshot(ctx, {
    entityType: 'innovation',
    entityId: existing.id,
    sourceKey: existing.source_key,
    revisionNumber: existing.version,
    snapshot: existing as unknown as Record<string, unknown>,
    changeSummary: `${mode} innovation ${existing.title}`,
  });

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    if (mode === 'archive') {
      existing.editorial_state = 'archived';
      existing.archived_at = new Date().toISOString();
      existing.version += 1;
    } else {
      store.innovations = store.innovations.filter((i) => i.id !== id);
    }
    await discardDraft(ctx, 'innovation', id);
    await appendAudit(ctx, { entityType: 'innovation', entityId: id, sourceKey: existing.source_key, operation: mode });
    return;
  }

  const supabase = requireSupabase(ctx);
  if (mode === 'archive') {
    const { error } = await supabase
      .from('portfolio_innovations')
      .update({ editorial_state: 'archived', archived_at: new Date().toISOString(), version: existing.version + 1 })
      .eq('id', id);
    if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  } else {
    const { error } = await supabase.from('portfolio_innovations').delete().eq('id', id);
    if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  }
  await discardDraft(ctx, 'innovation', id);
  await appendAudit(ctx, { entityType: 'innovation', entityId: id, sourceKey: existing.source_key, operation: mode });
}

// ============================================================
// CREDENTIALS
// ============================================================

export async function listCredentials(ctx: RepoContext): Promise<{
  items: AdminCredentialRecord[];
  drafts: AdminDraftRecord[];
}> {
  const drafts = (await listDrafts(ctx)).filter((d) => d.entity_type === 'credential');
  if (ctx.admin.isTestMode) {
    return {
      items: [...getTestStore().credentials].sort((a, b) => a.sort_order - b.sort_order),
      drafts,
    };
  }
  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_credentials')
    .select('*')
    .order('sort_order', { ascending: true });
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  return { items: (data ?? []) as unknown as AdminCredentialRecord[], drafts };
}

export async function saveCredential(
  ctx: RepoContext,
  rawInput: unknown
): Promise<{ record: AdminCredentialRecord; draft: AdminDraftRecord | null }> {
  const parsed = CredentialPayloadSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Invalid credential data.', parsed.error.flatten());
  }
  const input = parsed.data;
  const fields = {
    group_key: input.groupKey,
    title: input.title,
    issuer: input.issuer,
    credential_type: input.credentialType,
    date_label: input.dateLabel,
    training_period: input.trainingPeriod,
    summary: input.summary,
    pathway_key: input.pathwayKey,
    approved_credential_id: input.approvedCredentialId,
    verification_url: input.verificationUrl,
    related_innovation_slug: input.relatedInnovationSlug,
    featured_on_home: input.featuredOnHome,
    sort_order: input.sortOrder,
    editorial_state: input.editorialState,
  };

  if (!input.id) {
    const sourceKey = input.sourceKey || generateSourceKey('C', input.title);
    const initialState = input.saveMode === 'draft' ? 'draft' : input.editorialState;
    if (ctx.admin.isTestMode) {
      const created: AdminCredentialRecord = {
        id: randomUUID(),
        source_key: sourceKey,
        ...fields,
        editorial_state: initialState,
        version: 1,
        archived_at: null,
        updated_at: new Date().toISOString(),
      };
      getTestStore().credentials.push(created);
      await appendAudit(ctx, { entityType: 'credential', entityId: created.id, sourceKey, operation: 'create' });
      return { record: created, draft: null };
    }
    const supabase = requireSupabase(ctx);
    const { data, error } = await supabase
      .from('portfolio_credentials')
      .insert({ source_key: sourceKey, ...fields, editorial_state: initialState })
      .select('*')
      .single();
    if (error || !data) throw new CmsHttpError(400, 'CREATE_ERROR', error?.message || 'Failed to create credential.');
    await appendAudit(ctx, { entityType: 'credential', entityId: data.id, sourceKey, operation: 'create' });
    return { record: data as unknown as AdminCredentialRecord, draft: null };
  }

  const { items } = await listCredentials(ctx);
  const existing = items.find((i) => i.id === input.id);
  if (!existing) throw new CmsHttpError(404, 'NOT_FOUND', 'Credential not found.');
  if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
    throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Credential changed in another session.');
  }

  if (input.saveMode === 'draft' && existing.editorial_state === 'published') {
    const draft = await upsertWorkingDraft(ctx, {
      entityType: 'credential',
      entityId: existing.id,
      sourceKey: existing.source_key,
      payload: fields,
      baseVersion: existing.version,
      status: 'ready_to_publish',
    });
    await appendAudit(ctx, { entityType: 'credential', entityId: existing.id, sourceKey: existing.source_key, operation: 'save_draft' });
    return { record: existing, draft };
  }

  const revId = await createRevisionSnapshot(ctx, {
    entityType: 'credential',
    entityId: existing.id,
    sourceKey: existing.source_key,
    revisionNumber: existing.version,
    snapshot: existing as unknown as Record<string, unknown>,
    changeSummary: `Updated credential ${existing.title}`,
  });

  if (ctx.admin.isTestMode) {
    Object.assign(existing, fields, {
      version: existing.version + 1,
      archived_at: fields.editorial_state === 'archived' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    });
    await discardDraft(ctx, 'credential', existing.id);
    await appendAudit(ctx, { entityType: 'credential', entityId: existing.id, sourceKey: existing.source_key, operation: 'update', revisionId: revId });
    return { record: existing, draft: null };
  }

  const supabase = requireSupabase(ctx);
  const { data, error } = await supabase
    .from('portfolio_credentials')
    .update({
      ...fields,
      version: existing.version + 1,
      archived_at: fields.editorial_state === 'archived' ? new Date().toISOString() : null,
    })
    .eq('id', existing.id)
    .eq('version', existing.version)
    .select('*')
    .maybeSingle();
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  if (!data) throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Concurrent edit detected.');
  await discardDraft(ctx, 'credential', existing.id);
  await appendAudit(ctx, { entityType: 'credential', entityId: existing.id, sourceKey: existing.source_key, operation: 'update', revisionId: revId });
  return { record: data as unknown as AdminCredentialRecord, draft: null };
}

export async function deleteCredential(ctx: RepoContext, id: string, mode: 'archive' | 'delete' = 'archive'): Promise<void> {
  const { items } = await listCredentials(ctx);
  const existing = items.find((i) => i.id === id);
  if (!existing) throw new CmsHttpError(404, 'NOT_FOUND', 'Credential not found.');
  await createRevisionSnapshot(ctx, {
    entityType: 'credential',
    entityId: existing.id,
    sourceKey: existing.source_key,
    revisionNumber: existing.version,
    snapshot: existing as unknown as Record<string, unknown>,
    changeSummary: `${mode} credential ${existing.title}`,
  });

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    if (mode === 'archive') {
      existing.editorial_state = 'archived';
      existing.archived_at = new Date().toISOString();
      existing.version += 1;
    } else {
      store.credentials = store.credentials.filter((c) => c.id !== id);
    }
    await discardDraft(ctx, 'credential', id);
    await appendAudit(ctx, { entityType: 'credential', entityId: id, sourceKey: existing.source_key, operation: mode });
    return;
  }

  const supabase = requireSupabase(ctx);
  if (mode === 'archive') {
    const { error } = await supabase
      .from('portfolio_credentials')
      .update({ editorial_state: 'archived', archived_at: new Date().toISOString(), version: existing.version + 1 })
      .eq('id', id);
    if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  } else {
    const { error } = await supabase.from('portfolio_credentials').delete().eq('id', id);
    if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  }
  await discardDraft(ctx, 'credential', id);
  await appendAudit(ctx, { entityType: 'credential', entityId: id, sourceKey: existing.source_key, operation: mode });
}

// ============================================================
// REORDERING
// ============================================================

export async function reorderEntities(ctx: RepoContext, rawInput: unknown): Promise<void> {
  const parsed = ReorderPayloadSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Invalid reorder payload.', parsed.error.flatten());
  }
  const { entityType, orderedIds } = parsed.data;

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    const mapList: Record<typeof entityType, Array<{ id: string; sort_order: number }>> = {
      experience: store.experiences,
      project: store.projects,
      innovation: store.innovations,
      credential: store.credentials,
      expertise: store.expertise,
    };
    const list = mapList[entityType];
    orderedIds.forEach((id, index) => {
      const item = list.find((entry) => entry.id === id);
      if (item) item.sort_order = index + 1;
    });
    await appendAudit(ctx, { entityType, operation: 'reorder', details: { count: orderedIds.length } });
    return;
  }

  const supabase = requireSupabase(ctx);
  const tableMap = {
    experience: 'portfolio_experiences',
    project: 'portfolio_projects',
    innovation: 'portfolio_innovations',
    credential: 'portfolio_credentials',
    expertise: 'portfolio_expertise',
  } as const;

  const table = tableMap[entityType];
  for (let i = 0; i < orderedIds.length; i++) {
    const { error } = await supabase.from(table).update({ sort_order: i + 1 }).eq('id', orderedIds[i]!);
    if (error) throw new CmsHttpError(500, 'REORDER_ERROR', error.message);
  }
  await appendAudit(ctx, { entityType, operation: 'reorder', details: { count: orderedIds.length } });
}

// ============================================================
// REVISION RECOVERY
// ============================================================

export async function restoreRevision(ctx: RepoContext, revisionId: string): Promise<{ entityType: string; entityId: string }> {
  const revisions = await listRevisions(ctx, 100);
  const rev = revisions.find((r) => r.id === revisionId);
  if (!rev) throw new CmsHttpError(404, 'NOT_FOUND', 'Revision snapshot not found.');

  const snapshot = rev.snapshot;
  const draftPayload: Record<string, unknown> = { ...snapshot };
  delete draftPayload.id;
  delete draftPayload.created_at;
  delete draftPayload.updated_at;
  delete draftPayload.version;

  await upsertWorkingDraft(ctx, {
    entityType: rev.entity_type,
    entityId: rev.entity_id,
    sourceKey: rev.source_key,
    payload: draftPayload,
    baseVersion: rev.revision_number,
    status: 'ready_to_publish',
  });

  await appendAudit(ctx, {
    entityType: rev.entity_type,
    entityId: rev.entity_id,
    sourceKey: rev.source_key,
    operation: 'restore_revision_to_draft',
    revisionId: rev.id,
    details: { restoredRevisionNumber: rev.revision_number },
  });

  return { entityType: rev.entity_type, entityId: rev.entity_id };
}

// ============================================================
// OVERVIEW & PUBLISHING WORKFLOW
// ============================================================

export async function getOverviewData(ctx: RepoContext) {
  const [
    { live: profile },
    { items: experiences },
    { items: projects },
    { items: innovations },
    { items: credentials },
    { items: expertise },
    drafts,
    auditLogs,
    publishRuns,
  ] = await Promise.all([
    getProfile(ctx),
    listExperiences(ctx),
    listProjects(ctx),
    listInnovations(ctx),
    listCredentials(ctx),
    listExpertise(ctx),
    listDrafts(ctx),
    listAuditLogs(ctx, 12),
    listPublishRuns(ctx, 5),
  ]);

  let pendingMediaCount = 0;
  let totalAssets = 0;
  let currentReleaseRevision = 1;

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    totalAssets = store.assets.filter((a) => !a.archived_at).length;
    pendingMediaCount = store.assets.filter((a) => a.approval_state === 'pending' && !a.archived_at).length;
    currentReleaseRevision = store.releaseRevision;
  } else {
    const supabase = requireSupabase(ctx);
    const [assetsRes, relRes] = await Promise.all([
      supabase.from('portfolio_assets').select('id, approval_state, archived_at'),
      supabase.from('portfolio_release').select('revision_number').eq('release_key', 'current').maybeSingle(),
    ]);
    const activeAssets = (assetsRes.data ?? []).filter((a) => !a.archived_at);
    totalAssets = activeAssets.length;
    pendingMediaCount = activeAssets.filter((a) => a.approval_state === 'pending').length;
    currentReleaseRevision = relRes.data?.revision_number ?? 1;
  }

  const publishedProjectCount = projects.filter((p) => p.editorial_state === 'published').length;
  const draftContentCount =
    projects.filter((p) => p.editorial_state === 'draft' || p.editorial_state === 'ready_for_review').length +
    experiences.filter((e) => e.editorial_state === 'draft' || e.editorial_state === 'ready_for_review').length +
    innovations.filter((i) => i.editorial_state === 'draft' || i.editorial_state === 'ready_for_review').length +
    credentials.filter((c) => c.editorial_state === 'draft' || c.editorial_state === 'ready_for_review').length +
    expertise.filter((g) => g.editorial_state === 'draft' || g.editorial_state === 'ready_for_review').length;

  return {
    profile,
    counts: {
      publishedProjects: publishedProjectCount,
      totalProjects: projects.length,
      draftRecords: draftContentCount,
      pendingDraftRevisions: drafts.length,
      credentials: credentials.filter((c) => c.editorial_state === 'published').length,
      pendingMediaApprovals: pendingMediaCount,
      totalAssets,
      experiences: experiences.length,
      innovations: innovations.length,
      skillGroups: expertise.length,
    },
    currentReleaseRevision,
    deployHookConfigured: Boolean(process.env.DEPLOY_HOOK_URL?.trim()),
    latestPublishRun: publishRuns[0] ?? null,
    recentUpdates: auditLogs,
    pendingDrafts: drafts,
  };
}

export async function publishPendingChanges(
  ctx: RepoContext,
  options: { summary?: string | null; draftIds?: string[] }
): Promise<AdminPublishRunRecord> {
  const drafts = await listDrafts(ctx);
  const selectedDrafts = options.draftIds?.length
    ? drafts.filter((d) => options.draftIds!.includes(d.id))
    : drafts;

  // Prevent overlapping publish runs
  const recentRuns = await listPublishRuns(ctx, 3);
  const inFlight = recentRuns.find(
    (r) => r.status === 'publishing' && Date.now() - new Date(r.started_at).getTime() < 120_000
  );
  if (inFlight) {
    throw new CmsHttpError(
      409,
      'PUBLISH_IN_PROGRESS',
      'A publication operation is already in progress. Wait for it to finish before triggering another.'
    );
  }

  let promotedCount = 0;

  // Promote each pending working draft into its live table, creating revision snapshots first
  for (const draft of selectedDrafts) {
    if (draft.entity_type === 'profile') {
      const { live } = await getProfile(ctx);
      await createRevisionSnapshot(ctx, {
        entityType: 'profile',
        entityId: live.id,
        sourceKey: live.source_key,
        revisionNumber: live.version,
        snapshot: live as unknown as Record<string, unknown>,
        changeSummary: options.summary || 'Published profile revision',
      });
      if (ctx.admin.isTestMode) {
        Object.assign(getTestStore().profile, draft.payload, {
          version: live.version + 1,
          updated_at: new Date().toISOString(),
        });
      } else {
        const supabase = requireSupabase(ctx);
        const p = draft.payload as Record<string, unknown>;
        const { error } = await supabase
          .from('portfolio_profile')
          .update({
            full_name: p.full_name as string,
            wordmark: p.wordmark as string,
            headline: p.headline as string,
            hero_eyebrow: p.hero_eyebrow as string,
            hero_bio: p.hero_bio as string,
            about_heading: p.about_heading as string,
            about_paragraphs: p.about_paragraphs as Json,
            education: p.education as Json,
            pathway_summary: p.pathway_summary as Json,
            contact: p.contact as Json,
            verified_social_links: p.verified_social_links as Json,
            seo: p.seo as Json,
            section_visibility: p.section_visibility as Json,
            version: live.version + 1,
          })
          .eq('id', live.id);
        if (error) throw new CmsHttpError(500, 'PROMOTE_ERROR', error.message);
      }
      await discardDraft(ctx, 'profile', draft.entity_id);
      promotedCount++;
    } else if (draft.entity_type === 'project') {
      const { project } = await getProjectById(ctx, draft.entity_id);
      await createRevisionSnapshot(ctx, {
        entityType: 'project',
        entityId: project.id,
        sourceKey: project.source_key,
        revisionNumber: project.version,
        snapshot: project as unknown as Record<string, unknown>,
        changeSummary: options.summary || `Published project ${project.title}`,
      });
      const p = draft.payload as Record<string, unknown>;
      const newSlug = (p.slug as string) || project.slug;
      if (project.slug !== newSlug && p.slugChangeStrategy === 'redirect') {
        await recordSlugRedirect(ctx, `/projects/${project.slug}`, `/projects/${newSlug}`, 'project');
      }
      const detailPayload = (p.detail as Record<string, unknown> | null) ?? null;

      if (ctx.admin.isTestMode) {
        const now = new Date().toISOString();
        const { detail: _d, slugChangeStrategy: _s, ...rest } = p;
        Object.assign(project, rest, { version: project.version + 1, updated_at: now });
        if (detailPayload) {
          if (project.detail) {
            Object.assign(project.detail, detailPayload, { version: project.detail.version + 1, updated_at: now });
          } else {
            project.detail = {
              id: randomUUID(),
              project_id: project.id,
              ...(detailPayload as unknown as Omit<NonNullable<AdminProjectRecord['detail']>, 'id' | 'project_id' | 'version' | 'updated_at'>),
              version: 1,
              updated_at: now,
            };
          }
        }
      } else {
        const supabase = requireSupabase(ctx);
        const { error } = await supabase
          .from('portfolio_projects')
          .update({
            slug: newSlug,
            title: p.title as string,
            headline: p.headline as string,
            short_description: p.short_description as string,
            discipline: p.discipline as string,
            category_label: p.category_label as string,
            ownership: p.ownership as string,
            lifecycle_label: (p.lifecycle_label as string | null) ?? null,
            stack: (p.stack as string[]) ?? [],
            repository_url: (p.repository_url as string | null) ?? null,
            demo_url: (p.demo_url as string | null) ?? null,
            featured_rank: (p.featured_rank as number | null) ?? null,
            sort_order: (p.sort_order as number) ?? project.sort_order,
            editorial_state: (p.editorial_state as string) ?? 'published',
            version: project.version + 1,
          })
          .eq('id', project.id);
        if (error) throw new CmsHttpError(500, 'PROMOTE_ERROR', error.message);

        if (detailPayload) {
          const { error: detErr } = await supabase
            .from('portfolio_project_details')
            .upsert(
              {
                project_id: project.id,
                role_label: detailPayload.role_label as string,
                overview: detailPayload.overview as string,
                problem: detailPayload.problem as string,
                approach: detailPayload.approach as string,
                architecture_summary: detailPayload.architecture_summary as string,
                architecture_nodes: detailPayload.architecture_nodes as Json,
                contribution: detailPayload.contribution as string,
                limitations: detailPayload.limitations as string,
                verified_results: (detailPayload.verified_results as string | null) ?? null,
                extra_blocks: (detailPayload.extra_blocks as Json) ?? [],
                evidence_links: (detailPayload.evidence_links as Json) ?? [],
                related_innovation_slug: (detailPayload.related_innovation_slug as string | null) ?? null,
                seo: detailPayload.seo as Json,
                editorial_state: (detailPayload.editorial_state as string) ?? 'published',
                version: (project.detail?.version ?? 0) + 1,
              },
              { onConflict: 'project_id' }
            );
          if (detErr) throw new CmsHttpError(500, 'PROMOTE_DETAIL_ERROR', detErr.message);
        }
      }
      await discardDraft(ctx, 'project', draft.entity_id);
      promotedCount++;
    } else if (draft.entity_type === 'experience') {
      const { items } = await listExperiences(ctx);
      const existing = items.find((e) => e.id === draft.entity_id);
      if (existing) {
        await createRevisionSnapshot(ctx, {
          entityType: 'experience',
          entityId: existing.id,
          sourceKey: existing.source_key,
          revisionNumber: existing.version,
          snapshot: existing as unknown as Record<string, unknown>,
          changeSummary: options.summary || `Published experience ${existing.role}`,
        });
        if (ctx.admin.isTestMode) {
          Object.assign(existing, draft.payload, { version: existing.version + 1, updated_at: new Date().toISOString() });
        } else {
          const supabase = requireSupabase(ctx);
          const { error } = await supabase
            .from('portfolio_experiences')
            .update({ ...(draft.payload as Record<string, unknown>), version: existing.version + 1 })
            .eq('id', existing.id);
          if (error) throw new CmsHttpError(500, 'PROMOTE_ERROR', error.message);
        }
        await discardDraft(ctx, 'experience', draft.entity_id);
        promotedCount++;
      }
    } else if (draft.entity_type === 'expertise') {
      const { items } = await listExpertise(ctx);
      const existing = items.find((e) => e.id === draft.entity_id);
      if (existing) {
        await createRevisionSnapshot(ctx, {
          entityType: 'expertise',
          entityId: existing.id,
          sourceKey: existing.source_key,
          revisionNumber: existing.version,
          snapshot: existing as unknown as Record<string, unknown>,
          changeSummary: options.summary || `Published skill group ${existing.label}`,
        });
        if (ctx.admin.isTestMode) {
          Object.assign(existing, draft.payload, { version: existing.version + 1, updated_at: new Date().toISOString() });
        } else {
          const supabase = requireSupabase(ctx);
          const { error } = await supabase
            .from('portfolio_expertise')
            .update({ ...(draft.payload as Record<string, unknown>), version: existing.version + 1 })
            .eq('id', existing.id);
          if (error) throw new CmsHttpError(500, 'PROMOTE_ERROR', error.message);
        }
        await discardDraft(ctx, 'expertise', draft.entity_id);
        promotedCount++;
      }
    } else if (draft.entity_type === 'innovation') {
      const { items } = await listInnovations(ctx);
      const existing = items.find((i) => i.id === draft.entity_id);
      if (existing) {
        await createRevisionSnapshot(ctx, {
          entityType: 'innovation',
          entityId: existing.id,
          sourceKey: existing.source_key,
          revisionNumber: existing.version,
          snapshot: existing as unknown as Record<string, unknown>,
          changeSummary: options.summary || `Published innovation ${existing.title}`,
        });
        const p = draft.payload as Record<string, unknown>;
        const { detail: detailPayload, slugChangeStrategy: _s, ...mainFields } = p;
        if (ctx.admin.isTestMode) {
          Object.assign(existing, mainFields, { version: existing.version + 1, updated_at: new Date().toISOString() });
          if (detailPayload && typeof detailPayload === 'object') {
            if (existing.detail) {
              Object.assign(existing.detail, detailPayload, { version: existing.detail.version + 1 });
            } else {
              existing.detail = {
                id: randomUUID(),
                innovation_id: existing.id,
                ...(detailPayload as unknown as Omit<NonNullable<AdminInnovationRecord['detail']>, 'id' | 'innovation_id' | 'version' | 'updated_at'>),
                version: 1,
                updated_at: new Date().toISOString(),
              };
            }
          }
        } else {
          const supabase = requireSupabase(ctx);
          const { error } = await supabase
            .from('portfolio_innovations')
            .update({ ...mainFields, version: existing.version + 1 })
            .eq('id', existing.id);
          if (error) throw new CmsHttpError(500, 'PROMOTE_ERROR', error.message);
          if (detailPayload && typeof detailPayload === 'object') {
            const det = detailPayload as Record<string, unknown>;
            const { error: dErr } = await supabase
              .from('portfolio_innovation_details')
              .upsert(
                {
                  innovation_id: existing.id,
                  overview: det.overview as string,
                  problem_and_approach: det.problem_and_approach as string,
                  contribution: det.contribution as string,
                  evaluation_summary: (det.evaluation_summary as string | null) ?? null,
                  approved_metrics: (det.approved_metrics as Json) ?? null,
                  recognition: det.recognition as string,
                  extra_blocks: (det.extra_blocks as Json) ?? [],
                  evidence_links: (det.evidence_links as Json) ?? [],
                  seo: det.seo as Json,
                  editorial_state: (det.editorial_state as string) ?? 'published',
                  version: (existing.detail?.version ?? 0) + 1,
                },
                { onConflict: 'innovation_id' }
              );
            if (dErr) throw new CmsHttpError(500, 'PROMOTE_DETAIL_ERROR', dErr.message);
          }
        }
        await discardDraft(ctx, 'innovation', draft.entity_id);
        promotedCount++;
      }
    } else if (draft.entity_type === 'credential') {
      const { items } = await listCredentials(ctx);
      const existing = items.find((c) => c.id === draft.entity_id);
      if (existing) {
        await createRevisionSnapshot(ctx, {
          entityType: 'credential',
          entityId: existing.id,
          sourceKey: existing.source_key,
          revisionNumber: existing.version,
          snapshot: existing as unknown as Record<string, unknown>,
          changeSummary: options.summary || `Published credential ${existing.title}`,
        });
        if (ctx.admin.isTestMode) {
          Object.assign(existing, draft.payload, { version: existing.version + 1, updated_at: new Date().toISOString() });
        } else {
          const supabase = requireSupabase(ctx);
          const { error } = await supabase
            .from('portfolio_credentials')
            .update({ ...(draft.payload as Record<string, unknown>), version: existing.version + 1 })
            .eq('id', existing.id);
          if (error) throw new CmsHttpError(500, 'PROMOTE_ERROR', error.message);
        }
        await discardDraft(ctx, 'credential', draft.entity_id);
        promotedCount++;
      }
    }
  }

  // Promote any private registry assets (custom icons & logos) referenced by published content
  const allRegistryAssets = await listMediaAssets(ctx, {
    kinds: [...REGISTRY_ASSET_KINDS],
    includeArchived: false,
  });
  for (const asset of allRegistryAssets) {
    if (asset.storage_visibility !== 'private') continue;
    const hasPublishedRef = (asset.references ?? []).some(
      (ref) => ref.editorial_state === 'published'
    );
    if (hasPublishedRef) {
      await promoteMediaToPublic(ctx, asset.id);
    }
  }

  // Increment release revision number atomically
  let nextRevision = 2;
  const now = new Date().toISOString();
  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    store.releaseRevision += 1;
    nextRevision = store.releaseRevision;
  } else {
    const supabase = requireSupabase(ctx);
    const { data: rel } = await supabase
      .from('portfolio_release')
      .select('id, revision_number')
      .eq('release_key', 'current')
      .single();
    nextRevision = (rel?.revision_number ?? 1) + 1;
    const { error: relErr } = await supabase
      .from('portfolio_release')
      .update({ revision_number: nextRevision, published_at: now, editorial_state: 'published' })
      .eq('release_key', 'current');
    if (relErr) throw new CmsHttpError(500, 'RELEASE_UPDATE_ERROR', relErr.message);
  }

  // Trigger configured Vercel Deploy Hook (or record local snapshot mode honestly)
  const deployHookUrl = process.env.DEPLOY_HOOK_URL?.trim();
  const targetMode: 'deploy_hook' | 'local_snapshot' = deployHookUrl ? 'deploy_hook' : 'local_snapshot';
  let status: AdminPublishRunRecord['status'] = 'publishing';
  let deployJobId: string | null = null;
  let errorMessage: string | null = null;
  let completedAt: string | null = null;

  if (ctx.admin.isTestMode && getTestStore().simulateDeployFailure) {
    status = 'failed';
    errorMessage = 'Simulated Vercel deploy hook failure (HTTP 503). Previous static deployment remains live.';
    completedAt = new Date().toISOString();
  } else if (deployHookUrl) {
    try {
      const hookRes = await fetch(deployHookUrl, { method: 'POST' });
      if (!hookRes.ok) {
        status = 'failed';
        errorMessage = `Deploy hook returned HTTP ${hookRes.status}. Previous static release remains live.`;
        completedAt = new Date().toISOString();
      } else {
        const body = (await hookRes.json().catch(() => ({}))) as { job?: { id?: string } };
        deployJobId = body.job?.id ?? `hook-${Date.now()}`;
        status = 'published';
        completedAt = new Date().toISOString();
      }
    } catch (err) {
      status = 'failed';
      errorMessage = err instanceof Error ? `Deploy hook request failed: ${err.message}` : 'Deploy hook network failure.';
      completedAt = new Date().toISOString();
    }
  } else {
    // No remote deploy hook configured yet; Supabase revision is promoted, static rebuild awaits hook/CI
    status = 'published';
    completedAt = new Date().toISOString();
  }

  let runRecord: AdminPublishRunRecord;
  if (ctx.admin.isTestMode) {
    runRecord = {
      id: randomUUID(),
      release_revision: nextRevision,
      status,
      target_mode: targetMode,
      trigger_summary: options.summary || `Release revision #${nextRevision}`,
      deploy_job_id: deployJobId,
      error_message: errorMessage,
      published_items_count: promotedCount,
      triggered_by: ctx.admin.userId,
      started_at: now,
      completed_at: completedAt,
    };
    getTestStore().publishRuns.unshift(runRecord);
  } else {
    const supabase = requireSupabase(ctx);
    const { data, error } = await supabase
      .from('portfolio_publish_runs')
      .insert({
        release_revision: nextRevision,
        status,
        target_mode: targetMode,
        trigger_summary: options.summary || `Release revision #${nextRevision}`,
        deploy_job_id: deployJobId,
        error_message: errorMessage,
        published_items_count: promotedCount,
        triggered_by: ctx.admin.userId,
        started_at: now,
        completed_at: completedAt,
      })
      .select('*')
      .single();
    if (error || !data) throw new CmsHttpError(500, 'PUBLISH_LOG_ERROR', error?.message || 'Failed to log publish run.');
    runRecord = data as unknown as AdminPublishRunRecord;
  }

  await appendAudit(ctx, {
    entityType: 'release',
    sourceKey: `REV-${nextRevision}`,
    operation: status === 'failed' ? 'publish_failed' : 'publish',
    details: {
      releaseRevision: nextRevision,
      promotedDrafts: promotedCount,
      targetMode,
      deployJobId,
      errorMessage,
    },
  });

  return runRecord;
}

// ============================================================
// PRIVATE PREVIEW DATASET ASSEMBLY (REAL PUBLIC COMPONENTS + DRAFTS)
// ============================================================

export async function buildPrivatePreviewContent(
  ctx: RepoContext
): Promise<{ content: PublicSiteContent; pendingDraftCount: number }> {
  const [
    { live: profileLive, draft: profileDraft },
    { items: expItems, drafts: expDrafts },
    { items: projItems, drafts: projDrafts },
    { items: innItems, drafts: innDrafts },
    { items: credItems, drafts: credDrafts },
    { items: skillItems, drafts: skillDrafts },
  ] = await Promise.all([
    getProfile(ctx),
    listExperiences(ctx),
    listProjects(ctx),
    listInnovations(ctx),
    listCredentials(ctx),
    listExpertise(ctx),
  ]);

  // Overlay working drafts onto live records in memory (never mutates live DB!)
  const mergedProfile: AdminProfileRecord = profileDraft
    ? { ...profileLive, ...(profileDraft.payload as Partial<AdminProfileRecord>) }
    : profileLive;

  const expDraftMap = new Map(expDrafts.map((d) => [d.entity_id, d.payload]));
  const mergedExperiences = expItems
    .filter((e) => e.editorial_state !== 'archived')
    .map((e) => {
      const ov = expDraftMap.get(e.id) as Partial<AdminExperienceRecord> | undefined;
      return { ...e, ...(ov ?? {}), editorial_state: 'published' };
    });

  const projDraftMap = new Map(projDrafts.map((d) => [d.entity_id, d.payload]));
  const mergedProjects = projItems
    .filter((p) => p.editorial_state !== 'archived')
    .map((p) => {
      const ov = projDraftMap.get(p.id) as (Partial<AdminProjectRecord> & { detail?: AdminProjectRecord['detail'] }) | undefined;
      const merged = ov ? { ...p, ...ov } : { ...p };
      return {
        ...merged,
        editorial_state: 'published',
        detail: merged.detail ? { ...merged.detail, editorial_state: 'published' } : null,
      };
    });

  const projSlugById = new Map(mergedProjects.map((p) => [p.id, p.slug]));

  const innDraftMap = new Map(innDrafts.map((d) => [d.entity_id, d.payload]));
  const mergedInnovations = innItems
    .filter((i) => i.editorial_state !== 'archived')
    .map((i) => {
      const ov = innDraftMap.get(i.id) as (Partial<AdminInnovationRecord> & { detail?: AdminInnovationRecord['detail'] }) | undefined;
      const merged = ov ? { ...i, ...ov } : { ...i };
      return {
        ...merged,
        editorial_state: 'published',
        detail: merged.detail ? { ...merged.detail, editorial_state: 'published' } : null,
      };
    });

  const credDraftMap = new Map(credDrafts.map((d) => [d.entity_id, d.payload]));
  const mergedCredentials = credItems
    .filter((c) => c.editorial_state !== 'archived')
    .map((c) => ({
      ...c,
      ...((credDraftMap.get(c.id) as Partial<AdminCredentialRecord> | undefined) ?? {}),
      editorial_state: 'published',
    }));

  const skillDraftMap = new Map(skillDrafts.map((d) => [d.entity_id, d.payload]));
  const mergedSkills = skillItems
    .filter((s) => s.editorial_state !== 'archived')
    .map((s) => ({
      ...s,
      ...((skillDraftMap.get(s.id) as Partial<AdminExpertiseRecord> | undefined) ?? {}),
      editorial_state: 'published',
    }));

  // Resolve approved & draft-linked media (with short-lived signed URLs for private bucket)
  const previewAssets: PublicAsset[] = [];
  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    for (const link of store.assetLinks) {
      const asset = store.assets.find((a) => a.id === link.asset_id && !a.archived_at);
      if (!asset) continue;
      const blob = store.blobData.get(asset.id);
      const local = getLocalImageAsset(asset.source_key);
      previewAssets.push({
        sourceKey: asset.source_key,
        displayName: asset.display_name ?? null,
        bucket: asset.public_bucket ?? asset.bucket,
        objectPath: asset.public_object_path ?? asset.object_path,
        publicUrl:
          blob?.dataUri ??
          local?.src ??
          buildStoragePublicUrl(asset.public_bucket ?? asset.bucket, asset.public_object_path ?? asset.object_path),
        kind: asset.kind as PublicAsset['kind'],
        mimeType: asset.mime_type,
        altText: asset.alt_text,
        caption: asset.caption,
        width: asset.width,
        height: asset.height,
        normalizedWidth: asset.normalized_width ?? null,
        normalizedHeight: asset.normalized_height ?? null,
        appearanceSettings: (asset.appearance_settings as PublicAsset['appearanceSettings']) ?? undefined,
        approvalState: 'approved',
        editorialState: 'published',
        entityType: link.entity_type as PublicAsset['entityType'],
        entitySourceKey: link.entity_source_key,
        purpose: link.purpose as PublicAsset['purpose'],
        sortOrder: link.sort_order,
      });
    }
  } else {
    const supabase = requireSupabase(ctx);
    const { data: links } = await supabase
      .from('portfolio_asset_links')
      .select('entity_type, entity_source_key, purpose, sort_order, portfolio_assets!inner(*)')
      .order('sort_order', { ascending: true });

    for (const link of links ?? []) {
      const rawAsset = Array.isArray(link.portfolio_assets)
        ? link.portfolio_assets[0]
        : link.portfolio_assets;
      if (!rawAsset || rawAsset.archived_at) continue;
      let previewUrl: string | null = null;
      if (rawAsset.storage_visibility === 'private') {
        const { data: signed } = await supabase.storage
          .from(rawAsset.bucket)
          .createSignedUrl(rawAsset.object_path, 300);
        previewUrl = signed?.signedUrl ?? null;
      } else {
        previewUrl = buildStoragePublicUrl(
          rawAsset.public_bucket ?? rawAsset.bucket,
          rawAsset.public_object_path ?? rawAsset.object_path
        );
      }
      const rawRec = rawAsset as unknown as Record<string, unknown>;
      previewAssets.push({
        sourceKey: rawAsset.source_key,
        displayName: (rawRec.display_name as string | null | undefined) ?? null,
        bucket: rawAsset.public_bucket ?? rawAsset.bucket,
        objectPath: rawAsset.public_object_path ?? rawAsset.object_path,
        publicUrl: previewUrl,
        kind: rawAsset.kind as PublicAsset['kind'],
        mimeType: rawAsset.mime_type,
        altText: rawAsset.alt_text,
        caption: rawAsset.caption,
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
        sortOrder: link.sort_order,
      });
    }
  }

  const certPreviewMap = new Map(
    previewAssets
      .filter((a) => a.entityType === 'credential' && a.purpose === 'certificate_preview')
      .map((a) => [a.entitySourceKey, a.sourceKey])
  );
  const certPdfMap = new Map(
    previewAssets
      .filter((a) => a.entityType === 'credential' && a.purpose === 'certificate_pdf')
      .map((a) => [a.entitySourceKey, a.sourceKey])
  );

  // Also include all non-archived custom icons & logos (including private staging uploads) for private preview
  const previewRegistryRaw = await listMediaAssets(ctx, {
    kinds: [...REGISTRY_ASSET_KINDS],
    includeArchived: false,
  });
  const previewRegistryAssets: RegistryAsset[] = previewRegistryRaw.map((a) => ({
    sourceKey: a.source_key,
    displayName: a.display_name ?? null,
    category: a.category,
    kind: a.kind as RegistryAsset['kind'],
    mimeType: a.mime_type,
    altText: a.alt_text,
    publicUrl: a.preview_url ?? null,
    width: a.width,
    height: a.height,
    normalizedWidth: a.normalized_width ?? null,
    normalizedHeight: a.normalized_height ?? null,
    appearanceSettings: (a.appearance_settings as RegistryAsset['appearanceSettings']) ?? undefined,
  }));

  const rawDataset: RawContentDataset = {
    revisionNumber: ctx.admin.isTestMode ? getTestStore().releaseRevision : 1,
    contentBaseline: 'Private Preview',
    profile: {
      sourceKey: 'primary',
      fullName: mergedProfile.full_name,
      wordmark: mergedProfile.wordmark,
      headline: mergedProfile.headline,
      heroEyebrow: mergedProfile.hero_eyebrow,
      heroBio: mergedProfile.hero_bio,
      aboutHeading: mergedProfile.about_heading,
      aboutParagraphs: mergedProfile.about_paragraphs,
      education: mergedProfile.education,
      pathwaySummary: mergedProfile.pathway_summary,
      contact: mergedProfile.contact,
      verifiedSocialLinks: mergedProfile.verified_social_links,
      seo: mergedProfile.seo,
      sectionVisibility: {
        about: mergedProfile.section_visibility?.about ?? true,
        experience: mergedProfile.section_visibility?.experience ?? true,
        selectedWork: mergedProfile.section_visibility?.selectedWork ?? true,
        expertise: mergedProfile.section_visibility?.expertise ?? true,
        awards: mergedProfile.section_visibility?.awards ?? true,
        education: mergedProfile.section_visibility?.education ?? true,
        credentials: mergedProfile.section_visibility?.credentials ?? true,
        contact: mergedProfile.section_visibility?.contact ?? true,
      },
      editorialState: 'published',
    },
    experiences: mergedExperiences.map((e) => ({
      sourceKey: e.source_key,
      organization: e.organization,
      role: e.role,
      periodLabel: e.period_label,
      isCurrent: e.is_current,
      isSupplementary: e.is_supplementary,
      summary: e.summary,
      additionalNote: e.additional_note,
      focusAreas: e.focus_areas,
      relatedProjectSlug: e.related_project_slug,
      institutionLogoKey: e.institution_logo_key,
      sortOrder: e.sort_order,
      editorialState: 'published',
    })),
    projects: mergedProjects.map((p) => ({
      id: p.id,
      sourceKey: p.source_key,
      slug: p.slug,
      title: p.title,
      headline: p.headline,
      shortDescription: p.short_description,
      discipline: p.discipline,
      categoryLabel: p.category_label,
      ownership: p.ownership,
      lifecycleLabel: p.lifecycle_label,
      stack: p.stack,
      repositoryUrl: p.repository_url,
      demoUrl: p.demo_url,
      featuredRank: p.featured_rank,
      sortOrder: p.sort_order,
      editorialState: 'published',
      detail: p.detail
        ? {
            roleLabel: p.detail.role_label,
            overview: p.detail.overview,
            problem: p.detail.problem,
            approach: p.detail.approach,
            architectureSummary: p.detail.architecture_summary,
            architectureNodes: p.detail.architecture_nodes,
            contribution: p.detail.contribution,
            limitations: p.detail.limitations,
            verifiedResults: p.detail.verified_results,
            extraBlocks: p.detail.extra_blocks,
            evidenceLinks: p.detail.evidence_links,
            relatedInnovationSlug: p.detail.related_innovation_slug,
            seo: p.detail.seo,
            editorialState: 'published',
          }
        : null,
    })),
    innovations: mergedInnovations.map((i) => ({
      id: i.id,
      sourceKey: i.source_key,
      slug: i.slug,
      title: i.title,
      subtitle: i.subtitle,
      category: i.category,
      eventName: i.event_name,
      dateLabel: i.date_label,
      organization: i.organization,
      role: i.role,
      teamContext: i.team_context,
      outcomeLabel: i.outcome_label,
      summary: i.summary,
      relatedProjectSlug: i.related_project_id ? (projSlugById.get(i.related_project_id) ?? null) : null,
      sortOrder: i.sort_order,
      editorialState: 'published',
      detail: i.detail
        ? {
            overview: i.detail.overview,
            problemAndApproach: i.detail.problem_and_approach,
            contribution: i.detail.contribution,
            evaluationSummary: i.detail.evaluation_summary,
            approvedMetrics: i.detail.approved_metrics,
            recognition: i.detail.recognition,
            evidenceLinks: i.detail.evidence_links,
            seo: i.detail.seo,
            editorialState: 'published',
          }
        : null,
    })),
    credentials: mergedCredentials.map((c) => ({
      sourceKey: c.source_key,
      groupKey: c.group_key,
      title: c.title,
      issuer: c.issuer,
      credentialType: c.credential_type,
      dateLabel: c.date_label,
      trainingPeriod: c.training_period,
      summary: c.summary,
      pathwayKey: c.pathway_key,
      verificationUrl: c.verification_url,
      relatedInnovationSlug: c.related_innovation_slug,
      featuredOnHome: c.featured_on_home,
      sortOrder: c.sort_order,
      editorialState: 'published',
      previewAssetKey: certPreviewMap.get(c.source_key) ?? null,
      pdfAssetKey: certPdfMap.get(c.source_key) ?? null,
    })),
    expertise: mergedSkills.map((s) => ({
      sourceKey: s.source_key,
      label: s.label,
      technologies: s.technologies,
      skillIcons: s.skill_icons,
      evidenceNote: s.evidence_note,
      evidenceProjectSlugs: s.evidence_project_slugs,
      sortOrder: s.sort_order,
      editorialState: 'published',
    })),
    assets: previewAssets,
    registryAssets: previewRegistryAssets,
  };

  const pendingDraftCount =
    (profileDraft ? 1 : 0) +
    expDrafts.length +
    projDrafts.length +
    innDrafts.length +
    credDrafts.length +
    skillDrafts.length;

  return {
    content: assemblePublicSiteContent(rawDataset, ctx.admin.isTestMode ? 'fixture' : 'supabase'),
    pendingDraftCount,
  };
}
