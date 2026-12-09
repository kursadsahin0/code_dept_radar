import 'server-only';

import { isRedirectError } from 'next/dist/client/components/redirect-error';
import { z } from 'zod';

import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { getI18n } from '@/lib/i18n/server';
import type { T } from '@/lib/i18n/translate';
import { AppError } from './errors';

const GENERIC_ERROR = 'Something went wrong on our side. Please try again.';

export function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    out[key] ??= issue.message;
  }
  return out;
}

/** Parses input with Zod, returning field errors instead of throwing. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): { ok: true; data: z.output<S> } | { ok: false; result: ActionFailure } {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  return { ok: false, result: { ok: false, error: 'Please check the highlighted fields.', fieldErrors: fieldErrorsFrom(parsed.error) } };
}

/**
 * Error boundary for server actions: known AppErrors become their safe message, anything else is
 * logged on the server and replaced with a generic message. Redirects pass through.
 */
export async function runAction<R>(fn: () => Promise<ActionResult<R>>): Promise<ActionResult<R>> {
  const { t } = await getI18n();
  try {
    return localize(await fn(), t);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) {
      const message = t(error.message, error.params);
      return error.field ? { ok: false, error: t('Please check the highlighted fields.'), fieldErrors: { [error.field]: message } } : { ok: false, error: message };
    }
    if (error instanceof z.ZodError) return { ok: false, error: t('The request was not valid.') };
    console.error('[action] unexpected error', error instanceof Error ? `${error.name}: ${error.message}` : error);
    return { ok: false, error: t(GENERIC_ERROR) };
  }
}

/** Translates the user-facing texts of an action result into the visitor's language (source text is the key). */
function localize<R>(result: ActionResult<R>, t: T): ActionResult<R> {
  if (result.ok) return result.message ? { ...result, message: t(result.message) } : result;
  return {
    ok: false,
    error: t(result.error),
    ...(result.fieldErrors ? { fieldErrors: Object.fromEntries(Object.entries(result.fieldErrors).map(([key, message]) => [key, t(message)])) } : {}),
  };
}

/** Better Auth API errors carry a user-safe message (e.g. "Invalid password"). */
export function authErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'body' in error) {
    const body = (error as { body?: { message?: unknown } }).body;
    if (typeof body?.message === 'string') return body.message;
  }
  return fallback;
}
