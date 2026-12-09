import { listIssues } from '@/modules/issues/service';
import { apiRoute, queryOf, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/** Issues of one analysis, paged. Filters: severity, status, category, ruleId, path, page, pageSize. */
export async function GET(request: Request, { params }: { params: Promise<{ analysisId: string }> }) {
  const { analysisId } = await params;
  return apiRoute(request, (tenant) => listIssues(tenant, routeId(analysisId), queryOf(request)));
}
