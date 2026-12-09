import { SEVERITIES, type Severity } from '@cdr/shared/domain';
import { ArrowUpRight, Bug } from 'lucide-react';
import Link from 'next/link';

import { EngineStatusNotice } from '@/components/app/engine-status';
import { PageHeader } from '@/components/app/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CATEGORY_LABEL, SEVERITY_META } from '@/components/analysis/meta';
import { IssueFilters, issuesHref } from '@/components/issues/issue-filters';
import { listIssueProjects, listOpenIssues, type IssueProjectSummary } from '@/modules/analysis/queries';
import { getAppContext } from '@/server/auth/session';
import { localizeIssueText } from '@/lib/i18n/issue-text';
import { getI18n } from '@/lib/i18n/server';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Issues') };
}

const SEVERITY_TONE = { CRITICAL: 'danger', HIGH: 'danger', MEDIUM: 'warning', LOW: 'neutral', INFO: 'outline' } as const;
/** The list shows at most this many issues; the project's issue explorer has all of them. */
const LIST_LIMIT = 100;

export default async function IssuesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const severity = typeof params.severity === 'string' && (SEVERITIES as readonly string[]).includes(params.severity) ? (params.severity as Severity) : undefined;
  const requestedProject = typeof params.project === 'string' ? params.project.slice(0, 64) : undefined;
  const { tenant } = await getAppContext();
  const { t, f, locale } = await getI18n();
  const projects = await listIssueProjects(tenant);
  // Unknown, archived or foreign projects are not selectable; they show an empty list instead.
  const project: IssueProjectSummary | undefined = projects.find((p) => p.id === requestedProject);
  const projectId = requestedProject;
  const issues = await listOpenIssues(tenant, { severity, projectId, take: LIST_LIMIT });
  const totalOpen = projects.reduce((sum, p) => sum + p.open, 0);
  const shownTotal = project ? (severity ? project.bySeverity[severity] : project.open) : null;

  return (
    <>
      <PageHeader title={t('Issues')} description={t('Open findings from the latest analyses, most severe first.')} />
      <EngineStatusNotice />

      <IssueFilters
        projects={projects.map((p) => ({ id: p.id, name: p.name, open: p.open, critical: p.bySeverity.CRITICAL, analyzed: p.analysis !== null }))}
        projectId={project?.id}
        severity={severity}
        totalOpen={totalOpen}
      />

      {project ? (
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-caption text-fg-muted">
            <span>
              {project.analysis
                ? t('{count} open issues in analysis #{number}', { count: f.formatInteger(project.open), number: project.analysis.number })
                : t('This project has no completed analysis yet.')}
            </span>
            {SEVERITIES.filter((s) => project.bySeverity[s] > 0).map((s) => (
              <Badge key={s} tone={SEVERITY_TONE[s]} size="sm">
                {t(SEVERITY_META[s].label)} · {f.formatInteger(project.bySeverity[s])}
              </Badge>
            ))}
          </div>
          <div className="flex shrink-0 gap-2">
            {project.analysis ? (
              <Button asChild size="sm" variant="secondary">
                <Link href={`/projects/${project.id}/analyses/${project.analysis.id}?tab=issues`}>
                  {t('Open issue explorer')} <ArrowUpRight aria-hidden />
                </Link>
              </Button>
            ) : null}
            <Button asChild size="sm" variant="ghost">
              <Link href={`/projects/${project.id}`}>{t('View project')}</Link>
            </Button>
          </div>
        </div>
      ) : null}

      <Card className="overflow-hidden">
        {issues.length === 0 ? (
          <EmptyState
            size="page"
            icon={<Bug />}
            title={severity || requestedProject ? t('No matching open issues') : t('No open issues')}
            description={
              requestedProject && !project
                ? t('This project was not found, or it is archived.')
                : severity || requestedProject
                  ? t('Nothing unresolved matches these filters in the latest analyses.')
                  : t('Issues are produced by analyses. There are none in this organization yet.')
            }
          />
        ) : (
          <Table label={project ? t('Open issues of {project}', { project: project.name }) : t('Open issues')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Issue')}</TableHead>
                <TableHead>{t('Severity')}</TableHead>
                <TableHead>{t('Category')}</TableHead>
                {project ? null : <TableHead>{t('Project')}</TableHead>}
                <TableHead align="right">{t('Effort')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {issues.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    <div className="flex min-w-0 flex-col py-1">
                      <Link href={`/issues/${i.id}`} className="focus-ring w-fit max-w-full truncate rounded-xs text-label text-fg hover:underline">
                        {localizeIssueText(locale, i.title)}
                      </Link>
                      <span className="truncate font-mono text-caption text-fg-subtle">
                        {i.filePath}
                        :{i.startLine}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge tone={SEVERITY_TONE[i.severity]} size="sm">
                      {t(SEVERITY_META[i.severity].label)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-fg-muted">{t(CATEGORY_LABEL[i.category])}</TableCell>
                  {project ? null : (
                    <TableCell>
                      <Link href={issuesHref(i.project.id, severity)} className="focus-ring rounded-xs text-fg-muted hover:text-fg hover:underline">
                        {i.project.name}
                      </Link>
                    </TableCell>
                  )}
                  <TableCell align="right">{f.formatEffort(i.effortMinutes)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {issues.length === LIST_LIMIT ? (
        <p className="mt-3 text-caption text-fg-subtle">
          {shownTotal !== null
            ? t('Showing the {shown} most severe of {total} issues. The issue explorer lists all of them.', { shown: f.formatInteger(LIST_LIMIT), total: f.formatInteger(shownTotal) })
            : t('Showing the {shown} most severe issues. Choose a project to see its issues.', { shown: f.formatInteger(LIST_LIMIT) })}
        </p>
      ) : null}
    </>
  );
}
