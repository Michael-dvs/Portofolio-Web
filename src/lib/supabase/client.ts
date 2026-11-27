import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

export const EXPECTED_SUPABASE_PROJECT_REF = 'fjzwxziydzloptrdhfwa';

function readEnv(key: string): string | undefined {
  const fromProcess = process.env[key]?.trim();
  if (fromProcess) return fromProcess;
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const fromMeta = metaEnv?.[key]?.trim();
  return fromMeta || undefined;
}

export function createBuildSupabaseClient(): SupabaseClient<Database> {
  const url = readEnv('SUPABASE_URL');
  const publishableKey = readEnv('SUPABASE_PUBLISHABLE_KEY');

  if (!url || !publishableKey) {
    throw new Error(
      'Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY for build-time content loading. ' +
        'Production builds require live Supabase credentials and will not silently fall back to fixtures.'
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
  const allowCustomDomain = readEnv('SUPABASE_ALLOW_CUSTOM_DOMAIN') === 'true';
  if (!allowCustomDomain && parsedUrl.hostname !== expectedHost) {
    throw new Error(
      `SUPABASE_URL host (${parsedUrl.hostname}) does not match expected project ref (${EXPECTED_SUPABASE_PROJECT_REF}).`
    );
  }

  return createClient<Database>(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
