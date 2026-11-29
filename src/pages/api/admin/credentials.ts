import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, parseJsonBody, requireRepoContext } from '@/lib/admin/http';
import { deleteCredential, listCredentials, saveCredential } from '@/lib/admin/repository';

export const prerender = false;

export const GET: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    return jsonResponse(await listCredentials(ctx));
  } catch (err) {
    return handleApiError(err);
  }
};

export const POST: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = await parseJsonBody(context.request);
    return jsonResponse(await saveCredential(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
};

export const PUT: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = await parseJsonBody(context.request);
    return jsonResponse(await saveCredential(ctx, body));
  } catch (err) {
    return handleApiError(err);
  }
};

export const DELETE: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const id = context.url.searchParams.get('id');
    const mode = context.url.searchParams.get('mode') === 'delete' ? 'delete' : 'archive';
    if (!id) return jsonResponse({ error: 'Missing credential id.' }, 400);
    await deleteCredential(ctx, id, mode);
    return jsonResponse({ ok: true, id, mode });
  } catch (err) {
    return handleApiError(err);
  }
};
