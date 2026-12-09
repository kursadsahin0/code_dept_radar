/** Authenticated application routes (shared by the proxy, sidebar and breadcrumbs). */
export const APP_ROUTE_PREFIXES = [
  '/dashboard',
  '/projects',
  '/analyses',
  '/issues',
  '/technical-debt',
  '/dependencies',
  '/history',
  '/reports',
  '/settings',
] as const;

/** Sign-in page, which signed-in users don't need. */
export const AUTH_ROUTES = ['/sign-in'] as const;

export function isAppRoute(pathname: string): boolean {
  return APP_ROUTE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Only allow same-site relative redirects after sign-in (prevents open redirects). */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/dashboard';
  return next;
}
