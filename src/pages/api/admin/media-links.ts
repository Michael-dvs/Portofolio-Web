import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, parseJsonBody, requireRepoContext } from '@/lib/admin/http';
import {
  linkMediaAsset,
  listLinkedMediaForEntity,
  reorderMediaLinks,
  unlinkMediaAsset,
  updateMediaLinkRole,
} from '@/lib/admin/mediaRepository';

export const prerender = false;

export const GET: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const entityType = context.url.searchParams.get('entityType')?.trim();
    const entitySourceKey = context.url.searchParams.get('entitySourceKey')?.trim();
    const purpose = context.url.searchParams.get('purpose')?.trim() || undefined;
    if (!entityType || !entitySourceKey) {
      return jsonResponse({ error: 'entityType and entitySourceKey are required.' }, 400);
    }
    const items = await listLinkedMediaForEntity(ctx, entityType, entitySourceKey, purpose);
    return jsonResponse({ items });
  } catch (err) {
    return handleApiError(err);
  }
};

export const POST: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = await parseJsonBody(context.request);
    const link = await linkMediaAsset(ctx, body);
    return jsonResponse({ link }, 201);
  } catch (err) {
    return handleApiError(err);
  }
};

export const PATCH: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = await parseJsonBody(context.request);
    await reorderMediaLinks(ctx, body);
    return jsonResponse({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
};

export const PUT: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = await parseJsonBody(context.request);
    const link = await updateMediaLinkRole(ctx, body);
    return jsonResponse({ link });
  } catch (err) {
    return handleApiError(err);
  }
};

export const DELETE: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const id = context.url.searchParams.get('id');
    if (!id) return jsonResponse({ error: 'Missing asset link id.' }, 400);
    await unlinkMediaAsset(ctx, id);
    return jsonResponse({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
};
