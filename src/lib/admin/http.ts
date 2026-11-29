import type { APIContext } from 'astro';
import { CmsHttpError, type RepoContext } from './repository';

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private',
    },
  });
}

export function requireRepoContext(context: APIContext): RepoContext {
  if (!context.locals.admin) {
    throw new CmsHttpError(401, 'UNAUTHORIZED', 'Administrator authentication is required.');
  }
  return {
    admin: context.locals.admin,
    supabase: context.locals.supabase,
  };
}

export function handleApiError(err: unknown): Response {
  if (err instanceof CmsHttpError) {
    return jsonResponse(
      {
        error: err.message,
        code: err.code,
        ...(err.details ? { details: err.details } : {}),
      },
      err.status
    );
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  return jsonResponse({ error: message, code: 'INTERNAL_ERROR' }, 500);
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new CmsHttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }
}
