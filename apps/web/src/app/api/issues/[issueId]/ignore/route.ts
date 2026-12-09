import { ignoreIssueSchema } from '@/modules/issues/schemas';
import { ignoreIssue } from '@/modules/issues/service';
import { apiRoute, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

/** Ignores an issue: { reason?: 'WONT_FIX' | 'FALSE_POSITIVE', note? }. */
export async function POST(request: Request, { params }: { params: Promise<{ issueId: string }> }) {
  const { issueId } = await params;
  return apiRoute(request, (tenant, body) => ignoreIssue(tenant, routeId(issueId), ignoreIssueSchema.parse(body)), { mutation: true });
}
