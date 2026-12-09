import 'server-only';

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { serverEnv } from '../env';

/**
 * CSRF protection for the GitHub connect flow. Starting the flow creates a random `state` that
 * goes to GitHub and comes back in the callback URL, plus a signed, httpOnly cookie that binds
 * that state to the user and organization who started it. The callback must present both.
 */
export const GITHUB_STATE_COOKIE = 'cdr.gh_state';
export const GITHUB_STATE_TTL_SECONDS = 10 * 60;

type Payload = { h: string; u: string; o: string; e: number };

/** Signs with a key derived from ENCRYPTION_KEY (required whenever the GitHub App is configured). */
function sign(body: string): string {
  const key = serverEnv().ENCRYPTION_KEY;
  if (!key) throw new Error('ENCRYPTION_KEY is required for the GitHub connect flow.');
  return createHmac('sha256', `github-connect-state:${key}`).update(body).digest('base64url');
}
const hash = (state: string) => createHash('sha256').update(state).digest('base64url');

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createConnectState(userId: string, organizationId: string, now = Date.now()): { state: string; cookie: string } {
  const state = randomBytes(32).toString('base64url');
  const payload: Payload = { h: hash(state), u: userId, o: organizationId, e: Math.floor(now / 1000) + GITHUB_STATE_TTL_SECONDS };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return { state, cookie: `${body}.${sign(body)}` };
}

export type StateCheck = { ok: true; userId: string; organizationId: string } | { ok: false; reason: 'missing' | 'invalid' | 'expired' | 'mismatch' };

export function verifyConnectState(state: string | null | undefined, cookie: string | null | undefined, now = Date.now()): StateCheck {
  if (!state || !cookie) return { ok: false, reason: 'missing' };
  const [body, signature] = cookie.split('.');
  if (!body || !signature || !safeEqual(signature, sign(body))) return { ok: false, reason: 'invalid' };
  let payload: Payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Payload;
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (typeof payload.h !== 'string' || typeof payload.u !== 'string' || typeof payload.o !== 'string' || typeof payload.e !== 'number') return { ok: false, reason: 'invalid' };
  if (payload.e * 1000 < now) return { ok: false, reason: 'expired' };
  if (!safeEqual(payload.h, hash(state))) return { ok: false, reason: 'mismatch' };
  return { ok: true, userId: payload.u, organizationId: payload.o };
}
