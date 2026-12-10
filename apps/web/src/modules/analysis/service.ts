import 'server-only';

import { Prisma } from '@cdr/db';
import type { AnalysisStatus } from '@cdr/db/enums';
import { RUN_PHASES, TERMINAL_RUN_STATUSES } from '@cdr/shared/domain';

import { isValidBranchName } from '@/server/analysis/branch';
import { analysisConfig } from '@/server/analysis/config';
import { dispatchAnalysisWorker } from '@/server/analysis/dispatch';
import { ANALYSIS_ERROR_MESSAGE } from '@/server/analysis/errors';
import { enqueueAnalysisJob } from '@/server/analysis/queue';
import { transitionAnalysis } from '@/server/analysis/status';
import { assertCan, type TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { AppError, conflict, notFound } from '@/server/errors';
import type { FileFilter } from './schemas';
import { tenantService } from '@/server/tenant-scope';

/*
 * Analyses of an organization: start, cancel, retry and read. Every query is scoped by
 * `ctx.organizationId`; an analysis of another organization is "not found". Starting an analysis
 * only records it and queues a job — the work itself happens in the worker process.
 */

const ACTIVE_STATUSES: AnalysisStatus[] = [...RUN_PHASES];
const RETRYABLE_STATUSES: AnalysisStatus[] = ['FAILED', 'TIMED_OUT', 'CANCELLED'];
export const FILES_PAGE_SIZE = 50;

export const isActiveStatus = (status: AnalysisStatus) => ACTIVE_STATUSES.includes(status);
export const isRetryableStatus = (status: AnalysisStatus) => RETRYABLE_STATUSES.includes(status);

type StartOptions = { branch?: string | null | undefined; retryOfId?: string };

/**
 * Records a new analysis of a project and queues its job. One project has at most one analysis in
 * progress: a second start is refused while the first is queued or running.
 */
export const startAnalysis = tenantService(
async function startAnalysis(ctx: TenantContext, projectId: string, options: StartOptions = {}) {
  assertCan(ctx, 'analysis:run');
  const project = await db.project.findFirst({
    where: { id: projectId, organizationId: ctx.organizationId },
    select: {
      id: true,
      archivedAt: true,
      analysisBranch: true,
      repository: { select: { id: true, provider: true, fullName: true, connectionId: true, accessRevokedAt: true, connection: { select: { status: true } } } },
    },
  });
  if (!project) throw notFound('Project not found.');
  if (project.archivedAt) throw conflict('Restore the project before starting an analysis.');
  const repository = project.repository;
  if (!repository) throw conflict('Link a repository to this project before starting an analysis.');
  if (repository.provider !== 'GITHUB') throw conflict(ANALYSIS_ERROR_MESSAGE.UNSUPPORTED_PROVIDER);
  if (repository.accessRevokedAt || (repository.connection && repository.connection.status !== 'ACTIVE')) throw conflict(ANALYSIS_ERROR_MESSAGE.CONNECTION_INACTIVE);

  const branch = options.branch?.trim() || project.analysisBranch || null;
  if (branch !== null && !isValidBranchName(branch)) throw new AppError('INVALID', 'Enter a valid branch name.', undefined, 'branch');

  const { maxAttempts } = analysisConfig();
  const started = await db.$transaction(async (tx) => {
    // Serializes concurrent starts for one project, so the check below cannot race.
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`analysis:${project.id}`}))`);
    const running = await tx.analysis.findFirst({ where: { projectId: project.id, status: { in: ACTIVE_STATUSES } }, select: { id: true } });
    if (running) throw conflict('An analysis of this project is already in progress.');

    const last = await tx.analysis.aggregate({ where: { projectId: project.id }, _max: { number: true } });
    const analysis = await tx.analysis.create({
      data: {
        organizationId: ctx.organizationId,
        projectId: project.id,
        repositoryId: repository.id,
        repositoryFullName: repository.fullName,
        number: (last._max.number ?? 0) + 1,
        status: 'PENDING',
        trigger: 'MANUAL',
        triggeredById: ctx.userId,
        branch,
        retryOfId: options.retryOfId ?? null,
      },
      select: { id: true, number: true, projectId: true },
    });
    await enqueueAnalysisJob(tx, analysis.id, maxAttempts);
    await transitionAnalysis(tx, analysis.id, 'QUEUED');
    return analysis;
  });
  await dispatchAnalysisWorker();
  return started;
}
);

async function requireAnalysis(ctx: TenantContext, analysisId: string) {
  const analysis = await db.analysis.findFirst({
    where: { id: analysisId, organizationId: ctx.organizationId },
    select: { id: true, projectId: true, status: true, branch: true, number: true },
  });
  if (!analysis) throw notFound('Analysis not found.');
  return analysis;
}

/**
 * Cancels an analysis. One that is still queued (or whose worker has died) is cancelled at once;
 * a running one is flagged and its worker stops at the next checkpoint.
 */
export const cancelAnalysis = tenantService(
async function cancelAnalysis(ctx: TenantContext, analysisId: string): Promise<{ projectId: string; state: 'CANCELLED' | 'CANCELLING' }> {
  assertCan(ctx, 'analysis:run');
  const analysis = await requireAnalysis(ctx, analysisId);
  if (!isActiveStatus(analysis.status)) throw conflict('This analysis has already finished.');
  const { staleLockMs } = analysisConfig();

  const state = await db.$transaction(async (tx) => {
    const [job] = await tx.$queryRaw<{ id: string; status: string; stale: boolean }[]>(Prisma.sql`
      SELECT id, status::text, (locked_at IS NULL OR locked_at < now() - make_interval(secs => ${staleLockMs / 1000})) AS stale
      FROM analysis_jobs WHERE analysis_id = ${analysis.id} FOR UPDATE`);
    const now = new Date();
    if (!job || job.status === 'QUEUED' || (job.status === 'RUNNING' && job.stale)) {
      if (job) await tx.analysisJob.update({ where: { id: job.id }, data: { status: 'CANCELLED', completedAt: now, lockedAt: null, lockedBy: null, lastError: 'Cancelled by a user.' } });
      const cancelled = await transitionAnalysis(tx, analysis.id, 'CANCELLED', { cancelRequestedAt: now, finishedAt: now });
      if (cancelled) return 'CANCELLED' as const;
    }
    const flagged = await tx.analysis.updateMany({ where: { id: analysis.id, status: { in: ACTIVE_STATUSES } }, data: { cancelRequestedAt: now } });
    if (flagged.count === 0) throw conflict('This analysis has already finished.');
    return 'CANCELLING' as const;
  });
  return { projectId: analysis.projectId, state };
}
);

/** Starts a new analysis with the settings of one that failed, timed out or was cancelled. */
export const retryAnalysis = tenantService(
async function retryAnalysis(ctx: TenantContext, analysisId: string) {
  assertCan(ctx, 'analysis:run');
  const analysis = await requireAnalysis(ctx, analysisId);
  if (!isRetryableStatus(analysis.status)) throw conflict('Only failed, timed out or cancelled analyses can be retried.');
  return startAnalysis(ctx, analysis.projectId, { branch: analysis.branch, retryOfId: analysis.id });
}
);

/** One analysis with its summary — the detail view and the status endpoint read this. */
export const getAnalysis = tenantService(
async function getAnalysis(ctx: TenantContext, analysisId: string) {
  assertCan(ctx, 'project:read');
  const analysis = await db.analysis.findFirst({
    where: { id: analysisId, organizationId: ctx.organizationId },
    select: {
      id: true,
      number: true,
      status: true,
      trigger: true,
      branch: true,
      commitSha: true,
      repositoryFullName: true,
      totalFiles: true,
      filesAnalyzed: true,
      skippedFiles: true,
      failedFiles: true,
      linesOfCode: true,
      errorCode: true,
      errorMessage: true,
      cancelRequestedAt: true,
      queuedAt: true,
      startedAt: true,
      finishedAt: true,
      durationMs: true,
      project: { select: { id: true, name: true, archivedAt: true } },
      triggeredBy: { select: { name: true } },
      retryOf: { select: { id: true, number: true } },
      job: { select: { status: true, attempts: true, maxAttempts: true, runAfter: true } },
      summary: true,
    },
  });
  if (!analysis) throw notFound('Analysis not found.');
  return analysis;
}
);

export type AnalysisDetail = Awaited<ReturnType<typeof getAnalysis>>;

/** Live progress of an analysis, straight from what the worker has recorded. */
export const getAnalysisProgress = tenantService(
async function getAnalysisProgress(ctx: TenantContext, analysisId: string) {
  const a = await getAnalysis(ctx, analysisId);
  return {
    id: a.id,
    number: a.number,
    projectId: a.project.id,
    status: a.status,
    active: isActiveStatus(a.status),
    cancelRequested: a.cancelRequestedAt !== null,
    branch: a.branch,
    commitSha: a.commitSha,
    totalFiles: a.totalFiles,
    analyzedFiles: a.filesAnalyzed,
    skippedFiles: a.skippedFiles,
    failedFiles: a.failedFiles,
    queuedAt: a.queuedAt,
    startedAt: a.startedAt,
    finishedAt: a.finishedAt,
    elapsedMs: a.durationMs ?? (a.startedAt ? Math.max(0, (a.finishedAt ?? new Date()).getTime() - a.startedAt.getTime()) : null),
    attempt: a.job ? { number: a.job.attempts, max: a.job.maxAttempts } : null,
    error: a.errorCode ? { code: a.errorCode, message: a.errorMessage } : null,
  };
}
);

const FILTER_STATUS = { parsed: 'PARSED', skipped: 'SKIPPED', failed: 'FAILED' } as const;

/** Files of an analysis, a page at a time. The analysis is checked against the organization first. */
export const listAnalysisFiles = tenantService(
async function listAnalysisFiles(ctx: TenantContext, analysisId: string, options: { page?: number; filter?: FileFilter; query?: string | undefined } = {}) {
  assertCan(ctx, 'project:read');
  await requireAnalysis(ctx, analysisId);
  const filter = options.filter ?? 'all';
  const query = options.query?.trim().slice(0, 200);
  const where: Prisma.AnalysisFileWhereInput = {
    analysisId,
    ...(filter === 'all' ? {} : { parserStatus: FILTER_STATUS[filter] }),
    ...(query ? { filePath: { contains: query, mode: 'insensitive' } } : {}),
  };
  const total = await db.analysisFile.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / FILES_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(options.page ?? 1) || 1), pageCount);
  const files = await db.analysisFile.findMany({
    where,
    select: {
      id: true,
      filePath: true,
      language: true,
      parserStatus: true,
      skipReason: true,
      fileSize: true,
      totalLines: true,
      codeLines: true,
      functionCount: true,
      classCount: true,
      maxComplexity: true,
      averageComplexity: true,
      maxFunctionLength: true,
      maxNestingDepth: true,
      maxParameterCount: true,
      errorMessage: true,
    },
    // Parsed files lead with the most complex; everything else is alphabetical.
    orderBy: filter === 'parsed' ? [{ maxComplexity: { sort: 'desc', nulls: 'last' } }, { filePath: 'asc' }] : [{ filePath: 'asc' }],
    skip: (page - 1) * FILES_PAGE_SIZE,
    take: FILES_PAGE_SIZE,
  });
  return { files, total, page, pageCount };
}
);

export type AnalysisActivity = {
  /** Analyses of active projects, in any status. */
  total: number;
  completed: number;
  failed: number;
  inProgress: number;
  latest: { id: string; number: number; status: AnalysisStatus; projectId: string; projectName: string; at: Date } | null;
  /** Files parsed and code lines counted by the latest completed analysis of each active project. */
  analyzedFiles: number;
  codeLines: number;
  analyzedProjects: number;
};

/** Analysis figures for the dashboard, from recorded analyses only. */
export const getAnalysisActivity = tenantService(
async function getAnalysisActivity(ctx: TenantContext): Promise<AnalysisActivity> {
  assertCan(ctx, 'project:read');
  const scope = { organizationId: ctx.organizationId, project: { archivedAt: null } };
  const [groups, latest, current] = await Promise.all([
    db.analysis.groupBy({ by: ['status'], where: scope, _count: { _all: true } }),
    db.analysis.findFirst({
      where: scope,
      select: { id: true, number: true, status: true, queuedAt: true, finishedAt: true, project: { select: { id: true, name: true } } },
      orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }],
    }),
    db.$queryRaw<{ files: number; lines: number; projects: number }[]>(Prisma.sql`
      SELECT COALESCE(SUM(c.files_analyzed), 0)::int AS files, COALESCE(SUM(c.lines_of_code), 0)::int AS lines, COUNT(*)::int AS projects
      FROM (
        SELECT DISTINCT ON (a.project_id) a.files_analyzed, a.lines_of_code
        FROM analyses a JOIN projects p ON p.id = a.project_id AND p.archived_at IS NULL
        WHERE a.organization_id = ${ctx.organizationId} AND a.status = 'COMPLETED' AND a.finished_at IS NOT NULL
        ORDER BY a.project_id, a.finished_at DESC, a.id DESC
      ) c`),
  ]);
  const count = (statuses: readonly AnalysisStatus[]) => groups.filter((g) => statuses.includes(g.status)).reduce((sum, g) => sum + g._count._all, 0);
  return {
    total: groups.reduce((sum, g) => sum + g._count._all, 0),
    completed: count(['COMPLETED']),
    failed: count(['FAILED', 'TIMED_OUT']),
    inProgress: count(ACTIVE_STATUSES),
    latest: latest ? { id: latest.id, number: latest.number, status: latest.status, projectId: latest.project.id, projectName: latest.project.name, at: latest.finishedAt ?? latest.queuedAt } : null,
    analyzedFiles: current[0]?.files ?? 0,
    codeLines: current[0]?.lines ?? 0,
    analyzedProjects: current[0]?.projects ?? 0,
  };
}
);

export { TERMINAL_RUN_STATUSES };
