import { exceedance, functionPressure } from '../severity';
import type { FileRule } from '../types';
import { functionIdentity, functionLabel, PARSED } from './shared';

export const highComplexity: FileRule = {
  id: 'complexity/high-cyclomatic',
  version: 1,
  name: 'High cyclomatic complexity',
  description: 'A function has more independent paths than its limit. Each path needs its own test, and readers have to hold all of them in mind.',
  category: 'COMPLEXITY',
  languages: PARSED,
  detection: 'AST',
  certainty: 'DEFINITE',
  defaultSeverity: 'HIGH',
  maxSeverity: 'CRITICAL',
  effortWeight: 0.3,
  thresholds: {
    threshold: { default: 15, min: 2, max: 200, unit: 'paths', description: 'Reported when the cyclomatic complexity is above this.' },
    critical: { default: 25, min: 3, max: 400, unit: 'paths', description: 'Rated critical when the cyclomatic complexity is above this.' },
  },
  remediation: [
    'Split the function into smaller functions with one responsibility each.',
    'Move complicated conditions into named helper functions.',
    'Return early (guard clauses) instead of nesting conditions.',
    'Replace long if/else or switch chains with a lookup table where the branches only differ in data.',
  ],
  documentation: 'complexityhigh-cyclomatic',
  scope: 'file',
  detect(file, { thresholds, limits }) {
    const limit = thresholds.threshold ?? 15;
    const critical = Math.max(limit, thresholds.critical ?? 25);
    return file.facts.functions
      .filter((fn) => fn.complexity > limit)
      .map((fn) => ({
        filePath: file.path,
        startLine: fn.line,
        endLine: fn.endLine,
        symbol: functionLabel(fn),
        scopeLine: fn.line,
        title: `Function "${functionLabel(fn)}" has a cyclomatic complexity of ${fn.complexity}`,
        description: `The function has ${fn.complexity} independent paths; the limit is ${limit}. Complexity counts 1 for the function plus 1 for each if, loop, case, catch, conditional expression and &&, || or ?? operator.`,
        evidence: { metric: 'cyclomaticComplexity', value: fn.complexity, threshold: limit, criticalThreshold: critical, functionLines: fn.length, nestingDepth: fn.nestingDepth, parameters: fn.parameters },
        severity: fn.complexity > critical ? 'CRITICAL' : 'HIGH',
        aggravating: functionPressure(fn, limits, 'complexity'),
        strength: exceedance(fn.complexity, limit),
        identity: functionIdentity(fn),
      }));
  },
};
