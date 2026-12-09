import type { FileRule } from '../types';
import { PARSED, scopeIdentity } from './shared';

/** Statements after this many dead lines are more than a leftover line. */
const LARGE_DEAD_BLOCK = 10;

/**
 * Statements that follow a return, throw, break or continue in the same block. Function
 * declarations, type declarations and `var` declarations without a value are not counted, because
 * they take effect regardless of position. Code that is unreachable for other reasons (a condition
 * that is always false, a function nobody calls) is not detected.
 */
export const unreachableCode: FileRule = {
  id: 'dead-code/unreachable',
  version: 1,
  name: 'Unreachable code',
  description: 'Statements follow an unconditional exit in the same block and can never run.',
  category: 'DEAD_CODE',
  languages: PARSED,
  detection: 'AST',
  certainty: 'DEFINITE',
  defaultSeverity: 'LOW',
  maxSeverity: 'MEDIUM',
  effortWeight: 0.2,
  thresholds: {},
  remediation: ['Delete the statements, or move them before the exit if they were meant to run.', 'If the early exit is a temporary debugging aid, remove it instead.'],
  documentation: 'dead-codeunreachable',
  scope: 'file',
  detect(file) {
    return file.facts.unreachable.map((dead) => {
      const lines = dead.endLine - dead.line + 1;
      return {
        filePath: file.path,
        startLine: dead.line,
        endLine: dead.endLine,
        symbol: dead.functionName,
        scopeLine: dead.functionLine,
        title: `Code after ${dead.after} can never run`,
        description: `${lines} ${lines === 1 ? 'line follows' : 'lines follow'} a ${dead.after} statement in the same block and cannot be reached.`,
        evidence: { metric: 'unreachableLines', value: lines, after: dead.after },
        severity: lines > LARGE_DEAD_BLOCK ? ('MEDIUM' as const) : ('LOW' as const),
        aggravating: 0,
        strength: 1,
        identity: `${scopeIdentity(dead.functionName)}:${dead.after}`,
      };
    });
  },
};
