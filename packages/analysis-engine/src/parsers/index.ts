import type { LanguageId } from '../vocabulary';
import { analyzeEcmaSource, dialectOfPath, TYPESCRIPT_VERSION, type EcmaDialect } from './ecma';
import type { AstMetrics, LanguageParser, ParseResult, SourceFacts } from './types';

const PARSER_ID = `typescript@${TYPESCRIPT_VERSION}`;

/** TypeScript and TSX. */
export const typeScriptParser: LanguageParser = {
  id: PARSER_ID,
  languages: ['typescript'],
  parse: ({ path, text }) => analyzeEcmaSource(path, text, dialectOfPath(path)),
};

/** JavaScript and JSX (ES modules and CommonJS), parsed by the same compiler front end. */
export const javaScriptParser: LanguageParser = {
  id: PARSER_ID,
  languages: ['javascript'],
  parse: ({ path, text }) => analyzeEcmaSource(path, text, dialectOfPath(path)),
};

export type VueScriptBlock = { content: string; dialect: EcmaDialect; /** 0-based line of the block's first character. */ startLine: number };

const VUE_LANG: Record<string, EcmaDialect> = { js: 'js', javascript: 'js', jsx: 'jsx', ts: 'ts', typescript: 'ts', tsx: 'tsx' };

function countNewlines(text: string, from: number, to: number): number {
  let count = 0;
  for (let i = text.indexOf('\n', from); i !== -1 && i < to; i = text.indexOf('\n', i + 1)) count += 1;
  return count;
}

/**
 * Finds the `<script>` blocks of a Vue single-file component with a linear scan (no regular
 * expressions over untrusted input). Blocks in a language without a parser are reported in
 * `unsupported` and not parsed.
 */
export function extractVueScripts(text: string): { blocks: VueScriptBlock[]; unsupported: string[] } {
  const lower = text.toLowerCase();
  const blocks: VueScriptBlock[] = [];
  const unsupported: string[] = [];
  let position = 0;
  let line = 0;
  let counted = 0;
  for (;;) {
    const open = lower.indexOf('<script', position);
    if (open === -1) break;
    const after = lower.charCodeAt(open + 7);
    // `<scripts>` or `<script-foo>` is not a script block.
    if (!(after === 62 || after === 32 || after === 9 || after === 10 || after === 13 || after === 47)) {
      position = open + 7;
      continue;
    }
    const tagEnd = lower.indexOf('>', open);
    if (tagEnd === -1) break;
    const close = lower.indexOf('</script', tagEnd + 1);
    if (close === -1) break;
    const attributes = text.slice(open + 7, tagEnd);
    const lang = /\blang\s*=\s*["']?([A-Za-z]+)/.exec(attributes.slice(0, 500))?.[1]?.toLowerCase() ?? 'js';
    const hasSource = /\bsrc\s*=/.test(attributes.slice(0, 500));
    const start = tagEnd + 1;
    line += countNewlines(text, counted, start);
    counted = start;
    const dialect = VUE_LANG[lang];
    // `<script src="…">` refers to another file, which is analyzed on its own if it is in the repository.
    if (!hasSource) {
      if (dialect) blocks.push({ content: text.slice(start, close), dialect, startLine: line });
      else unsupported.push(lang);
    }
    position = close + 8;
  }
  return { blocks, unsupported };
}

/** Vue single-file components: only `<script>` blocks are parsed; templates and styles are not. */
export const vueParser: LanguageParser = {
  id: `vue-sfc+${PARSER_ID}`,
  languages: ['vue'],
  parse({ path, text }): ParseResult {
    const { blocks, unsupported } = extractVueScripts(text);
    if (blocks.length === 0 && unsupported.length > 0) {
      return { ok: false, error: { kind: 'PARSER_ERROR', message: `Script language "${unsupported[0]?.slice(0, 20)}" is not supported.`, line: null } };
    }
    const total: AstMetrics = { codeLines: 0, commentLines: 0, functionCount: 0, classCount: 0, importCount: 0, exportCount: 0, functions: [] };
    // The template is not analyzed, and it is where a component's imports and variables are used:
    // unused names cannot be established for a Vue file, so those lists are null rather than empty.
    const facts: SourceFacts = { functions: [], classes: [], conditions: [], magicNumbers: [], markers: [], unusedImports: null, unusedVariables: null, unreachable: [], security: [], importedModules: 0, truncated: false };
    for (const block of blocks) {
      // Pad with newlines so every reported line number is a line of the .vue file.
      const result = analyzeEcmaSource(`${path}.${block.dialect}`, '\n'.repeat(block.startLine) + block.content, block.dialect);
      if (!result.ok) return result;
      total.codeLines += result.metrics.codeLines;
      total.commentLines += result.metrics.commentLines;
      total.functionCount += result.metrics.functionCount;
      total.classCount += result.metrics.classCount;
      total.importCount += result.metrics.importCount;
      total.exportCount += result.metrics.exportCount;
      total.functions.push(...result.metrics.functions);
      facts.functions.push(...result.facts.functions);
      facts.classes.push(...result.facts.classes);
      facts.conditions.push(...result.facts.conditions);
      facts.magicNumbers.push(...result.facts.magicNumbers);
      facts.markers.push(...result.facts.markers);
      facts.unreachable.push(...result.facts.unreachable);
      facts.security.push(...result.facts.security);
      facts.importedModules += result.facts.importedModules;
      facts.truncated ||= result.facts.truncated;
    }
    return { ok: true, metrics: total, facts };
  },
};

const PARSERS: readonly LanguageParser[] = [typeScriptParser, javaScriptParser, vueParser];

/** The parser for a language, or null when none is implemented. */
export function parserFor(language: LanguageId): LanguageParser | null {
  return PARSERS.find((parser) => parser.languages.includes(language)) ?? null;
}

export type * from './types';
