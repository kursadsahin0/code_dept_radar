import Link from 'next/link';

import { RunStatusBadge } from '@/components/analysis/status';
import { StatTile } from '@/components/app/stat-tile';
import { SeverityDistribution } from '@/components/dashboard/severity-distribution';
import { SyncStatusBadge } from '@/components/projects/sync-status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getI18n } from '@/lib/i18n/server';
import { getProjectOverview } from '@/modules/dashboard/queries';
import { totalIssues } from '@/modules/dashboard/score';
import { loadProject } from './load';

export default async function ProjectOverviewPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject((await params).projectId);
  const { t, f } = await getI18n();
  const { formatDate, formatInteger, formatRelative } = f;
  const overview = await getProjectOverview(ctx.tenant, project.id);
  const awaiting = t('Awaiting first completed analysis');
  const noDebt = t('No debt results yet. Run an analysis.');
  const repository = project.repository;
  // Branch, visibility and language are known only for repositories verified with GitHub.
  const verified = Boolean(repository && (repository.connectionId || repository.accessRevokedAt));

  return (
    <div className="grid gap-3 lg:grid-cols-12">
      <section aria-label={t('Key figures')} className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:col-span-12">
        {overview.evaluated ? (
          <>
            <StatTile tone="violet" label={t('Technical Debt Score')} value={overview.score ?? '—'} {...(overview.score !== null ? { unit: '/ 100' } : {})} hint={t('From analysis #{number}', { number: overview.evaluated.number })} />
            <StatTile tone="orange" label={t('Open issues')} value={overview.counts ? formatInteger(totalIssues(overview.counts)) : '—'} hint={t('Unresolved, latest completed analysis')} />
          </>
        ) : (
          <>
            <StatTile
              tone="violet"
              label={t('Files analyzed')}
              value={overview.completed?.filesAnalyzed != null ? formatInteger(overview.completed.filesAnalyzed) : '—'}
              hint={overview.completed ? t('From analysis #{number}', { number: overview.completed.number }) : awaiting}
            />
            <StatTile
              tone="orange"
              label={t('Files in repository')}
              value={overview.completed?.totalFiles != null ? formatInteger(overview.completed.totalFiles) : '—'}
              hint={overview.completed ? t('Including files that were skipped') : awaiting}
            />
          </>
        )}
        <StatTile
          tone="green"
          label={t('Lines of code')}
          value={overview.completed?.linesOfCode != null ? formatInteger(overview.completed.linesOfCode) : '—'}
          hint={overview.completed ? t('Code lines of the analyzed files') : awaiting}
        />
      </section>

      <Card className="lg:col-span-7">
        <CardHeader>
          <CardTitle>{t('Repository')}</CardTitle>
          <CardAction>
            <Button asChild size="sm">
              <Link href={`/projects/${project.id}/repository`}>{repository ? t('Manage') : t('Link repository')}</Link>
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="pb-4">
          {repository ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-label">
              <dt className="text-fg-muted">{t('Name')}</dt>
              <dd className="min-w-0">
                <a href={repository.url} target="_blank" rel="noreferrer noopener" className="focus-ring rounded-xs font-mono text-accent-text hover:underline">
                  {repository.fullName}
                </a>
              </dd>
              <dt className="text-fg-muted">{t('Default branch')}</dt>
              <dd className="font-mono text-fg">{verified ? repository.defaultBranch : '—'}</dd>
              <dt className="text-fg-muted">{t('Language')}</dt>
              <dd className="text-fg">{repository.primaryLanguage ?? '—'}</dd>
              <dt className="text-fg-muted">{t('Sync')}</dt>
              <dd className="flex flex-wrap items-center gap-2">
                <SyncStatusBadge status={repository.syncStatus} revoked={Boolean(repository.accessRevokedAt)} connected={verified} />
                {repository.lastSyncedAt ? <span className="text-caption text-fg-subtle">{formatRelative(repository.lastSyncedAt)}</span> : null}
              </dd>
            </dl>
          ) : (
            <p className="text-label text-fg-muted">{t('No repository is linked to this project yet.')}</p>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-5">
        <CardHeader>
          <CardTitle>{t('Latest analysis')}</CardTitle>
          <CardAction>
            <Button asChild size="sm">
              <Link href={`/projects/${project.id}/analyses`}>{overview.latestAnalysis ? t('View history') : t('Run analysis')}</Link>
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="pb-4">
          {overview.latestAnalysis ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-label">
              <dt className="text-fg-muted">{t('Run')}</dt>
              <dd>
                <Link href={`/projects/${project.id}/analyses/${overview.latestAnalysis.id}`} className="focus-ring numeric rounded-xs text-accent-text hover:underline">
                  #{overview.latestAnalysis.number}
                </Link>
              </dd>
              <dt className="text-fg-muted">{t('Status')}</dt>
              <dd>
                <RunStatusBadge status={overview.latestAnalysis.status} />
              </dd>
              <dt className="text-fg-muted">{t('Queued')}</dt>
              <dd className="text-fg">{formatRelative(overview.latestAnalysis.queuedAt)}</dd>
            </dl>
          ) : (
            <p className="text-label text-fg-muted">{t('This project has not been analyzed. Run the first analysis from the Analysis history tab.')}</p>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-7">
        <CardHeader>
          <CardTitle>{t('Issues by severity')}</CardTitle>
        </CardHeader>
        <CardContent className="pb-4">
          {overview.counts ? <SeverityDistribution counts={overview.counts} /> : <p className="text-label text-fg-muted">{noDebt}</p>}
        </CardContent>
      </Card>

      <Card className="lg:col-span-5">
        <CardHeader>
          <CardTitle>{t('Details')}</CardTitle>
        </CardHeader>
        <CardContent className="pb-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-label">
            <dt className="text-fg-muted">{t('Created')}</dt>
            <dd className="text-fg">
              {formatDate(project.createdAt)}
              {project.createdBy ? <span className="text-fg-subtle"> · {project.createdBy.name}</span> : null}
            </dd>
            <dt className="text-fg-muted">{t('Slug')}</dt>
            <dd className="font-mono text-caption text-fg">{project.slug}</dd>
            <dt className="text-fg-muted">{t('Branch to analyze')}</dt>
            <dd className="font-mono text-fg">{project.analysisBranch ?? (verified && repository ? repository.defaultBranch : '—')}</dd>
            <dt className="text-fg-muted">{t('Ignored paths')}</dt>
            <dd className="text-fg">{project.ignoredPaths.length ? formatInteger(project.ignoredPaths.length) : t('None')}</dd>
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
