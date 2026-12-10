import 'server-only';

import { computeDebtScore, DEBT_RULES, getDebtRule, INSUFFICIENT_REASON_MESSAGE, type DebtRule, type InsufficientReason } from '@cdr/analysis-engine';
import { Prisma } from '@cdr/db';
import type { Severity } from '@cdr/db/enums';

import { assertCan, type TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { AppError, notFound } from '@/server/errors';
import { enforceRateLimit, LIMITS } from '@/server/rate-limit';
import { ruleConfigurationSchema, type RuleConfigurationInput } from './schemas';
import { tenantService } from '@/server/tenant-scope';

/* Debt score of an analysis and the per-project rule configuration. Organization-scoped throughout. */

/**
 * The debt score of one analysis.
 *
 * `recorded` is what the engine calculated when the analysis completed. `current` applies the same
 * formula to the issues' statuses as they are now, so resolving or ignoring issues is reflected
 * without rewriting the record. Both are null-scored when the analysis had insufficient data.
 */
export const getDebtScore = tenantService(
async function getDebtScore(ctx: TenantContext, analysisId: string) {
  assertCan(ctx, 'project:read');
  const analysis = await db.analysis.findFirst({
    where: { id: analysisId, organizationId: ctx.organizationId },
    select: { id: true, number: true, status: true, projectId: true, debtEvaluatedAt: true, debtScore: true, ruleRuns: { orderBy: { ruleId: 'asc' } } },
  });
  if (!analysis) throw notFound('Analysis not found.');
  const analysisInfo = { id: analysis.id, number: analysis.number, status: analysis.status, projectId: analysis.projectId };
  const recorded = analysis.debtScore;
  // Not evaluated: still running, stopped, or completed before debt detection existed.
  if (!recorded) return { analysis: analysisInfo, evaluated: false as const, recorded: null, current: null, rules: [] };

  const issues = await db.analysisIssue.findMany({
    where: { organizationId: ctx.organizationId, analysisId: analysis.id },
    select: { severity: true, confidenceScore: true, category: true, filePath: true, scopeLine: true, effortMinutes: true, status: true },
  });
  const live = computeDebtScore(
    issues.map((issue) => ({ ...issue, confidence: issue.confidenceScore })),
    // Coverage does not change after the analysis: only the code size is needed to normalize.
    { codeLines: recorded.linesOfCode, parsedFiles: 1, failedFiles: 0, parsedLanguageLines: 1, otherLanguageLines: 0, rulesCompleted: 1, rulesFailed: 0 },
  );
  const sufficient = recorded.status === 'OK';
  const reason = recorded.insufficientReason as InsufficientReason | null;
  return {
    analysis: analysisInfo,
    evaluated: true as const,
    recorded: {
      status: recorded.status,
      score: recorded.score,
      confidence: recorded.confidence,
      methodologyVersion: recorded.methodologyVersion,
      insufficientReason: reason,
      insufficientMessage: reason ? (INSUFFICIENT_REASON_MESSAGE[reason] ?? null) : null,
      totalIssues: recorded.totalIssues,
      counts: { critical: recorded.criticalCount, high: recorded.highCount, medium: recorded.mediumCount, low: recorded.lowCount, info: recorded.infoCount },
      weightedPoints: recorded.weightedPoints,
      linesOfCode: recorded.linesOfCode,
      affectedFiles: recorded.affectedFiles,
      affectedFunctions: recorded.affectedFunctions,
      /** An estimate, with overlapping work counted once. */
      estimatedEffortMinutes: recorded.estimatedEffortMinutes,
      categories: recorded.categories,
      calculatedAt: recorded.createdAt,
    },
    current: {
      status: recorded.status,
      score: sufficient ? live.score : null,
      totalIssues: live.totalIssues,
      counts: live.counts,
      weightedPoints: live.points,
      affectedFiles: live.affectedFiles,
      affectedFunctions: live.affectedFunctions,
      estimatedEffortMinutes: live.estimatedEffortMinutes,
      categories: live.categories,
    },
    rules: analysis.ruleRuns.map((run) => ({ ruleId: run.ruleId, ruleVersion: run.ruleVersion, status: run.status, issues: run.issues, suppressed: run.suppressed, dropped: run.dropped, errorMessage: run.errorMessage })),
  };
}
);

type StoredConfiguration = { enabled: boolean; thresholds: Prisma.JsonValue; severityOverride: Severity | null };

const storedThresholds = (value: Prisma.JsonValue | undefined): Record<string, number> => {
  const out: Record<string, number> = {};
  if (value && typeof value === 'object' && !Array.isArray(value)) for (const [key, entry] of Object.entries(value)) if (typeof entry === 'number') out[key] = entry;
  return out;
};

function describeRule(rule: DebtRule, stored: StoredConfiguration | undefined) {
  const overrides = storedThresholds(stored?.thresholds);
  return {
    id: rule.id,
    version: rule.version,
    name: rule.name,
    description: rule.description,
    category: rule.category,
    languages: rule.languages,
    detection: rule.detection,
    certainty: rule.certainty,
    defaultSeverity: rule.defaultSeverity,
    maxSeverity: rule.maxSeverity,
    documentation: rule.documentation,
    enabled: stored?.enabled ?? true,
    severityOverride: stored?.severityOverride ?? null,
    thresholds: Object.entries(rule.thresholds).map(([key, spec]) => {
      const value = overrides[key];
      const valid = value !== undefined && value >= spec.min && value <= spec.max;
      return { key, value: valid ? value : spec.default, default: spec.default, min: spec.min, max: spec.max, unit: spec.unit, description: spec.description };
    }),
    customized: stored !== undefined,
  };
}

async function requireProject(ctx: TenantContext, projectId: string) {
  const project = await db.project.findFirst({ where: { id: projectId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!project) throw notFound('Project not found.');
  return project;
}

/**
 * Every rule of the engine with the project's effective settings. The default thresholds are a
 * starting configuration, not universal standards: each project can tune them.
 */
export const listRuleConfiguration = tenantService(
async function listRuleConfiguration(ctx: TenantContext, projectId: string) {
  assertCan(ctx, 'project:read');
  await requireProject(ctx, projectId);
  const rows = await db.debtRuleConfiguration.findMany({ where: { organizationId: ctx.organizationId, projectId }, select: { ruleId: true, enabled: true, thresholds: true, severityOverride: true } });
  const stored = new Map(rows.map((row) => [row.ruleId, row]));
  return DEBT_RULES.map((rule) => describeRule(rule, stored.get(rule.id)));
}
);

/** Changes one rule of a project. Takes effect from the next analysis; past analyses are not rewritten. */
export const updateRuleConfiguration = tenantService(
async function updateRuleConfiguration(ctx: TenantContext, projectId: string, input: RuleConfigurationInput) {
  assertCan(ctx, 'debt-rules:manage');
  await enforceRateLimit('rule-change', ctx.userId, LIMITS.ruleChange.max, LIMITS.ruleChange.windowMs);
  const change = ruleConfigurationSchema.parse(input);
  await requireProject(ctx, projectId);
  const rule = getDebtRule(change.ruleId);
  if (!rule) throw notFound('Rule not found.');

  for (const [key, value] of Object.entries(change.thresholds ?? {})) {
    const spec = rule.thresholds[key];
    if (!spec) throw new AppError('INVALID', 'This rule has no threshold named “{key}”.', { key }, 'thresholds');
    if (value < spec.min || value > spec.max) throw new AppError('INVALID', '“{key}” must be between {min} and {max}.', { key, min: spec.min, max: spec.max }, 'thresholds');
  }

  const result = await db.$transaction(async (tx) => {
    const where = { projectId_ruleId: { projectId, ruleId: rule.id } };
    const existing = await tx.debtRuleConfiguration.findUnique({ where, select: { enabled: true, thresholds: true, severityOverride: true } });
    const thresholds = change.thresholds === null ? {} : { ...storedThresholds(existing?.thresholds), ...change.thresholds };
    // A value equal to the default is not an override.
    for (const [key, value] of Object.entries(thresholds)) if (rule.thresholds[key]?.default === value || !rule.thresholds[key]) delete thresholds[key];
    const next = {
      enabled: change.enabled ?? existing?.enabled ?? true,
      thresholds,
      severityOverride: change.severityOverride === undefined ? (existing?.severityOverride ?? null) : change.severityOverride,
    };
    if (next.enabled && next.severityOverride === null && Object.keys(thresholds).length === 0) {
      await tx.debtRuleConfiguration.deleteMany({ where: { organizationId: ctx.organizationId, projectId, ruleId: rule.id } });
      return undefined;
    }
    await tx.debtRuleConfiguration.upsert({ where, create: { organizationId: ctx.organizationId, projectId, ruleId: rule.id, ...next }, update: next });
    return next;
  });
  return describeRule(rule, result);
}
);
