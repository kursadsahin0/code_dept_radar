import 'server-only';

import type { DecodedIdToken } from 'firebase-admin/auth';

import { ensurePersonalWorkspace } from '@/modules/organizations/service';
import { db } from '../db';
import { createSession } from './sessions';
import { verifyFirebaseIdToken } from './firebase-admin';

export const GOOGLE_PROVIDER_ID = 'google.com';

export class GoogleSignInError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403,
  ) {
    super(message);
  }
}

/**
 * Exchanges a Firebase ID token obtained from Google sign-in for an application session.
 * The token is verified server-side; the user row is found by the Firebase uid (linked account) or
 * created/linked by verified email, and gets a personal workspace on first sign-in.
 */
export async function signInWithGoogleIdToken(
  idToken: string,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<{ token: string; expiresAt: Date; userId: string }> {
  let decoded: DecodedIdToken;
  try {
    decoded = await verifyFirebaseIdToken(idToken);
  } catch (error) {
    // Invalid, expired or revoked tokens are the caller's problem; configuration errors must surface.
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.startsWith('auth/')) {
      throw new GoogleSignInError('Sign-in expired. Please try again.', 401);
    }
    throw error;
  }

  if (decoded.firebase?.sign_in_provider !== GOOGLE_PROVIDER_ID) {
    throw new GoogleSignInError('Only Google sign-in is supported.', 403);
  }
  const email = decoded.email?.trim().toLowerCase();
  if (!email || decoded.email_verified !== true) {
    throw new GoogleSignInError('Your Google account email is not verified.', 403);
  }

  const linked = await db.account.findUnique({
    where: { providerId_accountId: { providerId: GOOGLE_PROVIDER_ID, accountId: decoded.uid } },
    include: { user: true },
  });

  const user =
    linked?.user ??
    (await db.user.upsert({
      where: { email },
      create: {
        email,
        name: decoded.name?.trim() || email.split('@')[0] || 'User',
        image: decoded.picture ?? null,
        emailVerified: true,
      },
      update: { emailVerified: true },
    }));

  if (!linked) {
    await db.account.create({ data: { userId: user.id, providerId: GOOGLE_PROVIDER_ID, accountId: decoded.uid } });
  }

  await ensurePersonalWorkspace({ id: user.id, name: user.name, email: user.email });
  const session = await createSession({ userId: user.id, ipAddress: meta.ipAddress ?? null, userAgent: meta.userAgent ?? null });
  return { ...session, userId: user.id };
}
