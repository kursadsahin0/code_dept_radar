import type { FileResult } from './analyze-file';
import { LANGUAGES, type LanguageId, type SkipReason } from './vocabulary';

export type LanguageStat = {
  language: LanguageId;
  /** Files of this language whose content was read. */
  files: number;
  totalLines: number;
  /** Null for languages without a parser: code lines are not measured for them. */
  codeLines: number | null;
  /** Share of all counted lines, in percent with one decimal. */
  percentage: number;
  /** True when the language has a parser, so its files carry AST metrics. */
  parsed: boolean;
};

export type RepositoryMetrics = {
  totalFiles: number;
  analyzedFiles: number;
  skippedFiles: number;
  failedFiles: number;
  /** Line totals over every file whose content was read and decoded. */
  totalLines: number;
  blankLines: number;
  /** Code and comment lines over successfully parsed files only. */
  codeLines: number;
  commentLines: number;
  functionCount: number;
  classCount: number;
  importCount: number;
  exportCount: number;
  /** Mean cyclomatic complexity per function; null when no function was found. */
  averageComplexity: number | null;
  maxComplexity: number | null;
  maxFunctionLength: number | null;
  maxNestingDepth: number | null;
  maxParameterCount: number | null;
  languages: LanguageStat[];
  skipReasons: Partial<Record<SkipReason, number>>;
};

const higher = (current: number | null, value: number | null) => (value === null ? current : current === null || value > current ? value : current);

/**
 * Metrics Collector: folds file results into repository metrics one file at a time, so results
 * can be written to the database in batches and dropped from memory.
 */
export class MetricsCollector {
  private totalFiles = 0;
  private analyzedFiles = 0;
  private skippedFiles = 0;
  private failedFiles = 0;
  private totalLines = 0;
  private blankLines = 0;
  private codeLines = 0;
  private commentLines = 0;
  private functionCount = 0;
  private classCount = 0;
  private importCount = 0;
  private exportCount = 0;
  private totalComplexity = 0;
  private maxComplexity: number | null = null;
  private maxFunctionLength: number | null = null;
  private maxNestingDepth: number | null = null;
  private maxParameterCount: number | null = null;
  private readonly languages = new Map<LanguageId, { files: number; totalLines: number; codeLines: number }>();
  private readonly skipReasons = new Map<SkipReason, number>();

  add(file: FileResult): void {
    this.totalFiles += 1;
    if (file.status === 'PARSED') this.analyzedFiles += 1;
    else if (file.status === 'FAILED') this.failedFiles += 1;
    else {
      this.skippedFiles += 1;
      if (file.skipReason) this.skipReasons.set(file.skipReason, (this.skipReasons.get(file.skipReason) ?? 0) + 1);
    }

    // A language is counted only for files that were actually read and decoded.
    if (file.language && file.totalLines !== null && (file.status !== 'SKIPPED' || file.skipReason === 'UNSUPPORTED_LANGUAGE')) {
      const stat = this.languages.get(file.language) ?? { files: 0, totalLines: 0, codeLines: 0 };
      stat.files += 1;
      stat.totalLines += file.totalLines;
      stat.codeLines += file.codeLines ?? 0;
      this.languages.set(file.language, stat);
      this.totalLines += file.totalLines;
      this.blankLines += file.blankLines ?? 0;
    }

    if (file.status !== 'PARSED') return;
    this.codeLines += file.codeLines ?? 0;
    this.commentLines += file.commentLines ?? 0;
    this.functionCount += file.functionCount ?? 0;
    this.classCount += file.classCount ?? 0;
    this.importCount += file.importCount ?? 0;
    this.exportCount += file.exportCount ?? 0;
    this.totalComplexity += file.totalComplexity ?? 0;
    this.maxComplexity = higher(this.maxComplexity, file.maxComplexity);
    this.maxFunctionLength = higher(this.maxFunctionLength, file.maxFunctionLength);
    this.maxNestingDepth = higher(this.maxNestingDepth, file.maxNestingDepth);
    this.maxParameterCount = higher(this.maxParameterCount, file.maxParameterCount);
  }

  counts(): { totalFiles: number; analyzedFiles: number; skippedFiles: number; failedFiles: number } {
    return { totalFiles: this.totalFiles, analyzedFiles: this.analyzedFiles, skippedFiles: this.skippedFiles, failedFiles: this.failedFiles };
  }

  summary(): RepositoryMetrics {
    const languages = [...this.languages.entries()]
      .map(([language, stat]): LanguageStat => {
        const parsed = LANGUAGES[language].parser !== null;
        return {
          language,
          files: stat.files,
          totalLines: stat.totalLines,
          codeLines: parsed ? stat.codeLines : null,
          percentage: this.totalLines > 0 ? Math.round((stat.totalLines / this.totalLines) * 1000) / 10 : 0,
          parsed,
        };
      })
      .sort((a, b) => b.totalLines - a.totalLines || a.language.localeCompare(b.language));
    return {
      ...this.counts(),
      totalLines: this.totalLines,
      blankLines: this.blankLines,
      codeLines: this.codeLines,
      commentLines: this.commentLines,
      functionCount: this.functionCount,
      classCount: this.classCount,
      importCount: this.importCount,
      exportCount: this.exportCount,
      averageComplexity: this.functionCount > 0 ? Math.round((this.totalComplexity / this.functionCount) * 100) / 100 : null,
      maxComplexity: this.maxComplexity,
      maxFunctionLength: this.maxFunctionLength,
      maxNestingDepth: this.maxNestingDepth,
      maxParameterCount: this.maxParameterCount,
      languages,
      skipReasons: Object.fromEntries(this.skipReasons),
    };
  }
}
