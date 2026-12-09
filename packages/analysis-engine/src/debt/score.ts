import { totalEffort } from './effort';
import type { DebtSeverity } from './types';

/*
 * Technical Debt Score — methodology version 2. Pure functions without dependencies, shared by the
 * worker, server queries, UI and tests. Documented in docs/DEBT_SCORE_METHODOLOGY.md.
 *
 *   points  = Σ over unresolved issues: severity weight × (confidence ÷ 100)
 *   density = points ÷ (code lines ÷ 1,000)
 *   score   = round(100 ÷ (1 + density ÷ 10))          100 = no weighted debt, 50 at 10 points per 1,000 lines
 *
 * Security findings (category SECURITY) are counted and listed, but add no points: the score
 * measures maintainability debt, and a vulnerability is not a matter of degree to average in.
 *
 * No score is produced (INSUFFICIENT_DATA) when there is too little analyzed code to normalize by.
 */

export const SCORE_METHODOLOGY_VERSION = 2;
export const SEVERITY_WEIGHTS: Record<DebtSeverity, number> = { CRITICAL: 10, HIGH: 5, MEDIUM: 2, LOW: 1, INFO: 0 };
/** Weighted points per 1,000 code lines at which the score is exactly 50. */
export const HALF_SCORE_DENSITY = 10;
/** Issue statuses that still count as debt. */
export const UNRESOLVED_STATUSES = ['OPEN', 'REOPENED', 'ACKNOWLEDGED'] as const;
/** Below this many parsed code lines a score would swing on a single issue: none is produced. */
export const MIN_SCORED_CODE_LINES = 100;
/** Below this share of successfully parsed files the analysis saw too little of the code. */
export const MIN_PARSE_COVERAGE = 0.5;

export type InsufficientReason = 'NO_RULES_RUN' | 'NO_PARSED_FILES' | 'TOO_FEW_CODE_LINES' | 'LOW_PARSE_COVERAGE';

export const INSUFFICIENT_REASON_MESSAGE: Record<InsufficientReason, string> = {
  NO_RULES_RUN: 'No debt rule completed for this analysis.',
  NO_PARSED_FILES: 'No source file could be parsed.',
  TOO_FEW_CODE_LINES: 'The analyzed code is too small for a meaningful score.',
  LOW_PARSE_COVERAGE: 'Too many source files could not be parsed.',
};

/** Categories listed with the issues that add no points to the score. */
export const UNSCORED_CATEGORIES: ReadonlySet<string> = new Set(['SECURITY']);

/** Weighted points of one issue. */
export function issuePoints(severity: DebtSeverity, confidence: number): number {
  return SEVERITY_WEIGHTS[severity] * (Math.max(0, Math.min(100, confidence)) / 100);
}

/** The score curve. Null when the code size cannot normalize the points. */
export function scoreFromPoints(points: number, codeLines: number | null): number | null {
  if (codeLines === null || !Number.isFinite(codeLines) || codeLines < MIN_SCORED_CODE_LINES) return null;
  const density = points / (codeLines / 1000);
  return Math.round(100 / (1 + density / HALF_SCORE_DENSITY));
}

export type ScoredIssue = { severity: DebtSeverity; confidence: number; category: string; filePath: string; scopeLine: number | null; effortMinutes: number; status?: string | undefined };

/** What the analysis covered. All values are counted by the engine. */
export type ScoreCoverage = {
  /** Code lines of successfully parsed files. */
  codeLines: number;
  parsedFiles: number;
  /** Files of a parsed language that failed to parse. */
  failedFiles: number;
  /** Lines in files of languages that have a parser. */
  parsedLanguageLines: number;
  /** Lines in files of recognized languages without a parser: seen, but not checked for debt. */
  otherLanguageLines: number;
  rulesCompleted: number;
  rulesFailed: number;
};

export type SeverityCounts = { critical: number; high: number; medium: number; low: number; info: number };

export type DebtScoreResult = {
  methodologyVersion: number;
  status: 'OK' | 'INSUFFICIENT_DATA';
  insufficientReason: InsufficientReason | null;
  /** 0–100, higher is healthier. Null when the status is INSUFFICIENT_DATA. */
  score: number | null;
  /** 0–100: how much of the code the score rests on (see `scoreConfidence`). */
  confidence: number;
  /** Weighted points of the unresolved issues, to two decimals. */
  points: number;
  /** Points per 1,000 code lines, to two decimals; null without code lines. */
  density: number | null;
  /** Unresolved issues. */
  totalIssues: number;
  counts: SeverityCounts;
  affectedFiles: number;
  affectedFunctions: number;
  /** Estimate, in minutes, with overlapping work counted once. */
  estimatedEffortMinutes: number;
  categories: Record<string, { issues: number; points: number }>;
  codeLines: number;
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

/**
 *   confidence = round(100 × parse coverage × language coverage × rule coverage)
 *
 * parse coverage    = parsed files ÷ (parsed + failed files)
 * language coverage = lines in parsed languages ÷ lines in all recognized languages
 * rule coverage     = rules completed ÷ rules run
 */
export function scoreConfidence(coverage: ScoreCoverage): number {
  const parse = ratio(coverage.parsedFiles, coverage.parsedFiles + coverage.failedFiles);
  const language = coverage.parsedLanguageLines + coverage.otherLanguageLines > 0 ? ratio(coverage.parsedLanguageLines, coverage.parsedLanguageLines + coverage.otherLanguageLines) : 0;
  const rules = ratio(coverage.rulesCompleted, coverage.rulesCompleted + coverage.rulesFailed);
  return Math.round(100 * parse * language * rules);
}

export function insufficientReason(coverage: ScoreCoverage): InsufficientReason | null {
  if (coverage.rulesCompleted === 0) return 'NO_RULES_RUN';
  if (coverage.parsedFiles === 0) return 'NO_PARSED_FILES';
  if (coverage.codeLines < MIN_SCORED_CODE_LINES) return 'TOO_FEW_CODE_LINES';
  if (ratio(coverage.parsedFiles, coverage.parsedFiles + coverage.failedFiles) < MIN_PARSE_COVERAGE) return 'LOW_PARSE_COVERAGE';
  return null;
}

const isUnresolved = (status: string | undefined) => status === undefined || (UNRESOLVED_STATUSES as readonly string[]).includes(status);

/** Debt Aggregator and Debt Score Calculator: folds the issues of one analysis into its score record. */
export function computeDebtScore(issues: readonly ScoredIssue[], coverage: ScoreCoverage): DebtScoreResult {
  const counts: SeverityCounts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  const categories: Record<string, { issues: number; points: number }> = {};
  const files = new Set<string>();
  const functions = new Set<string>();
  const unresolved = issues.filter((issue) => isUnresolved(issue.status));
  let points = 0;

  for (const issue of unresolved) {
    const issueScore = UNSCORED_CATEGORIES.has(issue.category) ? 0 : issuePoints(issue.severity, issue.confidence);
    points += issueScore;
    counts[issue.severity.toLowerCase() as keyof SeverityCounts] += 1;
    const category = (categories[issue.category] ??= { issues: 0, points: 0 });
    category.issues += 1;
    category.points += issueScore;
    files.add(issue.filePath);
    if (issue.scopeLine !== null) functions.add(`${issue.filePath}\n${issue.scopeLine}`);
  }
  for (const category of Object.values(categories)) category.points = round2(category.points);

  const reason = insufficientReason(coverage);
  return {
    methodologyVersion: SCORE_METHODOLOGY_VERSION,
    status: reason ? 'INSUFFICIENT_DATA' : 'OK',
    insufficientReason: reason,
    score: reason ? null : scoreFromPoints(points, coverage.codeLines),
    confidence: scoreConfidence(coverage),
    points: round2(points),
    density: coverage.codeLines > 0 ? round2(points / (coverage.codeLines / 1000)) : null,
    totalIssues: unresolved.length,
    counts,
    affectedFiles: files.size,
    affectedFunctions: functions.size,
    estimatedEffortMinutes: totalEffort(unresolved),
    categories,
    codeLines: coverage.codeLines,
  };
}
