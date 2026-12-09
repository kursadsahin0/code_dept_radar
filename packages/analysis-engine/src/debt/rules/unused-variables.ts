import type { FileRule } from '../types';
import { scopeIdentity, WHOLE_FILE } from './shared';

/**
 * Local variables of a function that are declared and never mentioned again. Decided by name, like
 * unused imports. Not judged: module-level variables, parameters, loop variables of for…in/of,
 * names starting with `_`, and destructuring patterns that use a rest element.
 */
export const unusedVariables: FileRule = {
  id: 'dead-code/unused-variable',
  version: 1,
  name: 'Unused variable',
  description: 'A local variable is declared but never read or written afterwards. It is leftover code, or the sign of a forgotten step.',
  category: 'DEAD_CODE',
  languages: WHOLE_FILE,
  detection: 'AST_NAME',
  certainty: 'DEFINITE',
  defaultSeverity: 'LOW',
  maxSeverity: 'LOW',
  effortWeight: 0.2,
  thresholds: {},
  remediation: [
    'Remove the declaration, keeping its initializer only if it has a needed side effect.',
    'If the value was meant to be used, check whether a step of the function is missing.',
    'Prefix the name with an underscore if it must exist but is intentionally unused.',
  ],
  documentation: 'dead-codeunused-variable',
  scope: 'file',
  detect(file) {
    return (file.facts.unusedVariables ?? []).map((unused) => ({
      filePath: file.path,
      startLine: unused.line,
      endLine: unused.line,
      symbol: unused.name,
      scopeLine: unused.functionLine,
      title: `Variable "${unused.name}" is never used`,
      description: `"${unused.name}" is declared in "${unused.functionName}" and no other identifier in the file has that name.`,
      evidence: { metric: 'unusedVariable', name: unused.name, function: unused.functionName },
      severity: 'LOW' as const,
      aggravating: 0,
      strength: 1,
      identity: `${scopeIdentity(unused.functionName)}:${unused.name}`,
    }));
  },
};
