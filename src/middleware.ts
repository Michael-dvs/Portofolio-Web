import { defineMiddleware } from 'astro:middleware';
import {
  createRequestSupabaseClient,
  getAuthorizedOwnerEmail,
  isAdminTestModeEnabled,
} from '@/lib/supabase/server';
import { sanitizeAdminNextPath } from '@/lib/admin/validation';
import { TEST_ADMIN_COOKIE, TEST_ADMIN_USER_ID } from '@/lib/admin/testStore';

const ADMIN_PUBLIC_PATHS = new Set([
  '/admin/login',
  '/api/admin/auth/request-otp',
  '/api/admin/auth/verify-otp',
  '/api/admin/auth/logout',
]);

function applyPrivateSecurityHeaders(response: Response): Response {
  response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  response.headers.set('Pragma', 'no-cache');
  response.headers.set('Expires', '0');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'same-origin');
  return response;
}

function getAllowedRequestOrigins(request: Request): Set<string> {
  const allowed = new Set<string>();
  const parsedUrl = new URL(request.url);
  allowed.add(parsedUrl.origin);

  const rawHost = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    ''
  )
    .split(',')[0]!
    .trim();

  if (rawHost && /^[a-z0-9.\-:\[\]]+$/i.test(rawHost)) {
    const rawProto = (
      request.headers.get('x-forwarded-proto') ||
      parsedUrl.protocol.replace(':', '')
    )
      .split(',')[0]!
      .trim()
      .toLowerCase();
    const proto = rawProto === 'https' ? 'https' : 'http';
    allowed.add(`${proto}://${rawHost}`);
  }
  return allowed;
}

function isSameOriginMutation(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;

  const allowedOrigins = getAllowedRequestOrigins(request);
  const origin = request.headers.get('origin');
  if (origin) {
    return allowedOrigins.has(origin);
  }
  const referer = request.headers.get('referer');
  if (referer) {
    try {
      return allowedOrigins.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }
  // Allow non-browser same-origin test clients only when Sec-Fetch-Site is absent and not cross-site
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return false;
  }
  return true;
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname, search } = context.url;
  const isAdminPage = pathname === '/admin' || pathname.startsWith('/admin/');
  const isAdminApi = pathname.startsWith('/api/admin/');

  // Zero overhead and zero cookie/DB touches on public portfolio routes
  if (!isAdminPage && !isAdminApi) {
    return next();
  }

  context.locals.admin = null;
  context.locals.supabase = null;
  context.locals.authError = null;

  // CSRF / Origin enforcement on all state-changing admin routes & endpoints
  if ((isAdminApi || isAdminPage) && !isSameOriginMutation(context.request)) {
    return applyPrivateSecurityHeaders(
      new Response(JSON.stringify({ error: 'Cross-origin administrative requests are forbidden.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
    );
  }

  const testMode = isAdminTestModeEnabled();
  const isPublicAdminRoute = ADMIN_PUBLIC_PATHS.has(pathname);

  if (testMode) {
    const testCookie = context.cookies.get(TEST_ADMIN_COOKIE)?.value;
    if (testCookie === 'owner') {
      context.locals.admin = {
        userId: TEST_ADMIN_USER_ID,
        email: getAuthorizedOwnerEmail(),
        role: 'owner',
        isTestMode: true,
      };
    } else if (testCookie === 'non-admin') {
      context.locals.authError = 'This account is not authorized to administer this portfolio.';
    }
  } else {
    try {
      const supabase = createRequestSupabaseClient(context.request, context.cookies);
      context.locals.supabase = supabase;

      // Always verify session with Supabase Auth server via getUser() (never trust getSession() alone)
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (!userError && user) {
        // Explicit UUID-based administrator membership verification via RLS-protected portfolio_admins
        const { data: adminRow, error: adminError } = await supabase
          .from('portfolio_admins')
          .select('user_id, email, role, is_active, revoked_at')
          .eq('user_id', user.id)
          .eq('is_active', true)
          .is('revoked_at', null)
          .maybeSingle();

        if (!adminError && adminRow) {
          context.locals.admin = {
            userId: adminRow.user_id,
            email: adminRow.email,
            role: 'owner',
            isTestMode: false,
          };
        } else {
          context.locals.authError = 'This account is not authorized to administer this portfolio.';
        }
      }
    } catch (err) {
      context.locals.authError =
        err instanceof Error ? err.message : 'Unable to verify administrative session.';
    }
  }

  // Already signed-in active admin visiting /admin/login -> redirect to safe destination
  if (pathname === '/admin/login' && context.locals.admin) {
    const safeNext = sanitizeAdminNextPath(context.url.searchParams.get('next'));
    return applyPrivateSecurityHeaders(context.redirect(safeNext, 302));
  }

  // Protect all non-public admin routes and API endpoints
  if (!isPublicAdminRoute && !context.locals.admin) {
    if (isAdminApi) {
      const status = context.locals.authError ? 403 : 401;
      return applyPrivateSecurityHeaders(
        new Response(
          JSON.stringify({
            error:
              context.locals.authError ||
              'Authentication required. Please sign in to access the administration API.',
          }),
          {
            status,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      );
    }

    const safeNext = sanitizeAdminNextPath(`${pathname}${search}`);
    const loginUrl =
      safeNext && safeNext !== '/admin'
        ? `/admin/login?next=${encodeURIComponent(safeNext)}`
        : '/admin/login';
    return applyPrivateSecurityHeaders(context.redirect(loginUrl, 302));
  }

  const response = await next();
  return applyPrivateSecurityHeaders(response);
});
