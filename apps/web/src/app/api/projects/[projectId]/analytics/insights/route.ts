import { getHistoricalInsights } from '@/modules/analytics/service';
import { apiRoute, queryOf, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/**
 * Deterministic statements comparing the two latest analyses of the range.
 * Query: range (7d, 30d, 90d, 6m, 12m, all, custom), from, to, tz, branch, severity, category, language, status.
 */
export async function GET(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return apiRoute(request, (tenant) => getHistoricalInsights(tenant, routeId(projectId), queryOf(request)));
}
