import 'server-only';

import { getDebtRule, type DebtRule } from '@cdr/analysis-engine';
import type { Prisma } from '@cdr/db';
import type { IssueCategory, IssueStatus } from '@cdr/db/enums';
import { canTransitionIssue, ISSUE_CATEGORIES } from '@cdr/shared/domain';

import { writeTrendSnapshot } from '@/modules/analytics/snapshot';
import { assertCan, type TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { conflict, notFound } from '@/server/errors';
import { enforceRateLimit, LIMITS } from '@/server/rate-limit';
import { ISSUE_STATE_STATUSES, issueListSchema, type IssueKind, type IssueListInput, type IssueSort } from './schemas';
import { tenantService } from '@/server/tenant-scope';

/*
 * Issues detected by the debt engine. An issue row belongs to one analysis; every query here is
 * scoped to the caller's organization, and issues of other organizations answer NOT_FOUND like
 * ones that do not exist.
 *
 * Maintainability findings and, in category SECURITY, risky code patterns (see docs/DEBT_RULES.md).
 */

const LIST_FIELDS = {
  id: true,
  ruleId: true,
  ruleVersion: true,
  category: true,
  severity: true,
  confidence: true,
  confidenceScore: true,
  certainty: true,
  status: true,
  title: true,
  filePath: true,
  language: true,
  startLine: true,
  endLine: true,
  symbolName: true,
  effortMinutes: true,
  firstDetectedAt: true,
} satisfies Prisma.AnalysisIssueSelect;

/** Search text is matched literally: `%` and `_` typed by a user are characters, not wildcards. */
const likeLiteral = (text: string) => text.replace(/[\\%_]/g, '\\$&');

export const DEFAULT_DIRECTION: Record<IssueSort, 'asc' | 'desc'> = { severity: 'desc', confidence: 'desc', effort: 'desc', path: 'asc', line: 'asc' };

/** A total order for every sort, so pages never overlap. */
function orderOf(sort: IssueSort, direction: 'asc' | 'desc'): Prisma.AnalysisIssueOrderByWithRelationInput[] {
  const location: Prisma.AnalysisIssueOrderByWithRelationInput[] = [{ filePath: 'asc' }, { startLine: 'asc' }, { id: 'asc' }];
  switch (sort) {
    case 'confidence':
      return [{ confidenceScore: direction }, { severity: 'desc' }, ...location];
    case 'effort':
      return [{ effortMinutes: direction }, { severity: 'desc' }, ...location];
    case 'path':
      return [{ filePath: direction }, { startLine: 'asc' }, { id: 'asc' }];
    case 'line':
      return [{ startLine: direction }, { filePath: 'asc' }, { id: 'asc' }];
    default:
      return [{ severity: direction }, { confidenceScore: 'desc' }, ...location];
  }
}

/** Categories to list: the `category` filter narrowed to security findings or to debt. */
function categoryWhere(categories: readonly IssueCategory[] | undefined, kind: IssueKind | undefined): Prisma.AnalysisIssueWhereInput {
  if (!kind) return categories ? { category: { in: [...categories] } } : {};
  const allowed = (categories ?? ISSUE_CATEGORIES).filter((category) => (category === 'SECURITY') === (kind === 'security'));
  return { category: { in: allowed } };
}

/** One page of the issues of an analysis. Filtering, search and sorting happen in the database. */
export const listIssues = tenantService(
async function listIssues(ctx: TenantContext, analysisId: string, input: IssueListInput = {}) {
  assertCan(ctx, 'project:read');
  const filters = issueListSchema.parse(input);
  const analysis = await db.analysis.findFirst({
    where: { id: analysisId, organizationId: ctx.organizationId },
    select: { id: true, number: true, status: true, projectId: true, debtEvaluatedAt: true },
  });
  if (!analysis) throw notFound('Analysis not found.');

  const statuses = new Set<IssueStatus>([...(filters.status ?? []), ...(filters.state ?? []).flatMap((state) => ISSUE_STATE_STATUSES[state])]);
  const where: Prisma.AnalysisIssueWhereInput = {
    organizationId: ctx.organizationId,
    analysisId: analysis.id,
    ...(filters.severity ? { severity: { in: filters.severity } } : {}),
    ...(statuses.size > 0 ? { status: { in: [...statuses] } } : {}),
    ...categoryWhere(filters.category, filters.kind),
    ...(filters.ruleId ? { ruleId: filters.ruleId } : {}),
    ...(filters.language ? { language: filters.language } : {}),
    ...(filters.path ? { filePath: { contains: likeLiteral(filters.path), mode: 'insensitive' } } : {}),
    ...(filters.minConfidence !== undefined || filters.maxConfidence !== undefined
      ? { confidenceScore: { ...(filters.minConfidence !== undefined ? { gte: filters.minConfidence } : {}), ...(filters.maxConfidence !== undefined ? { lte: filters.maxConfidence } : {}) } }
      : {}),
    ...(filters.q
      ? { OR: (['title', 'description', 'ruleId', 'filePath'] as const).map((field) => ({ [field]: { contains: likeLiteral(filters.q ?? ''), mode: 'insensitive' } }) as Prisma.AnalysisIssueWhereInput) }
      : {}),
  };
  const total = await db.analysisIssue.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / filters.pageSize));
  const page = Math.min(filters.page, pageCount);
  const items = await db.analysisIssue.findMany({
    where,
    select: LIST_FIELDS,
    orderBy: orderOf(filters.sort, filters.direction ?? DEFAULT_DIRECTION[filters.sort]),
    skip: (page - 1) * filters.pageSize,
    take: filters.pageSize,
  });
  return {
    analysis: { id: analysis.id, number: analysis.number, status: analysis.status, projectId: analysis.projectId, debtEvaluated: analysis.debtEvaluatedAt !== null },
    items,
    sort: filters.sort,
    direction: filters.direction ?? DEFAULT_DIRECTION[filters.sort],
    page,
    pageSize: filters.pageSize,
    pageCount,
    total,
  };
}
);

/** The analysis whose issues can still be acted on: the project's latest debt-evaluated one. */
async function latestEvaluatedAnalysisId(client: Prisma.TransactionClient | typeof db, organizationId: string, projectId: string): Promise<string | null> {
  const latest = await client.analysis.findFirst({
    where: { organizationId, projectId, status: 'COMPLETED', debtEvaluatedAt: { not: null } },
    select: { id: true },
    orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
  });
  return latest?.id ?? null;
}

type RecordedRun = { ruleVersion: number; thresholds: Prisma.JsonValue; severityOverride: string | null } | null;

/**
 * The rule as the registry describes it today, with the thresholds this analysis actually ran
 * with. `thresholdsRecorded` is false for analyses made before thresholds were recorded: the
 * defaults are shown then, and said to be defaults.
 */
function describeIssueRule(rule: DebtRule, run: RecordedRun) {
  const recorded = run?.thresholds && typeof run.thresholds === 'object' && !Array.isArray(run.thresholds) ? (run.thresholds as Record<string, unknown>) : null;
  return {
    id: rule.id,
    version: rule.version,
    /** Version of the rule that produced this issue; differs from `version` once the rule changed. */
    detectedWithVersion: run?.ruleVersion ?? null,
    name: rule.name,
    description: rule.description,
    category: rule.category,
    detection: rule.detection,
    certainty: rule.certainty,
    languages: rule.languages,
    defaultSeverity: rule.defaultSeverity,
    maxSeverity: rule.maxSeverity,
    severityOverride: run?.severityOverride ?? null,
    documentation: rule.documentation,
    thresholdsRecorded: recorded !== null,
    thresholds: Object.entries(rule.thresholds).map(([key, spec]) => {
      const used = recorded?.[key];
      return { key, value: typeof used === 'number' ? used : spec.default, default: spec.default, unit: spec.unit, description: spec.description };
    }),
  };
}

/** Status changes and detections of one issue across analyses, newest first. */
export const getIssueHistory = tenantService(
async function getIssueHistory(ctx: TenantContext, issueId: string) {
  assertCan(ctx, 'project:read');
  const issue = await db.analysisIssue.findFirst({ where: { id: issueId, organizationId: ctx.organizationId }, select: { id: true, projectId: true, fingerprint: true } });
  if (!issue) throw notFound('Issue not found.');
  const events = await db.issueEvent.findMany({
    where: { organizationId: ctx.organizationId, projectId: issue.projectId, fingerprint: issue.fingerprint },
    select: { id: true, type: true, fromStatus: true, toStatus: true, note: true, createdAt: true, actor: { select: { id: true, name: true } }, analysis: { select: { id: true, number: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 100,
  });
  return { issueId: issue.id, events };
}
);

/** One issue with its rule, evidence, remediation and history. */
export const getIssue = tenantService(
async function getIssue(ctx: TenantContext, issueId: string) {
  assertCan(ctx, 'project:read');
  const issue = await db.analysisIssue.findFirst({
    where: { id: issueId, organizationId: ctx.organizationId },
    select: {
      ...LIST_FIELDS,
      fingerprint: true,
      description: true,
      suggestion: true,
      scopeLine: true,
      evidence: true,
      statusChangedAt: true,
      statusNote: true,
      statusChangedBy: { select: { id: true, name: true } },
      project: { select: { id: true, name: true } },
      analysis: { select: { id: true, number: true, commitSha: true, branch: true, finishedAt: true, repositoryFullName: true } },
    },
  });
  if (!issue) throw notFound('Issue not found.');

  const [events, latestId, run] = await Promise.all([
    db.issueEvent.findMany({
      where: { organizationId: ctx.organizationId, projectId: issue.project.id, fingerprint: issue.fingerprint },
      select: { id: true, type: true, fromStatus: true, toStatus: true, note: true, createdAt: true, actor: { select: { id: true, name: true } }, analysis: { select: { id: true, number: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    }),
    latestEvaluatedAnalysisId(db, ctx.organizationId, issue.project.id),
    db.analysisRuleRun.findUnique({ where: { analysisId_ruleId: { analysisId: issue.analysis.id, ruleId: issue.ruleId } }, select: { ruleVersion: true, thresholds: true, severityOverride: true } }),
  ]);
  const rule = getDebtRule(issue.ruleId);
  const { suggestion, effortMinutes, symbolName, ...rest } = issue;
  return {
    ...rest,
    symbolName,
    remediation: suggestion,
    /** An estimate from the issue's severity and size — not a measurement. */
    estimatedEffortMinutes: effortMinutes,
    /** False for an issue of an older analysis: it is history and can no longer be changed. */
    current: latestId === issue.analysis.id,
    rule: rule ? describeIssueRule(rule, run) : null,
    history: events,
  };
}
);

export type IssueDetail = Awaited<ReturnType<typeof getIssue>>;

/**
 * Changes the status of an issue (docs/ISSUE_LIFECYCLE.md). Only issues of the project's latest
 * debt-evaluated analysis can be changed; the decision is carried to later analyses by the
 * issue's fingerprint. The engine never reverts it.
 */
export const updateIssueStatus = tenantService(
async function updateIssueStatus(ctx: TenantContext, issueId: string, input: { status: IssueStatus; note?: string | undefined }) {
  assertCan(ctx, 'issue:triage');
  await enforceRateLimit('issue-status', ctx.userId, LIMITS.issueStatus.max, LIMITS.issueStatus.windowMs);
  return db.$transaction(async (tx) => {
    const issue = await tx.analysisIssue.findFirst({
      where: { id: issueId, organizationId: ctx.organizationId },
      select: { id: true, status: true, analysisId: true, projectId: true, fingerprint: true },
    });
    if (!issue) throw notFound('Issue not found.');
    if (issue.status === input.status) return { id: issue.id, projectId: issue.projectId, status: issue.status, changed: false };
    if ((await latestEvaluatedAnalysisId(tx, ctx.organizationId, issue.projectId)) !== issue.analysisId) {
      throw conflict('This issue belongs to an older analysis and can no longer be changed.');
    }
    if (!canTransitionIssue(issue.status, input.status)) throw conflict('This status change is not allowed.');

    const note = input.note?.trim() || null;
    const at = new Date();
    // Conditional on the status read above: of two concurrent changes only one is applied.
    const { count } = await tx.analysisIssue.updateMany({
      where: { id: issue.id, organizationId: ctx.organizationId, status: issue.status },
      data: { status: input.status, statusChangedAt: at, statusChangedById: ctx.userId, statusNote: note },
    });
    if (count !== 1) throw conflict('The issue was changed by someone else. Reload and try again.');
    await tx.issueEvent.create({
      data: { organizationId: ctx.organizationId, projectId: issue.projectId, analysisId: issue.analysisId, fingerprint: issue.fingerprint, type: 'STATUS_CHANGED', fromStatus: issue.status, toStatus: input.status, actorId: ctx.userId, note, createdAt: at },
    });
    // Open and resolved counts are part of the analysis' trend snapshot: recalculated with the change.
    await writeTrendSnapshot(tx, issue.analysisId);
    return { id: issue.id, projectId: issue.projectId, status: input.status, changed: true };
  });
}
);

export const acknowledgeIssue = (ctx: TenantContext, issueId: string, note?: string) => updateIssueStatus(ctx, issueId, { status: 'ACKNOWLEDGED', note });

/** "Ignore": the team will not act on the issue (WONT_FIX) or considers the finding wrong (FALSE_POSITIVE). */
export const ignoreIssue = (ctx: TenantContext, issueId: string, input: { reason?: 'WONT_FIX' | 'FALSE_POSITIVE'; note?: string | undefined } = {}) =>
  updateIssueStatus(ctx, issueId, { status: input.reason ?? 'WONT_FIX', note: input.note });
