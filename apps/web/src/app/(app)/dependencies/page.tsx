import { Boxes } from 'lucide-react';
import Link from 'next/link';

import { EngineStatusNotice } from '@/components/app/engine-status';
import { PageHeader } from '@/components/app/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { getProjectCounts } from '@/modules/dashboard/queries';
import { getAppContext } from '@/server/auth/session';
import { getI18n } from '@/lib/i18n/server';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Dependencies') };
}

export default async function DependenciesPage() {
  const { tenant } = await getAppContext();
  const { t, f } = await getI18n();
  const { total: projects } = await getProjectCounts(tenant);

  return (
    <>
      <PageHeader title={t('Dependencies')} description={t('Outdated and vulnerable packages across your projects.')} />
      <EngineStatusNotice />
      <Card>
        <EmptyState
          size="page"
          icon={<Boxes />}
          title={t('No dependency data')}
          description={`${t('Dependency scanning is not available yet.')} ${t('Projects registered in this organization: {count}.', { count: f.formatInteger(projects) })}`}
          actions={
            <Button asChild>
              <Link href="/projects">{t('Go to projects')}</Link>
            </Button>
          }
        />
      </Card>
    </>
  );
}
