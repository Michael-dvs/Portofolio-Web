import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, parseJsonBody, requireRepoContext } from '@/lib/admin/http';
import { uploadPrivateMedia } from '@/lib/admin/mediaRepository';
import { PRIVATE_MAX_BYTES } from '@/lib/admin/fileValidation';

export const prerender = false;

const PRIVATE_BUCKET = 'portfolio-private';

export const POST: APIRoute = async (context) => {
  let stagedPathToCleanup: string | null = null;
  let supabaseRef: ReturnType<typeof requireRepoContext>['supabase'] = null;

  try {
    const ctx = requireRepoContext(context);
    supabaseRef = ctx.supabase;
    if (!ctx.supabase) {
      return jsonResponse({ error: 'Supabase Storage client is unavailable.' }, 500);
    }

    const body = (await parseJsonBody(context.request)) as {
      stagedObjectPath?: string;
      originalFilename?: string;
      claimedMime?: string | null;
      category?: string;
      kind?: string;
      displayName?: string | null;
      altText?: string;
      caption?: string | null;
      attributionUrl?: string | null;
      replaceAssetId?: string | null;
      editSpec?: Record<string, unknown> | null;
    };

    const stagedObjectPath = String(body?.stagedObjectPath ?? '').trim();
    if (
      !stagedObjectPath ||
      !stagedObjectPath.startsWith('staging/') ||
      stagedObjectPath.includes('..') ||
      stagedObjectPath.includes('\\')
    ) {
      return jsonResponse({ error: 'Invalid staged upload path.' }, 400);
    }
    stagedPathToCleanup = stagedObjectPath;

    const { data: blob, error: dlErr } = await ctx.supabase.storage
      .from(PRIVATE_BUCKET)
      .download(stagedObjectPath);

    if (dlErr || !blob) {
      return jsonResponse(
        { error: 'Uploaded file could not be retrieved from staging storage. Please retry.' },
        400
      );
    }

    const buffer = Buffer.from(await blob.arrayBuffer());
    if (buffer.length > PRIVATE_MAX_BYTES) {
      return jsonResponse(
        {
          error: `This file exceeds the supported ${Math.round(PRIVATE_MAX_BYTES / (1024 * 1024))} MB upload limit.`,
        },
        413
      );
    }

    const asset = await uploadPrivateMedia(ctx, {
      fileBuffer: buffer,
      originalFilename: String(body.originalFilename ?? 'asset.png'),
      claimedMime: body.claimedMime ?? null,
      category: String(body.category ?? 'projects'),
      kind: String(body.kind ?? 'project_image'),
      displayName: body.displayName ?? null,
      altText: String(body.altText ?? ''),
      caption: body.caption ?? null,
      attributionUrl: body.attributionUrl ?? null,
      replaceAssetId: body.replaceAssetId ?? null,
      initialAppearance: body.editSpec ?? null,
    });

    return jsonResponse({ asset }, body.replaceAssetId ? 200 : 201);
  } catch (err) {
    return handleApiError(err);
  } finally {
    // Always remove temporary staging object so failed or completed uploads never leave orphans
    if (stagedPathToCleanup && supabaseRef) {
      await supabaseRef.storage.from(PRIVATE_BUCKET).remove([stagedPathToCleanup]).catch(() => {});
    }
  }
};
