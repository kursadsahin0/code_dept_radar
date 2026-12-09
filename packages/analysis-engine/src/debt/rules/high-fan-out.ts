import { exceedance } from '../severity';
import type { FileRule } from '../types';
import { PARSED } from './shared';

/**
 * "High coupling", as far as one file shows it: how many other modules the file depends on
 * (efferent coupling). Who depends on the file (afferent coupling) needs module resolution across
 * the repository and is not measured.
 */
export const highFanOut: FileRule = {
  id: 'maintainability/high-fan-out',
  version: 1,
  name: 'High coupling (many imports)',
  description: 'A file imports more distinct modules than the limit. It changes whenever any of them does and is hard to test in isolation.',
  category: 'MAINTAINABILITY',
  languages: PARSED,
  detection: 'HEURISTIC',
  certainty: 'POTENTIAL',
  defaultSeverity: 'LOW',
  maxSeverity: 'MEDIUM',
  effortWeight: 0.8,
  thresholds: { threshold: { default: 20, min: 2, max: 500, unit: 'modules', description: 'Reported when the file imports or requires more distinct modules than this.' } },
  remediation: [
    'Check whether the file mixes several concerns that each use a few of the imports, and split along those lines.',
    'Depend on one facade module instead of many modules of the same package or folder.',
    'Pass collaborators in as arguments where that makes the file easier to test.',
  ],
  documentation: 'maintainabilityhigh-fan-out',
  scope: 'file',
  detect(file, { thresholds }) {
    const limit = thresholds.threshold ?? 20;
    const modules = file.facts.importedModules;
    if (modules <= limit) return [];
    return [
      {
        filePath: file.path,
        startLine: 1,
        endLine: Math.max(1, file.totalLines),
        symbol: null,
        scopeLine: null,
        title: `File depends on ${modules} modules`,
        description: `The file imports or requires ${modules} distinct modules; the limit is ${limit}. Only this file's own imports are counted.`,
        evidence: { metric: 'importedModules', value: modules, threshold: limit },
        severity: modules > limit * 2 ? 'MEDIUM' : 'LOW',
        aggravating: 0,
        strength: exceedance(modules, limit),
        identity: '',
      },
    ];
  },
};
