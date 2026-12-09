import { exceedance, functionPressure } from '../severity';
import type { FileRule } from '../types';
import { functionIdentity, functionLabel, PARSED } from './shared';

export const deepNesting: FileRule = {
  id: 'complexity/deep-nesting',
  version: 1,
  name: 'Deep nesting',
  description: 'Control structures are nested deeper than the limit. Every level adds a condition the reader must remember.',
  category: 'DEEP_NESTING',
  languages: PARSED,
  detection: 'AST',
  certainty: 'DEFINITE',
  defaultSeverity: 'MEDIUM',
  maxSeverity: 'HIGH',
  effortWeight: 0.3,
  thresholds: { threshold: { default: 4, min: 1, max: 30, unit: 'levels', description: 'Reported when if, loop, switch and try blocks are nested deeper than this.' } },
  remediation: [
    'Invert conditions and return early so the main path is not indented.',
    'Extract the body of an inner loop or branch into its own function.',
    'Combine nested conditions that guard the same statement.',
  ],
  documentation: 'complexitydeep-nesting',
  scope: 'file',
  detect(file, { thresholds, limits }) {
    const limit = thresholds.threshold ?? 4;
    return file.facts.functions
      .filter((fn) => fn.nestingDepth > limit)
      .map((fn) => ({
        filePath: file.path,
        startLine: fn.line,
        endLine: fn.endLine,
        symbol: functionLabel(fn),
        scopeLine: fn.line,
        title: `Function "${functionLabel(fn)}" nests control structures ${fn.nestingDepth} levels deep`,
        description: `The deepest statement of the function is inside ${fn.nestingDepth} nested if, loop, switch or try blocks; the limit is ${limit}.`,
        evidence: { metric: 'nestingDepth', value: fn.nestingDepth, threshold: limit, cyclomaticComplexity: fn.complexity },
        // Two levels past the limit is a different order of problem than one.
        severity: fn.nestingDepth > limit + 2 ? 'HIGH' : 'MEDIUM',
        aggravating: functionPressure(fn, limits, 'nesting'),
        strength: exceedance(fn.nestingDepth, limit),
        identity: functionIdentity(fn),
      }));
  },
};
