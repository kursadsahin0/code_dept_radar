import 'server-only';

import { Prisma } from '@cdr/db';

import { db } from '../db';
import type { Db } from '../db-types';
import { ANALYSIS_ERROR_MESSAGE } from './errors';
import { RESET_PROGRESS, transitionAnalysis } from './status';
import { systemService } from '../tenant-scope';

/*
 * PostgreSQL-backed job queue for analyses. One row per analysis (unique), so an analysis can
 * never be queued twice. Workers claim rows with `FOR UPDATE SKIP LOCKED`, which hands each job to
 * exactly one worker, and keep a heartbeat in `locked_at`. Every write a worker makes to its job is
 * conditional on still holding the lock. All time comparisons use the database clock.
 */

export type ClaimedJob = { id: string; analysisId: string; attempts: number; maxAttempts: number };

export async function enqueueAnalysisJob(client: Db, analysisId: string, maxAttempts: number) {
  return client.analysisJob.create({ data: { analysisId, maxAttempts }, select: { id: true } });
}

/** Claims the oldest runnable job for this worker, or returns null when the queue is empty. */
export const claimNextJob = systemService(
async function claimNextJob(workerId: string): Promise<ClaimedJob | null> {
  const rows = await db.$queryRaw<ClaimedJob[]>(Prisma.sql`
    UPDATE analysis_jobs SET status = 'RUNNING', attempts = attempts + 1, locked_at = now(), locked_by = ${workerId},
      started_at = now(), completed_at = NULL, updated_at = now()
    WHERE id = (
      SELECT id FROM analysis_jobs
      WHERE status = 'QUEUED' AND run_after <= now()
      ORDER BY run_after, created_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING id, analysis_id AS "analysisId", attempts, max_attempts AS "maxAttempts"`);
  return rows[0] ?? null;
}
);

/** Refreshes the lock. False means this worker no longer owns the job and must stop writing. */
export async function heartbeatJob(jobId: string, workerId: string): Promise<boolean> {
  const updated = await db.$executeRaw(Prisma.sql`
    UPDATE analysis_jobs SET locked_at = now(), updated_at = now()
    WHERE id = ${jobId} AND status = 'RUNNING' AND locked_by = ${workerId}`);
  return updated === 1;
}

const RELEASE = { lockedAt: null, lockedBy: null } as const;

/** Ends a job this worker holds. Returns false when the lock was lost in the meantime. */
export async function finishJob(client: Db, job: ClaimedJob, workerId: string, status: 'COMPLETED' | 'FAILED' | 'CANCELLED', lastError: string | null = null): Promise<boolean> {
  const { count } = await client.analysisJob.updateMany({
    where: { id: job.id, status: 'RUNNING', lockedBy: workerId },
    data: { ...RELEASE, status, completedAt: new Date(), lastError },
  });
  return count === 1;
}

/** Puts a job this worker holds back in the queue, to run again after `delayMs`. */
export async function requeueJob(client: Db, job: ClaimedJob, workerId: string, delayMs: number, lastError: string): Promise<boolean> {
  const { count } = await client.analysisJob.updateMany({
    where: { id: job.id, status: 'RUNNING', lockedBy: workerId },
    data: { ...RELEASE, status: 'QUEUED', runAfter: new Date(Date.now() + delayMs), lastError },
  });
  return count === 1;
}

type StaleJob = ClaimedJob & { cancelRequested: boolean };

/**
 * Recovers jobs whose worker died (no heartbeat for `staleMs`): the analysis starts over from the
 * queue if the job has attempts left, and fails otherwise. Partial file results of the dead attempt
 * are discarded. Safe to call from every worker at any time.
 */
export const recoverStaleJobs = systemService(
async function recoverStaleJobs(staleMs: number): Promise<{ requeued: number; failed: number }> {
  return db.$transaction(async (tx) => {
    const stale = await tx.$queryRaw<StaleJob[]>(Prisma.sql`
      SELECT j.id, j.analysis_id AS "analysisId", j.attempts, j.max_attempts AS "maxAttempts", (a.cancel_requested_at IS NOT NULL) AS "cancelRequested"
      FROM analysis_jobs j JOIN analyses a ON a.id = j.analysis_id
      WHERE j.status = 'RUNNING' AND j.locked_at < now() - make_interval(secs => ${staleMs / 1000})
      FOR UPDATE OF j SKIP LOCKED`);
    let requeued = 0;
    let failed = 0;
    for (const job of stale) {
      const lastError = 'Worker stopped sending heartbeats.';
      if (job.cancelRequested) {
        await tx.analysisJob.update({ where: { id: job.id }, data: { ...RELEASE, status: 'CANCELLED', completedAt: new Date(), lastError } });
        await transitionAnalysis(tx, job.analysisId, 'CANCELLED', { finishedAt: new Date() });
        failed += 1;
      } else if (job.attempts < job.maxAttempts) {
        await tx.analysisFile.deleteMany({ where: { analysisId: job.analysisId } });
        await tx.analysisJob.update({ where: { id: job.id }, data: { ...RELEASE, status: 'QUEUED', runAfter: new Date(), lastError } });
        await transitionAnalysis(tx, job.analysisId, 'QUEUED', RESET_PROGRESS);
        requeued += 1;
      } else {
        await tx.analysisJob.update({ where: { id: job.id }, data: { ...RELEASE, status: 'FAILED', completedAt: new Date(), lastError } });
        await transitionAnalysis(tx, job.analysisId, 'FAILED', { finishedAt: new Date(), errorCode: 'WORKER_LOST', errorMessage: ANALYSIS_ERROR_MESSAGE.WORKER_LOST });
        failed += 1;
      }
    }
    return { requeued, failed };
  });
}
);
