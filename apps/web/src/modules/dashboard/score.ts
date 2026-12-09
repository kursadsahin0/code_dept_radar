import { HALF_SCORE_DENSITY, MIN_SCORED_CODE_LINES, SCORE_METHODOLOGY_VERSION, scoreFromPoints, SEVERITY_WEIGHTS, UNRESOLVED_STATUSES, UNSCORED_CATEGORIES } from '@cdr/analysis-engine/debt-score';

/**
 * Technical Debt Score across projects and over time. The formula itself lives in the analysis
 * engine (methodology v2, docs/DEBT_SCORE_METHODOLOGY.md) and is the one the worker stores per analysis:
 *
 *   points  = Σ unresolved issues: severity weight × confidence ÷ 100   (CRITICAL 10, HIGH 5, MEDIUM 2, LOW 1, INFO 0)
 *   density = points ÷ (code lines ÷ 1,000)
 *   score   = round(100 ÷ (1 + density ÷ 10))                           (100 = no weighted debt, 50 at 10 points per 1,000 lines)
 *
 * Inputs come from each project's latest debt-evaluated analysis and the current status of its
 * issues. The organization score pools points and lines of code across projects (so large projects
 * weigh more); it is not an average of project scores. A project whose analysis has insufficient
 * data is left out of the score — never guessed.
 */

export const SCORE_MODEL_VERSION = SCORE_METHODOLOGY_VERSION;
export { HALF_SCORE_DENSITY, MIN_SCORED_CODE_LINES, SEVERITY_WEIGHTS, UNRESOLVED_STATUSES, UNSCORED_CATEGORIES };

export type SeverityCounts = { critical: number; high: number; medium: number; low: number; info: number };

export const ZERO_COUNTS: SeverityCounts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };

export function weightedPoints(c: SeverityCounts): number {
  return (
    c.critical * SEVERITY_WEIGHTS.CRITICAL + c.high * SEVERITY_WEIGHTS.HIGH + c.medium * SEVERITY_WEIGHTS.MEDIUM + c.low * SEVERITY_WEIGHTS.LOW + c.info * SEVERITY_WEIGHTS.INFO
  );
}

export function totalIssues(c: SeverityCounts): number {
  return c.critical + c.high + c.medium + c.low + c.info;
}

/** Returns null when there is too little analyzed code — a score cannot be normalized without it. */
export function computeDebtScore(points: number, linesOfCode: number | null): number | null {
  return scoreFromPoints(points, linesOfCode);
}

// ───────────────────────────── Date ranges ─────────────────────────────

export const RANGE_KEYS = ['7d', '30d', '90d', 'all'] as const;
export type RangeKey = (typeof RANGE_KEYS)[number];
export const RANGE_LABEL: Record<RangeKey, string> = { '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days', all: 'All time' };
const RANGE_DAYS: Record<RangeKey, number | null> = { '7d': 7, '30d': 30, '90d': 90, all: null };
export const DEFAULT_RANGE: RangeKey = '30d';
const DAY_MS = 86_400_000;

export function parseRange(value: unknown): RangeKey {
  return typeof value === 'string' && (RANGE_KEYS as readonly string[]).includes(value) ? (value as RangeKey) : DEFAULT_RANGE;
}

export type ResolvedRange = {
  key: RangeKey;
  /** Length in days; null for "all time". */
  days: number | null;
  /** Inclusive start; null for "all time". */
  start: Date | null;
  end: Date;
  /** Start of the equally long period immediately before `start`. */
  previousStart: Date | null;
};

export function resolveRange(key: RangeKey, now: Date): ResolvedRange {
  const days = RANGE_DAYS[key];
  if (days === null) return { key, days, start: null, end: now, previousStart: null };
  return { key, days, start: new Date(now.getTime() - days * DAY_MS), end: now, previousStart: new Date(now.getTime() - 2 * days * DAY_MS) };
}

// ───────────────────────────── Snapshots ─────────────────────────────

/** One completed analysis, with its unresolved issues counted by severity (aggregated in SQL). */
export type AnalysisSnapshot = {
  analysisId: string;
  projectId: string;
  finishedAt: Date;
  /** Null when unknown or when the analysis had insufficient data for a score. */
  linesOfCode: number | null;
  counts: SeverityCounts;
  /** Confidence-weighted points of the unresolved issues. Absent: every issue counts with full confidence. */
  points?: number;
};

export const snapshotPoints = (snapshot: AnalysisSnapshot): number => snapshot.points ?? weightedPoints(snapshot.counts);
const isScorable = (linesOfCode: number | null): linesOfCode is number => linesOfCode !== null && linesOfCode >= MIN_SCORED_CODE_LINES;

/** Latest completed analysis per project at a moment in time. `snapshots` must be sorted by finishedAt ascending. */
export function stateAsOf(snapshots: readonly AnalysisSnapshot[], at: Date): Map<string, AnalysisSnapshot> {
  const state = new Map<string, AnalysisSnapshot>();
  for (const s of snapshots) {
    if (s.finishedAt.getTime() > at.getTime()) break;
    state.set(s.projectId, s);
  }
  return state;
}

export type StateSummary = {
  score: number | null;
  counts: SeverityCounts;
  totalIssues: number;
  /** Projects with a completed analysis at that moment. */
  analyzedProjects: number;
  /** Of those, projects whose analysis had enough data for a score (the ones the score is based on). */
  scoredProjects: number;
  linesOfCode: number;
};

export function summarizeState(state: ReadonlyMap<string, AnalysisSnapshot>): StateSummary {
  const counts = { ...ZERO_COUNTS };
  let points = 0;
  let linesOfCode = 0;
  let scoredProjects = 0;
  for (const s of state.values()) {
    counts.critical += s.counts.critical;
    counts.high += s.counts.high;
    counts.medium += s.counts.medium;
    counts.low += s.counts.low;
    counts.info += s.counts.info;
    if (isScorable(s.linesOfCode)) {
      points += snapshotPoints(s);
      linesOfCode += s.linesOfCode;
      scoredProjects += 1;
    }
  }
  return { score: computeDebtScore(points, scoredProjects > 0 ? linesOfCode : null), counts, totalIssues: totalIssues(counts), analyzedProjects: state.size, scoredProjects, linesOfCode };
}

// ───────────────────────────── Trend ─────────────────────────────

export type TrendPoint = {
  /** ISO timestamp of the sample. */
  date: string;
  score: number | null;
  /** Score one range-length earlier (previous period); null when unavailable or for "all time". */
  previous: number | null;
};

/**
 * Samples the organization score at evenly spaced moments ending at `range.end`: daily up to 30 days,
 * weekly up to ~7 months, then every 30 days. Each sample uses the latest completed analysis of every
 * project at that moment, so the line holds steady between analyses instead of dropping to zero.
 */
export function buildTrend(snapshots: readonly AnalysisSnapshot[], range: ResolvedRange): TrendPoint[] {
  const first = snapshots[0];
  if (!first) return [];
  const end = range.end.getTime();
  const spanDays = range.days ?? Math.max(1, Math.ceil((end - first.finishedAt.getTime()) / DAY_MS));
  const stepDays = spanDays <= 30 ? 1 : spanDays <= 210 ? 7 : 30;
  const steps = Math.ceil(spanDays / stepDays);
  const points: TrendPoint[] = [];
  for (let k = steps; k >= 0; k -= 1) {
    const at = new Date(end - k * stepDays * DAY_MS);
    const score = summarizeState(stateAsOf(snapshots, at)).score;
    const previous = range.days === null ? null : summarizeState(stateAsOf(snapshots, new Date(at.getTime() - range.days * DAY_MS))).score;
    points.push({ date: at.toISOString(), score, previous });
  }
  return points.some((p) => p.score !== null || p.previous !== null) ? points : [];
}
