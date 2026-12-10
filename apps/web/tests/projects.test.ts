import { describe, expect, it } from 'vitest';

import { analysisSettingsSchema, createProjectSchema } from '@/modules/projects/schemas';
import { archiveProject, countProjects, createProject, deleteProject, getProject, listProjects, restoreProject, updateAnalysisSettings, updateProject } from '@/modules/projects/service';
import { admin as db } from './admin-db';
import { addMember, signUp } from './helpers';

const names = async (promise: Promise<{ name: string }[]>) => (await promise).map((p) => p.name);

describe('project management', () => {
  it('creates a project in the database with a slug, description and analysis settings', async () => {
    const { tenant, organization, user } = await signUp('Ada', 'ada@example.com');
    const created = await createProject(tenant, { name: 'Billing API', description: 'Payments', analysisBranch: 'develop', ignoredPaths: ['dist/**'] });

    const row = await db.project.findUniqueOrThrow({ where: { id: created.id } });
    expect(row).toMatchObject({
      organizationId: organization.id,
      name: 'Billing API',
      slug: 'billing-api',
      description: 'Payments',
      status: 'ACTIVE',
      archivedAt: null,
      repositoryId: null,
      analysisBranch: 'develop',
      ignoredPaths: ['dist/**'],
      createdById: user.id,
    });
  });

  it('lists with search, repository filter, status filter and sort order', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    await createProject(tenant, { name: 'Zeta service' });
    await createProject(tenant, { name: 'Alpha web', repositoryUrl: 'https://github.com/acme/alpha' });
    const old = await createProject(tenant, { name: 'Old thing' });
    await archiveProject(tenant, old.id);

    expect(await names(listProjects(tenant))).toEqual(['Alpha web', 'Zeta service']);
    expect(await names(listProjects(tenant, { sort: 'name' }))).toEqual(['Alpha web', 'Zeta service']);
    expect(await names(listProjects(tenant, { query: 'ZETA' }))).toEqual(['Zeta service']);
    expect(await names(listProjects(tenant, { repository: 'linked' }))).toEqual(['Alpha web']);
    expect(await names(listProjects(tenant, { repository: 'unlinked' }))).toEqual(['Zeta service']);
    expect(await names(listProjects(tenant, { status: 'archived' }))).toEqual(['Old thing']);
    expect(await countProjects(tenant)).toEqual({ active: 2, archived: 1 });
  });

  it('sorts by last repository sync with never-synced projects last', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const a = await createProject(tenant, { name: 'A', repositoryUrl: 'https://github.com/acme/a' });
    const b = await createProject(tenant, { name: 'B', repositoryUrl: 'https://github.com/acme/b' });
    await createProject(tenant, { name: 'C' });
    const repositoryOf = async (id: string) => (await db.project.findUniqueOrThrow({ where: { id } })).repositoryId!;
    await db.repository.update({ where: { id: await repositoryOf(a.id) }, data: { lastSyncedAt: new Date('2026-01-01') } });
    await db.repository.update({ where: { id: await repositoryOf(b.id) }, data: { lastSyncedAt: new Date('2026-06-01') } });

    expect(await names(listProjects(tenant, { sort: 'synced' }))).toEqual(['B', 'A', 'C']);
  });

  it('shows the latest analysis only when one really exists', async () => {
    const { tenant, organization } = await signUp('Ada', 'ada@example.com');
    const project = await createProject(tenant, { name: 'Billing' });
    expect((await listProjects(tenant))[0]!.analyses).toEqual([]);

    await db.analysis.create({ data: { organizationId: organization.id, projectId: project.id, number: 1, status: 'FAILED', trigger: 'MANUAL' } });
    expect((await listProjects(tenant))[0]!.analyses).toMatchObject([{ number: 1, status: 'FAILED' }]);
  });

  it('updates name and description and stores analysis settings', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const project = await createProject(tenant, { name: 'Billing', description: 'Old' });

    await updateProject(tenant, project.id, { name: 'Billing v2', description: undefined });
    await updateAnalysisSettings(tenant, project.id, { analysisBranch: 'release/1.x', ignoredPaths: ['vendor/**', 'dist/**'] });

    expect(await getProject(tenant, project.id)).toMatchObject({ name: 'Billing v2', description: null, analysisBranch: 'release/1.x', ignoredPaths: ['vendor/**', 'dist/**'] });
  });

  it('archives and restores, keeping status and archivedAt in step', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const project = await createProject(tenant, { name: 'Billing' });

    await archiveProject(tenant, project.id);
    const archived = await getProject(tenant, project.id);
    expect(archived.status).toBe('ARCHIVED');
    expect(archived.archivedAt).toBeInstanceOf(Date);
    await expect(archiveProject(tenant, project.id)).rejects.toMatchObject({ code: 'CONFLICT' });

    await restoreProject(tenant, project.id);
    expect(await getProject(tenant, project.id)).toMatchObject({ status: 'ACTIVE', archivedAt: null });
  });

  it('rejects a second active project with the same name in the organization, ignoring case', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const first = await createProject(tenant, { name: 'Billing API' });
    const other = await createProject(tenant, { name: 'Search' });

    await expect(createProject(tenant, { name: 'billing api' })).rejects.toMatchObject({ code: 'CONFLICT', field: 'name' });
    await expect(updateProject(tenant, other.id, { name: 'BILLING API', description: undefined })).rejects.toMatchObject({ code: 'CONFLICT', field: 'name' });
    // Renaming a project to its own name is not a collision.
    await expect(updateProject(tenant, first.id, { name: 'Billing API', description: 'x' })).resolves.toBeTruthy();
    expect(await db.project.count()).toBe(2);
  });

  it('lets an archived name be reused with a distinct slug, and blocks restoring into a collision', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const first = await createProject(tenant, { name: 'Billing' });
    await archiveProject(tenant, first.id);

    const second = await createProject(tenant, { name: 'Billing' });
    expect(second.slug).toMatch(/^billing-[a-z0-9]{4}$/);
    await expect(restoreProject(tenant, first.id)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('allows the same project name in different organizations', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    const bob = await signUp('Bob', 'bob@example.com');
    await createProject(ada.tenant, { name: 'Billing' });
    await expect(createProject(bob.tenant, { name: 'Billing' })).resolves.toMatchObject({ slug: 'billing' });
  });

  it('hides projects of other organizations from every read and write', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    const bob = await signUp('Bob', 'bob@example.com');
    const project = await createProject(ada.tenant, { name: 'Secret' });

    expect(await listProjects(bob.tenant)).toEqual([]);
    const notFound = { code: 'NOT_FOUND' };
    await expect(getProject(bob.tenant, project.id)).rejects.toMatchObject(notFound);
    await expect(updateProject(bob.tenant, project.id, { name: 'Mine now', description: undefined })).rejects.toMatchObject(notFound);
    await expect(updateAnalysisSettings(bob.tenant, project.id, { analysisBranch: 'x', ignoredPaths: [] })).rejects.toMatchObject(notFound);
    await expect(archiveProject(bob.tenant, project.id)).rejects.toMatchObject(notFound);
    await expect(deleteProject(bob.tenant, project.id)).rejects.toMatchObject(notFound);
    expect(await getProject(ada.tenant, project.id)).toMatchObject({ name: 'Secret', status: 'ACTIVE' });
  });

  it('enforces organization roles: members edit, only owners and admins archive or delete', async () => {
    const owner = await signUp('Ada', 'ada@example.com');
    const bob = await signUp('Bob', 'bob@example.com');
    const carol = await signUp('Carol', 'carol@example.com');
    const member = (await addMember(owner.organization.id, bob.user.id, 'MEMBER')).tenant;
    const admin = (await addMember(owner.organization.id, carol.user.id, 'ADMIN')).tenant;
    const project = await createProject(member, { name: 'Billing' });

    await expect(updateProject(member, project.id, { name: 'Billing 2', description: undefined })).resolves.toBeTruthy();
    await expect(archiveProject(member, project.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(deleteProject(member, project.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(archiveProject(admin, project.id)).resolves.toBeTruthy();
    await expect(deleteProject(admin, project.id)).resolves.toBeUndefined();
  });

  it('refuses a user who is not a member of the organization', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    const mallory = await signUp('Mallory', 'mallory@example.com');
    const project = await createProject(ada.tenant, { name: 'Billing' });
    // A forged context naming Ada's organization still fails: the role comes from a membership lookup.
    const { requireMembership } = await import('@/server/authz/context');
    await expect(requireMembership(db, mallory.user.id, ada.organization.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await getProject(ada.tenant, project.id)).toBeTruthy();
  });

  it('deletes a project together with its repository row', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const project = await createProject(tenant, { name: 'Billing', repositoryUrl: 'https://github.com/acme/billing' });
    await deleteProject(tenant, project.id);
    expect(await db.project.count()).toBe(0);
    expect(await db.repository.count()).toBe(0);
  });

  it('does not let two projects reference the same repository URL', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    await createProject(tenant, { name: 'One', repositoryUrl: 'https://github.com/acme/billing' });
    await expect(createProject(tenant, { name: 'Two', repositoryUrl: 'https://github.com/acme/billing' })).rejects.toMatchObject({ code: 'CONFLICT', field: 'repository' });
    expect(await db.project.count()).toBe(1);
  });
});

describe('project input validation', () => {
  it('rejects bad names, branches and ignored paths with field messages', () => {
    const issues = (input: unknown) => {
      const result = createProjectSchema.safeParse(input);
      return result.success ? [] : result.error.issues.map((i) => String(i.path[0]));
    };
    expect(issues({ name: 'x' })).toEqual(['name']);
    expect(issues({ name: 'Valid', description: 'a'.repeat(501) })).toEqual(['description']);
    expect(issues({ name: 'Valid', repositoryUrl: 'http://insecure.example/x/y' })).toEqual(['repositoryUrl']);
    expect(issues({ name: 'Valid', analysisBranch: 'bad branch name' })).toEqual(['analysisBranch']);
    expect(issues({ name: 'Valid', analysisBranch: '../etc' })).toEqual(['analysisBranch']);
    expect(issues({ name: 'Valid', githubRepository: { connectionId: 'c1', repositoryId: 'not-a-number' } })).toEqual(['githubRepository']);
    expect(issues({ name: 'Valid', ignoredPaths: Array.from({ length: 51 }, (_, i) => `p${i}/**`).join('\n') })).toEqual(['ignoredPaths']);
  });

  it('normalizes ignored paths: trims, drops blanks and duplicates', () => {
    expect(analysisSettingsSchema.parse({ analysisBranch: ' release/1.x ', ignoredPaths: ' dist/** \n\nnode_modules/**\ndist/**\n' })).toEqual({
      analysisBranch: 'release/1.x',
      ignoredPaths: ['dist/**', 'node_modules/**'],
    });
    expect(analysisSettingsSchema.parse({})).toEqual({ analysisBranch: undefined, ignoredPaths: [] });
  });
});
