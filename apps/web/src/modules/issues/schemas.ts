import { ISSUE_CATEGORIES, ISSUE_STATUSES, SEVERITIES } from '@cdr/shared/domain';
import { z } from 'zod';

export const ISSUES_PAGE_SIZE = 50;
export const MAX_ISSUES_PAGE_SIZE = 200;

/** Status groups shown to users. "Open" includes reopened issues; "ignored" is won't-fix and false-positive. */
export const ISSUE_STATES = ['open', 'acknowledged', 'resolved', 'ignored'] as const;
export type IssueState = (typeof ISSUE_STATES)[number];
export const ISSUE_STATE_STATUSES = {
  open: ['OPEN', 'REOPENED'],
  acknowledged: ['ACKNOWLEDGED'],
  resolved: ['RESOLVED'],
  ignored: ['WONT_FIX', 'FALSE_POSITIVE'],
} as const satisfies Record<IssueState, readonly (typeof ISSUE_STATUSES)[number][]>;

export const ISSUE_SORTS = ['severity', 'confidence', 'effort', 'path', 'line'] as const;
export type IssueSort = (typeof ISSUE_SORTS)[number];

const list = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .union([z.enum(values), z.array(z.enum(values)).max(values.length)])
    .transform((value) => (Array.isArray(value) ? value : [value]))
    .optional();

/** Security findings or maintainability debt; combined with `category` when both are given. */
export const ISSUE_KINDS = ['debt', 'security'] as const;
export type IssueKind = (typeof ISSUE_KINDS)[number];

/** Filters of the issue list. Unknown values are rejected, not ignored. */
export const issueListSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_ISSUES_PAGE_SIZE).default(ISSUES_PAGE_SIZE),
  severity: list(SEVERITIES),
  status: list(ISSUE_STATUSES),
  category: list(ISSUE_CATEGORIES),
  /** `security`: only security findings (category SECURITY); `debt`: every other category. */
  kind: z.enum(ISSUE_KINDS).optional(),
  ruleId: z.string().trim().min(1).max(100).optional(),
  /** Matches file paths that contain this text. */
  path: z.string().trim().min(1).max(300).optional(),
  /** Status groups of the explorer; combined with `status` when both are given. */
  state: list(ISSUE_STATES),
  /** Language of the file (engine language id). */
  language: z.string().trim().regex(/^[a-z0-9-]{1,40}$/).optional(),
  /** Searches title, description, rule ID and file path. */
  q: z.string().trim().min(1).max(200).optional(),
  minConfidence: z.coerce.number().int().min(0).max(100).optional(),
  maxConfidence: z.coerce.number().int().min(0).max(100).optional(),
  sort: z.enum(ISSUE_SORTS).default('severity'),
  direction: z.enum(['asc', 'desc']).optional(),
});
export type IssueListInput = z.input<typeof issueListSchema>;

const note = z.string().trim().max(500, 'Use at most 500 characters.').optional();

/** Statuses a user may set. REOPENED is set by the engine only. */
export const USER_ISSUE_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'WONT_FIX', 'FALSE_POSITIVE'] as const;

export const issueStatusSchema = z.object({ status: z.enum(USER_ISSUE_STATUSES, { error: 'Choose a status.' }), note });
export type IssueStatusInput = z.input<typeof issueStatusSchema>;

export const IGNORE_REASONS = ['WONT_FIX', 'FALSE_POSITIVE'] as const;
export const ignoreIssueSchema = z.object({ reason: z.enum(IGNORE_REASONS, { error: 'Choose a reason.' }).default('WONT_FIX'), note });
export type IgnoreIssueInput = z.input<typeof ignoreIssueSchema>;

export const acknowledgeIssueSchema = z.object({ note });
