import { beforeAll, describe, expect, it, vi } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet, type JWK } from 'jose';

// Google's public keys are replaced by a local key set; everything else (signature, audience, issuer, expiry) is real.
const keys = vi.hoisted(() => ({ jwks: undefined as ReturnType<typeof import('jose').createLocalJWKSet> | undefined }));
vi.mock('jose', async (importOriginal) => {
  const actual = await importOriginal<typeof import('jose')>();
  return { ...actual, createRemoteJWKSet: () => keys.jwks };
});
vi.mock('server-only', () => ({}));

const PROJECT_ID = 'code-debt-radar-test';
let privateKey: CryptoKey;
let otherKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const publicJwk: JWK = { ...(await exportJWK(pair.publicKey)), alg: 'RS256', kid: 'k1', use: 'sig' };
  keys.jwks = createLocalJWKSet({ keys: [publicJwk] });
  otherKey = (await generateKeyPair('RS256')).privateKey;
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = PROJECT_ID;
});

function sign(claims: Record<string, unknown>, options: { key?: CryptoKey; issuer?: string; audience?: string; expiresIn?: string } = {}) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(options.issuer ?? `https://securetoken.google.com/${PROJECT_ID}`)
    .setAudience(options.audience ?? PROJECT_ID)
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? '1h')
    .sign(options.key ?? privateKey);
}

const validClaims = {
  sub: 'firebase-uid-1',
  email: 'person@example.com',
  email_verified: true,
  name: 'Person',
  picture: 'https://example.com/p.png',
  firebase: { sign_in_provider: 'google.com' },
};

describe('verifyFirebaseIdToken (jose)', () => {
  it('returns the claims of a correctly signed token', async () => {
    const { verifyFirebaseIdToken } = await import('@/server/auth/firebase-admin');
    const decoded = await verifyFirebaseIdToken(await sign(validClaims));
    expect(decoded).toEqual({
      uid: 'firebase-uid-1',
      email: 'person@example.com',
      email_verified: true,
      name: 'Person',
      picture: 'https://example.com/p.png',
      firebase: { sign_in_provider: 'google.com' },
    });
  });

  it.each([
    ['a token signed with another key', () => sign(validClaims, { key: otherKey })],
    ['a token for another project', () => sign(validClaims, { audience: 'someone-else' })],
    ['a token from another issuer', () => sign(validClaims, { issuer: 'https://evil.example.com' })],
    ['an expired token', () => sign(validClaims, { expiresIn: '-1h' })],
    ['a malformed token', () => Promise.resolve('not-a-jwt')],
  ])('rejects %s with auth/invalid-id-token', async (_name, makeToken) => {
    const { verifyFirebaseIdToken } = await import('@/server/auth/firebase-admin');
    await expect(verifyFirebaseIdToken(await makeToken())).rejects.toMatchObject({ code: 'auth/invalid-id-token' });
  });
});
