import 'server-only';

import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';

import { analysisConfig, type AnalysisConfig } from './config';
import { describeError } from './errors';
import { removeStaleArchives } from './fetcher';
import { runAnalysisJob, type JobOutcome } from './orchestrator';
import { claimNextJob, recoverStaleJobs } from './queue';
import { db } from '../db';
import { asSystem, asTenant } from '../tenant-scope';
import { reportConfig } from '../reports/config';
import { expireReports, processNextReport, recoverStaleReports } from '../reports/runner';

export const createWorkerId = () => `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;

/** Claims and runs one job. Returns null when the queue is empty. */
export async function processNextJob(workerId: string, config: AnalysisConfig = analysisConfig()): Promise<{ analysisId: string; outcome: JobOutcome } | null> {
  const job = await claimNextJob(workerId);
  if (!job) return null;
  // The job belongs to the analysis's organization; the job itself runs in that scope only.
  const { organizationId } = await asSystem(() => db.analysis.findUniqueOrThrow({ where: { id: job.analysisId }, select: { organizationId: true } }));
  return { analysisId: job.analysisId, outcome: await asTenant(organizationId, () => runAnalysisJob(job, workerId, config)) };
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });

/**
 * The worker loop: `concurrency` slots poll the queue until `signal` aborts, then finish the jobs
 * in flight. Any number of worker processes may run against one database.
 */
export async function runWorker(options: { signal: AbortSignal; config?: AnalysisConfig; log?: (message: string) => void; /** Stop as soon as both queues are empty (one-shot runs, e.g. GitHub Actions). */ drainAndExit?: boolean }): Promise<void> {
  const config = options.config ?? analysisConfig();
  const log = options.log ?? (() => undefined);
  const workerId = createWorkerId();
  log(`worker ${workerId} started (concurrency ${config.concurrency}, timeout ${config.timeoutMs / 1000}s)`);
  await removeStaleArchives(config.timeoutMs * 2).catch(() => undefined);

  const recover = async () => {
    try {
      const { requeued, failed } = await recoverStaleJobs(config.staleLockMs);
      if (requeued + failed > 0) log(`recovered stale jobs: ${requeued} requeued, ${failed} stopped`);
      const reports = await recoverStaleReports(reportConfig().staleLockMs);
      if (reports.requeued + reports.failed > 0) log(`recovered stale reports: ${reports.requeued} requeued, ${reports.failed} failed`);
      const expired = await expireReports();
      if (expired > 0) log(`expired ${expired} reports`);
    } catch (error) {
      log(`stale job recovery failed: ${describeError(error)}`);
    }
  };
  await recover();
  const recovery = setInterval(() => void recover(), config.staleLockMs / 3);

  const slot = async (index: number) => {
    while (!options.signal.aborted) {
      try {
        const result = await processNextJob(`${workerId}#${index}`, config);
        if (result) log(`analysis ${result.analysisId}: ${result.outcome}`);
        else if (options.drainAndExit) return;
        else await sleep(config.pollMs, options.signal);
      } catch (error) {
        // Usually the database being unreachable: wait and try again instead of exiting.
        log(`worker error: ${describeError(error)}`);
        await sleep(config.pollMs * 5, options.signal);
      }
    }
  };
  // Reports are generated in their own slot, so a long analysis never holds them up.
  const reports = async () => {
    while (!options.signal.aborted) {
      try {
        const result = await processNextReport(`${workerId}#reports`);
        if (result) log(`report ${result.reportId}: ${result.outcome}`);
        else if (options.drainAndExit) return;
        else await sleep(config.pollMs, options.signal);
      } catch (error) {
        log(`report runner error: ${describeError(error)}`);
        await sleep(config.pollMs * 5, options.signal);
      }
    }
  };
  try {
    await Promise.all([...Array.from({ length: config.concurrency }, (_, index) => slot(index)), reports()]);
  } finally {
    clearInterval(recovery);
    log(`worker ${workerId} stopped`);
  }
}
