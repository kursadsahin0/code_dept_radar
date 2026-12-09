import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { SKIP_REASON_LABEL } from '@cdr/analysis-engine/vocabulary';

import { FAQ } from '@/content/faq';
import { FEATURES, LANGUAGE_SUPPORT } from '@/content/features';
import { FOOTER_NAV, PRIMARY_NAV } from '@/content/navigation';
import { FREE_PLAN } from '@/content/plans';
import { CATEGORY_LABEL, ISSUE_STATUS_LABEL, RATING_META, RUN_STATUS_LABEL, SEVERITY_META } from '@/components/analysis/meta';
import { ANALYTICS_RANGE_LABEL, INSIGHT_MESSAGE, NO_TREND_MESSAGE } from '@/components/analytics/labels';
import { NAV_GROUPS } from '@/components/app/nav';
import { CONTACT_TOPICS } from '@/lib/contact-schema';
import { localeFromAcceptLanguage } from '@/lib/i18n/config';
import { createT } from '@/lib/i18n/translate';
import { tr } from '@/lib/i18n/tr';
import { createFormat } from '@/lib/format';
import { RANGE_LABEL } from '@/modules/dashboard/score';
import { ANALYSIS_ERROR_MESSAGE } from '@/server/analysis/errors';
import { FORMAT_DESCRIPTION } from '@/components/reports/labels';
import { CSV_DATASET_LABEL, REPORT_ERROR_MESSAGE, REPORT_SECTION_LABEL, REPORT_STAGE_LABEL, REPORT_STATUS_LABEL, REPORT_TYPE_DESCRIPTION, REPORT_TYPE_LABEL } from '@/modules/reports/schemas';

const SRC = join(__dirname, '..', 'src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return path.endsWith(join('i18n', 'tr')) ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Every string literal passed directly to `t(…)`, including both branches of `t(a ?? 'x')`. */
function literalSources(): Map<string, string> {
  const found = new Map<string, string>();
  const literal = /(['"])((?:\\.|(?!\1)[^\\\n])*)\1/g;
  for (const file of sourceFiles(SRC)) {
    const code = readFileSync(file, 'utf8');
    for (const call of code.matchAll(/\bt\(\s*((?:'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*")|[^()\n]*\?\?[^()\n]*)/g)) {
      for (const m of (call[1] ?? '').matchAll(literal)) {
        const text = (m[2] ?? '').replace(/\\n/g, '\n').replace(/\\(['"\\])/g, '$1');
        if (/[A-Za-z]/.test(text)) found.set(text, file.slice(SRC.length + 1));
      }
    }
  }
  return found;
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}|<\/?(\w+)>/g)].map((m) => m[0]).sort();

describe('Turkish translations', () => {
  it('cover every literal t() source string', () => {
    const missing = [...literalSources()].filter(([text]) => !(text in tr)).map(([text, file]) => `${file}: ${text}`);
    expect(missing).toEqual([]);
  });

  it('cover content and label tables that are translated at render time', () => {
    const tables: string[] = [
      ...FAQ.flatMap((f) => [f.question, f.answer]),
      ...FEATURES.flatMap((f) => [f.title, f.summary, f.description, ...f.benefits, f.useCase.title, f.useCase.body, ...(f.scopeNote ? [f.scopeNote] : [])]),
      ...LANGUAGE_SUPPORT.map((l) => l.note).filter(Boolean),
      ...PRIMARY_NAV.map((n) => n.label),
      ...FOOTER_NAV.flatMap((c) => [c.title, ...c.items.map((i) => i.label)]),
      FREE_PLAN.name, FREE_PLAN.tagline, FREE_PLAN.priceNote, FREE_PLAN.cta.label, ...FREE_PLAN.features,
      ...CONTACT_TOPICS.map((c) => c.label),
      ...NAV_GROUPS.flatMap((g) => [g.label, ...g.items.map((i) => i.label)]),
      ...Object.values(SEVERITY_META).map((s) => s.label),
      ...Object.values(RATING_META).map((r) => r.summary),
      ...Object.values(CATEGORY_LABEL),
      ...Object.values(ISSUE_STATUS_LABEL),
      ...Object.values(RUN_STATUS_LABEL),
      ...Object.values(RANGE_LABEL),
      ...Object.values(ANALYSIS_ERROR_MESSAGE),
      ...Object.values(SKIP_REASON_LABEL),
      ...Object.values(ANALYTICS_RANGE_LABEL),
      ...Object.values(INSIGHT_MESSAGE),
      ...Object.values(NO_TREND_MESSAGE),
      ...Object.values(REPORT_TYPE_LABEL),
      ...Object.values(REPORT_TYPE_DESCRIPTION),
      ...Object.values(REPORT_STATUS_LABEL),
      ...Object.values(REPORT_SECTION_LABEL),
      ...Object.values(CSV_DATASET_LABEL),
      ...Object.values(REPORT_STAGE_LABEL),
      ...Object.values(REPORT_ERROR_MESSAGE),
      ...Object.values(FORMAT_DESCRIPTION),
      // Validation and service messages of reports are shown translated in the form and the list.
      ...[...readFileSync(join(SRC, 'modules/reports/schemas.ts'), 'utf8').matchAll(/(?:message|error): '([^']+)'/g)].map((m) => m[1] as string),
      ...[...readFileSync(join(SRC, 'modules/reports/service.ts'), 'utf8').matchAll(/(?:invalid|conflict|unavailable|forbidden|notFound)\('([^']+)'|^\s+[A-Z_]+: '([^']+)',$/gm)].map((m) => (m[1] ?? m[2]) as string),
    ];
    expect(tables.filter((text) => !(text in tr))).toEqual([]);
  });

  it('keep the placeholders and inline tags of the source', () => {
    const broken = Object.entries(tr).filter(([source, target]) => placeholders(source).join() !== placeholders(target).join());
    expect(broken.map(([source]) => source)).toEqual([]);
  });

  it('translate with variables and fall back to English when a string is missing', () => {
    const t = createT('tr');
    expect(t('Sign in')).toBe('Giriş yap');
    expect(t('Created {name}.', { name: 'Atlas' })).toBe('Atlas oluşturuldu.');
    expect(t('A string nobody translated')).toBe('A string nobody translated');
    expect(createT('en')('Created {name}.', { name: 'Atlas' })).toBe('Created Atlas.');
  });

  it('pick the language from Accept-Language and format numbers per locale', () => {
    expect(localeFromAcceptLanguage('tr-TR,tr;q=0.9,en;q=0.8')).toBe('tr');
    expect(localeFromAcceptLanguage('de-DE,de;q=0.9')).toBe('en');
    expect(localeFromAcceptLanguage(null)).toBe('en');
    expect(createFormat('tr').formatInteger(12345)).toBe('12.345');
    expect(createFormat('en').formatInteger(12345)).toBe('12,345');
  });
});
