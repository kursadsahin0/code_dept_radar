/*
 * Messages between the analysis worker (parent) and the sandboxed analysis process (child).
 *
 * This module is shared by both sides and must stay free of server-only imports: the child is
 * bundled without the web application, database or environment. Only types are imported from
 * the engine here, so nothing is loaded at run time.
 */
import type { DebtReport, FileResult, RepositoryMetrics, RuleSettingsMap } from '@cdr/analysis-engine';
import type { EngineLimits } from '@cdr/analysis-engine/vocabulary';

export type SandboxStage = 'DISCOVERING_FILES' | 'DETECTING_LANGUAGES' | 'PARSING' | 'COLLECTING_METRICS' | 'DETECTING_DEBT';

export type SandboxCounts = { totalFiles: number; analyzedFiles: number; skippedFiles: number; failedFiles: number };

/** Parent → child: the one message that starts an analysis. */
export type SandboxStart = {
  t: 'start';
  /** Path of the downloaded archive. The child is granted read access to this file only. */
  archive: string;
  ignoredPaths: string[];
  limits: EngineLimits;
  batchSize: number;
  ruleSettings: RuleSettingsMap;
};

/**
 * Child → parent. Stages arrive in order; file batches come between PARSING and COLLECTING_METRICS;
 * `done` or `failed` ends the run.
 */
export type SandboxMessage =
  | { t: 'stage'; stage: 'DISCOVERING_FILES' | 'PARSING' | 'COLLECTING_METRICS' | 'DETECTING_DEBT' }
  | { t: 'stage'; stage: 'DETECTING_LANGUAGES'; totalFiles: number }
  | { t: 'batch'; files: FileResult[]; counts: SandboxCounts }
  | { t: 'done'; metrics: RepositoryMetrics; report: DebtReport; unrecordedSkips: number }
  | { t: 'failed'; kind: 'ARCHIVE_FORMAT' }
  | { t: 'failed'; kind: 'ARCHIVE_LIMIT'; limit: 'TOO_MANY_ENTRIES' | 'OTHER' }
  | { t: 'failed'; kind: 'INTERNAL' };
