import { Activity, Bug, CircleCheck, FolderGit2, LineChart, Lock, Plus } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { PageHeader } from '@/components/app/page-header';
import { AnalysisActivityCards } from '@/components/dashboard/analysis-activity';
import { ComplexityCard } from '@/components/dashboard/complexity-card';
import { DebtTrendChart } from '@/components/dashboard/debt-trend-chart';
import { KpiCards } from '@/components/dashboard/kpi-cards';
import { LatestProjectCard } from '@/components/dashboard/latest-project';
import { PanelEmpty } from '@/components/dashboard/panel-empty';
import { ProjectTable } from '@/components/dashboard/project-table';
import { QuickActions } from '@/components/dashboard/quick-actions';
import { RangeTabs } from '@/components/dashboard/range-tabs';
import { RecentAnalysesTable, RecentIssuesTable } from '@/components/dashboard/recent-tables';
import { RefreshButton } from '@/components/dashboard/refresh-button';
import { SeverityDistribution } from '@/components/dashboard/severity-distribution';
import { Today } from '@/components/dashboard/today';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import { getDashboardData, type DashboardData } from '@/modules/dashboard/queries';
import { parseRange, RANGE_LABEL } from '@/modules/dashboard/score';
import { getAppContext } from '@/server/auth/session';
import { can } from '@/server/authz/permissions';
import { AppError } from '@/server/errors';
import { getI18n } from '@/lib/i18n/server';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Overview') };
}

function Panel({ title, description, action, className, children }: { title: string; description?: string; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <Card className={cn('min-w-0', className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
        {action ? <CardAction>{action}</CardAction> : null}
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">{children}</CardContent>
    </Card>
  );
}

const pill = (href: string, label: string) => (
  <Button asChild size="xs">
    <Link href={href}>{label}</Link>
  </Button>
);


type LoadResult = { ok: true; data: DashboardData } | { ok: false; reason: 'forbidden' | 'unavailable' };

/** Loads the dashboard, turning failures into states the page can explain. Details go to the server log only. */
async function load(tenant: Parameters<typeof getDashboardData>[0], options: Parameters<typeof getDashboardData>[1]): Promise<LoadResult> {
  try {
    return { ok: true, data: await getDashboardData(tenant, options) };
  } catch (error) {
    if (error instanceof AppError && error.code === 'FORBIDDEN') return { ok: false, reason: 'forbidden' };
    console.error('[dashboard] failed to load', error);
    return { ok: false, reason: 'unavailable' };
  }
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const rangeKey = parseRange(params.range);
  const page = typeof params.page === 'string' ? Number.parseInt(params.page, 10) || 1 : 1;
  const ctx = await getAppContext();
  const { t, f } = await getI18n();
  const createProject = (
    <Button asChild size="sm" variant="primary">
      <Link href="/projects/new">{t('Create project')}</Link>
    </Button>
  );
  const result = await load(ctx.tenant, { range: rangeKey, page });

  const header = (
    <PageHeader
      title={t('Overview')}
      description={
        <>
          <span className="text-fg">{ctx.organization.name}</span> · <Today />
        </>
      }
      actions={
        <>
          <RangeTabs active={rangeKey} />
          <RefreshButton />
          <Button asChild variant="primary">
            <Link href="/projects/new">
              <Plus /> {t('New project')}
            </Link>
          </Button>
        </>
      }
    />
  );

  if (!result.ok) {
    return (
      <>
        {header}
        <Card>
          {result.reason === 'forbidden' ? (
            <ErrorState
              size="page"
              title={t('You do not have access to this overview')}
              description={t('Your role in {organization} does not include project data. Ask an owner or admin of the organization for access.', { organization: ctx.organization.name })}
              actions={
                <Button asChild>
                  <Link href="/settings/organization">
                    <Lock aria-hidden /> {t('View organization')}
                  </Link>
                </Button>
              }
            />
          ) : (
            <ErrorState
              size="page"
              title={t('The overview could not be loaded')}
              description={t('The database did not answer this request. Nothing was changed. Try again in a moment.')}
              actions={<RefreshButton label="Try again" variant="primary" />}
            />
          )}
        </Card>
      </>
    );
  }

  const data = result.data;
  const { current, projects, hasCompletedAnalysis, range } = data;
  const rangeLabel = t(RANGE_LABEL[range.key]);
  const rangeLower = rangeLabel.toLocaleLowerCase(f.tag);
  const previousLabel = range.days === null ? null : t('Previous {days} days', { days: range.days });
  const noAnalysis = (
    <PanelEmpty
      icon={<Activity />}
      title={t('No debt findings yet')}
      description={t('Scores and issues appear here once an analysis completes. Nothing is shown instead of estimated figures.')}
      action={pill('/analyses', t('View analyses'))}
    />
  );

  return (
    <>
      {header}
      <div className="flex flex-col gap-3">
        <KpiCards data={data} />
        {data.latestProject ? <LatestProjectCard latest={data.latestProject} /> : null}
        <AnalysisActivityCards activity={data.activity} />

        {projects.total === 0 ? (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <Panel title={t('Get started')} className="lg:col-span-8">
              <PanelEmpty
                className="min-h-64"
                icon={<FolderGit2 />}
                title={t('No projects yet')}
                description={
                  <ol className="mx-auto flex max-w-md list-decimal flex-col gap-1.5 pl-5 text-left">
                    <li>{t('Create a project in {organization}.', { organization: ctx.organization.name })}</li>
                    <li>{t('Connect a GitHub repository or add a public https URL.')}</li>
                    <li>{t('Run the analysis. Scores and issues appear here when it finishes.')}</li>
                  </ol>
                }
                action={createProject}
              />
            </Panel>
            <Panel title={t('Quick actions')} className="lg:col-span-4">
              <QuickActions />
            </Panel>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <Panel title={t('Technical debt trend')} description={`${t('Technical Debt Score')}, ${rangeLower}`} action={pill('/history', t('History'))} className="lg:col-span-8">
              {data.trend.length > 0 ? (
                <DebtTrendChart points={data.trend} previousLabel={previousLabel} />
              ) : hasCompletedAnalysis ? (
                <PanelEmpty
                  icon={<LineChart />}
                  title={t('No historical data')}
                  description={t('Completed analyses did not report lines of code, so no score could be calculated for this period.')}
                  action={pill('/analyses', t('View analyses'))}
                />
              ) : (
                noAnalysis
              )}
            </Panel>

            <Panel title={t('Issue distribution')} description={t('Unresolved issues by severity')} action={pill('/issues', t('All issues'))} className="lg:col-span-4">
              {!hasCompletedAnalysis ? (
                noAnalysis
              ) : current.totalIssues === 0 ? (
                <PanelEmpty icon={<CircleCheck />} title={t('No unresolved issues')} description={t('The latest analysis of every project reported nothing open.')} action={pill('/analyses', t('View analyses'))} />
              ) : (
                <SeverityDistribution counts={current.counts} />
              )}
            </Panel>

            <Panel title={t('Projects')} description={t('{analyzed} analyzed · {pending} pending', { analyzed: projects.analyzed, pending: projects.pending })} action={pill('/projects', t('View all'))} className="lg:col-span-8">
              <ProjectTable data={data} canDelete={can(ctx.tenant.role, 'project:delete')} />
            </Panel>

            <Panel title={t('Quick actions')} className="lg:col-span-4">
              <QuickActions />
            </Panel>

            <Panel title={t('Recent analyses')} description={rangeLabel} action={pill('/analyses', t('View all'))} className="lg:col-span-7">
              {data.recentAnalyses.length > 0 ? (
                <RecentAnalysesTable analyses={data.recentAnalyses} />
              ) : (
                <PanelEmpty
                  icon={<Activity />}
                  title={range.days === null ? t('No analyses yet') : t('No analyses in this period ({range})', { range: rangeLower })}
                  description={t('Analyses are listed here as soon as they are queued. Start one from the Analysis history tab of a project.')}
                  action={range.days === null ? pill('/projects', t('View projects')) : pill('/dashboard?range=all', t('Show all time'))}
                />
              )}
            </Panel>

            <Panel title={t('Code complexity')} description={t('From complexity findings')} className="lg:col-span-5">
              <ComplexityCard complexity={data.complexity} hasCompletedAnalysis={hasCompletedAnalysis} />
            </Panel>

            <Panel title={t('Recent issues')} description={`${t('First detected')}, ${rangeLower}`} action={pill('/issues', t('View all'))} className="lg:col-span-12">
              {data.recentIssues.length > 0 ? (
                <RecentIssuesTable issues={data.recentIssues} />
              ) : !hasCompletedAnalysis ? (
                noAnalysis
              ) : (
                <PanelEmpty
                  icon={<Bug />}
                  title={range.days === null ? t('No issues detected') : t('No new issues in this period ({range})', { range: rangeLower })}
                  description={t('Issues are listed here when an analysis reports them for the first time.')}
                  action={range.days === null ? pill('/analyses', t('View analyses')) : pill('/dashboard?range=all', t('Show all time'))}
                />
              )}
            </Panel>
          </div>
        )}
      </div>
    </>
  );
}

