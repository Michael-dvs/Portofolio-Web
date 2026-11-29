import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, parseJsonBody, requireRepoContext } from '@/lib/admin/http';
import {
  listDrafts,
  listPublishRuns,
  listRevisions,
  listSlugRedirects,
  publishPendingChanges,
} from '@/lib/admin/repository';
import { PublishTriggerSchema } from '@/lib/admin/validation';

export const prerender = false;

export const GET: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const [drafts, runs, revisions, redirects] = await Promise.all([
      listDrafts(ctx),
      listPublishRuns(ctx, 20),
      listRevisions(ctx, 20),
      listSlugRedirects(ctx),
    ]);
    return jsonResponse({
      drafts,
      runs,
      revisions,
      redirects,
      deployHookConfigured: Boolean(process.env.DEPLOY_HOOK_URL?.trim()),
    });
  } catch (err) {
    return handleApiError(err);
  }
};

export const POST: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = await parseJsonBody(context.request);
    const parsed = PublishTriggerSchema.safeParse(body);
    if (!parsed.success) {
      return jsonResponse({ error: 'Invalid publish request.', details: parsed.error.flatten() }, 400);
    }
    const run = await publishPendingChanges(ctx, parsed.data);
    return jsonResponse({ run }, run.status === 'failed' ? 502 : 200);
  } catch (err) {
    return handleApiError(err);
  }
};
