import type { AnalyticsRange } from '@/modules/analytics/schemas';
import type { InsightType, NoTrendReason } from '@/modules/analytics/trends';

/* English source strings of the analytics page that are chosen by a value. Translated where shown; `tests/i18n.test.ts` checks that each has a translation. */

export const ANALYTICS_RANGE_LABEL: Record<AnalyticsRange, string> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  '6m': 'Last 6 months',
  '12m': 'Last 12 months',
  all: 'All time',
  custom: 'Custom range',
};

/** Sentences of the historical insights. `{…}` are filled with the compared values. */
export const INSIGHT_MESSAGE: Record<InsightType, string> = {
  SCORE_IMPROVED: 'The Technical Debt Score rose by {points} points, from {from} to {to}.',
  SCORE_DECREASED: 'The Technical Debt Score fell by {points} points, from {from} to {to}.',
  ISSUES_DECREASED: '{count} fewer unresolved issues were detected than in the previous analysis ({from} → {to}).',
  ISSUES_INCREASED: '{count} more unresolved issues were detected than in the previous analysis ({from} → {to}).',
  CRITICAL_INCREASED: 'Critical issues rose by {count} ({from} → {to}).',
  CRITICAL_DECREASED: 'Critical issues fell by {count} ({from} → {to}).',
  COMPLEXITY_REDUCED: 'Average cyclomatic complexity fell from {from} to {to}.',
  COMPLEXITY_INCREASED: 'Average cyclomatic complexity rose from {from} to {to}.',
  ISSUES_DISAPPEARED: '{count} issues of the previous analysis are no longer in the code.',
  ISSUES_REAPPEARED: '{count} issues that had disappeared were detected again.',
  NEW_HOTSPOTS: '{count} of the files with the most issues had no unresolved issue in the previous analysis.',
  EFFORT_DECREASED: 'Estimated remediation effort fell by {effort} ({from} → {to}).',
  EFFORT_INCREASED: 'Estimated remediation effort rose by {effort} ({from} → {to}).',
  RULES_CHANGED: 'The rules or their thresholds changed between the two analyses, so issue counts and effort are not compared.',
  METHODOLOGY_CHANGED: 'The score methodology changed from v{from} to v{to}, so the two scores are not compared.',
  PARSER_CHANGED: 'A parser version changed between the two analyses, so complexity is not compared.',
  RANGE_SCORE_IMPROVED: 'Over the range the Technical Debt Score rose by {points} points, from {from} to {to}.',
  RANGE_SCORE_DECREASED: 'Over the range the Technical Debt Score fell by {points} points, from {from} to {to}.',
  RANGE_ISSUES_DECREASED: 'The latest analysis has {count} fewer unresolved issues than the first one of the range ({from} → {to}).',
  RANGE_ISSUES_INCREASED: 'The latest analysis has {count} more unresolved issues than the first one of the range ({from} → {to}).',
  RANGE_EFFORT_DECREASED: 'Over the range the estimated remediation effort fell by {effort} ({from} → {to}).',
  RANGE_EFFORT_INCREASED: 'Over the range the estimated remediation effort rose by {effort} ({from} → {to}).',
  RANGE_COMPLEXITY_REDUCED: 'Over the range the average cyclomatic complexity fell from {from} to {to}.',
  RANGE_COMPLEXITY_INCREASED: 'Over the range the average cyclomatic complexity rose from {from} to {to}.',
  RANGE_ISSUES_REMOVED: '{count} issues left the code over the {analyses} analyses after the first one.',
  RANGE_ISSUES_ADDED: '{count} new issues were detected over the {analyses} analyses after the first one.',
  RANGE_ISSUES_REAPPEARED: '{count} issues that had disappeared came back over the {analyses} analyses after the first one.',
  RANGE_BEST_SCORE: 'The highest score of the range was {score}, in analysis #{number}; the latest analysis has {current}.',
  RANGE_RULES_CHANGED: 'The first and the latest analysis of the range ran with different rules or thresholds, so their issue counts and effort are not compared.',
  RANGE_METHODOLOGY_CHANGED: 'The first and the latest analysis of the range were scored with different methodologies (v{from}, v{to}), so their scores are not compared.',
  RANGE_PARSER_CHANGED: 'The first and the latest analysis of the range were measured by different parser versions, so their complexity is not compared.',
};

export const NO_TREND_MESSAGE: Record<NoTrendReason, string> = {
  NO_SCORE: 'No analysis in this range has a score.',
  INSUFFICIENT_POINTS: 'A trend needs at least two scored analyses. There is one in this range.',
  METHODOLOGY_CHANGED: 'The score methodology changed, and only one analysis uses the current one. Scores of different methodologies are not compared.',
};
