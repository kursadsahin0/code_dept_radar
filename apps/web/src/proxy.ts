import { NextResponse, type NextRequest } from 'next/server';

import { isAppRoute } from '@/lib/app-routes';
import { SESSION_COOKIE } from '@/lib/session-cookie';

/**
 * Optimistic auth gate (Next.js proxy, formerly middleware). It only checks that a session cookie
 * is present, to redirect signed-out visitors early. It is NOT the security boundary: every app
 * layout, page and server action validates the session against the database.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (!isAppRoute(pathname)) return NextResponse.next();

  if (!request.cookies.get(SESSION_COOKIE)?.value) {
    const url = new URL('/sign-in', request.url);
    url.searchParams.set('next', `${pathname}${search}`);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/projects/:path*',
    '/analyses/:path*',
    '/issues/:path*',
    '/technical-debt/:path*',
    '/dependencies/:path*',
    '/history/:path*',
    '/reports/:path*',
    '/settings/:path*',
  ],
};
