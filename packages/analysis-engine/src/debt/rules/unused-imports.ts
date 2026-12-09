import type { FileRule } from '../types';
import { WHOLE_FILE } from './shared';

/**
 * Imported names that are never referenced in the file. Decided by name without type information:
 * a name is "used" if any identifier or comment in the file mentions it. This can miss an unused
 * import that shares its name with something else, but it does not report one that is referenced.
 * Not reported for Vue files (the template is not analyzed) or declaration files.
 */
export const unusedImports: FileRule = {
  id: 'dead-code/unused-import',
  version: 1,
  name: 'Unused import',
  description: 'A name is imported but never used in the file. Unused imports mislead readers about dependencies and can keep dead modules alive.',
  category: 'DEAD_CODE',
  languages: WHOLE_FILE,
  detection: 'AST_NAME',
  certainty: 'DEFINITE',
  defaultSeverity: 'INFO',
  maxSeverity: 'LOW',
  effortWeight: 0,
  thresholds: {},
  remediation: ['Remove the import.', 'If the module is imported for its side effects, write it as a bare import (import "module") so that is clear.'],
  documentation: 'dead-codeunused-import',
  scope: 'file',
  detect(file) {
    return (file.facts.unusedImports ?? []).map((unused) => ({
      filePath: file.path,
      startLine: unused.line,
      endLine: unused.line,
      symbol: unused.name,
      scopeLine: null,
      title: `Import "${unused.name}" is never used`,
      description: `"${unused.name}" is imported from "${unused.module}" but no identifier or comment in the file refers to it.`,
      evidence: { metric: 'unusedImport', name: unused.name, module: unused.module },
      severity: 'INFO' as const,
      aggravating: 0,
      strength: 1,
      identity: `${unused.name}<${unused.module}`,
    }));
  },
};
