import 'server-only';

import { createHash } from 'node:crypto';

import { composeReport } from '@/modules/reports/compose';
import { CsvWriter, type CsvValue } from '@/modules/reports/csv';
import { iterateFiles, iterateIssues, issueWhere, loadProject, loadReportData, MAX_EXPORT_ROWS, MAX_PDF_ISSUES, ReportError, ruleOf, type ReportData, type ReportIssue, type ReportJobInput, type ReportProject } from '@/modules/reports/data';
import type { Block, ReportDocument, ReportSummary } from '@/modules/reports/document';
import { REPORT_SPEC, type CsvDataset, type ReportFormat, type ReportStage, type ReportType } from '@/modules/reports/schemas';
import { PdfTooLargeError, renderPdf } from './pdf';

/*
 * Builds the file of a report in its format (docs/P11_REPORTS_EXPORT.md). CSV and JSON carry the
 * stored values in a stable, untranslated shape for other tools; the PDF is the document in the
 * report's language.
 */

/** Version of the JSON export. Fields are only ever added within a major version. */
export const JSON_SCHEMA_VERSION = '1.0';

export type BuiltFile = { buffer: Buffer; extension: 'pdf' | 'csv' | 'json'; contentType: string; checksum: string; summary: ReportSummary };
export type BuildInput = { reportId: string; title: string; type: ReportType; format: ReportFormat; job: ReportJobInput; generatedAt: Date; onStage?: (stage: ReportStage, progress: number) => Promise<void> };

const CONTENT_TYPE = { pdf: 'application/pdf', csv: 'text/csv; charset=utf-8', json: 'application/json; charset=utf-8' } as const;

function summaryOf(document: ReportDocument, extra: Partial<ReportSummary> = {}): ReportSummary {
  const kpis = document.sections.flatMap((section) => section.blocks).find((block): block is Extract<Block, { kind: 'kpis' }> => block.kind === 'kpis');
  return { sections: document.sections.map((section) => ({ id: section.id, title: section.title })), kpis: kpis?.items.slice(0, 6) ?? [], meta: document.meta, ...extra };
}

export async function buildReportFile(input: BuildInput): Promise<BuiltFile> {
  const stage = input.onStage ?? (async () => undefined);
  await stage('COLLECTING', 10);
  const project = await loadProject(input.job.organizationId, input.job.projectId);
  // A PDF lists a bounded number of issues; CSV and JSON read every issue in batches below.
  const data = await loadReportData(input.job, input.format === 'PDF' ? MAX_PDF_ISSUES : 0);
  const document = composeReport({ type: input.type, title: input.title, parameters: input.job.parameters, project, data, generatedAt: input.generatedAt });
  await stage('RENDERING', 50);

  let buffer: Buffer;
  let extension: BuiltFile['extension'];
  let extra: Partial<ReportSummary> = {};
  if (input.format === 'PDF') {
    try {
      const pdf = await renderPdf(document, { locale: input.job.parameters.locale, author: project.name });
      buffer = pdf.buffer;
      extra = { pages: pdf.pages };
    } catch (error) {
      if (error instanceof PdfTooLargeError) throw new ReportError('TOO_LARGE');
      throw error;
    }
    extension = 'pdf';
  } else if (input.format === 'CSV') {
    const csv = await buildCsv(input, data);
    buffer = csv.buffer;
    extra = { rows: csv.rows };
    extension = 'csv';
  } else {
    buffer = await buildJson(input, project, data);
    extension = 'json';
  }
  return { buffer, extension, contentType: CONTENT_TYPE[extension], checksum: createHash('sha256').update(buffer).digest('hex'), summary: summaryOf(document, extra) };
}

// ───────────────────────────── CSV ─────────────────────────────

const ISSUE_HEADER = ['severity', 'category', 'confidence', 'status', 'rule_id', 'rule_version', 'rule_name', 'title', 'description', 'suggested_fix', 'file_path', 'start_line', 'end_line', 'symbol', 'language', 'estimated_effort_minutes', 'first_detected_at', 'fingerprint', 'issue_id'];
const issueRow = (issue: ReportIssue): CsvValue[] => [issue.severity, issue.category, issue.confidenceScore, issue.status, issue.ruleId, issue.ruleVersion, ruleOf(issue.ruleId).name, issue.title, issue.description, issue.suggestion, issue.filePath, issue.startLine, issue.endLine, issue.symbolName, issue.language, issue.effortMinutes, issue.firstDetectedAt.toISOString(), issue.fingerprint, issue.id];

const FILE_HEADER = ['file_path', 'language', 'parser_status', 'skip_reason', 'size_bytes', 'total_lines', 'code_lines', 'comment_lines', 'blank_lines', 'functions', 'classes', 'total_complexity', 'max_complexity', 'average_complexity', 'max_function_length', 'max_nesting_depth', 'max_parameters'];

async function buildCsv(input: BuildInput, data: ReportData): Promise<{ buffer: Buffer; rows: number }> {
  const parameters = input.job.parameters;
  const dataset: CsvDataset = parameters.csvDataset ?? (REPORT_SPEC[input.type].csv[0] as CsvDataset);
  const delimiter = parameters.delimiter;
  const tooLarge = (rows: number) => {
    if (rows >= MAX_EXPORT_ROWS) throw new ReportError('TOO_LARGE');
  };

  if (dataset === 'ISSUES' && 'current' in data) {
    const csv = new CsvWriter(delimiter, ISSUE_HEADER);
    for await (const batch of iterateIssues(issueWhere(input.job.organizationId, data.current.analysis.id, parameters), MAX_EXPORT_ROWS + 1)) for (const issue of batch) csv.write(issueRow(issue));
    tooLarge(csv.rows);
    return { buffer: csv.end(), rows: csv.rows };
  }
  if (dataset === 'FILE_METRICS' && 'current' in data) {
    const csv = new CsvWriter(delimiter, FILE_HEADER);
    for await (const batch of iterateFiles(data.current.analysis.id, MAX_EXPORT_ROWS + 1)) {
      for (const file of batch) csv.write([file.filePath, file.language, file.parserStatus, file.skipReason, file.fileSize, file.totalLines, file.codeLines, file.commentLines, file.blankLines, file.functionCount, file.classCount, file.totalComplexity, file.maxComplexity, file.averageComplexity, file.maxFunctionLength, file.maxNestingDepth, file.maxParameterCount]);
    }
    tooLarge(csv.rows);
    return { buffer: csv.end(), rows: csv.rows };
  }
  if (dataset === 'SUMMARY' && 'current' in data) {
    const { analysis, overview } = data.current;
    const score = overview.score.evaluated ? overview.score : null;
    const csv = new CsvWriter(delimiter, ['section', 'metric', 'value']);
    const rows: [string, string, CsvValue][] = [
      ['analysis', 'number', analysis.number],
      ['analysis', 'finished_at', analysis.finishedAt],
      ['analysis', 'branch', analysis.branch],
      ['analysis', 'commit', analysis.commitSha],
      ['analysis', 'repository', analysis.repository],
      ['analysis', 'debt_engine_version', analysis.engineVersion],
      ['score', 'methodology_version', analysis.methodologyVersion],
      ['score', 'status', score?.recorded?.status ?? null],
      ['score', 'technical_debt_score', score?.current?.score ?? null],
      ['score', 'estimated_effort_minutes', score?.current?.estimatedEffortMinutes ?? null],
      ['issues', 'detected', overview.statuses.detected],
      ['issues', 'unresolved', overview.statuses.unresolved],
      ['issues', 'open', overview.statuses.open],
      ['issues', 'acknowledged', overview.statuses.acknowledged],
      ['issues', 'resolved', overview.statuses.resolved],
      ['issues', 'ignored', overview.statuses.ignored],
      ...data.current.distributions.severity.map((row): [string, string, CsvValue] => ['unresolved_by_severity', row.severity, row.issues]),
      ...data.current.distributions.category.map((row): [string, string, CsvValue] => ['unresolved_by_category', row.category, row.issues]),
      ['files', 'total', analysis.files.total],
      ['files', 'analyzed', analysis.files.analyzed],
      ['files', 'skipped', analysis.files.skipped],
      ['files', 'failed', analysis.files.failed],
      ['code', 'total_lines', analysis.metrics?.totalLines ?? null],
      ['code', 'code_lines', analysis.metrics?.codeLines ?? null],
      ['code', 'functions', analysis.metrics?.functions ?? null],
      ['code', 'classes', analysis.metrics?.classes ?? null],
      ['code', 'average_complexity', analysis.metrics?.averageComplexity ?? null],
      ['code', 'max_complexity', analysis.metrics?.maxComplexity ?? null],
      ['code', 'max_function_length', analysis.metrics?.maxFunctionLength ?? null],
    ];
    for (const row of rows) csv.write(row);
    return { buffer: csv.end(), rows: csv.rows };
  }
  if ((dataset === 'TRENDS' || dataset === 'PROGRESS') && 'analytics' in data) {
    const a = data.analytics;
    const csv = new CsvWriter(
      delimiter,
      dataset === 'TRENDS'
        ? ['analysis_number', 'analysis_id', 'finished_at', 'technical_debt_score', 'methodology_version', 'unresolved', 'critical', 'high', 'medium', 'low', 'info', 'detected', 'marked_resolved', 'ignored', 'new', 'reappeared', 'gone_from_code', 'not_detected_file_not_analyzed', 'average_complexity', 'max_complexity', 'high_complexity_functions', 'large_files', 'remaining_effort_minutes']
        : ['analysis_number', 'analysis_id', 'finished_at', 'detected', 'open', 'acknowledged', 'marked_resolved', 'ignored', 'unresolved', 'gone_from_code', 'manually_resolved', 'manually_ignored', 'manually_reopened', 'remaining_effort_minutes', 'detected_effort_minutes', 'new_effort_minutes', 'removed_effort_minutes'],
    );
    a.health.points.forEach((health, index) => {
      const issues = a.issues.points[index];
      const lifecycle = a.lifecycle.points[index];
      const complexity = a.complexity.points[index];
      const remediation = a.remediation.points[index];
      if (!issues || !lifecycle || !complexity || !remediation) return;
      csv.write(
        dataset === 'TRENDS'
          ? [health.number, health.analysisId, health.date, health.score, health.methodologyVersion, issues.unresolved, issues.critical, issues.high, issues.medium, issues.low, issues.info, issues.detected, issues.resolved, issues.ignored, lifecycle.new, lifecycle.reappeared, lifecycle.disappeared, lifecycle.unverifiedGone, complexity.averageComplexity, complexity.maximumComplexity, complexity.highComplexityFunctions, complexity.largeFiles, remediation.remainingEffort]
          : [health.number, health.analysisId, health.date, issues.detected, issues.open, issues.acknowledged, issues.resolved, issues.ignored, issues.unresolved, lifecycle.disappeared, lifecycle.manuallyResolved, lifecycle.manuallyIgnored, lifecycle.manuallyReopened, remediation.remainingEffort, remediation.detectedEffort, remediation.newEffort, remediation.removedEffort],
      );
    });
    return { buffer: csv.end(), rows: csv.rows };
  }
  throw new ReportError('INTERNAL');
}

// ───────────────────────────── JSON ─────────────────────────────

const issueJson = (issue: ReportIssue) => ({
  id: issue.id,
  fingerprint: issue.fingerprint,
  rule: { id: issue.ruleId, version: issue.ruleVersion, name: ruleOf(issue.ruleId).name },
  category: issue.category,
  severity: issue.severity,
  confidence: issue.confidenceScore,
  certainty: issue.certainty,
  status: issue.status,
  title: issue.title,
  description: issue.description,
  suggestedFix: issue.suggestion,
  estimatedEffortMinutes: issue.effortMinutes,
  location: { filePath: issue.filePath, startLine: issue.startLine, endLine: issue.endLine, symbol: issue.symbolName },
  language: issue.language,
  firstDetectedAt: issue.firstDetectedAt.toISOString(),
});

/**
 * The JSON export. The top-level keys are always present — null or empty where a report type has
 * no such part — so a consumer can rely on the shape. Issues and file metrics are written in
 * batches as they are read.
 */
async function buildJson(input: BuildInput, project: ReportProject, data: ReportData): Promise<Buffer> {
  const parameters = input.job.parameters;
  const current = 'current' in data ? data.current : null;
  const analytics = 'analytics' in data ? data.analytics : null;
  const head = {
    schemaVersion: JSON_SCHEMA_VERSION,
    report: { id: input.reportId, title: input.title, type: input.type, requestedAt: input.job.requestedAt.toISOString(), parameters: { ...parameters } },
    project: { id: project.id, name: project.name, repository: project.repository },
    analysis: current ? current.analysis : 'comparison' in data ? data.comparison.head : null,
    summary: current
      ? {
          score: current.overview.score.evaluated ? { status: current.overview.score.recorded?.status ?? null, value: current.overview.score.current?.score ?? null, methodologyVersion: current.overview.score.recorded?.methodologyVersion ?? null, estimatedEffortMinutes: current.overview.score.current?.estimatedEffortMinutes ?? null } : null,
          issues: current.overview.statuses,
          unresolvedBySeverity: Object.fromEntries(current.distributions.severity.map((row) => [row.severity, row.issues])),
          unresolvedByCategory: Object.fromEntries(current.distributions.category.map((row) => [row.category, row.issues])),
          hotspots: current.hotspots.files,
          matchingIssues: current.matchingIssues,
        }
      : null,
  };
  const tail = {
    history: analytics
      ? {
          branch: analytics.branch,
          range: analytics.range,
          analyses: analytics.health.points.map((health, index) => ({
            ...health,
            issues: analytics.issues.points[index] ?? null,
            lifecycle: analytics.lifecycle.points[index] ?? null,
            complexity: analytics.complexity.points[index] ?? null,
            remediation: analytics.remediation.points[index] ?? null,
          })),
          insights: analytics.insights,
          hotspots: analytics.hotspots.files,
        }
      : null,
    comparison: 'comparison' in data ? { base: data.comparison.metrics.base, head: data.comparison.metrics.head, ...data.comparison.comparison, items: data.comparison.items } : null,
    generatedAt: input.generatedAt.toISOString(),
  };

  const chunks: string[] = [];
  const open = JSON.stringify(head);
  chunks.push(open.slice(0, -1), ',"issues":[');
  let rows = 0;
  let first = true;
  const push = (value: unknown) => {
    chunks.push(`${first ? '' : ','}${JSON.stringify(value)}`);
    first = false;
    rows += 1;
    if (rows > MAX_EXPORT_ROWS) throw new ReportError('TOO_LARGE');
  };
  // Issue lists: every matching issue of the source analysis (an analysis-based report).
  if (current) for await (const batch of iterateIssues(issueWhere(input.job.organizationId, current.analysis.id, parameters), MAX_EXPORT_ROWS + 1)) for (const issue of batch) push(issueJson(issue));
  chunks.push('],"fileMetrics":[');
  first = true;
  if (current && input.type === 'ANALYSIS') for await (const batch of iterateFiles(current.analysis.id, MAX_EXPORT_ROWS + 1)) for (const file of batch) push(file);
  chunks.push('],', JSON.stringify(tail).slice(1));
  return Buffer.from(chunks.join(''), 'utf8');
}
