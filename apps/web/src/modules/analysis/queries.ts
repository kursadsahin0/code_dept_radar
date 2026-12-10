import 'server-only';

import { Prisma } from '@cdr/db';
import type { Severity } from '@cdr/db/enums';

import { UNRESOLVED_STATUSES } from '@/modules/dashboard/score';
import { assertCan, type TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { notFound } from '@/server/errors';
import { tenantService } from '@/server/tenant-scope';

/*
 * Read models for analysis data. Findings (issues) are produced by the debt detection engine,
 * which is not implemented yet: analyses record code metrics only, and issue queries read
 * analyses that have been evaluated for debt (`debt_evaluated_at`).
 *
 * "Current" issues are those of each project's latest completed analysis: every analysis records its
 * own issue rows, so counting across analyses would count the same finding repeatedly.
 */

const unresolved = [...UNRESOLVED_STATUSES];

/** IDs of the latest debt-evaluated analysis of every active project (optionally one project). */
export const getCurrentAnalysisIds = tenantService(
async function getCurrentAnalysisIds(ctx: TenantContext, projectId?: string): Promise<string[]> {
  assertCan(ctx, 'project:read');
  const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT DISTINCT ON (a.project_id) a.id
    FROM analyses a
    JOIN projects p ON p.id = a.project_id AND p.archived_at IS NULL
    WHERE a.organization_id = ${ctx.organizationId} AND a.status = 'COMPLETED' AND a.finished_at IS NOT NULL
      AND a.debt_evaluated_at IS NOT NULL
      ${projectId ? Prisma.sql`AND a.project_id = ${projectId}` : Prisma.empty}
    ORDER BY a.project_id, a.finished_at DESC, a.id DESC`);
  return rows.map((r) => r.id);
}
);

export const listAnalyses = tenantService(
async function listAnalyses(ctx: TenantContext, options: { projectId?: string | undefined; take?: number } = {}) {
  assertCan(ctx, 'project:read');
  return db.analysis.findMany({
    where: { organizationId: ctx.organizationId, ...(options.projectId ? { projectId: options.projectId } : {}) },
    select: {
      id: true,
      number: true,
      status: true,
      trigger: true,
      branch: true,
      commitSha: true,
      totalFiles: true,
      filesAnalyzed: true,
      skippedFiles: true,
      failedFiles: true,
      linesOfCode: true,
      errorCode: true,
      queuedAt: true,
      startedAt: true,
      finishedAt: true,
      durationMs: true,
      project: { select: { id: true, name: true } },
    },
    orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }],
    take: options.take ?? 50,
  });
}
);

/** Unresolved issues of the current analyses, most severe first. */
export const listOpenIssues = tenantService(
async function listOpenIssues(
  ctx: TenantContext,
  options: { severity?: Severity | undefined; projectId?: string | undefined; take?: number } = {},
) {
  assertCan(ctx, 'project:read');
  const analysisIds = await getCurrentAnalysisIds(ctx, options.projectId);
  if (analysisIds.length === 0) return [];
  return db.analysisIssue.findMany({
    where: {
      organizationId: ctx.organizationId,
      analysisId: { in: analysisIds },
      status: { in: unresolved },
      ...(options.severity ? { severity: options.severity } : {}),
    },
    select: {
      id: true,
      title: true,
      severity: true,
      status: true,
      category: true,
      filePath: true,
      startLine: true,
      effortMinutes: true,
      project: { select: { id: true, name: true } },
    },
    orderBy: [{ severity: 'desc' }, { createdAt: 'desc' }],
    take: options.take ?? 100,
  });
}
);

export type IssueProjectSummary = {
  id: string;
  name: string;
  /** Latest completed, debt-evaluated analysis; null when the project has none yet. */
  analysis: { id: string; number: number } | null;
  open: number;
  bySeverity: Record<Severity, number>;
};

/**
 * Active projects with the unresolved issues of their current analysis, for the project switcher of
 * the issues page. Projects without an evaluated analysis are listed with zero issues.
 */
export const listIssueProjects = tenantService(
async function listIssueProjects(ctx: TenantContext): Promise<IssueProjectSummary[]> {
  assertCan(ctx, 'project:read');
  const [projects, analysisIds] = await Promise.all([
    db.project.findMany({ where: { organizationId: ctx.organizationId, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    getCurrentAnalysisIds(ctx),
  ]);
  if (projects.length === 0) return [];
  const [analyses, counts] = analysisIds.length
    ? await Promise.all([
        db.analysis.findMany({ where: { id: { in: analysisIds } }, select: { id: true, number: true, projectId: true } }),
        db.analysisIssue.groupBy({
          by: ['projectId', 'severity'],
          where: { organizationId: ctx.organizationId, analysisId: { in: analysisIds }, status: { in: unresolved } },
          _count: { _all: true },
        }),
      ])
    : [[], []];
  const empty = (): Record<Severity, number> => ({ CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, INFO: 0 });
  const rows = projects.map((p) => {
    const analysis = analyses.find((a) => a.projectId === p.id);
    return { id: p.id, name: p.name, analysis: analysis ? { id: analysis.id, number: analysis.number } : null, open: 0, bySeverity: empty() };
  });
  for (const c of counts) {
    const row = rows.find((r) => r.id === c.projectId);
    if (!row) continue;
    row.bySeverity[c.severity] += c._count._all;
    row.open += c._count._all;
  }
  // Projects with the most open issues first; equal counts keep alphabetical order.
  return rows.sort((a, b) => b.open - a.open);
}
);

/** One issue of the caller's organization; anything else is "not found". */
export const getIssue = tenantService(
async function getIssue(ctx: TenantContext, issueId: string) {
  assertCan(ctx, 'project:read');
  const issue = await db.analysisIssue.findFirst({
    where: { id: issueId, organizationId: ctx.organizationId },
    select: {
      id: true,
      title: true,
      description: true,
      suggestion: true,
      ruleId: true,
      category: true,
      severity: true,
      confidence: true,
      status: true,
      effortMinutes: true,
      filePath: true,
      startLine: true,
      endLine: true,
      createdAt: true,
      project: { select: { id: true, name: true } },
      analysis: { select: { number: true, finishedAt: true } },
    },
  });
  if (!issue) throw notFound('Issue not found.');
  return issue;
}
);

export const getDebtBreakdown = tenantService(
async function getDebtBreakdown(ctx: TenantContext) {
  assertCan(ctx, 'project:read');
  const analysisIds = await getCurrentAnalysisIds(ctx);
  if (analysisIds.length === 0) return [];
  const rows = await db.analysisIssue.groupBy({
    by: ['category'],
    where: { organizationId: ctx.organizationId, analysisId: { in: analysisIds }, status: { in: unresolved } },
    _sum: { effortMinutes: true },
    _count: { _all: true },
  });
  return rows
    .map((r) => ({ category: r.category, effortMinutes: r._sum.effortMinutes ?? 0, issues: r._count._all }))
    .sort((a, b) => b.effortMinutes - a.effortMinutes);
}
);

export const listCompletedAnalyses = tenantService(
async function listCompletedAnalyses(ctx: TenantContext, take = 50) {
  assertCan(ctx, 'project:read');
  return db.analysis.findMany({
    where: { organizationId: ctx.organizationId, status: 'COMPLETED', debtEvaluatedAt: { not: null } },
    select: { id: true, number: true, healthScore: true, rating: true, debtMinutes: true, finishedAt: true, project: { select: { name: true } } },
    orderBy: { finishedAt: 'desc' },
    take,
  });
}
);
