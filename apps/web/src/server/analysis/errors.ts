import { ArchiveFormatError, ArchiveLimitError } from '@cdr/analysis-engine';

import { AppError } from '../errors';
import { GitHubError } from '../github/types';

/** Why an analysis ended without completing. The message is user-safe and is the translation key. */
export const ANALYSIS_ERROR_MESSAGE = {
  REPOSITORY_MISSING: 'The project has no linked repository.',
  UNSUPPORTED_PROVIDER: 'Only GitHub repositories can be analyzed.',
  REPOSITORY_NOT_FOUND: 'GitHub could not find this repository. It may be private, renamed or deleted.',
  REPOSITORY_ACCESS_DENIED: 'GitHub denied access to this repository. Check the repository access of the GitHub App.',
  CONNECTION_INACTIVE: 'The GitHub connection for this repository is not active. Reconnect GitHub in Settings → Integrations.',
  NOT_CONFIGURED: 'The GitHub integration is not configured on this deployment.',
  BRANCH_NOT_FOUND: 'The branch to analyze does not exist in the repository.',
  EMPTY_REPOSITORY: 'The repository has no commits to analyze.',
  ARCHIVE_TOO_LARGE: 'The repository is larger than the analysis size limit.',
  TOO_MANY_FILES: 'The repository has more files than an analysis can process.',
  ARCHIVE_INVALID: 'The repository archive could not be read.',
  RATE_LIMITED: 'GitHub rate limit reached. Try again later.',
  GITHUB_UNAVAILABLE: 'Could not reach GitHub. Try again later.',
  TIMED_OUT: 'The analysis took longer than the time limit and was stopped.',
  WORKER_LOST: 'The analysis worker stopped unexpectedly and the analysis could not be resumed.',
  INTERNAL: 'The analysis failed because of an internal error.',
} as const;

export type AnalysisErrorCode = keyof typeof ANALYSIS_ERROR_MESSAGE;

export const isAnalysisErrorCode = (value: string | null | undefined): value is AnalysisErrorCode => Boolean(value && value in ANALYSIS_ERROR_MESSAGE);

/** A classified failure. `transient` failures are retried while the job has attempts left. */
export class AnalysisFailure extends Error {
  constructor(
    public readonly code: AnalysisErrorCode,
    public readonly transient = false,
    /** Earliest useful retry time, when the cause said so (rate limits). */
    public readonly retryAt: Date | null = null,
  ) {
    super(ANALYSIS_ERROR_MESSAGE[code]);
    this.name = 'AnalysisFailure';
  }
}

export type InterruptReason = 'CANCELLED' | 'TIMED_OUT' | 'LOCK_LOST';

/** Thrown at a checkpoint when the analysis must stop: cancelled, out of time, or taken over. */
export class AnalysisInterrupted extends Error {
  constructor(public readonly reason: InterruptReason) {
    super(`Analysis interrupted: ${reason}`);
    this.name = 'AnalysisInterrupted';
  }
}

/** What the failing step was looking up, to tell a missing branch from a missing repository. */
export type FailureContext = 'repository' | 'branch' | 'archive';

/**
 * Sorts an error into transient (GitHub unreachable, rate limited, server errors: worth retrying)
 * or permanent (missing repository or branch, no access, limits, unreadable archive).
 */
export function toAnalysisFailure(error: unknown, context: FailureContext = 'repository'): AnalysisFailure {
  if (error instanceof AnalysisFailure) return error;
  if (error instanceof GitHubError) {
    switch (error.kind) {
      case 'rate_limited':
        return new AnalysisFailure('RATE_LIMITED', true, error.resetAt);
      case 'network':
        return new AnalysisFailure('GITHUB_UNAVAILABLE', true);
      case 'not_found':
        return new AnalysisFailure(context === 'branch' ? 'BRANCH_NOT_FOUND' : 'REPOSITORY_NOT_FOUND');
      case 'unauthorized':
      case 'forbidden':
        return new AnalysisFailure('REPOSITORY_ACCESS_DENIED');
      default:
        if (error.status === 409) return new AnalysisFailure('EMPTY_REPOSITORY');
        if (error.status === 422 && context === 'branch') return new AnalysisFailure('BRANCH_NOT_FOUND');
        return new AnalysisFailure('GITHUB_UNAVAILABLE', error.status === null || error.status >= 500);
    }
  }
  if (error instanceof ArchiveLimitError) return new AnalysisFailure(error.limit === 'TOO_MANY_ENTRIES' ? 'TOO_MANY_FILES' : 'ARCHIVE_TOO_LARGE');
  if (error instanceof ArchiveFormatError) return new AnalysisFailure('ARCHIVE_INVALID');
  // zlib reports corrupt or truncated gzip data with Z_* codes.
  if (typeof error === 'object' && error !== null && 'code' in error && /^Z_/.test(String((error as { code: unknown }).code))) return new AnalysisFailure('ARCHIVE_INVALID');
  if (error instanceof AppError) return new AnalysisFailure(error.code === 'UNAVAILABLE' ? 'NOT_CONFIGURED' : error.code === 'CONFLICT' ? 'CONNECTION_INACTIVE' : 'INTERNAL');
  return new AnalysisFailure('INTERNAL');
}

/** Name and message only: stack traces and causes can carry request details. */
export function describeError(error: unknown): string {
  if (error instanceof AnalysisFailure) return `${error.code}${error.transient ? ' (transient)' : ''}`;
  if (error instanceof Error) return `${error.name}: ${error.message}`.slice(0, 500);
  return 'Unknown error';
}
