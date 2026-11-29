import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, parseJsonBody, requireRepoContext } from '@/lib/admin/http';
import { reorderEntities } from '@/lib/admin/repository';

export const prerender = false;

export const POST: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = await parseJsonBody(context.request);
    await reorderEntities(ctx, body);
    return jsonResponse({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
};
