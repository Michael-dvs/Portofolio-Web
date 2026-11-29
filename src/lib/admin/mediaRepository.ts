import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/database.types';
import { buildStoragePublicUrl } from '@/lib/supabase/server';
import { getLocalImageAsset } from '@/lib/assets/localAssets';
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
  AssetLinkPayloadSchema,
  AssetLinkReorderSchema,
  AssetUpdateSchema,
  ASSET_KINDS,
  MEDIA_CATEGORIES,
  generateSourceKey,
} from './validation';

const PRIVATE_BUCKET = 'portfolio-private';
const PUBLIC_BUCKET = 'portfolio-public';

function requireSupabase(ctx: RepoContext): SupabaseClient<Database> {
  if (!ctx.supabase) {
    throw new CmsHttpError(500, 'NO_DB_CLIENT', 'Authenticated Supabase client is unavailable.');
  }
  return ctx.supabase;
}

export async function listMediaAssets(
  ctx: RepoContext,
  filters?: { category?: string; search?: string; includeArchived?: boolean }
): Promise<AdminAssetRecord[]> {
  let assets: AdminAssetRecord[] = [];
  let links: AdminAssetLinkRecord[] = [];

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
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      const hay = `${asset.source_key} ${asset.alt_text} ${asset.caption ?? ''} ${asset.original_filename ?? ''} ${asset.category}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    let previewUrl: string | null = null;
    if (ctx.admin.isTestMode) {
      const blob = getTestStore().blobData.get(asset.id);
      if (blob) {
        previewUrl = blob.dataUri;
      } else {
        const local = getLocalImageAsset(asset.source_key);
        previewUrl = local?.src ?? buildStoragePublicUrl(asset.public_bucket ?? asset.bucket, asset.public_object_path ?? asset.object_path);
      }
    } else if (asset.storage_visibility === 'private') {
      const supabase = requireSupabase(ctx);
      const { data: signed } = await supabase.storage
        .from(asset.bucket)
        .createSignedUrl(asset.object_path, 300);
      previewUrl = signed?.signedUrl ?? null;
    } else {
      previewUrl = buildStoragePublicUrl(
        asset.public_bucket ?? asset.bucket,
        asset.public_object_path ?? asset.object_path
      );
    }

    enriched.push({
      ...asset,
      preview_url: previewUrl,
      references: linksByAsset.get(asset.id) ?? [],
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
    altText: string;
    caption?: string | null;
    replaceAssetId?: string | null;
  }
): Promise<AdminAssetRecord> {
  if (!MEDIA_CATEGORIES.includes(params.category as (typeof MEDIA_CATEGORIES)[number])) {
    throw new CmsHttpError(400, 'INVALID_CATEGORY', 'Unsupported media category.');
  }
  if (!ASSET_KINDS.includes(params.kind as (typeof ASSET_KINDS)[number])) {
    throw new CmsHttpError(400, 'INVALID_KIND', 'Unsupported asset kind.');
  }
  if (!params.altText.trim()) {
    throw new CmsHttpError(400, 'VALIDATION_ERROR', 'Alt text is required for every uploaded asset.');
  }

  let validated;
  try {
    validated = await validateAndProcessUpload(
      params.fileBuffer,
      params.originalFilename,
      params.claimedMime
    );
  } catch (err) {
    throw new CmsHttpError(
      400,
      'INVALID_UPLOAD',
      err instanceof Error ? err.message : 'Uploaded file failed validation.'
    );
  }

  const baseName = sanitizeBaseFilename(params.originalFilename);
  const objectPath = buildVersionedObjectPath(
    params.category,
    baseName,
    validated.checksum,
    validated.extension
  );

  // Asset replacement flow: keeps stable asset ID & content links while storing new content-hashed version
  if (params.replaceAssetId) {
    const all = await listMediaAssets(ctx, { includeArchived: true });
    const existing = all.find((a) => a.id === params.replaceAssetId);
    if (!existing) throw new CmsHttpError(404, 'NOT_FOUND', 'Asset to replace was not found.');

    if (ctx.admin.isTestMode) {
      const store = getTestStore();
      const target = store.assets.find((a) => a.id === params.replaceAssetId)!;
      const dataUri = `data:${validated.detectedMime};base64,${validated.buffer.toString('base64')}`;
      store.blobData.set(target.id, { mime: validated.detectedMime, dataUri });
      target.bucket = PRIVATE_BUCKET;
      target.object_path = objectPath;
      target.mime_type = validated.detectedMime;
      target.width = validated.width;
      target.height = validated.height;
      target.file_size_bytes = validated.sizeBytes;
      target.original_filename = validated.safeFilename;
      target.checksum = validated.checksum;
      target.alt_text = params.altText.trim();
      target.caption = params.caption?.trim() || null;
      target.version += 1;
      target.updated_at = new Date().toISOString();

      // If previously public, also update public versioned path so public links never break
      if (target.storage_visibility === 'public') {
        const opt = await optimizeForPublicDelivery(validated.buffer, validated.detectedMime);
        target.public_bucket = PUBLIC_BUCKET;
        target.public_object_path = buildVersionedObjectPath(
          params.category,
          baseName,
          opt.checksum,
          opt.extension
        );
      }

      return { ...target, preview_url: dataUri, references: existing.references ?? [] };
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

    let publicBucket = existing.public_bucket;
    let publicPath = existing.public_object_path;
    if (existing.storage_visibility === 'public') {
      const opt = await optimizeForPublicDelivery(validated.buffer, validated.detectedMime);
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
        public_bucket: publicBucket,
        public_object_path: publicPath,
        mime_type: validated.detectedMime,
        width: validated.width,
        height: validated.height,
        file_size_bytes: validated.sizeBytes,
        original_filename: validated.safeFilename,
        checksum: validated.checksum,
        alt_text: params.altText.trim(),
        caption: params.caption?.trim() || null,
        version: existing.version + 1,
      })
      .eq('id', existing.id)
      .select('*')
      .single();

    if (error || !data) throw new CmsHttpError(500, 'DB_ERROR', error?.message || 'Asset update failed.');
    return data as unknown as AdminAssetRecord;
  }

  // New upload -> always starts PRIVATE in portfolio-private until explicitly approved & promoted
  const sourceKey = generateSourceKey('A', baseName);
  const now = new Date().toISOString();

  if (ctx.admin.isTestMode) {
    const store = getTestStore();
    const id = randomUUID();
    const dataUri = `data:${validated.detectedMime};base64,${validated.buffer.toString('base64')}`;
    store.blobData.set(id, { mime: validated.detectedMime, dataUri });
    const created: AdminAssetRecord = {
      id,
      source_key: sourceKey,
      bucket: PRIVATE_BUCKET,
      object_path: objectPath,
      public_bucket: null,
      public_object_path: null,
      storage_visibility: 'private',
      category: params.category,
      kind: params.kind,
      mime_type: validated.detectedMime,
      alt_text: params.altText.trim(),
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
      preview_url: dataUri,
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

  const { data, error } = await supabase
    .from('portfolio_assets')
    .insert({
      source_key: sourceKey,
      bucket: PRIVATE_BUCKET,
      object_path: objectPath,
      storage_visibility: 'private',
      category: params.category,
      kind: params.kind,
      mime_type: validated.detectedMime,
      alt_text: params.altText.trim(),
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
    // Cleanup orphan uploaded file on DB insert failure
    await supabase.storage.from(PRIVATE_BUCKET).remove([objectPath]).catch(() => {});
    throw new CmsHttpError(500, 'DB_ERROR', error?.message || 'Failed to record uploaded media.');
  }

  const { data: signed } = await supabase.storage
    .from(PRIVATE_BUCKET)
    .createSignedUrl(objectPath, 300);

  return {
    ...(data as unknown as AdminAssetRecord),
    preview_url: signed?.signedUrl ?? null,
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
    asset.alt_text = input.altText;
    asset.caption = input.caption;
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
      alt_text: input.altText,
      caption: input.caption,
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
    const opt = await optimizeForPublicDelivery(
      rawBuf,
      asset.mime_type as Parameters<typeof optimizeForPublicDelivery>[1]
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

export interface LinkedMediaItem {
  linkId: string;
  assetId: string;
  sourceKey: string;
  altText: string;
  caption: string | null;
  mimeType: string;
  storageVisibility: string;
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
        altText: asset.alt_text,
        caption: asset.caption,
        mimeType: asset.mime_type,
        storageVisibility: asset.storage_visibility,
        purpose: ref.purpose,
        sortOrder: ref.sort_order,
        previewUrl: asset.preview_url ?? null,
      });
    }
  }

  return results.sort((a, b) => a.sortOrder - b.sortOrder);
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
    const siblingOrders = store.assetLinks
      .filter(
        (l) =>
          l.entity_type === input.entityType &&
          l.entity_source_key === input.entitySourceKey &&
          l.purpose === input.purpose
      )
      .map((l) => l.sort_order);
    const nextOrder =
      input.sortOrder !== undefined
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

  let nextOrder = input.sortOrder;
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
