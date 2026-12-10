import { describe, expect, it } from 'vitest';

import { deleteUserAccount } from '@/modules/profile/service';
import { admin as db } from './admin-db';
import { findSessionByToken } from '@/server/auth/sessions';
import { addMember, signUp } from './helpers';

describe('account deletion', () => {
  it('removes the user, sessions, sign-in links and personal workspace', async () => {
    const a = await signUp('Ada', 'ada-del@example.com');
    const personal = await db.organization.findFirstOrThrow({ where: { personalOwnerId: a.user.id } });
    await deleteUserAccount(a.user.id);

    expect(await db.user.count({ where: { id: a.user.id } })).toBe(0);
    expect(await findSessionByToken(a.token)).toBeNull();
    expect(await db.account.count({ where: { userId: a.user.id } })).toBe(0);
    expect(await db.organization.count({ where: { id: personal.id } })).toBe(0);
  });

  it('keeps other people and their workspaces intact', async () => {
    const owner = await signUp('Owner', 'owner-del@example.com');
    const other = await signUp('Other', 'other-del@example.com');
    const personalOther = await db.organization.findFirstOrThrow({ where: { personalOwnerId: other.user.id } });
    await deleteUserAccount(owner.user.id);
    expect(await db.user.count({ where: { id: other.user.id } })).toBe(1);
    expect(await db.organization.count({ where: { id: personalOther.id } })).toBe(1);
  });

  it('blocks deletion while the user owns a team that has other members', async () => {
    const a = await signUp('Ada', 'ada-team@example.com');
    const team = await db.organization.create({
      data: { name: 'Shared team', slug: `shared-${Date.now()}`, kind: 'TEAM', members: { create: { userId: a.user.id, role: 'OWNER' } } },
    });
    const b = await signUp('Bob', 'bob-team@example.com');
    await addMember(team.id, b.user.id, 'MEMBER');

    await expect(deleteUserAccount(a.user.id)).rejects.toMatchObject({ params: { teams: 'Shared team' } });
    expect(await db.user.count({ where: { id: a.user.id } })).toBe(1);
  });

  it('removes a team the user owns alone', async () => {
    const a = await signUp('Ada', 'ada-solo@example.com');
    const team = await db.organization.create({
      data: { name: 'Solo team', slug: `solo-${Date.now()}`, kind: 'TEAM', members: { create: { userId: a.user.id, role: 'OWNER' } } },
    });
    await deleteUserAccount(a.user.id);
    expect(await db.organization.count({ where: { id: team.id } })).toBe(0);
  });
});
