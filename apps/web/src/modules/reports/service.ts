import 'server-only';

import { Prisma } from '@cdr/db';

import { assertCan, type TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { conflict, forbidden, invalid, isUniqueViolation, notFound, unavailable } from '@/server/errors';
import { enforceRateLimit, LIMITS } from '@/server/rate-limit';
import { reportConfig, storageStatus } from '@/server/reports/config';
import { expireReports } from '@/server/reports/runner';
import { reportStorage } from '@/server/reports/storage';
import { ReportError, resolveSources } from './data';
import type { ReportSummary } from './document';
import { ACTIVE_REPORT_STATUSES, createReportSchema, listReportsSchema, REPORT_ERROR_MESSAGE, REPORT_SPEC, REPORTS_PAGE_SIZE, type CsvDataset, type ReportParameters } from './schemas';
import { tenantService } from '@/server/tenant-scope';

/*
 * Reports of a project (docs/P11_REPORTS_EXPORT.md). Every function authorizes the caller and
 * scopes every query by the caller's organization: a report of another organization answers 404,
 * like a missing one. Storage keys never leave this module.
 */

const LIST_SELECT = {
  id: true,
  projectId: true,
  title: true,
  type: true,
  format: true,
  status: true,
  progress: true,
  stage: true,
  fileSize: true,
  errorCode: true,
  errorMessage: true,
  attempts: true,
  maxAttempts: true,
  createdAt: true,
  completedAt: true,
  expiresAt: true,
  createdById: true,
  createdBy: { select: { name: true } },
} satisfies Prisma.ReportSelect;

type Row = Prisma.ReportGetPayload<{ select: typeof LIST_SELECT }>;

function canDelete(ctx: TenantContext, report: { createdById: string | null }) {
  return ctx.role !== 'MEMBER' || report.createdById === ctx.userId;
}

/** A report as the interface sees it. `downloadable` is what enables the download button. */
function present(ctx: TenantContext, row: Row, now: Date) {
  const expired = row.status === 'EXPIRED' || (row.status === 'COMPLETED' && row.expiresAt !== null && row.expiresAt <= now);
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    type: row.type,
    format: row.format,
    status: expired ? ('EXPIRED' as const) : row.status,
    progress: row.progress,
    stage: row.stage,
    fileSize: row.fileSize,
    error: row.errorCode ? { code: row.errorCode, message: row.errorMessage ?? REPORT_ERROR_MESSAGE.INTERNAL } : null,
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    createdBy: row.createdBy?.name ?? null,
    downloadable: row.status === 'COMPLETED' && !expired,
    canRetry: row.status === 'FAILED',
    canDelete: canDelete(ctx, row),
  };
}
export type ReportView = ReturnType<typeof present>;

async function requireProject(ctx: TenantContext, projectId: string) {
  const project = await db.project.findFirst({ where: { id: projectId, organizationId: ctx.organizationId }, select: { id: true, name: true, slug: true, status: true } });
  if (!project) throw notFound('Project not found.');
  return project;
}

async function requireReport(ctx: TenantContext, reportId: string) {
  const report = await db.report.findFirst({ where: { id: reportId, organizationId: ctx.organizationId }, select: { ...LIST_SELECT, organizationId: true, parameters: true, sourceAnalysisIds: true, methodologyVersion: true, summary: true, checksum: true, fileName: true, storageKey: true, startedAt: true } });
  if (!report) throw notFound('Report not found.');
  return report;
}

/** The project's reports, newest first, with counts per status. */
export const listReports = tenantService(
async function listReports(ctx: TenantContext, projectId: string, query: unknown) {
  const project = await requireProject(ctx, projectId);
  const input = listReportsSchema.parse(query ?? {});
  const now = new Date();
  const scope = { organizationId: ctx.organizationId, projectId: project.id };
  const created: Prisma.DateTimeFilter = {};
  if (input.from) created.gte = new Date(`${input.from}T00:00:00Z`);
  if (input.to) created.lt = new Date(Date.parse(`${input.to}T00:00:00Z`) + 86_400_000);
  const statusFilter: Prisma.ReportWhereInput =
    input.status === 'EXPIRED'
      ? { OR: [{ status: 'EXPIRED' }, { status: 'COMPLETED', expiresAt: { lte: now } }] }
      : input.status === 'COMPLETED'
        ? { status: 'COMPLETED', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }
        : input.status
          ? { status: input.status }
          : {};
  const where: Prisma.ReportWhereInput = { ...scope, ...(input.type ? { type: input.type } : {}), ...(input.format ? { format: input.format } : {}), ...(input.from || input.to ? { createdAt: created } : {}), ...statusFilter };
  const [rows, total, groups, expiredCompleted] = await Promise.all([
    db.report.findMany({ where, select: LIST_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (input.page - 1) * REPORTS_PAGE_SIZE, take: REPORTS_PAGE_SIZE }),
    db.report.count({ where }),
    db.report.groupBy({ by: ['status'], where: scope, _count: { _all: true } }),
    db.report.count({ where: { ...scope, status: 'COMPLETED', expiresAt: { lte: now } } }),
  ]);
  const count = (status: string) => groups.find((group) => group.status === status)?._count._all ?? 0;
  const stats = {
    total: groups.reduce((sum, group) => sum + group._count._all, 0),
    completed: count('COMPLETED') - expiredCompleted,
    generating: ACTIVE_REPORT_STATUSES.reduce((sum, status) => sum + count(status), 0),
    failed: count('FAILED'),
    expired: count('EXPIRED') + expiredCompleted,
  };
  return {
    project: { id: project.id, name: project.name, slug: project.slug },
    filters: { type: input.type ?? null, format: input.format ?? null, status: input.status ?? null, from: input.from ?? null, to: input.to ?? null },
    stats,
    reports: rows.map((row) => present(ctx, row, now)),
    page: input.page,
    pageSize: REPORTS_PAGE_SIZE,
    total,
    canCreate: ctx.role !== undefined && ['OWNER', 'ADMIN', 'MEMBER'].includes(ctx.role),
    storage: storageStatus().ready,
  };
}
);

/** One report with its request and the digest of its content. */
export const getReport = tenantService(
async function getReport(ctx: TenantContext, reportId: string) {
  const report = await requireReport(ctx, reportId);
  const project = await requireProject(ctx, report.projectId);
  const parameters = report.parameters as unknown as ReportParameters;
  const sources = await db.analysis.findMany({ where: { id: { in: report.sourceAnalysisIds }, organizationId: ctx.organizationId }, select: { id: true, number: true, branch: true, finishedAt: true } });
  return {
    ...present(ctx, report, new Date()),
    project: { id: project.id, name: project.name },
    parameters,
    sources: report.sourceAnalysisIds.map((id) => {
      const found = sources.find((source) => source.id === id);
      return found ? { id, number: found.number, branch: found.branch, finishedAt: found.finishedAt?.toISOString() ?? null, exists: true } : { id, number: null, branch: null, finishedAt: null, exists: false };
    }),
    methodologyVersion: report.methodologyVersion,
    summary: (report.summary as unknown as ReportSummary | null) ?? null,
    checksum: report.checksum,
    fileName: report.fileName,
    startedAt: report.startedAt?.toISOString() ?? null,
  };
}
);
export type ReportDetail = Awaited<ReturnType<typeof getReport>>;

function parametersOf(input: ReturnType<typeof createReportSchema.parse>): ReportParameters {
  const spec = REPORT_SPEC[input.type];
  return {
    analysisId: input.analysisId ?? null,
    baseAnalysisId: input.baseAnalysisId ?? null,
    branch: input.branch ?? null,
    range: input.range ?? null,
    from: input.range === 'custom' ? (input.from ?? null) : null,
    to: input.range === 'custom' ? (input.to ?? null) : null,
    timeZone: input.tz ?? 'UTC',
    severities: input.severities,
    categories: input.categories,
    sections: input.sections,
    issueScope: input.issueScope,
    csvDataset: input.format === 'CSV' ? ((input.csvDataset ?? spec.csv[0] ?? null) as CsvDataset | null) : null,
    delimiter: input.delimiter ?? (input.locale === 'tr' ? 'SEMICOLON' : 'COMMA'),
    locale: input.locale,
  };
}

const SOURCE_MESSAGE: Partial<Record<ReportError['code'], string>> = {
  SOURCE_MISSING: 'The selected analysis was not found in this project.',
  SOURCE_NOT_READY: 'The selected analysis has not finished, or has no results.',
  NO_DATA: 'There is no completed analysis to report on.',
  NOT_COMPARABLE: 'These two analyses cannot be compared.',
};

/**
 * Accepts a report request: validates it, pins its sources (the analyses it will read) and queues
 * it. A request with an idempotency key that was already used returns the first report.
 */
export const createReport = tenantService(
async function createReport(ctx: TenantContext, projectId: string, body: unknown, now = new Date()) {
  assertCan(ctx, 'report:create');
  await enforceRateLimit('report-create', ctx.userId, LIMITS.reportCreate.max, LIMITS.reportCreate.windowMs);
  const project = await requireProject(ctx, projectId);
  const input = createReportSchema.parse(body ?? {});
  if (input.idempotencyKey) {
    const existing = await db.report.findFirst({ where: { organizationId: ctx.organizationId, idempotencyKey: input.idempotencyKey }, select: { id: true, projectId: true } });
    if (existing) {
      if (existing.projectId !== project.id) throw conflict('This request was already used for another report.');
      return { id: existing.id, created: false };
    }
  }
  if (!storageStatus().ready) throw unavailable('Report storage is not configured on this server. Ask an administrator to set it up.');
  let resolved;
  try {
    resolved = await resolveSources(ctx, project.id, input.type, parametersOf(input), now);
  } catch (error) {
    if (error instanceof ReportError) throw invalid(SOURCE_MESSAGE[error.code] ?? REPORT_ERROR_MESSAGE[error.code]);
    throw error;
  }
  const config = reportConfig();
  try {
    const report = await db.report.create({
      data: {
        organizationId: ctx.organizationId,
        projectId: project.id,
        createdById: ctx.userId,
        title: input.title,
        type: input.type,
        format: input.format,
        status: 'QUEUED',
        parameters: resolved.parameters as unknown as Prisma.InputJsonValue,
        sourceAnalysisIds: resolved.sourceAnalysisIds,
        methodologyVersion: resolved.methodologyVersion,
        idempotencyKey: input.idempotencyKey ?? null,
        maxAttempts: config.maxAttempts,
        createdAt: now,
        runAfter: now,
      },
      select: { id: true },
    });
    return { id: report.id, created: true };
  } catch (error) {
    if (isUniqueViolation(error) && input.idempotencyKey) {
      const existing = await db.report.findFirst({ where: { organizationId: ctx.organizationId, idempotencyKey: input.idempotencyKey }, select: { id: true } });
      if (existing) return { id: existing.id, created: false };
    }
    throw error;
  }
}
);

/** What a request would produce, without creating anything: sources, sections and availability. */
export const previewReport = tenantService(
async function previewReport(ctx: TenantContext, projectId: string, body: unknown) {
  assertCan(ctx, 'report:create');
  const project = await requireProject(ctx, projectId);
  const input = createReportSchema.parse(body ?? {});
  const parameters = parametersOf(input);
  try {
    const resolved = await resolveSources(ctx, project.id, input.type, parameters, new Date());
    const analyses = await db.analysis.findMany({ where: { id: { in: resolved.sourceAnalysisIds }, organizationId: ctx.organizationId }, select: { id: true, number: true, branch: true, finishedAt: true }, orderBy: { number: 'asc' } });
    const spec = REPORT_SPEC[input.type];
    return {
      ready: true as const,
      storage: storageStatus().ready,
      analyses: analyses.map((analysis) => ({ id: analysis.id, number: analysis.number, branch: analysis.branch, finishedAt: analysis.finishedAt?.toISOString() ?? null })),
      sections: (parameters.sections.length > 0 ? spec.sections.filter((section) => parameters.sections.includes(section)) : spec.sections),
      csvDataset: resolved.parameters.csvDataset,
      delimiter: resolved.parameters.delimiter,
      branch: resolved.parameters.branch,
      methodologyVersion: resolved.methodologyVersion,
    };
  } catch (error) {
    if (error instanceof ReportError) return { ready: false as const, reason: error.code, message: SOURCE_MESSAGE[error.code] ?? REPORT_ERROR_MESSAGE[error.code] };
    throw error;
  }
}
);

/** Queues a failed report again, with a fresh set of attempts. The request is unchanged. */
export const retryReport = tenantService(
async function retryReport(ctx: TenantContext, reportId: string) {
  assertCan(ctx, 'report:create');
  await enforceRateLimit('report-retry', ctx.userId, LIMITS.reportRetry.max, LIMITS.reportRetry.windowMs);
  const report = await requireReport(ctx, reportId);
  if (!storageStatus().ready) throw unavailable('Report storage is not configured on this server. Ask an administrator to set it up.');
  const { count } = await db.report.updateMany({
    where: { id: report.id, organizationId: ctx.organizationId, status: 'FAILED' },
    data: { status: 'QUEUED', attempts: 0, maxAttempts: reportConfig().maxAttempts, runAfter: new Date(), progress: 0, stage: null, errorCode: null, errorMessage: null, completedAt: null, startedAt: null, lockedAt: null, lockedBy: null },
  });
  if (count !== 1) throw conflict('Only a failed report can be retried.');
  return { id: report.id };
}
);

/**
 * Deletes a report and its file. Admins and owners delete any report of the organization; members
 * their own. A report being generated is deleted too: its runner loses the row and removes its file.
 */
export const deleteReport = tenantService(
async function deleteReport(ctx: TenantContext, reportId: string) {
  const report = await requireReport(ctx, reportId);
  if (!canDelete(ctx, report)) throw forbidden('Only admins can delete reports created by others.');
  const storage = reportStorage();
  if (report.storageKey) {
    if (!storage) throw unavailable('Report storage is not reachable. Try again later.');
    try {
      await storage.delete(report.storageKey);
    } catch {
      throw unavailable('Report storage is not reachable. Try again later.');
    }
  }
  await db.report.deleteMany({ where: { id: report.id, organizationId: ctx.organizationId } });
  return { id: report.id };
}
);

/**
 * Opens the file of a completed report for streaming to the caller. Checked on every request:
 * membership (through the context), organization, status and expiry.
 */
export const openReportFile = tenantService(
async function openReportFile(ctx: TenantContext, reportId: string) {
  const report = await requireReport(ctx, reportId);
  const now = new Date();
  if (report.status === 'EXPIRED' || (report.status === 'COMPLETED' && report.expiresAt && report.expiresAt <= now)) {
    if (report.status === 'COMPLETED') void expireReports(reportStorage(), { id: report.id, organizationId: ctx.organizationId }).catch(() => undefined);
    throw new ReportGone();
  }
  if (report.status !== 'COMPLETED' || !report.storageKey || !report.fileName) throw conflict('The report is not ready yet.');
  const storage = reportStorage();
  if (!storage) throw unavailable('Report storage is not reachable. Try again later.');
  let stream: ReadableStream<Uint8Array> | null;
  try {
    stream = await storage.get(report.storageKey);
  } catch {
    throw unavailable('Report storage is not reachable. Try again later.');
  }
  if (!stream) throw unavailable('The report file is missing from storage. Generate the report again.');
  return { stream, fileName: report.fileName, format: report.format, size: report.fileSize, checksum: report.checksum };
}
);

/** A report whose file was removed after its retention period. */
export class ReportGone extends Error {
  constructor() {
    super('This report has expired and its file was deleted. Generate it again.');
    this.name = 'ReportGone';
  }
}

/** Removes the stored files of a project's reports; called before the project is deleted. */
export async function deleteProjectReportFiles(organizationId: string, projectId: string) {
  const storage = reportStorage();
  const reports = await db.report.findMany({ where: { organizationId, projectId, storageKey: { not: null } }, select: { storageKey: true } });
  if (reports.length > 0 && !storage) throw unavailable('Report storage is not reachable. Try again later.');
  for (const report of reports) if (report.storageKey && storage) await storage.delete(report.storageKey);
}

/** Reports of the organization across projects, for the top-level reports page. */
export const listOrganizationReports = tenantService(
async function listOrganizationReports(ctx: TenantContext) {
  const now = new Date();
  const rows = await db.report.findMany({ where: { organizationId: ctx.organizationId }, select: { ...LIST_SELECT, project: { select: { name: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50 });
  const projects = await db.project.findMany({ where: { organizationId: ctx.organizationId, status: 'ACTIVE' }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  return { reports: rows.map((row) => ({ ...present(ctx, row, now), projectName: row.project.name })), projects };
}
);

/** Choices of the new-report form: completed analyses (newest first) and their branches. */
export const reportFormOptions = tenantService(
async function reportFormOptions(ctx: TenantContext, projectId: string) {
  const project = await requireProject(ctx, projectId);
  const analyses = await db.analysis.findMany({
    where: { organizationId: ctx.organizationId, projectId: project.id, status: 'COMPLETED', finishedAt: { not: null } },
    select: { id: true, number: true, branch: true, commitSha: true, finishedAt: true, debtScore: { select: { status: true, score: true, methodologyVersion: true } } },
    orderBy: { number: 'desc' },
    take: 200,
  });
  const full = await db.project.findFirst({ where: { id: project.id }, select: { analysisBranch: true, repository: { select: { defaultBranch: true } } } });
  const branches = [...new Set(analyses.map((analysis) => analysis.branch).filter((branch): branch is string => Boolean(branch)))];
  return {
    project: { id: project.id, name: project.name },
    defaultBranch: full?.analysisBranch ?? full?.repository?.defaultBranch ?? branches[0] ?? null,
    branches,
    analyses: analyses.map((analysis) => ({ id: analysis.id, number: analysis.number, branch: analysis.branch, commitSha: analysis.commitSha?.slice(0, 7) ?? null, finishedAt: analysis.finishedAt?.toISOString() ?? null, scored: Boolean(analysis.debtScore), score: analysis.debtScore?.status === 'OK' ? analysis.debtScore.score : null, methodologyVersion: analysis.debtScore?.methodologyVersion ?? null })),
    storage: storageStatus().ready,
    canCreate: true,
  };
}
);
export type ReportFormOptions = Awaited<ReturnType<typeof reportFormOptions>>;
