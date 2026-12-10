import { describe, expect, it } from 'vitest';

import {
  acceptInvitation,
  changeMemberRole,
  createInvitation,
  createOrganization,
  findInvitation,
  hashToken,
  listInvitations,
  listMemberships,
  removeMember,
  revokeInvitation,
  setActiveOrganization,
  updateOrganization,
} from '@/modules/organizations/service';
import { createProject, deleteProject } from '@/modules/projects/service';
import { requireMembership } from '@/server/authz/context';
import { can, grantableRoles } from '@/server/authz/permissions';
import { admin as db } from './admin-db';
import { addMember, sentEmails, signUp } from './helpers';

async function team() {
  const owner = await signUp('Olive Owner', 'owner@example.com');
  const admin = await signUp('Adam Admin', 'admin@example.com');
  const member = await signUp('Mia Member', 'member@example.com');
  const org = await createOrganization(owner.user.id, 'Acme Engineering');
  const ownerCtx = { userId: owner.user.id, organizationId: org.id, role: 'OWNER' as const };
  const adminAdded = await addMember(org.id, admin.user.id, 'ADMIN');
  const memberAdded = await addMember(org.id, member.user.id, 'MEMBER');
  return { owner, admin, member, org, ownerCtx, adminCtx: adminAdded.tenant, memberCtx: memberAdded.tenant, adminMember: adminAdded.member, memberMember: memberAdded.member };
}

describe('organization creation', () => {
  it('creates a team organization with the creator as OWNER', async () => {
    const { user } = await signUp('Ada', 'ada@example.com');
    const org = await createOrganization(user.id, 'Acme Engineering');
    expect(org.slug).toBe('acme-engineering');
    const memberships = await listMemberships(user.id);
    expect(memberships.map((m) => [m.organization.kind, m.role])).toEqual([
      ['PERSONAL', 'OWNER'],
      ['TEAM', 'OWNER'],
    ]);
  });

  it('gives organizations with the same name distinct slugs', async () => {
    const { user } = await signUp('Ada', 'ada@example.com');
    const a = await createOrganization(user.id, 'Acme');
    const b = await createOrganization(user.id, 'Acme');
    expect(a.slug).not.toBe(b.slug);
  });
});

describe('permission matrix', () => {
  it('matches the documented roles', () => {
    expect(can('MEMBER', 'project:create')).toBe(true);
    expect(can('MEMBER', 'project:delete')).toBe(false);
    expect(can('MEMBER', 'member:invite')).toBe(false);
    expect(can('MEMBER', 'organization:update')).toBe(false);
    expect(can('ADMIN', 'member:invite')).toBe(true);
    expect(can('ADMIN', 'organization:update')).toBe(true);
    expect(can('ADMIN', 'member:change-role')).toBe(false);
    expect(can('OWNER', 'member:change-role')).toBe(true);
    expect(grantableRoles('ADMIN')).toEqual(['ADMIN', 'MEMBER']);
    expect(grantableRoles('MEMBER')).toEqual([]);
  });
});

describe('role-based authorization (server-side)', () => {
  it('lets owners and admins rename the organization, but not members', async () => {
    const t = await team();
    await updateOrganization(t.adminCtx, { name: 'Acme Platform' });
    await expect(updateOrganization(t.memberCtx, { name: 'Hacked' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await db.organization.findUniqueOrThrow({ where: { id: t.org.id } })).name).toBe('Acme Platform');
  });

  it('lets any member create projects, but only owners and admins delete them', async () => {
    const t = await team();
    const project = await createProject(t.memberCtx, { name: 'API', description: undefined, repositoryUrl: undefined });
    await expect(deleteProject(t.memberCtx, project.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await db.project.count()).toBe(1);
    await deleteProject(t.adminCtx, project.id);
    expect(await db.project.count()).toBe(0);
  });

  it('only lets owners change roles', async () => {
    const t = await team();
    await expect(changeMemberRole(t.adminCtx, t.memberMember.id, 'ADMIN')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(changeMemberRole(t.memberCtx, t.memberMember.id, 'OWNER')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await changeMemberRole(t.ownerCtx, t.memberMember.id, 'ADMIN');
    expect((await db.organizationMember.findUniqueOrThrow({ where: { id: t.memberMember.id } })).role).toBe('ADMIN');
  });

  it('keeps at least one owner', async () => {
    const t = await team();
    const ownerMember = await db.organizationMember.findFirstOrThrow({ where: { organizationId: t.org.id, role: 'OWNER' } });
    await expect(changeMemberRole(t.ownerCtx, ownerMember.id, 'MEMBER')).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(removeMember(t.ownerCtx, ownerMember.id)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('restricts member removal by role and allows leaving', async () => {
    const t = await team();
    const ownerMember = await db.organizationMember.findFirstOrThrow({ where: { organizationId: t.org.id, role: 'OWNER' } });
    await expect(removeMember(t.memberCtx, t.adminMember.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(removeMember(t.adminCtx, ownerMember.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await removeMember(t.adminCtx, t.memberMember.id);
    await removeMember(t.adminCtx, t.adminMember.id); // leaving
    expect(await db.organizationMember.count({ where: { organizationId: t.org.id } })).toBe(1);
  });

  it('never removes the owner of a personal workspace', async () => {
    const a = await signUp('Ada', 'ada@example.com');
    const member = await db.organizationMember.findFirstOrThrow({ where: { organizationId: a.organization.id } });
    await expect(removeMember(a.tenant, member.id)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('resolves roles from the database and hides organizations from non-members', async () => {
    const t = await team();
    const outsider = await signUp('Eve', 'eve@example.com');
    expect((await requireMembership(db, t.admin.user.id, t.org.id)).role).toBe('ADMIN');
    await expect(requireMembership(db, outsider.user.id, t.org.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const session = await db.session.findFirstOrThrow({ where: { userId: outsider.user.id } });
    await expect(setActiveOrganization(session.id, outsider.user.id, t.org.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await db.session.findUniqueOrThrow({ where: { id: session.id } })).activeOrganizationId).not.toBe(t.org.id);
  });
});

describe('invitations', () => {
  it('only lets owners and admins invite, within the roles they may grant', async () => {
    const t = await team();
    await expect(createInvitation(t.memberCtx, { email: 'new@example.com', role: 'MEMBER' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(createInvitation(t.adminCtx, { email: 'new@example.com', role: 'OWNER' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(listInvitations(t.memberCtx)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(createInvitation(t.ownerCtx, { email: 'member@example.com', role: 'MEMBER' })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await db.invitation.count()).toBe(0);
  });

  it('stores only a hash of the token and reports honestly that nothing was emailed', async () => {
    const t = await team();
    const result = await createInvitation(t.adminCtx, { email: 'New@Example.com', role: 'MEMBER' });
    const token = new URL(result.acceptUrl).pathname.split('/').pop()!;
    const row = await db.invitation.findUniqueOrThrow({ where: { id: result.invitationId } });
    expect(row.email).toBe('new@example.com');
    expect(row.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(result.email).toEqual({ delivered: false, reason: 'not_configured' });
    expect(sentEmails.at(-1)?.to).toBe('new@example.com');
    expect((await findInvitation(token))?.state).toBe('pending');
    expect(await findInvitation('x'.repeat(43))).toBeNull();
  });

  it('accepts once, for the invited email only, and adds the membership with the invited role', async () => {
    const t = await team();
    const invited = await signUp('Nia New', 'new@example.com');
    const other = await signUp('Eve', 'eve@example.com');
    const { acceptUrl } = await createInvitation(t.ownerCtx, { email: 'new@example.com', role: 'ADMIN' });
    const token = new URL(acceptUrl).pathname.split('/').pop()!;

    await expect(acceptInvitation({ id: other.user.id, email: other.user.email }, token)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await db.organizationMember.count({ where: { organizationId: t.org.id, userId: other.user.id } })).toBe(0);

    await acceptInvitation({ id: invited.user.id, email: invited.user.email }, token);
    expect((await requireMembership(db, invited.user.id, t.org.id)).role).toBe('ADMIN');
    expect((await findInvitation(token))?.state).toBe('accepted');
    expect(await db.notification.count({ where: { userId: t.owner.user.id, type: 'member.joined' } })).toBe(1);

    await expect(acceptInvitation({ id: invited.user.id, email: invited.user.email }, token)).rejects.toMatchObject({ code: 'INVALID' });
  });

  it('rejects revoked, replaced and expired invitations', async () => {
    const t = await team();
    const invited = await signUp('Nia New', 'new@example.com');
    const who = { id: invited.user.id, email: invited.user.email };

    const first = await createInvitation(t.ownerCtx, { email: 'new@example.com', role: 'MEMBER' });
    const second = await createInvitation(t.ownerCtx, { email: 'new@example.com', role: 'MEMBER' });
    const tokenOf = (url: string) => new URL(url).pathname.split('/').pop()!;
    await expect(acceptInvitation(who, tokenOf(first.acceptUrl))).rejects.toMatchObject({ code: 'INVALID' }); // replaced

    await db.invitation.update({ where: { id: second.invitationId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await findInvitation(tokenOf(second.acceptUrl)))?.state).toBe('expired');
    await expect(acceptInvitation(who, tokenOf(second.acceptUrl))).rejects.toMatchObject({ code: 'INVALID' });

    const third = await createInvitation(t.ownerCtx, { email: 'new@example.com', role: 'MEMBER' });
    await revokeInvitation(t.adminCtx, third.invitationId);
    await expect(acceptInvitation(who, tokenOf(third.acceptUrl))).rejects.toMatchObject({ code: 'INVALID' });
    expect(await db.organizationMember.count({ where: { userId: invited.user.id } })).toBe(1); // personal workspace only
  });
});
