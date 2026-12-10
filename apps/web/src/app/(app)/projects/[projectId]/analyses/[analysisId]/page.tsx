import { ChevronLeft, SearchX } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { CancelAnalysisButton, RetryAnalysisButton } from '@/components/analysis/analysis-actions';
import { AnalysisProgress } from '@/components/analysis/analysis-progress';
import { AutoRefresh, Elapsed } from '@/components/analysis/live';
import { RunStatusBadge } from '@/components/analysis/status';
import { StatTile } from '@/components/app/stat-tile';
import { FormAlert } from '@/components/auth/form-parts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { getI18n } from '@/lib/i18n/server';
import { cn } from '@/lib/utils';
import { getAnalysisOverview } from '@/modules/analysis/results';
import { getAnalysis, isActiveStatus, isRetryableStatus } from '@/modules/analysis/service';
import { ANALYSIS_ERROR_MESSAGE, isAnalysisErrorCode } from '@/server/analysis/errors';
import { AppError } from '@/server/errors';
import { loadProject } from '../../load';
import { CodeMetrics } from './code-metrics';
import { CompareTab } from './compare-tab';
import { FilesTab } from './files-tab';
import { IssuesTab } from './issues-tab';
import { OverviewTab } from './overview-tab';
import { hrefWith, oneOf, RESULT_TABS, text, type ResultTab } from './query';

const TAB_LABEL: Record<ResultTab, string> = { overview: 'Overview', issues: 'Issues', compare: 'Compare', files: 'Files' };
/** A queued analysis no worker has taken for this long gets a hint about the worker process. */
const WORKER_HINT_AFTER_MS = 20_000;

export default async function AnalysisDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string; analysisId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectId, analysisId } = await params;
  const query = await searchParams;
  const { ctx, project } = await loadProject(projectId);
  const { t, f } = await getI18n();
  const { formatInteger } = f;
  const analysis = await getAnalysis(ctx.tenant, analysisId.slice(0, 64)).catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'NOT_FOUND') notFound();
    throw error;
  });
  if (analysis.project.id !== project.id) notFound();

  const active = isActiveStatus(analysis.status);
  const completed = analysis.status === 'COMPLETED';
  const now = new Date();
  const processed = (analysis.filesAnalyzed ?? 0) + (analysis.skippedFiles ?? 0) + (analysis.failedFiles ?? 0);
  const waiting = (analysis.status === 'QUEUED' || analysis.status === 'PENDING') && analysis.job;
  const base = `/projects/${project.id}/analyses/${analysis.id}`;
  const tab: ResultTab = completed ? oneOf(RESULT_TABS, text(query, 'tab')) || 'overview' : 'overview';
  // Results exist only for a completed analysis; until then the page shows progress or the failure.
  const overview = completed ? await getAnalysisOverview(ctx.tenant, analysis.id) : null;

  return (
    <div className="flex flex-col gap-3">
      <AutoRefresh active={active} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Link href={`/projects/${project.id}/analyses`} className="focus-ring inline-flex w-fit items-center gap-1 rounded-xs text-label text-fg-muted hover:text-fg">
            <ChevronLeft className="size-4" aria-hidden /> {t('Analysis history')}
          </Link>
          <h2 className="text-heading text-fg">
            {t('Analysis #{number}', { number: analysis.number })}
            {analysis.retryOf ? (
              <Link href={`/projects/${project.id}/analyses/${analysis.retryOf.id}`} className="focus-ring ml-2 rounded-xs text-label font-normal text-accent-text hover:underline">
                {t('Retry of #{number}', { number: analysis.retryOf.number })}
              </Link>
            ) : null}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {active ? <CancelAnalysisButton analysisId={analysis.id} requested={analysis.cancelRequestedAt !== null} /> : null}
          {isRetryableStatus(analysis.status) && !project.archivedAt ? <RetryAnalysisButton analysisId={analysis.id} projectId={project.id} /> : null}
        </div>
      </div>

      {analysis.errorCode ? (
        <FormAlert tone={analysis.status === 'TIMED_OUT' ? 'warning' : 'danger'} title={analysis.status === 'TIMED_OUT' ? t('The analysis timed out') : t('The analysis failed')}>
          {isAnalysisErrorCode(analysis.errorCode) ? t(ANALYSIS_ERROR_MESSAGE[analysis.errorCode]) : t(ANALYSIS_ERROR_MESSAGE.INTERNAL)}
        </FormAlert>
      ) : null}
      {waiting && analysis.job && analysis.job.attempts > 0 ? (
        <FormAlert tone="warning" title={t('Waiting to retry')}>
          {t('Attempt {attempt} of {max} hit a temporary problem reaching GitHub. The next attempt starts {when}.', {
            attempt: analysis.job.attempts,
            max: analysis.job.maxAttempts,
            when: f.formatRelative(analysis.job.runAfter, now),
          })}
        </FormAlert>
      ) : waiting && now.getTime() - analysis.queuedAt.getTime() > WORKER_HINT_AFTER_MS ? (
        <FormAlert tone="warning" title={t('No worker has picked up this analysis yet')}>
          {t('Analyses run in a separate worker process. If it stays queued, make sure the worker is running on this deployment (npm run worker).')}
        </FormAlert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{completed ? t('Analysis details') : t('Progress')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5 pb-4">
          {completed ? null : <AnalysisProgress status={analysis.status} files={analysis.totalFiles !== null ? { done: processed, total: analysis.totalFiles } : undefined} />}
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-label sm:grid-cols-3 lg:grid-cols-4">
            <div>
              <dt className="text-caption text-fg-muted">{t('Project')}</dt>
              <dd className="truncate text-fg">{project.name}</dd>
            </div>
            <div>
              <dt className="text-caption text-fg-muted">{t('Status')}</dt>
              <dd><RunStatusBadge status={analysis.status} /></dd>
            </div>
            <div>
              <dt className="text-caption text-fg-muted">{t('Repository')}</dt>
              <dd className="truncate font-mono text-fg">{analysis.repositoryFullName ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-caption text-fg-muted">{t('Branch')}</dt>
              <dd className="truncate font-mono text-fg">{analysis.branch ?? t('Default branch')}</dd>
            </div>
            <div>
              <dt className="text-caption text-fg-muted">{t('Commit')}</dt>
              <dd className="font-mono text-fg">{analysis.commitSha ? analysis.commitSha.slice(0, 10) : '—'}</dd>
            </div>
            <div>
              <dt className="text-caption text-fg-muted">{t('Started by')}</dt>
              <dd className="truncate text-fg">{analysis.triggeredBy?.name ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-caption text-fg-muted">{t('Queued')}</dt>
              <dd className="text-fg">{f.formatDateTime(analysis.queuedAt)}</dd>
            </div>
            <div>
              <dt className="text-caption text-fg-muted">{t('Started')}</dt>
              <dd className="text-fg">{analysis.startedAt ? f.formatDateTime(analysis.startedAt) : '—'}</dd>
            </div>
            <div>
              <dt className="text-caption text-fg-muted">{t('Finished')}</dt>
              <dd className="text-fg">{analysis.finishedAt ? f.formatDateTime(analysis.finishedAt) : '—'}</dd>
            </div>
            <div>
              <dt className="text-caption text-fg-muted">{active ? t('Elapsed') : t('Duration')}</dt>
              <dd className="text-fg">
                {analysis.durationMs !== null ? (
                  f.formatDuration(analysis.durationMs)
                ) : active && analysis.startedAt ? (
                  <Elapsed since={analysis.startedAt.toISOString()} initialNow={now.toISOString()} />
                ) : (
                  '—'
                )}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-fg-muted">{t('Attempt')}</dt>
              <dd className="numeric text-fg">{analysis.job && analysis.job.attempts > 0 ? `${analysis.job.attempts} / ${analysis.job.maxAttempts}` : '—'}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      {overview ? (
        <>
          <nav aria-label={t('Analysis results')} className="flex gap-1 overflow-x-auto border-b border-border">
            {RESULT_TABS.map((key) => (
              <Link
                key={key}
                href={hrefWith(base, { tab: key === 'overview' ? '' : key })}
                scroll={false}
                aria-current={key === tab ? 'page' : undefined}
                className={cn('focus-ring -mb-px rounded-t-sm border-b-2 px-3 py-2 text-label whitespace-nowrap transition-colors', key === tab ? 'border-accent-solid text-fg' : 'border-transparent text-fg-muted hover:text-fg')}
              >
                {t(TAB_LABEL[key])}
                {key === 'issues' ? <span className="numeric ml-1.5 text-caption text-fg-subtle">{formatInteger(overview.statuses.detected)}</span> : null}
              </Link>
            ))}
          </nav>
          {!overview.evaluated && tab !== 'files' ? (
            <EmptyState
              icon={<SearchX />}
              title={t('No debt results for this analysis')}
              description={t('This analysis was completed before debt detection existed, so it has file metrics but no issues or score. Run a new analysis to get them.')}
            />
          ) : tab === 'issues' ? (
            <IssuesTab tenant={ctx.tenant} analysisId={analysis.id} base={base} query={query} overview={overview} />
          ) : tab === 'compare' ? (
            <CompareTab tenant={ctx.tenant} analysisId={analysis.id} base={base} query={query} />
          ) : tab === 'files' ? (
            <FilesTab tenant={ctx.tenant} analysisId={analysis.id} base={base} query={query} tab="files" />
          ) : (
            <OverviewTab tenant={ctx.tenant} analysisId={analysis.id} base={base} overview={overview} />
          )}
          {tab === 'overview' && analysis.summary ? <CodeMetrics summary={analysis.summary} /> : null}
        </>
      ) : (
        <>
      <section aria-label={t('File counts')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile tone="violet" label={t('Files in repository')} value={analysis.totalFiles !== null ? formatInteger(analysis.totalFiles) : '—'} hint={t('Regular files and links found in the archive')} />
        <StatTile tone="green" label={t('Files analyzed')} value={analysis.filesAnalyzed !== null ? formatInteger(analysis.filesAnalyzed) : '—'} hint={t('Parsed successfully')} />
        <StatTile tone="yellow" label={t('Files skipped')} value={analysis.skippedFiles !== null ? formatInteger(analysis.skippedFiles) : '—'} hint={t('Each with a recorded reason')} />
        <StatTile tone="orange" label={t('Files failed')} value={analysis.failedFiles !== null ? formatInteger(analysis.failedFiles) : '—'} hint={t('Could not be parsed, for example a syntax error')} />
      </section>
          <FilesTab tenant={ctx.tenant} analysisId={analysis.id} base={base} query={query} tab={null} />
        </>
      )}
    </div>
  );
}
