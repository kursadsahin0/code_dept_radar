import { exceedance, functionPressure } from '../severity';
import type { FileRule } from '../types';
import { functionIdentity, functionLabel, PARSED } from './shared';

export const excessiveParameters: FileRule = {
  id: 'complexity/excessive-parameters',
  version: 1,
  name: 'Excessive parameters',
  description: 'A function takes more parameters than the limit. Long parameter lists are easy to call wrongly and usually hide a missing object.',
  category: 'EXCESSIVE_PARAMETERS',
  languages: PARSED,
  detection: 'AST',
  certainty: 'DEFINITE',
  defaultSeverity: 'LOW',
  maxSeverity: 'MEDIUM',
  effortWeight: 0.6,
  thresholds: { threshold: { default: 5, min: 1, max: 50, unit: 'parameters', description: 'Reported when a function declares more parameters than this.' } },
  remediation: [
    'Group parameters that travel together into one options object or type.',
    'Split the function if some parameters are only used by part of it.',
    'Replace boolean flag parameters with separate, clearly named functions.',
  ],
  documentation: 'complexityexcessive-parameters',
  scope: 'file',
  detect(file, { thresholds, limits }) {
    const limit = thresholds.threshold ?? 5;
    return file.facts.functions
      .filter((fn) => fn.parameters > limit)
      .map((fn) => ({
        filePath: file.path,
        startLine: fn.line,
        endLine: fn.endLine,
        symbol: functionLabel(fn),
        scopeLine: fn.line,
        title: `Function "${functionLabel(fn)}" takes ${fn.parameters} parameters`,
        description: `The function declares ${fn.parameters} parameters; the limit is ${limit}. A destructured object counts as one parameter.`,
        evidence: { metric: 'parameters', value: fn.parameters, threshold: limit },
        severity: fn.parameters > limit + 3 ? 'MEDIUM' : 'LOW',
        aggravating: functionPressure(fn, limits, 'parameters'),
        strength: exceedance(fn.parameters, limit),
        identity: functionIdentity(fn),
      }));
  },
};
