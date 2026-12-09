import { exceedance } from '../severity';
import type { FileRule } from '../types';
import { PARSED } from './shared';

export const largeClass: FileRule = {
  id: 'maintainability/large-class',
  version: 1,
  name: 'Large class',
  description: 'A class is longer or has more methods than its limits, which usually means it has more than one responsibility.',
  category: 'MAINTAINABILITY',
  languages: PARSED,
  detection: 'AST',
  certainty: 'DEFINITE',
  defaultSeverity: 'MEDIUM',
  maxSeverity: 'HIGH',
  effortWeight: 0.6,
  thresholds: {
    lines: { default: 300, min: 20, max: 20000, unit: 'lines', description: 'Reported when the class spans more lines than this.' },
    methods: { default: 20, min: 2, max: 500, unit: 'methods', description: 'Reported when the class has more methods than this.' },
  },
  remediation: [
    'Look for groups of methods that use the same fields and extract each group into its own class.',
    'Move behaviour that only reads another object\'s data next to that data.',
    'Replace inheritance-for-reuse with small collaborating objects.',
  ],
  documentation: 'maintainabilitylarge-class',
  scope: 'file',
  detect(file, { thresholds }) {
    const lines = thresholds.lines ?? 300;
    const methods = thresholds.methods ?? 20;
    return file.facts.classes
      .filter((cls) => cls.length > lines || cls.methodCount > methods)
      .map((cls) => {
        const overLines = cls.length > lines;
        const overMethods = cls.methodCount > methods;
        return {
          filePath: file.path,
          startLine: cls.line,
          endLine: cls.endLine,
          symbol: cls.name,
          scopeLine: null,
          title: `Class "${cls.name}" has ${cls.methodCount} methods in ${cls.length} lines`,
          description: `The class spans ${cls.length} lines (limit ${lines}) and has ${cls.methodCount} methods (limit ${methods}).`,
          evidence: { metric: overLines ? 'classLines' : 'methods', lines: cls.length, linesThreshold: lines, methods: cls.methodCount, methodsThreshold: methods, properties: cls.propertyCount, totalComplexity: cls.totalComplexity },
          severity: cls.length > lines * 2 || cls.methodCount > methods * 2 ? ('HIGH' as const) : ('MEDIUM' as const),
          // Over both limits at once: neither measurement alone decides.
          aggravating: overLines && overMethods ? 2 : 0,
          strength: Math.max(exceedance(cls.length, lines), exceedance(cls.methodCount, methods)),
          identity: `class:${cls.name}`,
        };
      });
  },
};
