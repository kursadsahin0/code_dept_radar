'use server';

import { createHash } from 'node:crypto';

import { headers } from 'next/headers';

import { contactSchema, fieldErrors, type ContactState } from '@/lib/contact-schema';
import { serverEnv } from '@/server/env';
import { consumeRateLimit } from '@/server/rate-limit';

/** Client key for limits: the first X-Forwarded-For address only behind a trusted proxy, else a hash of the user agent. */
async function clientKey(): Promise<string> {
  const h = await headers();
  const forwarded = serverEnv().TRUST_PROXY_HEADERS ? h.get('x-forwarded-for')?.split(',')[0]?.trim() || null : null;
  return forwarded ?? createHash('sha256').update(h.get('user-agent') ?? 'unknown').digest('base64url');
}

/**
 * Delivery endpoint: an HTTPS URL that accepts a JSON POST (e.g. a form service or chat webhook).
 * When it is not configured, the action says so instead of pretending the message was sent.
 */
function deliveryEndpoint(): URL | null {
  const raw = process.env.CONTACT_WEBHOOK_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export async function submitContact(_prev: ContactState, formData: FormData): Promise<ContactState> {
  // Honeypot: real users never see or fill this field.
  if (String(formData.get('company_website') ?? '') !== '') {
    return { status: 'invalid', errors: {} };
  }

  // 5 submissions per client per 10 minutes: a stopped spammer costs the endpoint nothing more.
  if (!(await consumeRateLimit('contact', await clientKey(), 5, 10 * 60 * 1000))) return { status: 'limited' };

  const parsed = contactSchema.safeParse({
    name: formData.get('name'),
    email: formData.get('email'),
    subject: formData.get('subject'),
    message: formData.get('message'),
  });
  if (!parsed.success) return { status: 'invalid', errors: fieldErrors(parsed.error) };

  const endpoint = deliveryEndpoint();
  if (!endpoint) return { status: 'unavailable' };

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...parsed.data, source: 'contact-form', submittedAt: new Date().toISOString() }),
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    });
    if (!res.ok) {
      // Never log the submission itself (personal data) — only the outcome.
      console.error(`[contact] delivery failed with HTTP ${res.status}`);
      return { status: 'failed' };
    }
    return { status: 'sent' };
  } catch (error) {
    console.error(`[contact] delivery error: ${error instanceof Error ? error.name : 'unknown'}`);
    return { status: 'failed' };
  }
}
