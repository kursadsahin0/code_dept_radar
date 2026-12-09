import { getFileHistory } from '@/modules/analytics/service';
import { apiRoute, queryOf, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/**
 * One file path across the analyses of the range. Query: path.
 * Query: range (7d, 30d, 90d, 6m, 12m, all, custom), from, to, tz, branch, severity, category, language, status.
 */
export async function GET(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return apiRoute(request, (tenant) => getFileHistory(tenant, routeId(projectId), queryOf(request)));
}
