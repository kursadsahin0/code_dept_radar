import { getDebtScore } from '@/modules/debt/service';
import { apiRoute, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/** Technical debt score of one analysis, with the rules that ran. */
export async function GET(request: Request, { params }: { params: Promise<{ analysisId: string }> }) {
  const { analysisId } = await params;
  return apiRoute(request, (tenant) => getDebtScore(tenant, routeId(analysisId)));
}
