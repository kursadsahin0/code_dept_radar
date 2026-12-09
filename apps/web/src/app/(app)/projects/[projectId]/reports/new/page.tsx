import Link from 'next/link';

import { NewReportForm } from '@/components/reports/new-report-form';
import { getI18n } from '@/lib/i18n/server';
import { reportFormOptions } from '@/modules/reports/service';
import { loadProject } from '../../load';

export async function generateMetadata() {
  return { title: (await getI18n()).t('New report') };
}

export default async function NewReportPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { ctx, project } = await loadProject(projectId);
  const { t } = await getI18n();
  const options = await reportFormOptions(ctx.tenant, project.id);
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Link href={`/projects/${project.id}/reports`} className="focus-ring w-fit rounded-xs text-caption text-fg-muted hover:text-fg">
          ← {t('Reports')}
        </Link>
        <h2 className="text-heading text-fg">{t('New report')}</h2>
        <p className="text-label text-fg-muted">{t('Reports contain results and metrics only, never source code. A generated report does not change when later analyses run.')}</p>
      </div>
      <NewReportForm options={options} />
    </div>
  );
}
