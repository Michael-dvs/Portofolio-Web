import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, parseJsonBody, requireRepoContext } from '@/lib/admin/http';
import { listAuditLogs, listRevisions, restoreRevision } from '@/lib/admin/repository';

export const prerender = false;

export const GET: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const [revisions, auditLogs] = await Promise.all([
      listRevisions(ctx, 50),
      listAuditLogs(ctx, 40),
    ]);
    return jsonResponse({ revisions, auditLogs });
  } catch (err) {
    return handleApiError(err);
  }
};

export const POST: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = (await parseJsonBody(context.request)) as { revisionId?: string };
    if (!body?.revisionId) {
      return jsonResponse({ error: 'Missing revisionId.' }, 400);
    }
    const restored = await restoreRevision(ctx, body.revisionId);
    return jsonResponse({ ok: true, ...restored });
  } catch (err) {
    return handleApiError(err);
  }
};
