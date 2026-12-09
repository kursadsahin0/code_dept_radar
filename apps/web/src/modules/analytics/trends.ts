import type { TrendPoint } from './window';

/*
 * The trends of the analytics page, derived from the points of one window
 * (docs/TREND_METHODOLOGY.md). Pure functions: the same points always give the same result.
 *
 * Two rules run through all of them:
 * - a value that was not measured stays null and is never turned into zero;
 * - a difference is only stated between two values that were produced the same way (same score
 *   methodology, same rules, same parsers). Where that does not hold, the change is marked.
 */

const round1 = (value: number) => Math.round(value * 10) / 10;
const round2 = (value: number) => Math.round(value * 100) / 100;
type Direction = 'up' | 'down' | 'flat';
const directionOf = (delta: number): Direction => (delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat');

/** Points where `key` differs from the point before it. */
function changesOf<T>(points: readonly TrendPoint[], key: (point: TrendPoint) => T) {
  return points.flatMap((point, index) => {
    const before = points[index - 1];
    return before && key(before) !== key(point) ? [{ analysisId: point.analysisId, number: point.number, from: key(before), to: key(point) }] : [];
  });
}

export type NoTrendReason = 'NO_SCORE' | 'INSUFFICIENT_POINTS' | 'METHODOLOGY_CHANGED';

/**
 * Technical Debt Score per analysis. The trend is stated over the latest run of scores that share
 * one methodology version; scores of different versions are never subtracted from each other.
 */
export function healthTrend(points: readonly TrendPoint[]) {
  const series = points.map((point) => ({ analysisId: point.analysisId, number: point.number, date: point.date, score: point.score, scoreStatus: point.scoreStatus, methodologyVersion: point.methodologyVersion, issueCount: point.issues.unresolved }));
  const scored = points.filter((point) => point.score !== null);
  const latest = scored.at(-1);
  const segment: TrendPoint[] = [];
  for (let index = scored.length - 1; index >= 0; index -= 1) {
    const point = scored[index] as TrendPoint;
    if (point.methodologyVersion !== latest?.methodologyVersion) break;
    segment.unshift(point);
  }
  const first = segment[0];
  const methodologyVersions = [...new Set(points.map((point) => point.methodologyVersion))].sort((a, b) => a - b);
  const trend =
    latest && first && segment.length >= 2
      ? { from: first.score as number, to: latest.score as number, delta: (latest.score as number) - (first.score as number), direction: directionOf((latest.score as number) - (first.score as number)), points: segment.length, fromAnalysis: first.number, toAnalysis: latest.number, methodologyVersion: latest.methodologyVersion }
      : null;
  const noTrendReason: NoTrendReason | null = trend ? null : scored.length === 0 ? 'NO_SCORE' : scored.length >= 2 && methodologyVersions.length > 1 ? 'METHODOLOGY_CHANGED' : 'INSUFFICIENT_POINTS';
  return { points: series, methodologyVersions, methodologyChanges: changesOf(points, (point) => point.methodologyVersion), trend, noTrendReason };
}

/**
 * Issue counts per analysis. "Unresolved" (open + acknowledged) is what the code still owes;
 * "detected" is everything the engine found, including issues marked resolved or ignored.
 * The severity counts cover unresolved issues only.
 */
export function issueTrend(points: readonly TrendPoint[]) {
  const first = points[0];
  const last = points.at(-1);
  const ruleChanges = changesOf(points, (point) => point.rulesSignature).map(({ analysisId, number }) => ({ analysisId, number }));
  return {
    points: points.map((point) => ({ analysisId: point.analysisId, number: point.number, date: point.date, ...point.issues })),
    /** Analyses that ran with different rules, versions or thresholds than the one before. */
    ruleChanges,
    change: first && last && points.length >= 2 ? { from: first.issues.unresolved, to: last.issues.unresolved, delta: last.issues.unresolved - first.issues.unresolved, comparable: ruleChanges.length === 0 } : null,
  };
}

/**
 * Movement of issues between consecutive analyses of the branch (docs/ISSUE_LIFECYCLE_ANALYTICS.md).
 * What the code shows (new, reappeared, persistent, disappeared) is kept apart from what users
 * decided (marked resolved, ignored, reopened).
 */
export function lifecycleTrend(points: readonly TrendPoint[]) {
  const compared = points.filter((point) => point.lifecycle !== null);
  const sum = (pick: (point: TrendPoint) => number) => points.reduce((total, point) => total + pick(point), 0);
  return {
    points: points.map((point) => ({
      analysisId: point.analysisId,
      number: point.number,
      date: point.date,
      /** The first analysis of the branch: everything it found is a starting point, not a change. */
      baseline: point.lifecycle === null,
      excludedRules: point.excludedRules,
      new: point.lifecycle?.new ?? null,
      reappeared: point.lifecycle?.reappeared ?? null,
      persistent: point.lifecycle?.persistent ?? null,
      disappeared: point.lifecycle?.disappeared ?? null,
      unverifiedGone: point.lifecycle?.unverifiedGone ?? null,
      manuallyResolved: point.manual.resolved,
      manuallyIgnored: point.manual.ignored,
      manuallyReopened: point.manual.reopened,
    })),
    comparedAnalyses: compared.length,
    totals:
      compared.length > 0
        ? {
            new: sum((point) => point.lifecycle?.new ?? 0),
            reappeared: sum((point) => point.lifecycle?.reappeared ?? 0),
            disappeared: sum((point) => point.lifecycle?.disappeared ?? 0),
            unverifiedGone: sum((point) => point.lifecycle?.unverifiedGone ?? 0),
            /** Of the latest analysis: issues that were also in the one before it. */
            persistent: compared.at(-1)?.lifecycle?.persistent ?? 0,
          }
        : null,
    manual: { resolved: sum((point) => point.manual.resolved), ignored: sum((point) => point.manual.ignored), reopened: sum((point) => point.manual.reopened) },
    /** Analyses compared with fewer rules than they ran, because a rule changed. */
    analysesWithExcludedRules: points.filter((point) => point.excludedRules > 0).length,
  };
}

/** Complexity as the parsers measured it. A change of parser version is marked, because it can move the numbers on its own. */
export function complexityTrend(points: readonly TrendPoint[]) {
  const last = points.at(-1);
  return {
    points: points.map((point) => ({
      analysisId: point.analysisId,
      number: point.number,
      date: point.date,
      averageComplexity: point.files.averageComplexity,
      maximumComplexity: point.files.maximumComplexity,
      highComplexityFunctions: point.files.highComplexityFunctions,
      averageFunctionLength: point.files.averageFunctionLength,
      largeFiles: point.files.largeFiles,
      deepNestingFiles: point.files.deepNestingFiles,
      functionCount: point.files.functionCount,
      functionsMeasured: point.files.functionsMeasured,
    })),
    parserChanges: changesOf(points, (point) => point.parserSignature),
    /** Share of the latest analysis' functions whose own metrics were stored; below 1 the per-function values are partial. */
    functionCoverage: last && last.files.functionCount > 0 ? Math.min(1, last.files.functionsMeasured / last.files.functionCount) : null,
    /** Analyses of the window whose per-function values rest on the stored functions only, not on every function. */
    partialAnalyses: points.filter((point) => point.files.functionCount > 0 && point.files.functionsMeasured < point.files.functionCount).map((point) => ({ analysisId: point.analysisId, number: point.number })),
  };
}

export const LANGUAGE_SERIES_LIMIT = 6;
export const OTHER_LANGUAGES = 'other';

/**
 * Share of each language among the parsed files, by file count and by code lines. The two are
 * kept apart: a few large files and many small ones give different pictures.
 */
export function languageHistory(points: readonly TrendPoint[]) {
  const totals = new Map<string, number>();
  for (const point of points) for (const entry of point.languages) totals.set(entry.language, (totals.get(entry.language) ?? 0) + entry.codeLines);
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([language]) => language);
  const shown = ranked.slice(0, LANGUAGE_SERIES_LIMIT);
  const languages = ranked.length > shown.length ? [...shown, OTHER_LANGUAGES] : shown;
  const shares = (point: TrendPoint, pick: (entry: TrendPoint['languages'][number]) => number) => {
    const total = point.languages.reduce((sum, entry) => sum + pick(entry), 0);
    const values: Record<string, number> = Object.fromEntries(languages.map((language) => [language, 0]));
    for (const entry of point.languages) {
      const key = shown.includes(entry.language) ? entry.language : OTHER_LANGUAGES;
      values[key] = (values[key] ?? 0) + pick(entry);
    }
    return { total, values, percent: Object.fromEntries(Object.entries(values).map(([language, value]) => [language, total > 0 ? round1((value / total) * 100) : null])) as Record<string, number | null> };
  };
  return {
    languages,
    points: points.map((point) => ({ analysisId: point.analysisId, number: point.number, date: point.date, files: shares(point, (entry) => entry.files), lines: shares(point, (entry) => entry.codeLines) })),
  };
}

/**
 * Remediation effort over time. Every value is an estimate from P08's effort methodology, not time
 * anyone spent. "Removed" effort belongs to issues that left the code; issues a user marked
 * resolved are counted separately and do not reduce it.
 */
export function remediationProgress(points: readonly TrendPoint[]) {
  const last = points.at(-1);
  const first = points[0];
  const compared = points.filter((point) => point.lifecycle !== null);
  return {
    points: points.map((point) => ({
      analysisId: point.analysisId,
      number: point.number,
      date: point.date,
      remainingEffort: point.effort.remaining,
      detectedEffort: point.effort.detected,
      newEffort: point.lifecycle?.newEffort ?? null,
      removedEffort: point.lifecycle?.removedEffort ?? null,
      unresolvedIssues: point.issues.unresolved,
    })),
    latest: last
      ? {
          analysisId: last.analysisId,
          number: last.number,
          /** Estimated effort of every issue the latest analysis detected. */
          totalEffort: last.effort.detected,
          /** Estimated effort of its unresolved issues. */
          remainingEffort: last.effort.remaining,
          openIssues: last.issues.unresolved,
          markedResolved: last.issues.resolved,
          ignored: last.issues.ignored,
        }
      : null,
    window:
      compared.length > 0
        ? {
            comparedAnalyses: compared.length,
            newEffort: compared.reduce((sum, point) => sum + (point.lifecycle?.newEffort ?? 0), 0),
            removedEffort: compared.reduce((sum, point) => sum + (point.lifecycle?.removedEffort ?? 0), 0),
            /** Issues that left the code, as verified by a later analysis. */
            resolvedInCode: compared.reduce((sum, point) => sum + (point.lifecycle?.disappeared ?? 0), 0),
            /** Issues users marked resolved. Their code may be unchanged. */
            markedResolved: points.reduce((sum, point) => sum + point.manual.resolved, 0),
          }
        : null,
    change: first && last && points.length >= 2 ? { from: first.effort.remaining, to: last.effort.remaining, delta: last.effort.remaining - first.effort.remaining, comparable: first.rulesSignature === last.rulesSignature } : null,
  };
}

export type InsightType =
  | 'SCORE_IMPROVED'
  | 'SCORE_DECREASED'
  | 'ISSUES_DECREASED'
  | 'ISSUES_INCREASED'
  | 'CRITICAL_INCREASED'
  | 'CRITICAL_DECREASED'
  | 'COMPLEXITY_REDUCED'
  | 'COMPLEXITY_INCREASED'
  | 'ISSUES_DISAPPEARED'
  | 'ISSUES_REAPPEARED'
  | 'NEW_HOTSPOTS'
  | 'EFFORT_DECREASED'
  | 'EFFORT_INCREASED'
  | 'RULES_CHANGED'
  | 'METHODOLOGY_CHANGED'
  | 'PARSER_CHANGED'
  | 'RANGE_SCORE_IMPROVED'
  | 'RANGE_SCORE_DECREASED'
  | 'RANGE_ISSUES_DECREASED'
  | 'RANGE_ISSUES_INCREASED'
  | 'RANGE_EFFORT_DECREASED'
  | 'RANGE_EFFORT_INCREASED'
  | 'RANGE_COMPLEXITY_REDUCED'
  | 'RANGE_COMPLEXITY_INCREASED'
  | 'RANGE_ISSUES_REMOVED'
  | 'RANGE_ISSUES_ADDED'
  | 'RANGE_ISSUES_REAPPEARED'
  | 'RANGE_BEST_SCORE'
  | 'RANGE_RULES_CHANGED'
  | 'RANGE_METHODOLOGY_CHANGED'
  | 'RANGE_PARSER_CHANGED';
export type Insight = { type: InsightType; tone: 'positive' | 'negative' | 'neutral'; values: Record<string, number> };

/** A range needs this many analyses to say more than the latest comparison already does. */
export const RANGE_INSIGHT_MIN_POINTS = 3;

/**
 * Statements about the whole window: its first analysis against its last, and what the analyses
 * between them added and removed. The same rules as for the latest comparison apply — a statement
 * needs two stored numbers produced the same way — and the first analysis is the starting point,
 * so its own lifecycle (a comparison with an analysis outside the window) is not counted.
 */
export function rangeInsights(points: readonly TrendPoint[]) {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || points.length < RANGE_INSIGHT_MIN_POINTS) return null;
  const insights: Insight[] = [];
  const add = (type: InsightType, tone: Insight['tone'], values: Record<string, number>) => insights.push({ type, tone, values });

  if (first.methodologyVersion !== last.methodologyVersion) add('RANGE_METHODOLOGY_CHANGED', 'neutral', { from: first.methodologyVersion, to: last.methodologyVersion });
  else if (first.score !== null && last.score !== null) {
    if (first.score !== last.score) add(last.score > first.score ? 'RANGE_SCORE_IMPROVED' : 'RANGE_SCORE_DECREASED', last.score > first.score ? 'positive' : 'negative', { points: Math.abs(last.score - first.score), from: first.score, to: last.score });
    // The highest score among the analyses that share the latest methodology, when it is not the latest one.
    const best = points.filter((point) => point.score !== null && point.methodologyVersion === last.methodologyVersion).reduce((top, point) => ((point.score as number) > (top.score as number) ? point : top), last);
    if (best.analysisId !== last.analysisId) add('RANGE_BEST_SCORE', 'neutral', { score: best.score as number, number: best.number, current: last.score });
  }

  if (first.rulesSignature !== last.rulesSignature) add('RANGE_RULES_CHANGED', 'neutral', {});
  else {
    const issues = last.issues.unresolved - first.issues.unresolved;
    if (issues !== 0) add(issues < 0 ? 'RANGE_ISSUES_DECREASED' : 'RANGE_ISSUES_INCREASED', issues < 0 ? 'positive' : 'negative', { count: Math.abs(issues), from: first.issues.unresolved, to: last.issues.unresolved });
    const effort = last.effort.remaining - first.effort.remaining;
    if (effort !== 0) add(effort < 0 ? 'RANGE_EFFORT_DECREASED' : 'RANGE_EFFORT_INCREASED', effort < 0 ? 'positive' : 'negative', { minutes: Math.abs(effort), from: first.effort.remaining, to: last.effort.remaining });
  }

  const later = points.slice(1).filter((point) => point.lifecycle !== null);
  const total = (pick: (lifecycle: NonNullable<TrendPoint['lifecycle']>) => number) => later.reduce((sum, point) => sum + (point.lifecycle ? pick(point.lifecycle) : 0), 0);
  const [removed, added, reappeared] = [total((lifecycle) => lifecycle.disappeared), total((lifecycle) => lifecycle.new), total((lifecycle) => lifecycle.reappeared)];
  if (removed > 0) add('RANGE_ISSUES_REMOVED', 'positive', { count: removed, analyses: later.length });
  if (added > 0) add('RANGE_ISSUES_ADDED', 'negative', { count: added, analyses: later.length });
  if (reappeared > 0) add('RANGE_ISSUES_REAPPEARED', 'negative', { count: reappeared, analyses: later.length });

  if (first.parserSignature !== last.parserSignature) add('RANGE_PARSER_CHANGED', 'neutral', {});
  else if (first.files.averageComplexity !== null && last.files.averageComplexity !== null) {
    const [from, to] = [round2(first.files.averageComplexity), round2(last.files.averageComplexity)];
    if (from !== to) add(to < from ? 'RANGE_COMPLEXITY_REDUCED' : 'RANGE_COMPLEXITY_INCREASED', to < from ? 'positive' : 'negative', { from, to });
  }

  return { first: { analysisId: first.analysisId, number: first.number, date: first.date }, last: { analysisId: last.analysisId, number: last.number, date: last.date }, analyses: points.length, insights };
}

/**
 * Statements about the latest analysis of the window against the one before it. Each one is a
 * comparison of two stored numbers and is only made when it holds: no difference, no statement;
 * values produced differently (other rules, methodology or parsers) are not compared, and that is
 * said instead. Fewer than two analyses give no insights at all.
 */
export function historicalInsights(points: readonly TrendPoint[], hotspots: readonly { previousIssues: number | null; issues: number }[] = []) {
  const head = points.at(-1);
  const base = points.at(-2);
  if (!head || !base) return { head: null, base: null, insights: [] as Insight[], range: null };
  const insights: Insight[] = [];
  const add = (type: InsightType, tone: Insight['tone'], values: Record<string, number>) => insights.push({ type, tone, values });

  if (head.methodologyVersion !== base.methodologyVersion) add('METHODOLOGY_CHANGED', 'neutral', { from: base.methodologyVersion, to: head.methodologyVersion });
  else if (head.score !== null && base.score !== null && head.score !== base.score) {
    add(head.score > base.score ? 'SCORE_IMPROVED' : 'SCORE_DECREASED', head.score > base.score ? 'positive' : 'negative', { points: Math.abs(head.score - base.score), from: base.score, to: head.score });
  }

  if (head.rulesSignature !== base.rulesSignature) add('RULES_CHANGED', 'neutral', {});
  else {
    const issues = head.issues.unresolved - base.issues.unresolved;
    if (issues !== 0) add(issues < 0 ? 'ISSUES_DECREASED' : 'ISSUES_INCREASED', issues < 0 ? 'positive' : 'negative', { count: Math.abs(issues), from: base.issues.unresolved, to: head.issues.unresolved });
    const critical = head.issues.critical - base.issues.critical;
    if (critical !== 0) add(critical > 0 ? 'CRITICAL_INCREASED' : 'CRITICAL_DECREASED', critical > 0 ? 'negative' : 'positive', { count: Math.abs(critical), from: base.issues.critical, to: head.issues.critical });
    const effort = head.effort.remaining - base.effort.remaining;
    if (effort !== 0) add(effort < 0 ? 'EFFORT_DECREASED' : 'EFFORT_INCREASED', effort < 0 ? 'positive' : 'negative', { minutes: Math.abs(effort), from: base.effort.remaining, to: head.effort.remaining });
  }

  // The lifecycle counts already compare only rules that ran identically, and only apply when the
  // previous point of the window is the analysis they were compared with.
  if (head.lifecycle && head.previousAnalysisId === base.analysisId) {
    if (head.lifecycle.disappeared > 0) add('ISSUES_DISAPPEARED', 'positive', { count: head.lifecycle.disappeared });
    if (head.lifecycle.reappeared > 0) add('ISSUES_REAPPEARED', 'negative', { count: head.lifecycle.reappeared });
  }

  if (head.parserSignature !== base.parserSignature) add('PARSER_CHANGED', 'neutral', {});
  else if (head.files.averageComplexity !== null && base.files.averageComplexity !== null) {
    const [from, to] = [round2(base.files.averageComplexity), round2(head.files.averageComplexity)];
    if (from !== to) add(to < from ? 'COMPLEXITY_REDUCED' : 'COMPLEXITY_INCREASED', to < from ? 'positive' : 'negative', { from, to });
  }

  // Files among the latest analysis' hotspots that had no unresolved issue in the analysis before it.
  const fresh = hotspots.filter((file) => file.previousIssues === 0 && file.issues > 0).length;
  if (fresh > 0 && head.previousAnalysisId === base.analysisId) add('NEW_HOTSPOTS', 'negative', { count: fresh });

  return { head: { analysisId: head.analysisId, number: head.number, date: head.date }, base: { analysisId: base.analysisId, number: base.number, date: base.date }, insights, range: rangeInsights(points) };
}

/** The headline numbers of the window: the latest analysis, and its change against the one before. */
export function analyticsOverview(points: readonly TrendPoint[]) {
  const head = points.at(-1);
  const base = points.at(-2);
  if (!head) return null;
  const sameRules = base ? base.rulesSignature === head.rulesSignature : false;
  return {
    analysisId: head.analysisId,
    number: head.number,
    date: head.date,
    comparedWith: base ? { analysisId: base.analysisId, number: base.number } : null,
    score: head.score,
    scoreStatus: head.scoreStatus,
    scoreDelta: base && head.score !== null && base.score !== null && head.methodologyVersion === base.methodologyVersion ? head.score - base.score : null,
    unresolvedIssues: head.issues.unresolved,
    unresolvedDelta: base && sameRules ? head.issues.unresolved - base.issues.unresolved : null,
    detectedIssues: head.issues.detected,
    remainingEffort: head.effort.remaining,
    remainingEffortDelta: base && sameRules ? head.effort.remaining - base.effort.remaining : null,
    averageComplexity: head.files.averageComplexity,
    averageComplexityDelta: base && base.parserSignature === head.parserSignature && head.files.averageComplexity !== null && base.files.averageComplexity !== null ? round2(head.files.averageComplexity - base.files.averageComplexity) : null,
    analyzedFiles: head.files.analyzedFiles,
    codeLines: head.files.codeLines,
  };
}
