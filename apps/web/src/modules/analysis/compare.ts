import 'server-only';

import { Prisma } from '@cdr/db';
import type { IssueCategory, IssueStatus, Severity } from '@cdr/db/enums';
import { z } from 'zod';

import { assertCan, type TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { conflict, notFound } from '@/server/errors';
import { tenantService } from '@/server/tenant-scope';

/*
 * Comparison of two analyses of one project (docs/ISSUE_COMPARISON.md).
 *
 * Issues are matched by fingerprint — rule + file + symbol — so an issue that moved a few lines is
 * still the same issue. A difference between two analyses is only meaningful for rules that ran
 * the same way in both: rules whose version, thresholds or severity override changed, or that did
 * not complete in one of them, are left out of the issue comparison and listed instead.
 */

export const COMPARE_PAGE_SIZE = 25;
export const COMPARE_BUCKETS = ['new', 'gone', 'persistent', 'increased', 'decreased'] as const;
export type CompareBucket = (typeof COMPARE_BUCKETS)[number];

export const compareSchema = z.object({
  base: z.string().trim().min(1).max(64).optional(),
  bucket: z.enum(COMPARE_BUCKETS).default('new'),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});
export type CompareInput = z.input<typeof compareSchema>;

export type RuleDifference = 'VERSION' | 'CONFIGURATION' | 'NOT_RUN';

const SIDE = {
  id: true,
  number: true,
  status: true,
  projectId: true,
  branch: true,
  commitSha: true,
  finishedAt: true,
  filesAnalyzed: true,
  linesOfCode: true,
  debtEvaluatedAt: true,
  debtScore: true,
  ruleRuns: { select: { ruleId: true, ruleVersion: true, status: true, thresholds: true, severityOverride: true } },
} satisfies Prisma.AnalysisSelect;
type Side = Prisma.AnalysisGetPayload<{ select: typeof SIDE }>;

const stable = (value: Prisma.JsonValue | null): string | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return JSON.stringify(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
};

/** Which rules ran identically in both analyses, and why the others did not. */
export function compareRuleRuns(base: Side['ruleRuns'], head: Side['ruleRuns']) {
  const baseRuns = new Map(base.map((run) => [run.ruleId, run]));
  const headRuns = new Map(head.map((run) => [run.ruleId, run]));
  const comparable: string[] = [];
  /** Compared, but the older analysis did not record its thresholds. */
  const unverified: string[] = [];
  const excluded: { ruleId: string; reason: RuleDifference; baseVersion: number | null; headVersion: number | null }[] = [];
  for (const ruleId of [...new Set([...baseRuns.keys(), ...headRuns.keys()])].sort()) {
    const a = baseRuns.get(ruleId);
    const b = headRuns.get(ruleId);
    const exclude = (reason: RuleDifference) => excluded.push({ ruleId, reason, baseVersion: a?.ruleVersion ?? null, headVersion: b?.ruleVersion ?? null });
    if (!a || !b || a.status !== 'COMPLETED' || b.status !== 'COMPLETED') {
      // Disabled in both: nothing to compare and nothing to warn about.
      if (a?.status === 'DISABLED' && b?.status === 'DISABLED') continue;
      exclude('NOT_RUN');
      continue;
    }
    if (a.ruleVersion !== b.ruleVersion) {
      exclude('VERSION');
      continue;
    }
    const [left, right] = [stable(a.thresholds), stable(b.thresholds)];
    if (left === null || right === null) {
      comparable.push(ruleId);
      unverified.push(ruleId);
      continue;
    }
    if (left !== right || a.severityOverride !== b.severityOverride) {
      exclude('CONFIGURATION');
      continue;
    }
    comparable.push(ruleId);
  }
  return { comparable, unverified, excluded };
}

function metricsOf(side: Side) {
  const score = side.debtScore;
  return {
    id: side.id,
    number: side.number,
    branch: side.branch,
    commitSha: side.commitSha,
    finishedAt: side.finishedAt,
    analyzedFiles: side.filesAnalyzed,
    linesOfCode: side.linesOfCode,
    scoreStatus: score?.status ?? null,
    score: score?.score ?? null,
    methodologyVersion: score?.methodologyVersion ?? null,
    totalIssues: score?.totalIssues ?? null,
    critical: score?.criticalCount ?? null,
    high: score?.highCount ?? null,
    medium: score?.mediumCount ?? null,
    low: score?.lowCount ?? null,
    estimatedEffortMinutes: score?.estimatedEffortMinutes ?? null,
  };
}

export type CompareIssueRow = IssueRow;
type IssueRow = {
  id: string;
  ruleId: string;
  title: string;
  category: IssueCategory;
  filePath: string;
  startLine: number;
  severity: Severity;
  baseSeverity: Severity | null;
  status: IssueStatus;
  baseStatus: IssueStatus | null;
  inHead: boolean;
};

const CONDITION: Record<CompareBucket, Prisma.Sql> = {
  new: Prisma.sql`b.id IS NULL`,
  gone: Prisma.sql`h.id IS NULL`,
  persistent: Prisma.sql`h.id IS NOT NULL AND b.id IS NOT NULL AND h.severity = b.severity`,
  increased: Prisma.sql`h.id IS NOT NULL AND b.id IS NOT NULL AND h.severity > b.severity`,
  decreased: Prisma.sql`h.id IS NOT NULL AND b.id IS NOT NULL AND h.severity < b.severity`,
};

/**
 * Compares analysis `headId` with an earlier analysis of the same project. Without `base`, the
 * closest earlier analysis that has debt results is used. Both must be completed and evaluated.
 */
export const compareAnalyses = tenantService(
async function compareAnalyses(ctx: TenantContext, headId: string, input: CompareInput = {}) {
  assertCan(ctx, 'project:read');
  const options = compareSchema.parse(input);
  const head = await db.analysis.findFirst({ where: { id: headId, organizationId: ctx.organizationId }, select: SIDE });
  if (!head) throw notFound('Analysis not found.');

  const comparableWhere = { organizationId: ctx.organizationId, projectId: head.projectId, status: 'COMPLETED' as const, debtEvaluatedAt: { not: null }, id: { not: head.id } };
  const candidates = await db.analysis.findMany({
    where: comparableWhere,
    select: { id: true, number: true, branch: true, commitSha: true, finishedAt: true },
    orderBy: [{ number: 'desc' }],
    take: 50,
  });
  const headReady = head.status === 'COMPLETED' && head.debtEvaluatedAt !== null && head.debtScore !== null;
  const empty = { head: metricsOf(head), base: null, candidates, ready: headReady, comparison: null };
  if (!headReady) {
    if (options.base) throw conflict('Only completed analyses with debt results can be compared.');
    return empty;
  }

  let base: Side | null;
  if (options.base) {
    if (options.base === head.id) throw conflict('Choose a different analysis to compare with.');
    // Same organization and same project: an analysis of another project is "not found".
    base = await db.analysis.findFirst({ where: { id: options.base, organizationId: ctx.organizationId, projectId: head.projectId }, select: SIDE });
    if (!base) throw notFound('Analysis not found.');
    if (base.status !== 'COMPLETED' || base.debtEvaluatedAt === null || base.debtScore === null) throw conflict('Only completed analyses with debt results can be compared.');
  } else {
    base = await db.analysis.findFirst({ where: { ...comparableWhere, number: { lt: head.number } }, select: SIDE, orderBy: [{ number: 'desc' }] });
    if (!base || base.debtScore === null) return empty;
  }

  const rules = compareRuleRuns(base.ruleRuns, head.ruleRuns);
  const scoped = Prisma.sql`
    FROM (SELECT * FROM analysis_issues WHERE analysis_id = ${head.id} AND organization_id = ${ctx.organizationId} AND rule_id = ANY(${rules.comparable})) h
    FULL OUTER JOIN (SELECT * FROM analysis_issues WHERE analysis_id = ${base.id} AND organization_id = ${ctx.organizationId} AND rule_id = ANY(${rules.comparable})) b
      ON b.fingerprint = h.fingerprint`;
  const [counts] = await db.$queryRaw<Record<CompareBucket, bigint>[]>(Prisma.sql`
    SELECT COUNT(*) FILTER (WHERE ${CONDITION.new}) AS "new",
           COUNT(*) FILTER (WHERE ${CONDITION.gone}) AS "gone",
           COUNT(*) FILTER (WHERE ${CONDITION.persistent}) AS "persistent",
           COUNT(*) FILTER (WHERE ${CONDITION.increased}) AS "increased",
           COUNT(*) FILTER (WHERE ${CONDITION.decreased}) AS "decreased"
    ${scoped}`);
  const totals = Object.fromEntries(COMPARE_BUCKETS.map((bucket) => [bucket, Number(counts?.[bucket] ?? 0)])) as Record<CompareBucket, number>;

  const total = totals[options.bucket];
  const pageCount = Math.max(1, Math.ceil(total / COMPARE_PAGE_SIZE));
  const page = Math.min(options.page, pageCount);
  const items = await db.$queryRaw<IssueRow[]>(Prisma.sql`
    SELECT COALESCE(h.id, b.id) AS id,
           COALESCE(h.rule_id, b.rule_id) AS "ruleId",
           COALESCE(h.title, b.title) AS title,
           COALESCE(h.category, b.category) AS category,
           COALESCE(h.file_path, b.file_path) AS "filePath",
           COALESCE(h.start_line, b.start_line) AS "startLine",
           COALESCE(h.severity, b.severity) AS severity,
           b.severity AS "baseSeverity",
           COALESCE(h.status, b.status) AS status,
           b.status AS "baseStatus",
           (h.id IS NOT NULL) AS "inHead"
    ${scoped}
    WHERE ${CONDITION[options.bucket]}
    ORDER BY COALESCE(h.severity, b.severity) DESC, COALESCE(h.file_path, b.file_path) ASC, COALESCE(h.start_line, b.start_line) ASC, COALESCE(h.id, b.id) ASC
    LIMIT ${COMPARE_PAGE_SIZE} OFFSET ${(page - 1) * COMPARE_PAGE_SIZE}`);

  const [left, right] = [metricsOf(base), metricsOf(head)];
  /** A score difference is only shown between two scores of the same methodology. */
  const scoreComparable = left.scoreStatus === 'OK' && right.scoreStatus === 'OK' && left.methodologyVersion === right.methodologyVersion;
  return {
    head: right,
    base: left,
    candidates,
    ready: true,
    comparison: {
      scoreComparable,
      scoreNote: scoreComparable ? null : left.scoreStatus !== 'OK' || right.scoreStatus !== 'OK' ? ('INSUFFICIENT_DATA' as const) : ('METHODOLOGY' as const),
      rules,
      totals,
      bucket: options.bucket,
      items,
      page,
      pageCount,
      pageSize: COMPARE_PAGE_SIZE,
      total,
    },
  };
}
);

export type AnalysisComparison = Awaited<ReturnType<typeof compareAnalyses>>;
