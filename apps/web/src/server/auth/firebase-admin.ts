import 'server-only';

import { readFileSync } from 'node:fs';

import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

import { serverEnv } from '../env';
import { parseServiceAccount } from './service-account';

let app: App | undefined;

/** Firebase Admin app, created on first use from the service account file (never bundled to the browser). */
function firebaseApp(): App {
  if (app) return app;
  const existing = getApps()[0];
  if (existing) {
    app = existing;
    return app;
  }
  const env = serverEnv();
  // Hosting secret managers usually hold the key as one value; a file path is the local-development option.
  const serviceAccount = env.FIREBASE_SERVICE_ACCOUNT_JSON
    ? parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT_JSON)
    : env.FIREBASE_SERVICE_ACCOUNT_PATH
      ? parseServiceAccount(readFileSync(env.FIREBASE_SERVICE_ACCOUNT_PATH, 'utf8'))
      : null;
  if (!serviceAccount) throw new Error('Set FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_SERVICE_ACCOUNT_PATH; Google sign-in is unavailable.');
  app = initializeApp({ credential: cert(serviceAccount as Parameters<typeof cert>[0]) });
  return app;
}

/** Verifies a Firebase ID token (signature, expiry, audience, issuer) and that it was not revoked. */
export function verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken> {
  return getAuth(firebaseApp()).verifyIdToken(idToken, true);
}
