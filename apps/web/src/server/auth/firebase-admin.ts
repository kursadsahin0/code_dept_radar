import 'server-only';

import { createRemoteJWKSet, errors as joseErrors, jwtVerify } from 'jose';

/**
 * Claims of a Firebase ID token that the application uses. The token is verified with Google's public
 * keys (the same JWKS firebase-admin uses) with `jose`, which works both locally and in serverless
 * runtimes where firebase-admin's auth module cannot be loaded.
 */
export type VerifiedFirebaseToken = {
  uid: string;
  email?: string | undefined;
  email_verified?: boolean | undefined;
  name?: string | undefined;
  picture?: string | undefined;
  firebase?: { sign_in_provider?: string | undefined } | undefined;
};

/** Public signing keys for Firebase ID tokens (RS256). */
const FIREBASE_JWKS_URL = new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

/** Token problems that mean "not a valid sign-in" (401 for the caller), as opposed to configuration errors. */
const INVALID_TOKEN_ERRORS = [
  joseErrors.JWTExpired,
  joseErrors.JWTClaimValidationFailed,
  joseErrors.JWTInvalid,
  joseErrors.JWSInvalid,
  joseErrors.JWSSignatureVerificationFailed,
  joseErrors.JWKSNoMatchingKey,
];

/**
 * Verifies a Firebase ID token: RS256 signature, expiry, audience (project id) and issuer. Throws an error with
 * code `auth/invalid-id-token` when the token is not valid; other failures (missing configuration, network) are
 * rethrown so they surface as server errors.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  if (!projectId) throw new Error('NEXT_PUBLIC_FIREBASE_PROJECT_ID is required for Google sign-in.');
  jwks ??= createRemoteJWKSet(FIREBASE_JWKS_URL, { cacheMaxAge: 60 * 60 * 1000 });

  let payload: Record<string, unknown>;
  try {
    ({ payload } = await jwtVerify(idToken, jwks, {
      algorithms: ['RS256'],
      audience: projectId,
      issuer: `https://securetoken.google.com/${projectId}`,
    }));
  } catch (error) {
    if (INVALID_TOKEN_ERRORS.some((type) => error instanceof type)) {
      throw Object.assign(new Error('Invalid ID token.'), { code: 'auth/invalid-id-token' });
    }
    throw error;
  }

  const uid = typeof payload.sub === 'string' ? payload.sub : '';
  if (!uid || uid.length > 128) {
    throw Object.assign(new Error('Invalid ID token.'), { code: 'auth/invalid-id-token' });
  }
  const firebase = payload.firebase as { sign_in_provider?: unknown } | undefined;
  return {
    uid,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    email_verified: typeof payload.email_verified === 'boolean' ? payload.email_verified : undefined,
    name: typeof payload.name === 'string' ? payload.name : undefined,
    picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    firebase: typeof firebase?.sign_in_provider === 'string' ? { sign_in_provider: firebase.sign_in_provider } : undefined,
  };
}
