import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { admin as db } from './admin-db';
import { verifyFirebaseIdToken } from '@/server/auth/firebase-admin';
import { POST } from '@/app/api/auth/firebase/session/route';

const cookieSet = vi.hoisted(() => vi.fn());

// Route handlers read and write cookies through next/headers; tests provide a request-scoped stub.
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ set: cookieSet, get: () => undefined, getAll: () => [], delete: vi.fn() }),
}));
vi.mock('@/server/auth/firebase-admin', () => ({ verifyFirebaseIdToken: vi.fn() }));
const verify = vi.mocked(verifyFirebaseIdToken);

const ORIGIN = 'http://localhost:3100';
let clientCounter = 0;

function request(body: unknown, options: { origin?: string | null; ip?: string } = {}) {
  const headers = new Headers({ 'content-type': 'application/json', 'x-forwarded-for': options.ip ?? `198.51.100.${++clientCounter}` });
  if (options.origin !== null) headers.set('origin', options.origin ?? ORIGIN);
  return new NextRequest(`${ORIGIN}/api/auth/firebase/session`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
}

const googleToken = (overrides: Record<string, unknown> = {}) =>
  ({
    uid: 'firebase-uid-route',
    email: 'route@example.com',
    email_verified: true,
    name: 'Route Test',
    firebase: { sign_in_provider: 'google.com' },
    ...overrides,
  }) as never;

beforeEach(() => {
  verify.mockReset();
  cookieSet.mockReset();
});

describe('POST /api/auth/firebase/session', () => {
  it('starts a session for a verified Google token and sets the HttpOnly session cookie', async () => {
    verify.mockResolvedValue(googleToken());
    const response = await POST(request({ idToken: 'valid-token' }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(await db.user.count({ where: { email: 'route@example.com' } })).toBe(1);
    expect(await db.session.count()).toBe(1);

    expect(cookieSet).toHaveBeenCalledTimes(1);
    const [name, value, options] = cookieSet.mock.calls[0] as [string, string, Record<string, unknown>];
    expect(name).toBe('cdr.session_token');
    expect(value.length).toBeGreaterThan(30);
    expect(options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
  });

  it('refuses requests from another origin (CSRF) before verifying anything', async () => {
    const response = await POST(request({ idToken: 'valid-token' }, { origin: 'https://evil.example' }));
    expect(response.status).toBe(403);
    expect(verify).not.toHaveBeenCalled();
    expect(cookieSet).not.toHaveBeenCalled();
  });

  it('refuses requests without an Origin header', async () => {
    const response = await POST(request({ idToken: 'valid-token' }, { origin: null }));
    expect(response.status).toBe(403);
  });

  it('rejects a malformed body with 400', async () => {
    expect((await POST(request('not json'))).status).toBe(400);
    expect((await POST(request({}))).status).toBe(400);
    expect((await POST(request({ idToken: '' }))).status).toBe(400);
    expect(verify).not.toHaveBeenCalled();
  });

  it('answers 401 for an invalid or expired token and sets no cookie', async () => {
    verify.mockRejectedValue(Object.assign(new Error('expired'), { code: 'auth/id-token-expired' }));
    const response = await POST(request({ idToken: 'expired-token' }));
    expect(response.status).toBe(401);
    expect(cookieSet).not.toHaveBeenCalled();
    expect(await db.user.count()).toBe(0);
  });

  it('answers 403 for an unverified Google email', async () => {
    verify.mockResolvedValue(googleToken({ email_verified: false }));
    expect((await POST(request({ idToken: 'token' }))).status).toBe(403);
  });

  it('throttles repeated attempts from one client with 429', async () => {
    verify.mockRejectedValue(Object.assign(new Error('bad'), { code: 'auth/argument-error' }));
    const ip = '203.0.113.77';
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await POST(request({ idToken: 'bad' }, { ip }))).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});
