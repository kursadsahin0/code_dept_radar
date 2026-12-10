import 'server-only';

import type { Prisma } from '@cdr/db';

import { compareRuleRuns } from '@/modules/analysis/compare';
import { assertCan, type TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { notFound } from '@/server/errors';
import { aggregateFiles, aggregateIssues, aggregateLifecycle, aggregateManualChanges, EMPTY_FILES, EMPTY_ISSUES, EMPTY_LIFECYCLE, EMPTY_MANUAL, hasIssueFilter, type FileAggregate, type IssueFilter, type LanguageShare, type LifecycleAggregate, type ManualAggregate } from './aggregates';
import { analyticsFilterSchema, ANALYTICS_STATUSES, resolveRange, type AnalyticsFilterInput, type AnalyticsStatus } from './schemas';
import { ensureTrendSnapshots } from './snapshot';
import { tenantService } from '@/server/tenant-scope';

/*
 * The analyses a request looks at: one project, one branch, one date range, newest last
 * (docs/P10_HISTORICAL_ANALYTICS.md). Every chart of the analytics page is derived from the same
 * window, so the charts and the numbers above them cannot disagree.
 *
 * Points are analyses, not days: a day without an analysis has no point and is never drawn as zero.
 */

/** Most analyses one request reads. A longer history shows its newest part and says so. */
export const MAX_TREND_POINTS = 180;

export type TrendPoint = {
  analysisId: string;
  number: number;
  /** ISO completion time of the analysis. */
  date: string;
  commitSha: string | null;
  previousAnalysisId: string | null;
  scoreStatus: 'OK' | 'INSUFFICIENT_DATA';
  /** Null when the analysis had insufficient data for a score. */
  score: number | null;
  methodologyVersion: number;
  rulesSignature: string;
  parserSignature: string;
  /** Rules left out of the lifecycle comparison with the previous analysis. */
  excludedRules: number;
  issues: {
    detected: number;
    open: number;
    acknowledged: number;
    /** Marked resolved by a user while still detected. */
    resolved: number;
    ignored: number;
    /** Open and acknowledged: what the score counts. */
    unresolved: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
    info: number;
  };
  /** Null for the first analysis of a branch: there is nothing to compare with. */
  lifecycle: LifecycleAggregate | null;
  manual: ManualAggregate;
  effort: { remaining: number; detected: number };
  files: FileAggregate & { totalFiles: number };
  languages: LanguageShare[];
};

const SNAPSHOT = { analysis: { select: { number: true, commitSha: true } } } satisfies Prisma.AnalysisTrendSnapshotInclude;
type SnapshotRow = Prisma.AnalysisTrendSnapshotGetPayload<{ include: typeof SNAPSHOT }>;

const languagesOf = (value: Prisma.JsonValue): LanguageShare[] =>
  Array.isArray(value)
    ? value.flatMap((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
        const { language, files, codeLines, totalLines } = entry as Record<string, unknown>;
        return typeof language === 'string' && typeof files === 'number' ? [{ language, files, codeLines: typeof codeLines === 'number' ? codeLines : 0, totalLines: typeof totalLines === 'number' ? totalLines : 0 }] : [];
      })
    : [];

function toPoint(row: SnapshotRow): TrendPoint {
  const hasLifecycle = row.previousAnalysisId !== null && row.newIssues !== null;
  return {
    analysisId: row.analysisId,
    number: row.analysis.number,
    date: row.snapshotDate.toISOString(),
    commitSha: row.analysis.commitSha,
    previousAnalysisId: row.previousAnalysisId,
    scoreStatus: row.scoreStatus,
    score: row.technicalDebtScore,
    methodologyVersion: row.methodologyVersion,
    rulesSignature: row.rulesSignature,
    parserSignature: row.parserSignature,
    excludedRules: row.excludedRules,
    issues: {
      detected: row.totalIssues,
      open: row.openIssues,
      acknowledged: row.acknowledgedIssues,
      resolved: row.resolvedIssues,
      ignored: row.ignoredIssues,
      unresolved: row.openIssues + row.acknowledgedIssues,
      critical: row.criticalIssues,
      high: row.highIssues,
      medium: row.mediumIssues,
      low: row.lowIssues,
      info: row.infoIssues,
    },
    lifecycle: hasLifecycle
      ? { new: row.newIssues ?? 0, reappeared: row.reappearedIssues ?? 0, persistent: row.persistentIssues ?? 0, disappeared: row.disappearedIssues ?? 0, unverifiedGone: row.unverifiedGoneIssues ?? 0, newEffort: row.newEffortMinutes ?? 0, removedEffort: row.removedEffortMinutes ?? 0 }
      : null,
    manual: { resolved: row.manuallyResolved, ignored: row.manuallyIgnored, reopened: row.manuallyReopened },
    effort: { remaining: row.estimatedEffortMinutes, detected: row.detectedEffortMinutes },
    files: {
      totalFiles: row.totalFiles,
      analyzedFiles: row.analyzedFiles,
      totalLines: row.totalLines,
      codeLines: row.codeLines,
      functionCount: row.functionCount,
      functionsMeasured: row.functionsMeasured,
      averageComplexity: row.averageComplexity,
      maximumComplexity: row.maximumComplexity,
      averageFunctionLength: row.averageFunctionLength,
      highComplexityFunctions: row.highComplexityFunctions,
      largeFiles: row.largeFiles,
      deepNestingFiles: row.deepNestingFiles,
    },
    languages: languagesOf(row.languages),
  };
}

/** Recounts the issue values of the points for a severity, category or language. */
async function applyIssueFilter(organizationId: string, points: TrendPoint[], filter: IssueFilter): Promise<void> {
  const ids = points.map((point) => point.analysisId);
  const compared = points.filter((point) => point.previousAnalysisId !== null);
  const runs = await db.analysisRuleRun.findMany({
    where: { analysisId: { in: [...new Set([...compared.map((point) => point.analysisId), ...compared.map((point) => point.previousAnalysisId as string)])] } },
    select: { analysisId: true, ruleId: true, ruleVersion: true, status: true, thresholds: true, severityOverride: true },
  });
  const runsOf = (analysisId: string) => runs.filter((run) => run.analysisId === analysisId);
  const pairs = compared.map((point) => ({ head: point.analysisId, base: point.previousAnalysisId as string, rules: compareRuleRuns(runsOf(point.previousAnalysisId as string), runsOf(point.analysisId)).comparable }));
  const [issues, manual, lifecycle] = await Promise.all([
    aggregateIssues(db, organizationId, ids, filter),
    aggregateManualChanges(db, organizationId, ids, filter),
    aggregateLifecycle(db, organizationId, pairs, filter),
  ]);
  for (const point of points) {
    // An analysis without a matching issue really has none: it was evaluated, so this is a zero.
    const counts = issues.get(point.analysisId) ?? EMPTY_ISSUES;
    point.issues = { detected: counts.total, open: counts.open, acknowledged: counts.acknowledged, resolved: counts.resolved, ignored: counts.ignored, unresolved: counts.open + counts.acknowledged, critical: counts.critical, high: counts.high, medium: counts.medium, low: counts.low, info: counts.info };
    point.effort = { remaining: counts.remainingEffort, detected: counts.detectedEffort };
    point.manual = manual.get(point.analysisId) ?? EMPTY_MANUAL;
    point.lifecycle = point.previousAnalysisId === null ? null : (lifecycle.get(point.analysisId) ?? { ...EMPTY_LIFECYCLE });
  }
}

export const loadAnalyticsWindow = tenantService(
async function loadAnalyticsWindow(ctx: TenantContext, projectId: string, input: AnalyticsFilterInput = {}, now: Date = new Date()) {
  assertCan(ctx, 'project:read');
  const filter = analyticsFilterSchema.parse(input);
  const { organizationId } = ctx;
  // A project of another organization does not exist for this caller.
  const project = await db.project.findFirst({
    where: { id: projectId, organizationId },
    select: { id: true, name: true, analysisBranch: true, archivedAt: true, repository: { select: { fullName: true, defaultBranch: true } } },
  });
  if (!project) throw notFound('Project not found.');
  const range = resolveRange(filter, now);
  const backfill = await ensureTrendSnapshots(db, organizationId, project.id);

  const scope = { organizationId, projectId: project.id };
  const [branchRows, newest] = await Promise.all([
    db.analysis.groupBy({ by: ['branch'], where: { ...scope, branch: { not: null } }, _count: { _all: true }, _max: { finishedAt: true }, orderBy: { branch: 'asc' } }),
    db.analysisTrendSnapshot.findFirst({ where: scope, select: { branch: true }, orderBy: [{ snapshotDate: 'desc' }, { id: 'desc' }] }),
  ]);
  const branches = branchRows.flatMap((row) => (row.branch ? [{ name: row.branch, analyses: row._count._all }] : []));
  /** Exactly one branch is shown at a time. */
  const defaultBranch = newest?.branch ?? project.analysisBranch ?? project.repository?.defaultBranch ?? branches[0]?.name ?? null;
  const branch = filter.branch ?? defaultBranch;

  const branchScope = { ...scope, branch };
  const inRange = { ...(range.from ? { gte: range.from } : {}), lte: range.to };
  const statuses: AnalyticsStatus[] = filter.status ? [filter.status] : [...ANALYTICS_STATUSES];
  const [activityRows, totalAnalyses, last] = await Promise.all([
    db.analysis.groupBy({ by: ['status'], where: { ...branchScope, status: { in: statuses }, finishedAt: inRange }, _count: { _all: true } }),
    db.analysis.count({ where: branchScope }),
    db.analysis.findFirst({ where: { ...branchScope, status: 'COMPLETED' }, select: { id: true, number: true, finishedAt: true }, orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }] }),
  ]);
  const activity = Object.fromEntries(ANALYTICS_STATUSES.map((status) => [status, activityRows.find((row) => row.status === status)?._count._all ?? 0])) as Record<AnalyticsStatus, number>;

  // Only completed analyses have results. Asking for failed or cancelled ones leaves the charts empty.
  const withResults = !filter.status || filter.status === 'COMPLETED';
  const rows = withResults
    ? await db.analysisTrendSnapshot.findMany({ where: { ...branchScope, snapshotDate: inRange }, include: SNAPSHOT, orderBy: [{ snapshotDate: 'desc' }, { id: 'desc' }], take: MAX_TREND_POINTS + 1 })
    : [];
  const truncated = rows.length > MAX_TREND_POINTS;
  const points = rows.slice(0, MAX_TREND_POINTS).reverse().map(toPoint);

  const issueFilter: IssueFilter = { severity: filter.severity, category: filter.category, language: filter.language };
  if (points.length > 0 && hasIssueFilter(issueFilter)) await applyIssueFilter(organizationId, points, issueFilter);
  if (points.length > 0 && filter.language) {
    const files = await aggregateFiles(db, points.map((point) => point.analysisId), filter.language);
    for (const point of points) point.files = { ...(files.get(point.analysisId) ?? EMPTY_FILES), totalFiles: point.files.totalFiles };
  }

  const latestLanguages = points.at(-1)?.languages.map((entry) => entry.language) ?? [];
  return {
    organizationId,
    project: { id: project.id, name: project.name, archived: project.archivedAt !== null, repositoryFullName: project.repository?.fullName ?? null },
    filter,
    issueFilter,
    /** True when severity, category or language narrows the issue counts. The score is never narrowed. */
    issueFiltered: hasIssueFilter(issueFilter),
    range: { preset: range.preset, timeZone: range.timeZone, from: range.from?.toISOString() ?? null, to: range.to.toISOString() },
    branch,
    /** The branch a request without `branch` shows: the one most recently analyzed. */
    defaultBranch,
    branches,
    languages: [...new Set([...latestLanguages, ...(filter.language ? [filter.language] : [])])],
    /** Analyses of the branch that ended in the range, by outcome. */
    activity,
    /** Every analysis of the branch, whenever and however it ended. */
    totalAnalyses,
    lastAnalysis: last ? { id: last.id, number: last.number, finishedAt: last.finishedAt?.toISOString() ?? null } : null,
    hasResults: withResults,
    points,
    /** The range holds more analyses than one request reads; the newest are shown. */
    truncated,
    /** Completed analyses whose snapshot is not built yet (a long history is built in batches). */
    pendingSnapshots: backfill.pending,
  };
}
);

export type AnalyticsWindow = Awaited<ReturnType<typeof loadAnalyticsWindow>>;
