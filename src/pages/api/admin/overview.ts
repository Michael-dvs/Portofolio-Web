import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, requireRepoContext } from '@/lib/admin/http';
import { getOverviewData } from '@/lib/admin/repository';

export const prerender = false;

export const GET: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const data = await getOverviewData(ctx);
    return jsonResponse(data);
  } catch (err) {
    return handleApiError(err);
  }
};
