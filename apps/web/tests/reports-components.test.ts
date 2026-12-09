import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }),
  usePathname: () => '/projects/p1/reports',
  useSearchParams: () => new URLSearchParams('format=CSV'),
}));
vi.mock('next/link', () => ({ default: ({ href, children, className }: { href: string; children: unknown; className?: string }) => createElement('a', { href, className }, children as never) }));

import { NewReportForm } from '@/components/reports/new-report-form';
import { ReportDetailView } from '@/components/reports/report-detail';
import { ReportFilters, ReportTable, type ReportRow } from '@/components/reports/report-list';
import { I18nProvider } from '@/lib/i18n/client';
import type { Locale } from '@/lib/i18n/config';
import type { ReportDetail, ReportFormOptions } from '@/modules/reports/service';

/*
 * The report components, rendered on the server as the pages render them: empty, active,
 * completed, failed and expired reports, the filters, and the form's choices. Clicks (download,
 * delete, polling) need a browser and are covered by the API tests behind them.
 */

const render = (element: ReactElement, locale: Locale = 'en') => renderToStaticMarkup(createElement(I18nProvider as (props: { locale: Locale; children?: ReactElement }) => ReactElement, { locale }, element));
const buttons = (html: string) => [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map((match) => ({ disabled: /\sdisabled=""/.test(match[1] as string), text: (match[2] as string).replace(/<[^>]+>/g, '') }));

const row = (overrides: Partial<ReportRow>): ReportRow => ({ id: 'r1', projectId: 'p1', title: 'Weekly <b>report</b>', type: 'ANALYSIS', format: 'PDF', status: 'COMPLETED', progress: 100, stage: null, createdAt: '2026-12-01T10:00:00.000Z', createdBy: 'Ada', error: null, downloadable: true, canRetry: false, canDelete: true, ...overrides });

describe('report list', () => {
  it('shows an empty state, with the action when nothing was filtered', () => {
    expect(render(createElement(ReportTable, { reports: [], newHref: '/projects/p1/reports/new' }))).toContain('No reports yet');
    expect(render(createElement(ReportTable, { reports: [], newHref: '/projects/p1/reports/new' }))).toContain('href="/projects/p1/reports/new"');
    const filtered = render(createElement(ReportTable, { reports: [], filtered: true }));
    expect(filtered).toContain('No report matches these filters');
    expect(filtered).not.toContain('/reports/new');
  });

  it('enables the download of completed reports only', () => {
    const html = render(createElement(ReportTable, { reports: [row({ id: 'done' }), row({ id: 'busy', status: 'GENERATING', progress: 50, stage: 'RENDERING', downloadable: false }), row({ id: 'queued', status: 'QUEUED', progress: 0, downloadable: false }), row({ id: 'old', status: 'EXPIRED', downloadable: false })] }));
    const downloads = buttons(html).filter((button) => button.text === 'Download');
    expect(downloads.map((button) => button.disabled)).toEqual([false, true, true, true]);
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain('Building the file');
    expect(html).toContain('Queued');
    expect(html).toContain('Expired');
  });

  it('shows the failure and the retry of failed reports', () => {
    const html = render(createElement(ReportTable, { reports: [row({ status: 'FAILED', downloadable: false, canRetry: true, error: { code: 'TIMED_OUT', message: 'Generating the report took too long.' } })] }));
    expect(html).toContain('Generating the report took too long.');
    expect(buttons(html).map((button) => button.text)).toContain('Retry');
  });

  it('offers delete only when allowed', () => {
    expect(render(createElement(ReportTable, { reports: [row({ canDelete: true })] }))).toContain('aria-label="Delete"');
    expect(render(createElement(ReportTable, { reports: [row({ canDelete: false })] }))).not.toContain('aria-label="Delete"');
  });

  it('escapes titles and speaks Turkish', () => {
    const html = render(createElement(ReportTable, { reports: [row({ status: 'PENDING', downloadable: false })] }), 'tr');
    expect(html).toContain('Weekly &lt;b&gt;report&lt;/b&gt;');
    expect(html).toContain('Yeniden deneme bekleniyor');
    expect(html).toContain('Analiz raporu');
    expect(html).toContain('İndir');
  });

  it('renders the filters with their current values', () => {
    const html = render(createElement(ReportFilters, { values: { type: '', format: 'CSV', status: 'FAILED', from: '2026-12-01', to: '' } }));
    expect(html).toMatch(/<option value="CSV" selected="">CSV<\/option>/);
    expect(html).toMatch(/<option value="FAILED" selected="">Failed<\/option>/);
    expect(html).toContain('value="2026-12-01"');
    expect(html).toContain('3 filters applied');
  });
});

const detail = (overrides: Partial<ReportDetail>): ReportDetail =>
  ({
    ...row({}),
    fileSize: 86_016,
    error: null,
    attempts: 1,
    maxAttempts: 3,
    completedAt: '2026-12-01T10:01:00.000Z',
    expiresAt: '2026-12-31T10:01:00.000Z',
    project: { id: 'p1', name: 'Alpha' },
    parameters: { analysisId: 'a1', baseAnalysisId: null, branch: 'main', range: null, from: null, to: null, timeZone: 'UTC', severities: ['HIGH'], categories: [], sections: [], issueScope: 'UNRESOLVED', csvDataset: null, delimiter: 'COMMA', locale: 'en' },
    sources: [{ id: 'a1', number: 7, branch: 'main', finishedAt: '2026-12-01T09:00:00.000Z', exists: true }],
    methodologyVersion: 2,
    summary: { sections: [{ id: 'overview', title: 'Overview' }, { id: 'findings', title: 'Main findings' }], kpis: [{ label: 'Technical Debt Score', value: '84 / 100' }], meta: [], pages: 6 },
    checksum: 'a'.repeat(64),
    fileName: 'weekly-report-2026-12-01.pdf',
    startedAt: '2026-12-01T10:00:10.000Z',
    ...overrides,
  }) as ReportDetail;

describe('report detail', () => {
  it('shows a completed report with its content and file', () => {
    const html = render(createElement(ReportDetailView, { report: detail({}) }));
    expect(html).toContain('84 / 100');
    expect(html).toContain('Main findings');
    expect(html).toContain('6 pages');
    expect(html).toContain('84 KB');
    expect(html).toContain('href="/projects/p1/analyses/a1"');
    expect(buttons(html).find((button) => button.text === 'Download')?.disabled).toBe(false);
  });

  it('shows progress while generating, with the download disabled', () => {
    const html = render(createElement(ReportDetailView, { report: detail({ status: 'GENERATING', progress: 50, stage: 'COLLECTING', downloadable: false, summary: null, completedAt: null, fileSize: null }) }));
    expect(html).toContain('Reading the analysis data');
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain('Not generated yet');
    expect(buttons(html).find((button) => button.text === 'Download')?.disabled).toBe(true);
  });

  it('shows a queued report as waiting, and a retry wait with its attempt', () => {
    expect(render(createElement(ReportDetailView, { report: detail({ status: 'QUEUED', downloadable: false, summary: null }) }))).toContain('Waiting for a free report runner.');
    expect(render(createElement(ReportDetailView, { report: detail({ status: 'PENDING', attempts: 2, downloadable: false, summary: null }) }))).toContain('attempt 2 of 3');
  });

  it('shows the failure, the retry and the expiry', () => {
    const failed = render(createElement(ReportDetailView, { report: detail({ status: 'FAILED', downloadable: false, canRetry: true, summary: null, error: { code: 'NO_DATA', message: 'There is no completed analysis to report on.' } }) }));
    expect(failed).toContain('There is no completed analysis to report on.');
    expect(buttons(failed).map((button) => button.text)).toContain('Retry');
    const expired = render(createElement(ReportDetailView, { report: detail({ status: 'EXPIRED', downloadable: false }) }), 'tr');
    expect(expired).toContain('Bu raporun süresi doldu');
    expect(buttons(expired).find((button) => button.text === 'İndir')?.disabled).toBe(true);
  });
});

const options: ReportFormOptions = {
  project: { id: 'p1', name: 'Alpha' },
  defaultBranch: 'main',
  branches: ['main'],
  analyses: [
    { id: 'a2', number: 2, branch: 'main', commitSha: 'abc1234', finishedAt: '2026-12-02T10:00:00.000Z', scored: true, score: 80, methodologyVersion: 2 },
    { id: 'a1', number: 1, branch: 'main', commitSha: 'def5678', finishedAt: '2026-12-01T10:00:00.000Z', scored: true, score: 75, methodologyVersion: 2 },
  ],
  storage: true,
  canCreate: true,
};

describe('new report form', () => {
  it('offers every report type and the formats of the selected one', () => {
    const html = render(createElement(NewReportForm, { options }));
    for (const label of ['Analysis report', 'Executive summary', 'Technical debt report', 'Historical analytics report', 'Remediation progress report', 'Comparison report']) expect(html).toContain(label);
    expect([...html.matchAll(/name="format"(?: checked="")? value="(\w+)"/g)].map((match) => match[1])).toEqual(['PDF', 'CSV', 'JSON']);
    expect(html).toContain('#2 · main · abc1234');
    expect(html).toContain('Generate report');
  });

  it('explains that there is nothing to report on without analyses', () => {
    expect(render(createElement(NewReportForm, { options: { ...options, analyses: [], branches: [] } }))).toContain('No completed analysis yet');
  });

  it('cannot generate when storage is not configured', () => {
    const html = render(createElement(NewReportForm, { options: { ...options, storage: false } }));
    expect(html).toContain('Report storage is not configured');
    expect(buttons(html).find((button) => button.text === 'Generate report')?.disabled).toBe(true);
  });
});
