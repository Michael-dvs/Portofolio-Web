import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, parseJsonBody, requireRepoContext } from '@/lib/admin/http';
import { getProfile, saveProfile } from '@/lib/admin/repository';

export const prerender = false;

export const GET: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const data = await getProfile(ctx);
    return jsonResponse(data);
  } catch (err) {
    return handleApiError(err);
  }
};

export const PUT: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = await parseJsonBody(context.request);
    const result = await saveProfile(ctx, body);
    return jsonResponse(result);
  } catch (err) {
    return handleApiError(err);
  }
};

export const DELETE: APIRoute = async () => {
  return jsonResponse(
    { error: 'The singleton primary portfolio profile cannot be deleted.', code: 'FORBIDDEN_DELETE' },
    405
  );
};
