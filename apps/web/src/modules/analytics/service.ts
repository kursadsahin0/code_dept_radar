import 'server-only';

import { Prisma } from '@cdr/db';

import type { TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { issueFilterSql, type IssueFilter } from './aggregates';
import { findFileMoves, type FileMove, type MoveMatch } from './file-identity';
import { fileHistorySchema, type AnalyticsFilterInput } from './schemas';
import { analyticsOverview, complexityTrend, healthTrend, historicalInsights, issueTrend, languageHistory, lifecycleTrend, remediationProgress } from './trends';
import { loadAnalyticsWindow, type AnalyticsWindow } from './window';
import { tenantService } from '@/server/tenant-scope';

/*
 * Historical analytics of a project (docs/P10_HISTORICAL_ANALYTICS.md). Every function authorizes
 * the caller, resolves the same window of analyses (project, branch, date range, filters) and
 * derives one view from it. Nothing is cached outside the database: the stored snapshots are the
 * precomputed part, and they are keyed by analysis, which belongs to exactly one organization.
 */

export const HOTSPOT_HISTORY_LIMIT = 10;

type Input = AnalyticsFilterInput;

/** What every answer carries, so a client can show what the numbers cover. */
function scopeOf(window: AnalyticsWindow) {
  return {
    project: window.project,
    range: window.range,
    branch: window.branch,
    defaultBranch: window.defaultBranch,
    filter: { severity: window.filter.severity ?? null, category: window.filter.category ?? null, language: window.filter.language ?? null, status: window.filter.status ?? null },
    issueFiltered: window.issueFiltered,
    analyses: window.points.length,
    truncated: window.truncated,
    pendingSnapshots: window.pendingSnapshots,
  };
}

type FileCount = { filePath: string; issues: number; critical: number; high: number; medium: number; low: number; info: number };

function countByFile(organizationId: string, analysisId: string, filter: IssueFilter, paths: readonly string[] | null) {
  return db.$queryRaw<FileCount[]>(Prisma.sql`
    SELECT i.file_path AS "filePath",
           COUNT(*)::int AS issues,
           COUNT(*) FILTER (WHERE i.severity = 'CRITICAL')::int AS critical,
           COUNT(*) FILTER (WHERE i.severity = 'HIGH')::int AS high,
           COUNT(*) FILTER (WHERE i.severity = 'MEDIUM')::int AS medium,
           COUNT(*) FILTER (WHERE i.severity = 'LOW')::int AS low,
           COUNT(*) FILTER (WHERE i.severity = 'INFO')::int AS info
    FROM analysis_issues i
    WHERE i.organization_id = ${organizationId} AND i.analysis_id = ${analysisId} AND i.status IN ('OPEN', 'REOPENED', 'ACKNOWLEDGED')
      ${paths ? Prisma.sql`AND i.file_path = ANY(${[...paths]}::text[])` : Prisma.empty} ${issueFilterSql('i', filter)}
    GROUP BY i.file_path
    ORDER BY COUNT(*) DESC, i.file_path ASC
    LIMIT ${HOTSPOT_HISTORY_LIMIT}`);
}

/**
 * The files with the most unresolved issues in the latest analysis of the window, against the
 * analysis before it. A file is matched by its path, or — when no file existed at the path before —
 * by a verified move (file-identity.ts). `previousIssues` is null, not zero, when the file has no
 * counterpart in the previous analysis.
 */
async function hotspotsOf(window: AnalyticsWindow) {
  const head = window.points.at(-1);
  if (!head) return { head: null, base: null, files: [], matchedBy: 'PATH_AND_MOVES' as const };
  const { organizationId } = window;
  const top = await countByFile(organizationId, head.analysisId, window.issueFilter, null);
  const paths = top.map((row) => row.filePath);
  const baseId = head.previousAnalysisId;
  const [base, measured, existed, seen] = await Promise.all([
    baseId ? db.analysis.findFirst({ where: { id: baseId, organizationId }, select: { id: true, number: true, finishedAt: true } }) : null,
    paths.length > 0 ? db.analysisFile.findMany({ where: { analysisId: head.analysisId, filePath: { in: paths } }, select: { filePath: true, maxComplexity: true, totalComplexity: true, codeLines: true } }) : [],
    baseId && paths.length > 0 ? db.analysisFile.findMany({ where: { analysisId: baseId, filePath: { in: paths } }, select: { filePath: true } }) : [],
    paths.length > 0
      ? db.$queryRaw<{ filePath: string; first: Date; last: Date; analyses: number }[]>(Prisma.sql`
          SELECT i.file_path AS "filePath", MIN(a.finished_at) AS first, MAX(a.finished_at) AS last, COUNT(DISTINCT a.id)::int AS analyses
          FROM analyses a JOIN analysis_issues i ON i.analysis_id = a.id
          WHERE a.organization_id = ${organizationId} AND a.project_id = ${window.project.id} AND a.branch IS NOT DISTINCT FROM ${window.branch}
            AND a.status = 'COMPLETED' AND a.finished_at IS NOT NULL AND i.file_path = ANY(${paths}::text[]) ${issueFilterSql('i', window.issueFilter)}
          GROUP BY i.file_path`)
      : [],
  ]);
  // Paths with no file in the previous analysis: were they moved there from another path?
  const fresh = baseId ? paths.filter((path) => !existed.some((entry) => entry.filePath === path)) : [];
  const moves = baseId ? await findFileMoves(db, baseId, head.analysisId, { to: fresh }) : [];
  const earlierPath = (path: string) => moves.find((move) => move.to === path)?.from ?? path;
  const before = baseId && paths.length > 0 ? await countByFile(organizationId, baseId, window.issueFilter, paths.map(earlierPath)) : [];
  return {
    head: { analysisId: head.analysisId, number: head.number, date: head.date },
    base: base ? { analysisId: base.id, number: base.number, date: base.finishedAt?.toISOString() ?? null } : null,
    /** A file is its path, plus moves verified by an identical content or structure hash. */
    matchedBy: 'PATH_AND_MOVES' as const,
    files: top.map((row) => {
      const metrics = measured.find((entry) => entry.filePath === row.filePath);
      const history = seen.find((entry) => entry.filePath === row.filePath);
      const move = moves.find((entry) => entry.to === row.filePath) ?? null;
      const earlier = before.find((entry) => entry.filePath === earlierPath(row.filePath));
      const existedBefore = move !== null || existed.some((entry) => entry.filePath === row.filePath);
      return {
        filePath: row.filePath,
        issues: row.issues,
        /** Null when there is no previous analysis, or the file has no counterpart in it. */
        previousIssues: !baseId ? null : earlier ? earlier.issues : existedBefore ? 0 : null,
        existedBefore: baseId ? existedBefore || Boolean(earlier) : null,
        /** The file's path in the previous analysis, when it was moved or renamed since. */
        movedFrom: move ? { path: move.from, match: move.match } : null,
        bySeverity: { CRITICAL: row.critical, HIGH: row.high, MEDIUM: row.medium, LOW: row.low, INFO: row.info },
        maxComplexity: metrics?.maxComplexity ?? null,
        totalComplexity: metrics?.totalComplexity ?? null,
        codeLines: metrics?.codeLines ?? null,
        /** First and last analysis of the branch that reported an issue at this path. */
        firstDetectedAt: history?.first.toISOString() ?? null,
        lastDetectedAt: history?.last.toISOString() ?? null,
        analysesWithIssues: history?.analyses ?? 0,
      };
    }),
  };
}

export type HotspotHistory = Awaited<ReturnType<typeof hotspotsOf>>;

/** Everything the analytics page shows, from one window. */
export const getProjectAnalytics = tenantService(
async function getProjectAnalytics(ctx: TenantContext, projectId: string, input: Input = {}, now: Date = new Date()) {
  const window = await loadAnalyticsWindow(ctx, projectId, input, now);
  const hotspots = await hotspotsOf(window);
  const { points } = window;
  return {
    ...scopeOf(window),
    branches: window.branches,
    languages: window.languages,
    activity: window.activity,
    totalAnalyses: window.totalAnalyses,
    lastAnalysis: window.lastAnalysis,
    hasResults: window.hasResults,
    overview: analyticsOverview(points),
    health: healthTrend(points),
    issues: issueTrend(points),
    lifecycle: lifecycleTrend(points),
    complexity: complexityTrend(points),
    languageHistory: languageHistory(points),
    remediation: remediationProgress(points),
    hotspots,
    insights: historicalInsights(points, hotspots.files),
  };
}
);

export type ProjectAnalytics = Awaited<ReturnType<typeof getProjectAnalytics>>;

export const getAnalyticsOverview = tenantService(
async function getAnalyticsOverview(ctx: TenantContext, projectId: string, input: Input = {}, now: Date = new Date()) {
  const window = await loadAnalyticsWindow(ctx, projectId, input, now);
  return { ...scopeOf(window), branches: window.branches, languages: window.languages, activity: window.activity, totalAnalyses: window.totalAnalyses, lastAnalysis: window.lastAnalysis, hasResults: window.hasResults, overview: analyticsOverview(window.points) };
}
);

const derived =
  <T>(derive: (points: AnalyticsWindow['points']) => T) =>
  tenantService(async (ctx: TenantContext, projectId: string, input: Input = {}, now: Date = new Date()) => {
    const window = await loadAnalyticsWindow(ctx, projectId, input, now);
    return { ...scopeOf(window), ...derive(window.points) };
  });

export const getHealthTrend = derived(healthTrend);
export const getIssueTrend = derived(issueTrend);
export const getIssueLifecycleTrend = derived(lifecycleTrend);
export const getComplexityTrend = derived(complexityTrend);
export const getLanguageHistory = derived(languageHistory);
export const getRemediationProgress = derived(remediationProgress);

export const getHotspotHistory = tenantService(
async function getHotspotHistory(ctx: TenantContext, projectId: string, input: Input = {}, now: Date = new Date()) {
  const window = await loadAnalyticsWindow(ctx, projectId, input, now);
  return { ...scopeOf(window), ...(await hotspotsOf(window)) };
}
);

export const getHistoricalInsights = tenantService(
async function getHistoricalInsights(ctx: TenantContext, projectId: string, input: Input = {}, now: Date = new Date()) {
  const window = await loadAnalyticsWindow(ctx, projectId, input, now);
  return { ...scopeOf(window), ...historicalInsights(window.points, (await hotspotsOf(window)).files) };
}
);

type PathCounts = { analysisId: string; issues: number; detected: number; critical: number; high: number; medium: number; low: number; info: number };

/** Issues and the file row at one path, in each of the given analyses. */
async function loadPath(window: AnalyticsWindow, ids: readonly string[], path: string) {
  if (ids.length === 0) return { counts: [] as PathCounts[], files: [] as { analysisId: string; parserStatus: string; codeLines: number | null; maxComplexity: number | null; totalComplexity: number | null }[] };
  const [counts, files] = await Promise.all([
    db.$queryRaw<PathCounts[]>(Prisma.sql`
      SELECT i.analysis_id AS "analysisId",
             COUNT(*) FILTER (WHERE i.status IN ('OPEN', 'REOPENED', 'ACKNOWLEDGED'))::int AS issues,
             COUNT(*)::int AS detected,
             COUNT(*) FILTER (WHERE i.status IN ('OPEN', 'REOPENED', 'ACKNOWLEDGED') AND i.severity = 'CRITICAL')::int AS critical,
             COUNT(*) FILTER (WHERE i.status IN ('OPEN', 'REOPENED', 'ACKNOWLEDGED') AND i.severity = 'HIGH')::int AS high,
             COUNT(*) FILTER (WHERE i.status IN ('OPEN', 'REOPENED', 'ACKNOWLEDGED') AND i.severity = 'MEDIUM')::int AS medium,
             COUNT(*) FILTER (WHERE i.status IN ('OPEN', 'REOPENED', 'ACKNOWLEDGED') AND i.severity = 'LOW')::int AS low,
             COUNT(*) FILTER (WHERE i.status IN ('OPEN', 'REOPENED', 'ACKNOWLEDGED') AND i.severity = 'INFO')::int AS info
      FROM analysis_issues i
      WHERE i.organization_id = ${window.organizationId} AND i.analysis_id = ANY(${[...ids]}::text[]) AND i.file_path = ${path} ${issueFilterSql('i', window.issueFilter)}
      GROUP BY i.analysis_id`),
    db.analysisFile.findMany({ where: { analysisId: { in: [...ids] }, filePath: path }, select: { analysisId: true, parserStatus: true, codeLines: true, maxComplexity: true, totalComplexity: true } }),
  ]);
  return { counts, files };
}

/** A file is followed back through at most this many moves in one history. */
export const MAX_FOLLOWED_MOVES = 10;

export type FileRename = { analysisId: string; number: number; from: string; to: string; match: MoveMatch };

/**
 * One file across the analyses of the window. The file is followed by its path; where the path
 * starts, the analysis before is searched for a verified move (file-identity.ts) and the history
 * continues under the earlier path. `present` says whether the file existed in that analysis;
 * where it did not, the issue count is null. A start that no move explains stays a start.
 */
export const getFileHistory = tenantService(
async function getFileHistory(ctx: TenantContext, projectId: string, input: Input & { path?: unknown } = {}, now: Date = new Date()) {
  const { path: rawPath, ...filters } = input;
  const { path } = fileHistorySchema.parse({ path: rawPath });
  const window = await loadAnalyticsWindow(ctx, projectId, filters, now);
  const ids = window.points.map((point) => point.analysisId);

  // Newest first: the requested path, then each earlier path the file had.
  const names: string[] = ids.map(() => path);
  const renames: FileRename[] = [];
  let data = await loadPath(window, ids, path);
  const loaded = new Map([[path, data]]);
  const presentAt = (index: number) => data.files.some((entry) => entry.analysisId === ids[index]) || data.counts.some((entry) => entry.analysisId === ids[index]);
  for (let index = ids.length - 1; index >= 1 && renames.length < MAX_FOLLOWED_MOVES; index -= 1) {
    const current = names[index] as string;
    if (!presentAt(index) || presentAt(index - 1)) continue;
    const [move] = await findFileMoves(db, ids[index - 1] as string, ids[index] as string, { to: [current] });
    if (!move) break;
    const point = window.points[index];
    if (point) renames.unshift({ analysisId: point.analysisId, number: point.number, from: move.from, to: move.to, match: move.match });
    for (let earlier = index - 1; earlier >= 0; earlier -= 1) names[earlier] = move.from;
    data = await loadPath(window, ids.slice(0, index), move.from);
    loaded.set(move.from, data);
  }

  const points = window.points.map((point, index) => {
    const name = names[index] as string;
    const source = loaded.get(name);
    const file = source?.files.find((entry) => entry.analysisId === point.analysisId);
    const count = source?.counts.find((entry) => entry.analysisId === point.analysisId);
    const present = Boolean(file) || Boolean(count);
    return {
      analysisId: point.analysisId,
      number: point.number,
      date: point.date,
      /** The path the file had in this analysis. */
      path: name,
      present,
      /** PARSED, SKIPPED or FAILED; null when no file row exists at the path. */
      parserStatus: file?.parserStatus ?? null,
      issues: present ? (count?.issues ?? 0) : null,
      detected: present ? (count?.detected ?? 0) : null,
      bySeverity: present ? { CRITICAL: count?.critical ?? 0, HIGH: count?.high ?? 0, MEDIUM: count?.medium ?? 0, LOW: count?.low ?? 0, INFO: count?.info ?? 0 } : null,
      codeLines: file?.codeLines ?? null,
      maxComplexity: file?.maxComplexity ?? null,
      totalComplexity: file?.totalComplexity ?? null,
    };
  });
  const firstPresent = points.findIndex((point) => point.present);
  const lastPresent = points.findLastIndex((point) => point.present);
  const absentAtEnd = points.length > 0 && firstPresent >= 0 && points.at(-1)?.present === false;
  // The path ends inside the window: did the file continue under another path?
  let movedTo: (FileMove & { number: number }) | null = null;
  const after = window.points[lastPresent + 1];
  if (absentAtEnd && after) {
    const [move] = await findFileMoves(db, ids[lastPresent] as string, after.analysisId, { from: [path] });
    if (move) movedTo = { ...move, number: after.number };
  }
  return {
    ...scopeOf(window),
    path,
    matchedBy: 'PATH_AND_MOVES' as const,
    points,
    presentIn: points.filter((point) => point.present).length,
    /** Moves and renames that were followed, oldest first. */
    renames,
    /** The file has no counterpart in the older analyses of the window: created then, or moved in a way that could not be verified. */
    appearsAfterStart: firstPresent > 0 ? (points[firstPresent]?.number ?? null) : null,
    /** The path has no file in the latest analysis: deleted, or moved (see movedTo). */
    absentAtEnd,
    /** Where the file went, when its move out of this path could be verified. */
    movedTo,
  };
}
);

export type FileHistory = Awaited<ReturnType<typeof getFileHistory>>;
