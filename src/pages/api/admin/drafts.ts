import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, requireRepoContext } from '@/lib/admin/http';
import { discardDraft, listDrafts } from '@/lib/admin/repository';

export const prerender = false;

export const GET: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    return jsonResponse({ items: await listDrafts(ctx) });
  } catch (err) {
    return handleApiError(err);
  }
};

export const DELETE: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const entityType = context.url.searchParams.get('entityType');
    const entityId = context.url.searchParams.get('entityId');
    if (!entityType || !entityId) {
      return jsonResponse({ error: 'Missing entityType or entityId.' }, 400);
    }
    await discardDraft(ctx, entityType, entityId);
    return jsonResponse({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
};
