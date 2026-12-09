import { CircleCheck, CircleX, FileText, Loader } from 'lucide-react';
import Link from 'next/link';

import { StatTile } from '@/components/app/stat-tile';
import { FormAlert } from '@/components/auth/form-parts';
import { ReportFilters, ReportTable } from '@/components/reports/report-list';
import { Button } from '@/components/ui/button';
import { getI18n } from '@/lib/i18n/server';
import { listReports } from '@/modules/reports/service';
import { loadProject } from '../load';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Reports') };
}

type Search = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : '');

export default async function ProjectReportsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Search> }) {
  const { projectId } = await params;
  const search = await searchParams;
  const { ctx, project } = await loadProject(projectId);
  const { t, f } = await getI18n();
  const data = await listReports(ctx.tenant, project.id, { type: one(search.type), format: one(search.format), status: one(search.status), from: one(search.from), to: one(search.to), page: one(search.page) || '1' });
  const values = { type: data.filters.type ?? '', format: data.filters.format ?? '', status: data.filters.status ?? '', from: data.filters.from ?? '', to: data.filters.to ?? '' };
  const filtered = Object.values(values).some(Boolean);
  const base = `/projects/${project.id}/reports`;
  const pageHref = (page: number) => {
    const query = new URLSearchParams(Object.entries({ ...values, page: page > 1 ? String(page) : '' }).filter(([, value]) => value));
    return query.size > 0 ? `${base}?${query.toString()}` : base;
  };
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const recent = data.reports.find((report) => report.status === 'COMPLETED');

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-heading text-fg">{t('Reports')}</h2>
          <p className="text-label text-fg-muted">{t('PDF, CSV and JSON exports of this project’s analyses. Files are generated on the server and kept for a limited time.')}</p>
        </div>
        <Button asChild variant="primary">
          <Link href={`${base}/new`}>{t('New report')}</Link>
        </Button>
      </div>
      {!data.storage ? <FormAlert tone="warning">{t('Report storage is not configured on this server. Reports cannot be generated until an administrator sets it up.')}</FormAlert> : null}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label={t('Total reports')} value={f.formatInteger(data.stats.total)} icon={<FileText />} tone="violet" />
        <StatTile label={t('Completed')} value={f.formatInteger(data.stats.completed)} icon={<CircleCheck />} tone="green" hint={data.stats.expired > 0 ? t('{count} expired', { count: f.formatInteger(data.stats.expired) }) : undefined} />
        <StatTile label={t('In progress')} value={f.formatInteger(data.stats.generating)} icon={<Loader />} tone="yellow" />
        <StatTile label={t('Failed')} value={f.formatInteger(data.stats.failed)} icon={<CircleX />} tone="orange" />
      </dl>
      {recent && !filtered ? (
        <p className="text-label text-fg-muted">
          {t('Most recent completed report:')}{' '}
          <Link className="focus-ring rounded-xs text-accent-text hover:underline" href={`${base}/${recent.id}`}>
            {recent.title}
          </Link>
        </p>
      ) : null}
      <ReportFilters values={values} />
      <ReportTable reports={data.reports} filtered={filtered} newHref={`${base}/new`} />
      {pages > 1 ? (
        <nav aria-label={t('Pagination')} className="flex items-center justify-between gap-3 text-label text-fg-muted">
          <span>{t('Page {page} of {count}', { page: data.page, count: pages })}</span>
          <div className="flex gap-2">
            {data.page > 1 ? <Button asChild size="sm"><Link href={pageHref(data.page - 1)}>{t('Previous')}</Link></Button> : null}
            {data.page < pages ? <Button asChild size="sm"><Link href={pageHref(data.page + 1)}>{t('Next')}</Link></Button> : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
