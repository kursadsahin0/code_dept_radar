import { FileText } from 'lucide-react';
import Link from 'next/link';

import { PageHeader } from '@/components/app/page-header';
import { ReportTable } from '@/components/reports/report-list';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { getI18n } from '@/lib/i18n/server';
import { listOrganizationReports } from '@/modules/reports/service';
import { getAppContext } from '@/server/auth/session';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Reports') };
}

/** The latest reports of every project; each project has its own reports page with filters. */
export default async function ReportsPage() {
  const { tenant } = await getAppContext();
  const { t } = await getI18n();
  const { reports, projects } = await listOrganizationReports(tenant);

  return (
    <>
      <PageHeader title={t('Reports')} description={t('PDF, CSV and JSON exports generated from completed analyses.')} />
      {projects.length === 0 ? (
        <Card>
          <EmptyState size="page" icon={<FileText />} title={t('No projects yet')} description={t('Reports are generated from the analyses of a project. Create a project and run an analysis first.')} />
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          <nav aria-label={t('Reports by project')} className="flex flex-wrap gap-2">
            {projects.map((project) => (
              <Link key={project.id} href={`/projects/${project.id}/reports`} className="focus-ring rounded-md border border-border bg-surface px-3 py-1.5 text-label text-fg-muted hover:bg-surface-hover hover:text-fg">
                {project.name}
              </Link>
            ))}
          </nav>
          <ReportTable reports={reports} showProject />
        </div>
      )}
    </>
  );
}
