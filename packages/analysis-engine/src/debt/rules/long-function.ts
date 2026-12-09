import { exceedance, functionPressure } from '../severity';
import type { FileRule } from '../types';
import { functionIdentity, functionLabel, PARSED } from './shared';

/** Also covers "Excessive function length" and "Long method": one measurement, one rule. */
export const longFunction: FileRule = {
  id: 'maintainability/long-function',
  version: 1,
  name: 'Long function',
  description: 'A function spans more lines than its limit. Long functions usually do several things and are hard to name, test and review.',
  category: 'LONG_FUNCTION',
  languages: PARSED,
  detection: 'AST',
  certainty: 'DEFINITE',
  defaultSeverity: 'MEDIUM',
  maxSeverity: 'HIGH',
  effortWeight: 0.4,
  thresholds: {
    threshold: { default: 50, min: 5, max: 2000, unit: 'lines', description: 'Reported when the function is longer than this.' },
    veryLong: { default: 100, min: 10, max: 5000, unit: 'lines', description: 'Rated high when the function is longer than this.' },
  },
  remediation: [
    'Extract each step of the function into a function named after what it does.',
    'Separate setup, the core work and result formatting.',
    'Move inline callbacks and nested functions out to the module or class level.',
  ],
  documentation: 'maintainabilitylong-function',
  scope: 'file',
  detect(file, { thresholds, limits }) {
    const limit = thresholds.threshold ?? 50;
    const veryLong = Math.max(limit, thresholds.veryLong ?? 100);
    return file.facts.functions
      .filter((fn) => fn.length > limit)
      .map((fn) => ({
        filePath: file.path,
        startLine: fn.line,
        endLine: fn.endLine,
        symbol: functionLabel(fn),
        scopeLine: fn.line,
        title: `Function "${functionLabel(fn)}" is ${fn.length} lines long`,
        description: `The function spans ${fn.length} lines from its first to its last token (blank and comment lines included); the limit is ${limit}.`,
        evidence: { metric: 'functionLines', value: fn.length, threshold: limit, veryLongThreshold: veryLong, cyclomaticComplexity: fn.complexity },
        severity: fn.length > veryLong ? 'HIGH' : 'MEDIUM',
        aggravating: functionPressure(fn, limits, 'length'),
        strength: exceedance(fn.length, limit),
        identity: functionIdentity(fn),
      }));
  },
};
