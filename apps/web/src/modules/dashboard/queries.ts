import 'server-only';

import { Prisma } from '@cdr/db';
import type { AnalysisStatus, IssueCategory, IssueStatus, Severity } from '@cdr/db/enums';

import { getAnalysisActivity, type AnalysisActivity } from '@/modules/analysis/service';
import { assertCan, type TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import {
  buildTrend,
  computeDebtScore,
  resolveRange,
  snapshotPoints,
  stateAsOf,
  summarizeState,
  totalIssues,
  SEVERITY_WEIGHTS,
  UNSCORED_CATEGORIES,
  ZERO_COUNTS,
  type AnalysisSnapshot,
  type RangeKey,
  type ResolvedRange,
  type SeverityCounts,
  type StateSummary,
  type TrendPoint,
} from './score';
import { tenantService } from '@/server/tenant-scope';

/*
 * Dashboard read model. Every query filters by `ctx.organizationId` (derived server-side from the
 * session) and ignores archived projects. Counting happens in SQL; the browser never queries the database.
 */

const MAX_SNAPSHOTS = 5000;
export const PROJECTS_PAGE_SIZE = 6;
const RECENT_LIMIT = 6;

/** Severity weight of an issue row, from the methodology's constants (numbers, never user input). */
const SEVERITY_WEIGHT_SQL = Prisma.raw(
  `CASE i.severity ${(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((severity) => `WHEN '${severity}' THEN ${Number(SEVERITY_WEIGHTS[severity])}`).join(' ')} ELSE ${Number(SEVERITY_WEIGHTS.INFO)} END`,
);

type SnapshotRow = { id: string; projectId: string; finishedAt: Date; linesOfCode: number | null; points: number } & SeverityCounts;

/**
 * Debt-evaluated analyses with unresolved issues counted per severity — one grouped query.
 * Points weigh every issue by its severity and confidence, from the issues' current status. Lines
 * of code are null for an analysis the engine marked INSUFFICIENT_DATA, so it yields no score.
 * An analysis that only collected code metrics is not a debt snapshot: it has no findings because
 * none were looked for, so it must not produce a score.
 * With `since`, returns analyses finished from that moment on plus, per project, the last one before it
 * (needed to know the state at `since`). Sorted by finish time, oldest first.
 */
export const getAnalysisSnapshots = tenantService(
async function getAnalysisSnapshots(ctx: TenantContext, since: Date | null): Promise<AnalysisSnapshot[]> {
  assertCan(ctx, 'project:read');
  const window = since
    ? Prisma.sql`AND (a.finished_at >= ${since} OR a.id IN (
        SELECT DISTINCT ON (b.project_id) b.id FROM analyses b
        WHERE b.organization_id = ${ctx.organizationId} AND b.status = 'COMPLETED' AND b.debt_evaluated_at IS NOT NULL AND b.finished_at < ${since}
        ORDER BY b.project_id, b.finished_at DESC, b.id DESC))`
    : Prisma.empty;
  const rows = await db.$queryRaw<SnapshotRow[]>(Prisma.sql`
    SELECT a.id, a.project_id AS "projectId", a.finished_at AS "finishedAt",
      CASE WHEN ds.status = 'INSUFFICIENT_DATA' THEN NULL ELSE a.lines_of_code END AS "linesOfCode",
      COALESCE(SUM(i.confidence_score * ${SEVERITY_WEIGHT_SQL}) FILTER (WHERE i.category <> 'SECURITY') / 100.0, 0)::float8 AS points,
      COUNT(i.id) FILTER (WHERE i.severity = 'CRITICAL')::int AS critical,
      COUNT(i.id) FILTER (WHERE i.severity = 'HIGH')::int AS high,
      COUNT(i.id) FILTER (WHERE i.severity = 'MEDIUM')::int AS medium,
      COUNT(i.id) FILTER (WHERE i.severity = 'LOW')::int AS low,
      COUNT(i.id) FILTER (WHERE i.severity = 'INFO')::int AS info
    FROM analyses a
    JOIN projects p ON p.id = a.project_id AND p.archived_at IS NULL
    LEFT JOIN debt_scores ds ON ds.analysis_id = a.id
    LEFT JOIN analysis_issues i ON i.analysis_id = a.id AND i.status IN ('OPEN', 'REOPENED', 'ACKNOWLEDGED')
    WHERE a.organization_id = ${ctx.organizationId} AND a.status = 'COMPLETED' AND a.finished_at IS NOT NULL
      AND a.debt_evaluated_at IS NOT NULL ${window}
    GROUP BY a.id, ds.status
    ORDER BY a.finished_at DESC, a.id DESC
    LIMIT ${MAX_SNAPSHOTS}`);
  return rows
    .map((r) => ({
      analysisId: r.id,
      projectId: r.projectId,
      finishedAt: r.finishedAt,
      linesOfCode: r.linesOfCode,
      counts: { critical: r.critical, high: r.high, medium: r.medium, low: r.low, info: r.info },
      points: r.points,
    }))
    .reverse();
}
);

export type ProjectCounts = { total: number; analyzed: number; pending: number };

export const getProjectCounts = tenantService(
async function getProjectCounts(ctx: TenantContext): Promise<ProjectCounts> {
  assertCan(ctx, 'project:read');
  const where = { organizationId: ctx.organizationId, archivedAt: null };
  const [total, analyzed] = await Promise.all([
    db.project.count({ where }),
    db.project.count({ where: { ...where, analyses: { some: { status: 'COMPLETED' } } } }),
  ]);
  return { total, analyzed, pending: total - analyzed };
}
);

export type ProjectState = 'NOT_ANALYZED' | 'QUEUED' | 'RUNNING' | 'ANALYZED' | 'FAILED' | 'CANCELLED';

export type ProjectOverviewRow = {
  id: string;
  name: string;
  repository: string | null;
  /** Largest language of the latest completed analysis (engine LanguageId); null before one completes. */
  primaryLanguage: string | null;
  latestAnalysis: { id: string; number: number; status: AnalysisStatus; at: Date } | null;
  state: ProjectState;
  score: number | null;
  openIssues: number | null;
};

function projectState(status: AnalysisStatus | undefined): ProjectState {
  switch (status) {
    case undefined:
      return 'NOT_ANALYZED';
    case 'PENDING':
    case 'QUEUED':
      return 'QUEUED';
    case 'FETCHING':
    case 'DISCOVERING_FILES':
    case 'DETECTING_LANGUAGES':
    case 'PARSING':
    case 'COLLECTING_METRICS':
    case 'DETECTING_DEBT':
    case 'PERSISTING':
      return 'RUNNING';
    case 'COMPLETED':
      return 'ANALYZED';
    case 'CANCELLED':
      return 'CANCELLED';
    default:
      return 'FAILED';
  }
}

type LatestAnalysisRow = { id: string; projectId: string; number: number; status: AnalysisStatus; queuedAt: Date; finishedAt: Date | null };

/** One page of projects with their latest analysis (two queries, regardless of page size). */
export const listProjectOverview = tenantService(
async function listProjectOverview(
  ctx: TenantContext,
  options: { page: number; current: ReadonlyMap<string, AnalysisSnapshot> },
): Promise<{ rows: ProjectOverviewRow[]; page: number; pageCount: number; total: number }> {
  assertCan(ctx, 'project:read');
  const where = { organizationId: ctx.organizationId, archivedAt: null };
  const total = await db.project.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / PROJECTS_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(options.page) || 1), pageCount);
  const projects = await db.project.findMany({
    where,
    select: { id: true, name: true, repository: { select: { fullName: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * PROJECTS_PAGE_SIZE,
    take: PROJECTS_PAGE_SIZE,
  });
  const latest = projects.length
    ? await db.$queryRaw<LatestAnalysisRow[]>(Prisma.sql`
        SELECT DISTINCT ON (a.project_id) a.id, a.project_id AS "projectId", a.number, a.status, a.queued_at AS "queuedAt", a.finished_at AS "finishedAt"
        FROM analyses a
        WHERE a.organization_id = ${ctx.organizationId} AND a.project_id IN (${Prisma.join(projects.map((p) => p.id))})
        ORDER BY a.project_id, a.queued_at DESC, a.id DESC`)
    : [];
  const latestByProject = new Map(latest.map((a) => [a.projectId, a]));
  const languages = projects.length
    ? await db.$queryRaw<{ projectId: string; language: string | null }[]>(Prisma.sql`
        SELECT DISTINCT ON (a.project_id) a.project_id AS "projectId", s.languages -> 0 ->> 'language' AS language
        FROM analyses a JOIN analysis_summaries s ON s.analysis_id = a.id
        WHERE a.organization_id = ${ctx.organizationId} AND a.status = 'COMPLETED' AND a.project_id IN (${Prisma.join(projects.map((p) => p.id))})
        ORDER BY a.project_id, a.finished_at DESC, a.id DESC`)
    : [];
  const languageByProject = new Map(languages.map((l) => [l.projectId, l.language]));
  const rows = projects.map((p): ProjectOverviewRow => {
    const analysis = latestByProject.get(p.id);
    const snapshot = options.current.get(p.id);
    return {
      id: p.id,
      name: p.name,
      repository: p.repository?.fullName ?? null,
      primaryLanguage: languageByProject.get(p.id) ?? null,
      latestAnalysis: analysis ? { id: analysis.id, number: analysis.number, status: analysis.status, at: analysis.finishedAt ?? analysis.queuedAt } : null,
      state: projectState(analysis?.status),
      score: snapshot ? computeDebtScore(snapshotPoints(snapshot), snapshot.linesOfCode) : null,
      openIssues: snapshot ? totalIssues(snapshot.counts) : null,
    };
  });
  return { rows, page, pageCount, total };
}
);

export type RecentAnalysis = {
  id: string;
  number: number;
  status: AnalysisStatus;
  project: { id: string; name: string };
  queuedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  /** Files parsed so far (final once the analysis completes); null before parsing starts. */
  filesAnalyzed: number | null;
  durationMs: number | null;
};

export const listRecentAnalyses = tenantService(
async function listRecentAnalyses(ctx: TenantContext, range: ResolvedRange, take = RECENT_LIMIT): Promise<RecentAnalysis[]> {
  assertCan(ctx, 'project:read');
  const rows = await db.analysis.findMany({
    where: {
      organizationId: ctx.organizationId,
      project: { archivedAt: null },
      queuedAt: { lte: range.end, ...(range.start ? { gte: range.start } : {}) },
    },
    select: {
      id: true,
      number: true,
      status: true,
      queuedAt: true,
      startedAt: true,
      finishedAt: true,
      filesAnalyzed: true,
      durationMs: true,
      project: { select: { id: true, name: true } },
    },
    orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }],
    take,
  });
  return rows.map((a) => ({
    id: a.id,
    number: a.number,
    status: a.status,
    project: a.project,
    queuedAt: a.queuedAt,
    startedAt: a.startedAt,
    finishedAt: a.finishedAt,
    filesAnalyzed: a.filesAnalyzed,
    durationMs: a.durationMs ?? (a.startedAt && a.finishedAt ? Math.max(0, a.finishedAt.getTime() - a.startedAt.getTime()) : null),
  }));
}
);

export type RecentIssue = {
  id: string;
  title: string;
  category: IssueCategory;
  severity: Severity;
  status: IssueStatus;
  filePath: string;
  startLine: number;
  projectName: string;
  /** When this finding (same fingerprint) was first reported for the project. */
  detectedAt: Date;
};

/**
 * Issues of the current analyses, newest first by first detection. An issue re-reported by later
 * analyses keeps its original detection date (earliest row with the same project + fingerprint).
 */
export const listRecentIssues = tenantService(
async function listRecentIssues(ctx: TenantContext, analysisIds: readonly string[], range: ResolvedRange, take = RECENT_LIMIT): Promise<RecentIssue[]> {
  assertCan(ctx, 'project:read');
  if (analysisIds.length === 0) return [];
  const since = range.start ? Prisma.sql`AND fs.detected_at >= ${range.start}` : Prisma.empty;
  return db.$queryRaw<RecentIssue[]>(Prisma.sql`
    SELECT i.id, i.title, i.category, i.severity, i.status, i.file_path AS "filePath", i.start_line AS "startLine",
      p.name AS "projectName", fs.detected_at AS "detectedAt"
    FROM analysis_issues i
    JOIN projects p ON p.id = i.project_id
    JOIN LATERAL (
      SELECT MIN(h.created_at) AS detected_at FROM analysis_issues h
      WHERE h.project_id = i.project_id AND h.fingerprint = i.fingerprint AND h.organization_id = ${ctx.organizationId}
    ) fs ON TRUE
    WHERE i.organization_id = ${ctx.organizationId} AND i.analysis_id IN (${Prisma.join(analysisIds)}) ${since}
    ORDER BY fs.detected_at DESC, i.severity DESC, i.id DESC
    LIMIT ${take}`);
}
);

export type ComplexityOverview = {
  /** Unresolved complexity findings in the current analyses. */
  findings: number;
  /** Distinct files with at least one such finding. */
  files: number;
  bySeverity: SeverityCounts;
  topFiles: { projectName: string; filePath: string; findings: number }[];
};

type ComplexityTotalsRow = { findings: number; files: number } & SeverityCounts;

/**
 * Complexity as far as the stored data goes: findings in the COMPLEXITY category. Per-function
 * complexity values (and therefore an average) are not stored until the engine reports file metrics.
 */
export const getComplexityOverview = tenantService(
async function getComplexityOverview(ctx: TenantContext, analysisIds: readonly string[]): Promise<ComplexityOverview> {
  assertCan(ctx, 'project:read');
  if (analysisIds.length === 0) return { findings: 0, files: 0, bySeverity: { critical: 0, high: 0, medium: 0, low: 0, info: 0 }, topFiles: [] };
  const scope = Prisma.sql`i.organization_id = ${ctx.organizationId} AND i.analysis_id IN (${Prisma.join(analysisIds)})
    AND i.category = 'COMPLEXITY' AND i.status IN ('OPEN', 'REOPENED', 'ACKNOWLEDGED')`;
  const [totals, topFiles] = await Promise.all([
    db.$queryRaw<ComplexityTotalsRow[]>(Prisma.sql`
      SELECT COUNT(*)::int AS findings, COUNT(DISTINCT (i.project_id, i.file_path))::int AS files,
        COUNT(*) FILTER (WHERE i.severity = 'CRITICAL')::int AS critical,
        COUNT(*) FILTER (WHERE i.severity = 'HIGH')::int AS high,
        COUNT(*) FILTER (WHERE i.severity = 'MEDIUM')::int AS medium,
        COUNT(*) FILTER (WHERE i.severity = 'LOW')::int AS low,
        COUNT(*) FILTER (WHERE i.severity = 'INFO')::int AS info
      FROM analysis_issues i WHERE ${scope}`),
    db.$queryRaw<{ projectName: string; filePath: string; findings: number }[]>(Prisma.sql`
      SELECT p.name AS "projectName", i.file_path AS "filePath", COUNT(*)::int AS findings
      FROM analysis_issues i JOIN projects p ON p.id = i.project_id
      WHERE ${scope}
      GROUP BY p.name, i.project_id, i.file_path
      ORDER BY findings DESC, MAX(i.severity) DESC, i.file_path ASC
      LIMIT 5`),
  ]);
  const t = totals[0];
  return {
    findings: t?.findings ?? 0,
    files: t?.files ?? 0,
    bySeverity: { critical: t?.critical ?? 0, high: t?.high ?? 0, medium: t?.medium ?? 0, low: t?.low ?? 0, info: t?.info ?? 0 },
    topFiles,
  };
}
);

export type DashboardData = {
  range: ResolvedRange;
  /** State now: each project's latest completed analysis. */
  current: StateSummary;
  /** State at the start of the range; null for "all time" or when nothing was analyzed by then. */
  previous: StateSummary | null;
  projects: ProjectCounts;
  trend: TrendPoint[];
  projectPage: Awaited<ReturnType<typeof listProjectOverview>>;
  recentAnalyses: RecentAnalysis[];
  recentIssues: RecentIssue[];
  complexity: ComplexityOverview;
  /** At least one active project has an analysis that was evaluated for debt. */
  hasCompletedAnalysis: boolean;
  /** Analysis activity and code metrics, independent of debt detection. */
  activity: AnalysisActivity;
  latestProject: LatestAnalyzedProject | null;
};

/** The project whose analysis completed most recently, with that analysis's results. */
export type LatestAnalyzedProject = {
  project: { id: string; name: string };
  repository: string | null;
  analysis: {
    id: string;
    number: number;
    branch: string | null;
    commitSha: string | null;
    finishedAt: Date;
    durationMs: number | null;
    linesOfCode: number | null;
    filesAnalyzed: number | null;
    totalFiles: number | null;
  };
  /** False when the analysis only collected code metrics: then there are no findings to show. */
  debtEvaluated: boolean;
  /** Recomputed from the issues' current status; null when there is too little analyzed code. */
  score: number | null;
  counts: SeverityCounts;
  totalIssues: number;
  securityIssues: number;
  effortMinutes: number;
  /** Unresolved issues per category, most first. */
  categories: { category: IssueCategory; count: number }[];
  /** Code lines per language, from the analysis summary. */
  languages: { language: string; linesOfCode: number }[];
};

export const getLatestAnalyzedProject = tenantService(
async function getLatestAnalyzedProject(ctx: TenantContext): Promise<LatestAnalyzedProject | null> {
  assertCan(ctx, 'project:read');
  const analysis = await db.analysis.findFirst({
    where: { organizationId: ctx.organizationId, status: 'COMPLETED', finishedAt: { not: null }, project: { archivedAt: null } },
    select: {
      id: true,
      number: true,
      branch: true,
      commitSha: true,
      finishedAt: true,
      durationMs: true,
      linesOfCode: true,
      filesAnalyzed: true,
      totalFiles: true,
      debtEvaluatedAt: true,
      repositoryFullName: true,
      project: { select: { id: true, name: true } },
      debtScore: { select: { status: true } },
      summary: { select: { languages: true } },
    },
    orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
  });
  if (!analysis?.finishedAt) return null;

  const groups = analysis.debtEvaluatedAt
    ? await db.analysisIssue.groupBy({
        by: ['severity', 'category'],
        where: { organizationId: ctx.organizationId, analysisId: analysis.id, status: { in: ['OPEN', 'REOPENED', 'ACKNOWLEDGED'] } },
        _count: { _all: true },
        _sum: { confidenceScore: true, effortMinutes: true },
      })
    : [];
  const counts: SeverityCounts = { ...ZERO_COUNTS };
  const byCategory = new Map<IssueCategory, number>();
  let points = 0;
  let effortMinutes = 0;
  let securityIssues = 0;
  for (const g of groups) {
    counts[g.severity.toLowerCase() as keyof SeverityCounts] += g._count._all;
    byCategory.set(g.category, (byCategory.get(g.category) ?? 0) + g._count._all);
    effortMinutes += g._sum.effortMinutes ?? 0;
    if (g.category === 'SECURITY') securityIssues += g._count._all;
    // Security findings are counted but add no points (docs/DEBT_SCORE_METHODOLOGY.md).
    if (!UNSCORED_CATEGORIES.has(g.category)) points += (SEVERITY_WEIGHTS[g.severity] * (g._sum.confidenceScore ?? 0)) / 100;
  }
  const scorable = Boolean(analysis.debtEvaluatedAt) && analysis.debtScore?.status !== 'INSUFFICIENT_DATA';
  const languages = (Array.isArray(analysis.summary?.languages) ? (analysis.summary.languages as { language?: unknown; codeLines?: unknown }[]) : [])
    .flatMap((entry) => (typeof entry.language === 'string' && typeof entry.codeLines === 'number' && entry.codeLines > 0 ? [{ language: entry.language, linesOfCode: entry.codeLines }] : []))
    .sort((a, b) => b.linesOfCode - a.linesOfCode);

  return {
    project: analysis.project,
    repository: analysis.repositoryFullName,
    analysis: {
      id: analysis.id,
      number: analysis.number,
      branch: analysis.branch,
      commitSha: analysis.commitSha,
      finishedAt: analysis.finishedAt,
      durationMs: analysis.durationMs,
      linesOfCode: analysis.linesOfCode,
      filesAnalyzed: analysis.filesAnalyzed,
      totalFiles: analysis.totalFiles,
    },
    debtEvaluated: Boolean(analysis.debtEvaluatedAt),
    score: scorable ? computeDebtScore(points, analysis.linesOfCode) : null,
    counts,
    totalIssues: totalIssues(counts),
    securityIssues,
    effortMinutes,
    categories: [...byCategory].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count || a.category.localeCompare(b.category)),
    languages,
  };
}
);

/** Everything the dashboard renders, for one organization and date range. */
export const getDashboardData = tenantService(
async function getDashboardData(ctx: TenantContext, options: { range: RangeKey; page?: number; now?: Date }): Promise<DashboardData> {
  assertCan(ctx, 'project:read');
  const range = resolveRange(options.range, options.now ?? new Date());
  const [snapshots, projects, recentAnalyses, activity, latestProject] = await Promise.all([
    getAnalysisSnapshots(ctx, range.previousStart),
    getProjectCounts(ctx),
    listRecentAnalyses(ctx, range),
    getAnalysisActivity(ctx),
    getLatestAnalyzedProject(ctx),
  ]);
  const currentState = stateAsOf(snapshots, range.end);
  const previousState = range.start ? stateAsOf(snapshots, range.start) : null;
  const analysisIds = [...currentState.values()].map((s) => s.analysisId);
  const [projectPage, recentIssues, complexity] = await Promise.all([
    listProjectOverview(ctx, { page: options.page ?? 1, current: currentState }),
    listRecentIssues(ctx, analysisIds, range),
    getComplexityOverview(ctx, analysisIds),
  ]);
  return {
    range,
    current: summarizeState(currentState),
    previous: previousState && previousState.size > 0 ? summarizeState(previousState) : null,
    projects,
    trend: buildTrend(snapshots, range),
    projectPage,
    recentAnalyses,
    recentIssues,
    complexity,
    hasCompletedAnalysis: currentState.size > 0,
    activity,
    latestProject,
  };
}
);

/**
 * One project of the caller's organization (for the project page): its latest analysis, the code
 * metrics of its latest completed analysis, and — only when that analysis was evaluated for debt —
 * its issue counts and score.
 */
export const getProjectOverview = tenantService(
async function getProjectOverview(ctx: TenantContext, projectId: string) {
  assertCan(ctx, 'project:read');
  const scope = { organizationId: ctx.organizationId, projectId };
  const [latestAnalysis, completed, evaluated] = await Promise.all([
    db.analysis.findFirst({ where: scope, select: { id: true, number: true, status: true, queuedAt: true, finishedAt: true }, orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }] }),
    db.analysis.findFirst({
      where: { ...scope, status: 'COMPLETED', finishedAt: { not: null } },
      select: { id: true, number: true, finishedAt: true, linesOfCode: true, filesAnalyzed: true, totalFiles: true },
      orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
    }),
    db.analysis.findFirst({
      where: { ...scope, status: 'COMPLETED', finishedAt: { not: null }, debtEvaluatedAt: { not: null } },
      select: { id: true, number: true, linesOfCode: true, debtScore: { select: { status: true } } },
      orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
    }),
  ]);
  if (!evaluated) return { latestAnalysis, completed, evaluated: null, counts: null, score: null };
  const groups = await db.analysisIssue.groupBy({
    by: ['severity', 'category'],
    where: { organizationId: ctx.organizationId, analysisId: evaluated.id, status: { in: ['OPEN', 'REOPENED', 'ACKNOWLEDGED'] } },
    _count: { _all: true },
    _sum: { confidenceScore: true },
  });
  const counts: SeverityCounts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  let points = 0;
  for (const g of groups) {
    counts[g.severity.toLowerCase() as keyof SeverityCounts] += g._count._all;
    // Security findings are counted but add no points (docs/DEBT_SCORE_METHODOLOGY.md).
    if (!UNSCORED_CATEGORIES.has(g.category)) points += (SEVERITY_WEIGHTS[g.severity] * (g._sum.confidenceScore ?? 0)) / 100;
  }
  const scorable = evaluated.debtScore?.status !== 'INSUFFICIENT_DATA';
  return { latestAnalysis, completed, evaluated, counts, score: scorable ? computeDebtScore(points, evaluated.linesOfCode) : null };
}
);
