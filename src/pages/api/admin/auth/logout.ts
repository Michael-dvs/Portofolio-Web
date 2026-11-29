import type { APIRoute } from 'astro';
import { createRequestSupabaseClient, isAdminTestModeEnabled } from '@/lib/supabase/server';
import { TEST_ADMIN_COOKIE } from '@/lib/admin/testStore';
import { jsonResponse } from '@/lib/admin/http';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  if (isAdminTestModeEnabled()) {
    cookies.delete(TEST_ADMIN_COOKIE, { path: '/' });
    return jsonResponse({ ok: true, redirectTo: '/admin/login' }, 200);
  }

  try {
    const supabase = createRequestSupabaseClient(request, cookies);
    await supabase.auth.signOut();
  } catch {
    // Always clear session best-effort
  }

  return jsonResponse({ ok: true, redirectTo: '/admin/login' }, 200);
};
