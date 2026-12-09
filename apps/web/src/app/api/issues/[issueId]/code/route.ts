import { getIssueCode } from '@/modules/issues/code';
import { apiRoute, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/** Source lines around an issue, read from the repository at the analyzed commit. */
export async function GET(request: Request, { params }: { params: Promise<{ issueId: string }> }) {
  const { issueId } = await params;
  return apiRoute(request, (tenant) => getIssueCode(tenant, routeId(issueId)));
}
