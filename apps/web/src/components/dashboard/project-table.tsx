import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';

import { LANGUAGE_META, type LanguageKey } from '@/components/analysis/meta';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { DashboardData, ProjectState } from '@/modules/dashboard/queries';
import { PROJECTS_PAGE_SIZE } from '@/modules/dashboard/queries';
import { DEFAULT_RANGE, type RangeKey } from '@/modules/dashboard/score';
import { ProjectRowMenu } from '@/components/projects/project-row-menu';
import { getI18n } from '@/lib/i18n/server';

const STATE: Record<ProjectState, { label: string; tone: 'neutral' | 'accent' | 'success' | 'danger' | 'outline' }> = {
  NOT_ANALYZED: { label: 'Pending', tone: 'outline' },
  QUEUED: { label: 'Queued', tone: 'neutral' },
  RUNNING: { label: 'Running', tone: 'accent' },
  ANALYZED: { label: 'Analyzed', tone: 'success' },
  FAILED: { label: 'Analysis failed', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'outline' },
};

const none = <span className="text-fg-subtle">—</span>;

function pageHref(range: RangeKey, page: number): string {
  const params = new URLSearchParams();
  if (range !== DEFAULT_RANGE) params.set('range', range);
  if (page > 1) params.set('page', String(page));
  const query = params.toString();
  return query ? `/dashboard?${query}` : '/dashboard';
}

export async function ProjectTable({ data, canDelete = false }: { data: DashboardData; canDelete?: boolean }) {
  const { t, f } = await getI18n();
  const { formatInteger, formatRelative } = f;
  const { rows, page, pageCount, total } = data.projectPage;
  const from = (page - 1) * PROJECTS_PAGE_SIZE + 1;

  return (
    <div className="flex flex-col gap-3">
      <Table label={t('Projects')} density="comfortable">
        <TableHeader>
          <TableRow>
            <TableHead>{t('Project')}</TableHead>
            <TableHead>{t('Language')}</TableHead>
            <TableHead>{t('Latest analysis')}</TableHead>
            <TableHead align="right">{t('Debt score')}</TableHead>
            <TableHead align="right">{t('Open issues')}</TableHead>
            <TableHead>{t('Status')}</TableHead>
            <TableHead align="right">
              <span className="sr-only">{t('Actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((p) => (
            <TableRow key={p.id}>
              <TableCell>
                <div className="flex min-w-0 flex-col">
                  <Link href={`/projects/${p.id}`} className="focus-ring w-fit max-w-56 truncate rounded-xs text-label text-fg hover:underline">
                    {p.name}
                  </Link>
                  <span className="max-w-56 truncate font-mono text-caption text-fg-subtle">{p.repository ?? t('No repository')}</span>
                </div>
              </TableCell>
              <TableCell className="text-fg-muted">
                {p.primaryLanguage ? (LANGUAGE_META[p.primaryLanguage as LanguageKey]?.label ?? p.primaryLanguage) : <span title={t('Detected by the first analysis')}>{none}</span>}
              </TableCell>
              <TableCell className="whitespace-nowrap text-fg-muted">
                {p.latestAnalysis ? (
                  <>
                    <span className="numeric text-fg">#{p.latestAnalysis.number}</span> · {formatRelative(p.latestAnalysis.at)}
                  </>
                ) : (
                  t('Never')
                )}
              </TableCell>
              <TableCell align="right">{p.score ?? none}</TableCell>
              <TableCell align="right">{p.openIssues !== null ? formatInteger(p.openIssues) : none}</TableCell>
              <TableCell>
                <Badge tone={STATE[p.state].tone} size="sm" dot>
                  {t(STATE[p.state].label)}
                </Badge>
              </TableCell>
              <TableCell align="right">
                <ProjectRowMenu projectId={p.id} projectName={p.name} canDelete={canDelete} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {pageCount > 1 ? (
        <nav aria-label={t('Project pages')} className="flex items-center justify-between gap-3">
          <p className="numeric text-caption text-fg-muted">
            <span className="text-fg">
              {formatInteger(from)}–{formatInteger(from + rows.length - 1)}
            </span>{' '}
            / {formatInteger(total)}
          </p>
          <div className="flex items-center gap-1">
            {page > 1 ? (
              <Button asChild size="sm">
                <Link href={pageHref(data.range.key, page - 1)} scroll={false}>
                  <ChevronLeft aria-hidden /> {t('Previous')}
                </Link>
              </Button>
            ) : (
              <Button size="sm" disabled>
                <ChevronLeft aria-hidden /> {t('Previous')}
              </Button>
            )}
            {page < pageCount ? (
              <Button asChild size="sm">
                <Link href={pageHref(data.range.key, page + 1)} scroll={false}>
                  {t('Next')} <ChevronRight aria-hidden />
                </Link>
              </Button>
            ) : (
              <Button size="sm" disabled>
                {t('Next')} <ChevronRight aria-hidden />
              </Button>
            )}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
