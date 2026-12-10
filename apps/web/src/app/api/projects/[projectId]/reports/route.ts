import { after } from 'next/server';

import { createReport, listReports } from '@/modules/reports/service';
import { apiRoute, queryOf, routeId } from '@/server/api';
import { reportConfig } from '@/server/reports/config';
import { runReportInline } from '@/server/reports/runner';
import { dispatchAnalysisWorker } from '@/server/analysis/dispatch';

export const dynamic = 'force-dynamic';

/** Reports of a project. Query: type, format, status, from, to (YYYY-MM-DD), page. */
export async function GET(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return apiRoute(request, (tenant) => listReports(tenant, routeId(projectId), queryOf(request)));
}

/** Requests a report. The file is generated in the background; poll GET /api/reports/:id. */
export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return apiRoute(
    request,
    async (tenant, body) => {
      const result = await createReport(tenant, routeId(projectId), body);
      if (result.created && reportConfig().inlineRunner) after(() => runReportInline(result.id));
      else if (result.created) await dispatchAnalysisWorker();
      return result;
    },
    { mutation: true },
  );
}
