import 'server-only';

import { writeTrendSnapshot } from '@/modules/analytics/snapshot';

import { db } from '../db';
import type { AnalysisConfig } from './config';
import { loadRuleSettings, writeDebtResults } from './debt';
import { AnalysisFailure, AnalysisInterrupted, ANALYSIS_ERROR_MESSAGE, describeError, toAnalysisFailure, type InterruptReason } from './errors';
import { downloadArchive, removeArchive, resolveTarget } from './fetcher';
import { clearAnalysisResults, progressFields, writeFileBatch, writeSummary } from './persistence';
import { resolveRepositoryAccess } from './provider';
import { analyzeInSandbox, type SandboxResult } from './sandbox/runner';
import { finishJob, heartbeatJob, requeueJob, type ClaimedJob } from './queue';
import { RESET_PROGRESS, transitionAnalysis } from './status';

/*
 * Analysis Orchestrator: runs one claimed job through the pipeline
 *
 *   FETCHING → DISCOVERING_FILES → DETECTING_LANGUAGES → PARSING → COLLECTING_METRICS → DETECTING_DEBT → PERSISTING → COMPLETED
 *
 * Each stage is a module of its own (provider, fetcher, sandbox, persistence); this file only sequences
 * them, reports progress and decides what a failure means. Repository bytes are read and parsed only
 * inside the sandbox (sandbox/runner.ts).
 */

export type JobOutcome = 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'TIMED_OUT' | 'REQUEUED' | 'LOST';

/** Watches the three reasons a running analysis must stop: lost lock, cancellation, timeout. */
class Guard {
  private reason: InterruptReason | null = null;
  private readonly controller = new AbortController();
  private readonly timer: NodeJS.Timeout;
  private readonly deadline: number;
  private lastBeat = Date.now();

  constructor(
    private readonly job: ClaimedJob,
    private readonly workerId: string,
    private readonly config: AnalysisConfig,
  ) {
    this.deadline = Date.now() + config.timeoutMs;
    this.timer = setInterval(() => void this.beat().catch(() => undefined), Math.min(config.heartbeatMs, 1_000));
    this.timer.unref();
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get interrupted(): InterruptReason | null {
    if (!this.reason && Date.now() > this.deadline) this.stop('TIMED_OUT');
    return this.reason;
  }

  private stop(reason: InterruptReason) {
    this.reason ??= reason;
    this.controller.abort();
  }

  /** Refreshes the job lock when it is due and reads the cancel flag. Called by the timer and at every batch. */
  async beat(): Promise<void> {
    if (this.reason) return;
    if (Date.now() > this.deadline) return this.stop('TIMED_OUT');
    if (Date.now() - this.lastBeat >= this.config.heartbeatMs) {
      this.lastBeat = Date.now();
      if (!(await heartbeatJob(this.job.id, this.workerId))) return this.stop('LOCK_LOST');
    }
    const flag = await db.analysis.findUnique({ where: { id: this.job.analysisId }, select: { cancelRequestedAt: true } });
    // A deleted analysis (its project was deleted) has nothing left to write to.
    if (!flag) this.stop('LOCK_LOST');
    else if (flag.cancelRequestedAt) this.stop('CANCELLED');
  }

  /** Throws when the analysis must stop. Called between stages and files. */
  checkpoint(): void {
    const reason = this.interrupted;
    if (reason) throw new AnalysisInterrupted(reason);
  }

  dispose(): void {
    clearInterval(this.timer);
  }
}

async function run(job: ClaimedJob, workerId: string, config: AnalysisConfig, guard: Guard): Promise<void> {
  const analysisId = job.analysisId;
  const analysis = await db.analysis.findUnique({
    where: { id: analysisId },
    select: { id: true, organizationId: true, projectId: true, repositoryId: true, branch: true, project: { select: { ignoredPaths: true } } },
  });
  if (!analysis) throw new AnalysisInterrupted('LOCK_LOST');

  // ── FETCHING ──
  const startedAt = new Date();
  if (!(await transitionAnalysis(db, analysisId, 'FETCHING', { ...RESET_PROGRESS, startedAt }))) throw new AnalysisInterrupted('CANCELLED');
  await clearAnalysisResults(db, analysisId);
  const access = await resolveRepositoryAccess(analysis);
  const target = await resolveTarget(access, analysis.branch, guard.signal);
  guard.checkpoint();
  await db.analysis.update({ where: { id: analysisId }, data: { branch: target.branch, commitSha: target.commitSha } });
  const archive = await downloadArchive(access, target.commitSha, config.limits.maxArchiveBytes, guard.signal);

  try {
    const advance = async (to: 'DISCOVERING_FILES' | 'DETECTING_LANGUAGES' | 'PARSING' | 'COLLECTING_METRICS' | 'DETECTING_DEBT' | 'PERSISTING', data = {}) => {
      await guard.beat();
      guard.checkpoint();
      if (!(await transitionAnalysis(db, analysisId, to, data))) throw new AnalysisInterrupted('CANCELLED');
    };

    // ── DISCOVERING_FILES … DETECTING_DEBT ──
    // Everything that reads repository bytes runs in the sandboxed process (sandbox/child.ts). It
    // reports its stages and file batches in order; this side advances the analysis and writes.
    const result: SandboxResult = await analyzeInSandbox(
      { archive, ignoredPaths: analysis.project.ignoredPaths, limits: config.limits, batchSize: config.batchSize, ruleSettings: await loadRuleSettings(db, analysis.projectId) },
      {
        signal: guard.signal,
        onProgress: async (message) => {
          if (message.t === 'batch') {
            await guard.beat();
            guard.checkpoint();
            await writeFileBatch(analysisId, message.files, message.counts);
          } else if (message.stage === 'DETECTING_LANGUAGES') {
            await advance('DETECTING_LANGUAGES', { totalFiles: message.totalFiles });
          } else if (message.stage === 'PARSING') {
            await advance('PARSING', { filesAnalyzed: 0, skippedFiles: 0, failedFiles: 0 });
          } else {
            await advance(message.stage);
          }
        },
      },
    );
    const { metrics, report, unrecordedSkips } = result;

    // ── PERSISTING ──
    await advance('PERSISTING');
    const finishedAt = new Date();
    await db.$transaction(async (tx) => {
      // Completing the job first proves this worker still owns it; otherwise nothing is written.
      if (!(await finishJob(tx, job, workerId, 'COMPLETED'))) throw new AnalysisInterrupted('LOCK_LOST');
      await writeSummary(tx, analysisId, metrics, unrecordedSkips);
      const debtFields = await writeDebtResults(tx, { analysisId, organizationId: analysis.organizationId, projectId: analysis.projectId, report, metrics, at: finishedAt });
      const completed = await transitionAnalysis(tx, analysisId, 'COMPLETED', {
        ...progressFields(metrics),
        ...debtFields,
        totalFiles: metrics.totalFiles,
        linesOfCode: metrics.codeLines,
        finishedAt,
        durationMs: finishedAt.getTime() - startedAt.getTime(),
      });
      if (!completed) throw new AnalysisInterrupted('CANCELLED');
      // The analytics read model of this analysis, in the same transaction as its results.
      await writeTrendSnapshot(tx, analysisId);
    }, { timeout: 60_000, maxWait: 10_000 });
  } finally {
    await removeArchive(archive);
  }
}

async function stopAnalysis(job: ClaimedJob, workerId: string, status: 'FAILED' | 'CANCELLED' | 'TIMED_OUT', failure: AnalysisFailure | null, detail: string): Promise<boolean> {
  const finishedAt = new Date();
  return db.$transaction(async (tx) => {
    if (!(await finishJob(tx, job, workerId, status === 'CANCELLED' ? 'CANCELLED' : 'FAILED', detail))) return false;
    const current = await tx.analysis.findUnique({ where: { id: job.analysisId }, select: { startedAt: true } });
    await transitionAnalysis(tx, job.analysisId, status, {
      finishedAt,
      durationMs: current?.startedAt ? finishedAt.getTime() - current.startedAt.getTime() : null,
      errorCode: failure?.code ?? null,
      errorMessage: failure ? ANALYSIS_ERROR_MESSAGE[failure.code] : null,
    });
    return true;
  });
}

/**
 * Runs a claimed job to an outcome. Never throws: every failure is classified, recorded on the
 * job and the analysis, and — when it is transient and attempts remain — retried with backoff.
 */
export async function runAnalysisJob(job: ClaimedJob, workerId: string, config: AnalysisConfig): Promise<JobOutcome> {
  const guard = new Guard(job, workerId, config);
  try {
    await run(job, workerId, config, guard);
    return 'COMPLETED';
  } catch (error) {
    // An aborted request looks like a network failure: the interruption is the real cause.
    const reason = error instanceof AnalysisInterrupted ? error.reason : guard.interrupted;
    try {
      if (reason === 'LOCK_LOST') return 'LOST';
      if (reason === 'CANCELLED') return (await stopAnalysis(job, workerId, 'CANCELLED', null, 'Cancelled by a user.')) ? 'CANCELLED' : 'LOST';
      if (reason === 'TIMED_OUT') return (await stopAnalysis(job, workerId, 'TIMED_OUT', new AnalysisFailure('TIMED_OUT'), 'Exceeded the analysis time limit.')) ? 'TIMED_OUT' : 'LOST';

      const failure = toAnalysisFailure(error);
      const detail = describeError(error);
      if (failure.code === 'INTERNAL') console.error(`[worker] analysis ${job.analysisId} failed:`, detail);

      const backoff = config.retryBaseMs * 2 ** (job.attempts - 1);
      const delay = failure.retryAt ? Math.max(backoff, failure.retryAt.getTime() - Date.now()) : backoff;
      if (failure.transient && job.attempts < job.maxAttempts && delay <= config.maxRetryDelayMs) {
        const requeued = await db.$transaction(async (tx) => {
          if (!(await requeueJob(tx, job, workerId, delay, detail))) return false;
          await clearAnalysisResults(tx, job.analysisId);
          await transitionAnalysis(tx, job.analysisId, 'QUEUED', RESET_PROGRESS);
          return true;
        });
        return requeued ? 'REQUEUED' : 'LOST';
      }
      return (await stopAnalysis(job, workerId, 'FAILED', failure, detail)) ? 'FAILED' : 'LOST';
    } catch (recordError) {
      // The outcome could not be recorded (database down). The lock expires and another worker recovers the job.
      console.error(`[worker] could not record the outcome of analysis ${job.analysisId}:`, describeError(recordError));
      return 'LOST';
    }
  } finally {
    guard.dispose();
  }
}
