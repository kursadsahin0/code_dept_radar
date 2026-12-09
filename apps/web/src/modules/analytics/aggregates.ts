import 'server-only';

import { HIGH_COMPLEXITY_ABOVE, OVERLAP_FACTOR } from '@cdr/analysis-engine';
import { Prisma } from '@cdr/db';
import type { IssueCategory, Severity } from '@cdr/db/enums';

import type { Db } from '@/server/db-types';

/*
 * The aggregate queries behind historical analytics (docs/TREND_METHODOLOGY.md). The same queries
 * fill the stored snapshots (one analysis, no filter) and answer filtered requests (many analyses,
 * with a severity, category or language), so a filtered chart can never disagree with the
 * unfiltered one about what is counted.
 *
 * Callers pass analysis ids they already scoped to an organization; issue and event queries
 * repeat the organization as a second guard.
 */

/** Fixed limits of the complexity counts. They do not follow a project's rule settings, so the counts stay comparable over time. */
export { HIGH_COMPLEXITY_ABOVE };
export const LARGE_FILE_CODE_LINES_ABOVE = 500;
export const DEEP_NESTING_ABOVE = 4;

export type IssueFilter = { severity?: Severity | undefined; category?: IssueCategory | undefined; language?: string | undefined };
export const hasIssueFilter = (filter: IssueFilter) => Boolean(filter.severity || filter.category || filter.language);

/** `AND …` conditions of an issue filter on the given table alias (a constant of this file, never input). */
export function issueFilterSql(alias: 'i' | 'h' | 'b', filter: IssueFilter): Prisma.Sql {
  const table = Prisma.raw(alias);
  const parts: Prisma.Sql[] = [];
  if (filter.severity) parts.push(Prisma.sql`AND ${table}.severity = ${filter.severity}::"Severity"`);
  if (filter.category) parts.push(Prisma.sql`AND ${table}.category = ${filter.category}::"IssueCategory"`);
  if (filter.language) parts.push(Prisma.sql`AND ${table}.language = ${filter.language}`);
  return parts.length > 0 ? Prisma.join(parts, ' ') : Prisma.empty;
}

/**
 * P08's total effort in SQL: issues without a function scope count in full; inside one function
 * the largest estimate counts in full and every further one at OVERLAP_FACTOR
 * (`totalEffort` in the engine; tests check that both give the same number).
 */
const effortSql = (sum: Prisma.Sql, max: Prisma.Sql) =>
  Prisma.sql`ROUND(COALESCE(SUM(CASE WHEN scope_line IS NULL THEN COALESCE(${sum}, 0) ELSE COALESCE(${max} + ${OVERLAP_FACTOR}::numeric * (${sum} - ${max}), 0) END), 0))::int`;

export type IssueAggregate = {
  total: number;
  open: number;
  acknowledged: number;
  resolved: number;
  ignored: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
  /** Estimated effort of the unresolved issues. */
  remainingEffort: number;
  /** Estimated effort of every detected issue. */
  detectedEffort: number;
};

export const EMPTY_ISSUES: IssueAggregate = { total: 0, open: 0, acknowledged: 0, resolved: 0, ignored: 0, critical: 0, high: 0, medium: 0, low: 0, info: 0, remainingEffort: 0, detectedEffort: 0 };

/** Issue counts of each analysis by status group, and its unresolved issues by severity. */
export async function aggregateIssues(client: Db, organizationId: string, analysisIds: readonly string[], filter: IssueFilter = {}): Promise<Map<string, IssueAggregate>> {
  if (analysisIds.length === 0) return new Map();
  const rows = await client.$queryRaw<({ analysisId: string } & IssueAggregate)[]>(Prisma.sql`
    WITH scoped AS (
      SELECT i.analysis_id, i.status, i.severity, i.file_path, i.scope_line, i.effort_minutes,
             (i.status IN ('OPEN', 'REOPENED', 'ACKNOWLEDGED')) AS unresolved
      FROM analysis_issues i
      WHERE i.organization_id = ${organizationId} AND i.analysis_id = ANY(${[...analysisIds]}::text[]) ${issueFilterSql('i', filter)}
    ), counts AS (
      SELECT analysis_id,
             COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE status IN ('OPEN', 'REOPENED'))::int AS open,
             COUNT(*) FILTER (WHERE status = 'ACKNOWLEDGED')::int AS acknowledged,
             COUNT(*) FILTER (WHERE status = 'RESOLVED')::int AS resolved,
             COUNT(*) FILTER (WHERE status IN ('WONT_FIX', 'FALSE_POSITIVE'))::int AS ignored,
             COUNT(*) FILTER (WHERE unresolved AND severity = 'CRITICAL')::int AS critical,
             COUNT(*) FILTER (WHERE unresolved AND severity = 'HIGH')::int AS high,
             COUNT(*) FILTER (WHERE unresolved AND severity = 'MEDIUM')::int AS medium,
             COUNT(*) FILTER (WHERE unresolved AND severity = 'LOW')::int AS low,
             COUNT(*) FILTER (WHERE unresolved AND severity = 'INFO')::int AS info
      FROM scoped GROUP BY analysis_id
    ), scopes AS (
      SELECT analysis_id, scope_line,
             SUM(effort_minutes) AS s, MAX(effort_minutes) AS m,
             SUM(effort_minutes) FILTER (WHERE unresolved) AS su, MAX(effort_minutes) FILTER (WHERE unresolved) AS mu
      FROM scoped GROUP BY analysis_id, file_path, scope_line
    ), effort AS (
      SELECT analysis_id, ${effortSql(Prisma.sql`s`, Prisma.sql`m`)} AS "detectedEffort", ${effortSql(Prisma.sql`su`, Prisma.sql`mu`)} AS "remainingEffort"
      FROM scopes GROUP BY analysis_id
    )
    SELECT c.analysis_id AS "analysisId", c.total, c.open, c.acknowledged, c.resolved, c.ignored, c.critical, c.high, c.medium, c.low, c.info,
           e."remainingEffort", e."detectedEffort"
    FROM counts c JOIN effort e ON e.analysis_id = c.analysis_id`);
  return new Map(rows.map(({ analysisId, ...values }) => [analysisId, values]));
}

export type LifecyclePair = { head: string; base: string; /** Rules that ran the same way in both analyses. */ rules: readonly string[] };
export type LifecycleAggregate = {
  /** Never detected in an earlier analysis of the branch. */
  new: number;
  /** Detected before, absent from the previous analysis, detected again. */
  reappeared: number;
  /** Also in the previous analysis. */
  persistent: number;
  /** In the previous analysis, gone now, and the file was analyzed again or no longer exists. */
  disappeared: number;
  /** In the previous analysis, not detected now, but the file was not analyzed this time. */
  unverifiedGone: number;
  newEffort: number;
  removedEffort: number;
};

export const EMPTY_LIFECYCLE: LifecycleAggregate = { new: 0, reappeared: 0, persistent: 0, disappeared: 0, unverifiedGone: 0, newEffort: 0, removedEffort: 0 };

/**
 * What changed between each analysis and the one before it on the same branch, by fingerprint.
 * Only issues of rules that ran identically in both analyses are compared (P09's rule): a rule
 * whose version or thresholds changed makes issues appear and vanish without the code changing.
 */
export async function aggregateLifecycle(client: Db, organizationId: string, pairs: readonly LifecyclePair[], filter: IssueFilter = {}): Promise<Map<string, LifecycleAggregate>> {
  const result = new Map<string, LifecycleAggregate>(pairs.map((pair) => [pair.head, { ...EMPTY_LIFECYCLE }]));
  const allowed = pairs.flatMap((pair) => pair.rules.map((ruleId) => ({ head: pair.head, ruleId })));
  if (pairs.length === 0 || allowed.length === 0) return result;
  const rows = await client.$queryRaw<{ analysisId: string; kind: 'new' | 'reappeared' | 'persistent' | 'disappeared' | 'unverified'; issues: number; effort: number }[]>(Prisma.sql`
    WITH pairs AS (SELECT * FROM unnest(${pairs.map((pair) => pair.head)}::text[], ${pairs.map((pair) => pair.base)}::text[]) AS p(head, base)),
    allowed AS (SELECT * FROM unnest(${allowed.map((entry) => entry.head)}::text[], ${allowed.map((entry) => entry.ruleId)}::text[]) AS a(head, rule_id)),
    head_side AS (
      SELECT p.head AS analysis_id,
             CASE WHEN b.id IS NOT NULL THEN 'persistent'
                  WHEN EXISTS (
                    SELECT 1 FROM analysis_issues e JOIN analyses ea ON ea.id = e.analysis_id
                    WHERE e.project_id = h.project_id AND e.fingerprint = h.fingerprint AND e.analysis_id <> p.head
                      AND ea.branch IS NOT DISTINCT FROM ha.branch AND ea.finished_at < ha.finished_at
                  ) THEN 'reappeared'
                  ELSE 'new' END AS kind,
             h.file_path, h.scope_line, h.effort_minutes
      FROM pairs p
      JOIN analyses ha ON ha.id = p.head
      JOIN analysis_issues h ON h.analysis_id = p.head AND h.organization_id = ${organizationId}
      JOIN allowed a ON a.head = p.head AND a.rule_id = h.rule_id
      LEFT JOIN analysis_issues b ON b.analysis_id = p.base AND b.fingerprint = h.fingerprint
      WHERE TRUE ${issueFilterSql('h', filter)}
    ), base_side AS (
      SELECT p.head AS analysis_id,
             CASE WHEN hf.id IS NOT NULL AND hf.parser_status <> 'PARSED' THEN 'unverified'
                  WHEN hf.id IS NULL AND COALESCE(hs.unrecorded_skips, 0) > 0 THEN 'unverified'
                  ELSE 'disappeared' END AS kind,
             b.file_path, b.scope_line, b.effort_minutes
      FROM pairs p
      JOIN analysis_issues b ON b.analysis_id = p.base AND b.organization_id = ${organizationId}
      JOIN allowed a ON a.head = p.head AND a.rule_id = b.rule_id
      LEFT JOIN analysis_issues h ON h.analysis_id = p.head AND h.fingerprint = b.fingerprint
      LEFT JOIN analysis_files hf ON hf.analysis_id = p.head AND hf.file_path = b.file_path
      LEFT JOIN analysis_summaries hs ON hs.analysis_id = p.head
      WHERE h.id IS NULL ${issueFilterSql('b', filter)}
    ), scopes AS (
      SELECT analysis_id, kind, scope_line, COUNT(*) AS n, SUM(effort_minutes) AS s, MAX(effort_minutes) AS m
      FROM (SELECT * FROM head_side UNION ALL SELECT * FROM base_side) changes
      GROUP BY analysis_id, kind, file_path, scope_line
    )
    SELECT analysis_id AS "analysisId", kind, SUM(n)::int AS issues, ${effortSql(Prisma.sql`s`, Prisma.sql`m`)} AS effort
    FROM scopes GROUP BY analysis_id, kind`);
  for (const row of rows) {
    const entry = result.get(row.analysisId);
    if (!entry) continue;
    if (row.kind === 'unverified') entry.unverifiedGone = row.issues;
    else entry[row.kind] = row.issues;
    if (row.kind === 'new') entry.newEffort = row.effort;
    if (row.kind === 'disappeared') entry.removedEffort = row.effort;
  }
  return result;
}

export type ManualAggregate = { resolved: number; ignored: number; reopened: number };
export const EMPTY_MANUAL: ManualAggregate = { resolved: 0, ignored: 0, reopened: 0 };

/** Status changes users made on the issues of each analysis: distinct issues per kind of change. */
export async function aggregateManualChanges(client: Db, organizationId: string, analysisIds: readonly string[], filter: IssueFilter = {}): Promise<Map<string, ManualAggregate>> {
  if (analysisIds.length === 0) return new Map();
  const rows = await client.$queryRaw<({ analysisId: string } & ManualAggregate)[]>(Prisma.sql`
    SELECT e.analysis_id AS "analysisId",
           COUNT(DISTINCT e.fingerprint) FILTER (WHERE e.to_status = 'RESOLVED')::int AS resolved,
           COUNT(DISTINCT e.fingerprint) FILTER (WHERE e.to_status IN ('WONT_FIX', 'FALSE_POSITIVE'))::int AS ignored,
           COUNT(DISTINCT e.fingerprint) FILTER (WHERE e.to_status = 'OPEN' AND e.from_status IN ('RESOLVED', 'WONT_FIX', 'FALSE_POSITIVE'))::int AS reopened
    FROM issue_events e
    JOIN analysis_issues i ON i.analysis_id = e.analysis_id AND i.fingerprint = e.fingerprint
    WHERE e.organization_id = ${organizationId} AND e.analysis_id = ANY(${[...analysisIds]}::text[]) AND e.type = 'STATUS_CHANGED' ${issueFilterSql('i', filter)}
    GROUP BY e.analysis_id`);
  return new Map(rows.map(({ analysisId, ...values }) => [analysisId, values]));
}

export type FileAggregate = {
  analyzedFiles: number;
  totalLines: number;
  codeLines: number;
  functionCount: number;
  /**
   * Functions behind the per-function values (length, high-complexity count). Equal to
   * functionCount when the engine totalled every function; lower for analyses made before that,
   * where only the stored (most complex) functions of each file can be read.
   */
  functionsMeasured: number;
  averageComplexity: number | null;
  maximumComplexity: number | null;
  averageFunctionLength: number | null;
  highComplexityFunctions: number;
  largeFiles: number;
  deepNestingFiles: number;
};

export const EMPTY_FILES: FileAggregate = { analyzedFiles: 0, totalLines: 0, codeLines: 0, functionCount: 0, functionsMeasured: 0, averageComplexity: null, maximumComplexity: null, averageFunctionLength: null, highComplexityFunctions: 0, largeFiles: 0, deepNestingFiles: 0 };

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * What the parsers measured in the parsed files of each analysis. Only measured values are used:
 * an average is null when no function was measured, never zero.
 *
 * Function length and the high-complexity count come from the per-file totals over every function
 * when the analysis has them for all its files. Older analyses lack the totals; for those the
 * stored functions of each file are read instead, and functionsMeasured says how many that was.
 */
export async function aggregateFiles(client: Db, analysisIds: readonly string[], language?: string): Promise<Map<string, FileAggregate>> {
  if (analysisIds.length === 0) return new Map();
  const ids = [...analysisIds];
  const byLanguage = language ? Prisma.sql`AND f.language = ${language}` : Prisma.empty;
  const [files, functions] = await Promise.all([
    client.$queryRaw<{ analysisId: string; files: number; totalLines: number; codeLines: number; functions: number; complexity: number; maxComplexity: number | null; largeFiles: number; deepNestingFiles: number; lengthTotal: number | null; high: number | null; untotalled: number }[]>(Prisma.sql`
      SELECT f.analysis_id AS "analysisId",
             COUNT(*)::int AS files,
             COALESCE(SUM(f.total_lines), 0)::int AS "totalLines",
             COALESCE(SUM(f.code_lines), 0)::int AS "codeLines",
             COALESCE(SUM(f.function_count), 0)::int AS functions,
             COALESCE(SUM(f.total_complexity), 0)::int AS complexity,
             MAX(f.max_complexity)::int AS "maxComplexity",
             COUNT(*) FILTER (WHERE f.code_lines > ${LARGE_FILE_CODE_LINES_ABOVE})::int AS "largeFiles",
             COUNT(*) FILTER (WHERE f.max_nesting_depth > ${DEEP_NESTING_ABOVE})::int AS "deepNestingFiles",
             SUM(f.total_function_length)::int AS "lengthTotal",
             SUM(f.high_complexity_functions)::int AS high,
             COUNT(*) FILTER (WHERE f.function_count > 0 AND (f.total_function_length IS NULL OR f.high_complexity_functions IS NULL))::int AS untotalled
      FROM analysis_files f
      WHERE f.analysis_id = ANY(${ids}::text[]) AND f.parser_status = 'PARSED' ${byLanguage}
      GROUP BY f.analysis_id`),
    client.$queryRaw<{ analysisId: string; measured: number; high: number; lengthTotal: number | null; lengthCount: number }[]>(Prisma.sql`
      SELECT f.analysis_id AS "analysisId",
             COUNT(*)::int AS measured,
             COUNT(*) FILTER (WHERE (fn->>'complexity')::int > ${HIGH_COMPLEXITY_ABOVE})::int AS high,
             SUM((fn->>'length')::int) FILTER (WHERE jsonb_typeof(fn->'length') = 'number')::int AS "lengthTotal",
             COUNT(*) FILTER (WHERE jsonb_typeof(fn->'length') = 'number')::int AS "lengthCount"
      FROM analysis_files f
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(f.functions) = 'array' THEN f.functions ELSE '[]'::jsonb END) AS fn
      WHERE f.analysis_id = ANY(${ids}::text[]) AND f.parser_status = 'PARSED' AND jsonb_typeof(fn->'complexity') = 'number' ${byLanguage}
      GROUP BY f.analysis_id`),
  ]);
  const measured = new Map(functions.map((row) => [row.analysisId, row]));
  return new Map(
    files.map((row) => {
      const fn = measured.get(row.analysisId);
      // Totals over every function, when the engine wrote them for all files of the analysis.
      const exact = row.functions > 0 && row.untotalled === 0 && row.lengthTotal !== null && row.high !== null;
      return [
        row.analysisId,
        {
          analyzedFiles: row.files,
          totalLines: row.totalLines,
          codeLines: row.codeLines,
          functionCount: row.functions,
          functionsMeasured: exact ? row.functions : (fn?.measured ?? 0),
          averageComplexity: row.functions > 0 ? round2(row.complexity / row.functions) : null,
          maximumComplexity: row.maxComplexity,
          averageFunctionLength: exact ? round2((row.lengthTotal as number) / row.functions) : fn && fn.lengthCount > 0 && fn.lengthTotal !== null ? round2(fn.lengthTotal / fn.lengthCount) : null,
          highComplexityFunctions: exact ? (row.high as number) : (fn?.high ?? 0),
          largeFiles: row.largeFiles,
          deepNestingFiles: row.deepNestingFiles,
        },
      ];
    }),
  );
}

export type LanguageShare = { language: string; files: number; codeLines: number; totalLines: number };

/** Parsed files of one analysis by language. Files that were skipped or failed to parse are not counted. */
export async function aggregateLanguages(client: Db, analysisId: string): Promise<LanguageShare[]> {
  return client.$queryRaw<LanguageShare[]>(Prisma.sql`
    SELECT f.language, COUNT(*)::int AS files, COALESCE(SUM(f.code_lines), 0)::int AS "codeLines", COALESCE(SUM(f.total_lines), 0)::int AS "totalLines"
    FROM analysis_files f
    WHERE f.analysis_id = ${analysisId} AND f.parser_status = 'PARSED' AND f.language IS NOT NULL
    GROUP BY f.language
    ORDER BY COUNT(*) DESC, f.language ASC`);
}
