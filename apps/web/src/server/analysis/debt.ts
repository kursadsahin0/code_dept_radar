import 'server-only';

import {
  computeDebtScore,
  confidenceBand,
  getDebtRule,
  type DebtReport,
  type DebtScoreResult,
  type DebtSeverity,
  type DetectedIssue,
  type RepositoryMetrics,
  type RuleSettingsMap,
  type ScoreCoverage,
} from '@cdr/analysis-engine';
import { Prisma } from '@cdr/db';
import type { IssueStatus } from '@cdr/db/enums';
import { UNRESOLVED_ISSUE_STATUSES } from '@cdr/shared/domain';

import type { Db } from '../db-types';

/*
 * Debt persistence: what the detection engine found becomes issue rows, rule runs, issue history
 * and the analysis' debt score. Runs inside the transaction that completes the analysis, so an
 * analysis is never visible with half of its findings.
 *
 * Issue rows belong to one analysis. The identity of a finding across analyses is its fingerprint;
 * statuses decided by users are carried from analysis to analysis (docs/ISSUE_LIFECYCLE.md).
 */

const CHUNK = 1_000;
const SEVERITIES: readonly DebtSeverity[] = ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

/** Per-project rule configuration, in the shape the engine takes. Invalid stored values are ignored by the engine. */
export async function loadRuleSettings(client: Db, projectId: string): Promise<RuleSettingsMap> {
  const rows = await client.debtRuleConfiguration.findMany({ where: { projectId }, select: { ruleId: true, enabled: true, thresholds: true, severityOverride: true } });
  const settings: Record<string, { enabled: boolean; thresholds: Record<string, number>; severityOverride: DebtSeverity | null }> = {};
  for (const row of rows) {
    const thresholds: Record<string, number> = {};
    if (row.thresholds && typeof row.thresholds === 'object' && !Array.isArray(row.thresholds)) {
      for (const [key, value] of Object.entries(row.thresholds)) if (typeof value === 'number') thresholds[key] = value;
    }
    settings[row.ruleId] = { enabled: row.enabled, thresholds, severityOverride: row.severityOverride };
  }
  return settings;
}

/** What the score rests on, taken from the collected metrics and the rule runs. */
export function scoreCoverage(metrics: RepositoryMetrics, report: DebtReport): ScoreCoverage {
  let parsedLanguageLines = 0;
  let otherLanguageLines = 0;
  for (const language of metrics.languages) {
    if (language.parsed) parsedLanguageLines += language.totalLines;
    else otherLanguageLines += language.totalLines;
  }
  return {
    codeLines: metrics.codeLines,
    parsedFiles: metrics.analyzedFiles,
    failedFiles: metrics.failedFiles,
    parsedLanguageLines,
    otherLanguageLines,
    rulesCompleted: report.rules.filter((rule) => rule.status === 'COMPLETED').length,
    rulesFailed: report.rules.filter((rule) => rule.status === 'FAILED').length,
  };
}

type PriorRow = {
  fingerprint: string;
  analysisId: string;
  status: IssueStatus;
  firstDetectedAt: Date;
  statusChangedAt: Date | null;
  statusChangedById: string | null;
  statusNote: string | null;
};

const isUnresolved = (status: IssueStatus) => (UNRESOLVED_ISSUE_STATUSES as readonly IssueStatus[]).includes(status);

/**
 * The status a detected issue starts this analysis with.
 * - never seen: OPEN
 * - present in the previous analysis: its status there, whatever it is — a decision made by a
 *   user (resolved, ignored) is never reverted by the engine
 * - seen before, but absent from the previous analysis: it came back. An issue nobody had closed
 *   becomes REOPENED; one a user had closed keeps that status
 */
export function carriedStatus(prior: Pick<PriorRow, 'status'> | undefined, inPreviousAnalysis: boolean): { status: IssueStatus; event: 'DETECTED' | 'REAPPEARED' | null } {
  if (!prior) return { status: 'OPEN', event: 'DETECTED' };
  if (inPreviousAnalysis) return { status: prior.status, event: null };
  return { status: isUnresolved(prior.status) ? 'REOPENED' : prior.status, event: 'REAPPEARED' };
}

export type DebtWriteInput = { analysisId: string; organizationId: string; projectId: string; report: DebtReport; metrics: RepositoryMetrics; at: Date };

/** Writes the debt results of one analysis and returns the fields to set on the analysis row. */
export async function writeDebtResults(tx: Db, input: DebtWriteInput): Promise<{ healthScore: number | null; debtMinutes: number; debtEvaluatedAt: Date }> {
  const { analysisId, organizationId, projectId, report, at } = input;

  // The detector reports each fingerprint once; a repeat would violate the unique key, so the first wins.
  const seen = new Set<string>();
  const detected: DetectedIssue[] = [];
  for (const issue of report.issues) {
    if (seen.has(issue.fingerprint)) continue;
    seen.add(issue.fingerprint);
    detected.push(issue);
  }

  const previous = await tx.analysis.findFirst({
    where: { projectId, organizationId, status: 'COMPLETED', debtEvaluatedAt: { not: null }, id: { not: analysisId } },
    select: { id: true },
    orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
  });

  // Latest earlier row of every fingerprint of the project.
  const priorRows = previous
    ? await tx.$queryRaw<PriorRow[]>(Prisma.sql`
        SELECT DISTINCT ON (i.fingerprint) i.fingerprint, i.analysis_id AS "analysisId", i.status, i.first_detected_at AS "firstDetectedAt",
          i.status_changed_at AS "statusChangedAt", i.status_changed_by_id AS "statusChangedById", i.status_note AS "statusNote"
        FROM analysis_issues i JOIN analyses a ON a.id = i.analysis_id
        WHERE i.project_id = ${projectId} AND i.organization_id = ${organizationId} AND i.analysis_id <> ${analysisId}
        ORDER BY i.fingerprint, a.finished_at DESC NULLS LAST, a.id DESC`)
    : [];
  const prior = new Map(priorRows.map((row) => [row.fingerprint, row]));

  const events: Prisma.IssueEventCreateManyInput[] = [];
  const rows: Prisma.AnalysisIssueCreateManyInput[] = detected.map((issue) => {
    const before = prior.get(issue.fingerprint);
    const { status, event } = carriedStatus(before, before !== undefined && before.analysisId === previous?.id);
    if (event) events.push({ organizationId, projectId, analysisId, fingerprint: issue.fingerprint, type: event, fromStatus: before?.status ?? null, toStatus: status, createdAt: at });
    const changed = before !== undefined && status !== before.status;
    return {
      organizationId,
      projectId,
      analysisId,
      fingerprint: issue.fingerprint,
      ruleId: issue.ruleId,
      ruleVersion: issue.ruleVersion,
      category: issue.category,
      severity: issue.severity,
      confidence: confidenceBand(issue.confidence),
      confidenceScore: issue.confidence,
      certainty: issue.certainty,
      status,
      title: issue.title,
      description: issue.description,
      suggestion: issue.remediation,
      effortMinutes: issue.effortMinutes,
      filePath: issue.filePath,
      language: issue.language,
      startLine: issue.startLine,
      endLine: issue.endLine,
      symbolName: issue.symbol,
      scopeLine: issue.scopeLine,
      evidence: issue.evidence as Prisma.InputJsonValue,
      firstDetectedAt: before?.firstDetectedAt ?? at,
      statusChangedAt: changed ? at : (before?.statusChangedAt ?? null),
      statusChangedById: changed ? null : (before?.statusChangedById ?? null),
      statusNote: changed ? null : (before?.statusNote ?? null),
      createdAt: at,
    };
  });

  // Findings of the previous analysis that are gone. Their rows stay in that analysis as history.
  if (previous) {
    for (const row of priorRows) {
      if (row.analysisId === previous.id && !seen.has(row.fingerprint)) {
        events.push({ organizationId, projectId, analysisId, fingerprint: row.fingerprint, type: 'DISAPPEARED', fromStatus: row.status, toStatus: null, createdAt: at });
      }
    }
  }

  for (let start = 0; start < rows.length; start += CHUNK) await tx.analysisIssue.createMany({ data: rows.slice(start, start + CHUNK) });
  for (let start = 0; start < events.length; start += CHUNK) await tx.issueEvent.createMany({ data: events.slice(start, start + CHUNK) });
  await tx.analysisRuleRun.createMany({ data: report.rules.map((rule) => ({ analysisId, ...rule })) });

  const score = computeDebtScore(
    detected.map((issue, index) => ({ severity: issue.severity, confidence: issue.confidence, category: issue.category, filePath: issue.filePath, scopeLine: issue.scopeLine, effortMinutes: issue.effortMinutes, status: rows[index]?.status })),
    scoreCoverage(input.metrics, report),
  );
  await tx.debtScore.create({ data: { organizationId, projectId, analysisId, ...debtScoreColumns(score), createdAt: at } });
  return { healthScore: score.score, debtMinutes: score.estimatedEffortMinutes, debtEvaluatedAt: at };
}

export function debtScoreColumns(score: DebtScoreResult) {
  return {
    status: score.status,
    score: score.score,
    confidence: score.confidence,
    methodologyVersion: score.methodologyVersion,
    insufficientReason: score.insufficientReason,
    totalIssues: score.totalIssues,
    criticalCount: score.counts.critical,
    highCount: score.counts.high,
    mediumCount: score.counts.medium,
    lowCount: score.counts.low,
    infoCount: score.counts.info,
    weightedPoints: score.points,
    linesOfCode: score.codeLines,
    affectedFiles: score.affectedFiles,
    affectedFunctions: score.affectedFunctions,
    estimatedEffortMinutes: score.estimatedEffortMinutes,
    categories: score.categories as Prisma.InputJsonValue,
  };
}

export { SEVERITIES as DEBT_SEVERITY_ORDER, getDebtRule };
