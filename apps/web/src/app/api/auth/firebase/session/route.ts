import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { setSessionCookie } from '@/server/auth/session';
import { consumeRateLimit } from '@/server/rate-limit';
import { GoogleSignInError, signInWithGoogleIdToken } from '@/server/auth/google-sign-in';
import { serverEnv } from '@/server/env';

export const runtime = 'nodejs';

const bodySchema = z.object({ idToken: z.string().min(1).max(4096) });

/**
 * Starts an application session after Google sign-in in the browser (Firebase Auth).
 * CSRF: the request must come from this application's own origin.
 */
export async function POST(request: NextRequest) {
  const appOrigin = new URL(serverEnv().APP_URL).origin;
  if (request.headers.get('origin') !== appOrigin) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });

  // The client key comes from X-Forwarded-For only when a trusted proxy sets it; otherwise a hash of the
  // user agent keeps one client from exhausting the limit for everyone.
  const env = serverEnv();
  const forwarded = env.TRUST_PROXY_HEADERS ? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null : null;
  const clientKey = forwarded ?? createHash('sha256').update(request.headers.get('user-agent') ?? 'unknown').digest('base64url');
  // 10 sign-in attempts per client per 15 minutes; a valid sign-in is rarely repeated.
  if (!(await consumeRateLimit('firebase-session', clientKey, 10, 15 * 60 * 1000))) {
    return NextResponse.json({ error: 'Too many attempts. Wait a few minutes and try again.' }, { status: 429 });
  }
  try {
    const session = await signInWithGoogleIdToken(parsed.data.idToken, {
      ipAddress: forwarded,
      userAgent: request.headers.get('user-agent'),
    });
    await setSessionCookie(session.token, session.expiresAt);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof GoogleSignInError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
