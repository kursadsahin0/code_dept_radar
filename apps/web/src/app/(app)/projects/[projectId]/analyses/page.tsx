import { Activity } from 'lucide-react';

import { RunAnalysisForm } from '@/components/analysis/analysis-actions';
import { AnalysesTable } from '@/components/analysis/analyses-table';
import { AutoRefresh } from '@/components/analysis/live';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { getI18n } from '@/lib/i18n/server';
import { listAnalyses } from '@/modules/analysis/queries';
import { isActiveStatus } from '@/modules/analysis/service';
import { ANALYSIS_ERROR_MESSAGE } from '@/server/analysis/errors';
import { loadProject } from '../load';

export default async function ProjectAnalysesPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject((await params).projectId);
  const { t } = await getI18n();
  const analyses = await listAnalyses(ctx.tenant, { projectId: project.id });
  const repository = project.repository;
  const running = analyses.some((a) => isActiveStatus(a.status));
  // The default branch is known only for repositories verified with GitHub.
  const verified = Boolean(repository?.connectionId);
  const defaultBranch = project.analysisBranch ?? (verified && repository ? repository.defaultBranch : null);

  const disabledReason = project.archivedAt
    ? t('Restore the project before starting an analysis.')
    : !repository
      ? t('Link a repository to this project before starting an analysis.')
      : repository.accessRevokedAt
        ? t(ANALYSIS_ERROR_MESSAGE.CONNECTION_INACTIVE)
        : running
          ? t('An analysis of this project is already in progress.')
          : undefined;

  return (
    <div className="flex flex-col gap-3">
      <AutoRefresh active={running} />
      <Card>
        <CardHeader>
          <CardTitle>{t('Run analysis')}</CardTitle>
          <CardDescription>
            {t('Reads the repository from GitHub, measures its source files and stores the metrics. The repository is only read: its code is never installed, built or executed.')}
          </CardDescription>
        </CardHeader>
        <CardContent className="pb-4">
          <RunAnalysisForm projectId={project.id} defaultBranch={defaultBranch} disabledReason={disabledReason} />
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        {analyses.length === 0 ? (
          <EmptyState size="page" icon={<Activity />} title={t('No analyses yet')} description={t('This project has never been analyzed. Run the first analysis above; it appears here as soon as it is queued.')} />
        ) : (
          <AnalysesTable analyses={analyses} label={t('Analysis history')} />
        )}
      </Card>
    </div>
  );
}
