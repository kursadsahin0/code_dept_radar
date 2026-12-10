import 'server-only';

import { Prisma } from '@cdr/db';
import type { IssueCategory, IssueStatus, Severity } from '@cdr/db/enums';
import { ISSUE_CATEGORIES, SEVERITIES, UNRESOLVED_ISSUE_STATUSES } from '@cdr/shared/domain';

import { getDebtScore } from '@/modules/debt/service';
import { assertCan, type TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { notFound } from '@/server/errors';
import { tenantService } from '@/server/tenant-scope';

/*
 * Read models of the analysis results page (docs/P09_ANALYSIS_RESULTS.md). Everything is counted
 * in the database from the rows the engine wrote; nothing is estimated here. Every query is scoped
 * to the caller's organization, and an analysis of another organization is "not found".
 */

const UNRESOLVED: IssueStatus[] = [...UNRESOLVED_ISSUE_STATUSES];
export const HOTSPOT_LIMIT = 10;

async function requireAnalysis(ctx: TenantContext, analysisId: string) {
  assertCan(ctx, 'project:read');
  const analysis = await db.analysis.findFirst({ where: { id: analysisId, organizationId: ctx.organizationId }, select: { id: true, projectId: true, status: true, debtEvaluatedAt: true } });
  if (!analysis) throw notFound('Analysis not found.');
  return analysis;
}

/**
 * Issue counts of an analysis by status group. "Unresolved" issues are the ones that count
 * towards the score: open, reopened and acknowledged. Resolved and ignored issues are reported
 * separately and never added to the open count.
 */
export const getIssueStatusCounts = tenantService(
async function getIssueStatusCounts(ctx: TenantContext, analysisId: string) {
  const analysis = await requireAnalysis(ctx, analysisId);
  const rows = await db.analysisIssue.groupBy({ by: ['status'], where: { organizationId: ctx.organizationId, analysisId: analysis.id }, _count: { _all: true } });
  const of = (...statuses: IssueStatus[]) => rows.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row._count._all, 0);
  const counts = { open: of('OPEN', 'REOPENED'), acknowledged: of('ACKNOWLEDGED'), resolved: of('RESOLVED'), ignored: of('WONT_FIX', 'FALSE_POSITIVE') };
  return { ...counts, unresolved: counts.open + counts.acknowledged, detected: counts.open + counts.acknowledged + counts.resolved + counts.ignored };
}
);

/** Summary of an analysis: its score (recorded and current), issue counts and filter options. */
export const getAnalysisOverview = tenantService(
async function getAnalysisOverview(ctx: TenantContext, analysisId: string) {
  const analysis = await requireAnalysis(ctx, analysisId);
  const where = { organizationId: ctx.organizationId, analysisId: analysis.id };
  const [score, statuses, rules, languages, files, security] = await Promise.all([
    getDebtScore(ctx, analysis.id),
    getIssueStatusCounts(ctx, analysis.id),
    db.analysisIssue.groupBy({ by: ['ruleId'], where, _count: { _all: true }, orderBy: { ruleId: 'asc' } }),
    db.analysisIssue.groupBy({ by: ['language'], where, _count: { _all: true } }),
    db.analysis.findFirst({ where: { id: analysis.id, organizationId: ctx.organizationId }, select: { filesAnalyzed: true, skippedFiles: true, failedFiles: true, totalFiles: true } }),
    db.analysisIssue.count({ where: { ...where, category: 'SECURITY' } }),
  ]);
  return {
    analysisId: analysis.id,
    projectId: analysis.projectId,
    status: analysis.status,
    evaluated: score.evaluated,
    score,
    statuses,
    files: { analyzed: files?.filesAnalyzed ?? null, skipped: files?.skippedFiles ?? null, failed: files?.failedFiles ?? null, total: files?.totalFiles ?? null },
    /** Values that occur in this analysis, for the explorer's filters. */
    facets: {
      rules: rules.map((row) => ({ ruleId: row.ruleId, issues: row._count._all })),
      /** Detected issues (every status) that are security findings, and the rest. */
      kinds: { security, debt: statuses.detected - security },
      languages: languages.flatMap((row) => (row.language ? [{ language: row.language, issues: row._count._all }] : [])).sort((a, b) => b.issues - a.issues),
    },
  };
}
);

export type AnalysisOverview = Awaited<ReturnType<typeof getAnalysisOverview>>;

/** Unresolved issues of an analysis by severity, by category and by language. */
export const getIssueDistributions = tenantService(
async function getIssueDistributions(ctx: TenantContext, analysisId: string) {
  const analysis = await requireAnalysis(ctx, analysisId);
  const where = { organizationId: ctx.organizationId, analysisId: analysis.id, status: { in: UNRESOLVED } };
  const [severity, category, language] = await Promise.all([
    db.analysisIssue.groupBy({ by: ['severity'], where, _count: { _all: true } }),
    db.analysisIssue.groupBy({ by: ['category', 'severity'], where, _count: { _all: true } }),
    db.analysisIssue.groupBy({ by: ['language'], where, _count: { _all: true } }),
  ]);
  const severityCount = (rows: { severity: Severity; _count: { _all: number } }[]) => Object.fromEntries(SEVERITIES.map((level) => [level, rows.find((row) => row.severity === level)?._count._all ?? 0])) as Record<Severity, number>;
  return {
    evaluated: analysis.debtEvaluatedAt !== null,
    total: severity.reduce((sum, row) => sum + row._count._all, 0),
    severity: [...SEVERITIES].reverse().map((level) => ({ severity: level, issues: severity.find((row) => row.severity === level)?._count._all ?? 0 })),
    category: ISSUE_CATEGORIES.map((id: IssueCategory) => {
      const rows = category.filter((row) => row.category === id);
      return { category: id, issues: rows.reduce((sum, row) => sum + row._count._all, 0), bySeverity: severityCount(rows) };
    })
      .filter((row) => row.issues > 0)
      .sort((a, b) => b.issues - a.issues),
    language: language.map((row) => ({ language: row.language, issues: row._count._all })).sort((a, b) => b.issues - a.issues),
  };
}
);

export type IssueDistributions = Awaited<ReturnType<typeof getIssueDistributions>>;

type FunctionRow = { path: string; name: string | null; line: number | null; complexity: number | null; length: number | null; nesting: number | null; parameters: number | null };

/**
 * Where the debt of an analysis concentrates.
 *
 * - `files`: the files with the most unresolved issues, with their severities.
 * - `functions`: the most complex functions the parsers measured (cyclomatic complexity). The
 *   engine keeps the most complex functions of each file, so this is a ranking of real
 *   measurements, not an issue list.
 */
export const getHotspots = tenantService(
async function getHotspots(ctx: TenantContext, analysisId: string) {
  const analysis = await requireAnalysis(ctx, analysisId);
  const where = { organizationId: ctx.organizationId, analysisId: analysis.id, status: { in: UNRESOLVED } };
  const top = await db.analysisIssue.groupBy({
    by: ['filePath'],
    where,
    _count: { _all: true },
    _sum: { effortMinutes: true },
    orderBy: [{ _count: { filePath: 'desc' } }, { filePath: 'asc' }],
    take: HOTSPOT_LIMIT,
  });
  const [bySeverity, functions] = await Promise.all([
    top.length === 0 ? [] : db.analysisIssue.groupBy({ by: ['filePath', 'severity'], where: { ...where, filePath: { in: top.map((row) => row.filePath) } }, _count: { _all: true } }),
    // The analysis was verified to belong to the caller's organization above.
    db.$queryRaw<FunctionRow[]>(Prisma.sql`
      SELECT f.file_path AS path,
             fn->>'name' AS name,
             (fn->>'line')::int AS line,
             (fn->>'complexity')::int AS complexity,
             (fn->>'length')::int AS length,
             (fn->>'nestingDepth')::int AS nesting,
             (fn->>'parameters')::int AS parameters
      FROM analysis_files f
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(f.functions) = 'array' THEN f.functions ELSE '[]'::jsonb END) AS fn
      WHERE f.analysis_id = ${analysis.id}
        AND jsonb_typeof(fn->'complexity') = 'number'
      ORDER BY (fn->>'complexity')::int DESC, (fn->>'length')::int DESC NULLS LAST, f.file_path ASC, (fn->>'line')::int ASC NULLS LAST
      LIMIT ${HOTSPOT_LIMIT}
    `),
  ]);
  return {
    evaluated: analysis.debtEvaluatedAt !== null,
    files: top.map((row) => ({
      filePath: row.filePath,
      issues: row._count._all,
      estimatedEffortMinutes: row._sum.effortMinutes ?? 0,
      bySeverity: Object.fromEntries(SEVERITIES.map((level) => [level, bySeverity.find((entry) => entry.filePath === row.filePath && entry.severity === level)?._count._all ?? 0])) as Record<Severity, number>,
    })),
    functions: functions.map((row) => ({ filePath: row.path, name: row.name ?? '(anonymous)', line: row.line, complexity: row.complexity ?? 0, length: row.length, nestingDepth: row.nesting, parameters: row.parameters })),
  };
}
);

export type Hotspots = Awaited<ReturnType<typeof getHotspots>>;
