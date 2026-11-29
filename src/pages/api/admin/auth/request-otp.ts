import type { APIRoute } from 'astro';
import {
  createRequestSupabaseClient,
  getAuthorizedOwnerEmail,
  isAdminTestModeEnabled,
} from '@/lib/supabase/server';
import { OtpRequestSchema } from '@/lib/admin/validation';
import { getTestStore } from '@/lib/admin/testStore';
import { jsonResponse, parseJsonBody } from '@/lib/admin/http';

export const prerender = false;

const RESEND_COOLDOWN_MS = 60_000;
const serverCooldownMap = new Map<string, number>();

export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    const body = await parseJsonBody(request);
    const parsed = OtpRequestSchema.safeParse(body);
    if (!parsed.success) {
      return jsonResponse(
        { error: parsed.error.issues[0]?.message || 'Enter a valid email address.' },
        400
      );
    }

    const email = parsed.data.email.toLowerCase();
    const now = Date.now();
    const cooldownStore = isAdminTestModeEnabled()
      ? getTestStore().otpCooldownByEmail
      : serverCooldownMap;

    const lastSent = cooldownStore.get(email) ?? 0;
    const remainingMs = RESEND_COOLDOWN_MS - (now - lastSent);
    if (remainingMs > 0) {
      const retryAfterSeconds = Math.ceil(remainingMs / 1000);
      return jsonResponse(
        {
          error: `Please wait ${retryAfterSeconds} seconds before requesting another verification code.`,
          code: 'RESEND_COOLDOWN',
          retryAfterSeconds,
        },
        429
      );
    }

    // Generic message to avoid leaking whether an email exists in Supabase Auth
    const genericOk = {
      ok: true,
      cooldownSeconds: 60,
      message:
        'If this email is authorized for portfolio administration, a 6-digit verification code has been sent.',
    };

    if (isAdminTestModeEnabled()) {
      cooldownStore.set(email, now);
      return jsonResponse(genericOk, 200);
    }

    // Only call Supabase OTP for the configured owner email to conserve built-in SMTP quota (2 emails/hr)
    // while still returning a generic non-enumerating 200 response for other addresses.
    const ownerEmail = getAuthorizedOwnerEmail();
    if (email !== ownerEmail) {
      cooldownStore.set(email, now);
      return jsonResponse(genericOk, 200);
    }

    const supabase = createRequestSupabaseClient(request, cookies);
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false,
      },
    });

    if (error) {
      const msg = error.message.toLowerCase();
      console.warn(
        `[cms-auth] Supabase OTP request rejected (status=${error.status ?? 'unknown'}, code=${error.code ?? 'none'}): ${error.message}`
      );
      if (error.status === 429 || msg.includes('rate limit') || msg.includes('security purposes')) {
        return jsonResponse(
          {
            error:
              'Email delivery rate limit reached (Supabase built-in SMTP allows 2 emails/hour). Wait before trying again or configure custom SMTP.',
            code: 'RATE_LIMITED',
          },
          429
        );
      }
      // Return generic non-enumerating response for user-not-found / signup-disabled errors
      if (msg.includes('signups not allowed') || msg.includes('not found')) {
        return jsonResponse(genericOk, 200);
      }
      return jsonResponse(
        { error: 'Unable to send verification code right now. Verify Supabase Auth email settings.' },
        502
      );
    }

    cooldownStore.set(email, now);
    return jsonResponse(genericOk, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to process login request.';
    return jsonResponse({ error: message }, 500);
  }
};
