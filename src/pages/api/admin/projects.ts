import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, parseJsonBody, requireRepoContext } from '@/lib/admin/http';
import {
  deleteProject,
  getProjectById,
  listProjects,
  saveProject,
} from '@/lib/admin/repository';

export const prerender = false;

export const GET: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const id = context.url.searchParams.get('id');
    if (id) {
      return jsonResponse(await getProjectById(ctx, id));
    }
    return jsonResponse(await listProjects(ctx));
  } catch (err) {
    return handleApiError(err);
  }
};

export const POST: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = await parseJsonBody(context.request);
    return jsonResponse(await saveProject(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
};

export const PUT: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = await parseJsonBody(context.request);
    return jsonResponse(await saveProject(ctx, body));
  } catch (err) {
    return handleApiError(err);
  }
};

export const DELETE: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const id = context.url.searchParams.get('id');
    const mode = context.url.searchParams.get('mode') === 'delete' ? 'delete' : 'archive';
    if (!id) return jsonResponse({ error: 'Missing project id.' }, 400);
    await deleteProject(ctx, id, mode);
    return jsonResponse({ ok: true, id, mode });
  } catch (err) {
    return handleApiError(err);
  }
};
