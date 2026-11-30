/**
 * Shared browser-side upload & HTTP error handling utilities for the private CMS.
 *
 * Uses a 3-step direct-to-Supabase signed upload flow so large raster images (up to 15 MB)
 * bypass Vercel's 4.5 MB Serverless Function request body limit cleanly, with real upload
 * progress, cancellation, retry, and safe non-JSON HTTP error parsing.
 */

export const MAX_CLIENT_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MiB (matches portfolio-private bucket)
export const MAX_CLIENT_UPLOAD_MB = 15;

export interface ParsedApiResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
}

export function formatHttpError(status: number, bodyText: string, jsonError?: string | null): string {
  if (jsonError && jsonError.trim()) return jsonError.trim();

  const lower = bodyText.toLowerCase();
  if (status === 413 || lower.includes('request entity too large') || lower.includes('payload too large')) {
    return `This file exceeds the supported upload size limit (${MAX_CLIENT_UPLOAD_MB} MB). Choose a smaller file or optimize it before uploading.`;
  }
  if (status === 401) {
    return 'Your admin session has expired. Please sign in again and retry.';
  }
  if (status === 403) {
    return 'You do not have permission to perform this upload action.';
  }
  if (status === 415) {
    return 'Unsupported media format. Use JPEG, PNG, WebP, AVIF, sanitized SVG (icons/logos), or PDF.';
  }
  if (status === 429) {
    return 'Too many upload requests. Please wait a moment and try again.';
  }
  if (status >= 500) {
    return 'Server or image processing failed while handling this file. Please retry in a moment.';
  }
  if (status === 400) {
    return 'The upload request was invalid. Verify the file format and required fields.';
  }
  return `Upload failed (HTTP ${status}). Please try again.`;
}

/**
 * Safely parse any Fetch API Response without throwing SyntaxError on HTML or plain-text bodies.
 */
export async function parseApiResponse<T = Record<string, unknown>>(
  res: Response
): Promise<ParsedApiResult<T>> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      error: 'Connection was interrupted while reading the server response. Please retry.',
    };
  }

  let parsed: T | null = null;
  if (contentType.includes('application/json') && rawText.trim()) {
    try {
      parsed = JSON.parse(rawText) as T;
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const jsonErr =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : null;
    return {
      ok: false,
      status: res.status,
      data: parsed,
      error: formatHttpError(res.status, rawText, jsonErr),
    };
  }

  if (!parsed && rawText.trim()) {
    // Some non-JSON 2xx responses (e.g. unexpected redirect to HTML login page)
    if (contentType.includes('text/html')) {
      return {
        ok: false,
        status: res.status,
        data: null,
        error: 'Received an unexpected HTML page instead of API data. Your session may have expired—please reload and sign in.',
      };
    }
  }

  return { ok: true, status: res.status, data: parsed, error: null };
}

export interface DirectUploadOptions {
  file: File;
  category: string;
  kind: string;
  displayName?: string | null;
  altText: string;
  caption?: string | null;
  attributionUrl?: string | null;
  replaceAssetId?: string | null;
  editSpec?: Record<string, unknown> | null;
  signal?: AbortSignal;
  onProgress?: (percent: number, label: string) => void;
}

function xhrUploadWithProgress(
  url: string,
  method: 'PUT' | 'POST',
  body: XMLHttpRequestBodyInit,
  headers: Record<string, string>,
  signal?: AbortSignal,
  onProgress?: (percent: number) => void
): Promise<{ status: number; responseText: string; contentType: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    for (const [k, v] of Object.entries(headers)) {
      xhr.setRequestHeader(k, v);
    }

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException('Upload cancelled.', 'AbortError'));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0 && onProgress) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve({
        status: xhr.status,
        responseText: xhr.responseText || '',
        contentType: xhr.getResponseHeader('content-type') || '',
      });
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error('Network error interrupted the upload. Check your connection and retry.'));
    };

    xhr.ontimeout = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error('Upload timed out. Check your connection and retry.'));
    };

    xhr.timeout = 120_000;
    xhr.send(body);
  });
}

/**
 * Upload a media file reliably to private CMS storage with real progress, cancellation,
 * and direct-to-Supabase Storage bypass of Vercel's 4.5 MB function payload limit.
 */
export async function uploadAdminMediaFile<TAsset = Record<string, unknown>>(
  opts: DirectUploadOptions
): Promise<TAsset> {
  const { file, signal, onProgress } = opts;
  if (!file || file.size === 0) {
    throw new Error('Selected file is empty. Please choose a valid image or PDF.');
  }
  if (file.size > MAX_CLIENT_UPLOAD_BYTES) {
    const fileMb = (file.size / (1024 * 1024)).toFixed(1);
    throw new Error(
      `This file (${fileMb} MB) exceeds the supported ${MAX_CLIENT_UPLOAD_MB} MB upload limit. Choose a smaller file or optimize it before uploading.`
    );
  }

  onProgress?.(5, 'Authorizing secure private upload...');

  // Step 1: Request narrowly scoped signed upload URL from server (tiny JSON payload)
  const initRes = await fetch('/api/admin/media-upload-init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      category: opts.category,
      kind: opts.kind,
    }),
    signal,
  });

  const initParsed = await parseApiResponse<{
    mode: 'signed_url' | 'direct_api';
    signedUrl?: string;
    stagedObjectPath?: string;
    maxBytes?: number;
  }>(initRes);

  if (!initParsed.ok || !initParsed.data) {
    throw new Error(initParsed.error || 'Could not initialize upload.');
  }

  // Fallback path for local CMS test mode (no live Supabase storage bucket)
  if (initParsed.data.mode === 'direct_api') {
    onProgress?.(20, 'Uploading file...');
    const fd = new FormData();
    fd.append('file', file);
    fd.append('category', opts.category);
    fd.append('kind', opts.kind);
    if (opts.displayName) fd.append('displayName', opts.displayName);
    fd.append('altText', opts.altText);
    if (opts.caption) fd.append('caption', opts.caption);
    if (opts.attributionUrl) fd.append('attributionUrl', opts.attributionUrl);
    if (opts.replaceAssetId) fd.append('replaceAssetId', opts.replaceAssetId);
    if (opts.editSpec) fd.append('editSpec', JSON.stringify(opts.editSpec));

    const direct = await xhrUploadWithProgress(
      '/api/admin/media',
      'POST',
      fd,
      {},
      signal,
      (pct) => onProgress?.(20 + Math.round(pct * 0.7), `Uploading ${pct}%...`)
    );

    let json: { asset?: TAsset; error?: string } | null = null;
    if (direct.contentType.toLowerCase().includes('application/json') && direct.responseText) {
      try {
        json = JSON.parse(direct.responseText) as { asset?: TAsset; error?: string };
      } catch {
        json = null;
      }
    }
    if (direct.status < 200 || direct.status >= 300 || !json?.asset) {
      throw new Error(formatHttpError(direct.status, direct.responseText, json?.error));
    }
    onProgress?.(100, 'Upload complete.');
    return json.asset;
  }

  // Step 2: Upload raw binary directly to private Supabase Storage signed URL
  const { signedUrl, stagedObjectPath } = initParsed.data;
  if (!signedUrl || !stagedObjectPath) {
    throw new Error('Server did not return a valid signed upload destination.');
  }

  onProgress?.(10, 'Uploading directly to private storage...');
  const storageRes = await xhrUploadWithProgress(
    signedUrl,
    'PUT',
    file,
    {
      'Content-Type': file.type || 'application/octet-stream',
      'x-upsert': 'true',
    },
    signal,
    (pct) => onProgress?.(10 + Math.round(pct * 0.7), `Uploading ${pct}%...`)
  );

  if (storageRes.status < 200 || storageRes.status >= 300) {
    let storageErr: string | null = null;
    try {
      const parsed = JSON.parse(storageRes.responseText) as { message?: string; error?: string };
      storageErr = parsed.message || parsed.error || null;
    } catch {
      storageErr = null;
    }
    throw new Error(formatHttpError(storageRes.status, storageRes.responseText, storageErr));
  }

  // Step 3: Finalize on backend (magic-byte validation, EXIF stripping, derivative generation, DB registration)
  onProgress?.(85, 'Validating file & generating optimized derivative...');
  const finalRes = await fetch('/api/admin/media-upload-finalize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      stagedObjectPath,
      originalFilename: file.name,
      claimedMime: file.type || null,
      category: opts.category,
      kind: opts.kind,
      displayName: opts.displayName ?? null,
      altText: opts.altText,
      caption: opts.caption ?? null,
      attributionUrl: opts.attributionUrl ?? null,
      replaceAssetId: opts.replaceAssetId ?? null,
      editSpec: opts.editSpec ?? null,
    }),
    signal,
  });

  const finalParsed = await parseApiResponse<{ asset?: TAsset; error?: string }>(finalRes);
  if (!finalParsed.ok || !finalParsed.data?.asset) {
    throw new Error(finalParsed.error || 'Failed to validate and register uploaded media.');
  }

  onProgress?.(100, 'Upload complete.');
  return finalParsed.data.asset;
}
