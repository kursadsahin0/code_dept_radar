import { exceedance } from '../severity';
import type { FileRule } from '../types';
import { PARSED } from './shared';

/**
 * A class that is large in three ways at once: many methods, much logic and many lines.
 * This is a size-and-complexity heuristic. The classic definition also needs coupling and cohesion
 * measures (access to foreign data, tight class cohesion) that need type information this engine
 * does not have, so the finding is reported as potential.
 */
export const godClass: FileRule = {
  id: 'smell/god-class',
  version: 1,
  name: 'God class',
  description: 'A class has many methods, a high total complexity and many lines at the same time, so it likely centralizes work that belongs to several classes.',
  category: 'CODE_SMELL',
  languages: PARSED,
  detection: 'HEURISTIC',
  certainty: 'POTENTIAL',
  defaultSeverity: 'HIGH',
  maxSeverity: 'HIGH',
  effortWeight: 0.8,
  thresholds: {
    methods: { default: 15, min: 2, max: 500, unit: 'methods', description: 'The class must have more methods than this.' },
    complexity: { default: 50, min: 5, max: 5000, unit: 'paths', description: 'The summed cyclomatic complexity of its methods must be above this.' },
    lines: { default: 300, min: 20, max: 20000, unit: 'lines', description: 'The class must span more lines than this.' },
  },
  remediation: [
    'List the responsibilities the class has and give each one its own class.',
    'Start with the methods that share the fewest fields with the rest: they are the easiest to move.',
    'Keep the original class as a thin coordinator while callers migrate.',
  ],
  documentation: 'smellgod-class',
  scope: 'file',
  detect(file, { thresholds }) {
    const methods = thresholds.methods ?? 15;
    const complexity = thresholds.complexity ?? 50;
    const lines = thresholds.lines ?? 300;
    return file.facts.classes
      .filter((cls) => cls.methodCount > methods && cls.totalComplexity > complexity && cls.length > lines)
      .map((cls) => ({
        filePath: file.path,
        startLine: cls.line,
        endLine: cls.endLine,
        symbol: cls.name,
        scopeLine: null,
        title: `Class "${cls.name}" concentrates ${cls.methodCount} methods with a total complexity of ${cls.totalComplexity}`,
        description: `The class has ${cls.methodCount} methods (limit ${methods}), a summed cyclomatic complexity of ${cls.totalComplexity} (limit ${complexity}) and ${cls.length} lines (limit ${lines}). All three limits are exceeded.`,
        evidence: { metric: 'godClass', methods: cls.methodCount, methodsThreshold: methods, totalComplexity: cls.totalComplexity, complexityThreshold: complexity, lines: cls.length, linesThreshold: lines, properties: cls.propertyCount },
        severity: 'HIGH' as const,
        aggravating: 0,
        // The weakest of the three signals limits how sure the finding is.
        strength: Math.min(exceedance(cls.methodCount, methods), exceedance(cls.totalComplexity, complexity), exceedance(cls.length, lines)),
        identity: `class:${cls.name}`,
      }));
  },
};
