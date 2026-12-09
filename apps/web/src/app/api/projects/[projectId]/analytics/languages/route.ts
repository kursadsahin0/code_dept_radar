import { getLanguageHistory } from '@/modules/analytics/service';
import { apiRoute, queryOf, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/**
 * Language shares per analysis, by files and by code lines.
 * Query: range (7d, 30d, 90d, 6m, 12m, all, custom), from, to, tz, branch, severity, category, language, status.
 */
export async function GET(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return apiRoute(request, (tenant) => getLanguageHistory(tenant, routeId(projectId), queryOf(request)));
}
