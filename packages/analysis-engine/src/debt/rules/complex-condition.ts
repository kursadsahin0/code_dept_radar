import { exceedance } from '../severity';
import type { FileRule } from '../types';
import { PARSED, scopeIdentity } from './shared';

const CONSTRUCT = { if: 'if statement', while: 'while loop', do: 'do…while loop', for: 'for loop', ternary: 'conditional expression' } as const;

/** Also covers "Excessive conditional complexity". */
export const complexCondition: FileRule = {
  id: 'complexity/complex-condition',
  version: 1,
  name: 'Complex conditional logic',
  description: 'One condition combines more logical operators than the limit, so its outcome is hard to predict and to cover with tests.',
  category: 'COMPLEXITY',
  languages: PARSED,
  detection: 'AST',
  certainty: 'DEFINITE',
  defaultSeverity: 'LOW',
  maxSeverity: 'MEDIUM',
  effortWeight: 0.5,
  thresholds: { threshold: { default: 3, min: 1, max: 30, unit: 'operators', description: 'Reported when a single condition contains more &&, || and ?? operators than this.' } },
  remediation: [
    'Give each part of the condition a name: assign it to a well-named constant or extract a predicate function.',
    'Handle special cases first with early returns so the remaining condition is short.',
    'Check whether some operands always occur together and belong in one helper.',
  ],
  documentation: 'complexitycomplex-condition',
  scope: 'file',
  detect(file, { thresholds }) {
    const limit = thresholds.threshold ?? 3;
    return file.facts.conditions
      .filter((condition) => condition.operators > limit)
      .map((condition) => ({
        filePath: file.path,
        startLine: condition.line,
        endLine: condition.endLine,
        symbol: condition.functionName,
        scopeLine: condition.functionLine,
        title: `Condition combines ${condition.operators} logical operators`,
        description: `The test of this ${CONSTRUCT[condition.construct]} contains ${condition.operators} &&, || or ?? operators; the limit is ${limit}.`,
        evidence: { metric: 'logicalOperators', value: condition.operators, threshold: limit, construct: condition.construct },
        severity: condition.operators > limit * 2 ? 'MEDIUM' : 'LOW',
        aggravating: 0,
        strength: exceedance(condition.operators, limit),
        identity: `${scopeIdentity(condition.functionName)}:${condition.construct}`,
      }));
  },
};
