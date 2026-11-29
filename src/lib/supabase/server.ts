import { createServerClient, parseCookieHeader } from '@supabase/ssr';
import type { AstroCookies } from 'astro';
import type { SupabaseClient } from '@supabase/supabase-js';
import { EXPECTED_SUPABASE_PROJECT_REF } from './client';
import type { Database } from './database.types';

function readServerEnv(key: string): string | undefined {
  const fromProcess = process.env[key]?.trim();
  if (fromProcess) return fromProcess;
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const fromMeta = metaEnv?.[key]?.trim();
  return fromMeta || undefined;
}

export function getSupabaseServerConfig(): { url: string; publishableKey: string } {
  const url = readServerEnv('SUPABASE_URL');
  const publishableKey = readServerEnv('SUPABASE_PUBLISHABLE_KEY');

  if (!url || !publishableKey) {
    throw new Error(
      'Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY for server-side administration.'
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error('SUPABASE_URL is not a valid URL.');
  }

  if (parsedUrl.protocol !== 'https:') {
    throw new Error('SUPABASE_URL must use https://.');
  }

  const expectedHost = `${EXPECTED_SUPABASE_PROJECT_REF}.supabase.co`;
  const allowCustomDomain = readServerEnv('SUPABASE_ALLOW_CUSTOM_DOMAIN') === 'true';
  if (!allowCustomDomain && parsedUrl.hostname !== expectedHost) {
    throw new Error(
      `SUPABASE_URL host (${parsedUrl.hostname}) does not match expected project ref (${EXPECTED_SUPABASE_PROJECT_REF}).`
    );
  }

  return { url, publishableKey };
}

export function isAdminTestModeEnabled(): boolean {
  // Strictly disabled in production builds/runtime
  if (process.env.NODE_ENV === 'production' && process.env.ADMIN_TEST_MODE_ALLOW_PREVIEW !== 'true') {
    return false;
  }
  return readServerEnv('ADMIN_TEST_MODE') === 'true';
}

export function getAuthorizedOwnerEmail(): string {
  return (readServerEnv('ADMIN_OWNER_EMAIL') || '23.michaelaristio@gmail.com').toLowerCase();
}

export function createRequestSupabaseClient(
  request: Request,
  cookies: AstroCookies
): SupabaseClient<Database> {
  const { url, publishableKey } = getSupabaseServerConfig();
  const isHttps =
    request.url.startsWith('https://') ||
    request.headers.get('x-forwarded-proto') === 'https';

  return createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return parseCookieHeader(request.headers.get('Cookie') ?? '').map((item) => ({
          name: item.name,
          value: item.value ?? '',
        }));
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          cookies.set(name, value, {
            ...options,
            path: '/',
            httpOnly: true,
            sameSite: 'lax',
            secure: isHttps,
          });
        }
      },
    },
  });
}

export function buildStoragePublicUrl(bucket: string, objectPath: string): string | null {
  const base = readServerEnv('SUPABASE_URL')?.replace(/\/+$/, '');
  if (!base) return null;
  const encodedPath = objectPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${base}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodedPath}`;
}
