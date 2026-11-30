import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, parseJsonBody, requireRepoContext } from '@/lib/admin/http';
import {
  archiveOrDeleteMediaAsset,
  listMediaAssets,
  promoteMediaToPublic,
  reprocessMediaAsset,
  updateAssetAppearance,
  updateMediaMetadata,
  uploadPrivateMedia,
} from '@/lib/admin/mediaRepository';

export const prerender = false;

export const GET: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const category = context.url.searchParams.get('category') ?? undefined;
    const kindsParam = context.url.searchParams.get('kinds') ?? undefined;
    const kinds = kindsParam
      ? kindsParam
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean)
      : undefined;
    const search = context.url.searchParams.get('search') ?? undefined;
    const includeArchived = context.url.searchParams.get('archived') === 'true';
    const items = await listMediaAssets(ctx, { category, kinds, search, includeArchived });
    return jsonResponse({ items });
  } catch (err) {
    return handleApiError(err);
  }
};

export const POST: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const form = await context.request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return jsonResponse({ error: 'Select a file to upload.' }, 400);
    }

    const category = String(form.get('category') ?? 'projects');
    const kind = String(form.get('kind') ?? 'project_image');
    const displayName = form.get('displayName') ? String(form.get('displayName')) : null;
    const altText = String(form.get('altText') ?? '');
    const caption = form.get('caption') ? String(form.get('caption')) : null;
    const attributionUrl = form.get('attributionUrl') ? String(form.get('attributionUrl')) : null;
    const replaceAssetId = form.get('replaceAssetId') ? String(form.get('replaceAssetId')) : null;
    let initialAppearance: Record<string, unknown> | null = null;
    const rawEditSpec = form.get('editSpec');
    if (typeof rawEditSpec === 'string' && rawEditSpec.trim()) {
      try {
        initialAppearance = JSON.parse(rawEditSpec) as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: 'Invalid image edit configuration payload.' }, 400);
      }
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const asset = await uploadPrivateMedia(ctx, {
      fileBuffer: buffer,
      originalFilename: file.name,
      claimedMime: file.type || null,
      category,
      kind,
      displayName,
      altText,
      caption,
      attributionUrl,
      replaceAssetId,
      initialAppearance,
    });

    return jsonResponse({ asset }, replaceAssetId ? 200 : 201);
  } catch (err) {
    return handleApiError(err);
  }
};

export const PATCH: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = (await parseJsonBody(context.request)) as {
      id?: string;
      action?: 'promote' | 'update' | 'appearance' | 'reprocess';
      displayName?: string | null;
      altText?: string;
      caption?: string | null;
      attributionUrl?: string | null;
      category?: string;
      kind?: string;
      expectedVersion?: number;
      autoTrim?: boolean;
      opticalScale?: number;
      alignX?: 'left' | 'center' | 'right';
      alignY?: 'top' | 'center' | 'bottom';
      crop?: { top: number; right: number; bottom: number; left: number } | null;
    };
    if (!body?.id) return jsonResponse({ error: 'Missing asset id.' }, 400);

    if (body.action === 'promote') {
      const asset = await promoteMediaToPublic(ctx, body.id);
      return jsonResponse({ asset });
    }
    if (body.action === 'appearance') {
      const asset = await updateAssetAppearance(ctx, body.id, body);
      return jsonResponse({ asset });
    }
    if (body.action === 'reprocess') {
      const asset = await reprocessMediaAsset(ctx, body.id);
      return jsonResponse({ asset });
    }

    const asset = await updateMediaMetadata(ctx, body.id, body);
    return jsonResponse({ asset });
  } catch (err) {
    return handleApiError(err);
  }
};

export const DELETE: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const id = context.url.searchParams.get('id');
    const mode = context.url.searchParams.get('mode') === 'delete' ? 'delete' : 'archive';
    if (!id) return jsonResponse({ error: 'Missing asset id.' }, 400);
    const result = await archiveOrDeleteMediaAsset(ctx, id, mode);
    return jsonResponse({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
};
