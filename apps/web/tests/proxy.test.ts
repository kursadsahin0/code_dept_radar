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

  it('keeps app routes on the sign-in gate and out of the public set', () => {
    expect(isAppRoute('/settings/organization')).toBe(true);
    expect(isAppRoute('/settingsx')).toBe(false);
    expect(APP_ROUTE_PREFIXES.length).toBeGreaterThan(0);
  });

  it('runs the matcher on pages but not on static assets or prefetches', () => {
    const source = (config.matcher[0] as { source: string }).source;
    const re = new RegExp(`^${source}$`);
    expect(re.test('/dashboard')).toBe(true);
    expect(re.test('/')).toBe(true);
    expect(re.test('/_next/static/chunks/app.js')).toBe(false);
    expect(re.test('/_next/image')).toBe(false);
  });

  it('sets a fresh nonce CSP on every response, including public pages', () => {
    const first = proxy(request('/'));
    const second = proxy(request('/'));
    const csp1 = first.headers.get('content-security-policy')!;
    const csp2 = second.headers.get('content-security-policy')!;
    const nonce1 = /'nonce-([^']+)'/.exec(csp1)![1]!;
    expect(nonce1.length).toBeGreaterThanOrEqual(20);
    expect(csp1).toContain("script-src 'self' 'nonce-");
    expect(csp1).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp2).not.toBe(csp1);
  });

  it('sets the CSP on the sign-in redirect too', () => {
    const res = proxy(request('/dashboard'));
    expect(res.headers.get('content-security-policy')).toContain("'nonce-");
  });

  it.each(['/__/auth/handler', '/__/auth/iframe'])('exempts the Firebase auth helper %s from the nonce CSP', (path) => {
    const res = proxy(request(path));
    expect(res.headers.get('content-security-policy')).toBeNull();
    expect(res.headers.get('location')).toBeNull();
  });

  it('keeps the nonce CSP on the normal sign-in page', () => {
    const csp = proxy(request('/sign-in')).headers.get('content-security-policy')!;
    expect(csp).toContain("script-src 'self' 'nonce-");
    expect(csp).toContain("'strict-dynamic'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });

  it.each(['/__/authx', '/__/auth', '/__/authentication/handler', '/api/__/auth/handler', '/__/firebase/init.json'])(
    'does not exempt look-alike path %s',
    (path) => {
      const res = proxy(request(path));
      expect(res.headers.get('content-security-policy')).toContain("'nonce-");
    },
  );

  it('allows the same-origin Firebase sign-in iframe and keeps the Firebase and Google frame sources', () => {
    const csp = proxy(request('/')).headers.get('content-security-policy')!;
    const frameSrc = /frame-src ([^;]*)/.exec(csp)![1]!;
    expect(frameSrc).toContain("'self'");
    expect(frameSrc).toContain('https://*.firebaseapp.com');
    expect(frameSrc).toContain('https://*.google.com');
    expect(csp).toContain("frame-ancestors 'none'");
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
