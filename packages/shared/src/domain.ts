/**
 * Domain vocabulary shared by web, worker and engine.
 * Mirrors the Postgres enums in docs/DATABASE_SCHEMA.md — keep them in sync.
 * Order matters: arrays are ordered from least to most significant where applicable.
 */

export const SEVERITIES = ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const CONFIDENCES = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

export const ISSUE_STATUSES = [
  'OPEN',
  'REOPENED',
  'ACKNOWLEDGED',
  'RESOLVED',
  'WONT_FIX',
  'FALSE_POSITIVE',
] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

/** Statuses that still count as debt. */
export const UNRESOLVED_ISSUE_STATUSES = ['OPEN', 'REOPENED', 'ACKNOWLEDGED'] as const satisfies readonly IssueStatus[];
/** "Ignored": the team decided not to act on the issue. */
export const IGNORED_ISSUE_STATUSES = ['WONT_FIX', 'FALSE_POSITIVE'] as const satisfies readonly IssueStatus[];

/**
 * Status changes a user may make (docs/ISSUE_LIFECYCLE.md). REOPENED is set only by the engine,
 * when a finding that had disappeared is detected again.
 */
export const ISSUE_TRANSITIONS: Record<IssueStatus, readonly IssueStatus[]> = {
  OPEN: ['ACKNOWLEDGED', 'RESOLVED', 'WONT_FIX', 'FALSE_POSITIVE'],
  REOPENED: ['ACKNOWLEDGED', 'RESOLVED', 'WONT_FIX', 'FALSE_POSITIVE'],
  ACKNOWLEDGED: ['OPEN', 'RESOLVED', 'WONT_FIX', 'FALSE_POSITIVE'],
  RESOLVED: ['OPEN'],
  WONT_FIX: ['OPEN'],
  FALSE_POSITIVE: ['OPEN'],
};

export function canTransitionIssue(from: IssueStatus, to: IssueStatus): boolean {
  return ISSUE_TRANSITIONS[from].includes(to);
}

export const ISSUE_CATEGORIES = [
  'COMPLEXITY',
  'DUPLICATION',
  'DEAD_CODE',
  'LONG_FUNCTION',
  'LARGE_FILE',
  'EXCESSIVE_PARAMETERS',
  'DEEP_NESTING',
  'NAMING',
  'MAINTAINABILITY',
  'DEPENDENCY_RISK',
  'DEPRECATED_PACKAGE',
  'CODE_SMELL',
  'SECURITY',
] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export const RUN_STATUSES = [
  'PENDING',
  'QUEUED',
  'FETCHING',
  'DISCOVERING_FILES',
  'DETECTING_LANGUAGES',
  'PARSING',
  'COLLECTING_METRICS',
  'DETECTING_DEBT',
  'PERSISTING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'TIMED_OUT',
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** Non-terminal run phases, in execution order. */
export const RUN_PHASES = ['PENDING', 'QUEUED', 'FETCHING', 'DISCOVERING_FILES', 'DETECTING_LANGUAGES', 'PARSING', 'COLLECTING_METRICS', 'DETECTING_DEBT', 'PERSISTING'] as const;
export type RunPhase = (typeof RUN_PHASES)[number];

/** Phases a worker is executing (the analysis holds a job lock). */
export const WORKING_PHASES = ['FETCHING', 'DISCOVERING_FILES', 'DETECTING_LANGUAGES', 'PARSING', 'COLLECTING_METRICS', 'DETECTING_DEBT', 'PERSISTING'] as const;

export const TERMINAL_RUN_STATUSES = ['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'] as const;

const STOPPED = ['FAILED', 'CANCELLED', 'TIMED_OUT'] as const;

/**
 * Allowed status transitions of an analysis. A working phase moves to the next one, back to
 * QUEUED (retry after a transient failure or a lost worker) or to a stopped status. Terminal
 * statuses never change.
 */
export const RUN_TRANSITIONS: Record<RunStatus, readonly RunStatus[]> = {
  PENDING: ['QUEUED', 'FAILED', 'CANCELLED'],
  QUEUED: ['FETCHING', 'FAILED', 'CANCELLED'],
  FETCHING: ['DISCOVERING_FILES', 'QUEUED', ...STOPPED],
  DISCOVERING_FILES: ['DETECTING_LANGUAGES', 'QUEUED', ...STOPPED],
  DETECTING_LANGUAGES: ['PARSING', 'QUEUED', ...STOPPED],
  PARSING: ['COLLECTING_METRICS', 'QUEUED', ...STOPPED],
  COLLECTING_METRICS: ['DETECTING_DEBT', 'QUEUED', ...STOPPED],
  DETECTING_DEBT: ['PERSISTING', 'QUEUED', ...STOPPED],
  PERSISTING: ['COMPLETED', 'QUEUED', ...STOPPED],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
  TIMED_OUT: [],
};

export function canTransitionRun(from: RunStatus, to: RunStatus): boolean {
  return RUN_TRANSITIONS[from].includes(to);
}

/** Statuses from which `to` may be entered. */
export function runStatusesLeadingTo(to: RunStatus): RunStatus[] {
  return RUN_STATUSES.filter((from) => canTransitionRun(from, to));
}

export const DEBT_RATINGS = ['A', 'B', 'C', 'D', 'E'] as const;
export type DebtRating = (typeof DEBT_RATINGS)[number];

export function isTerminalRunStatus(status: RunStatus): boolean {
  return status === 'COMPLETED' || status === 'FAILED' || status === 'CANCELLED' || status === 'TIMED_OUT';
}
