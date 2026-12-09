'use client';

import { Clock, FileWarning, Hourglass } from 'lucide-react';
import Link from 'next/link';

import { CATEGORY_LABEL, SEVERITY_META } from '@/components/analysis/meta';
import { ANALYTICS_RANGE_LABEL } from '@/components/analytics/labels';
import { FormAlert } from '@/components/auth/form-parts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { EmptyState } from '@/components/ui/state';
import { useI18n } from '@/lib/i18n/client';
import type { ReportDetail } from '@/modules/reports/service';
import { DeleteButton, DownloadButton, RetryButton } from './report-actions';
import { ReportStatusBadge, useRefreshWhileActive } from './report-list';
import { CSV_DATASET_LABEL, FORMAT_LABEL, formatBytes, REPORT_SECTION_LABEL, REPORT_STAGE_LABEL, REPORT_TYPE_LABEL } from './labels';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-border-subtle py-2 last:border-b-0 sm:flex-row sm:gap-4">
      <dt className="text-caption text-fg-muted sm:w-48 sm:shrink-0">{label}</dt>
      <dd className="min-w-0 text-label break-words text-fg">{children}</dd>
    </div>
  );
}

/** Status, request and content of one report. Refreshes itself while the report is generated. */
export function ReportDetailView({ report }: { report: ReportDetail }) {
  const { t, f } = useI18n();
  const active = report.status === 'QUEUED' || report.status === 'PENDING' || report.status === 'GENERATING';
  useRefreshWhileActive(active, 2000);
  const date = new Intl.DateTimeFormat(f.tag, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const when = (value: string | null) => (value ? date.format(new Date(value)) : '—');
  const p = report.parameters;
  const list = `/projects/${report.projectId}/reports`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Link href={list} className="focus-ring w-fit rounded-xs text-caption text-fg-muted hover:text-fg">← {t('Reports')}</Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="text-heading break-words text-fg">{report.title}</h2>
            <div className="flex flex-wrap items-center gap-2 text-label text-fg-muted">
              <ReportStatusBadge status={report.status} />
              <span>{t(REPORT_TYPE_LABEL[report.type])}</span>
              <span aria-hidden>·</span>
              <span>{FORMAT_LABEL[report.format]}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <DownloadButton report={report} variant="primary" size="md" />
            <RetryButton report={report} size="md" />
            <DeleteButton report={report} size="md" afterDelete={list} />
          </div>
        </div>
      </div>

      {active ? (
        <Card>
          <CardContent className="flex flex-col gap-2 py-4">
            <div className="flex items-center gap-2 text-label text-fg">
              <Hourglass className="size-4 text-fg-muted" aria-hidden />
              {report.status === 'GENERATING' ? t(REPORT_STAGE_LABEL[report.stage as keyof typeof REPORT_STAGE_LABEL] ?? 'Generating') : report.status === 'PENDING' ? t('Waiting to retry after a temporary error (attempt {attempt} of {max}).', { attempt: report.attempts, max: report.maxAttempts }) : t('Waiting for a free report runner.')}
            </div>
            <Progress value={report.status === 'GENERATING' ? report.progress : undefined} label={t('Report progress')} />
            <p className="text-caption text-fg-subtle">{t('This page updates by itself. The download is available when the report is completed.')}</p>
          </CardContent>
        </Card>
      ) : null}
      {report.status === 'FAILED' ? (
        <FormAlert tone="danger" title={t('The report could not be generated')}>
          {t(report.error?.message ?? 'The report could not be generated.')} {report.canRetry ? t('You can retry it with the same settings.') : null}
        </FormAlert>
      ) : null}
      {report.status === 'EXPIRED' ? (
        <Card>
          <EmptyState icon={<Clock />} title={t('This report has expired')} description={t('Its file was deleted after the retention period. Create the report again to get a current file.')} />
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle>{t('Content')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 pb-4">
            {report.summary ? (
              <>
                {report.summary.kpis.length > 0 ? (
                  <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {report.summary.kpis.map((kpi) => (
                      <div key={kpi.label} className="flex min-w-0 flex-col gap-0.5 rounded-md border border-border-subtle bg-surface-sunken/50 px-3 py-2">
                        <dt className="text-caption text-fg-muted">{kpi.label}</dt>
                        <dd className="numeric text-subheading text-fg">{kpi.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                <div>
                  <h3 className="mb-1 text-label font-medium text-fg">{t('Sections')}</h3>
                  <ol className="list-decimal pl-5 text-label text-fg-muted">
                    {report.summary.sections.map((section) => <li key={section.id}>{section.title}</li>)}
                  </ol>
                </div>
                {report.summary.rows !== undefined ? <p className="text-label text-fg-muted">{t('{count} data rows', { count: f.formatInteger(report.summary.rows) })}</p> : null}
                {report.summary.pages !== undefined ? <p className="text-label text-fg-muted">{t('{count} pages', { count: f.formatInteger(report.summary.pages) })}</p> : null}
              </>
            ) : (
              <EmptyState icon={<FileWarning />} title={active ? t('Not generated yet') : t('No content')} description={active ? t('The content summary appears when the report is completed.') : t('This report has no generated file.')} />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('Details')}</CardTitle>
          </CardHeader>
          <CardContent className="pb-4">
            <dl>
              <Row label={t('Project')}>{report.project.name}</Row>
              <Row label={t('Created by')}>{report.createdBy ?? t('Deleted user')}</Row>
              <Row label={t('Created')}>{when(report.createdAt)}</Row>
              <Row label={t('Completed')}>{when(report.completedAt)}</Row>
              <Row label={t('Available until')}>{when(report.expiresAt)}</Row>
              <Row label={t('File size')}>{formatBytes(report.fileSize, f.tag)}</Row>
              {report.fileName ? <Row label={t('File name')}><span className="font-mono text-caption">{report.fileName}</span></Row> : null}
              {report.checksum ? <Row label={t('SHA-256')}><span className="font-mono text-micro break-all">{report.checksum}</span></Row> : null}
              <Row label={t('Source analyses')}>
                {report.sources.length === 0 ? '—' : report.sources.map((source) => (source.exists ? <Link key={source.id} className="mr-2 text-accent-text hover:underline" href={`/projects/${report.projectId}/analyses/${source.id}`}>#{source.number}</Link> : <span key={source.id} className="mr-2 text-fg-subtle">{t('deleted analysis')}</span>))}
              </Row>
              <Row label={t('Branch')}>{p.branch ?? '—'}</Row>
              {p.range ? <Row label={t('Date range')}>{p.range === 'custom' ? `${p.from ?? ''} – ${p.to ?? ''}` : t(ANALYTICS_RANGE_LABEL[p.range])}</Row> : null}
              {report.methodologyVersion !== null ? <Row label={t('Score methodology')}>v{report.methodologyVersion}</Row> : null}
              {p.severities.length + p.categories.length > 0 ? <Row label={t('Filters')}>{[...p.severities.map((value) => t(SEVERITY_META[value].label)), ...p.categories.map((value) => t(CATEGORY_LABEL[value]))].join(', ')}</Row> : null}
              {p.sections.length > 0 ? <Row label={t('Sections')}>{p.sections.map((section) => t(REPORT_SECTION_LABEL[section] ?? section)).join(', ')}</Row> : null}
              {p.csvDataset ? <Row label={t('Table')}>{t(CSV_DATASET_LABEL[p.csvDataset])}</Row> : null}
              <Row label={t('Language')}>{p.locale === 'tr' ? 'Türkçe' : 'English'}</Row>
            </dl>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
