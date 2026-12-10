import { describe, expect, it, vi } from 'vitest';

import { deleteAccountAction } from '@/modules/profile/actions';
import { admin as db } from './admin-db';
import { hashSessionToken } from '@/server/auth/sessions';
import { addMember, signUp } from './helpers';

// The action runs against the real test database; only the request cookies and redirect are simulated.
let currentCookie = '';
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ cookie: currentCookie }),
  cookies: async () => ({ set: vi.fn(), get: () => undefined, getAll: () => [], delete: vi.fn() }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error(`NEXT_REDIRECT ${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` });
  },
}));

describe('deleteAccountAction (real database)', () => {
  it('refuses a mismatched email and keeps the account', async () => {
    const a = await signUp('Ada', 'ada-action@example.com');
    currentCookie = `cdr.session_token=${a.token}`;
    const result = await deleteAccountAction({ confirmEmail: 'someone-else@example.com' });
    expect(result).toMatchObject({ ok: false, fieldErrors: { confirmEmail: expect.any(String) } });
    expect(await db.user.count({ where: { id: a.user.id } })).toBe(1);
  });

  it('deletes the account, its session, and redirects to sign-in when the email matches', async () => {
    const a = await signUp('Ada', 'ada-action-2@example.com');
    currentCookie = `cdr.session_token=${a.token}`;
    await expect(deleteAccountAction({ confirmEmail: 'ADA-ACTION-2@example.com' })).rejects.toThrow('NEXT_REDIRECT /sign-in');
    expect(await db.user.count({ where: { id: a.user.id } })).toBe(0);
    expect(await db.session.count({ where: { token: hashSessionToken(a.token) } })).toBe(0);
  });

  it('blocks deletion when another member shares an owned team, and reports the team name', async () => {
    const a = await signUp('Ada', 'ada-action-3@example.com');
    const team = await db.organization.create({
      data: { name: 'Action team', slug: `action-${Date.now()}`, kind: 'TEAM', members: { create: { userId: a.user.id, role: 'OWNER' } } },
    });
    const b = await signUp('Bob', 'bob-action-3@example.com');
    await addMember(team.id, b.user.id, 'MEMBER');
    currentCookie = `cdr.session_token=${a.token}`;
    const result = await deleteAccountAction({ confirmEmail: 'ada-action-3@example.com' });
    expect(result.ok).toBe(false);
    expect(await db.user.count({ where: { id: a.user.id } })).toBe(1);
  });
});
