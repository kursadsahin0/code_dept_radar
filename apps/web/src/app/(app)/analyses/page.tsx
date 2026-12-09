import { Activity } from 'lucide-react';
import Link from 'next/link';

import { AnalysesTable } from '@/components/analysis/analyses-table';
import { AutoRefresh } from '@/components/analysis/live';
import { PageHeader } from '@/components/app/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { getI18n } from '@/lib/i18n/server';
import { listAnalyses } from '@/modules/analysis/queries';
import { isActiveStatus } from '@/modules/analysis/service';
import { getAppContext } from '@/server/auth/session';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Analyses') };
}

export default async function AnalysesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const projectId = typeof params.project === 'string' ? params.project.slice(0, 64) : undefined;
  const { tenant } = await getAppContext();
  const { t } = await getI18n();
  const analyses = await listAnalyses(tenant, { projectId });

  return (
    <>
      <PageHeader title={t('Analyses')} description={t('Every analysis run across the projects of this organization.')} />
      <AutoRefresh active={analyses.some((a) => isActiveStatus(a.status))} intervalMs={3000} />
      {projectId ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-label text-fg-muted">
          {t('Filtered by')} <Badge tone="accent">{t('One project')}</Badge>
          <Button asChild size="xs" variant="ghost">
            <Link href="/analyses">{t('Clear filters')}</Link>
          </Button>
        </div>
      ) : null}
      <Card className="overflow-hidden">
        {analyses.length === 0 ? (
          <EmptyState
            size="page"
            icon={<Activity />}
            title={t('No analyses yet')}
            description={t('Open a project and run an analysis from its Analysis history tab. Runs are listed here as soon as they are queued.')}
            actions={
              <Button asChild>
                <Link href="/projects">{t('Go to projects')}</Link>
              </Button>
            }
          />
        ) : (
          <AnalysesTable analyses={analyses} showProject label={t('Analyses')} />
        )}
      </Card>
    </>
  );
}
