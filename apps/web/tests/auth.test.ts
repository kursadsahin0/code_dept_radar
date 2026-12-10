import { beforeEach, describe, expect, it, vi } from 'vitest';

import { admin as db } from './admin-db';
import { verifyFirebaseIdToken } from '@/server/auth/firebase-admin';
import { GoogleSignInError, signInWithGoogleIdToken } from '@/server/auth/google-sign-in';
import { deleteSessionByToken, findSessionByToken, hashSessionToken } from '@/server/auth/sessions';
import { signUp } from './helpers';

// Firebase Admin is never called: the token verifier is replaced per test.
vi.mock('@/server/auth/firebase-admin', () => ({ verifyFirebaseIdToken: vi.fn() }));
const verify = vi.mocked(verifyFirebaseIdToken);

const googleToken = (overrides: Record<string, unknown> = {}) =>
  ({
    uid: 'firebase-uid-ada',
    email: 'ada@example.com',
    email_verified: true,
    name: 'Ada Lovelace',
    picture: 'https://lh3.googleusercontent.com/a.png',
    firebase: { sign_in_provider: 'google.com' },
    ...overrides,
  }) as never;

beforeEach(() => {
  verify.mockReset();
});

describe('Google sign-in', () => {
  it('creates the user, a personal workspace and a session for a verified Google account', async () => {
    verify.mockResolvedValue(googleToken());
    const { token, userId } = await signInWithGoogleIdToken('id-token', { ipAddress: '203.0.113.5', userAgent: 'test-agent' });

    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user).toMatchObject({ email: 'ada@example.com', name: 'Ada Lovelace', emailVerified: true });
    expect(await db.organization.count({ where: { personalOwnerId: userId } })).toBe(1);
    expect(await db.organizationMember.findFirstOrThrow({ where: { userId } })).toMatchObject({ role: 'OWNER' });
    expect(await db.account.findFirstOrThrow({ where: { userId } })).toMatchObject({ providerId: 'google.com', accountId: 'firebase-uid-ada' });

    const session = await findSessionByToken(token);
    expect(session?.userId).toBe(userId);
    expect(session?.ipAddress).toBe('203.0.113.5');
  });

  it('stores only a hash of the session token', async () => {
    verify.mockResolvedValue(googleToken());
    const { token } = await signInWithGoogleIdToken('id-token');
    const row = await db.session.findFirstOrThrow();
    expect(row.token).toBe(hashSessionToken(token));
    expect(row.token).not.toBe(token);
  });

  it('signs in again without creating a second user', async () => {
    verify.mockResolvedValue(googleToken());
    const first = await signInWithGoogleIdToken('id-token');
    const second = await signInWithGoogleIdToken('id-token');
    expect(second.userId).toBe(first.userId);
    expect(await db.user.count()).toBe(1);
    expect(await db.organization.count()).toBe(1);
    expect(await db.session.count({ where: { userId: first.userId } })).toBe(2);
  });

  it('links an existing account with the same email instead of duplicating it', async () => {
    const existing = await signUp('Ada', 'ada@example.com');
    verify.mockResolvedValue(googleToken());
    const { userId } = await signInWithGoogleIdToken('id-token');
    expect(userId).toBe(existing.user.id);
    expect(await db.user.count()).toBe(1);
  });

  it('rejects an invalid or expired token with 401 and creates nothing', async () => {
    verify.mockRejectedValue(Object.assign(new Error('Firebase ID token has expired.'), { code: 'auth/id-token-expired' }));
    await expect(signInWithGoogleIdToken('expired')).rejects.toMatchObject({ status: 401 });
    expect(await db.user.count()).toBe(0);
    expect(await db.session.count()).toBe(0);
  });

  it('rejects a Google account whose email is not verified', async () => {
    verify.mockResolvedValue(googleToken({ email_verified: false }));
    const error = await signInWithGoogleIdToken('id-token').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GoogleSignInError);
    expect((error as GoogleSignInError).status).toBe(403);
    expect(await db.user.count()).toBe(0);
  });

  it('rejects tokens from other providers', async () => {
    verify.mockResolvedValue(googleToken({ firebase: { sign_in_provider: 'password' } }));
    await expect(signInWithGoogleIdToken('id-token')).rejects.toMatchObject({ status: 403 });
    expect(await db.user.count()).toBe(0);
  });

  it('does not swallow configuration errors', async () => {
    verify.mockRejectedValue(new Error('FIREBASE_SERVICE_ACCOUNT_PATH is not set'));
    await expect(signInWithGoogleIdToken('id-token')).rejects.toThrow('FIREBASE_SERVICE_ACCOUNT_PATH');
  });
});

describe('sessions', () => {
  it('resolves a valid cookie token and rejects forged or missing ones', async () => {
    const { user, token } = await signUp('Ada', 'ada@example.com');
    expect((await findSessionByToken(token))?.user.id).toBe(user.id);
    expect(await findSessionByToken('forged-token')).toBeNull();
    expect(await findSessionByToken(undefined)).toBeNull();
  });

  it('rejects an expired session', async () => {
    const { token } = await signUp('Ada', 'ada@example.com');
    await db.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await findSessionByToken(token)).toBeNull();
  });

  it('stops working after sign-out', async () => {
    const { user, token } = await signUp('Ada', 'ada@example.com');
    await deleteSessionByToken(token);
    expect(await db.session.count({ where: { userId: user.id } })).toBe(0);
    expect(await findSessionByToken(token)).toBeNull();
  });
});
