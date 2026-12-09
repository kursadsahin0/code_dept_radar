import { NextResponse } from 'next/server';

import { handleGitHubWebhook } from '@/modules/github/webhooks';
import { githubConfig } from '@/server/github/config';
import { verifyWebhookSignature } from '@/server/github/webhook';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 5 * 1024 * 1024;

/**
 * GitHub App webhook. The signature is checked over the raw body before anything is parsed;
 * the delivery id makes processing idempotent. Only installation and repository metadata events
 * are handled — no repository content is fetched or executed.
 */
export async function POST(request: Request) {
  const secret = githubConfig()?.webhookSecret;
  if (!secret) return NextResponse.json({ error: 'webhook_not_configured' }, { status: 503 });

  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return NextResponse.json({ error: 'payload_too_large' }, { status: 413 });
  if (!verifyWebhookSignature(raw, request.headers.get('x-hub-signature-256'), secret)) return NextResponse.json({ error: 'invalid_signature' }, { status: 401 });

  const deliveryId = request.headers.get('x-github-delivery');
  const event = request.headers.get('x-github-event');
  if (!deliveryId || deliveryId.length > 100 || !event) return NextResponse.json({ error: 'missing_headers' }, { status: 400 });

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  try {
    return NextResponse.json({ ok: true, outcome: await handleGitHubWebhook({ deliveryId, event, payload }) });
  } catch (error) {
    // Payloads are not logged. A 500 makes GitHub show the delivery as failed so it can be redelivered.
    console.error('[github] webhook processing failed', event, error instanceof Error ? error.name : 'unknown error');
    return NextResponse.json({ error: 'processing_failed' }, { status: 500 });
  }
}
