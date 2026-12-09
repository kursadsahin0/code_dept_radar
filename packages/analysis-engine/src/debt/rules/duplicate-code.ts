import type { FunctionFacts } from '../../parsers/types';
import type { RawFinding, RepositoryRule } from '../types';
import { functionLabel, PARSED } from './shared';

type Occurrence = { filePath: string; fn: FunctionFacts };

const MAX_LISTED = 10;
/** Hashes kept per analysis; beyond this, further functions are not compared. */
const MAX_TRACKED = 200_000;

/**
 * Functions whose bodies are the same code up to renaming and literal values (type-2 clones),
 * anywhere in the repository. Bodies are compared as normalized token sequences: every local name
 * is replaced by the order of its first appearance and every literal by its kind, while the names
 * of accessed members (`.push`, `.length`) are kept. Matching therefore requires the same
 * structure, the same pattern of name reuse and the same member calls — sharing words is not enough.
 *
 * One issue is reported per group of duplicates, at the first occurrence, listing the others.
 * Not detected: duplicated fragments smaller than a whole function, and near-duplicates with
 * added, removed or reordered statements.
 */
export const duplicateCode: RepositoryRule = {
  id: 'duplication/duplicate-function',
  version: 1,
  name: 'Duplicate function',
  description: 'Two or more functions have the same body apart from names and literal values. A fix or change has to be made in every copy.',
  category: 'DUPLICATION',
  languages: PARSED,
  detection: 'TOKEN',
  certainty: 'DEFINITE',
  defaultSeverity: 'MEDIUM',
  maxSeverity: 'HIGH',
  effortWeight: 0.5,
  thresholds: {
    minTokens: { default: 100, min: 30, max: 5000, unit: 'tokens', description: 'Function bodies with fewer tokens than this are not compared.' },
    minLines: { default: 6, min: 2, max: 500, unit: 'lines', description: 'Functions shorter than this are not compared.' },
  },
  remediation: [
    'Keep one implementation and call it from the other places, passing what differs as arguments.',
    'If the copies live in different modules, move the shared function to a module both can import.',
    'If the copies are meant to diverge, say so in a comment so the duplication is a recorded decision.',
  ],
  documentation: 'duplicationduplicate-function',
  scope: 'repository',
  start({ thresholds }) {
    const minTokens = thresholds.minTokens ?? 100;
    const minLines = thresholds.minLines ?? 6;
    const groups = new Map<string, Occurrence[]>();
    let tracked = 0;

    return {
      add(file) {
        for (const fn of file.facts.functions) {
          if (!fn.bodyHash || fn.bodyTokens < minTokens || fn.length < minLines || tracked >= MAX_TRACKED) continue;
          tracked += 1;
          const group = groups.get(fn.bodyHash);
          if (group) group.push({ filePath: file.path, fn });
          else groups.set(fn.bodyHash, [{ filePath: file.path, fn }]);
        }
      },
      finish() {
        const duplicated = [...groups.entries()]
          .filter(([, occurrences]) => occurrences.length > 1)
          .map(([hash, occurrences]) => ({ hash, occurrences: occurrences.sort((a, b) => (a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : a.fn.line - b.fn.line)) }));

        // A function nested inside a duplicated function is duplicated with it: report the outer one only.
        const contains = (outer: Occurrence, inner: Occurrence) => outer.filePath === inner.filePath && outer.fn !== inner.fn && outer.fn.line <= inner.fn.line && outer.fn.endLine >= inner.fn.endLine;
        const all = duplicated.flatMap((group) => group.occurrences);
        const findings: RawFinding[] = [];
        for (const group of duplicated) {
          if (group.occurrences.every((occurrence) => all.some((other) => contains(other, occurrence)))) continue;
          const first = group.occurrences[0] as Occurrence;
          const copies = group.occurrences.length;
          const duplicatedLines = group.occurrences.slice(1).reduce((sum, occurrence) => sum + occurrence.fn.length, 0);
          const files = new Set(group.occurrences.map((occurrence) => occurrence.filePath)).size;
          findings.push({
            filePath: first.filePath,
            startLine: first.fn.line,
            endLine: first.fn.endLine,
            symbol: functionLabel(first.fn),
            scopeLine: first.fn.line,
            title: `Function "${functionLabel(first.fn)}" is duplicated ${copies - 1} ${copies === 2 ? 'time' : 'times'}`,
            description: `${copies} functions in ${files} ${files === 1 ? 'file' : 'files'} have the same body apart from names and literal values (${first.fn.bodyTokens} tokens, ${first.fn.length} lines each; ${duplicatedLines} duplicated lines).`,
            evidence: {
              metric: 'duplicateFunctions',
              copies,
              files,
              tokens: first.fn.bodyTokens,
              lines: first.fn.length,
              duplicatedLines,
              occurrences: group.occurrences.slice(0, MAX_LISTED).map((occurrence) => ({ filePath: occurrence.filePath, symbol: functionLabel(occurrence.fn), startLine: occurrence.fn.line, endLine: occurrence.fn.endLine })),
            },
            severity: duplicatedLines >= 100 || copies >= 4 ? 'HIGH' : duplicatedLines < 20 ? 'LOW' : 'MEDIUM',
            aggravating: 0,
            // Longer identical token sequences are less likely to coincide: full strength from 3× the minimum.
            strength: Math.max(0, Math.min(1, (first.fn.bodyTokens / minTokens - 1) / 2)),
            identity: `clone:${group.hash}`,
          });
        }
        return findings;
      },
    };
  },
};
