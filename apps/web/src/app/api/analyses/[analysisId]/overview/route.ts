import { getAnalysisOverview } from '@/modules/analysis/results';
import { apiRoute, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/** Summary of an analysis: debt score, issue counts by status, file counts and filter options. */
export async function GET(request: Request, { params }: { params: Promise<{ analysisId: string }> }) {
  const { analysisId } = await params;
  return apiRoute(request, (tenant) => getAnalysisOverview(tenant, routeId(analysisId)));
}
