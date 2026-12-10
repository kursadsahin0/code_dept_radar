import 'server-only';

import type { Prisma } from '@cdr/db';

import { randomSuffix, slugify } from '@/lib/slug';
import { toAppError, type SyncErrorCode } from '@/modules/github/errors';
import { fetchGitHubRepository, repositoryFields } from '@/modules/github/service';
import { assertCan, type TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { AppError, conflict, invalid, isUniqueViolation, notFound } from '@/server/errors';
import { GitHubError, type GitHubRepository } from '@/server/github/types';
import {
  parseRepositoryUrl,
  type AnalysisSettingsData,
  type CreateProjectData,
  type GitHubRepositoryRef,
  type ProjectSort,
  type RepositoryFilter,
  type StatusFilter,
  type UpdateProjectData,
} from './schemas';
import { deleteProjectReportFiles } from '@/modules/reports/service';
import { tenantService } from '@/server/tenant-scope';

/** Every query below is scoped by `ctx.organizationId`, derived server-side from the session. */

type Tx = Prisma.TransactionClient;

/** A synchronization that never finished (crashed process) stops blocking new ones after this long. */
const SYNC_STALE_MS = 2 * 60_000;

const REPOSITORY_SELECT = {
  id: true,
  provider: true,
  connectionId: true,
  owner: true,
  name: true,
  fullName: true,
  description: true,
  url: true,
  defaultBranch: true,
  visibility: true,
  primaryLanguage: true,
  syncStatus: true,
  syncError: true,
  lastSyncedAt: true,
  accessRevokedAt: true,
} as const;

export type ListProjectsOptions = {
  query?: string | undefined;
  sort?: ProjectSort | undefined;
  repository?: RepositoryFilter | undefined;
  status?: StatusFilter | undefined;
};

export const listProjects = tenantService(
async function listProjects(ctx: TenantContext, options: ListProjectsOptions = {}) {
  assertCan(ctx, 'project:read');
  const orderBy: Prisma.ProjectOrderByWithRelationInput[] =
    options.sort === 'name'
      ? [{ name: 'asc' }]
      : options.sort === 'synced'
        ? [{ repository: { lastSyncedAt: { sort: 'desc', nulls: 'last' } } }, { createdAt: 'desc' }]
        : [{ createdAt: 'desc' }];
  return db.project.findMany({
    where: {
      organizationId: ctx.organizationId,
      archivedAt: options.status === 'archived' ? { not: null } : null,
      ...(options.query ? { name: { contains: options.query, mode: 'insensitive' as const } } : {}),
      ...(options.repository === 'linked' ? { repositoryId: { not: null } } : options.repository === 'unlinked' ? { repositoryId: null } : {}),
    },
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      status: true,
      createdAt: true,
      archivedAt: true,
      repository: { select: REPOSITORY_SELECT },
      createdBy: { select: { name: true } },
      // The latest analysis, if one was ever recorded. Nothing is shown when there is none.
      analyses: { select: { id: true, number: true, status: true, queuedAt: true }, orderBy: { queuedAt: 'desc' }, take: 1 },
      _count: { select: { analyses: true } },
    },
    orderBy,
  });
}
);

export type ProjectListItem = Awaited<ReturnType<typeof listProjects>>[number];

/** Project counts for the list page, so an empty filter result can be told apart from "no projects". */
export const countProjects = tenantService(
async function countProjects(ctx: TenantContext) {
  assertCan(ctx, 'project:read');
  const [active, archived] = await Promise.all([
    db.project.count({ where: { organizationId: ctx.organizationId, archivedAt: null } }),
    db.project.count({ where: { organizationId: ctx.organizationId, archivedAt: { not: null } } }),
  ]);
  return { active, archived };
}
);

export const getProject = tenantService(
async function getProject(ctx: TenantContext, projectId: string) {
  assertCan(ctx, 'project:read');
  const project = await db.project.findFirst({
    where: { id: projectId, organizationId: ctx.organizationId },
    include: { repository: { select: REPOSITORY_SELECT }, createdBy: { select: { name: true } } },
  });
  if (!project) throw notFound('Project not found.');
  return project;
}
);

export type ProjectDetail = Awaited<ReturnType<typeof getProject>>;

/** Two active projects of one organization may not share a name (compared case-insensitively). */
async function assertNameAvailable(tx: Tx, ctx: TenantContext, name: string, exceptProjectId?: string) {
  const taken = await tx.project.findFirst({
    where: {
      organizationId: ctx.organizationId,
      archivedAt: null,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptProjectId ? { id: { not: exceptProjectId } } : {}),
    },
    select: { id: true },
  });
  if (taken) throw conflict('A project with this name already exists in this organization.', undefined, 'name');
}

const alreadyLinked = (projectName: string) => conflict('This repository is already linked to the project “{name}”.', { name: projectName }, 'repository');

/**
 * Saves a repository that GitHub just confirmed as readable and returns its row id. A repository
 * belongs to at most one project: linking fails if another project already has it.
 */
async function saveGitHubRepository(tx: Tx, ctx: TenantContext, connectionId: string, repository: GitHubRepository, forProjectId: string | null) {
  // The same repository may exist as a row from an earlier link (matched by GitHub id) or as a
  // URL-only reference (matched by name).
  const rows = await tx.repository.findMany({
    where: { organizationId: ctx.organizationId, provider: 'GITHUB', OR: [{ externalId: repository.id }, { fullName: repository.fullName }] },
    select: { id: true, externalId: true, project: { select: { id: true, name: true } } },
  });
  const owner = rows.find((row) => row.project && row.project.id !== forProjectId);
  if (owner?.project) throw alreadyLinked(owner.project.name);

  const keep = rows.find((row) => row.project) ?? rows.find((row) => row.externalId === repository.id) ?? rows[0];
  const stale = rows.filter((row) => row.id !== keep?.id).map((row) => row.id);
  if (stale.length) await tx.repository.deleteMany({ where: { id: { in: stale }, organizationId: ctx.organizationId } });

  const data = { ...repositoryFields(repository), provider: 'GITHUB' as const, connectionId, syncStatus: 'SYNCED' as const, syncError: null, lastSyncedAt: new Date(), accessRevokedAt: null };
  if (keep) {
    await tx.repository.update({ where: { id: keep.id }, data });
    return keep.id;
  }
  return (await tx.repository.create({ data: { ...data, organizationId: ctx.organizationId }, select: { id: true } })).id;
}

/** Records a repository URL as a reference. Nothing is verified and no access exists. */
async function saveRepositoryReference(tx: Tx, ctx: TenantContext, url: string) {
  const { provider, fullName, owner, name } = parseRepositoryUrl(url);
  const existing = await tx.repository.findUnique({
    where: { organizationId_provider_fullName: { organizationId: ctx.organizationId, provider, fullName } },
    select: { id: true, project: { select: { name: true } } },
  });
  if (existing?.project) throw alreadyLinked(existing.project.name);
  if (existing) return existing.id;
  return (await tx.repository.create({ data: { organizationId: ctx.organizationId, provider, fullName, owner, name, url }, select: { id: true } })).id;
}

/** Reads a repository through the organization's GitHub connection, as a user-safe error on failure. */
async function verifyGitHubRepository(ctx: TenantContext, ref: GitHubRepositoryRef): Promise<GitHubRepository> {
  try {
    return await fetchGitHubRepository(ctx, ref.connectionId, ref.repositoryId);
  } catch (error) {
    throw toAppError(error);
  }
}

/** Parsed `createProjectSchema` output; the analysis settings are optional for server-side callers. */
export type CreateProjectArgs = Pick<CreateProjectData, 'name'> & Partial<Omit<CreateProjectData, 'name'>>;

export const createProject = tenantService(
async function createProject(ctx: TenantContext, input: CreateProjectArgs) {
  assertCan(ctx, 'project:create');
  const base = slugify(input.name);
  // GitHub is asked before the transaction starts, so no database transaction waits on the network.
  const githubRepository = input.githubRepository ? await verifyGitHubRepository(ctx, input.githubRepository) : null;

  try {
    return await db.$transaction(async (tx) => {
      await assertNameAvailable(tx, ctx, input.name);

      let repositoryId: string | null = null;
      if (githubRepository && input.githubRepository) repositoryId = await saveGitHubRepository(tx, ctx, input.githubRepository.connectionId, githubRepository, null);
      else if (input.repositoryUrl) repositoryId = await saveRepositoryReference(tx, ctx, input.repositoryUrl);

      // The slug only has to be unique; a taken one (e.g. by an archived project) gets a suffix.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const slug = attempt === 0 ? base : `${base}-${randomSuffix(4)}`;
        const taken = await tx.project.findUnique({ where: { organizationId_slug: { organizationId: ctx.organizationId, slug } }, select: { id: true } });
        if (taken) continue;
        return tx.project.create({
          data: {
            organizationId: ctx.organizationId,
            name: input.name,
            slug,
            description: input.description ?? null,
            repositoryId,
            analysisBranch: input.analysisBranch ?? null,
            ignoredPaths: input.ignoredPaths ?? [],
            createdById: ctx.userId,
          },
          select: { id: true, name: true, slug: true },
        });
      }
      throw conflict('Could not create a unique project slug. Try a different name.', undefined, 'name');
    });
  } catch (error) {
    // Lost a race with a concurrent request for the same slug or repository.
    if (isUniqueViolation(error)) throw conflict('A project with this name or repository was just created. Reload and try again.');
    throw error;
  }
}
);

async function requireProject(tx: Tx | typeof db, ctx: TenantContext, projectId: string) {
  const project = await tx.project.findFirst({
    where: { id: projectId, organizationId: ctx.organizationId },
    select: { id: true, name: true, archivedAt: true, repositoryId: true },
  });
  if (!project) throw notFound('Project not found.');
  return project;
}

export const updateProject = tenantService(
async function updateProject(ctx: TenantContext, projectId: string, input: UpdateProjectData) {
  assertCan(ctx, 'project:update');
  return db.$transaction(async (tx) => {
    const project = await requireProject(tx, ctx, projectId);
    if (!project.archivedAt) await assertNameAvailable(tx, ctx, input.name, project.id);
    return tx.project.update({ where: { id: project.id }, data: { name: input.name, description: input.description ?? null }, select: { id: true, name: true } });
  });
}
);

/** Read by the analysis worker when the next analysis starts. Saving these starts nothing. */
export const updateAnalysisSettings = tenantService(
async function updateAnalysisSettings(ctx: TenantContext, projectId: string, input: AnalysisSettingsData) {
  assertCan(ctx, 'project:update');
  const project = await requireProject(db, ctx, projectId);
  await db.project.update({ where: { id: project.id }, data: { analysisBranch: input.analysisBranch ?? null, ignoredPaths: input.ignoredPaths } });
}
);

export const archiveProject = tenantService(
async function archiveProject(ctx: TenantContext, projectId: string) {
  assertCan(ctx, 'project:archive');
  const project = await requireProject(db, ctx, projectId);
  if (project.archivedAt) throw conflict('This project is already archived.');
  await db.project.update({ where: { id: project.id }, data: { status: 'ARCHIVED', archivedAt: new Date() } });
  return project;
}
);

export const restoreProject = tenantService(
async function restoreProject(ctx: TenantContext, projectId: string) {
  assertCan(ctx, 'project:archive');
  return db.$transaction(async (tx) => {
    const project = await requireProject(tx, ctx, projectId);
    if (!project.archivedAt) throw conflict('This project is not archived.');
    const taken = await tx.project.findFirst({
      where: { organizationId: ctx.organizationId, archivedAt: null, name: { equals: project.name, mode: 'insensitive' }, id: { not: project.id } },
      select: { id: true },
    });
    if (taken) throw conflict('An active project already uses this name. Rename one of them before restoring.');
    await tx.project.update({ where: { id: project.id }, data: { status: 'ACTIVE', archivedAt: null } });
    return project;
  });
}
);

export const deleteProject = tenantService(
async function deleteProject(ctx: TenantContext, projectId: string) {
  assertCan(ctx, 'project:delete');
  await requireProject(db, ctx, projectId);
  // Report files live outside the database; the rows go with the project (cascade).
  await deleteProjectReportFiles(ctx.organizationId, projectId);
  await db.$transaction(async (tx) => {
    const project = await requireProject(tx, ctx, projectId);
    await tx.project.delete({ where: { id: project.id } });
    // A repository row exists only for its project.
    if (project.repositoryId) await tx.repository.deleteMany({ where: { id: project.repositoryId, organizationId: ctx.organizationId } });
  });
}
);

/** Links a repository from a GitHub connection, replacing the project's current repository. */
export const linkRepository = tenantService(
async function linkRepository(ctx: TenantContext, projectId: string, ref: GitHubRepositoryRef) {
  assertCan(ctx, 'project:update');
  await requireProject(db, ctx, projectId);
  const repository = await verifyGitHubRepository(ctx, ref);
  try {
    return await db.$transaction(async (tx) => {
      const project = await requireProject(tx, ctx, projectId);
      const repositoryId = await saveGitHubRepository(tx, ctx, ref.connectionId, repository, project.id);
      await tx.project.update({ where: { id: project.id }, data: { repositoryId } });
      if (project.repositoryId && project.repositoryId !== repositoryId) {
        await tx.repository.deleteMany({ where: { id: project.repositoryId, organizationId: ctx.organizationId } });
      }
      return { fullName: repository.fullName };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict('This repository was just linked to another project. Reload and try again.');
    throw error;
  }
}
);

/** Removes the link. Access on GitHub is unchanged; revoke it under Settings → Integrations. */
export const unlinkRepository = tenantService(
async function unlinkRepository(ctx: TenantContext, projectId: string) {
  assertCan(ctx, 'project:update');
  await db.$transaction(async (tx) => {
    const project = await requireProject(tx, ctx, projectId);
    if (!project.repositoryId) throw conflict('This project has no linked repository.');
    await tx.project.update({ where: { id: project.id }, data: { repositoryId: null } });
    await tx.repository.deleteMany({ where: { id: project.repositoryId, organizationId: ctx.organizationId } });
  });
}
);

/**
 * Refreshes repository metadata (name, description, default branch, visibility, language) from
 * GitHub. Metadata only: no source file is downloaded, read or executed.
 */
export const syncRepository = tenantService(
async function syncRepository(ctx: TenantContext, projectId: string) {
  assertCan(ctx, 'project:update');
  const project = await requireProject(db, ctx, projectId);
  const repository = project.repositoryId
    ? await db.repository.findFirst({ where: { id: project.repositoryId, organizationId: ctx.organizationId }, select: { id: true, connectionId: true, externalId: true } })
    : null;
  if (!repository) throw conflict('This project has no linked repository.');
  if (!repository.connectionId || !repository.externalId) throw invalid('This repository is not connected through GitHub, so it cannot be synchronized. Link it from a GitHub connection.');

  // Claim the row: only one synchronization runs at a time.
  const claimed = await db.repository.updateMany({
    where: { id: repository.id, OR: [{ syncStatus: { not: 'SYNCING' } }, { updatedAt: { lt: new Date(Date.now() - SYNC_STALE_MS) } }] },
    data: { syncStatus: 'SYNCING' },
  });
  if (claimed.count === 0) throw conflict('A synchronization is already running for this repository.');

  const fail = async (code: SyncErrorCode, revoked = false) => {
    await db.repository.update({ where: { id: repository.id }, data: { syncStatus: 'FAILED', syncError: code, ...(revoked ? { accessRevokedAt: new Date() } : {}) } });
  };

  let metadata: GitHubRepository;
  try {
    metadata = await fetchGitHubRepository(ctx, repository.connectionId, repository.externalId);
  } catch (error) {
    if (error instanceof GitHubError) await fail(error.kind, error.kind === 'not_found');
    else if (error instanceof AppError && error.code === 'CONFLICT') await fail('connection_inactive');
    else await fail('unexpected');
    throw toAppError(error);
  }

  try {
    await db.$transaction(async (tx) => {
      // A renamed repository may now carry the name of an unlinked reference row: that row gives way.
      await tx.repository.deleteMany({
        where: { organizationId: ctx.organizationId, provider: 'GITHUB', fullName: metadata.fullName, id: { not: repository.id }, project: { is: null } },
      });
      await tx.repository.update({
        where: { id: repository.id },
        data: { ...repositoryFields(metadata), syncStatus: 'SYNCED', syncError: null, lastSyncedAt: new Date(), accessRevokedAt: null },
      });
    });
  } catch (error) {
    await fail('unexpected');
    throw error;
  }
  return { fullName: metadata.fullName };
}
);
