import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => '/projects/p1/analytics',
  useSearchParams: () => new URLSearchParams('range=30d&severity=HIGH'),
}));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: unknown }) => createElement('a', { href }, children as never) }));

import { AnalyticsFilters, type FilterValues } from '@/components/analytics/filters';
import { HotspotPanel } from '@/components/analytics/hotspot-panel';
import { INSIGHT_MESSAGE } from '@/components/analytics/labels';
import { LanguagePanel } from '@/components/analytics/language-panel';
import { TrendChart, type ChartPoint, type ChartSeries } from '@/components/analytics/trend-chart';
import { I18nProvider } from '@/lib/i18n/client';
import type { Locale } from '@/lib/i18n/config';
import { createT } from '@/lib/i18n/translate';
import type { HotspotHistory } from '@/modules/analytics/service';

/*
 * The analytics components, rendered on the server as the page renders them. What is checked is
 * what a reader gets: the numbers of every point in the accessible table, gaps said as "no data"
 * and never as zero, links to the analyses, and the Turkish text. Interactions that need a
 * browser (toggling, loading a file history) are not covered here.
 */

const render = (element: ReactElement, locale: Locale = 'en') => renderToStaticMarkup(createElement(I18nProvider as (props: { locale: Locale; children?: ReactElement }) => ReactElement, { locale }, element));
/** Text of each row of the accessible table of a chart. */
const rows = (html: string) => [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map((match) => [...(match[1] as string).matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/g)].map((cell) => (cell[1] as string).replace(/<[^>]+>/g, '')));

const SERIES: ChartSeries[] = [
  { key: 'score', label: 'Score', color: 'var(--color-chart-1)', kind: 'line' },
  { key: 'issues', label: 'Issues', color: 'var(--color-chart-2)', kind: 'bar', stack: 'a' },
];
const POINTS: ChartPoint[] = [
  { id: 'a1', number: 1, date: '2026-03-01T10:00:00.000Z', href: '/projects/p1/analyses/a1', values: { score: 71, issues: 12 } },
  { id: 'a2', number: 2, date: '2026-03-20T10:00:00.000Z', href: '/projects/p1/analyses/a2', values: { score: null, issues: 0 } },
  { id: 'a3', number: 5, date: '2026-06-02T10:00:00.000Z', values: { score: 84, issues: 1234 } },
];

describe('trend chart', () => {
  it('gives every analysis a row with its own numbers, and says when a value was not measured', () => {
    const html = render(createElement(TrendChart, { points: POINTS, series: SERIES, timeZone: 'UTC', summary: 'Score per analysis.' }));
    expect(html).toContain('role="img" aria-label="Score per analysis."');
    expect(html).toContain('<caption>Score per analysis.</caption>');
    const table = rows(html);
    expect(table[0]).toEqual(['Analysis', 'Date', 'Score', 'Issues']);
    // One row per analysis: the months between #2 and #5 add no rows and no zeros.
    expect(table.slice(1).map((row) => [row[0], row[2], row[3]])).toEqual([['#1', '71', '12'], ['#2', 'No data', '0'], ['#5', '84', '1,234']]);
    expect(html).toContain('<a href="/projects/p1/analyses/a1">#1</a>');
    expect(html).not.toContain('analyses/a3');
  });

  it('formats by unit, shows markers in the legend and renders in Turkish', () => {
    const effort = render(createElement(TrendChart, { points: [{ id: 'a', number: 1, date: '2026-03-01T10:00:00.000Z', values: { minutes: 150 } }], series: [{ key: 'minutes', label: 'Kalan', color: 'var(--color-chart-1)', kind: 'area' }], unit: 'effort', timeZone: 'UTC', summary: 's', markers: [{ id: 'a', label: 'Rules changed' }, { id: 'b', label: 'Rules changed' }] }), 'tr');
    expect(rows(effort)[0]).toEqual(['Analiz', 'Tarih', 'Kalan']);
    expect(rows(effort)[1]?.[2]).toMatch(/2/);
    expect(rows(effort)[1]?.[2]).not.toBe('150');
    // Two markers with one label are named once.
    expect(effort.split('Rules changed').length - 1).toBe(1);
    const percent = render(createElement(TrendChart, { points: [{ id: 'a', number: 1, date: '2026-03-01T10:00:00.000Z', values: { share: 62.5 } }], series: [{ key: 'share', label: 'TypeScript', color: 'var(--color-chart-1)', kind: 'area' }], unit: 'percent', timeZone: 'UTC', summary: 's' }));
    expect(rows(percent)[1]?.[2]).toBe('62.5%');
  });

  it('shows the day of the viewer\'s time zone', () => {
    const point = [{ id: 'a', number: 1, date: '2026-03-01T23:30:00.000Z', values: { score: 1 } }];
    const at = (timeZone: string) => rows(render(createElement(TrendChart, { points: point, series: [SERIES[0] as ChartSeries], timeZone, summary: 's' })))[1]?.[1];
    expect(at('UTC')).toContain('Mar 1');
    expect(at('Europe/Istanbul')).toContain('Mar 2');
  });
});

describe('language panel', () => {
  it('starts with code lines and offers the file count', () => {
    const series: ChartSeries[] = [{ key: 'typescript', label: 'TypeScript', color: 'var(--color-chart-1)', kind: 'area', stack: 'l' }];
    const html = render(createElement(LanguagePanel, { series, timeZone: 'UTC', lines: [{ id: 'a', number: 1, date: '2026-03-01T10:00:00.000Z', values: { typescript: 80 } }], files: [{ id: 'a', number: 1, date: '2026-03-01T10:00:00.000Z', values: { typescript: 40 } }] }));
    expect(html).toMatch(/aria-pressed="true"[^>]*>By code lines/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>By files/);
    expect(rows(html)[1]?.[2]).toBe('80.0%');
    expect(html).toContain('blank and comment-only lines are not counted');
    expect(render(createElement(LanguagePanel, { series, timeZone: 'UTC', lines: [], files: [] }), 'tr')).toContain('Kod satırına göre');
  });
});

describe('analytics filters', () => {
  const option = (value: string, label = value) => ({ value, label });
  const values: FilterValues = { range: '30d', from: '', to: '', branch: 'main', severity: 'HIGH', category: '', language: '', status: '' };
  const props = { defaults: { range: '90d', branch: 'main' }, timeZone: 'Europe/Istanbul', ranges: [option('30d', 'Last 30 days'), option('90d', 'Last 90 days'), option('custom', 'Custom range')], branches: [option('main')], severities: [option('', 'All severities'), option('HIGH', 'High')], categories: [option('', 'All categories')], languages: [option('', 'All languages')], statuses: [option('', 'All statuses')] };

  it('shows the selection of the URL and counts the filters that differ from the default', () => {
    const html = render(createElement(AnalyticsFilters, { ...props, values }));
    expect(html).toMatch(/<option value="30d" selected="">Last 30 days<\/option>/);
    expect(html).toMatch(/<option value="HIGH" selected="">High<\/option>/);
    // Range and severity differ from the default; the default branch does not count.
    expect(html).toContain('2 filters applied');
    expect(html).toContain('Reset filters');
    expect(html).not.toContain('type="date"');
    const untouched = render(createElement(AnalyticsFilters, { ...props, values: { ...values, range: '90d', severity: '' } }));
    expect(untouched).not.toContain('filters applied');
    expect(untouched).not.toContain('Reset filters');
  });

  it('asks for both days of a custom range and names the time zone', () => {
    const html = render(createElement(AnalyticsFilters, { ...props, values: { ...values, range: 'custom', from: '2026-01-01', to: '2026-02-01' } }), 'tr');
    expect(html.match(/type="date"/g)).toHaveLength(2);
    expect(html).toContain('value="2026-01-01"');
    expect(html).toContain('Europe/Istanbul');
    expect(html).toContain('Aralığı uygula');
  });
});

describe('hotspot panel', () => {
  type File = HotspotHistory['files'][number];
  const file = (overrides: Partial<File>): File => ({ filePath: 'src/app.ts', issues: 7, previousIssues: 4, existedBefore: true, movedFrom: null, bySeverity: { CRITICAL: 0, HIGH: 2, MEDIUM: 5, LOW: 0, INFO: 0 }, maxComplexity: 18, totalComplexity: 40, codeLines: 300, firstDetectedAt: '2026-01-05T10:00:00.000Z', lastDetectedAt: '2026-03-01T10:00:00.000Z', analysesWithIssues: 3, ...overrides });
  const severityLabels = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low', INFO: 'Info' };
  const panel = (files: File[], hasPrevious = true, locale: Locale = 'en') => render(createElement(HotspotPanel, { projectId: 'p1', files, query: 'range=all', timeZone: 'UTC', severityLabels, hasPrevious }), locale);

  it('lists the files with their counts and keeps an unknown previous count apart from zero', () => {
    const html = panel([file({}), file({ filePath: 'src/new.ts', issues: 1, previousIssues: null, existedBefore: false, maxComplexity: null }), file({ filePath: 'src/clean.ts', previousIssues: 0 })]);
    const body = rows(html).slice(1);
    expect(body.map((row) => [row[1], row[2], row[4]])).toEqual([['7', '4', '18'], ['1', '—', '—'], ['7', '0', '18']]);
    expect(html).toContain('title="No file at this path in the previous analysis"');
    // Only the severities that occur are shown.
    expect(html).toContain('<span class="sr-only">High</span>');
    expect(html).not.toContain('<span class="sr-only">Critical</span>');
    expect(html).toContain('Choose a file to see how it changed');
    expect(panel([file({ previousIssues: null })], false)).toContain('title="There is no previous analysis"');
  });

  it('names the earlier path of a moved file and explains when a move is followed', () => {
    const html = panel([file({ filePath: 'src/lib/util.ts', movedFrom: { path: 'src/util.ts', match: 'CONTENT' } })]);
    expect(html).toContain('Moved from src/util.ts');
    expect(html).toContain('only when it can be verified');
    expect(panel([file({})])).not.toContain('Moved from');
    expect(panel([file({ movedFrom: { path: 'src/util.ts', match: 'STRUCTURE' } })], true, 'tr')).toContain('src/util.ts konumundan taşındı');
  });
});

describe('insight sentences', () => {
  it('fill their values in both languages and leave no placeholder behind', () => {
    const values = { points: '5', from: '70', to: '75', count: '3', effort: '2 h', analyses: '4', score: '90', number: '2', current: '75' };
    for (const locale of ['en', 'tr'] as const) {
      const t = createT(locale);
      for (const [type, message] of Object.entries(INSIGHT_MESSAGE)) expect(t(message, values), `${locale} ${type}`).not.toMatch(/[{}]/);
    }
    expect(createT('tr')(INSIGHT_MESSAGE.RANGE_ISSUES_REMOVED, values)).not.toBe(createT('en')(INSIGHT_MESSAGE.RANGE_ISSUES_REMOVED, values));
  });
});
