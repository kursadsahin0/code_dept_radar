import 'server-only';

import { DEFAULT_LIMITS, type EngineLimits } from '@cdr/analysis-engine/vocabulary';

import { serverEnv } from '../env';

export type AnalysisConfig = {
  limits: EngineLimits;
  /** Analyses one worker process runs at the same time. */
  concurrency: number;
  /** Wall-clock limit of one attempt; exceeding it ends the analysis as TIMED_OUT. */
  timeoutMs: number;
  /** Attempts per job, counting the first. */
  maxAttempts: number;
  /** How often a worker refreshes its job lock. */
  heartbeatMs: number;
  /** A running job whose lock is older than this belongs to a dead worker. */
  staleLockMs: number;
  /** Idle wait between polls of an empty queue. */
  pollMs: number;
  /** First retry delay after a transient failure; doubles per attempt. */
  retryBaseMs: number;
  /** A retry that would have to wait longer than this (rate limits) fails the analysis instead. */
  maxRetryDelayMs: number;
  /** File rows written per insert. */
  batchSize: number;
};

export function analysisConfig(): AnalysisConfig {
  const env = serverEnv();
  return {
    limits: {
      ...DEFAULT_LIMITS,
      maxFileBytes: (env.ANALYSIS_MAX_FILE_KB ?? DEFAULT_LIMITS.maxFileBytes / 1024) * 1024,
      maxAnalyzedFiles: env.ANALYSIS_MAX_FILES ?? DEFAULT_LIMITS.maxAnalyzedFiles,
      maxArchiveBytes: (env.ANALYSIS_MAX_ARCHIVE_MB ?? DEFAULT_LIMITS.maxArchiveBytes / (1024 * 1024)) * 1024 * 1024,
    },
    concurrency: env.ANALYSIS_WORKER_CONCURRENCY ?? 2,
    timeoutMs: (env.ANALYSIS_TIMEOUT_SECONDS ?? 900) * 1000,
    maxAttempts: env.ANALYSIS_MAX_ATTEMPTS ?? 3,
    heartbeatMs: 15_000,
    staleLockMs: 90_000,
    pollMs: 2_000,
    retryBaseMs: 30_000,
    maxRetryDelayMs: 15 * 60_000,
    batchSize: 200,
  };
}
