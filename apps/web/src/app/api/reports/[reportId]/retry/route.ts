import { after } from 'next/server';

import { retryReport } from '@/modules/reports/service';
import { apiRoute, routeId } from '@/server/api';
import { reportConfig } from '@/server/reports/config';
import { runReportInline } from '@/server/reports/runner';

export const dynamic = 'force-dynamic';

/** Queues a failed report again. */
export async function POST(request: Request, { params }: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await params;
  return apiRoute(
    request,
    async (tenant) => {
      const result = await retryReport(tenant, routeId(reportId));
      if (reportConfig().inlineRunner) after(() => runReportInline(result.id));
      return result;
    },
    { mutation: true },
  );
}
