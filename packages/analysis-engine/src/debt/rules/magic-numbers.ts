import { exceedance } from '../severity';
import type { MagicNumberFacts } from '../../parsers/types';
import type { FileRule } from '../types';
import { PARSED, scopeIdentity } from './shared';

const MAX_LISTED = 10;

/**
 * Numeric literals used directly in the logic of a function. One issue per function, so a function
 * full of numbers is one finding rather than dozens. Not counted: 0, 1, 2 and their negatives,
 * initializers (`const limit = 50`, default parameters), object property values, array elements,
 * array indexes, enum members, type positions and JSX attribute values — in all of those the
 * number already has a name or is plain data.
 */
export const magicNumbers: FileRule = {
  id: 'smell/magic-numbers',
  version: 1,
  name: 'Magic numbers',
  description: 'A function uses several unnamed numeric literals in its logic. The reader cannot tell what they mean or whether two equal numbers are related.',
  category: 'CODE_SMELL',
  languages: PARSED,
  detection: 'HEURISTIC',
  certainty: 'POTENTIAL',
  defaultSeverity: 'INFO',
  maxSeverity: 'LOW',
  effortWeight: 0.5,
  thresholds: { threshold: { default: 2, min: 0, max: 100, unit: 'numbers', description: 'Reported when a function contains more unnamed numeric literals than this.' } },
  remediation: [
    'Give each number a named constant that says what it stands for.',
    'Put related numbers (limits, sizes, timeouts) in one configuration object.',
    'Derive numbers from each other where one follows from another, instead of repeating them.',
  ],
  documentation: 'smellmagic-numbers',
  scope: 'file',
  detect(file, { thresholds }) {
    const limit = thresholds.threshold ?? 2;
    const byFunction = new Map<number, MagicNumberFacts[]>();
    for (const number of file.facts.magicNumbers) {
      const list = byFunction.get(number.functionLine);
      if (list) list.push(number);
      else byFunction.set(number.functionLine, [number]);
    }
    return [...byFunction.values()]
      .filter((numbers) => numbers.length > limit)
      .map((numbers) => {
        const first = numbers[0] as MagicNumberFacts;
        const last = numbers[numbers.length - 1] as MagicNumberFacts;
        return {
          filePath: file.path,
          startLine: first.line,
          endLine: last.line,
          symbol: first.functionName,
          scopeLine: first.functionLine,
          title: `Function "${first.functionName}" uses ${numbers.length} unnamed numbers`,
          description: `${numbers.length} numeric literals are used directly in the logic of this function; the limit is ${limit}. Numbers that are already named by a constant, a property or a default value are not counted.`,
          evidence: { metric: 'magicNumbers', value: numbers.length, threshold: limit, occurrences: numbers.slice(0, MAX_LISTED).map((number) => ({ line: number.line, text: number.text })) },
          severity: numbers.length > Math.max(limit, 1) * 3 ? ('LOW' as const) : ('INFO' as const),
          aggravating: 0,
          strength: exceedance(numbers.length, Math.max(limit, 1)),
          identity: scopeIdentity(first.functionName),
        };
      });
  },
};
