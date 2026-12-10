import 'server-only';

import { DEBT_ENGINE_VERSION, getDebtRule } from '@cdr/analysis-engine';
import type { Prisma } from '@cdr/db';

import { compareAnalyses, COMPARE_PAGE_SIZE, type CompareBucket, type CompareIssueRow } from '@/modules/analysis/compare';
import { getAnalysisOverview, getHotspots, getIssueDistributions } from '@/modules/analysis/results';
import { getProjectAnalytics, type ProjectAnalytics } from '@/modules/analytics/service';
import type { TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { REPORT_SPEC, usesAnalysis, usesRange, type ReportErrorCode, type ReportParameters, type ReportType } from './schemas';
import { tenantService } from '@/server/tenant-scope';

/*
 * The data of a report, read from stored analyses (docs/P11_REPORTS_EXPORT.md, "Data"). Nothing
 * is computed here that the application does not already show: the same services answer the
 * results and analytics pages. No source code is read — a report holds metrics, locations and the
 * texts the engine stored, never the content of a repository file.
 */

/** A failure with a user-safe code. `retry` says whether trying again can help. */
export class ReportError extends Error {
  constructor(
    public readonly code: ReportErrorCode,
    public readonly retry = false,
  ) {
    super(code);
    this.name = 'ReportError';
  }
}

/** Issues listed in a PDF. CSV and JSON carry every issue. */
export const MAX_PDF_ISSUES = 300;
/** Upper bound of the rows one export reads; a report beyond it fails as TOO_LARGE. */
export const MAX_EXPORT_ROWS = 100_000;
export const TOP_FINDINGS = 15;
export const COMPARISON_ITEMS = 50;
const BATCH = 500;

const UNRESOLVED = ['OPEN', 'REOPENED', 'ACKNOWLEDGED'] as const;
const EVALUATED = { status: 'COMPLETED', debtEvaluatedAt: { not: null }, debtScore: { isNot: null } } as const;

const ISSUE = {
  id: true,
  fingerprint: true,
  ruleId: true,
  ruleVersion: true,
  category: true,
  severity: true,
  confidence: true,
  confidenceScore: true,
  certainty: true,
  status: true,
  title: true,
  description: true,
  suggestion: true,
  effortMinutes: true,
  filePath: true,
  language: true,
  startLine: true,
  endLine: true,
  symbolName: true,
  firstDetectedAt: true,
} satisfies Prisma.AnalysisIssueSelect;
export type ReportIssue = Prisma.AnalysisIssueGetPayload<{ select: typeof ISSUE }>;

const FILE = {
  filePath: true,
  language: true,
  parserStatus: true,
  skipReason: true,
  fileSize: true,
  totalLines: true,
  codeLines: true,
  commentLines: true,
  blankLines: true,
  functionCount: true,
  classCount: true,
  totalComplexity: true,
  maxComplexity: true,
  averageComplexity: true,
  maxFunctionLength: true,
  maxNestingDepth: true,
  maxParameterCount: true,
} satisfies Prisma.AnalysisFileSelect;
export type ReportFile = Prisma.AnalysisFileGetPayload<{ select: typeof FILE }>;

const ANALYSIS = {
  id: true,
  number: true,
  branch: true,
  commitSha: true,
  repositoryFullName: true,
  finishedAt: true,
  totalFiles: true,
  filesAnalyzed: true,
  skippedFiles: true,
  failedFiles: true,
  summary: true,
  debtScore: { select: { methodologyVersion: true } },
} satisfies Prisma.AnalysisSelect;
type AnalysisRow = Prisma.AnalysisGetPayload<{ select: typeof ANALYSIS }>;

/** The read-only identity a report is generated with. Access was decided when the report was requested. */
export const reportContext = (organizationId: string, userId: string | null): TenantContext => ({ organizationId, userId: userId ?? 'report-runner', role: 'MEMBER' });

export type ResolvedSources = { parameters: ReportParameters; sourceAnalysisIds: string[]; methodologyVersion: number | null };

/**
 * Pins a request to the analyses it will be read from. Called when the report is requested, so a
 * report asked for "the latest analysis" or "the last 30 days" keeps meaning what it meant then,
 * whenever it is generated or retried.
 */
export const resolveSources = tenantService(
async function resolveSources(ctx: TenantContext, projectId: string, type: ReportType, parameters: ReportParameters, now: Date): Promise<ResolvedSources> {
  const scope = { organizationId: ctx.organizationId, projectId };
  const resolved: ReportParameters = { ...parameters };
  const ids: string[] = [];
  let head: { id: string; number: number; branch: string | null; methodologyVersion: number | null } | null = null;

  if (usesAnalysis(type)) {
    if (parameters.analysisId) {
      const found = await db.analysis.findFirst({ where: { ...scope, id: parameters.analysisId }, select: { id: true, number: true, branch: true, status: true, debtEvaluatedAt: true, debtScore: { select: { methodologyVersion: true } } } });
      if (!found) throw new ReportError('SOURCE_MISSING');
      if (found.status !== 'COMPLETED' || !found.debtEvaluatedAt || !found.debtScore) throw new ReportError('SOURCE_NOT_READY');
      head = { id: found.id, number: found.number, branch: found.branch, methodologyVersion: found.debtScore.methodologyVersion };
    } else {
      const latest = await db.analysis.findFirst({
        where: { ...scope, ...EVALUATED, ...(parameters.branch ? { branch: parameters.branch } : {}) },
        select: { id: true, number: true, branch: true, debtScore: { select: { methodologyVersion: true } } },
        orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
      });
      if (!latest) throw new ReportError('NO_DATA');
      head = { id: latest.id, number: latest.number, branch: latest.branch, methodologyVersion: latest.debtScore?.methodologyVersion ?? null };
    }
    resolved.analysisId = head.id;
    resolved.branch = head.branch;
    ids.push(head.id);
  }

  let methodologyVersion = head?.methodologyVersion ?? null;
  if (type === 'COMPARISON' && head) {
    const base = parameters.baseAnalysisId
      ? await db.analysis.findFirst({ where: { ...scope, ...EVALUATED, id: parameters.baseAnalysisId }, select: { id: true, debtScore: { select: { methodologyVersion: true } } } })
      : await db.analysis.findFirst({ where: { ...scope, ...EVALUATED, branch: head.branch, number: { lt: head.number } }, select: { id: true, debtScore: { select: { methodologyVersion: true } } }, orderBy: { number: 'desc' } });
    if (!base || base.id === head.id) throw new ReportError('NOT_COMPARABLE');
    resolved.baseAnalysisId = base.id;
    ids.unshift(base.id);
    if (base.debtScore?.methodologyVersion !== methodologyVersion) methodologyVersion = null;
  }

  if (usesRange(type)) {
    resolved.range = parameters.range ?? '90d';
    const window = await getProjectAnalytics(ctx, projectId, analyticsInput(resolved, type), now);
    resolved.branch = window.branch;
    const versions = new Set(window.health.points.map((point) => point.methodologyVersion));
    for (const point of window.health.points) if (!ids.includes(point.analysisId)) ids.push(point.analysisId);
    if (type === 'HISTORICAL_ANALYTICS') {
      if (window.analyses === 0) throw new ReportError('NO_DATA');
      methodologyVersion = versions.size === 1 ? ([...versions][0] ?? null) : null;
    }
  }
  return { parameters: resolved, sourceAnalysisIds: ids, methodologyVersion };
}
);

function analyticsInput(parameters: ReportParameters, type: ReportType) {
  const one = REPORT_SPEC[type].filters === 'ONE';
  return {
    range: parameters.range ?? '90d',
    ...(parameters.range === 'custom' && parameters.from && parameters.to ? { from: parameters.from, to: parameters.to } : {}),
    tz: parameters.timeZone,
    ...(parameters.branch ? { branch: parameters.branch } : {}),
    ...(one && parameters.severities[0] ? { severity: parameters.severities[0] } : {}),
    ...(one && parameters.categories[0] ? { category: parameters.categories[0] } : {}),
  };
}

export function issueWhere(organizationId: string, analysisId: string, parameters: Pick<ReportParameters, 'severities' | 'categories' | 'issueScope'>): Prisma.AnalysisIssueWhereInput {
  return {
    organizationId,
    analysisId,
    ...(parameters.severities.length > 0 ? { severity: { in: parameters.severities } } : {}),
    ...(parameters.categories.length > 0 ? { category: { in: parameters.categories } } : {}),
    ...(parameters.issueScope === 'UNRESOLVED' ? { status: { in: [...UNRESOLVED] } } : {}),
  };
}

const ISSUE_ORDER: Prisma.AnalysisIssueOrderByWithRelationInput[] = [{ severity: 'desc' }, { confidenceScore: 'desc' }, { filePath: 'asc' }, { startLine: 'asc' }, { id: 'asc' }];

/** Issues in batches, most severe first, so an export never holds all rows of a large analysis. */
export async function* iterateIssues(where: Prisma.AnalysisIssueWhereInput, limit = MAX_EXPORT_ROWS): AsyncGenerator<ReportIssue[]> {
  let cursor: string | null = null;
  let read = 0;
  while (read < limit) {
    const rows: ReportIssue[] = await db.analysisIssue.findMany({ where, select: ISSUE, orderBy: ISSUE_ORDER, take: Math.min(BATCH, limit - read), ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    if (rows.length === 0) return;
    read += rows.length;
    cursor = rows.at(-1)?.id ?? null;
    yield rows;
    if (rows.length < BATCH) return;
  }
}

export async function* iterateFiles(analysisId: string, limit = MAX_EXPORT_ROWS): AsyncGenerator<ReportFile[]> {
  let cursor: string | null = null;
  let read = 0;
  while (read < limit) {
    const rows: (ReportFile & { id: string })[] = await db.analysisFile.findMany({ where: { analysisId }, select: { ...FILE, id: true }, orderBy: [{ filePath: 'asc' }, { id: 'asc' }], take: Math.min(BATCH, limit - read), ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    if (rows.length === 0) return;
    read += rows.length;
    cursor = rows.at(-1)?.id ?? null;
    yield rows.map((row) => {
      const file: Partial<typeof row> = { ...row };
      delete file.id;
      return file as ReportFile;
    });
    if (rows.length < BATCH) return;
  }
}

/** What the rule of an issue checks and why it matters — the engine's own description of the rule. */
export const ruleOf = (ruleId: string) => {
  const rule = getDebtRule(ruleId);
  return rule ? { id: rule.id, name: rule.name, description: rule.description } : { id: ruleId, name: ruleId, description: null };
};

const describeAnalysis = (row: AnalysisRow) => ({
  id: row.id,
  number: row.number,
  branch: row.branch,
  commitSha: row.commitSha,
  repository: row.repositoryFullName,
  finishedAt: row.finishedAt?.toISOString() ?? null,
  methodologyVersion: row.debtScore?.methodologyVersion ?? null,
  engineVersion: DEBT_ENGINE_VERSION,
  files: { total: row.totalFiles, analyzed: row.filesAnalyzed, skipped: row.skippedFiles, failed: row.failedFiles },
  metrics: row.summary
    ? {
        totalLines: row.summary.totalLines,
        codeLines: row.summary.codeLines,
        commentLines: row.summary.commentLines,
        blankLines: row.summary.blankLines,
        functions: row.summary.functionCount,
        classes: row.summary.classCount,
        averageComplexity: row.summary.averageComplexity,
        maxComplexity: row.summary.maxComplexity,
        maxFunctionLength: row.summary.maxFunctionLength,
        maxNestingDepth: row.summary.maxNestingDepth,
        maxParameterCount: row.summary.maxParameterCount,
        languages: (Array.isArray(row.summary.languages) ? row.summary.languages : []) as { language: string; files: number; codeLines?: number; lines?: number }[],
      }
    : null,
});
export type ReportAnalysis = ReturnType<typeof describeAnalysis>;

async function loadAnalysis(ctx: TenantContext, projectId: string, analysisId: string | null) {
  if (!analysisId) throw new ReportError('NO_DATA');
  const row = await db.analysis.findFirst({ where: { id: analysisId, organizationId: ctx.organizationId, projectId }, select: ANALYSIS });
  if (!row) throw new ReportError('SOURCE_MISSING');
  if (!row.debtScore) throw new ReportError('SOURCE_NOT_READY');
  return describeAnalysis(row);
}

async function analysisPart(ctx: TenantContext, projectId: string, parameters: ReportParameters, issueLimit: number) {
  const analysis = await loadAnalysis(ctx, projectId, parameters.analysisId);
  const where = issueWhere(ctx.organizationId, analysis.id, parameters);
  const [overview, distributions, hotspots, issues, matching] = await Promise.all([
    getAnalysisOverview(ctx, analysis.id),
    getIssueDistributions(ctx, analysis.id),
    getHotspots(ctx, analysis.id),
    issueLimit > 0 ? db.analysisIssue.findMany({ where, select: ISSUE, orderBy: ISSUE_ORDER, take: issueLimit }) : [],
    db.analysisIssue.count({ where }),
  ]);
  return { analysis, overview, distributions, hotspots, issues, matchingIssues: matching };
}
export type AnalysisPart = Awaited<ReturnType<typeof analysisPart>>;

async function comparisonPart(ctx: TenantContext, projectId: string, parameters: ReportParameters) {
  const [head, base] = await Promise.all([loadAnalysis(ctx, projectId, parameters.analysisId), loadAnalysis(ctx, projectId, parameters.baseAnalysisId)]);
  const first = await compareAnalyses(ctx, head.id, { base: base.id, bucket: 'new' });
  if (!first.comparison || !first.base) throw new ReportError('NOT_COMPARABLE');
  const buckets = ['new', 'gone', 'persistent', 'increased', 'decreased'] as const satisfies readonly CompareBucket[];
  const items = {} as Record<CompareBucket, CompareIssueRow[]>;
  for (const bucket of buckets) {
    const rows: CompareIssueRow[] = [];
    for (let page = 1; rows.length < COMPARISON_ITEMS && rows.length < first.comparison.totals[bucket]; page += 1) {
      const result = bucket === 'new' && page === 1 ? first : await compareAnalyses(ctx, head.id, { base: base.id, bucket, page });
      const batch: CompareIssueRow[] = result.comparison?.items ?? [];
      rows.push(...batch);
      if (batch.length < COMPARE_PAGE_SIZE) break;
    }
    items[bucket] = rows.slice(0, COMPARISON_ITEMS);
  }
  return { head, base, metrics: { head: first.head, base: first.base }, comparison: { scoreComparable: first.comparison.scoreComparable, scoreNote: first.comparison.scoreNote, rules: first.comparison.rules, totals: first.comparison.totals }, items };
}
export type ComparisonPart = Awaited<ReturnType<typeof comparisonPart>>;

export type ReportData =
  | { type: 'ANALYSIS' | 'TECHNICAL_DEBT'; current: AnalysisPart }
  | { type: 'EXECUTIVE_SUMMARY' | 'REMEDIATION_PROGRESS'; current: AnalysisPart; analytics: ProjectAnalytics }
  | { type: 'HISTORICAL_ANALYTICS'; analytics: ProjectAnalytics }
  | { type: 'COMPARISON'; comparison: ComparisonPart };

export type ReportJobInput = { organizationId: string; projectId: string; createdById: string | null; type: ReportType; parameters: ReportParameters; requestedAt: Date };

/** Reads everything a report of the given type shows. `issueLimit` bounds the issue list it carries. */
export async function loadReportData(input: ReportJobInput, issueLimit: number): Promise<ReportData> {
  const ctx = reportContext(input.organizationId, input.createdById);
  const { projectId, parameters, type } = input;
  // "The last 30 days" means the 30 days before the report was requested.
  const analytics = () => getProjectAnalytics(ctx, projectId, analyticsInput(parameters, type), input.requestedAt);
  switch (type) {
    case 'ANALYSIS':
      return { type, current: await analysisPart(ctx, projectId, parameters, TOP_FINDINGS) };
    case 'TECHNICAL_DEBT':
      return { type, current: await analysisPart(ctx, projectId, parameters, issueLimit) };
    case 'EXECUTIVE_SUMMARY':
      return { type, current: await analysisPart(ctx, projectId, parameters, TOP_FINDINGS), analytics: await analytics() };
    case 'REMEDIATION_PROGRESS':
      return { type, current: await analysisPart(ctx, projectId, { ...parameters, issueScope: 'UNRESOLVED' }, TOP_FINDINGS), analytics: await analytics() };
    case 'HISTORICAL_ANALYTICS':
      return { type, analytics: await analytics() };
    case 'COMPARISON':
      return { type, comparison: await comparisonPart(ctx, projectId, parameters) };
  }
}

export async function loadProject(organizationId: string, projectId: string) {
  const project = await db.project.findFirst({ where: { id: projectId, organizationId }, select: { id: true, name: true, slug: true, repository: { select: { fullName: true } } } });
  if (!project) throw new ReportError('SOURCE_MISSING');
  return { id: project.id, name: project.name, slug: project.slug, repository: project.repository?.fullName ?? null };
}
export type ReportProject = Awaited<ReturnType<typeof loadProject>>;
