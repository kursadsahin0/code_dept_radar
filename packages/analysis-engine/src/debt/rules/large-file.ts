import { exceedance } from '../severity';
import type { FileRule } from '../types';
import { PARSED } from './shared';

/** File-level complexity and function count beyond which a large file is also a dense one. */
const DENSE_COMPLEXITY = 150;
const DENSE_FUNCTIONS = 40;

export const largeFile: FileRule = {
  id: 'maintainability/large-file',
  version: 1,
  name: 'Large source file',
  description: 'A file has more lines of code than the limit. Large files collect unrelated responsibilities and cause merge conflicts.',
  category: 'LARGE_FILE',
  languages: PARSED,
  detection: 'AST',
  certainty: 'DEFINITE',
  defaultSeverity: 'LOW',
  maxSeverity: 'HIGH',
  effortWeight: 0.7,
  thresholds: {
    threshold: { default: 500, min: 50, max: 20000, unit: 'code lines', description: 'Reported when the file has more code lines than this (blank and comment-only lines are not counted).' },
    veryLarge: { default: 1000, min: 100, max: 50000, unit: 'code lines', description: 'Rated medium when the file has more code lines than this.' },
  },
  remediation: [
    'Group the file\'s functions by what they work on and move each group to its own module.',
    'Move types, constants and helpers that other files also need into shared modules.',
    'Keep one main concept per file and re-export from an index if callers need a single entry point.',
  ],
  documentation: 'maintainabilitylarge-file',
  scope: 'file',
  detect(file, { thresholds }) {
    const limit = thresholds.threshold ?? 500;
    const veryLarge = Math.max(limit, thresholds.veryLarge ?? 1000);
    if (file.codeLines <= limit) return [];
    // Size alone does not decide the rating: a large file that is also dense in logic is worse.
    const aggravating = (file.totalComplexity > DENSE_COMPLEXITY ? 1 : 0) + (file.functionCount > DENSE_FUNCTIONS ? 1 : 0);
    return [
      {
        filePath: file.path,
        startLine: 1,
        endLine: Math.max(1, file.totalLines),
        symbol: null,
        scopeLine: null,
        title: `File has ${file.codeLines} lines of code`,
        description: `The file contains ${file.codeLines} code lines (${file.totalLines} lines in total) and ${file.functionCount} functions; the limit is ${limit} code lines.`,
        evidence: { metric: 'codeLines', value: file.codeLines, threshold: limit, veryLargeThreshold: veryLarge, totalLines: file.totalLines, functions: file.functionCount, totalComplexity: file.totalComplexity },
        severity: file.codeLines > veryLarge ? 'MEDIUM' : 'LOW',
        aggravating,
        strength: exceedance(file.codeLines, limit),
        identity: '',
      },
    ];
  },
};
