'use server';

import { contactSchema, fieldErrors, type ContactState } from '@/lib/contact-schema';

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
