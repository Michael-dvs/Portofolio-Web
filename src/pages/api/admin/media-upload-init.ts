import { randomUUID } from 'node:crypto';
import type { APIRoute } from 'astro';
import { handleApiError, jsonResponse, parseJsonBody, requireRepoContext } from '@/lib/admin/http';
import {
  PRIVATE_MAX_BYTES,
  SVG_MAX_BYTES,
  sanitizeBaseFilename,
} from '@/lib/admin/fileValidation';
import { ASSET_KINDS, MEDIA_CATEGORIES } from '@/lib/admin/validation';

export const prerender = false;

const PRIVATE_BUCKET = 'portfolio-private';

export const POST: APIRoute = async (context) => {
  try {
    const ctx = requireRepoContext(context);
    const body = (await parseJsonBody(context.request)) as {
      filename?: string;
      mimeType?: string;
      sizeBytes?: number;
      category?: string;
      kind?: string;
    };

    const filename = String(body?.filename ?? '').trim();
    const mimeType = String(body?.mimeType ?? '').trim().toLowerCase();
    const sizeBytes = Number(body?.sizeBytes ?? 0);
    const category = String(body?.category ?? 'projects').trim();
    const kind = String(body?.kind ?? 'project_image').trim();

    if (!filename) {
      return jsonResponse({ error: 'Filename is required to initialize upload.' }, 400);
    }
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
      return jsonResponse({ error: 'Selected file is empty.' }, 400);
    }
    if (!MEDIA_CATEGORIES.includes(category as (typeof MEDIA_CATEGORIES)[number])) {
      return jsonResponse({ error: 'Unsupported media category.' }, 400);
    }
    if (!ASSET_KINDS.includes(kind as (typeof ASSET_KINDS)[number])) {
      return jsonResponse({ error: 'Unsupported asset kind.' }, 400);
    }

    const isSvg = mimeType === 'image/svg+xml' || filename.toLowerCase().endsWith('.svg');
    const maxAllowed = isSvg ? SVG_MAX_BYTES : PRIVATE_MAX_BYTES;
    if (sizeBytes > maxAllowed) {
      const limitLabel = isSvg ? '512 KB' : `${Math.round(PRIVATE_MAX_BYTES / (1024 * 1024))} MB`;
      return jsonResponse(
        {
          error: `This file exceeds the supported ${limitLabel} upload limit. Choose a smaller file or optimize it before uploading.`,
        },
        413
      );
    }

    // Local test mode uses the direct multipart endpoint (no remote Supabase bucket)
    if (ctx.admin.isTestMode || !ctx.supabase) {
      return jsonResponse({
        mode: 'direct_api',
        maxBytes: maxAllowed,
      });
    }

    const safeBase = sanitizeBaseFilename(filename);
    const rawExt = filename.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
    const stagedObjectPath = `staging/${randomUUID()}-${safeBase}.${rawExt.slice(0, 8)}`;

    const { data, error } = await ctx.supabase.storage
      .from(PRIVATE_BUCKET)
      .createSignedUploadUrl(stagedObjectPath);

    if (error || !data?.signedUrl) {
      return jsonResponse(
        { error: error?.message || 'Unable to authorize direct upload to private storage.' },
        500
      );
    }

    return jsonResponse({
      mode: 'signed_url',
      signedUrl: data.signedUrl,
      token: data.token,
      stagedObjectPath,
      maxBytes: maxAllowed,
    });
  } catch (err) {
    return handleApiError(err);
  }
};
