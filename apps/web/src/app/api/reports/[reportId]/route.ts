import { deleteReport, getReport } from '@/modules/reports/service';
import { apiRoute, isSameOrigin, json, routeId } from '@/server/api';
import { getSession } from '@/server/auth/session';
import { serverEnv } from '@/server/env';

export const dynamic = 'force-dynamic';

/** One report: status, progress, request, sources and content digest. */
export async function GET(request: Request, { params }: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await params;
  return apiRoute(request, (tenant) => getReport(tenant, routeId(reportId)));
}

/** Deletes a report and its file. */
export async function DELETE(request: Request, { params }: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await params;
  // DELETE has no body; the origin check of mutations still applies.
  if ((await getSession()) && !isSameOrigin(request.headers.get('origin'), [serverEnv().APP_URL, new URL(request.url).origin])) return json({ error: 'FORBIDDEN' }, 403);
  return apiRoute(request, (tenant) => deleteReport(tenant, routeId(reportId)));
}
