import type { APIRoute } from 'astro';
import {
  createRequestSupabaseClient,
  getAuthorizedOwnerEmail,
  isAdminTestModeEnabled,
} from '@/lib/supabase/server';
import { OtpVerifySchema, sanitizeAdminNextPath } from '@/lib/admin/validation';
import {
  TEST_ADMIN_COOKIE,
  TEST_EXPIRED_OTP,
  TEST_VALID_OTP,
} from '@/lib/admin/testStore';
import { jsonResponse, parseJsonBody } from '@/lib/admin/http';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    const body = await parseJsonBody(request);
    const parsed = OtpVerifySchema.safeParse(body);
    if (!parsed.success) {
      return jsonResponse(
        { error: parsed.error.issues[0]?.message || 'Enter a valid email and 6-digit verification code.' },
        400
      );
    }

    const email = parsed.data.email.toLowerCase();
    const token = parsed.data.token.trim();
    const redirectTo = sanitizeAdminNextPath(parsed.data.next);

    if (isAdminTestModeEnabled()) {
      if (token === TEST_EXPIRED_OTP) {
        return jsonResponse(
          { error: 'This verification code has expired. Request a new code and try again.', code: 'OTP_EXPIRED' },
          401
        );
      }
      if (token !== TEST_VALID_OTP) {
        return jsonResponse(
          { error: 'Invalid verification code. Check your email and try again.', code: 'OTP_INVALID' },
          401
        );
      }

      const ownerEmail = getAuthorizedOwnerEmail();
      if (email !== ownerEmail) {
        cookies.set(TEST_ADMIN_COOKIE, 'non-admin', {
          path: '/',
          httpOnly: true,
          sameSite: 'lax',
          secure: false,
        });
        return jsonResponse(
          { error: 'This account is not authorized to administer this portfolio.', code: 'FORBIDDEN' },
          403
        );
      }

      cookies.set(TEST_ADMIN_COOKIE, 'owner', {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
      });
      return jsonResponse({ ok: true, redirectTo }, 200);
    }

    const supabase = createRequestSupabaseClient(request, cookies);
    const { data, error } = await supabase.auth.verifyOtp({
      email,
      token,
      type: 'email',
    });

    if (error || !data.user) {
      const msg = (error?.message ?? '').toLowerCase();
      if (msg.includes('expired')) {
        return jsonResponse(
          { error: 'This verification code has expired. Request a new code and try again.', code: 'OTP_EXPIRED' },
          401
        );
      }
      return jsonResponse(
        { error: 'Invalid or expired verification code. Check your email and try again.', code: 'OTP_INVALID' },
        401
      );
    }

    // Verify explicit UUID authorization in portfolio_admins (authentication alone is NOT authorization!)
    const { data: adminRow, error: adminErr } = await supabase
      .from('portfolio_admins')
      .select('user_id, email, role, is_active, revoked_at')
      .eq('user_id', data.user.id)
      .eq('is_active', true)
      .is('revoked_at', null)
      .maybeSingle();

    if (adminErr || !adminRow) {
      await supabase.auth.signOut();
      return jsonResponse(
        { error: 'This account is not authorized to administer this portfolio.', code: 'FORBIDDEN' },
        403
      );
    }

    return jsonResponse({ ok: true, redirectTo }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to verify code.';
    return jsonResponse({ error: message }, 500);
  }
};
