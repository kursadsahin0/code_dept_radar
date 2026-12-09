import { describe, expect, it } from 'vitest';

import { analyzeFile, createDebtDetector, DEBT_RULES, type DebtRule, type RuleSettingsMap } from '@cdr/analysis-engine';

import { evidenceLabel, localizeIssueText, localizeRemediation } from '@/lib/i18n/issue-text';
import { createT } from '@/lib/i18n/translate';
import { tr } from '@/lib/i18n/tr';

/*
 * Issue text in Turkish. The engine writes titles, descriptions and rule text in English; they are
 * translated when shown. These tests run the real rules, so a rule whose wording changes — or a
 * new rule — fails here until its Turkish text exists.
 */

const lines = (count: number, line: (index: number) => string) => Array.from({ length: count }, (_, index) => line(index)).join('\n');

/** Every threshold at its minimum, so small sources trigger every rule. */
const LOWEST: RuleSettingsMap = Object.fromEntries(DEBT_RULES.map((rule) => [rule.id, { thresholds: Object.fromEntries(Object.entries(rule.thresholds).map(([key, threshold]) => [key, threshold.min])) }]));

const twin = (name: string) => `export function ${name}(input: number[]) {\n${lines(12, (i) => `  const step${i} = input.map((entry) => entry * ${i + 2} + ${i + 7}).filter((entry) => entry > ${i + 3});\n  if (step${i}.length > ${i + 40}) { input.push(step${i}.length); }`)}\n  return input;\n}\n`;

const SOURCES: Record<string, string> = {
  'src/app.ts': `import { unused } from './unused';
import a from './a';
import b from './b';
import c from './c';
// TODO: split this module
// FIXME: wrong
export class Manager {
${lines(8, (i) => `  method${i}(x: number, y: number, z: number) {\n    if (x > 1 && y > 2 || z > 3 && x > 4) { for (const q of [x]) { if (q) { while (y) { if (z) { return q * 31 + 77; } } } } }\n    return a(x) + b(y) + c(z);\n  }`)}
}
export function dead(value: number) {
  const never = value;
  return value;
  console.log(value);
  console.log(value);
}
export function single() {
  throw new Error('x');
  console.log(1);
}
${lines(60, (i) => `export const value${i} = '${i}';`)}
`,
  'src/security.tsx': [
    "import { exec } from 'node:child_process';",
    "import crypto from 'node:crypto';",
    'export function risky(input: string, db: any, el: HTMLElement) {',
    '  eval(input);',
    '  eval(`run(${input})`);',
    "  setTimeout('tick()', 10);",
    '  exec(`ls ${input}`);',
    '  exec(input);',
    '  db.query(`SELECT * FROM users WHERE id = ${input}`);',
    "  db.query('SELECT * FROM users WHERE id = ' + input);",
    '  db.$queryRawUnsafe(input);',
    '  el.innerHTML = input;',
    '  el.innerHTML = `<b>${input}</b>`;',
    "  crypto.createHash('md5');",
    "  crypto.createCipheriv('des-ede3', input, input);",
    "  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';",
    '  const sessionToken = Math.random().toString(36);',
    "  const config = { rejectUnauthorized: false, password: 'hunter2Secret9', key: '-----BEGIN PRIVATE KEY-----abc', origin: '*', credentials: true };",
    "  const aws = 'AKIA" + 'Q'.repeat(16) + "';",
    '  return <div dangerouslySetInnerHTML={{ __html: input }}>{String(sessionToken) + String(config) + aws}</div>;',
    '}',
    '',
  ].join('\n'),
  'src/one.ts': twin('first'),
  'src/two.ts': twin('second'),
};

/** Findings of one rule on its own, so no rule's finding is suppressed by another's. */
function detectWith(rule: DebtRule) {
  const detector = createDebtDetector({ settings: LOWEST, rules: [rule] });
  for (const [path, content] of Object.entries(SOURCES)) {
    const file = analyzeFile({ path, language: 'typescript', content: Buffer.from(content, 'utf8') });
    if (file.status !== 'PARSED' || !file.facts || !file.language) throw new Error(`could not parse ${path}`);
    detector.addFile({ path: file.path, language: file.language, totalLines: file.totalLines ?? 0, codeLines: file.codeLines ?? 0, functionCount: file.functionCount ?? 0, totalComplexity: file.totalComplexity ?? 0, facts: file.facts });
  }
  return detector.finish().issues;
}

describe('issue text in Turkish', () => {
  const issues = DEBT_RULES.flatMap(detectWith);

  it('covers every rule of the engine with a real finding', () => {
    expect([...new Set(issues.map((issue) => issue.ruleId))].sort()).toEqual(DEBT_RULES.map((rule) => rule.id).sort());
  });

  it('translates the title and description of every finding', () => {
    const untranslated = issues.flatMap((issue) => [issue.title, issue.description].filter((text) => localizeIssueText('tr', text) === text).map((text) => `${issue.ruleId}: ${text}`));
    expect([...new Set(untranslated)]).toEqual([]);
  });

  it('keeps the measured values and the names from the code', () => {
    const unused = issues.find((issue) => issue.ruleId === 'dead-code/unused-import');
    expect(localizeIssueText('tr', unused?.title ?? '')).toBe('"unused" içe aktarımı hiç kullanılmıyor');
    expect(localizeIssueText('tr', unused?.description ?? '')).toBe('"unused", "./unused" modülünden içe aktarılmış ancak dosyadaki hiçbir tanımlayıcı veya yorum ona başvurmuyor.');
    expect(localizeIssueText('tr', 'Function "Cart.total" has a cyclomatic complexity of 18')).toBe('"Cart.total" fonksiyonunun döngüsel karmaşıklığı 18');
    expect(localizeIssueText('tr', 'The function has 18 independent paths; the limit is 15. Complexity counts 1 for the function plus 1 for each if, loop, case, catch, conditional expression and &&, || or ?? operator.')).toContain('18 bağımsız yolu var; sınır 15.');
    expect(localizeIssueText('tr', '1 line follows a return statement in the same block and cannot be reached.')).toBe('Aynı bloktaki bir return ifadesinden sonra 1 satır geliyor ve bu satırlara ulaşılamıyor.');
    expect(localizeIssueText('tr', 'Function "copy" is duplicated 1 time')).toBe('"copy" fonksiyonu 1 kez tekrarlanıyor');
    expect(localizeIssueText('tr', 'Variable "a" is declared in "b"" is never used')).toBe('"a" is declared in "b"" değişkeni hiç kullanılmıyor');
  });

  it('leaves English and unrecognised text as stored', () => {
    for (const issue of issues) {
      expect(localizeIssueText('en', issue.title)).toBe(issue.title);
      expect(localizeIssueText('en', issue.description)).toBe(issue.description);
    }
    expect(localizeIssueText('tr', 'A sentence no rule writes.')).toBe('A sentence no rule writes.');
    expect(localizeIssueText('tr', '')).toBe('');
  });

  it('has Turkish text for every name, description, threshold, unit and remediation step', () => {
    const missing = DEBT_RULES.flatMap((rule) => [rule.name, rule.description, ...rule.remediation, ...Object.values(rule.thresholds).flatMap((threshold) => [threshold.description, threshold.unit])].filter((text) => !tr[text] || tr[text] === text).map((text) => `${rule.id}: ${text}`));
    expect(missing).toEqual([]);
  });

  it('translates stored remediation line by line and keeps the bullets', () => {
    const rule = DEBT_RULES.find((entry) => entry.id === 'dead-code/unused-import');
    const stored = `${rule?.remediation.map((line) => `- ${line}`).join('\n')}\n- A step from an older rule version.`;
    const shown = localizeRemediation(createT('tr'), stored).split('\n');
    expect(shown[0]).toBe('- İçe aktarımı kaldırın.');
    expect(shown.at(-1)).toBe('- A step from an older rule version.');
    expect(localizeRemediation(createT('en'), stored)).toBe(stored);
  });

  it('names every evidence value the rules record', () => {
    const keys = new Set(issues.flatMap((issue) => Object.keys(issue.evidence ?? {})));
    expect([...keys].filter((key) => evidenceLabel('tr', key) === evidenceLabel('en', key))).toEqual([]);
    expect(evidenceLabel('en', 'cyclomaticComplexity')).toBe('Cyclomatic Complexity');
    expect(evidenceLabel('tr', 'somethingNew')).toBe('Something New');
  });
});
