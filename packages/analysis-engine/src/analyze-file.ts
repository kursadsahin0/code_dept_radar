import { createHash } from 'node:crypto';

import { inspectContent } from './content';
import { parserFor, type FunctionMetrics, type SourceFacts } from './parsers/index';
import type { LanguageId, SkipReason } from './vocabulary';

export type FileStatus = 'PARSED' | 'SKIPPED' | 'FAILED';

/** At most this many functions are kept per file (the most complex ones). */
export const MAX_FUNCTIONS_PER_FILE = 50;

/**
 * A function above this cyclomatic complexity is counted as high-complexity in the file totals.
 * A fixed limit, independent of rule thresholds, so the count is comparable between analyses.
 */
export const HIGH_COMPLEXITY_ABOVE = 15;

/** A file needs at least this many functions for its structure to identify it after a move. */
export const STRUCTURE_MIN_FUNCTIONS = 3;

const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex').slice(0, 32);

/**
 * Identifies the shape of a file by its functions in source order (name, length, complexity,
 * nesting, parameters). It survives changes outside function bodies — an import path rewritten
 * when the file moves — and is null for files with too few functions to tell apart.
 */
function structureHashOf(functions: readonly FunctionMetrics[], classCount: number): string | null {
  if (functions.length < STRUCTURE_MIN_FUNCTIONS) return null;
  const ordered = [...functions].sort((a, b) => a.line - b.line || a.endLine - b.endLine);
  return sha(`${classCount}\n${ordered.map((fn) => `${fn.name}:${fn.length}:${fn.complexity}:${fn.nestingDepth}:${fn.parameters}`).join('\n')}`);
}

/**
 * Result for one file. A metric is null when it was not measured — the engine never estimates:
 * skipped files have no AST metrics, files that failed to parse keep only their line counts.
 */
export type FileResult = {
  path: string;
  status: FileStatus;
  skipReason: SkipReason | null;
  language: LanguageId | null;
  parser: string | null;
  size: number;
  totalLines: number | null;
  blankLines: number | null;
  codeLines: number | null;
  commentLines: number | null;
  functionCount: number | null;
  classCount: number | null;
  importCount: number | null;
  exportCount: number | null;
  /** Sum of the cyclomatic complexity of every function in the file. */
  totalComplexity: number | null;
  maxComplexity: number | null;
  averageComplexity: number | null;
  maxFunctionLength: number | null;
  maxNestingDepth: number | null;
  maxParameterCount: number | null;
  /** Sum of the line counts of every function in the file, not only the stored ones. */
  totalFunctionLength: number | null;
  /** Functions of the file above HIGH_COMPLEXITY_ABOVE, counted over every function. */
  highComplexityFunctions: number | null;
  /** Hash of the bytes that were read; null when the file was skipped without reading it. */
  contentHash: string | null;
  /** Hash of the file's functions (structureHashOf); null when not parsed or too few functions. */
  structureHash: string | null;
  /** The most complex functions, capped at MAX_FUNCTIONS_PER_FILE. */
  functions: FunctionMetrics[] | null;
  errorMessage: string | null;
  /**
   * Syntax-tree facts for debt detection; present only for parsed files. Transient: consumed by
   * the debt detector while the file is in memory and never stored.
   */
  facts: SourceFacts | null;
};

const EMPTY_METRICS = {
  totalLines: null,
  blankLines: null,
  codeLines: null,
  commentLines: null,
  functionCount: null,
  classCount: null,
  importCount: null,
  exportCount: null,
  totalComplexity: null,
  maxComplexity: null,
  averageComplexity: null,
  maxFunctionLength: null,
  maxNestingDepth: null,
  maxParameterCount: null,
  totalFunctionLength: null,
  highComplexityFunctions: null,
  contentHash: null,
  structureHash: null,
  functions: null,
} as const;

/** Result for a file that was skipped without reading it. */
export function skippedFile(file: { path: string; size: number; language: LanguageId | null }, reason: SkipReason): FileResult {
  return { ...EMPTY_METRICS, path: file.path, size: file.size, language: file.language, status: 'SKIPPED', skipReason: reason, parser: null, errorMessage: null, facts: null };
}

const max = (values: number[]) => values.reduce((a, b) => (b > a ? b : a), 0);

/**
 * File Parser + AST Analyzer for one file whose content has been read. Never throws: unreadable
 * content is skipped with a reason and a syntax error fails only this file.
 */
export function analyzeFile(file: { path: string; language: LanguageId; content: Buffer }): FileResult {
  const base = { path: file.path, size: file.content.length, language: file.language };
  const contentHash = sha(file.content);
  const inspection = inspectContent(file.content, file.language);
  if (!inspection.ok) {
    const result = skippedFile(base, inspection.reason);
    return inspection.lines ? { ...result, ...inspection.lines, contentHash } : { ...result, contentHash };
  }

  const parser = parserFor(file.language);
  if (!parser) {
    // Recognized language without a parser: only what can be known without one is reported.
    return { ...skippedFile(base, 'UNSUPPORTED_LANGUAGE'), ...inspection.lines, contentHash };
  }

  const parsed = parser.parse({ path: file.path, text: inspection.text });
  if (!parsed.ok) {
    const where = parsed.error.line ? ` (line ${parsed.error.line})` : '';
    return {
      ...EMPTY_METRICS,
      ...base,
      ...inspection.lines,
      contentHash,
      status: 'FAILED',
      skipReason: null,
      parser: parser.id,
      facts: null,
      errorMessage: `${parsed.error.kind === 'SYNTAX_ERROR' ? 'Syntax error' : 'Parser error'}${where}: ${parsed.error.message}`.slice(0, 500),
    };
  }

  const { metrics } = parsed;
  const complexities = metrics.functions.map((fn) => fn.complexity);
  const totalComplexity = complexities.reduce((a, b) => a + b, 0);
  const hasFunctions = metrics.functions.length > 0;
  return {
    ...base,
    ...inspection.lines,
    status: 'PARSED',
    skipReason: null,
    parser: parser.id,
    codeLines: metrics.codeLines,
    commentLines: metrics.commentLines,
    functionCount: metrics.functionCount,
    classCount: metrics.classCount,
    importCount: metrics.importCount,
    exportCount: metrics.exportCount,
    // Complexity is defined per function: a file without functions has none to report.
    totalComplexity: hasFunctions ? totalComplexity : null,
    maxComplexity: hasFunctions ? max(complexities) : null,
    averageComplexity: hasFunctions ? Math.round((totalComplexity / metrics.functions.length) * 100) / 100 : null,
    maxFunctionLength: hasFunctions ? max(metrics.functions.map((fn) => fn.length)) : null,
    maxNestingDepth: hasFunctions ? max(metrics.functions.map((fn) => fn.nestingDepth)) : null,
    maxParameterCount: hasFunctions ? max(metrics.functions.map((fn) => fn.parameters)) : null,
    totalFunctionLength: hasFunctions ? metrics.functions.reduce((sum, fn) => sum + fn.length, 0) : null,
    highComplexityFunctions: hasFunctions ? metrics.functions.filter((fn) => fn.complexity > HIGH_COMPLEXITY_ABOVE).length : null,
    contentHash,
    structureHash: structureHashOf(metrics.functions, metrics.classCount),
    functions: [...metrics.functions].sort((a, b) => b.complexity - a.complexity || a.line - b.line).slice(0, MAX_FUNCTIONS_PER_FILE),
    errorMessage: null,
    facts: parsed.facts,
  };
}
