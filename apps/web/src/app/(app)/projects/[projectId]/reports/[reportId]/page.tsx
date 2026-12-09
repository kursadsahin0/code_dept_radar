import { notFound } from 'next/navigation';

import { ReportDetailView } from '@/components/reports/report-detail';
import { getI18n } from '@/lib/i18n/server';
import { getReport } from '@/modules/reports/service';
import { AppError } from '@/server/errors';
import { loadProject } from '../../load';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Report') };
}

export default async function ReportPage({ params }: { params: Promise<{ projectId: string; reportId: string }> }) {
  const { projectId, reportId } = await params;
  const { ctx, project } = await loadProject(projectId);
  const report = await getReport(ctx.tenant, reportId.slice(0, 64)).catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'NOT_FOUND') notFound();
    throw error;
  });
  if (report.projectId !== project.id) notFound();
  return <ReportDetailView report={report} />;
}
