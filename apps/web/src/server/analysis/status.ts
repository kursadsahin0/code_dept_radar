import 'server-only';

import type { Prisma } from '@cdr/db';
import type { AnalysisStatus } from '@cdr/db/enums';
import { runStatusesLeadingTo } from '@cdr/shared/domain';

import type { Db } from '../db-types';

/**
 * Analysis Status Manager: the only place that changes an analysis' status. The update is
 * conditional on the current status being one the transition map allows, so a cancelled or
 * finished analysis can never be moved again, whatever a late worker tries.
 *
 * Returns false when the analysis was not in an allowed status (nothing was changed).
 */
export async function transitionAnalysis(client: Db, analysisId: string, to: AnalysisStatus, data: Prisma.AnalysisUncheckedUpdateManyInput = {}): Promise<boolean> {
  const { count } = await client.analysis.updateMany({
    where: { id: analysisId, status: { in: runStatusesLeadingTo(to) } },
    data: { ...data, status: to },
  });
  return count === 1;
}

/** Progress fields cleared when an analysis goes back to the queue. */
export const RESET_PROGRESS = {
  startedAt: null,
  finishedAt: null,
  durationMs: null,
  totalFiles: null,
  filesAnalyzed: null,
  skippedFiles: null,
  failedFiles: null,
  linesOfCode: null,
  healthScore: null,
  debtMinutes: null,
  debtEvaluatedAt: null,
  errorCode: null,
  errorMessage: null,
} satisfies Prisma.AnalysisUncheckedUpdateManyInput;
