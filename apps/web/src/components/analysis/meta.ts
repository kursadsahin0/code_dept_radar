/**
 * Presentation metadata for domain enums: labels, token-based color classes and icons.
 * One place maps the domain vocabulary (packages/shared/domain) onto the design system.
 */
import type { DebtRating, IssueCategory, IssueStatus, RunStatus, Severity } from '@cdr/shared/domain';

export const SEVERITY_META = {
  CRITICAL: { label: 'Critical', level: 4, text: 'text-severity-critical', bg: 'bg-severity-critical' },
  HIGH: { label: 'High', level: 3, text: 'text-severity-high', bg: 'bg-severity-high' },
  MEDIUM: { label: 'Medium', level: 2, text: 'text-severity-medium', bg: 'bg-severity-medium' },
  LOW: { label: 'Low', level: 1, text: 'text-severity-low', bg: 'bg-severity-low' },
  INFO: { label: 'Info', level: 0, text: 'text-severity-info', bg: 'bg-severity-info' },
} as const satisfies Record<Severity, { label: string; level: number; text: string; bg: string }>;

export const RATING_META = {
  A: { bg: 'bg-rating-a', text: 'text-rating-a', stroke: 'stroke-rating-a', summary: 'Debt ratio ≤ 5%' },
  B: { bg: 'bg-rating-b', text: 'text-rating-b', stroke: 'stroke-rating-b', summary: 'Debt ratio ≤ 10%' },
  C: { bg: 'bg-rating-c', text: 'text-rating-c', stroke: 'stroke-rating-c', summary: 'Debt ratio ≤ 20%' },
  D: { bg: 'bg-rating-d', text: 'text-rating-d', stroke: 'stroke-rating-d', summary: 'Debt ratio ≤ 50%' },
  E: { bg: 'bg-rating-e', text: 'text-rating-e', stroke: 'stroke-rating-e', summary: 'Debt ratio > 50%' },
} as const satisfies Record<DebtRating, { bg: string; text: string; stroke: string; summary: string }>;

export const CATEGORY_LABEL: Record<IssueCategory, string> = {
  COMPLEXITY: 'Complexity',
  DUPLICATION: 'Duplication',
  DEAD_CODE: 'Dead code',
  LONG_FUNCTION: 'Long functions',
  LARGE_FILE: 'Large files',
  EXCESSIVE_PARAMETERS: 'Excessive parameters',
  DEEP_NESTING: 'Deep nesting',
  NAMING: 'Naming',
  MAINTAINABILITY: 'Maintainability',
  DEPENDENCY_RISK: 'Dependency risk',
  DEPRECATED_PACKAGE: 'Deprecated packages',
  CODE_SMELL: 'Code smells',
  SECURITY: 'Security',
};

export const ISSUE_STATUS_LABEL: Record<IssueStatus, string> = {
  OPEN: 'Open',
  REOPENED: 'Reopened',
  ACKNOWLEDGED: 'Acknowledged',
  RESOLVED: 'Resolved',
  WONT_FIX: "Won't fix",
  FALSE_POSITIVE: 'False positive',
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  PENDING: 'Pending',
  QUEUED: 'Queued',
  FETCHING: 'Fetching source',
  DISCOVERING_FILES: 'Discovering files',
  DETECTING_LANGUAGES: 'Detecting languages',
  PARSING: 'Parsing files',
  COLLECTING_METRICS: 'Collecting metrics',
  DETECTING_DEBT: 'Detecting technical debt',
  PERSISTING: 'Saving results',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  TIMED_OUT: 'Timed out',
};

/**
 * Languages map to FIXED categorical chart slots so a language keeps its color everywhere,
 * regardless of which other languages a repository contains (color follows the entity, not its rank).
 */
export const LANGUAGE_META = {
  typescript: { label: 'TypeScript', chart: 'bg-chart-1' },
  javascript: { label: 'JavaScript', chart: 'bg-chart-4' },
  python: { label: 'Python', chart: 'bg-chart-3' },
  go: { label: 'Go', chart: 'bg-chart-7' },
  java: { label: 'Java', chart: 'bg-chart-2' },
  php: { label: 'PHP', chart: 'bg-chart-5' },
  vue: { label: 'Vue', chart: 'bg-chart-6' },
  ruby: { label: 'Ruby', chart: 'bg-chart-8' },
  csharp: { label: 'C#', chart: 'bg-chart-other' },
  other: { label: 'Other', chart: 'bg-chart-other' },
} as const;

export type LanguageKey = keyof typeof LANGUAGE_META;
