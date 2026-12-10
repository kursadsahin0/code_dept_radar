import { NextResponse, type NextRequest } from 'next/server';

import { isAppRoute } from '@/lib/app-routes';
import { buildContentSecurityPolicy, createNonce } from '@/lib/content-security-policy';
import { SESSION_COOKIE } from '@/lib/session-cookie';

/**
 * Runs on every page request. Two jobs:
 *  1. A per-request CSP nonce. Next.js applies it to its own scripts, so the policy needs no
 *     'unsafe-inline' for scripts. Pages that use the nonce are rendered dynamically.
 *  2. An optimistic auth gate for app routes: it only checks that a session cookie is present, to
 *     redirect signed-out visitors early. It is NOT the security boundary: every app layout, page
 *     and server action validates the session against the database.
 */
export function proxy(request: NextRequest) {
  // Firebase's sign-in popup handler (/__/auth/*) is Firebase's own page: its helper scripts have no nonce, so a
  // nonce-based policy would block them and leave the popup blank. It is served without the app's CSP.
  if (request.nextUrl.pathname.startsWith('/__/auth/')) return NextResponse.next();

  const nonce = createNonce();
  const csp = buildContentSecurityPolicy(nonce, { production: process.env.NODE_ENV === 'production' });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const { pathname, search } = request.nextUrl;
  if (isAppRoute(pathname) && !request.cookies.get(SESSION_COOKIE)?.value) {
    const url = new URL('/sign-in', request.url);
    url.searchParams.set('next', `${pathname}${search}`);
    const redirect = NextResponse.redirect(url);
    redirect.headers.set('Content-Security-Policy', csp);
    return redirect;
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon|icon|apple-icon|manifest|robots|sitemap).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
