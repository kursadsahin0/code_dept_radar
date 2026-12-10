import { asSystem } from '@/server/tenant-scope';
import { describe, expect, it } from 'vitest';

import { createOrganization } from '@/modules/organizations/service';
import { createProject } from '@/modules/projects/service';
import { admin as db } from './admin-db';
import { addMember, signUp } from './helpers';

const input = (name: string) => ({ name, description: undefined, repositoryUrl: 'https://github.com/acme/app' });

describe('database constraints', () => {
  it('enforces unique emails, slugs, memberships and personal workspaces', async () => {
    const a = await signUp('Ada', 'ada@example.com');
    const b = await signUp('Bob', 'bob@example.com');
    await expect(db.user.create({ data: { id: 'dup', name: 'Dup', email: 'ada@example.com', emailVerified: false } })).rejects.toMatchObject({ code: 'P2002' });
    await expect(db.organization.create({ data: { name: 'X', slug: a.organization.slug, kind: 'TEAM' } })).rejects.toMatchObject({ code: 'P2002' });
    await expect(db.organization.create({ data: { name: 'X', slug: 'second-personal', kind: 'PERSONAL', personalOwnerId: a.user.id } })).rejects.toMatchObject({ code: 'P2002' });
    await expect(addMember(a.organization.id, a.user.id, 'MEMBER')).rejects.toMatchObject({ code: 'P2002' });
    const project = await createProject(a.tenant, input('App'));
    await expect(
      db.project.create({ data: { organizationId: a.organization.id, name: 'App 2', slug: project.slug } }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await db.analysis.create({ data: { organizationId: a.organization.id, projectId: project.id, number: 1, trigger: 'MANUAL' } });
    await expect(
      db.analysis.create({ data: { organizationId: a.organization.id, projectId: project.id, number: 1, trigger: 'MANUAL' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(b.organization.id).not.toBe(a.organization.id);
  });

  it('rejects rows that reference missing parents', async () => {
    await expect(db.project.create({ data: { organizationId: 'missing-org', name: 'Ghost', slug: 'ghost' } })).rejects.toMatchObject({ code: 'P2003' });
    await expect(db.organizationMember.create({ data: { organizationId: 'missing-org', userId: 'missing-user', role: 'MEMBER' } })).rejects.toMatchObject({ code: 'P2003' });
  });
});

describe('database relationships and cascades', () => {
  it('links project, repository, creator and organization', async () => {
    const a = await signUp('Ada', 'ada@example.com');
    const created = await createProject(a.tenant, input('App'));
    const project = await db.project.findUniqueOrThrow({ where: { id: created.id }, include: { repository: true, createdBy: true, organization: true } });
    expect(project.organization.id).toBe(a.organization.id);
    expect(project.createdBy?.email).toBe('ada@example.com');
    expect(project.repository).toMatchObject({ provider: 'GITHUB', fullName: 'acme/app', organizationId: a.organization.id });
    expect(project.repository).toMatchObject({ owner: 'acme', name: 'app', syncStatus: 'NOT_SYNCED', connectionId: null });
    // A repository belongs to one project: a second project cannot reference the same URL.
    await expect(createProject(a.tenant, input('App worker'))).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await db.repository.count()).toBe(1);
    await expect(db.project.create({ data: { organizationId: a.organization.id, name: 'Raw', slug: 'raw', repositoryId: project.repositoryId } })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('deleting an organization removes everything it owns and detaches sessions', async () => {
    const a = await signUp('Ada', 'ada@example.com');
    const b = await signUp('Bob', 'bob@example.com');
    const org = await createOrganization(a.user.id, 'Acme');
    await addMember(org.id, b.user.id, 'MEMBER');
    const ctx = { userId: a.user.id, organizationId: org.id, role: 'OWNER' as const };
    const project = await createProject(ctx, input('App'));
    const analysis = await db.analysis.create({ data: { organizationId: org.id, projectId: project.id, number: 1, trigger: 'MANUAL' } });
    await db.analysisIssue.create({
      data: { organizationId: org.id, projectId: project.id, analysisId: analysis.id, fingerprint: 'f', ruleId: 'r', title: 't', description: 'd', effortMinutes: 5, category: 'COMPLEXITY', severity: 'LOW', confidence: 'LOW', filePath: 'a.ts', startLine: 1 },
    });
    await db.invitation.create({ data: { organizationId: org.id, email: 'x@example.com', role: 'MEMBER', tokenHash: 'h', invitedById: a.user.id, expiresAt: new Date(Date.now() + 1000) } });
    await db.notification.create({ data: { userId: b.user.id, organizationId: org.id, type: 't', title: 'T' } });
    const session = await db.session.findFirstOrThrow({ where: { userId: b.user.id } });
    await db.session.update({ where: { id: session.id }, data: { activeOrganizationId: org.id } });

    await db.organization.delete({ where: { id: org.id } });

    const where = { organizationId: org.id };
    expect(await Promise.all([
      db.organizationMember.count({ where }),
      db.project.count({ where }),
      db.repository.count({ where }),
      db.analysis.count({ where }),
      db.analysisIssue.count({ where }),
      db.invitation.count({ where }),
      db.notification.count({ where }),
    ])).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect((await db.session.findUniqueOrThrow({ where: { id: session.id } })).activeOrganizationId).toBeNull();
    expect(await db.user.count()).toBe(2); // users survive
    expect(await db.organization.count()).toBe(2); // both personal workspaces survive
  });

  it('deleting a user removes credentials, sessions, memberships and the personal workspace, and keeps team data', async () => {
    const a = await signUp('Ada', 'ada@example.com');
    const b = await signUp('Bob', 'bob@example.com');
    const org = await createOrganization(a.user.id, 'Acme');
    const { tenant } = await addMember(org.id, b.user.id, 'MEMBER');
    const project = await createProject(tenant, input('App'));

    await db.user.delete({ where: { id: b.user.id } });

    expect(await db.account.count({ where: { userId: b.user.id } })).toBe(0);
    expect(await db.session.count({ where: { userId: b.user.id } })).toBe(0);
    expect(await db.organizationMember.count({ where: { userId: b.user.id } })).toBe(0);
    expect(await db.organization.count({ where: { id: b.organization.id } })).toBe(0);
    const kept = await db.project.findUniqueOrThrow({ where: { id: project.id } });
    expect(kept.createdById).toBeNull(); // SET NULL keeps the team's project
  });
});

describe('time zone handling', () => {
  it('agrees with the database clock regardless of the server time zone', async () => {
    const { db } = await import('@/server/db');
    const [row] = await asSystem(() => db.$queryRaw<{ now: Date; zone: string }[]>`SELECT now() AS now, current_setting('TimeZone') AS zone`);
    expect(row?.zone).toBe('UTC');
    expect(Math.abs((row?.now.getTime() ?? 0) - Date.now())).toBeLessThan(60_000);
  });
});
