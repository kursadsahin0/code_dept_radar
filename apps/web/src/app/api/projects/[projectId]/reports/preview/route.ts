import { previewReport } from '@/modules/reports/service';
import { apiRoute, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/** What a report request would read and contain, without creating it. Same body as POST …/reports. */
export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return apiRoute(request, (tenant, body) => previewReport(tenant, routeId(projectId), body), { mutation: true });
}
