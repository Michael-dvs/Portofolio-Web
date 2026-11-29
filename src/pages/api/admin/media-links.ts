import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, parseJsonBody, requireRepoContext } from '@/lib/admin/http';
import { linkMediaAsset, unlinkMediaAsset } from '@/lib/admin/mediaRepository';

export const prerender = false;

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
