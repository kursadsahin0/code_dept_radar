import 'server-only';

import {
  analyzeFile,
  buildIgnoreMatcher,
  createDebtDetector,
  DEBT_RULES,
  discoverEntry,
  filterFiles,
  isGitignorePath,
  MAX_IGNORE_FILE_BYTES,
  MetricsCollector,
  planCandidates,
  readTar,
  skippedFile,
  type DebtReport,
  type DiscoveredFile,
  type FilePlan,
  type FileResult,
  type LanguageId,
} from '@cdr/analysis-engine';

import { writeTrendSnapshot } from '@/modules/analytics/snapshot';

import { db } from '../db';
import type { AnalysisConfig } from './config';
import { loadRuleSettings, writeDebtResults } from './debt';
import { AnalysisFailure, AnalysisInterrupted, ANALYSIS_ERROR_MESSAGE, describeError, toAnalysisFailure, type InterruptReason } from './errors';
import { downloadArchive, openArchive, removeArchive, resolveTarget } from './fetcher';
import { clearAnalysisResults, progressFields, writeFileBatch, writeSummary } from './persistence';
import { resolveRepositoryAccess } from './provider';
import { finishJob, heartbeatJob, requeueJob, type ClaimedJob } from './queue';
import { RESET_PROGRESS, transitionAnalysis } from './status';

/*
 * Analysis Orchestrator: runs one claimed job through the pipeline
 *
 *   FETCHING → DISCOVERING_FILES → DETECTING_LANGUAGES → PARSING → COLLECTING_METRICS → DETECTING_DEBT → PERSISTING → COMPLETED
 *
 * Each stage is a module of its own (provider, fetcher, engine discovery / parsers / collector,
 * persistence); this file only sequences them, reports progress and decides what a failure means.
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

/** File Discovery over the archive: every file header, plus the content of .gitignore files. */
async function discoverFiles(archive: string, config: AnalysisConfig, guard: Guard) {
  const files: DiscoveredFile[] = [];
  const gitignores = new Map<string, string>();
  const seen = new Set<string>();
  const entries = readTar(openArchive(archive), {
    select: (header) => {
      const file = discoverEntry(header);
      return Boolean(file?.safe && file.kind === 'file' && isGitignorePath(file.path));
    },
    maxContentBytes: MAX_IGNORE_FILE_BYTES,
    maxTotalBytes: config.limits.maxExtractedBytes,
    maxEntries: config.limits.maxArchiveEntries,
  });
  let count = 0;
  for await (const entry of entries) {
    if ((count += 1) % 500 === 0) guard.checkpoint();
    const file = discoverEntry(entry);
    // The same path twice in one archive: the first entry wins.
    if (!file || seen.has(file.path)) continue;
    seen.add(file.path);
    files.push(file);
    if (entry.content && file.safe) gitignores.set(file.path, entry.content.toString('utf8'));
  }
  return { files, gitignores };
}

/**
 * The debt detector behind a guard: rules already fail one by one inside the engine, and should
 * the engine itself fail, the analysis still completes — with every rule reported as failed and
 * therefore without a debt score.
 */
function createSafeDetector(settings: Awaited<ReturnType<typeof loadRuleSettings>>) {
  let error: string | null = null;
  let detector: ReturnType<typeof createDebtDetector> | null = null;
  const guarded = <T,>(action: () => T): T | null => {
    if (error) return null;
    try {
      return action();
    } catch (cause) {
      error = describeError(cause).slice(0, 300);
      console.error('[worker] debt detection failed:', error);
      return null;
    }
  };
  detector = guarded(() => createDebtDetector({ settings }));
  return {
    add(file: FileResult): void {
      if (file.status !== 'PARSED' || !file.facts || !file.language) return;
      const { facts, language } = file;
      guarded(() => detector?.addFile({ path: file.path, language, totalLines: file.totalLines ?? 0, codeLines: file.codeLines ?? 0, functionCount: file.functionCount ?? 0, totalComplexity: file.totalComplexity ?? 0, facts }));
    },
    finish(): DebtReport {
      const report = guarded(() => detector?.finish() ?? null);
      if (report) return report;
      return { issues: [], rules: DEBT_RULES.map((rule) => ({ ruleId: rule.id, ruleVersion: rule.version, status: 'FAILED', issues: 0, suppressed: 0, dropped: 0, errorMessage: error ?? 'Debt detection did not run.', thresholds: {}, severityOverride: null })) };
    },
  };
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

    // ── DISCOVERING_FILES ──
    await advance('DISCOVERING_FILES');
    const { files, gitignores } = await discoverFiles(archive, config, guard);
    const matcher = buildIgnoreMatcher({ gitignores, userPatterns: analysis.project.ignoredPaths });
    const { candidates, skipped } = filterFiles(files, matcher);

    // ── DETECTING_LANGUAGES ──
    await advance('DETECTING_LANGUAGES', { totalFiles: files.length });
    const plans = planCandidates(candidates, config.limits);

    // ── PARSING ──
    await advance('PARSING', { filesAnalyzed: 0, skippedFiles: 0, failedFiles: 0 });
    const collector = new MetricsCollector();
    // Debt rules read each file's syntax-tree facts while it is in memory; the facts are not stored.
    const debt = createSafeDetector(await loadRuleSettings(db, analysis.projectId));
    let batch: FileResult[] = [];
    let recordedSkips = 0;
    let unrecordedSkips = 0;
    const flush = async () => {
      await guard.beat();
      guard.checkpoint();
      if (batch.length > 0) await writeFileBatch(analysisId, batch, collector.counts());
      batch = [];
    };
    const record = async (file: FileResult) => {
      collector.add(file);
      debt.add(file);
      if (file.status === 'SKIPPED' && (recordedSkips += 1) > config.limits.maxRecordedSkips) unrecordedSkips += 1;
      else batch.push(file.facts ? { ...file, facts: null } : file);
      if (batch.length >= config.batchSize) await flush();
    };

    const toRead = new Map<string, LanguageId>();
    for (const plan of [...skipped, ...plans] satisfies FilePlan[]) {
      if (plan.action === 'READ') toRead.set(plan.path, plan.language);
      else await record(skippedFile(plan, plan.reason));
    }

    const entries = readTar(openArchive(archive), {
      select: (header) => {
        const file = discoverEntry(header);
        return Boolean(file?.safe && file.kind === 'file' && toRead.has(file.path));
      },
      maxContentBytes: config.limits.maxFileBytes,
      maxTotalBytes: config.limits.maxExtractedBytes,
      maxEntries: config.limits.maxArchiveEntries,
    });
    let parsedSinceYield = 0;
    for await (const entry of entries) {
      if (!entry.content) continue;
      const file = discoverEntry(entry);
      const language = file ? toRead.get(file.path) : undefined;
      if (!file || !language) continue;
      toRead.delete(file.path);
      guard.checkpoint();
      // analyzeFile parses text only: the file is never written out, imported or executed.
      await record(analyzeFile({ path: file.path, language, content: entry.content }));
      // Parsing is synchronous: give timers and I/O a turn so heartbeats keep flowing.
      if ((parsedSinceYield += 1) % 25 === 0) await new Promise((resolve) => setImmediate(resolve));
    }
    for (const [path, language] of toRead) {
      await record({ ...skippedFile({ path, size: 0, language }, 'EMPTY'), status: 'FAILED', skipReason: null, errorMessage: 'The file could not be read from the repository archive.' });
    }
    await flush();

    // ── COLLECTING_METRICS ──
    await advance('COLLECTING_METRICS');
    const metrics = collector.summary();

    // ── DETECTING_DEBT ──
    await advance('DETECTING_DEBT');
    const report = debt.finish();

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
