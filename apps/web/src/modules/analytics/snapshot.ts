import 'server-only';

import { createHash } from 'node:crypto';

import { computeDebtScore } from '@cdr/analysis-engine';
import { Prisma } from '@cdr/db';

import { compareRuleRuns } from '@/modules/analysis/compare';
import type { Db } from '@/server/db-types';
import { aggregateFiles, aggregateIssues, aggregateLanguages, aggregateLifecycle, aggregateManualChanges, EMPTY_FILES, EMPTY_ISSUES, EMPTY_LIFECYCLE, EMPTY_MANUAL } from './aggregates';

/*
 * Trend snapshots (docs/HISTORICAL_SNAPSHOTS.md): one row per completed analysis with the values
 * the analytics charts read. A snapshot is calculated only from rows the analysis itself wrote —
 * issues, files, rule runs, score, events — and from the analysis before it on the same branch.
 *
 * Writing is idempotent: the row is replaced by a fresh calculation, so it can be repeated at any
 * time. It is repeated when a user changes the status of an issue, because open and resolved
 * counts are part of the snapshot.
 */

/** Raised when the calculation changes; older rows are rebuilt on their next read. */
export const SNAPSHOT_VERSION = 1;

const RUNS = { ruleId: true, ruleVersion: true, status: true, thresholds: true, severityOverride: true } satisfies Prisma.AnalysisRuleRunSelect;
type Run = Prisma.AnalysisRuleRunGetPayload<{ select: typeof RUNS }>;

const stableJson = (value: Prisma.JsonValue | null): string => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  return JSON.stringify(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
};

/** Identifies how the rules ran: two analyses with the same signature count issues the same way. */
export function rulesSignature(runs: readonly Run[]): string {
  const lines = runs.map((run) => `${run.ruleId}@${run.ruleVersion}:${run.status}:${stableJson(run.thresholds)}:${run.severityOverride ?? ''}`).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);
}

/**
 * Calculates and stores the snapshot of one analysis. Returns false — and removes a stale
 * snapshot — when the analysis has no debt results (not completed, or completed before debt
 * detection existed): such an analysis is absent from the trends, never a zero.
 */
export async function writeTrendSnapshot(client: Db, analysisId: string): Promise<boolean> {
  const analysis = await client.analysis.findUnique({
    where: { id: analysisId },
    select: { id: true, organizationId: true, projectId: true, branch: true, status: true, finishedAt: true, debtEvaluatedAt: true, totalFiles: true, debtScore: true, ruleRuns: { select: RUNS } },
  });
  if (!analysis || analysis.status !== 'COMPLETED' || !analysis.finishedAt || !analysis.debtEvaluatedAt || !analysis.debtScore) {
    await client.analysisTrendSnapshot.deleteMany({ where: { analysisId } });
    return false;
  }
  const { organizationId, projectId } = analysis;
  const recorded = analysis.debtScore;

  // The analysis before this one on the same branch. Analyses of other branches are never compared.
  const previous = await client.analysis.findFirst({
    where: { organizationId, projectId, branch: analysis.branch, status: 'COMPLETED', debtEvaluatedAt: { not: null }, finishedAt: { lt: analysis.finishedAt }, id: { not: analysis.id } },
    select: { id: true, ruleRuns: { select: RUNS } },
    orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
  });
  const rules = previous ? compareRuleRuns(previous.ruleRuns, analysis.ruleRuns) : null;

  const [issues, manual, files, languages, lifecycle, parsers, scored] = await Promise.all([
    aggregateIssues(client, organizationId, [analysis.id]),
    aggregateManualChanges(client, organizationId, [analysis.id]),
    aggregateFiles(client, [analysis.id]),
    aggregateLanguages(client, analysis.id),
    previous && rules ? aggregateLifecycle(client, organizationId, [{ head: analysis.id, base: previous.id, rules: rules.comparable }]) : null,
    client.analysisFile.findMany({ where: { analysisId: analysis.id, parser: { not: null } }, select: { parser: true }, distinct: ['parser'], orderBy: { parser: 'asc' } }),
    client.analysisIssue.findMany({ where: { organizationId, analysisId: analysis.id }, select: { severity: true, confidenceScore: true, category: true, filePath: true, scopeLine: true, effortMinutes: true, status: true } }),
  ]);
  const counts = issues.get(analysis.id) ?? EMPTY_ISSUES;
  const changes = manual.get(analysis.id) ?? EMPTY_MANUAL;
  const measured = files.get(analysis.id) ?? EMPTY_FILES;
  const moved = lifecycle ? (lifecycle.get(analysis.id) ?? EMPTY_LIFECYCLE) : null;

  // The score with the issues' statuses as they are now: P08's formula, the recorded code size.
  const live = computeDebtScore(
    scored.map((issue) => ({ ...issue, confidence: issue.confidenceScore })),
    { codeLines: recorded.linesOfCode, parsedFiles: 1, failedFiles: 0, parsedLanguageLines: 1, otherLanguageLines: 0, rulesCompleted: 1, rulesFailed: 0 },
  );

  const data = {
    snapshotVersion: SNAPSHOT_VERSION,
    branch: analysis.branch,
    snapshotDate: analysis.finishedAt,
    previousAnalysisId: previous?.id ?? null,
    scoreStatus: recorded.status,
    technicalDebtScore: recorded.status === 'OK' ? live.score : null,
    methodologyVersion: recorded.methodologyVersion,
    rulesSignature: rulesSignature(analysis.ruleRuns),
    parserSignature: parsers.map((row) => row.parser).join(', '),
    excludedRules: rules?.excluded.length ?? 0,
    totalIssues: counts.total,
    openIssues: counts.open,
    acknowledgedIssues: counts.acknowledged,
    resolvedIssues: counts.resolved,
    ignoredIssues: counts.ignored,
    criticalIssues: counts.critical,
    highIssues: counts.high,
    mediumIssues: counts.medium,
    lowIssues: counts.low,
    infoIssues: counts.info,
    newIssues: moved?.new ?? null,
    reappearedIssues: moved?.reappeared ?? null,
    persistentIssues: moved?.persistent ?? null,
    disappearedIssues: moved?.disappeared ?? null,
    unverifiedGoneIssues: moved?.unverifiedGone ?? null,
    manuallyResolved: changes.resolved,
    manuallyIgnored: changes.ignored,
    manuallyReopened: changes.reopened,
    estimatedEffortMinutes: counts.remainingEffort,
    detectedEffortMinutes: counts.detectedEffort,
    newEffortMinutes: moved?.newEffort ?? null,
    removedEffortMinutes: moved?.removedEffort ?? null,
    totalFiles: analysis.totalFiles ?? measured.analyzedFiles,
    analyzedFiles: measured.analyzedFiles,
    totalLines: measured.totalLines,
    codeLines: measured.codeLines,
    functionCount: measured.functionCount,
    functionsMeasured: measured.functionsMeasured,
    averageComplexity: measured.averageComplexity,
    maximumComplexity: measured.maximumComplexity,
    averageFunctionLength: measured.averageFunctionLength,
    highComplexityFunctions: measured.highComplexityFunctions,
    largeFiles: measured.largeFiles,
    deepNestingFiles: measured.deepNestingFiles,
    languages: languages as unknown as Prisma.InputJsonValue,
  };
  await client.analysisTrendSnapshot.upsert({ where: { analysisId: analysis.id }, create: { organizationId, projectId, analysisId: analysis.id, ...data }, update: data });
  return true;
}

/** At most this many missing snapshots are built while answering one request. */
export const BACKFILL_BATCH = 25;

/**
 * Builds the snapshots a project lacks: analyses completed before snapshots existed, or written
 * by an older calculation. Oldest first, because a snapshot compares with the analysis before it.
 * Returns how many analyses still wait, so the caller can say that the history is incomplete.
 */
export async function ensureTrendSnapshots(client: Db, organizationId: string, projectId: string, limit = BACKFILL_BATCH): Promise<{ built: number; pending: number }> {
  const missing = await client.analysis.findMany({
    where: {
      organizationId,
      projectId,
      status: 'COMPLETED',
      debtEvaluatedAt: { not: null },
      debtScore: { isNot: null },
      OR: [{ trendSnapshot: { is: null } }, { trendSnapshot: { is: { snapshotVersion: { lt: SNAPSHOT_VERSION } } } }],
    },
    select: { id: true },
    orderBy: [{ finishedAt: 'asc' }, { id: 'asc' }],
    take: limit + 1,
  });
  let built = 0;
  for (const analysis of missing.slice(0, limit)) if (await writeTrendSnapshot(client, analysis.id)) built += 1;
  return { built, pending: Math.max(0, missing.length - limit) };
}
