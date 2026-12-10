import 'server-only';

import { NextResponse } from 'next/server';
import { z } from 'zod';

import { fieldErrorsFrom } from './action';
import { getAppContext, getSession } from './auth/session';
import type { TenantContext } from './authz/context';
import { serverEnv } from './env';
import { AppError } from './errors';

/* Shared boundary of JSON route handlers: authentication, request origin, input and error mapping. */

const STATUS: Record<AppError['code'], number> = { UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, INVALID: 400, UNAVAILABLE: 503, RATE_LIMITED: 429 };
const MAX_BODY_BYTES = 16 * 1024;

export const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });

/**
 * True when a state-changing request was sent by this application's own pages: its `Origin` must
 * be the origin the application is served from. Browsers attach `Origin` to every cross-site
 * POST/PATCH, so a request without it or with another origin is refused (CSRF protection on top
 * of the session cookie's SameSite policy).
 */
export function isSameOrigin(origin: string | null, allowed: readonly string[]): boolean {
  if (!origin) return false;
  try {
    const value = new URL(origin).origin;
    return allowed.some((candidate) => {
      try {
        return new URL(candidate).origin === value;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

/** Reads a small JSON object body. Null when the body is missing, too large or not JSON. */
async function readJson(request: Request): Promise<unknown> {
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return null;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return null;
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

type Handler = (tenant: TenantContext, body: unknown) => Promise<unknown>;

/**
 * Runs a route handler for the signed-in user. The organization and role always come from the
 * session on the server. Resources of other organizations answer 404, like missing ones.
 */
export async function apiRoute(request: Request, handler: Handler, options: { mutation?: boolean } = {}): Promise<NextResponse> {
  if (!(await getSession())) return json({ error: 'UNAUTHENTICATED' }, 401);
  let body: unknown = undefined;
  if (options.mutation) {
    if (!isSameOrigin(request.headers.get('origin'), [serverEnv().APP_URL, new URL(request.url).origin])) return json({ error: 'FORBIDDEN' }, 403);
    body = await readJson(request);
    if (body === null) return json({ error: 'INVALID', message: 'The request was not valid.' }, 400);
  }
  try {
    const { tenant } = await getAppContext();
    return json(await handler(tenant, body), 200);
  } catch (error) {
    if (error instanceof AppError) return json({ error: error.code, message: error.message, ...(error.params ? { params: error.params } : {}), ...(error.field ? { field: error.field } : {}) }, STATUS[error.code]);
    if (error instanceof z.ZodError) return json({ error: 'INVALID', message: 'The request was not valid.', fieldErrors: fieldErrorsFrom(error) }, 400);
    throw error;
  }
}

/** Route parameters are identifiers: bounded before they reach a query. */
export const routeId = (value: string) => value.slice(0, 64);

/** Query parameters as an object; a repeated parameter becomes an array. */
export function queryOf(request: Request): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [key, value] of new URL(request.url).searchParams) {
    const current = out[key];
    out[key] = current === undefined ? value : Array.isArray(current) ? [...current, value] : [current, value];
  }
  return out;
}
