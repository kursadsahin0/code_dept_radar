import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';

import { APP_ROUTE_PREFIXES, isAppRoute, safeNextPath } from '@/lib/app-routes';
import { config, proxy } from '@/proxy';

const request = (path: string, cookie?: string) =>
  new NextRequest(`http://localhost:3100${path}`, cookie ? { headers: { cookie } } : undefined);

describe('protected routes (proxy)', () => {
  it.each(APP_ROUTE_PREFIXES.flatMap((p) => [p, `${p}/nested`]))('redirects signed-out visitors from %s to sign-in', (path) => {
    const res = proxy(request(path));
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get('location')!);
    expect(location.pathname).toBe('/sign-in');
    expect(location.searchParams.get('next')).toBe(path);
  });

  it('keeps the query string in the return path', () => {
    const res = proxy(request('/projects?q=api'));
    expect(new URL(res.headers.get('location')!).searchParams.get('next')).toBe('/projects?q=api');
  });

  it('lets requests with a session cookie through (the server still validates it)', () => {
    const res = proxy(request('/dashboard', 'cdr.session_token=abc.def'));
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('x-middleware-next')).toBe('1');
  });

  it('does not touch public pages', () => {
    for (const path of ['/', '/pricing', '/sign-in', '/sign-up', '/dashboards']) {
      expect(proxy(request(path)).headers.get('location')).toBeNull();
    }
  });

  it('covers every app route in the matcher', () => {
    expect(config.matcher).toEqual(APP_ROUTE_PREFIXES.map((p) => `${p}/:path*`));
    expect(isAppRoute('/settings/organization')).toBe(true);
    expect(isAppRoute('/settingsx')).toBe(false);
  });
});

describe('post-login redirect target', () => {
  it('only allows same-site relative paths', () => {
    expect(safeNextPath('/projects?q=1')).toBe('/projects?q=1');
    for (const bad of [null, undefined, '', 'https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)']) {
      expect(safeNextPath(bad)).toBe('/dashboard');
    }
  });
});
