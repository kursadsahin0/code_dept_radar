import { z } from 'zod';

import { isTimeZone, parseCalendarDay } from '@/lib/zoned-time';
import { ANALYTICS_RANGES, MAX_RANGE_DAYS } from '@/modules/analytics/schemas';

/*
 * What a report can be (docs/REPORT_TEMPLATES.md): its types, the formats each type has, the
 * sections of each type, and the request that creates one. The same tables drive the form, the
 * validation and the generators, so the form can never offer a combination the server refuses.
 */

export const REPORT_TYPES = ['ANALYSIS', 'EXECUTIVE_SUMMARY', 'TECHNICAL_DEBT', 'HISTORICAL_ANALYTICS', 'REMEDIATION_PROGRESS', 'COMPARISON'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const REPORT_FORMATS = ['PDF', 'CSV', 'JSON'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];
export const REPORT_STATUSES = ['PENDING', 'QUEUED', 'GENERATING', 'COMPLETED', 'FAILED', 'EXPIRED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const ACTIVE_REPORT_STATUSES: readonly ReportStatus[] = ['PENDING', 'QUEUED', 'GENERATING'];

export const CSV_DATASETS = ['SUMMARY', 'FILE_METRICS', 'ISSUES', 'TRENDS', 'PROGRESS'] as const;
export type CsvDataset = (typeof CSV_DATASETS)[number];

/** What a report is read from: one analysis, a date range of analyses, or two analyses. */
export type ReportSource = 'ANALYSIS' | 'RANGE' | 'ANALYSIS_AND_RANGE' | 'TWO_ANALYSES';

export const SEVERITY_VALUES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'] as const;
export const CATEGORY_VALUES = ['COMPLEXITY', 'DUPLICATION', 'DEAD_CODE', 'LONG_FUNCTION', 'LARGE_FILE', 'EXCESSIVE_PARAMETERS', 'DEEP_NESTING', 'NAMING', 'MAINTAINABILITY', 'DEPENDENCY_RISK', 'DEPRECATED_PACKAGE', 'CODE_SMELL', 'SECURITY'] as const;

type TypeSpec = {
  formats: readonly ReportFormat[];
  /** Tables a CSV of this type can hold; a CSV file is one table. */
  csv: readonly CsvDataset[];
  source: ReportSource;
  /** Sections of the PDF, in order. */
  sections: readonly string[];
  /** Whether severity and category narrow the content, and whether one or several values apply. */
  filters: 'MANY' | 'ONE' | 'NONE';
};

export const REPORT_SPEC: Record<ReportType, TypeSpec> = {
  ANALYSIS: { formats: ['PDF', 'CSV', 'JSON'], csv: ['SUMMARY', 'FILE_METRICS'], source: 'ANALYSIS', sections: ['overview', 'severity', 'category', 'metrics', 'hotspots', 'findings', 'recommendations'], filters: 'MANY' },
  EXECUTIVE_SUMMARY: { formats: ['PDF'], csv: [], source: 'ANALYSIS_AND_RANGE', sections: ['health', 'debt', 'risks', 'priorities', 'change', 'actions'], filters: 'NONE' },
  TECHNICAL_DEBT: { formats: ['PDF', 'CSV', 'JSON'], csv: ['ISSUES'], source: 'ANALYSIS', sections: ['overview', 'issues'], filters: 'MANY' },
  HISTORICAL_ANALYTICS: { formats: ['PDF', 'CSV', 'JSON'], csv: ['TRENDS'], source: 'RANGE', sections: ['score', 'issues', 'lifecycle', 'complexity', 'hotspots', 'remediation'], filters: 'ONE' },
  REMEDIATION_PROGRESS: { formats: ['PDF', 'CSV', 'JSON'], csv: ['PROGRESS'], source: 'ANALYSIS_AND_RANGE', sections: ['status', 'progress', 'priorities', 'assessment'], filters: 'MANY' },
  COMPARISON: { formats: ['PDF', 'JSON'], csv: [], source: 'TWO_ANALYSES', sections: ['analyses', 'score', 'changes', 'severity', 'complexity', 'assessment'], filters: 'NONE' },
};

export const usesRange = (type: ReportType) => REPORT_SPEC[type].source === 'RANGE' || REPORT_SPEC[type].source === 'ANALYSIS_AND_RANGE';
export const usesAnalysis = (type: ReportType) => REPORT_SPEC[type].source !== 'RANGE';

export const TITLE_MAX = 120;
const id = z.string().trim().min(1).max(64);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'Enter a date.' });

/**
 * A report title is shown in the interface, printed in the PDF and used for the file name.
 * Control characters are refused; everything else is plain text and is escaped where it is shown.
 */
const title = z
  .string()
  .trim()
  .min(1, { error: 'Enter a title.' })
  .max(TITLE_MAX, { error: 'Use at most 120 characters.' })
  .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), { error: 'The title contains characters that are not allowed.' });

export const createReportSchema = z
  .object({
    type: z.enum(REPORT_TYPES, { error: 'Choose a report type.' }),
    format: z.enum(REPORT_FORMATS, { error: 'Choose a format.' }),
    title,
    /** Source analysis; the latest completed analysis of the branch when omitted. */
    analysisId: id.optional(),
    /** The earlier analysis of a comparison; the one before the source analysis when omitted. */
    baseAnalysisId: id.optional(),
    branch: z.string().trim().min(1).max(255).optional(),
    range: z.enum(ANALYTICS_RANGES).optional(),
    from: day.optional(),
    to: day.optional(),
    tz: z.string().max(64).refine(isTimeZone, { error: 'Unknown time zone.' }).optional(),
    severities: z.array(z.enum(SEVERITY_VALUES)).max(SEVERITY_VALUES.length).default([]),
    categories: z.array(z.enum(CATEGORY_VALUES)).max(CATEGORY_VALUES.length).default([]),
    /** Sections to include; all sections of the type when empty. */
    sections: z.array(z.string().max(32)).max(16).default([]),
    /** Whether issue lists hold only unresolved issues or every detected one. */
    issueScope: z.enum(['UNRESOLVED', 'ALL']).default('UNRESOLVED'),
    csvDataset: z.enum(CSV_DATASETS).optional(),
    /** Column separator of a CSV. Excel expects a semicolon where the comma is the decimal mark. */
    delimiter: z.enum(['COMMA', 'SEMICOLON']).optional(),
    locale: z.enum(['en', 'tr']).default('en'),
    /** A repeated request with the same key returns the report of the first one. */
    idempotencyKey: z.string().trim().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/).optional(),
  })
  .superRefine((input, ctx) => {
    const spec = REPORT_SPEC[input.type];
    if (!spec.formats.includes(input.format)) ctx.addIssue({ code: 'custom', path: ['format'], message: 'This report type is not available in that format.' });
    for (const section of input.sections) if (!spec.sections.includes(section)) ctx.addIssue({ code: 'custom', path: ['sections'], message: 'Unknown section.' });
    if (input.format === 'CSV' && spec.csv.length > 0 && input.csvDataset && !spec.csv.includes(input.csvDataset)) ctx.addIssue({ code: 'custom', path: ['csvDataset'], message: 'This report type has no such table.' });
    if (spec.filters === 'NONE' && (input.severities.length > 0 || input.categories.length > 0)) ctx.addIssue({ code: 'custom', path: ['severities'], message: 'This report type is not narrowed by severity or category.' });
    if (spec.filters === 'ONE' && (input.severities.length > 1 || input.categories.length > 1)) ctx.addIssue({ code: 'custom', path: ['severities'], message: 'Choose one severity and one category at most.' });
    if (input.baseAnalysisId && input.type !== 'COMPARISON') ctx.addIssue({ code: 'custom', path: ['baseAnalysisId'], message: 'Only a comparison has a second analysis.' });
    if (input.baseAnalysisId && input.baseAnalysisId === input.analysisId) ctx.addIssue({ code: 'custom', path: ['baseAnalysisId'], message: 'Choose a different analysis to compare with.' });
    if (usesRange(input.type) && input.range === 'custom') {
      const valid = (value: string | undefined): value is string => Boolean(value && parseCalendarDay(value));
      if (!valid(input.from) || !valid(input.to)) ctx.addIssue({ code: 'custom', path: ['from'], message: 'A custom range needs a start and an end date.' });
      else if (input.from > input.to) ctx.addIssue({ code: 'custom', path: ['to'], message: 'The end date is before the start date.' });
      else if ((Date.parse(input.to) - Date.parse(input.from)) / 86_400_000 > MAX_RANGE_DAYS) ctx.addIssue({ code: 'custom', path: ['to'], message: 'The range is too long.' });
    }
  });

export type CreateReportInput = z.input<typeof createReportSchema>;
export type CreateReportData = z.output<typeof createReportSchema>;

/** The stored request of a report: the validated input with every default resolved. */
export type ReportParameters = {
  analysisId: string | null;
  baseAnalysisId: string | null;
  branch: string | null;
  range: (typeof ANALYTICS_RANGES)[number] | null;
  from: string | null;
  to: string | null;
  timeZone: string;
  severities: (typeof SEVERITY_VALUES)[number][];
  categories: (typeof CATEGORY_VALUES)[number][];
  sections: string[];
  issueScope: 'UNRESOLVED' | 'ALL';
  csvDataset: CsvDataset | null;
  delimiter: 'COMMA' | 'SEMICOLON';
  locale: 'en' | 'tr';
};

export const REPORTS_PAGE_SIZE = 20;

export const listReportsSchema = z.object({
  type: z.enum(REPORT_TYPES).optional().catch(undefined),
  format: z.enum(REPORT_FORMATS).optional().catch(undefined),
  status: z.enum(REPORT_STATUSES).optional().catch(undefined),
  /** Created on or after / on or before this day (UTC). */
  from: day.optional().catch(undefined),
  to: day.optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
});
export type ListReportsInput = z.input<typeof listReportsSchema>;

/** English source strings of the report vocabulary; translated where shown. */
export const REPORT_TYPE_LABEL: Record<ReportType, string> = {
  ANALYSIS: 'Analysis report',
  EXECUTIVE_SUMMARY: 'Executive summary',
  TECHNICAL_DEBT: 'Technical debt report',
  HISTORICAL_ANALYTICS: 'Historical analytics report',
  REMEDIATION_PROGRESS: 'Remediation progress report',
  COMPARISON: 'Comparison report',
};

export const REPORT_TYPE_DESCRIPTION: Record<ReportType, string> = {
  ANALYSIS: 'One analysis in detail: score, issues by severity and category, code metrics, the files with the most issues and the main findings.',
  EXECUTIVE_SUMMARY: 'A short overview for readers who do not work in the code: the state of the code, the main risks and what to do first.',
  TECHNICAL_DEBT: 'Every issue of one analysis with its rule, location, explanation, suggested fix and estimated effort.',
  HISTORICAL_ANALYTICS: 'How the project changed over a date range: score, issues, complexity, hotspots and estimated effort.',
  REMEDIATION_PROGRESS: 'How much of the detected debt is open, acknowledged, resolved or ignored, and which open issues come first.',
  COMPARISON: 'What changed between two analyses: score, new, resolved and continuing issues, severity and complexity.',
};

export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = {
  PENDING: 'Waiting to retry',
  QUEUED: 'Queued',
  GENERATING: 'Generating',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  EXPIRED: 'Expired',
};

export const REPORT_SECTION_LABEL: Record<string, string> = {
  overview: 'Overview',
  severity: 'Issues by severity',
  category: 'Issues by category',
  metrics: 'Code metrics',
  hotspots: 'Files with the most issues',
  findings: 'Main findings',
  recommendations: 'Recommendations',
  health: 'Code health',
  debt: 'Technical debt today',
  risks: 'Critical risk areas',
  priorities: 'What to fix first',
  change: 'Change over time',
  actions: 'Recommended actions',
  issues: 'Issues',
  score: 'Technical Debt Score',
  lifecycle: 'New and resolved issues',
  complexity: 'Complexity',
  remediation: 'Remediation progress',
  status: 'Issue status',
  progress: 'Progress over time',
  assessment: 'Assessment',
  analyses: 'Compared analyses',
  changes: 'Issue changes',
};

export const CSV_DATASET_LABEL: Record<CsvDataset, string> = {
  SUMMARY: 'Analysis summary',
  FILE_METRICS: 'File metrics',
  ISSUES: 'Issues',
  TRENDS: 'Historical trends',
  PROGRESS: 'Remediation progress',
};

export const REPORT_STAGES = ['COLLECTING', 'RENDERING', 'STORING'] as const;
export type ReportStage = (typeof REPORT_STAGES)[number];
export const REPORT_STAGE_LABEL: Record<ReportStage, string> = { COLLECTING: 'Reading the analysis data', RENDERING: 'Building the file', STORING: 'Saving the file' };

export const REPORT_ERROR_MESSAGE = {
  SOURCE_MISSING: 'The analysis this report was requested for no longer exists.',
  SOURCE_NOT_READY: 'The source analysis has no results to report.',
  NO_DATA: 'There is no completed analysis to report on.',
  NOT_COMPARABLE: 'These two analyses cannot be compared.',
  STORAGE_UNAVAILABLE: 'The report file could not be saved. Report storage is not reachable.',
  STORAGE_NOT_CONFIGURED: 'Report storage is not configured on this server.',
  TIMED_OUT: 'Generating the report took too long.',
  RUNNER_LOST: 'The process generating the report stopped unexpectedly.',
  TOO_LARGE: 'The report is too large to generate. Narrow it with a filter or a shorter range.',
  INTERNAL: 'The report could not be generated.',
} as const;
export type ReportErrorCode = keyof typeof REPORT_ERROR_MESSAGE;
