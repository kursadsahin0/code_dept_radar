import { getIssueHistory } from '@/modules/issues/service';
import { apiRoute, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/** Detections and status changes of an issue across analyses, newest first. */
export async function GET(request: Request, { params }: { params: Promise<{ issueId: string }> }) {
  const { issueId } = await params;
  return apiRoute(request, (tenant) => getIssueHistory(tenant, routeId(issueId)));
}
