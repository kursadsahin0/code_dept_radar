import { describe, expect, it } from 'vitest';

import { listAnalyses, listOpenIssues } from '@/modules/analysis/queries';
import { getDashboardData } from '@/modules/dashboard/queries';
import { listNotifications, markAllNotificationsRead } from '@/modules/notifications/service';
import { changeMemberRole, createInvitation, getOrganization, listMembers, removeMember, revokeInvitation } from '@/modules/organizations/service';
import { createProject, deleteProject, getProject, listProjects } from '@/modules/projects/service';
import { admin as db } from './admin-db';
import { signUp } from './helpers';

const input = (name: string, repositoryUrl?: string) => ({ name, description: undefined, repositoryUrl });

async function twoTenants() {
  const a = await signUp('Ada', 'ada@example.com');
  const b = await signUp('Bob', 'bob@example.com');
  const projectA = await createProject(a.tenant, input('Alpha API', 'https://github.com/acme/alpha'));
  const projectB = await createProject(b.tenant, input('Beta Web', 'https://github.com/acme/alpha'));
  return { a, b, projectA, projectB };
}

describe('cross-organization isolation', () => {
  it('lists only the projects of the caller organization', async () => {
    const { a, b } = await twoTenants();
    expect((await listProjects(a.tenant)).map((p) => p.name)).toEqual(['Alpha API']);
    expect((await listProjects(b.tenant)).map((p) => p.name)).toEqual(['Beta Web']);
    expect(await listProjects(b.tenant, { query: 'Alpha' })).toEqual([]);
  });

  it('treats a project of another organization as not found for read and delete', async () => {
    const { a, b, projectA } = await twoTenants();
    await expect(getProject(b.tenant, projectA.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(deleteProject(b.tenant, projectA.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await getProject(a.tenant, projectA.id)).name).toBe('Alpha API');
  });

  it('keeps repositories and slugs separate per organization', async () => {
    const { a, b } = await twoTenants();
    const repos = await db.repository.findMany({ orderBy: { createdAt: 'asc' } });
    expect(repos.map((r) => r.organizationId).sort()).toEqual([a.organization.id, b.organization.id].sort());
    const same = await createProject(b.tenant, input('Alpha API'));
    expect(same.slug).toBe('alpha-api'); // free in B even though A uses it
    // Within one organization an active project name is taken only once.
    await expect(createProject(b.tenant, input('Alpha API'))).rejects.toMatchObject({ code: 'CONFLICT', field: 'name' });
  });

  it('scopes dashboard figures, analyses and issues to the organization', async () => {
    const { a, b, projectA } = await twoTenants();
    const analysis = await db.analysis.create({
      data: { organizationId: a.organization.id, projectId: projectA.id, number: 1, status: 'COMPLETED', trigger: 'MANUAL', healthScore: 71, finishedAt: new Date(), debtEvaluatedAt: new Date() },
    });
    await db.analysisIssue.create({
      data: {
        organizationId: a.organization.id,
        projectId: projectA.id,
        analysisId: analysis.id,
        fingerprint: 'fp-1',
        ruleId: 'complexity/high',
        title: 'Function is too complex',
        description: 'Cyclomatic complexity is above the threshold.',
        effortMinutes: 45,
        category: 'COMPLEXITY',
        severity: 'HIGH',
        confidence: 'HIGH',
        filePath: 'src/index.ts',
        startLine: 12,
      },
    });
    const summaryA = await getDashboardData(a.tenant, { range: '30d' });
    const summaryB = await getDashboardData(b.tenant, { range: '30d' });
    expect([summaryA.projects.total, summaryA.recentAnalyses.length, summaryA.current.totalIssues]).toEqual([1, 1, 1]);
    expect([summaryB.projects.total, summaryB.recentAnalyses.length, summaryB.current.totalIssues, summaryB.hasCompletedAnalysis]).toEqual([1, 0, 0, false]);
    expect(await listAnalyses(b.tenant)).toEqual([]);
    expect(await listOpenIssues(b.tenant)).toEqual([]);
    expect(await listOpenIssues(a.tenant)).toHaveLength(1);
  });

  it('scopes members, organization details and notifications', async () => {
    const { a, b } = await twoTenants();
    expect((await listMembers(a.tenant)).map((m) => m.user.email)).toEqual(['ada@example.com']);
    expect((await getOrganization(b.tenant)).id).toBe(b.organization.id);

    expect((await listNotifications(a.tenant)).unread).toBe(1);
    await markAllNotificationsRead(a.tenant);
    expect((await listNotifications(a.tenant)).unread).toBe(0);
    expect((await listNotifications(b.tenant)).unread).toBe(1);
    // A context that mixes B's user with A's organization sees nothing.
    expect((await listNotifications({ ...a.tenant, userId: b.user.id })).items).toEqual([]);
  });

  it('refuses to manage members or invitations of another organization, even as an owner elsewhere', async () => {
    const { a, b } = await twoTenants();
    const memberA = await db.organizationMember.findFirstOrThrow({ where: { organizationId: a.organization.id } });
    await expect(changeMemberRole(b.tenant, memberA.id, 'MEMBER')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(removeMember(b.tenant, memberA.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const invitation = await createInvitation(a.tenant, { email: 'new@example.com', role: 'MEMBER' });
    await expect(revokeInvitation(b.tenant, invitation.invitationId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await db.invitation.findUniqueOrThrow({ where: { id: invitation.invitationId } })).revokedAt).toBeNull();
  });
});
