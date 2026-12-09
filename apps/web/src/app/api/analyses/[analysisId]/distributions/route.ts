import { getIssueDistributions } from '@/modules/analysis/results';
import { apiRoute, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/** Unresolved issues of an analysis by severity, category and language. */
export async function GET(request: Request, { params }: { params: Promise<{ analysisId: string }> }) {
  const { analysisId } = await params;
  return apiRoute(request, (tenant) => getIssueDistributions(tenant, routeId(analysisId)));
}
