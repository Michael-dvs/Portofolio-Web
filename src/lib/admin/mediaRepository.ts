import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/lib/supabase/database.types';
import { buildStoragePublicUrl } from '@/lib/supabase/server';
import { getLocalImageAsset } from '@/lib/assets/localAssets';
import {
  type AssetAppearanceSettings,
  normalizeAppearanceSettings,
} from '@/lib/content/opticalSizing';
import { normalizeLogoOrIconAsset, type NormalizedAssetOutput } from './assetNormalization';
import {
  buildVersionedObjectPath,
  optimizeForPublicDelivery,
  sanitizeBaseFilename,
  validateAndProcessUpload,
} from './fileValidation';
import { CmsHttpError, type RepoContext } from './repository';
import {
  getTestStore,
  type AdminAssetLinkRecord,
  type AdminAssetRecord,
} from './testStore';
import {
  AssetAppearancePayloadSchema,
  AssetLinkPayloadSchema,
  AssetLinkReorderSchema,
  AssetLinkUpdateRoleSchema,
  AssetUpdateSchema,
  ASSET_KINDS,
  CUSTOM_ASSET_REF_REGEX,
  MEDIA_CATEGORIES,
  PROJECT_SINGLETON_PURPOSES,
  REGISTRY_ASSET_KINDS,
  generateSourceKey,
} from './validation';

const PRIVATE_BUCKET = 'portfolio-private';
const PUBLIC_BUCKET = 'portfolio-public';

function isSvgEligibleAsset(category: string, kind: string): boolean {
  return (
    category === 'icons' ||
    category === 'logos' ||
    (REGISTRY_ASSET_KINDS as readonly string[]).includes(kind)
  );
}

function extractCustomAssetKey(ref: unknown): string | null {
  if (typeof ref !== 'string') return null;
  const trimmed = ref.trim();
  if (!CUSTOM_ASSET_REF_REGEX.test(trimmed)) return null;
  return trimmed.slice('asset:'.length);
}

async function collectDynamicAssetReferences(
  ctx: RepoContext
): Promise<Map<string, AdminAssetLinkRecord[]>> {
  const bySourceKey = new Map<string, AdminAssetLinkRecord[]>();
  const addRef = (
    assetSourceKey: string,
    entityType: string,
    entitySourceKey: string,
    purpose: string,
    editorialState: string
  ) => {
    const arr = bySourceKey.get(assetSourceKey) ?? [];
    if (
      arr.some(
        (r) =>
          r.entity_type === entityType &&
          r.entity_source_key === entitySourceKey &&
          r.purpose === purpose
      )
    ) {
      return;
    }
    arr.push({
      id: `ref:${entityType}:${entitySourceKey}:${purpose}:${assetSourceKey}`,
      asset_id: '',
      entity_type: entityType,
      entity_source_key: entitySourceKey,
      purpose,
      sort_order: 0,
      editorial_state: editorialState,
    });
    bySourceKey.set(assetSourceKey, arr);
  };

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    for (const exp of store.experiences) {
      if (exp.archived_at) continue;
      const key = extractCustomAssetKey(exp.institution_logo_key);
      if (key) addRef(key, 'experience', exp.source_key, 'institution_logo', exp.editorial_state);
    }
    for (const sk of store.expertise) {
      if (sk.archived_at) continue;
      for (const [skillName, iconRef] of Object.entries(sk.skill_icons ?? {})) {
        const key = extractCustomAssetKey(iconRef);
        if (key) addRef(key, 'expertise', `${sk.source_key} (${skillName})`, 'skill_icon', sk.editorial_state);
      }
    }
    const eduLogo = extractCustomAssetKey((store.profile.education as { logoKey?: string | null })?.logoKey);
    if (eduLogo) addRef(eduLogo, 'profile', 'education', 'education_logo', 'published');
    const pwLogo = extractCustomAssetKey((store.profile.pathway_summary as { logoKey?: string | null })?.logoKey);
    if (pwLogo) addRef(pwLogo, 'profile', 'pathway', 'pathway_logo', 'published');

    for (const draft of store.drafts) {
      const p = draft.payload as Record<string, unknown>;
      if (draft.entity_type === 'experience') {
        const key = extractCustomAssetKey(p.institution_logo_key);
        if (key) addRef(key, 'experience', draft.source_key, 'institution_logo', 'draft');
      } else if (draft.entity_type === 'expertise' && p.skill_icons && typeof p.skill_icons === 'object') {
        for (const [skillName, iconRef] of Object.entries(p.skill_icons as Record<string, unknown>)) {
          const key = extractCustomAssetKey(iconRef);
          if (key) addRef(key, 'expertise', `${draft.source_key} (${skillName})`, 'skill_icon', 'draft');
        }
      } else if (draft.entity_type === 'profile') {
        const dEdu = extractCustomAssetKey((p.education as { logoKey?: string | null } | undefined)?.logoKey);
        if (dEdu) addRef(dEdu, 'profile', 'education', 'education_logo', 'draft');
        const dPw = extractCustomAssetKey((p.pathway_summary as { logoKey?: string | null } | undefined)?.logoKey);
        if (dPw) addRef(dPw, 'profile', 'pathway', 'pathway_logo', 'draft');
      }
    }
    return bySourceKey;
  }

  const supabase = requireSupabase(ctx);
  const [expRes, skillRes, profRes, draftRes] = await Promise.all([
    supabase
      .from('portfolio_experiences')
      .select('source_key, institution_logo_key, editorial_state, archived_at'),
    supabase
      .from('portfolio_expertise')
      .select('source_key, skill_icons, editorial_state, archived_at'),
    supabase
      .from('portfolio_profile')
      .select('education, pathway_summary')
      .eq('source_key', 'primary')
      .maybeSingle(),
    supabase
      .from('portfolio_drafts')
      .select('entity_type, source_key, payload')
      .in('entity_type', ['experience', 'expertise', 'profile']),
  ]);

  for (const exp of expRes.data ?? []) {
    if (exp.archived_at) continue;
    const key = extractCustomAssetKey(exp.institution_logo_key);
    if (key) addRef(key, 'experience', exp.source_key, 'institution_logo', exp.editorial_state);
  }
  for (const sk of skillRes.data ?? []) {
    if (sk.archived_at) continue;
    const icons = (sk.skill_icons ?? {}) as Record<string, unknown>;
    for (const [skillName, iconRef] of Object.entries(icons)) {
      const key = extractCustomAssetKey(iconRef);
      if (key) addRef(key, 'expertise', `${sk.source_key} (${skillName})`, 'skill_icon', sk.editorial_state);
    }
  }
  if (profRes.data) {
    const eduLogo = extractCustomAssetKey((profRes.data.education as { logoKey?: string | null } | null)?.logoKey);
    if (eduLogo) addRef(eduLogo, 'profile', 'education', 'education_logo', 'published');
    const pwLogo = extractCustomAssetKey((profRes.data.pathway_summary as { logoKey?: string | null } | null)?.logoKey);
    if (pwLogo) addRef(pwLogo, 'profile', 'pathway', 'pathway_logo', 'published');
  }
  for (const draft of draftRes.data ?? []) {
    const p = (draft.payload ?? {}) as Record<string, unknown>;
    if (draft.entity_type === 'experience') {
      const key = extractCustomAssetKey(p.institution_logo_key);
      if (key) addRef(key, 'experience', draft.source_key, 'institution_logo', 'draft');
    } else if (draft.entity_type === 'expertise' && p.skill_icons && typeof p.skill_icons === 'object') {
      for (const [skillName, iconRef] of Object.entries(p.skill_icons as Record<string, unknown>)) {
        const key = extractCustomAssetKey(iconRef);
        if (key) addRef(key, 'expertise', `${draft.source_key} (${skillName})`, 'skill_icon', 'draft');
      }
    } else if (draft.entity_type === 'profile') {
      const dEdu = extractCustomAssetKey((p.education as { logoKey?: string | null } | undefined)?.logoKey);
      if (dEdu) addRef(dEdu, 'profile', 'education', 'education_logo', 'draft');
      const dPw = extractCustomAssetKey((p.pathway_summary as { logoKey?: string | null } | undefined)?.logoKey);
      if (dPw) addRef(dPw, 'profile', 'pathway', 'pathway_logo', 'draft');
    }
  }

  return bySourceKey;
}

function requireSupabase(ctx: RepoContext): SupabaseClient<Database> {
  if (!ctx.supabase) {
    throw new CmsHttpError(500, 'NO_DB_CLIENT', 'Authenticated Supabase client is unavailable.');
  }
  return ctx.supabase;
}

export async function listMediaAssets(
  ctx: RepoContext,
  filters?: { category?: string; kinds?: string[]; search?: string; includeArchived?: boolean }
): Promise<AdminAssetRecord[]> {
  let assets: AdminAssetRecord[] = [];
  let links: AdminAssetLinkRecord[] = [];
  const dynamicRefsBySourceKey = await collectDynamicAssetReferences(ctx);

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    assets = store.assets.map((a) => ({ ...a }));
    links = [...store.assetLinks];
  } else {
    const supabase = requireSupabase(ctx);
    const [assetRes, linkRes] = await Promise.all([
      supabase.from('portfolio_assets').select('*').order('created_at', { ascending: false }),
      supabase.from('portfolio_asset_links').select('*').order('sort_order', { ascending: true }),
    ]);
    if (assetRes.error) throw new CmsHttpError(500, 'DB_ERROR', assetRes.error.message);
    if (linkRes.error) throw new CmsHttpError(500, 'DB_ERROR', linkRes.error.message);
    assets = (assetRes.data ?? []) as unknown as AdminAssetRecord[];
    links = (linkRes.data ?? []) as unknown as AdminAssetLinkRecord[];
  }

  const linksByAsset = new Map<string, AdminAssetLinkRecord[]>();
  for (const link of links) {
    const arr = linksByAsset.get(link.asset_id) ?? [];
    arr.push(link);
    linksByAsset.set(link.asset_id, arr);
  }

  const enriched: AdminAssetRecord[] = [];
  for (const asset of assets) {
    if (!filters?.includeArchived && asset.archived_at) continue;
    if (filters?.category && filters.category !== 'all' && asset.category !== filters.category) continue;
    if (filters?.kinds && filters.kinds.length > 0 && !filters.kinds.includes(asset.kind)) continue;
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      const hay = `${asset.source_key} ${asset.display_name ?? ''} ${asset.alt_text} ${asset.caption ?? ''} ${asset.original_filename ?? ''} ${asset.category} ${asset.kind}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    let previewUrl: string | null = null;
    let originalPreviewUrl: string | null = null;
    if (ctx.admin.isTestMode) {
      const store = getTestStore();
      const origBlob = store.blobData.get(asset.id);
      const normBlob = store.normalizedBlobData.get(asset.id);
      if (origBlob) {
        originalPreviewUrl = origBlob.dataUri;
        previewUrl = normBlob?.dataUri ?? origBlob.dataUri;
      } else {
        const local = getLocalImageAsset(asset.source_key);
        previewUrl = local?.src ?? buildStoragePublicUrl(asset.public_bucket ?? asset.bucket, asset.public_object_path ?? asset.object_path);
        originalPreviewUrl = previewUrl;
      }
    } else if (asset.storage_visibility === 'private') {
      const supabase = requireSupabase(ctx);
      const normPath = asset.normalized_object_path || asset.object_path;
      const [normSigned, origSigned] = await Promise.all([
        supabase.storage.from(asset.bucket).createSignedUrl(normPath, 300),
        normPath !== asset.object_path
          ? supabase.storage.from(asset.bucket).createSignedUrl(asset.object_path, 300)
          : Promise.resolve({ data: null }),
      ]);
      previewUrl = normSigned.data?.signedUrl ?? null;
      originalPreviewUrl = origSigned.data?.signedUrl ?? previewUrl;
    } else {
      previewUrl = buildStoragePublicUrl(
        asset.public_bucket ?? asset.bucket,
        asset.public_object_path ?? asset.object_path
      );
      if (asset.bucket === PRIVATE_BUCKET) {
        const supabase = requireSupabase(ctx);
        const { data: origSigned } = await supabase.storage
          .from(PRIVATE_BUCKET)
          .createSignedUrl(asset.object_path, 300);
        originalPreviewUrl = origSigned?.signedUrl ?? previewUrl;
      } else {
        originalPreviewUrl = previewUrl;
      }
    }

    const directLinks = linksByAsset.get(asset.id) ?? [];
    const dynamicRefs = (dynamicRefsBySourceKey.get(asset.source_key) ?? []).map((r) => ({
      ...r,
      asset_id: asset.id,
    }));

    enriched.push({
      ...asset,
      preview_url: previewUrl,
      original_preview_url: originalPreviewUrl,
      references: [...directLinks, ...dynamicRefs],
    });
  }

  return enriched;
}

export async function uploadPrivateMedia(
  ctx: RepoContext,
  params: {
    fileBuffer: Buffer;
    originalFilename: string;
    claimedMime: string | null;
    category: string;
    kind: string;
    displayName?: string | null;
    altText: string;
    caption?: string | null;
    attributionUrl?: string | null;
    replaceAssetId?: string | null;
    initialAppearance?: Record<string, unknown> | null;
  }
): Promise<AdminAssetRecord> {
  if (!MEDIA_CATEGORIES.includes(params.category as (typeof MEDIA_CATEGORIES)[number])) {
    throw new CmsHttpError(400, 'INVALID_CATEGORY', 'Unsupported media category.');
  }
  if (!ASSET_KINDS.includes(params.kind as (typeof ASSET_KINDS)[number])) {
    throw new CmsHttpError(400, 'INVALID_KIND', 'Unsupported asset kind.');
  }
  const cleanAlt = params.altText.trim() || params.displayName?.trim() || '';
  if (!cleanAlt) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Alt text or display name is required for every uploaded asset.');
  }
  const cleanDisplayName = params.displayName?.trim() || null;
  const cleanAttribution = params.attributionUrl?.trim() || null;
  if (cleanAttribution && !cleanAttribution.startsWith('https://')) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Attribution URL must start with https://');
  }

  let validated;
  try {
    validated = await validateAndProcessUpload(
      params.fileBuffer,
      params.originalFilename,
      params.claimedMime,
      undefined,
      { allowSvg: isSvgEligibleAsset(params.category, params.kind) }
    );
  } catch (err) {
    throw new CmsHttpError(
      400,
      'INVALID_UPLOAD',
      err instanceof Error ? err.message : 'Uploaded file failed validation.'
    );
  }

  const isRegistryGraphic = isSvgEligibleAsset(params.category, params.kind);
  let normalized: NormalizedAssetOutput | null = null;
  let defaultAppearance: AssetAppearanceSettings | null = null;
  const hasPreUploadEdit = Boolean(
    params.initialAppearance &&
      typeof params.initialAppearance === 'object' &&
      Object.keys(params.initialAppearance).length > 0
  );

  if ((isRegistryGraphic || hasPreUploadEdit) && validated.isImage) {
    const defaultAlignX =
      params.category === 'icons' || params.kind === 'tech_icon' || params.kind === 'functional_icon'
        ? 'center'
        : 'left';
    const rawPre = hasPreUploadEdit
      ? normalizeAppearanceSettings(params.initialAppearance, defaultAlignX)
      : null;
    defaultAppearance = rawPre
      ? {
          autoTrim: isRegistryGraphic ? rawPre.autoTrim : false,
          opticalScale: rawPre.opticalScale,
          alignX: rawPre.alignX,
          alignY: rawPre.alignY,
          crop: rawPre.crop,
          cropRect: rawPre.cropRect,
          rotation: rawPre.rotation,
          flipX: rawPre.flipX,
          flipY: rawPre.flipY,
          zoom: rawPre.zoom,
          aspectPreset: rawPre.aspectPreset,
          mode: rawPre.mode ?? (isRegistryGraphic ? 'logo' : 'photo'),
        }
      : {
          autoTrim: true,
          opticalScale: 1,
          alignX: defaultAlignX,
          alignY: 'center',
          crop: null,
          mode: 'logo',
        };
    normalized = await normalizeLogoOrIconAsset({
      originalBuffer: validated.buffer,
      detectedMime: validated.detectedMime,
      appearance: defaultAppearance,
      outputFormat: 'png',
    });
    defaultAppearance.detectedBbox = normalized.detectedBbox;
  }

  const baseName = sanitizeBaseFilename(params.originalFilename);
  const objectPath = buildVersionedObjectPath(
    params.category,
    baseName,
    validated.checksum,
    validated.extension
  );
  const normalizedPath = normalized
    ? buildVersionedObjectPath(
        `${params.category}/normalized`,
        baseName,
        normalized.checksum,
        normalized.extension
      )
    : null;

  // Asset replacement flow: keeps stable asset ID & content links while storing new content-hashed version
  if (params.replaceAssetId) {
    const all = await listMediaAssets(ctx, { includeArchived: true });
    const existing = all.find((a) => a.id === params.replaceAssetId);
    if (!existing) throw new CmsHttpError(404, 'NOT_FOUND', 'Asset to replace was not found.');

    if (ctx.admin.isTestMode) {
      const store = getTestStore();
      const target = store.assets.find((a) => a.id === params.replaceAssetId)!;
      const dataUri = `data:${validated.detectedMime};base64,${validated.buffer.toString('base64')}`;
      store.blobData.set(target.id, { mime: validated.detectedMime, dataUri, buffer: validated.buffer });
      let normUri = dataUri;
      if (normalized) {
        normUri = `data:${normalized.mime};base64,${normalized.buffer.toString('base64')}`;
        store.normalizedBlobData.set(target.id, { mime: normalized.mime, dataUri: normUri });
      } else {
        store.normalizedBlobData.delete(target.id);
      }
      target.bucket = PRIVATE_BUCKET;
      target.object_path = objectPath;
      target.normalized_object_path = normalizedPath;
      target.normalized_width = normalized?.width ?? null;
      target.normalized_height = normalized?.height ?? null;
      target.normalization_version = normalized ? (target.normalization_version ?? 0) + 1 : 0;
      target.appearance_settings = defaultAppearance
        ? (defaultAppearance as unknown as Record<string, unknown>)
        : {};
      target.mime_type = validated.detectedMime;
      target.width = validated.width;
      target.height = validated.height;
      target.file_size_bytes = validated.sizeBytes;
      target.original_filename = validated.safeFilename;
      target.checksum = validated.checksum;
      if (cleanDisplayName !== null) target.display_name = cleanDisplayName;
      target.alt_text = cleanAlt;
      target.caption = params.caption?.trim() || null;
      if (cleanAttribution !== null) target.attribution_url = cleanAttribution;
      target.version += 1;
      target.updated_at = new Date().toISOString();

      // If previously public, also update public versioned path so public links never break
      if (target.storage_visibility === 'public') {
        const opt = isRegistryGraphic && validated.isImage
          ? await normalizeLogoOrIconAsset({
              originalBuffer: validated.buffer,
              detectedMime: validated.detectedMime,
              appearance: defaultAppearance,
              outputFormat: 'webp',
            })
          : await optimizeForPublicDelivery(validated.buffer, validated.detectedMime);
        target.public_bucket = PUBLIC_BUCKET;
        target.public_object_path = buildVersionedObjectPath(
          params.category,
          baseName,
          opt.checksum,
          opt.extension
        );
      }

      return { ...target, preview_url: normUri, original_preview_url: dataUri, references: existing.references ?? [] };
    }

    const supabase = requireSupabase(ctx);
    const { error: uploadErr } = await supabase.storage
      .from(PRIVATE_BUCKET)
      .upload(objectPath, validated.buffer, {
        contentType: validated.detectedMime,
        upsert: true,
      });
    if (uploadErr) {
      throw new CmsHttpError(500, 'STORAGE_UPLOAD_ERROR', uploadErr.message);
    }

    if (normalized && normalizedPath) {
      const { error: normErr } = await supabase.storage
        .from(PRIVATE_BUCKET)
        .upload(normalizedPath, normalized.buffer, {
          contentType: normalized.mime,
          upsert: true,
        });
      if (normErr) {
        throw new CmsHttpError(500, 'STORAGE_UPLOAD_ERROR', normErr.message);
      }
    }

    let publicBucket = existing.public_bucket;
    let publicPath = existing.public_object_path;
    if (existing.storage_visibility === 'public') {
      const opt = isRegistryGraphic && validated.isImage
        ? await normalizeLogoOrIconAsset({
            originalBuffer: validated.buffer,
            detectedMime: validated.detectedMime,
            appearance: defaultAppearance,
            outputFormat: 'webp',
          })
        : await optimizeForPublicDelivery(validated.buffer, validated.detectedMime);
      const nextPubPath = buildVersionedObjectPath(
        params.category,
        baseName,
        opt.checksum,
        opt.extension
      );
      const { error: pubErr } = await supabase.storage
        .from(PUBLIC_BUCKET)
        .upload(nextPubPath, opt.buffer, {
          contentType: opt.mime,
          upsert: true,
          cacheControl: '31536000',
        });
      if (pubErr) throw new CmsHttpError(500, 'PUBLIC_UPLOAD_ERROR', pubErr.message);
      publicBucket = PUBLIC_BUCKET;
      publicPath = nextPubPath;
    }

    const { data, error } = await supabase
      .from('portfolio_assets')
      .update({
        bucket: PRIVATE_BUCKET,
        object_path: objectPath,
        normalized_object_path: normalizedPath,
        normalized_width: normalized?.width ?? null,
        normalized_height: normalized?.height ?? null,
        normalization_version: normalized ? (existing.normalization_version ?? 0) + 1 : 0,
        appearance_settings: (defaultAppearance ?? {}) as unknown as Json,
        public_bucket: publicBucket,
        public_object_path: publicPath,
        mime_type: validated.detectedMime,
        width: validated.width,
        height: validated.height,
        file_size_bytes: validated.sizeBytes,
        original_filename: validated.safeFilename,
        checksum: validated.checksum,
        display_name: cleanDisplayName ?? existing.display_name ?? null,
        alt_text: cleanAlt,
        caption: params.caption?.trim() || null,
        attribution_url: cleanAttribution ?? existing.attribution_url ?? null,
        version: existing.version + 1,
      })
      .eq('id', existing.id)
      .select('*')
      .single();

    if (error || !data) throw new CmsHttpError(500, 'DB_ERROR', error?.message || 'Asset update failed.');
    return data as unknown as AdminAssetRecord;
  }

  // New upload -> always starts PRIVATE in portfolio-private until explicitly approved & promoted
  const keyBase = sanitizeBaseFilename(cleanDisplayName || params.originalFilename);
  const sourceKey = generateSourceKey('A', keyBase);
  const now = new Date().toISOString();

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    const id = randomUUID();
    const dataUri = `data:${validated.detectedMime};base64,${validated.buffer.toString('base64')}`;
    store.blobData.set(id, { mime: validated.detectedMime, dataUri, buffer: validated.buffer });
    let normUri = dataUri;
    if (normalized) {
      normUri = `data:${normalized.mime};base64,${normalized.buffer.toString('base64')}`;
      store.normalizedBlobData.set(id, { mime: normalized.mime, dataUri: normUri });
    }
    const created: AdminAssetRecord = {
      id,
      source_key: sourceKey,
      display_name: cleanDisplayName,
      attribution_url: cleanAttribution,
      bucket: PRIVATE_BUCKET,
      object_path: objectPath,
      normalized_object_path: normalizedPath,
      normalized_width: normalized?.width ?? null,
      normalized_height: normalized?.height ?? null,
      normalization_version: normalized ? 1 : 0,
      appearance_settings: (defaultAppearance ?? {}) as unknown as Record<string, unknown>,
      public_bucket: null,
      public_object_path: null,
      storage_visibility: 'private',
      category: params.category,
      kind: params.kind,
      mime_type: validated.detectedMime,
      alt_text: cleanAlt,
      caption: params.caption?.trim() || null,
      width: validated.width,
      height: validated.height,
      file_size_bytes: validated.sizeBytes,
      original_filename: validated.safeFilename,
      checksum: validated.checksum,
      approval_state: 'pending',
      editorial_state: 'draft',
      version: 1,
      archived_at: null,
      updated_at: now,
      preview_url: normUri,
      original_preview_url: dataUri,
      references: [],
    };
    store.assets.unshift(created);
    return created;
  }

  const supabase = requireSupabase(ctx);
  const { error: uploadErr } = await supabase.storage
    .from(PRIVATE_BUCKET)
    .upload(objectPath, validated.buffer, {
      contentType: validated.detectedMime,
      upsert: false,
    });

  if (uploadErr) {
    throw new CmsHttpError(500, 'STORAGE_UPLOAD_ERROR', uploadErr.message);
  }

  if (normalized && normalizedPath) {
    const { error: normErr } = await supabase.storage
      .from(PRIVATE_BUCKET)
      .upload(normalizedPath, normalized.buffer, {
        contentType: normalized.mime,
        upsert: true,
      });
    if (normErr) {
      await supabase.storage.from(PRIVATE_BUCKET).remove([objectPath]).catch(() => {});
      throw new CmsHttpError(500, 'STORAGE_UPLOAD_ERROR', normErr.message);
    }
  }

  const { data, error } = await supabase
    .from('portfolio_assets')
    .insert({
      source_key: sourceKey,
      display_name: cleanDisplayName,
      attribution_url: cleanAttribution,
      bucket: PRIVATE_BUCKET,
      object_path: objectPath,
      normalized_object_path: normalizedPath,
      normalized_width: normalized?.width ?? null,
      normalized_height: normalized?.height ?? null,
      normalization_version: normalized ? 1 : 0,
      appearance_settings: (defaultAppearance ?? {}) as unknown as Json,
      storage_visibility: 'private',
      category: params.category,
      kind: params.kind,
      mime_type: validated.detectedMime,
      alt_text: cleanAlt,
      caption: params.caption?.trim() || null,
      width: validated.width,
      height: validated.height,
      file_size_bytes: validated.sizeBytes,
      original_filename: validated.safeFilename,
      checksum: validated.checksum,
      approval_state: 'pending',
      editorial_state: 'draft',
    })
    .select('*')
    .single();

  if (error || !data) {
    // Cleanup orphan uploaded files on DB insert failure
    const toRemove = normalizedPath ? [objectPath, normalizedPath] : [objectPath];
    await supabase.storage.from(PRIVATE_BUCKET).remove(toRemove).catch(() => {});
    throw new CmsHttpError(500, 'DB_ERROR', error?.message || 'Failed to record uploaded media.');
  }

  const [normSigned, origSigned] = await Promise.all([
    supabase.storage.from(PRIVATE_BUCKET).createSignedUrl(normalizedPath ?? objectPath, 300),
    normalizedPath
      ? supabase.storage.from(PRIVATE_BUCKET).createSignedUrl(objectPath, 300)
      : Promise.resolve({ data: null }),
  ]);

  return {
    ...(data as unknown as AdminAssetRecord),
    preview_url: normSigned.data?.signedUrl ?? null,
    original_preview_url: origSigned.data?.signedUrl ?? normSigned.data?.signedUrl ?? null,
    references: [],
  };
}

export async function updateMediaMetadata(
  ctx: RepoContext,
  assetId: string,
  rawInput: unknown
): Promise<AdminAssetRecord> {
  const parsed = AssetUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Invalid media metadata.', parsed.error.flatten());
  }
  const input = parsed.data;

  if (ctx.admin.isTestMode) {
    const asset = getTestStore().assets.find((a) => a.id === assetId);
    if (!asset) throw new CmsHttpError(404, 'NOT_FOUND', 'Asset not found.');
    if (input.expectedVersion !== undefined && input.expectedVersion !== asset.version) {
      throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Asset was updated in another session.');
    }
    asset.display_name = input.displayName;
    asset.alt_text = input.altText;
    asset.caption = input.caption;
    asset.attribution_url = input.attributionUrl;
    asset.category = input.category;
    asset.kind = input.kind;
    asset.version += 1;
    asset.updated_at = new Date().toISOString();
    return asset;
  }

  const supabase = requireSupabase(ctx);
  const { data: existing } = await supabase
    .from('portfolio_assets')
    .select('id, version')
    .eq('id', assetId)
    .single();
  if (!existing) throw new CmsHttpError(404, 'NOT_FOUND', 'Asset not found.');
  if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
    throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Asset was updated in another session.');
  }

  const { data, error } = await supabase
    .from('portfolio_assets')
    .update({
      display_name: input.displayName,
      alt_text: input.altText,
      caption: input.caption,
      attribution_url: input.attributionUrl,
      category: input.category,
      kind: input.kind,
      version: existing.version + 1,
    })
    .eq('id', assetId)
    .eq('version', existing.version)
    .select('*')
    .maybeSingle();

  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  if (!data) throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Concurrent edit detected.');
  return data as unknown as AdminAssetRecord;
}

/**
 * Promote an approved private asset into portfolio-public with an optimized content-hashed path.
 */
export async function promoteMediaToPublic(
  ctx: RepoContext,
  assetId: string
): Promise<AdminAssetRecord> {
  const all = await listMediaAssets(ctx, { includeArchived: false });
  const asset = all.find((a) => a.id === assetId);
  if (!asset) throw new CmsHttpError(404, 'NOT_FOUND', 'Asset not found.');

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    const target = store.assets.find((a) => a.id === assetId)!;
    target.storage_visibility = 'public';
    target.public_bucket = PUBLIC_BUCKET;
    target.public_object_path = target.public_object_path ?? target.object_path;
    target.approval_state = 'approved';
    target.editorial_state = 'published';
    target.version += 1;
    target.updated_at = new Date().toISOString();
    // Also publish any links pointing to this asset
    for (const link of store.assetLinks) {
      if (link.asset_id === assetId) link.editorial_state = 'published';
    }
    return target;
  }

  const supabase = requireSupabase(ctx);
  let publicBucket = asset.public_bucket ?? PUBLIC_BUCKET;
  let publicPath = asset.public_object_path;

  if (asset.storage_visibility === 'private') {
    const { data: blob, error: dlErr } = await supabase.storage
      .from(asset.bucket)
      .download(asset.object_path);
    if (dlErr || !blob) {
      throw new CmsHttpError(500, 'STORAGE_DOWNLOAD_ERROR', dlErr?.message || 'Unable to read private source asset.');
    }

    const rawBuf = Buffer.from(await blob.arrayBuffer());
    const hasCustomAppearance =
      asset.appearance_settings &&
      typeof asset.appearance_settings === 'object' &&
      Object.keys(asset.appearance_settings).length > 0;
    const useNonDestructiveProcessor =
      (isSvgEligibleAsset(asset.category, asset.kind) || hasCustomAppearance) &&
      asset.mime_type !== 'application/pdf';
    const opt = useNonDestructiveProcessor
      ? await normalizeLogoOrIconAsset({
          originalBuffer: rawBuf,
          detectedMime: asset.mime_type as Parameters<typeof optimizeForPublicDelivery>[1],
          appearance: asset.appearance_settings as AssetAppearanceSettings | null,
          outputFormat: 'webp',
          assetKind: asset.kind,
        })
      : await optimizeForPublicDelivery(
          rawBuf,
          asset.mime_type as Parameters<typeof optimizeForPublicDelivery>[1],
          { kind: asset.kind }
        );
    const baseName = sanitizeBaseFilename(asset.original_filename ?? asset.source_key);
    publicPath = buildVersionedObjectPath(asset.category, baseName, opt.checksum, opt.extension);
    publicBucket = PUBLIC_BUCKET;

    const { error: pubErr } = await supabase.storage
      .from(PUBLIC_BUCKET)
      .upload(publicPath, opt.buffer, {
        contentType: opt.mime,
        upsert: true,
        cacheControl: '31536000',
      });
    if (pubErr) throw new CmsHttpError(500, 'PUBLIC_PROMOTE_ERROR', pubErr.message);
  }

  const { data, error } = await supabase
    .from('portfolio_assets')
    .update({
      storage_visibility: 'public',
      public_bucket: publicBucket,
      public_object_path: publicPath ?? asset.object_path,
      approval_state: 'approved',
      editorial_state: 'published',
      version: asset.version + 1,
    })
    .eq('id', assetId)
    .select('*')
    .single();
  if (error || !data) throw new CmsHttpError(500, 'DB_ERROR', error?.message || 'Failed to mark asset published.');

  await supabase
    .from('portfolio_asset_links')
    .update({ editorial_state: 'published' })
    .eq('asset_id', assetId);

  return data as unknown as AdminAssetRecord;
}

/**
 * Update optical appearance settings (autoTrim, opticalScale, alignX, alignY, manual crop)
 * or reprocess an existing logo/icon non-destructively from its preserved private original.
 * Generates versioned normalized derivatives (and updates public_object_path if already public).
 */
export async function updateAssetAppearance(
  ctx: RepoContext,
  assetId: string,
  rawInput: unknown
): Promise<AdminAssetRecord> {
  const parsed = AssetAppearancePayloadSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Invalid appearance settings.', parsed.error.flatten());
  }
  const input = parsed.data;

  const all = await listMediaAssets(ctx, { includeArchived: false });
  const asset = all.find((a) => a.id === assetId);
  if (!asset) throw new CmsHttpError(404, 'NOT_FOUND', 'Asset not found.');
  if (asset.mime_type === 'application/pdf') {
    throw new CmsHttpError(400, 'UNSUPPORTED_ASSET', 'Appearance normalization applies to image and SVG assets only.');
  }
  if (input.expectedVersion !== undefined && input.expectedVersion !== asset.version) {
    throw new CmsHttpError(409, 'VERSION_CONFLICT', 'Asset was updated in another session.');
  }

  const isRegistryGraphic = isSvgEligibleAsset(asset.category, asset.kind);
  const effectiveMode = input.mode ?? (isRegistryGraphic ? 'logo' : 'photo');
  const appearance: AssetAppearanceSettings = {
    autoTrim: effectiveMode === 'logo' ? input.autoTrim : false,
    opticalScale: input.opticalScale,
    alignX: input.alignX,
    alignY: input.alignY,
    crop: input.crop ?? null,
    cropRect: input.cropRect ?? null,
    rotation: input.rotation ?? 0,
    flipX: Boolean(input.flipX),
    flipY: Boolean(input.flipY),
    zoom: input.zoom ?? 1,
    aspectPreset: input.aspectPreset ?? null,
    mode: effectiveMode,
  };

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    const target = store.assets.find((a) => a.id === assetId)!;
    const origBlob = store.blobData.get(assetId);
    if (origBlob?.buffer) {
      const normalized = await normalizeLogoOrIconAsset({
        originalBuffer: origBlob.buffer,
        detectedMime: target.mime_type as Parameters<typeof optimizeForPublicDelivery>[1],
        appearance,
        outputFormat: 'png',
      });
      appearance.detectedBbox = normalized.detectedBbox;
      const normUri = `data:${normalized.mime};base64,${normalized.buffer.toString('base64')}`;
      store.normalizedBlobData.set(assetId, { mime: normalized.mime, dataUri: normUri });
      const baseName = sanitizeBaseFilename(target.original_filename ?? target.source_key);
      target.normalized_object_path = buildVersionedObjectPath(
        `${target.category}/normalized`,
        baseName,
        normalized.checksum,
        normalized.extension
      );
      target.normalized_width = normalized.width;
      target.normalized_height = normalized.height;
      target.normalization_version = (target.normalization_version ?? 0) + 1;
      if (target.storage_visibility === 'public') {
        target.public_object_path = buildVersionedObjectPath(
          target.category,
          baseName,
          normalized.checksum,
          normalized.extension
        );
      }
      target.preview_url = normUri;
    }
    target.appearance_settings = appearance as unknown as Record<string, unknown>;
    target.version += 1;
    target.updated_at = new Date().toISOString();
    return { ...target, references: asset.references ?? [] };
  }

  const supabase = requireSupabase(ctx);
  const { data: origBlob, error: dlErr } = await supabase.storage
    .from(asset.bucket)
    .download(asset.object_path);
  if (dlErr || !origBlob) {
    throw new CmsHttpError(500, 'STORAGE_DOWNLOAD_ERROR', dlErr?.message || 'Unable to read preserved original asset.');
  }

  const origBuf = Buffer.from(await origBlob.arrayBuffer());
  const baseName = sanitizeBaseFilename(asset.original_filename ?? asset.source_key);

  const normalizedPrivate = await normalizeLogoOrIconAsset({
    originalBuffer: origBuf,
    detectedMime: asset.mime_type as Parameters<typeof optimizeForPublicDelivery>[1],
    appearance,
    outputFormat: 'png',
  });
  appearance.detectedBbox = normalizedPrivate.detectedBbox;

  const normPrivatePath = buildVersionedObjectPath(
    `${asset.category}/normalized`,
    baseName,
    normalizedPrivate.checksum,
    normalizedPrivate.extension
  );

  const { error: normUpErr } = await supabase.storage
    .from(PRIVATE_BUCKET)
    .upload(normPrivatePath, normalizedPrivate.buffer, {
      contentType: normalizedPrivate.mime,
      upsert: true,
    });
  if (normUpErr) throw new CmsHttpError(500, 'STORAGE_UPLOAD_ERROR', normUpErr.message);

  let nextPublicBucket = asset.public_bucket;
  let nextPublicPath = asset.public_object_path;
  if (asset.storage_visibility === 'public') {
    const normalizedPublic = await normalizeLogoOrIconAsset({
      originalBuffer: origBuf,
      detectedMime: asset.mime_type as Parameters<typeof optimizeForPublicDelivery>[1],
      appearance,
      outputFormat: 'webp',
    });
    nextPublicBucket = PUBLIC_BUCKET;
    nextPublicPath = buildVersionedObjectPath(
      asset.category,
      baseName,
      normalizedPublic.checksum,
      normalizedPublic.extension
    );
    const { error: pubUpErr } = await supabase.storage
      .from(PUBLIC_BUCKET)
      .upload(nextPublicPath, normalizedPublic.buffer, {
        contentType: normalizedPublic.mime,
        upsert: true,
        cacheControl: '31536000',
      });
    if (pubUpErr) throw new CmsHttpError(500, 'PUBLIC_UPLOAD_ERROR', pubUpErr.message);
  }

  const { data, error } = await supabase
    .from('portfolio_assets')
    .update({
      normalized_object_path: normPrivatePath,
      normalized_width: normalizedPrivate.width,
      normalized_height: normalizedPrivate.height,
      normalization_version: (asset.normalization_version ?? 0) + 1,
      appearance_settings: appearance as unknown as Json,
      public_bucket: nextPublicBucket,
      public_object_path: nextPublicPath,
      version: asset.version + 1,
    })
    .eq('id', assetId)
    .select('*')
    .single();

  if (error || !data) throw new CmsHttpError(500, 'DB_ERROR', error?.message || 'Failed to save asset appearance.');
  return data as unknown as AdminAssetRecord;
}

/**
 * Reprocess an existing asset (e.g. previously uploaded logo) using its current or default appearance settings.
 */
export async function reprocessMediaAsset(
  ctx: RepoContext,
  assetId: string
): Promise<AdminAssetRecord> {
  const all = await listMediaAssets(ctx, { includeArchived: false });
  const asset = all.find((a) => a.id === assetId);
  if (!asset) throw new CmsHttpError(404, 'NOT_FOUND', 'Asset not found.');
  const defaultAlignX =
    asset.category === 'icons' || asset.kind === 'tech_icon' || asset.kind === 'functional_icon'
      ? 'center'
      : 'left';
  const norm = normalizeAppearanceSettings(asset.appearance_settings, defaultAlignX);
  return updateAssetAppearance(ctx, assetId, {
    autoTrim: norm.autoTrim,
    opticalScale: norm.opticalScale,
    alignX: norm.alignX,
    alignY: norm.alignY,
    crop: norm.crop,
    expectedVersion: asset.version,
  });
}

export interface LinkedMediaItem {
  linkId: string;
  assetId: string;
  sourceKey: string;
  displayName: string | null;
  altText: string;
  caption: string | null;
  mimeType: string;
  kind: string;
  width: number | null;
  height: number | null;
  normalizedWidth: number | null;
  normalizedHeight: number | null;
  storageVisibility: string;
  approvalState: string;
  assetEditorialState: string;
  linkEditorialState: string;
  purpose: string;
  sortOrder: number;
  previewUrl: string | null;
}

export async function listLinkedMediaForEntity(
  ctx: RepoContext,
  entityType: string,
  entitySourceKey: string,
  purpose?: string
): Promise<LinkedMediaItem[]> {
  const allAssets = await listMediaAssets(ctx, { includeArchived: false });
  const results: LinkedMediaItem[] = [];

  for (const asset of allAssets) {
    for (const ref of asset.references ?? []) {
      if (ref.entity_type !== entityType || ref.entity_source_key !== entitySourceKey) continue;
      if (purpose && ref.purpose !== purpose) continue;
      results.push({
        linkId: ref.id,
        assetId: asset.id,
        sourceKey: asset.source_key,
        displayName: asset.display_name ?? null,
        altText: asset.alt_text,
        caption: asset.caption,
        mimeType: asset.mime_type,
        kind: asset.kind,
        width: asset.width ?? null,
        height: asset.height ?? null,
        normalizedWidth: asset.normalized_width ?? null,
        normalizedHeight: asset.normalized_height ?? null,
        storageVisibility: asset.storage_visibility,
        approvalState: asset.approval_state,
        assetEditorialState: asset.editorial_state,
        linkEditorialState: ref.editorial_state,
        purpose: ref.purpose,
        sortOrder: ref.sort_order,
        previewUrl: asset.preview_url ?? null,
      });
    }
  }

  return results.sort((a, b) => a.sortOrder - b.sortOrder);
}

function isProjectSingletonPurpose(entityType: string, purpose: string): boolean {
  return (
    entityType === 'project' &&
    (PROJECT_SINGLETON_PURPOSES as readonly string[]).includes(purpose)
  );
}

export async function linkMediaAsset(
  ctx: RepoContext,
  rawInput: unknown
): Promise<AdminAssetLinkRecord> {
  const parsed = AssetLinkPayloadSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Invalid asset link payload.', parsed.error.flatten());
  }
  const input = parsed.data;
  const singleton = isProjectSingletonPurpose(input.entityType, input.purpose);

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    const asset = store.assets.find((a) => a.id === input.assetId);
    if (!asset) throw new CmsHttpError(404, 'NOT_FOUND', 'Asset not found.');
    const existing = store.assetLinks.find(
      (l) =>
        l.asset_id === input.assetId &&
        l.entity_type === input.entityType &&
        l.entity_source_key === input.entitySourceKey &&
        l.purpose === input.purpose
    );
    if (existing) return existing;

    // Enforce <= 1 active project_logo / project_cover / hero_media per project without deleting Storage objects
    if (singleton) {
      store.assetLinks = store.assetLinks.filter(
        (l) =>
          !(
            l.entity_type === input.entityType &&
            l.entity_source_key === input.entitySourceKey &&
            l.purpose === input.purpose
          )
      );
    }

    const siblingOrders = store.assetLinks
      .filter(
        (l) =>
          l.entity_type === input.entityType &&
          l.entity_source_key === input.entitySourceKey &&
          l.purpose === input.purpose
      )
      .map((l) => l.sort_order);
    const nextOrder =
      singleton
        ? 0
        : input.sortOrder !== undefined
          ? input.sortOrder
          : siblingOrders.length > 0
            ? Math.max(...siblingOrders) + 1
            : 0;
    const created: AdminAssetLinkRecord = {
      id: randomUUID(),
      asset_id: input.assetId,
      entity_type: input.entityType,
      entity_source_key: input.entitySourceKey,
      purpose: input.purpose,
      sort_order: nextOrder,
      editorial_state: asset.editorial_state === 'published' ? 'published' : 'draft',
    };
    store.assetLinks.push(created);
    return created;
  }

  const supabase = requireSupabase(ctx);
  const { data: asset } = await supabase
    .from('portfolio_assets')
    .select('id, editorial_state')
    .eq('id', input.assetId)
    .single();
  if (!asset) throw new CmsHttpError(404, 'NOT_FOUND', 'Asset not found.');

  // Enforce <= 1 active project_logo / project_cover / hero_media per project without deleting Storage objects
  if (singleton) {
    const { error: clearErr } = await supabase
      .from('portfolio_asset_links')
      .delete()
      .eq('entity_type', input.entityType)
      .eq('entity_source_key', input.entitySourceKey)
      .eq('purpose', input.purpose)
      .neq('asset_id', input.assetId);
    if (clearErr) throw new CmsHttpError(500, 'DB_ERROR', clearErr.message);
  }

  let nextOrder = singleton ? 0 : input.sortOrder;
  if (nextOrder === undefined) {
    const { data: siblings } = await supabase
      .from('portfolio_asset_links')
      .select('sort_order')
      .eq('entity_type', input.entityType)
      .eq('entity_source_key', input.entitySourceKey)
      .eq('purpose', input.purpose)
      .order('sort_order', { ascending: false })
      .limit(1);
    nextOrder = siblings && siblings.length > 0 ? (siblings[0]!.sort_order ?? 0) + 1 : 0;
  }

  const { data, error } = await supabase
    .from('portfolio_asset_links')
    .upsert(
      {
        asset_id: input.assetId,
        entity_type: input.entityType,
        entity_source_key: input.entitySourceKey,
        purpose: input.purpose,
        sort_order: nextOrder,
        editorial_state: asset.editorial_state === 'published' ? 'published' : 'draft',
      },
      { onConflict: 'asset_id,entity_type,entity_source_key,purpose' }
    )
    .select('*')
    .single();
  if (error || !data) throw new CmsHttpError(500, 'DB_ERROR', error?.message || 'Failed to link asset.');
  return data as unknown as AdminAssetLinkRecord;
}

/**
 * Change the semantic media role (`purpose`) of an existing project/entity link without re-uploading.
 * Automatically replaces any previous singleton role on the same project while preserving Storage objects.
 */
export async function updateMediaLinkRole(
  ctx: RepoContext,
  rawInput: unknown
): Promise<AdminAssetLinkRecord> {
  const parsed = AssetLinkUpdateRoleSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Invalid media link role update.', parsed.error.flatten());
  }
  const { linkId, purpose } = parsed.data;

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    const target = store.assetLinks.find((l) => l.id === linkId);
    if (!target) throw new CmsHttpError(404, 'NOT_FOUND', 'Media link not found.');
    if (target.purpose === purpose) return target;

    const singleton = isProjectSingletonPurpose(target.entity_type, purpose);
    if (singleton) {
      store.assetLinks = store.assetLinks.filter(
        (l) =>
          l.id === target.id ||
          !(
            l.entity_type === target.entity_type &&
            l.entity_source_key === target.entity_source_key &&
            l.purpose === purpose
          )
      );
    }

    // If the same asset already has a link with the target purpose, remove the old duplicate link
    const existingDuplicate = store.assetLinks.find(
      (l) =>
        l.id !== target.id &&
        l.asset_id === target.asset_id &&
        l.entity_type === target.entity_type &&
        l.entity_source_key === target.entity_source_key &&
        l.purpose === purpose
    );
    if (existingDuplicate) {
      store.assetLinks = store.assetLinks.filter((l) => l.id !== target.id);
      return existingDuplicate;
    }

    const siblingOrders = store.assetLinks
      .filter(
        (l) =>
          l.id !== target.id &&
          l.entity_type === target.entity_type &&
          l.entity_source_key === target.entity_source_key &&
          l.purpose === purpose
      )
      .map((l) => l.sort_order);
    target.purpose = purpose;
    target.sort_order = singleton ? 0 : siblingOrders.length > 0 ? Math.max(...siblingOrders) + 1 : 0;
    return target;
  }

  const supabase = requireSupabase(ctx);
  const { data: target, error: fetchErr } = await supabase
    .from('portfolio_asset_links')
    .select('*')
    .eq('id', linkId)
    .single();
  if (fetchErr || !target) throw new CmsHttpError(404, 'NOT_FOUND', 'Media link not found.');
  if (target.purpose === purpose) return target as unknown as AdminAssetLinkRecord;

  const singleton = isProjectSingletonPurpose(target.entity_type, purpose);
  if (singleton) {
    const { error: clearErr } = await supabase
      .from('portfolio_asset_links')
      .delete()
      .eq('entity_type', target.entity_type)
      .eq('entity_source_key', target.entity_source_key)
      .eq('purpose', purpose)
      .neq('id', linkId);
    if (clearErr) throw new CmsHttpError(500, 'DB_ERROR', clearErr.message);
  }

  // Check if same asset is already linked in the target purpose
  const { data: duplicate } = await supabase
    .from('portfolio_asset_links')
    .select('*')
    .eq('asset_id', target.asset_id)
    .eq('entity_type', target.entity_type)
    .eq('entity_source_key', target.entity_source_key)
    .eq('purpose', purpose)
    .neq('id', linkId)
    .maybeSingle();

  if (duplicate) {
    await supabase.from('portfolio_asset_links').delete().eq('id', linkId);
    return duplicate as unknown as AdminAssetLinkRecord;
  }

  let nextOrder = 0;
  if (!singleton) {
    const { data: siblings } = await supabase
      .from('portfolio_asset_links')
      .select('sort_order')
      .eq('entity_type', target.entity_type)
      .eq('entity_source_key', target.entity_source_key)
      .eq('purpose', purpose)
      .order('sort_order', { ascending: false })
      .limit(1);
    nextOrder = siblings && siblings.length > 0 ? (siblings[0]!.sort_order ?? 0) + 1 : 0;
  }

  const { data: updated, error: updErr } = await supabase
    .from('portfolio_asset_links')
    .update({ purpose, sort_order: nextOrder })
    .eq('id', linkId)
    .select('*')
    .single();
  if (updErr || !updated) {
    throw new CmsHttpError(500, 'DB_ERROR', updErr?.message || 'Failed to update media role.');
  }
  return updated as unknown as AdminAssetLinkRecord;
}

export async function reorderMediaLinks(
  ctx: RepoContext,
  rawInput: unknown
): Promise<void> {
  const parsed = AssetLinkReorderSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Invalid media link reorder payload.', parsed.error.flatten());
  }
  const { entityType, entitySourceKey, orderedLinkIds } = parsed.data;

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    orderedLinkIds.forEach((linkId, idx) => {
      const target = store.assetLinks.find(
        (l) =>
          l.id === linkId &&
          l.entity_type === entityType &&
          l.entity_source_key === entitySourceKey
      );
      if (target) target.sort_order = idx;
    });
    return;
  }

  const supabase = requireSupabase(ctx);
  for (let idx = 0; idx < orderedLinkIds.length; idx++) {
    const { error } = await supabase
      .from('portfolio_asset_links')
      .update({ sort_order: idx })
      .eq('id', orderedLinkIds[idx]!)
      .eq('entity_type', entityType)
      .eq('entity_source_key', entitySourceKey);
    if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  }
}

export async function unlinkMediaAsset(ctx: RepoContext, linkId: string): Promise<void> {
  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    store.assetLinks = store.assetLinks.filter((l) => l.id !== linkId);
    return;
  }
  const supabase = requireSupabase(ctx);
  const { error } = await supabase.from('portfolio_asset_links').delete().eq('id', linkId);
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
}

/**
 * Deletion integrity check: blocks accidental removal of assets referenced by published or draft content.
 */
export async function archiveOrDeleteMediaAsset(
  ctx: RepoContext,
  assetId: string,
  mode: 'archive' | 'delete'
): Promise<{ removed: boolean; archived: boolean }> {
  const all = await listMediaAssets(ctx, { includeArchived: true });
  const asset = all.find((a) => a.id === assetId);
  if (!asset) throw new CmsHttpError(404, 'NOT_FOUND', 'Media asset not found.');

  const refs = asset.references ?? [];
  if (refs.length > 0) {
    const refSummary = refs
      .map((r) => `${r.entity_type}:${r.entity_source_key} (${r.purpose}, ${r.editorial_state})`)
      .join(', ');
    throw new CmsHttpError(
      409,
      'ASSET_IN_USE',
      `Cannot ${mode} "${asset.source_key}" because it is currently referenced by: ${refSummary}. Unlink or replace the asset first.`,
      { references: refs }
    );
  }

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    if (mode === 'archive') {
      const target = store.assets.find((a) => a.id === assetId)!;
      target.archived_at = new Date().toISOString();
      target.editorial_state = 'archived';
      target.approval_state = 'revoked';
      return { removed: false, archived: true };
    }
    store.assets = store.assets.filter((a) => a.id !== assetId);
    store.blobData.delete(assetId);
    return { removed: true, archived: false };
  }

  const supabase = requireSupabase(ctx);
  if (mode === 'archive') {
    const { error } = await supabase
      .from('portfolio_assets')
      .update({
        archived_at: new Date().toISOString(),
        editorial_state: 'archived',
        approval_state: 'revoked',
      })
      .eq('id', assetId);
    if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
    return { removed: false, archived: true };
  }

  // Only remove Storage objects owned by our dedicated CMS buckets (never delete legacy unrelated objects!)
  if (asset.bucket === PRIVATE_BUCKET) {
    await supabase.storage.from(PRIVATE_BUCKET).remove([asset.object_path]).catch(() => {});
  }
  if (asset.public_bucket === PUBLIC_BUCKET && asset.public_object_path) {
    await supabase.storage.from(PUBLIC_BUCKET).remove([asset.public_object_path]).catch(() => {});
  }

  const { error } = await supabase.from('portfolio_assets').delete().eq('id', assetId);
  if (error) throw new CmsHttpError(500, 'DB_ERROR', error.message);
  return { removed: true, archived: false };
}
