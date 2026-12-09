'use client';

import { FileText } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useTransition } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { EmptyState } from '@/components/ui/state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useI18n } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import { REPORT_FORMATS, REPORT_STATUSES, REPORT_TYPES, type ReportFormat, type ReportStatus, type ReportType } from '@/modules/reports/schemas';
import { DeleteButton, DownloadButton, RetryButton, ViewLink } from './report-actions';
import { FORMAT_LABEL, REPORT_STAGE_LABEL, REPORT_STATUS_LABEL, REPORT_TYPE_LABEL, STATUS_TONE } from './labels';

export type ReportRow = {
  id: string;
  projectId: string;
  projectName?: string | undefined;
  title: string;
  type: ReportType;
  format: ReportFormat;
  status: ReportStatus;
  progress: number;
  stage: string | null;
  createdAt: string;
  createdBy: string | null;
  error: { code: string; message: string } | null;
  downloadable: boolean;
  canRetry: boolean;
  canDelete: boolean;
};

const ACTIVE: readonly ReportStatus[] = ['PENDING', 'QUEUED', 'GENERATING'];

export function ReportStatusBadge({ status }: { status: ReportStatus }) {
  const { t } = useI18n();
  return (
    <Badge tone={STATUS_TONE[status]} dot>
      {t(REPORT_STATUS_LABEL[status])}
    </Badge>
  );
}

/** While a report is being generated, the server-rendered page is refreshed every few seconds. */
export function useRefreshWhileActive(active: boolean, intervalMs = 3000) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(timer);
  }, [active, intervalMs, router]);
}

const field = 'focus-ring h-(--control-sm) rounded-md border border-border bg-surface px-2 text-label text-fg';

export type ReportFilterValues = { type: string; format: string; status: string; from: string; to: string };

export function ReportFilters({ values }: { values: ReportFilterValues }) {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const go = (changes: Partial<ReportFilterValues>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries({ ...values, ...changes })) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.delete('page');
    const query = next.toString();
    startTransition(() => router.push(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  };
  const select = (label: string, key: 'type' | 'format' | 'status', options: { value: string; label: string }[]) => (
    <label className="flex min-w-0 flex-col gap-1 text-caption text-fg-muted">
      {label}
      <select value={values[key]} onChange={(event) => go({ [key]: event.target.value })} className={field}>
        <option value="">{t('All')}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  );
  const active = Object.values(values).filter(Boolean).length;
  return (
    <div role="search" aria-label={t('Filter reports')} aria-busy={pending} className={cn('flex flex-col gap-2 rounded-lg border border-border bg-surface p-3 transition-opacity', pending && 'opacity-70')}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {select(t('Report type'), 'type', REPORT_TYPES.map((type) => ({ value: type, label: t(REPORT_TYPE_LABEL[type]) })))}
        {select(t('Format'), 'format', REPORT_FORMATS.map((format) => ({ value: format, label: FORMAT_LABEL[format] })))}
        {select(t('Status'), 'status', REPORT_STATUSES.map((status) => ({ value: status, label: t(REPORT_STATUS_LABEL[status]) })))}
        <label className="flex flex-col gap-1 text-caption text-fg-muted">
          {t('Created from')}
          <input type="date" value={values.from} max={values.to || undefined} onChange={(event) => go({ from: event.target.value })} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-caption text-fg-muted">
          {t('Created until')}
          <input type="date" value={values.to} min={values.from || undefined} onChange={(event) => go({ to: event.target.value })} className={field} />
        </label>
      </div>
      {active > 0 ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-caption text-fg-muted">{t('{count} filters applied', { count: active })}</p>
          <Button variant="ghost" size="xs" onClick={() => go({ type: '', format: '', status: '', from: '', to: '' })}>
            {t('Clear filters')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** The reports table. Rows of reports being generated show their stage and progress. */
export function ReportTable({ reports, filtered = false, showProject = false, newHref }: { reports: ReportRow[]; filtered?: boolean; showProject?: boolean; newHref?: string | undefined }) {
  const { t, f } = useI18n();
  useRefreshWhileActive(reports.some((report) => ACTIVE.includes(report.status)));
  const date = new Intl.DateTimeFormat(f.tag, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (reports.length === 0) {
    return (
      <EmptyState
        icon={<FileText />}
        title={filtered ? t('No report matches these filters') : t('No reports yet')}
        description={filtered ? t('Change or clear the filters to see other reports.') : t('Create a report from a completed analysis to share or archive its results.')}
        actions={!filtered && newHref ? <Button asChild variant="primary" size="sm"><Link href={newHref}>{t('New report')}</Link></Button> : undefined}
      />
    );
  }
  return (
    <Table label={t('Reports')} density="compact">
      <TableHeader>
        <TableRow>
          <TableHead>{t('Report')}</TableHead>
          <TableHead>{t('Type')}</TableHead>
          <TableHead>{t('Format')}</TableHead>
          <TableHead>{t('Created by')}</TableHead>
          <TableHead>{t('Created')}</TableHead>
          <TableHead>{t('Status')}</TableHead>
          <TableHead align="right">{t('Actions')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {reports.map((report) => (
          <TableRow key={report.id} data-status={report.status}>
            <TableCell className="max-w-72">
              <Link href={`/projects/${report.projectId}/reports/${report.id}`} className="focus-ring block truncate rounded-xs font-medium text-fg hover:underline">
                {report.title}
              </Link>
              {showProject && report.projectName ? <span className="block truncate text-caption text-fg-subtle">{report.projectName}</span> : null}
            </TableCell>
            <TableCell className="whitespace-nowrap text-fg-muted">{t(REPORT_TYPE_LABEL[report.type])}</TableCell>
            <TableCell><Badge tone="outline" size="sm">{FORMAT_LABEL[report.format]}</Badge></TableCell>
            <TableCell className="whitespace-nowrap text-fg-muted">{report.createdBy ?? t('Deleted user')}</TableCell>
            <TableCell className="numeric whitespace-nowrap text-fg-muted">{date.format(new Date(report.createdAt))}</TableCell>
            <TableCell className="min-w-36">
              <div className="flex flex-col gap-1">
                <ReportStatusBadge status={report.status} />
                {report.status === 'GENERATING' ? (
                  <>
                    <Progress value={report.progress} label={t('Report progress')} />
                    {report.stage ? <span className="text-micro text-fg-subtle">{t(REPORT_STAGE_LABEL[report.stage as keyof typeof REPORT_STAGE_LABEL] ?? report.stage)}</span> : null}
                  </>
                ) : null}
                {report.status === 'FAILED' && report.error ? <span className="text-micro text-danger-text">{t(report.error.message)}</span> : null}
              </div>
            </TableCell>
            <TableCell align="right">
              <div className="flex items-center justify-end gap-1">
                <ViewLink report={report} />
                <DownloadButton report={report} variant="ghost" />
                <RetryButton report={report} />
                <DeleteButton report={report} label={false} />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
