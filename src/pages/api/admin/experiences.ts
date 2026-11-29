import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, parseJsonBody, requireRepoContext } from '@/lib/admin/http';
import { deleteExperience, listExperiences, saveExperience } from '@/lib/admin/repository';

export const prerender = false;

export const GET: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    return jsonResponse(await listExperiences(ctx));
  } catch (err) {
    return handleApiError(err);
  }
};

export const POST: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = await parseJsonBody(context.request);
    return jsonResponse(await saveExperience(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
};

export const PUT: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = await parseJsonBody(context.request);
    return jsonResponse(await saveExperience(ctx, body));
  } catch (err) {
    return handleApiError(err);
  }
};

export const DELETE: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const id = context.url.searchParams.get('id');
    const mode = context.url.searchParams.get('mode') === 'delete' ? 'delete' : 'archive';
    if (!id) return jsonResponse({ error: 'Missing experience id.' }, 400);
    await deleteExperience(ctx, id, mode);
    return jsonResponse({ ok: true, id, mode });
  } catch (err) {
    return handleApiError(err);
  }
};
