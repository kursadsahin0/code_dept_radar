import { acknowledgeIssueSchema } from '@/modules/issues/schemas';
import { acknowledgeIssue } from '@/modules/issues/service';
import { apiRoute, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/** Acknowledges an issue: { note? }. */
export async function POST(request: Request, { params }: { params: Promise<{ issueId: string }> }) {
  const { issueId } = await params;
  return apiRoute(request, (tenant, body) => acknowledgeIssue(tenant, routeId(issueId), acknowledgeIssueSchema.parse(body).note), { mutation: true });
}
