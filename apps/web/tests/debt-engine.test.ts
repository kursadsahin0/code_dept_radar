import { describe, expect, it } from 'vitest';

import {
  analyzeFile,
  calculateConfidence,
  calculateSeverity,
  computeDebtScore,
  confidenceBand,
  createDebtDetector,
  DEBT_RULES,
  estimateEffort,
  getDebtRule,
  issueFingerprint,
  LANGUAGES,
  MAX_ISSUES_PER_RULE,
  scoreConfidence,
  totalEffort,
  type DebtRule,
  type DetectedIssue,
  type LanguageId,
  type RuleSettingsMap,
  type ScoreCoverage,
  type ScoredIssue,
} from '@cdr/analysis-engine';

/*
 * The debt engine, without a database: source text goes through the real parser and the real
 * rules. Every rule is checked on code that must be reported, code that must not, the value
 * exactly at its limit, a file with a syntax error and a language without a parser.
 */

const LANGUAGE_OF: Record<string, LanguageId> = { ts: 'typescript', tsx: 'typescript', js: 'javascript', vue: 'vue', py: 'python' };

function detect(files: Record<string, string>, options: { settings?: RuleSettingsMap; rules?: readonly DebtRule[] } = {}) {
  const detector = createDebtDetector(options);
  const results = Object.entries(files).map(([path, content]) => analyzeFile({ path, language: LANGUAGE_OF[path.split('.').pop() ?? ''] ?? 'typescript', content: Buffer.from(content, 'utf8') }));
  for (const file of results) {
    if (file.status !== 'PARSED' || !file.facts || !file.language) continue;
    detector.addFile({ path: file.path, language: file.language, totalLines: file.totalLines ?? 0, codeLines: file.codeLines ?? 0, functionCount: file.functionCount ?? 0, totalComplexity: file.totalComplexity ?? 0, facts: file.facts });
  }
  return { ...detector.finish(), results };
}

const of = (issues: readonly DetectedIssue[], ruleId: string) => issues.filter((issue) => issue.ruleId === ruleId);
const issuesOf = (ruleId: string, files: Record<string, string>, settings?: RuleSettingsMap) => of(detect(files, settings ? { settings } : {}).issues, ruleId);
const lines = (count: number, line: (index: number) => string) => Array.from({ length: count }, (_, index) => line(index)).join('\n');

/** A function with a cyclomatic complexity of `complexity`: one path plus one per `if`. */
const branchy = (name: string, complexity: number) => `export function ${name}(value: number) {\n  let total = value;\n${lines(complexity - 1, (i) => `  if (total > value) { total += value; } // ${i}`)}\n  return total;\n}\n`;
/** A function spanning exactly `length` lines. */
const long = (name: string, length: number) => `export function ${name}(value: number) {\n${lines(length - 2, () => '  value += value;')}\n}\n`;
const nested = (depth: number) => `export function deep(a: boolean) {\n${lines(depth, (i) => `${'  '.repeat(i + 1)}if (a) {`)}\n${'  '.repeat(depth + 1)}a = !a;\n${lines(depth, (i) => `${'  '.repeat(depth - i)}}`)}\n  return a;\n}\n`;
const withParameters = (count: number) => `export function build(${Array.from({ length: count }, (_, i) => `p${i}: string`).join(', ')}) {\n  return [${Array.from({ length: count }, (_, i) => `p${i}`).join(', ')}];\n}\n`;
const condition = (operators: number) => `export function check(${Array.from({ length: operators + 1 }, (_, i) => `c${i}: boolean`).join(', ')}) {\n  if (${Array.from({ length: operators + 1 }, (_, i) => `c${i}`).join(' && ')}) {\n    return true;\n  }\n  return false;\n}\n`;
const klass = (name: string, methods: number, bodyLines: number, branches = 0) =>
  `export class ${name} {\n  private total = 0;\n${lines(methods, (m) => `  method${m}(value: number) {\n${lines(branches, () => '    if (value > this.total) { this.total = value; }')}\n${lines(bodyLines, () => '    this.total += value;')}\n    return this.total;\n  }`)}\n}\n`;
/** A function body long enough to be compared for duplication (well over 100 tokens). */
const cloneBody = (a: string, b: string, n: number) =>
  `{\n  const ${a} = [];\n  for (const ${b} of input) {\n    if (${b}.length > ${n}) {\n      ${a}.push(${b}.trim().toLowerCase());\n    } else if (${b}.startsWith('x')) {\n      ${a}.push(${b}.slice(${n}).toUpperCase());\n    } else {\n      ${a}.push(${b}.padStart(${n}, '-').padEnd(${n}, '+'));\n    }\n  }\n  const sorted = ${a}.filter((entry) => entry.length > ${n}).map((entry) => entry.replace('a', 'b')).sort();\n  return sorted.concat(${a}.reverse()).join(',').split(',').filter(Boolean);\n}`;

const BROKEN = 'export function ( {\n  // TODO: unfinished\n';
const PYTHON = '# TODO: port this\ndef main(a, b, c, d, e, f, g, h):\n    return 1\n';

describe('rule registry', () => {
  it('describes every rule completely and uniquely', () => {
    expect(DEBT_RULES.length).toBe(24);
    expect(new Set(DEBT_RULES.map((rule) => rule.id)).size).toBe(DEBT_RULES.length);
    for (const rule of DEBT_RULES) {
      expect(rule.id).toMatch(/^[a-z-]+\/[a-z-]+$/);
      expect(rule.version).toBeGreaterThanOrEqual(1);
      expect(rule.name.length).toBeGreaterThan(3);
      expect(rule.description.length).toBeGreaterThan(20);
      expect(rule.remediation.length).toBeGreaterThan(0);
      expect(rule.documentation).toBe(rule.id.replace('/', ''));
      expect(rule.languages.length).toBeGreaterThan(0);
      // A rule never claims a language the engine cannot parse.
      for (const language of rule.languages) expect(LANGUAGES[language].parser).not.toBeNull();
      for (const spec of Object.values(rule.thresholds)) {
        expect(spec.min).toBeLessThanOrEqual(spec.default);
        expect(spec.default).toBeLessThanOrEqual(spec.max);
      }
      expect(getDebtRule(rule.id)).toBe(rule);
    }
    expect(getDebtRule('security/no-such-rule')).toBeUndefined();
  });

  it('reports nothing for clean code, a file that does not parse, or a language without a parser', () => {
    const clean = "import { join } from 'node:path';\n\nexport function resolve(base: string, name: string) {\n  return join(base, name);\n}\n";
    const { issues, rules, results } = detect({ 'src/clean.ts': clean, 'src/broken.ts': BROKEN, 'tool.py': PYTHON });
    expect(issues).toEqual([]);
    expect(results.map((file) => [file.path, file.status, file.facts === null])).toEqual([
      ['src/clean.ts', 'PARSED', false],
      ['src/broken.ts', 'FAILED', true],
      ['tool.py', 'SKIPPED', true],
    ]);
    expect(rules.map((run) => run.status)).toEqual(Array.from({ length: 24 }, () => 'COMPLETED'));
  });
});

describe('complexity rules', () => {
  it('reports cyclomatic complexity above the limit, with the measured value and real lines', () => {
    expect(issuesOf('complexity/high-cyclomatic', { 'a.ts': branchy('atLimit', 15) })).toEqual([]);
    const [issue] = issuesOf('complexity/high-cyclomatic', { 'a.ts': `// header\n\n${branchy('over', 16)}` });
    expect(issue).toMatchObject({ severity: 'HIGH', category: 'COMPLEXITY', certainty: 'DEFINITE', filePath: 'a.ts', symbol: 'over', startLine: 3, endLine: 21, scopeLine: 3 });
    expect(issue?.evidence).toMatchObject({ value: 16, threshold: 15 });
    expect(issue?.title).toContain('16');
    expect(issue?.remediation).toContain('- ');
    expect(issuesOf('complexity/high-cyclomatic', { 'a.ts': branchy('critical', 26) })[0]).toMatchObject({ severity: 'CRITICAL', confidence: 100 });
    expect(issuesOf('complexity/high-cyclomatic', { 'a.ts': branchy('critical', 25) })[0]).toMatchObject({ severity: 'HIGH' });
  });

  it('reports deep nesting above the limit only', () => {
    expect(issuesOf('complexity/deep-nesting', { 'a.ts': nested(4) })).toEqual([]);
    const [issue] = issuesOf('complexity/deep-nesting', { 'a.ts': nested(5) });
    expect(issue).toMatchObject({ severity: 'MEDIUM', category: 'DEEP_NESTING', symbol: 'deep', startLine: 1 });
    expect(issue?.evidence).toMatchObject({ value: 5, threshold: 4 });
    expect(issuesOf('complexity/deep-nesting', { 'a.ts': nested(6) })[0]).toMatchObject({ severity: 'MEDIUM' });
    expect(issuesOf('complexity/deep-nesting', { 'a.ts': nested(7) })[0]).toMatchObject({ severity: 'HIGH' });
  });

  it('reports parameter lists above the limit only', () => {
    expect(issuesOf('complexity/excessive-parameters', { 'a.ts': withParameters(5) })).toEqual([]);
    expect(issuesOf('complexity/excessive-parameters', { 'a.ts': withParameters(6) })[0]).toMatchObject({ severity: 'LOW', category: 'EXCESSIVE_PARAMETERS', symbol: 'build' });
    expect(issuesOf('complexity/excessive-parameters', { 'a.ts': withParameters(8) })[0]).toMatchObject({ severity: 'LOW' });
    expect(issuesOf('complexity/excessive-parameters', { 'a.ts': withParameters(9) })[0]).toMatchObject({ severity: 'MEDIUM' });
  });

  it('reports conditions with more logical operators than the limit', () => {
    expect(issuesOf('complexity/complex-condition', { 'a.ts': condition(3) })).toEqual([]);
    const [issue] = issuesOf('complexity/complex-condition', { 'a.ts': condition(4) });
    expect(issue).toMatchObject({ severity: 'LOW', startLine: 2, endLine: 2, symbol: 'check', scopeLine: 1 });
    expect(issue?.evidence).toMatchObject({ value: 4, threshold: 3 });
    expect(issuesOf('complexity/complex-condition', { 'a.ts': condition(7) })[0]).toMatchObject({ severity: 'MEDIUM' });
  });

  it('skips files that do not parse and languages without a parser', () => {
    for (const ruleId of ['complexity/high-cyclomatic', 'complexity/deep-nesting', 'complexity/excessive-parameters', 'complexity/complex-condition']) {
      expect(issuesOf(ruleId, { 'broken.ts': `${branchy('x', 30)}\nexport function ( {`, 'tool.py': PYTHON })).toEqual([]);
    }
  });
});

describe('maintainability rules', () => {
  it('reports functions longer than the limit', () => {
    expect(issuesOf('maintainability/long-function', { 'a.ts': long('atLimit', 50) })).toEqual([]);
    const [issue] = issuesOf('maintainability/long-function', { 'a.ts': long('over', 51) });
    expect(issue).toMatchObject({ severity: 'MEDIUM', category: 'LONG_FUNCTION', symbol: 'over', startLine: 1, endLine: 51 });
    expect(issue?.evidence).toMatchObject({ value: 51, threshold: 50 });
    expect(issuesOf('maintainability/long-function', { 'a.ts': long('very', 101) })[0]).toMatchObject({ severity: 'HIGH' });
    expect(issuesOf('maintainability/long-function', { 'broken.ts': `${long('x', 80)}export function ( {`, 'tool.py': PYTHON })).toEqual([]);
  });

  it('reports files with more code lines than the limit, not counting blank and comment lines', () => {
    const file = (codeLines: number) => `// generated list\n\n${lines(codeLines, (i) => `export const value${i} = '${i}';`)}\n`;
    expect(issuesOf('maintainability/large-file', { 'a.ts': file(500) })).toEqual([]);
    const [issue] = issuesOf('maintainability/large-file', { 'a.ts': file(501) });
    expect(issue).toMatchObject({ severity: 'LOW', category: 'LARGE_FILE', startLine: 1, endLine: 503, symbol: null, scopeLine: null });
    expect(issue?.evidence).toMatchObject({ value: 501, threshold: 500, totalLines: 503 });
    expect(issuesOf('maintainability/large-file', { 'a.ts': file(1001) })[0]).toMatchObject({ severity: 'MEDIUM' });
    expect(issuesOf('maintainability/large-file', { 'broken.ts': `${file(600)}export function ( {`, 'data.py': lines(700, () => 'x = 1') })).toEqual([]);
  });

  it('reports classes over the line or method limit', () => {
    expect(issuesOf('maintainability/large-class', { 'a.ts': klass('Small', 20, 1) })).toEqual([]);
    const [issue] = issuesOf('maintainability/large-class', { 'a.ts': klass('Wide', 21, 1) });
    expect(issue).toMatchObject({ severity: 'MEDIUM', category: 'MAINTAINABILITY', symbol: 'Wide', startLine: 1 });
    expect(issue?.evidence).toMatchObject({ methods: 21, methodsThreshold: 20 });
    // 4 methods of 100 lines: few methods, but far too long.
    expect(issuesOf('maintainability/large-class', { 'a.ts': klass('Tall', 4, 100) })[0]?.evidence).toMatchObject({ metric: 'classLines', methods: 4 });
    expect(issuesOf('maintainability/large-class', { 'broken.ts': `${klass('Wide', 30, 1)}export function ( {`, 'tool.py': PYTHON })).toEqual([]);
  });

  it('reports files that import more modules than the limit, as a potential problem', () => {
    const imports = (count: number) => `${lines(count, (i) => `import { item${i} } from './module-${i}';`)}\nexport const all = [${Array.from({ length: count }, (_, i) => `item${i}`).join(', ')}];\n`;
    expect(issuesOf('maintainability/high-fan-out', { 'a.ts': imports(20) })).toEqual([]);
    const [issue] = issuesOf('maintainability/high-fan-out', { 'a.ts': imports(21) });
    expect(issue).toMatchObject({ severity: 'LOW', certainty: 'POTENTIAL', symbol: null });
    expect(issue?.evidence).toMatchObject({ value: 21, threshold: 20 });
    expect(issue?.confidence).toBeLessThan(80);
    // The same module imported twice is one dependency.
    expect(issuesOf('maintainability/high-fan-out', { 'a.ts': `${imports(20)}import { item0 as again } from './module-0';\nexport const b = again;\n` })).toEqual([]);
    expect(issuesOf('maintainability/high-fan-out', { 'broken.ts': `${imports(30)}export function ( {`, 'tool.py': PYTHON })).toEqual([]);
  });

  it('reports TODO, FIXME and HACK markers in comments only', () => {
    const source = ['// TODO: remove after the migration', 'export const label = "TODO: not a comment";', '/* FIXME broken for empty input', '   HACK: works around the cache */', 'export const todoList = [];', '// todo lowercase is not a marker', '// XXX', ''].join('\n');
    const issues = issuesOf('maintainability/todo-marker', { 'a.ts': source });
    expect(issues.map((issue) => [issue.startLine, issue.title, issue.severity])).toEqual([
      [1, 'TODO comment', 'INFO'],
      [3, 'FIXME comment', 'LOW'],
      [4, 'HACK comment', 'LOW'],
      [7, 'XXX comment', 'LOW'],
    ]);
    expect(issues[0]?.evidence).toMatchObject({ marker: 'TODO', text: expect.stringContaining('remove after the migration') });
    expect(issuesOf('maintainability/todo-marker', { 'broken.ts': BROKEN, 'tool.py': PYTHON })).toEqual([]);
  });
});

describe('duplication rule', () => {
  const a = `export function normalizeNames(input: string[]) ${cloneBody('result', 'item', 3)}\n`;
  const renamed = `export function cleanTitles(input: string[]) ${cloneBody('output', 'title', 7)}\n`;

  it('reports functions with the same body apart from names and literal values, once per group', () => {
    const { issues } = detect({ 'src/a.ts': a, 'src/b.ts': renamed, 'src/c.ts': renamed.replace('cleanTitles', 'cleanLabels') });
    const [issue, ...rest] = of(issues, 'duplication/duplicate-function');
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ category: 'DUPLICATION', certainty: 'DEFINITE', filePath: 'src/a.ts', symbol: 'normalizeNames', startLine: 1 });
    expect(issue?.evidence).toMatchObject({ copies: 3, files: 3 });
    expect((issue?.evidence as { occurrences: { filePath: string; symbol: string }[] }).occurrences.map((o) => [o.filePath, o.symbol])).toEqual([
      ['src/a.ts', 'normalizeNames'],
      ['src/b.ts', 'cleanTitles'],
      ['src/c.ts', 'cleanLabels'],
    ]);
  });

  it('does not report a single copy, different logic, or functions below the size limit', () => {
    // Same shape, but it calls other members: not the same code.
    const different = a.replace('.trim().toLowerCase()', '.toLowerCase().trim()').replace('normalizeNames', 'other');
    expect(issuesOf('duplication/duplicate-function', { 'a.ts': a })).toEqual([]);
    expect(issuesOf('duplication/duplicate-function', { 'a.ts': a, 'b.ts': different })).toEqual([]);
    const small = (name: string) => `export function ${name}(a: number, b: number) {\n  const sum = a + b;\n  const product = a * b;\n  if (sum > product) {\n    return sum;\n  }\n  return product;\n}\n`;
    expect(issuesOf('duplication/duplicate-function', { 'a.ts': small('one'), 'b.ts': small('two') })).toEqual([]);
    // The size limit is configuration: lowered, the small copies are reported.
    expect(issuesOf('duplication/duplicate-function', { 'a.ts': small('one'), 'b.ts': small('two') }, { 'duplication/duplicate-function': { thresholds: { minTokens: 30 } } })).toHaveLength(1);
  });

  it('ignores files that do not parse and languages without a parser', () => {
    expect(issuesOf('duplication/duplicate-function', { 'a.ts': a, 'broken.ts': `${renamed}export function ( {`, 'tool.py': PYTHON })).toEqual([]);
  });
});

describe('code smell rules', () => {
  it('reports a class as a potential god class only when methods, complexity and lines are all over their limits', () => {
    // 16 methods × (4 branches + 1) = 80 complexity, about 370 lines.
    const [issue] = issuesOf('smell/god-class', { 'a.ts': klass('Everything', 16, 16, 4) });
    expect(issue).toMatchObject({ severity: 'HIGH', certainty: 'POTENTIAL', category: 'CODE_SMELL', symbol: 'Everything' });
    expect(issue?.evidence).toMatchObject({ methods: 16, totalComplexity: 80 });
    expect(issue?.confidence).toBeLessThan(80);
    // Many methods and lines, but trivial logic.
    expect(issuesOf('smell/god-class', { 'a.ts': klass('Plain', 16, 20) })).toEqual([]);
    // Exactly at the method limit.
    expect(issuesOf('smell/god-class', { 'a.ts': klass('AtLimit', 15, 18, 4) })).toEqual([]);
    expect(issuesOf('smell/god-class', { 'broken.ts': `${klass('Everything', 16, 16, 4)}export function ( {`, 'tool.py': PYTHON })).toEqual([]);
  });

  it('reports functions with several unnamed numbers, and leaves named ones alone', () => {
    const magic = 'export function price(amount: number) {\n  if (amount > 250) {\n    return amount * 0.85 + 4.99;\n  }\n  return amount + 12;\n}\n';
    const [issue] = issuesOf('smell/magic-numbers', { 'a.ts': magic });
    expect(issue).toMatchObject({ severity: 'INFO', certainty: 'POTENTIAL', symbol: 'price', startLine: 2, endLine: 5, scopeLine: 1 });
    expect(issue?.evidence).toMatchObject({ value: 4, threshold: 2 });
    const named = 'const LIMIT = 250;\nconst RATE = 0.85;\nexport function price(amount: number, fee = 4.99) {\n  const extra = 12;\n  const sizes = [10, 20, 30];\n  if (amount > LIMIT) {\n    return amount * RATE + fee + sizes[0] - 1;\n  }\n  return amount + extra;\n}\n';
    expect(issuesOf('smell/magic-numbers', { 'a.ts': named })).toEqual([]);
    // Two unnamed numbers are at the limit.
    expect(issuesOf('smell/magic-numbers', { 'a.ts': 'export function f(a: number) {\n  return a * 37 + 91;\n}\n' })).toEqual([]);
    expect(issuesOf('smell/magic-numbers', { 'broken.ts': `${magic}export function ( {`, 'tool.py': 'def f(a):\n    return a * 37 + 91 + 55 + 66\n' })).toEqual([]);
  });

  it('reports code after return, throw, break and continue', () => {
    const source = ['export function first(list: number[]) {', '  for (const item of list) {', '    if (item > 3) {', '      continue;', '      list.pop();', '    }', '  }', '  return list;', '  list.push(1);', '  list.push(2);', '}', ''].join('\n');
    const issues = issuesOf('dead-code/unreachable', { 'a.ts': source });
    expect(issues.map((issue) => [issue.startLine, issue.endLine, issue.symbol, issue.severity])).toEqual([
      [5, 5, 'first', 'LOW'],
      [9, 10, 'first', 'LOW'],
    ]);
    expect(issues[0]?.certainty).toBe('DEFINITE');
    // A function declared after `return` is hoisted and still callable.
    expect(issuesOf('dead-code/unreachable', { 'a.ts': 'export function run() {\n  return helper();\n  function helper() {\n    return 1;\n  }\n}\n' })).toEqual([]);
    expect(issuesOf('dead-code/unreachable', { 'broken.ts': `${source}export function ( {`, 'tool.py': 'def f():\n    return 1\n    print(2)\n' })).toEqual([]);
  });

  it('reports imports that are never used', () => {
    const source = "import fs, { readFile, writeFile as write } from 'node:fs';\nimport type { Stats } from 'node:fs';\nimport * as path from 'node:path';\nimport './side-effect';\n\nexport function load(file: string): Stats | null {\n  readFile(file, () => undefined);\n  return null;\n}\n";
    const issues = issuesOf('dead-code/unused-import', { 'a.ts': source });
    expect(issues.map((issue) => [issue.symbol, issue.startLine, issue.severity]).sort()).toEqual([
      ['fs', 1, 'INFO'],
      ['path', 3, 'INFO'],
      ['write', 1, 'INFO'],
    ]);
    // Decided by names, without type information: sure, but not certain.
    expect(issues[0]?.confidence).toBeLessThan(100);
    expect(issuesOf('dead-code/unused-import', { 'a.ts': "import { join } from 'node:path';\nexport const p = join('a', 'b');\n" })).toEqual([]);
    // Re-exported and JSX-only uses count as uses.
    expect(issuesOf('dead-code/unused-import', { 'a.tsx': "import { Button } from './button';\nimport { helper } from './helper';\nexport { helper };\nexport const View = () => <Button />;\n" })).toEqual([]);
    expect(issuesOf('dead-code/unused-import', { 'broken.ts': "import { a } from './a';\nexport function ( {", 'tool.py': 'import os\n' })).toEqual([]);
  });

  it('reports local variables that are never read, and is not applied where names cannot be resolved', () => {
    const source = 'export function total(list: number[]) {\n  const unused = list.length;\n  let sum = 0;\n  const _ignored = 1;\n  for (const item of list) {\n    sum += item;\n  }\n  return sum;\n}\n';
    const issues = issuesOf('dead-code/unused-variable', { 'a.ts': source });
    expect(issues.map((issue) => [issue.symbol, issue.startLine, issue.severity])).toEqual([['unused', 2, 'LOW']]);
    expect(issuesOf('dead-code/unused-variable', { 'a.ts': 'export function f(list: number[]) {\n  const { length, ...rest } = list;\n  return rest;\n}\n' })).toEqual([]);
    // A Vue template can use what the script only declares: the rule does not run on Vue files.
    const vue = "<template><p>{{ label }}</p></template>\n<script setup lang=\"ts\">\nimport { computed } from 'vue';\nimport Card from './Card.vue';\nfunction go() {\n  const unused = 1;\n}\n</script>\n";
    expect(getDebtRule('dead-code/unused-variable')?.languages).not.toContain('vue');
    expect(getDebtRule('dead-code/unused-import')?.languages).not.toContain('vue');
    const vueIssues = detect({ 'a.vue': vue }).issues;
    expect(of(vueIssues, 'dead-code/unused-variable')).toEqual([]);
    expect(of(vueIssues, 'dead-code/unused-import')).toEqual([]);
    expect(issuesOf('dead-code/unused-variable', { 'broken.ts': `${source}export function ( {`, 'tool.py': 'def f():\n    unused = 1\n' })).toEqual([]);
  });

  it('applies the structural rules to JavaScript and Vue files as well', () => {
    const { issues } = detect({ 'a.js': branchy('over', 30).replace('value: number', 'value'), 'b.vue': `<template><div /></template>\n<script lang="ts">\n${branchy('over', 30)}</script>\n` });
    const found = of(issues, 'complexity/high-cyclomatic');
    expect(found.map((issue) => [issue.filePath, issue.startLine, issue.confidence])).toEqual([
      ['a.js', 1, 100],
      // Line numbers are those of the .vue file; a script extracted from a component is trusted a little less.
      ['b.vue', 3, 90],
    ]);
  });
});

describe('security rules', () => {
  const titles = (ruleId: string, files: Record<string, string>) => issuesOf(ruleId, files).map((issue) => issue.title);

  it('reports code built from strings, and not fixed callbacks', () => {
    const found = issuesOf('security/eval', {
      'a.ts': "export function run(input: string) {\n  eval(`compute(${input})`);\n  const f = new Function('a', input);\n  setTimeout('tick()', 10);\n  setTimeout(() => input, 10);\n  return f;\n}\n",
    });
    expect(found.map((issue) => [issue.startLine, issue.severity])).toEqual([[2, 'HIGH'], [3, 'MEDIUM'], [4, 'LOW']]);
    expect(found[0]?.symbol).toBe('run');
    expect(found[0]?.category).toBe('SECURITY');
  });

  it('reports shell commands built at run time only for child_process', () => {
    const source = "import { exec } from 'node:child_process';\nimport * as cp from 'child_process';\nconst { execSync: run } = require('child_process');\nexport function go(name: string) {\n  exec(`ls ${name}`);\n  cp.execSync('git ' + name);\n  run(name);\n  exec('ls -la');\n  other.exec(name);\n}\n";
    const found = issuesOf('security/command-injection', { 'a.ts': source });
    expect(found.map((issue) => [issue.startLine, issue.severity])).toEqual([[5, 'CRITICAL'], [6, 'CRITICAL'], [7, 'HIGH']]);
    // A local function named exec is not child_process.
    expect(issuesOf('security/command-injection', { 'b.ts': 'function exec(a: string) { return a; }\nexport const x = exec(`a${1}`);\n' })).toEqual([]);
  });

  it('reports SQL assembled from strings, and not parameterised or tagged queries', () => {
    const source = [
      'export async function find(db: any, prisma: any, id: string) {',
      '  await db.query(`SELECT * FROM users WHERE id = ${id}`);',
      "  await db.query('SELECT * FROM users WHERE id = ' + id);",
      '  await prisma.$queryRawUnsafe(input(id));',
      "  await db.query('SELECT * FROM users WHERE id = $1', [id]);",
      '  await prisma.$queryRaw`SELECT * FROM users WHERE id = ${id}`;',
      '  await cache.execute(`key-${id}`);',
      '}',
    ].join('\n');
    const found = issuesOf('security/sql-injection', { 'a.ts': source });
    expect(found.map((issue) => [issue.startLine, issue.severity])).toEqual([[2, 'HIGH'], [3, 'HIGH'], [4, 'MEDIUM']]);
  });

  it('reports HTML inserted without escaping, and not fixed or sanitized HTML', () => {
    const source = [
      'export function show(el: HTMLElement, html: string, name: string) {',
      '  el.innerHTML = `<b>${name}</b>`;',
      "  el.innerHTML = '<br>';",
      '  el.innerHTML = DOMPurify.sanitize(html);',
      '  document.write(html);',
      "  el.insertAdjacentHTML('beforeend', html);",
      '  return <div dangerouslySetInnerHTML={{ __html: html }} />;',
      '}',
    ].join('\n');
    const found = issuesOf('security/html-injection', { 'a.tsx': source });
    expect(found.map((issue) => [issue.startLine, issue.evidence?.['sink']])).toEqual([[2, 'innerHTML'], [5, 'document.write()'], [6, 'insertAdjacentHTML()'], [7, 'dangerouslySetInnerHTML']]);
  });

  it('reports weak algorithms and disabled certificate checks', () => {
    const source = "import crypto from 'node:crypto';\nexport const a = crypto.createHash('md5');\nexport const b = crypto.createHash('sha256');\nexport const c = crypto.createCipheriv('aes-128-ecb', k, null);\nexport const d = crypto.createCipheriv('aes-256-gcm', k, iv);\nexport const agent = new https.Agent({ rejectUnauthorized: false });\nprocess.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';\nexport const ok = { rejectUnauthorized: true };\n";
    expect(titles('security/weak-crypto', { 'a.ts': source })).toEqual(["Weak cryptographic algorithm: createHash('md5')", "Weak cryptographic algorithm: createCipheriv('aes-128-ecb')"]);
    expect(issuesOf('security/tls-verification-disabled', { 'a.ts': source }).map((issue) => issue.startLine)).toEqual([6, 7]);
  });

  it('reports secrets without storing their value, and skips placeholders and tests', () => {
    const key = `AKIA${'Q'.repeat(16)}`;
    const source = `export const aws = '${key}';\nexport const config = { password: 'hunter2Secret9', apiKey: 'your-api-key-here', label: 'k9s8d7f6g5h4' };\nexport const dbPassword = process.env.DB_PASSWORD;\n`;
    const found = issuesOf('security/hardcoded-secret', { 'src/config.ts': source });
    expect(found.map((issue) => [issue.startLine, issue.title, issue.severity])).toEqual([
      [1, 'Possible AWS access key ID in the source code', 'HIGH'],
      [2, 'Fixed value assigned to "password"', 'MEDIUM'],
    ]);
    expect(JSON.stringify(found)).not.toContain(key);
    expect(JSON.stringify(found)).not.toContain('hunter2Secret9');
    // Test fixtures hold fake credentials on purpose: only a known format is reported, with less confidence.
    const inTests = issuesOf('security/hardcoded-secret', { 'tests/config.test.ts': source });
    expect(inTests.map((issue) => issue.startLine)).toEqual([1]);
  });

  it('reports predictable random values only where they must not be guessed', () => {
    const source = 'export const sessionToken = Math.random().toString(36);\nexport function makeSalt() { return Math.random(); }\nexport const jitter = Math.random() * 100;\n';
    expect(titles('security/insecure-random', { 'a.ts': source })).toEqual(['Math.random used for "sessionToken"', 'Math.random used for "makeSalt"']);
  });

  it('reports CORS that accepts every origin with credentials', () => {
    const source = "app.use(cors({ origin: '*', credentials: true }));\napp.use(cors({ origin: true, credentials: true }));\napp.use(cors({ origin: 'https://app.example.com', credentials: true }));\napp.use(cors({ origin: '*' }));\n";
    expect(issuesOf('security/permissive-cors', { 'a.ts': source }).map((issue) => issue.startLine)).toEqual([1, 2]);
  });

  it('works in Vue script blocks', () => {
    const vue = '<template><div /></template>\n<script setup lang="ts">\nconst run = (code: string) => eval(code);\n</script>\n';
    expect(issuesOf('security/eval', { 'a.vue': vue }).map((issue) => issue.startLine)).toEqual([3]);
  });

  it('keeps security findings out of the debt score', () => {
    const { issues } = detect({ 'a.ts': "export function run(input: string) {\n  return eval(`x${input}`);\n}\n" });
    const security = issues.filter((issue) => issue.category === 'SECURITY');
    expect(security.length).toBeGreaterThan(0);
    const scored = security.map((issue) => ({ severity: issue.severity, confidence: issue.confidence, category: issue.category, filePath: issue.filePath, scopeLine: issue.scopeLine, effortMinutes: issue.effortMinutes, status: 'OPEN' }) as ScoredIssue);
    const result = computeDebtScore(scored, { codeLines: 10_000, parsedFiles: 1, failedFiles: 0, parsedLanguageLines: 10_000, otherLanguageLines: 0, rulesCompleted: 24, rulesFailed: 0 });
    expect(result.points).toBe(0);
    expect(result.score).toBe(100);
    expect(result.totalIssues).toBe(security.length);
  });
});

describe('detector', () => {
  it('is deterministic, whatever order the files arrive in', () => {
    const files = { 'src/a.ts': `${branchy('over', 20)}${long('big', 70)}`, 'src/b.ts': `// TODO: x\n${nested(6)}`, 'src/c.ts': withParameters(9) };
    const reversed = Object.fromEntries(Object.entries(files).reverse());
    const first = detect(files);
    expect(detect(files).issues).toEqual(first.issues);
    expect(detect(reversed).issues).toEqual(first.issues);
    expect(first.issues.length).toBeGreaterThan(4);
    expect(new Set(first.issues.map((issue) => issue.fingerprint)).size).toBe(first.issues.length);
  });

  it('keeps a fingerprint when the code moves and changes it when the function is renamed', () => {
    const fingerprint = (source: string) => issuesOf('complexity/high-cyclomatic', { 'a.ts': source })[0]?.fingerprint;
    const original = fingerprint(branchy('over', 16));
    expect(original).toMatch(/^[0-9a-f]{40}$/);
    expect(fingerprint(`// moved down\n\n\n${branchy('over', 19)}`)).toBe(original);
    expect(fingerprint(branchy('renamed', 16))).not.toBe(original);
    expect(issuesOf('complexity/high-cyclomatic', { 'b.ts': branchy('over', 16) })[0]?.fingerprint).not.toBe(original);
    // Two findings with the same identity in one file stay distinct.
    const twice = issuesOf('maintainability/todo-marker', { 'a.ts': '// TODO: same\nexport const a = 1;\n// TODO: same\n' });
    expect(new Set(twice.map((issue) => issue.fingerprint)).size).toBe(2);
    expect(issueFingerprint({ ruleId: 'r', filePath: 'f', identity: 'i', ordinal: 0 })).toBe(issueFingerprint({ ruleId: 'r', filePath: 'f', identity: 'i', ordinal: 0 }));
  });

  it('reports one piece of code once when a broader rule already covers it', () => {
    // A god class is also a large class, and it fills its file.
    const god = `${klass('Everything', 30, 16, 4)}`;
    const { issues, rules } = detect({ 'a.ts': god });
    expect(of(issues, 'smell/god-class')).toHaveLength(1);
    expect(of(issues, 'maintainability/large-class')).toEqual([]);
    expect(of(issues, 'maintainability/large-file')).toEqual([]);
    expect(rules.find((run) => run.ruleId === 'maintainability/large-class')).toMatchObject({ status: 'COMPLETED', issues: 0, suppressed: 1 });
    expect(rules.find((run) => run.ruleId === 'maintainability/large-file')).toMatchObject({ issues: 0, suppressed: 1 });

    // A complex function with a complex condition: the condition is part of the complexity finding.
    const source = branchy('over', 16).replace('  return total;', '  if (total > 1 && total < 9 && value > 1 && value < 9 && total !== value) { total = 0; }\n  return total;');
    const second = detect({ 'a.ts': source });
    expect(of(second.issues, 'complexity/high-cyclomatic')).toHaveLength(1);
    expect(of(second.issues, 'complexity/complex-condition')).toEqual([]);
    expect(of(detect({ 'a.ts': condition(5) }).issues, 'complexity/complex-condition')).toHaveLength(1);
  });

  it('uses per-project settings: thresholds, disabled rules and severity overrides', () => {
    const files = { 'a.ts': `// TODO: later\n${branchy('medium', 12)}` };
    expect(of(detect(files).issues, 'complexity/high-cyclomatic')).toEqual([]);
    const tuned = detect(files, { settings: { 'complexity/high-cyclomatic': { thresholds: { threshold: 10 }, severityOverride: 'LOW' }, 'maintainability/todo-marker': { enabled: false } } });
    expect(of(tuned.issues, 'complexity/high-cyclomatic')[0]).toMatchObject({ severity: 'LOW' });
    expect(of(tuned.issues, 'complexity/high-cyclomatic')[0]?.evidence).toMatchObject({ value: 12, threshold: 10 });
    expect(of(tuned.issues, 'maintainability/todo-marker')).toEqual([]);
    expect(tuned.rules.find((run) => run.ruleId === 'maintainability/todo-marker')).toMatchObject({ status: 'DISABLED', issues: 0 });
    // Values outside a threshold's range are clamped, unknown keys and rules are ignored.
    const odd = detect(files, { settings: { 'complexity/high-cyclomatic': { thresholds: { threshold: -5, nonsense: 3 } }, 'no/such-rule': { enabled: false } } });
    expect(of(odd.issues, 'complexity/high-cyclomatic')[0]?.evidence).toMatchObject({ threshold: 2 });
  });

  it('keeps going when a rule throws, and reports that rule as failed without issues', () => {
    const failing: DebtRule = { ...(getDebtRule('maintainability/todo-marker') as DebtRule & { scope: 'file' }), id: 'test/failing', detect: (file) => { if (file.path === 'b.ts') throw new TypeError('rule bug'); return [{ filePath: file.path, startLine: 1, endLine: 1, symbol: null, scopeLine: null, title: 'x', description: 'x', evidence: {}, severity: 'LOW', aggravating: 0, strength: 1, identity: 'x' }]; } };
    const { issues, rules } = detect({ 'a.ts': '// TODO: one\nexport const a = 1;\n', 'b.ts': '// TODO: two\nexport const b = 1;\n' }, { rules: [failing, getDebtRule('maintainability/todo-marker') as DebtRule] });
    expect(rules).toMatchObject([
      { ruleId: 'test/failing', ruleVersion: 1, status: 'FAILED', issues: 0, suppressed: 0, dropped: 0, errorMessage: 'TypeError: rule bug' },
      { ruleId: 'maintainability/todo-marker', ruleVersion: 1, status: 'COMPLETED', issues: 2, suppressed: 0, dropped: 0, errorMessage: null },
    ]);
    expect(issues.map((issue) => issue.ruleId)).toEqual(['maintainability/todo-marker', 'maintainability/todo-marker']);
  });

  it('caps the issues of one rule and says how many were dropped', () => {
    // 3 files with 675 markers each: 25 more than the rule may report.
    const many = lines((MAX_ISSUES_PER_RULE + 25) / 3, (i) => `// TODO: item ${i}`);
    const { issues, rules } = detect(Object.fromEntries(['a.ts', 'b.ts', 'c.ts'].map((name) => [name, `${many}\nexport const a = 1;\n`])), { rules: [getDebtRule('maintainability/todo-marker') as DebtRule] });
    expect(issues).toHaveLength(MAX_ISSUES_PER_RULE);
    expect(rules[0]).toMatchObject({ issues: MAX_ISSUES_PER_RULE, dropped: 25 });
  });
});

describe('severity, confidence and effort', () => {
  it('does not decide severity from one measurement alone', () => {
    // Complexity 16 alone is HIGH; the same complexity in a function that is also too long and too deeply nested is CRITICAL.
    expect(issuesOf('complexity/high-cyclomatic', { 'a.ts': branchy('plain', 16) })[0]).toMatchObject({ severity: 'HIGH' });
    const pressured = `export function pressured(value: number) {\n  let total = value;\n${lines(15, () => '  if (total > value) { total += value; }')}\n  if (value) { if (total) { if (value) { if (total) { if (value) { total = 0; } } } } }\n${lines(40, () => '  total += value;')}\n  return total;\n}\n`;
    const issue = issuesOf('complexity/high-cyclomatic', { 'a.ts': pressured })[0];
    expect(issue).toMatchObject({ severity: 'CRITICAL' });
    expect(issue?.evidence).toMatchObject({ value: 21 });

    expect(calculateSeverity({ base: 'MEDIUM', aggravating: 1, max: 'HIGH' })).toBe('MEDIUM');
    expect(calculateSeverity({ base: 'MEDIUM', aggravating: 2, max: 'HIGH' })).toBe('HIGH');
    expect(calculateSeverity({ base: 'HIGH', aggravating: 3, max: 'HIGH' })).toBe('HIGH');
    expect(calculateSeverity({ base: 'HIGH', aggravating: 0, max: 'HIGH', override: 'INFO' })).toBe('INFO');
  });

  it('calculates confidence from the detection method, the parser and the strength of the evidence', () => {
    expect(calculateConfidence({ method: 'AST', language: 'typescript', truncated: false, strength: 1 })).toBe(100);
    expect(calculateConfidence({ method: 'AST', language: 'typescript', truncated: false, strength: 0 })).toBe(80);
    expect(calculateConfidence({ method: 'AST', language: 'vue', truncated: false, strength: 1 })).toBe(90);
    expect(calculateConfidence({ method: 'HEURISTIC', language: 'typescript', truncated: false, strength: 0.5 })).toBe(63);
    expect(calculateConfidence({ method: 'TOKEN', language: 'javascript', truncated: true, strength: 1 })).toBe(81);
    expect(calculateConfidence({ method: 'AST', language: 'python', truncated: false, strength: 1 })).toBe(0);
    expect([confidenceBand(80), confidenceBand(79), confidenceBand(60), confidenceBand(59)]).toEqual(['HIGH', 'MEDIUM', 'MEDIUM', 'LOW']);
    // Confidence does not follow severity: a critical finding and an informational one can both be certain.
    const barely = issuesOf('complexity/high-cyclomatic', { 'a.ts': branchy('barely', 16) })[0];
    const far = issuesOf('complexity/high-cyclomatic', { 'a.ts': branchy('far', 24) })[0];
    expect([barely?.severity, far?.severity]).toEqual(['HIGH', 'HIGH']);
    expect(barely?.confidence).toBeLessThan(far?.confidence ?? 0);
  });

  it('estimates effort inside the range of the severity and counts overlapping work once', () => {
    expect(estimateEffort({ severity: 'INFO', effortWeight: 1, strength: 1 })).toBe(5);
    expect(estimateEffort({ severity: 'LOW', effortWeight: 0, strength: 0 })).toBe(5);
    expect(estimateEffort({ severity: 'LOW', effortWeight: 1, strength: 1 })).toBe(15);
    expect(estimateEffort({ severity: 'MEDIUM', effortWeight: 0.5, strength: 0.5 })).toBe(40);
    expect(estimateEffort({ severity: 'HIGH', effortWeight: 1, strength: 1 })).toBe(240);
    expect(estimateEffort({ severity: 'CRITICAL', effortWeight: 0, strength: 0 })).toBe(240);
    for (const severity of ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const) expect(estimateEffort({ severity, effortWeight: 0.3, strength: 0.7 }) % 5).toBe(0);

    const item = (scopeLine: number | null, effortMinutes: number, filePath = 'a.ts') => ({ filePath, scopeLine, effortMinutes });
    expect(totalEffort([])).toBe(0);
    // Three issues in one function: the largest in full, a quarter of each other.
    expect(totalEffort([item(10, 60), item(10, 120), item(10, 20)])).toBe(120 + 15 + 5);
    // Different functions, different files and file-level issues are separate work.
    expect(totalEffort([item(10, 60), item(40, 60), item(10, 60, 'b.ts'), item(null, 30), item(null, 30)])).toBe(240);
  });
});

describe('technical debt score', () => {
  const coverage = (overrides: Partial<ScoreCoverage> = {}): ScoreCoverage => ({ codeLines: 10_000, parsedFiles: 100, failedFiles: 0, parsedLanguageLines: 12_000, otherLanguageLines: 0, rulesCompleted: 15, rulesFailed: 0, ...overrides });
  const issue = (severity: ScoredIssue['severity'], overrides: Partial<ScoredIssue> = {}): ScoredIssue => ({ severity, confidence: 100, category: 'COMPLEXITY', filePath: 'a.ts', scopeLine: null, effortMinutes: 30, ...overrides });
  const repeat = (count: number, make: (index: number) => ScoredIssue) => Array.from({ length: count }, (_, index) => make(index));

  it('is 100 without issues and falls with weighted debt per 1,000 code lines', () => {
    expect(computeDebtScore([], coverage())).toMatchObject({ status: 'OK', score: 100, totalIssues: 0, points: 0, density: 0, estimatedEffortMinutes: 0, affectedFiles: 0, methodologyVersion: 2 });
    // 10 HIGH = 50 points in 10,000 lines = 5 per 1,000 lines → 100 / 1.5
    expect(computeDebtScore(repeat(10, () => issue('HIGH')), coverage())).toMatchObject({ score: 67, points: 50, density: 5 });
    // 10 points per 1,000 lines is the midpoint.
    expect(computeDebtScore(repeat(10, () => issue('CRITICAL')), coverage()).score).toBe(50);
  });

  it('normalizes by codebase size: the same issues weigh less in a larger project', () => {
    const issues = repeat(20, () => issue('MEDIUM'));
    const small = computeDebtScore(issues, coverage({ codeLines: 2_000 }));
    const large = computeDebtScore(issues, coverage({ codeLines: 200_000 }));
    expect([small.score, large.score]).toEqual([33, 98]);
    expect(small.points).toBe(large.points);
  });

  it('rates only-low and informational findings mildly and several critical ones harshly', () => {
    expect(computeDebtScore(repeat(30, () => issue('LOW')), coverage()).score).toBe(77);
    expect(computeDebtScore(repeat(500, () => issue('INFO')), coverage())).toMatchObject({ score: 100, totalIssues: 500, counts: { info: 500 } });
    expect(computeDebtScore(repeat(40, () => issue('CRITICAL')), coverage()).score).toBe(20);
    expect(computeDebtScore(repeat(1_000, () => issue('CRITICAL')), coverage({ codeLines: 500 })).score).toBe(0);
  });

  it('weighs each issue by its confidence', () => {
    const sure = computeDebtScore(repeat(20, () => issue('HIGH', { confidence: 100 })), coverage());
    const unsure = computeDebtScore(repeat(20, () => issue('HIGH', { confidence: 50 })), coverage());
    expect([sure.points, unsure.points]).toEqual([100, 50]);
    expect([sure.score, unsure.score]).toEqual([50, 67]);
    expect(computeDebtScore([issue('HIGH', { confidence: 0 })], coverage()).score).toBe(100);
  });

  it('counts unresolved issues only and reports what the score is made of', () => {
    const result = computeDebtScore(
      [
        issue('CRITICAL', { filePath: 'a.ts', scopeLine: 10, effortMinutes: 240, category: 'COMPLEXITY' }),
        issue('MEDIUM', { filePath: 'a.ts', scopeLine: 10, effortMinutes: 40, category: 'LONG_FUNCTION', status: 'ACKNOWLEDGED' }),
        issue('LOW', { filePath: 'b.ts', effortMinutes: 10, category: 'LARGE_FILE', status: 'REOPENED' }),
        issue('HIGH', { filePath: 'c.ts', effortMinutes: 120, status: 'RESOLVED' }),
        issue('HIGH', { filePath: 'd.ts', effortMinutes: 120, status: 'WONT_FIX' }),
        issue('HIGH', { filePath: 'e.ts', effortMinutes: 120, status: 'FALSE_POSITIVE' }),
      ],
      coverage(),
    );
    expect(result).toMatchObject({
      totalIssues: 3,
      counts: { critical: 1, high: 0, medium: 1, low: 1, info: 0 },
      points: 13,
      affectedFiles: 2,
      affectedFunctions: 1,
      // 240 + a quarter of 40 for the same function, + 10
      estimatedEffortMinutes: 260,
      categories: { COMPLEXITY: { issues: 1, points: 10 }, LONG_FUNCTION: { issues: 1, points: 2 }, LARGE_FILE: { issues: 1, points: 1 } },
    });
  });

  it('gives no score when there is too little data, and says why', () => {
    const issues = [issue('HIGH')];
    expect(computeDebtScore(issues, coverage({ rulesCompleted: 0, rulesFailed: 15 }))).toMatchObject({ status: 'INSUFFICIENT_DATA', insufficientReason: 'NO_RULES_RUN', score: null });
    expect(computeDebtScore(issues, coverage({ parsedFiles: 0, codeLines: 0 }))).toMatchObject({ status: 'INSUFFICIENT_DATA', insufficientReason: 'NO_PARSED_FILES', score: null, density: null });
    expect(computeDebtScore(issues, coverage({ codeLines: 99 }))).toMatchObject({ status: 'INSUFFICIENT_DATA', insufficientReason: 'TOO_FEW_CODE_LINES', score: null });
    expect(computeDebtScore(issues, coverage({ codeLines: 100 }))).toMatchObject({ status: 'OK', insufficientReason: null });
    expect(computeDebtScore(issues, coverage({ parsedFiles: 49, failedFiles: 51 }))).toMatchObject({ status: 'INSUFFICIENT_DATA', insufficientReason: 'LOW_PARSE_COVERAGE', score: null });
    expect(computeDebtScore(issues, coverage({ parsedFiles: 50, failedFiles: 50 })).status).toBe('OK');
    // The issues are still counted: only the score is withheld.
    expect(computeDebtScore(issues, coverage({ codeLines: 10 })).totalIssues).toBe(1);
  });

  it('reports how much of the code the score rests on', () => {
    expect(scoreConfidence(coverage())).toBe(100);
    expect(scoreConfidence(coverage({ parsedFiles: 90, failedFiles: 10 }))).toBe(90);
    // Half of the repository is in a language without a parser.
    expect(scoreConfidence(coverage({ parsedLanguageLines: 5_000, otherLanguageLines: 5_000 }))).toBe(50);
    expect(scoreConfidence(coverage({ rulesCompleted: 12, rulesFailed: 3 }))).toBe(80);
    expect(scoreConfidence(coverage({ parsedFiles: 90, failedFiles: 10, parsedLanguageLines: 8_000, otherLanguageLines: 2_000 }))).toBe(72);
    expect(scoreConfidence(coverage({ parsedFiles: 0, failedFiles: 0 }))).toBe(0);
  });

  it('is deterministic', () => {
    const issues = repeat(37, (i) => issue((['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'] as const)[i % 5] ?? 'LOW', { confidence: 60 + (i % 40), filePath: `f${i % 7}.ts`, scopeLine: i % 3 === 0 ? i : null }));
    expect(computeDebtScore(issues, coverage())).toEqual(computeDebtScore([...issues].reverse(), coverage()));
  });
});
