import 'server-only';

import { readFileSync } from 'node:fs';

import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

import { serverEnv } from '../env';

let app: App | undefined;

/** Firebase Admin app, created on first use from the service account file (never bundled to the browser). */
function firebaseApp(): App {
  if (app) return app;
  const existing = getApps()[0];
  if (existing) {
    app = existing;
    return app;
  }
  const path = serverEnv().FIREBASE_SERVICE_ACCOUNT_PATH;
  if (!path) throw new Error('FIREBASE_SERVICE_ACCOUNT_PATH is not set; Google sign-in is unavailable.');
  const serviceAccount = JSON.parse(readFileSync(path, 'utf8')) as Parameters<typeof cert>[0];
  app = initializeApp({ credential: cert(serviceAccount) });
  return app;
}

/** Verifies a Firebase ID token (signature, expiry, audience, issuer) and that it was not revoked. */
export function verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken> {
  return getAuth(firebaseApp()).verifyIdToken(idToken, true);
}
