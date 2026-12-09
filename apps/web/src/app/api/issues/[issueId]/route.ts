import { issueStatusSchema } from '@/modules/issues/schemas';
import { getIssue, updateIssueStatus } from '@/modules/issues/service';
import { apiRoute, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ issueId: string }> };

/** One issue with its evidence, remediation guidance and history. */
export async function GET(request: Request, { params }: Context) {
  const { issueId } = await params;
  return apiRoute(request, (tenant) => getIssue(tenant, routeId(issueId)));
}

/** Changes the status of an issue: { status, note? }. */
export async function PATCH(request: Request, { params }: Context) {
  const { issueId } = await params;
  return apiRoute(request, (tenant, body) => updateIssueStatus(tenant, routeId(issueId), issueStatusSchema.parse(body)), { mutation: true });
}
