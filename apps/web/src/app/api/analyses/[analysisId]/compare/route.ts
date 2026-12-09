import { compareAnalyses } from '@/modules/analysis/compare';
import { apiRoute, queryOf, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/** Compares this analysis with an earlier one of the same project. Query: base, bucket, page. */
export async function GET(request: Request, { params }: { params: Promise<{ analysisId: string }> }) {
  const { analysisId } = await params;
  return apiRoute(request, (tenant) => compareAnalyses(tenant, routeId(analysisId), queryOf(request)));
}
