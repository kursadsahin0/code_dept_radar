import { NextResponse } from 'next/server';

import { getAnalysisProgress } from '@/modules/analysis/service';
import { getAppContext, getSession } from '@/server/auth/session';
import { AppError } from '@/server/errors';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });

/**
 * Status of one analysis, for polling. Reads what the worker recorded; nothing is computed or
 * estimated here. Analyses of other organizations answer 404, like ones that do not exist.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ analysisId: string }> }) {
  if (!(await getSession())) return json({ error: 'UNAUTHENTICATED' }, 401);
  const { analysisId } = await params;
  try {
    const { tenant } = await getAppContext();
    return json(await getAnalysisProgress(tenant, analysisId.slice(0, 64)), 200);
  } catch (error) {
    if (error instanceof AppError) return json({ error: error.code }, error.code === 'NOT_FOUND' ? 404 : error.code === 'FORBIDDEN' ? 403 : 400);
    throw error;
  }
}
