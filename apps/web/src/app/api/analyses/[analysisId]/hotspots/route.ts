import { getHotspots } from '@/modules/analysis/results';
import { apiRoute, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/** File hotspots (most unresolved issues) and complexity hotspots (most complex functions). */
export async function GET(request: Request, { params }: { params: Promise<{ analysisId: string }> }) {
  const { analysisId } = await params;
  return apiRoute(request, (tenant) => getHotspots(tenant, routeId(analysisId)));
}
